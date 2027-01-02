/** The mixer's sounds: which there are, how loud viewers and I hear each, and in which scenes. */
import { expect } from "vitest";
import { DUCK_START } from "../../../../apps/desktop/src/renderer/mixer/mixer-format.js";
import { MIXER_LIMITS, type MixerLevels } from "../../../../packages/protocol/src/index.js";
import { alsoHeard, heardNow } from "../../run/hearing.js";
import { exeOf, MIX, PROGRAMS } from "../../run/mixer-world.js";
import { isMusic, MUSIC } from "../../run/obs-world.js";
import { beforeWhen, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { hears } from "../shared/hearing.js";
import {
  changes,
  hasVolume,
  heardIn,
  isMyGame,
  isSilentIn,
  listed,
  mixerIs,
  mixerNow,
  mixerSound,
  onlyThese,
  silentIn,
  volumeOf,
  type MixerSound,
} from "../shared/mixer.js";
import { tracksOf } from "../shared/obs-itself.js";
import { DEFAULT_OUTPUT } from "./by-name.js";

/** What plays of my alerts and my music would be as loud as this now: the way there is theirs, whether anything plays or not. */
alsoHeard(async (world, who) => {
  if (who !== "viewers" || !world.mixer.isThere || !world.isRunning) return [];
  const { muted, alertVolume } = await (await world.client()).request("alertAudio.get", {});
  return [
    ...(world.overlay.isHeard && !muted ? [{ name: "Alerts", loud: alertVolume }] : []),
    { name: "Music", loud: Math.round(world.music.viewersHear().loud * 100) },
  ];
});

// ------------------------------------------------------------ volumes

const EFFECTS = "Effect sounds";
const touched = new WeakMap<World, string>();
const sets = async (world: World, name: string, volume: number): Promise<unknown> => {
  touched.set(world, name);
  return name === EFFECTS ? (await world.client()).request("alertAudio.set", { effectVolume: volume }) : changes(world, name, { volume });
};
When("I set {string} to {int} in the mixer", (world: World, name: string, volume: number) => world.does(() => sets(world, name, volume)));
Given("{string} is at {int} in the mixer", (world: World, name: string, volume: number) => hasVolume(world, name, volume, { muted: false }));
Then("{string} is at {int} in the mixer", async (world: World, name: string, volume: number) => {
  await world.time.settle();
  expect({ [name]: await volumeOf(world, name) }).toEqual({ [name]: volume });
});
When("I set in the mixer:", (world: World, { rows }: Under) =>
  world.does(async () => {
    for (const row of rows) {
      onlyThese(row, ["sound", "volume", "silent in"]);
      const { sound = "", volume = "" } = row;
      await sets(world, sound, Number(volume));
      if (sound === EFFECTS) continue;
      const silent = listed(row["silent in"]);
      const before = await silentIn(world, sound);
      for (const { name: scene } of world.obs.it.scenes)
        if (before.includes(scene) !== silent.includes(scene)) await heardIn(world, sound, scene, !silent.includes(scene));
    }
  }),
);
/** The four that are always there, beside the one I changed last. */
Then("viewers can hear every other sound at {int}", async (world: World, volume: number) => {
  for (const name of ["Microphone", "Game", "Alerts", "Music"])
    if (name !== touched.get(world)) await hears(world, "viewers", name, ({ loud }) => loud === volume);
});
Then("{string} {is} muted in the mixer", async (world: World, name: string, is: boolean) => {
  await world.time.settle();
  expect({ [name]: (await mixerSound(world, name)).muted }).toEqual({ [name]: is });
});
/** The music's slider in the player. */
When("I turn the music up to {int}", (world: World, volume: number) =>
  world.does((client) => client.request("music.setVolume", { output: "stream", fraction: volume / 100 })),
);

/** The meters are measured only while a page looks at them. */
async function levels(world: World): Promise<MixerLevels> {
  let now: MixerLevels | null = null;
  const stop = (await world.client()).subscribe("mixer.levels", (levels) => void (now = levels));
  try {
    await world.time.sees(() => expect(Object.keys(now?.levels ?? {})).not.toEqual([]), 50, 2_000);
    // Not one of before.
    await world.time.advance(200);
    return now!;
  } finally {
    stop();
  }
}
Then("the meter of {string} is empty", async (world: World, name: string) => {
  const { id } = await mixerSound(world, name);
  expect({ [name]: (await levels(world)).levels[id] }).toEqual({ [name]: 0 });
});

// ------------------------------------------------------------ while I talk

When("I speak", async (world: World) => {
  world.mixer.iSpeak();
  await world.moment();
  // Whoever listens for it hears a few words.
  const client = await world.client();
  await world.time.sees(async () => expect((await client.request("preshow.get", {})).check?.phase ?? "done").toBe("done"), 100, 40_000);
});
const LOWER = "Lower it while I talk";
Given('"Lower it while I talk" is off for every sound in the mixer', async (world: World) => {
  for (const { kind, name } of (await mixerNow(world)).channels) if (kind !== "mic") await world.puts(() => changes(world, name, { duck: 0 }));
});
/** By how much the program that mixes takes each down now, in percent: only while I talk. */
const lowered = async (world: World): Promise<Record<string, number>> => {
  if (!(await levels(world)).talking) throw new Error("The mixer doesn't hear me talk");
  const { channels } = await mixerNow(world);
  const told = world.mixer.told()?.channels ?? [];
  return Object.fromEntries(
    told.filter(({ duck01 }) => duck01 > 0).map(({ id, duck01 }) => [channels.find((one) => one.id === id)!.name, Math.round(duck01 * 100)]),
  );
};
const lowerer = new WeakMap<World, string[]>();
Then("the mixer lowers {string} by {int}%", async (world: World, name: string, by: number) => {
  lowerer.set(world, [...(lowerer.get(world) ?? []), name]);
  expect(await lowered(world)).toMatchObject({ [name]: by });
});
Then("the mixer lowers no other sound", async (world: World) => expect(Object.keys(await lowered(world)).sort()).toEqual([...lowerer.get(world)!].sort()));

// ------------------------------------------------------------ in which scenes

/** A switch of a sound's own, or whether it is heard in a scene. */
When("I turn/turned {switch} {string} for {string} in the mixer", (world: World, on: boolean, what: string, of: string) =>
  world.does(async () => {
    if (what !== LOWER) {
      // The Mixer page has a box for it once ShowSteward has read the scenes from OBS.
      await world.time.sees(async () => expect((await mixerNow(world)).scenes.map(({ name }) => name)).toContain(of), 50, 5_000);
      return heardIn(world, what, of, on);
    }
    const { duck } = await mixerSound(world, of);
    if (duck > 0 === on) throw new Error(`"${LOWER}" is ${on ? "on" : "off"} already for "${of}"`);
    return changes(world, of, { duck: on ? DUCK_START : 0 });
  }),
);
Then("{string} is {switch} for {string} in the mixer", async (world: World, name: string, on: boolean, scene: string) => {
  await world.time.settle();
  expect({ [name]: (await silentIn(world, name)).includes(scene) ? "off" : "on" }).toEqual({ [name]: on ? "on" : "off" });
});
Then("every sound is on for {string} in the mixer", async (world: World, scene: string) => {
  const { uuid } = world.obs.scene(scene);
  const { channels } = await mixerNow(world);
  expect(channels.filter((one) => one.silentIn.includes(uuid)).map(({ name }) => name)).toEqual([]);
});
Given("these are silent in {string}:", async (world: World, scene: string, { rows }: Under) => {
  for (const { sound = "" } of rows) await isSilentIn(world, sound, scene);
});

// ------------------------------------------------------------ my programs

When("I open the program {string}", async (world: World, name: string) => {
  world.mixer.opens(name);
  await world.moment();
});
When("I close the program {string}", async (world: World, name: string) => {
  world.mixer.closes(name);
  await world.moment();
});
Given("the program {string} is making sound", async (world: World, name: string) => {
  await world.mixer.comes();
  world.mixer.opens(name);
  await world.moment();
});
Given("the program {string} is open and silent", async (world: World, name: string) => {
  world.mixer.opens(name, { silent: true });
  await world.moment();
});
Given("the program {string} is closed", async (world: World, name: string) => {
  world.mixer.closes(name);
  await world.moment();
});
Given("{string} is my game in the mixer", async (world: World, name: string) => {
  await world.mixer.comes();
  world.mixer.opens(name);
  await isMyGame(world, name);
  await world.moment();
});
Given("my games in the mixer are:", async (world: World, { rows }: Under) => {
  for (const { game = "" } of [...rows].reverse()) await isMyGame(world, game);
});
/** What is in the list to choose from: only what is open. */
const picked = async (world: World, name: string) => {
  const { apps } = await (await world.client()).request("mixer.choices", {});
  const found = apps.find(({ exe }) => exe === exeOf(name));
  if (!found) throw new Error(`"${name}" isn't there to choose. There are: ${apps.map((one) => one.name).join(" · ")}`);
  return { exe: found.exe, name: found.name };
};
const addsTo = (world: World, row: "Game" | "Music", name: string): Promise<void> =>
  world.does(async () => {
    const mine = await picked(world, name);
    return changes(world, row, { apps: [mine, ...(await mixerSound(world, row)).apps].slice(0, MIXER_LIMITS.picks) });
  });
When("I choose {string} as my game", (world: World, name: string) => addsTo(world, "Game", name));
When("I choose {string} as a music app in the mixer", (world: World, name: string) => addsTo(world, "Music", name));

const REST = "Everything else on this PC";
When("I add {string} to the mixer", (world: World, name: string) =>
  world.does(async (client) => {
    if (name === REST) return client.request("mixer.add", { kind: "rest" });
    if (PROGRAMS[name]) {
      if (!world.mixer.isOpen(name)) world.mixer.opens(name);
      return client.request("mixer.add", { kind: "app", app: await picked(world, name) });
    }
    const { devices } = await client.request("mixer.choices", {});
    const device = devices.find((one) => one.name === name);
    if (!device) throw new Error(`"${name}" isn't there to choose. There are: ${devices.map((one) => one.name).join(" · ")}`);
    return client.request("mixer.add", { kind: "device", device });
  }),
);
When("I take {string} out of the mixer", (world: World, name: string) =>
  world.does(async (client) => {
    const sound = await mixerSound(world, name);
    if (sound.kind === "game" || sound.kind === "music") return changes(world, name, { apps: sound.apps.filter(({ exe }) => exe !== exeOf(name)) });
    const removed = await client.request("mixer.remove", { id: sound.id });
    world.undo = (again) => again.request("mixer.restore", removed);
  }),
);
When("I rename {string} to {string} in the mixer", (world: World, from: string, to: string) => world.does(() => changes(world, from, { name: to })));
Then("{string} is in the mixer", async (world: World, name: string) => expect((await mixerNow(world)).channels.map((one) => one.name)).toContain(name));
Then("the sounds in the mixer are in this order:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  expect((await mixerNow(world)).channels.map(({ name }) => name)).toEqual(rows.map(({ sound }) => sound));
});
/** One the story says nothing of is open too. */
beforeWhen(/^viewers can hear every other program$/, (world) => {
  world.mixer.opens("VLC media player");
  return Promise.resolve();
});
Then("viewers can hear every other program", (world: World) => hears(world, "viewers", "VLC media player"));
Then("viewers hear {string} only once", async (world: World, name: string) => {
  await hears(world, "viewers", name);
  // Longer than either way takes to be put right.
  await world.time.advance(1_000);
  const now = (await heardNow(world, "viewers")).filter((sound) => sound.name === name);
  expect({ [name]: now.length }).toEqual({ [name]: 1 });
});

// ------------------------------------------------------------ what I hear

When("I set {string} to {int} in my headphones", (world: World, name: string, volume: number) =>
  world.does(() => changes(world, name, { ears: { volume, muted: false } })),
);
When("I turn {switch} {string} in my headphones", (world: World, on: boolean, name: string) =>
  world.does(async () => changes(world, name, { ears: { ...(await mixerSound(world, name)).ears, muted: !on } })),
);
Given("Windows has {string} at {int}", async (world: World, name: string, volume: number) => {
  await world.mixer.comes();
  world.mixer.opens(name, { slider: volume / 100 });
  await world.moment();
});
Then("Windows has {string} at {int}", (world: World, name: string, volume: number) =>
  world.time.sees(() => expect({ [name]: Math.round(world.mixer.slider(name) * 100) }).toEqual({ [name]: volume }), 100, 1_000),
);
const moves = async (world: World, name: string, to: number): Promise<void> => {
  world.mixer.moves(name, to);
  await world.time.advance(1_000);
};
When("I set {string} to {int} in Windows", (world: World, name: string, volume: number) => moves(world, name, volume / 100));
When("I mute {string} in Windows", (world: World, name: string) => moves(world, name, 0));
When("I unplug {string}", async (world: World, name: string) => {
  if (!world.mixer.hasMic(name)) return world.sound.unplug(name);
  world.mixer.unplugs(name);
  await world.moment();
});
When("I plug in {string}", async (world: World, name: string) => {
  if (/headphones|speakers/i.test(name)) return world.sound.has(name);
  world.mixer.plugsIn(name);
  // A page that is open looks every two seconds.
  await world.time.advance(2_500);
});
Given("{string} isn't plugged in", async (world: World, name: string) => {
  const { apps, devices } = await (await world.client()).request("mixer.choices", {});
  expect(apps).toBeDefined();
  const [device] = devices;
  await world.puts(() => changes(world, name, { device: device! }));
  world.mixer.unplugs(device!.name);
  await world.moment();
});
/** The music by its page in my headphones, and the alerts by the program that mixes. */
Then("the music and my alerts play for me on {string}", async (world: World, name: string) => {
  const on = name === DEFAULT_OUTPUT ? null : name;
  await world.time.sees(
    () => expect({ music: world.music.me.page()?.device ?? null, alerts: world.mixer.playsOn() }).toEqual({ music: on, alerts: on }),
    100,
    2_000,
  );
});

// ------------------------------------------------------------ music apps, and my VODs

const follow = async (world: World, name: string, on: boolean): Promise<void> => {
  const client = await world.client();
  const { follow: all } = await client.request("otherApps.get", {});
  const id = world.sites.idOf(name);
  world.sites.otherApp(name);
  const others = all.filter((one) => one.id !== id);
  await world.does(() => client.request("otherApps.set", { on: true, follow: on ? [...others, { id, name, exe: exeOf(name) }] : others }));
};
When("I follow {string} on Music's Sources page", (world: World, name: string) => follow(world, name, true));
When("I stop following {string} on Music's Sources page", (world: World, name: string) => follow(world, name, false));
const musicApps = ({ apps, status }: MixerSound): string[] => [...apps, ...(status.followed ?? [])].map(({ name }) => name);
Then("{string} {is} on the Music row", async (world: World, name: string, is: boolean) => {
  await world.time.settle();
  expect({ [name]: musicApps(await mixerSound(world, "Music")).includes(name) }).toEqual({ [name]: is });
});
/** Where in OBS this comes out: what is music has a source of its own, unless the mixer has all. */
const comesFrom = async (world: World, name: string): Promise<string> => {
  await world.mixer.isTold();
  const isApp = PROGRAMS[name] !== undefined;
  if (isApp && !musicApps(await mixerSound(world, "Music")).includes(name)) return MIX;
  if (isApp) return world.mixer.givesMusicBack ? MUSIC : MIX;
  return world.mixer.leaves("music", world.music.viewers.page()?.mixer) === null || world.mixer.givesMusicBack ? MUSIC : MIX;
};
/** Track 2 is my VODs' own. */
const inVods = async (world: World, name: string): Promise<boolean> => {
  await hears(world, "viewers", name);
  await world.time.advance(1_000);
  return tracksOf(world, await comesFrom(world, name))[1]!;
};
Then("{string} is kept out of my VODs", async (world: World, name: string) => expect({ [name]: await inVods(world, name) }).toEqual({ [name]: false }));
Then("{string} is in my VODs", async (world: World, name: string) => expect({ [name]: await inVods(world, name) }).toEqual({ [name]: true }));
Then("{string} comes from ShowSteward Mix in OBS", async (world: World, name: string) => {
  await hears(world, "viewers", name);
  expect({ [name]: await comesFrom(world, name) }).toEqual({ [name]: MIX });
});
Then("ShowSteward Music is silent in OBS", async (world: World) => {
  await world.time.settle();
  // Its source is there, and all that its page plays goes to the mixer, which gives nothing back.
  expect(world.obs.it.inputs.some(isMusic)).toBe(true);
  expect({ goes: world.music.viewers.page()?.mixer != null, "comes back": world.mixer.givesMusicBack }).toEqual({ goes: true, "comes back": false });
});

// ------------------------------------------------------------ games, each with a mix of its own

When("I pick the game {string}", async (world: World, name: string) => {
  const client = await world.client();
  const { games } = await client.request("gameLayouts.get", {});
  const game = games.find((one) => one.name === name);
  if (!game && name !== "Default") throw new Error(`There is no game "${name}". There are: ${games.map((one) => one.name).join(" · ")}`);
  await world.does(() => client.request("gameLayouts.use", { id: game?.id ?? null }));
  await world.moment();
});

// ------------------------------------------------------------ all of it

const how = async (world: World): Promise<unknown> => {
  const { on, channels, headphones, splitMusic } = await mixerNow(world);
  return { on, headphones, splitMusic, channels: channels.map(({ status: _, ...channel }) => channel) };
};
const left = new WeakMap<World, unknown>();
beforeWhen(/^the mixer is as I left it$/, async (world) => void left.set(world, await how(world)));
Then("the mixer is as I left it", async (world: World) => {
  await world.time.settle();
  expect(await how(world)).toEqual(left.get(world));
});

/** Made on the other PC, where the mixer is as the table says; here it is as it was. */
Given("I have the file {string}, with:", async (world: World, name: string, { rows }: Under) => {
  const before = (await how(world)) as { on: boolean };
  const { muted } = await mixerSound(world, "Microphone");
  for (const { what = "", is = "" } of rows) {
    if (what === "The mixer") await mixerIs(world, is === "on");
    else if (what === "Microphone") await world.puts(() => changes(world, what, { muted: is !== "on" }));
    else throw new Error(`Say what "${what}" is in a settings file, in steps/mixer/sounds.ts`);
  }
  const path = await file(world, name);
  const { EXPORT_PARTS } = await import("../../../../packages/protocol/src/index.js");
  await world.puts((client) => client.request("settings.exportProfile", { path, parts: [...EXPORT_PARTS], files: false }));
  if (!before.on) await world.puts((client) => client.request("mixer.switch", { on: false }));
  await world.puts(() => changes(world, "Microphone", { muted }));
});
const file = async (world: World, name: string): Promise<string> => `${await (await world.disk()).folder("D:\\Settings")}/${name}`;
When("I bring in the file {string}", async (world: World, name: string) => {
  const path = await file(world, name);
  await world.does((client) => client.request("settings.importProfile", { path, viewers: true, shared: true }));
});
