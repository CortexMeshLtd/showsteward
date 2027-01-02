/** The mixer: its sounds, and how loud viewers and I hear each. The program that mixes is a pretend one (run/mixer-world.ts). */
import { expect } from "vitest";
import { MIXER_LIMITS, type MixerState } from "../../../../packages/protocol/src/index.js";
import { alsoHeard } from "../../run/hearing.js";
import { exeOf, isGame, PROGRAMS } from "../../run/mixer-world.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { viewersHear } from "./music.js";

export const mixerIs = async (world: World, on: boolean): Promise<void> => {
  await world.mixer.comes();
  // It has been on for a while: OBS has its page.
  if (on && world.mixer.waitsForMe) world.mixer.loads();
  if ((await mixerNow(world)).on === on) return;
  if (on) await world.obs.opens();
  await world.puts((client) => client.request("mixer.switch", { on }));
  await world.time.sees(async () => expect((await mixerNow(world)).on).toBe(on));
};
Given("the mixer is {switch}", mixerIs);
async function turn(world: World, on: boolean): Promise<void> {
  await world.mixer.comes();
  if (on && !world.obs.spokenOf) await world.obs.opens();
  if (on && world.mixer.waitsForMe) {
    // It waits for OBS, and the story goes on meanwhile.
    void world.does((client) => client.request("mixer.switch", { on }));
    await world.time.sees(() => expect(world.mixer.source()).not.toBeNull(), 50, 5_000);
    return world.time.advance(1_000);
  }
  await world.does((client) => client.request("mixer.switch", { on }));
  // One that can't is a story about what I am told then.
  const told = world.toCome.some((text) => text.startsWith("I am told"));
  if (!told && (await mixerNow(world)).on !== on) throw new Error(`The mixer doesn't go ${on ? "on" : "off"}: ${world.answered.join(" · ")}`);
}
When("I turn/turned {switch} the mixer", turn);
Then("the mixer is {switch}", async (world: World, on: boolean) => {
  await world.time.settle();
  expect((await mixerNow(world)).on).toBe(on);
});
When("the mixer can't run on this computer", (world: World) => world.mixer.has(undefined));

// ------------------------------------------------------------ its sounds

export type MixerSound = MixerState["channels"][number];
export const mixerNow = async (world: World): Promise<MixerState> => (await world.client()).request("mixer.get", {});
/** By its own name, or by a program or a device whose sound it has. */
const find = (channels: readonly MixerSound[], name: string): MixerSound | undefined =>
  channels.find((one) => one.name === name) ??
  channels.find(({ apps, status, device }) => device?.name === name || [...apps, ...(status.followed ?? [])].some(({ exe }) => exe === PROGRAMS[name]));
export async function mixerSound(world: World, name: string): Promise<MixerSound> {
  const { channels } = await mixerNow(world);
  const found = find(channels, name);
  if (!found) throw new Error(`The mixer has no sound "${name}". It has: ${channels.map((one) => one.name).join(" · ")}`);
  return found;
}
export const changes = async (
  world: World,
  name: string,
  change: Partial<Pick<MixerSound, "name" | "volume" | "muted" | "ears" | "duck" | "even" | "apps" | "device" | "voice">>,
) => {
  const { id } = await mixerSound(world, name);
  return (await world.client()).request("mixer.update", { id, change });
};
/** This program is one of my games, beside those that are already. */
export async function isMyGame(world: World, name: string): Promise<void> {
  const { apps } = await mixerSound(world, "Game");
  const mine = { exe: exeOf(name), name };
  await world.puts(() => changes(world, "Game", { apps: [mine, ...apps.filter(({ exe }) => exe !== mine.exe)].slice(0, MIXER_LIMITS.picks) }));
}
/** It is in the mixer and can be heard: one that isn't there yet is a program of mine. */
async function haveSound(world: World, called: string): Promise<MixerSound> {
  const name = called === "Game" && (await mixerSound(world, "Game")).apps.length === 0 ? "Minecraft" : called;
  if (PROGRAMS[name]) {
    if (!world.mixer.isOpen(name)) world.mixer.opens(name);
    if (!find((await mixerNow(world)).channels, name)) {
      if (isGame(name)) await isMyGame(world, name);
      else await world.puts((client) => client.request("mixer.add", { kind: "app", app: { exe: exeOf(name), name } }));
    }
  }
  return mixerSound(world, called);
}
const EFFECTS = "Effect sounds";
export async function hasVolume(world: World, name: string, volume: number, more: Partial<Pick<MixerSound, "muted">> = {}): Promise<void> {
  if (name === EFFECTS) return void (await world.puts((client) => client.request("alertAudio.set", { effectVolume: volume })));
  await haveSound(world, name);
  await world.puts(() => changes(world, name, { volume, ...more }));
}
export const volumeOf = async (world: World, name: string): Promise<number> =>
  name === EFFECTS ? (await (await world.client()).request("alertAudio.get", {})).effectVolume : (await mixerSound(world, name)).volume;
export async function heardIn(world: World, name: string, scene: string, heard: boolean): Promise<unknown> {
  const { id } = await mixerSound(world, name);
  return (await world.client()).request("mixer.setScene", { id, scene: world.obs.scene(scene).uuid, heard });
}
/** The names of the scenes it isn't heard in. */
export const silentIn = async (world: World, name: string): Promise<string[]> => {
  if (name === EFFECTS) return [];
  const { silentIn: scenes } = await mixerSound(world, name);
  return world.obs.it.scenes.filter(({ uuid }) => scenes.includes(uuid)).map((scene) => scene.name);
};
export async function isSilentIn(world: World, name: string, scene: string): Promise<void> {
  await world.obs.hasScene(scene);
  await world.puts(() => heardIn(world, name, scene, false));
}
Given("{string} is silent in {string} in the mixer", isSilentIn);

/** What each is called, also while no ShowSteward runs: to ask would start one. */
const names = new WeakMap<World, ReadonlyMap<string, string>>();
async function named(world: World): Promise<ReadonlyMap<string, string>> {
  if (world.isRunning) names.set(world, new Map((await mixerNow(world)).channels.map(({ id, name }) => [id, name])));
  return names.get(world) ?? new Map<string, string>();
}
alsoHeard(async (world, who) => {
  if (!world.mixer.isThere) return [];
  return who === "viewers" ? world.mixer.viewersHear(await named(world)) : world.mixer.iHear(await named(world));
});

const HEADINGS = ["sound", "volume", "silent in"];
export const listed = (cell = ""): string[] => cell.split(", ").filter(Boolean);
export const onlyThese = (row: Record<string, string>, headings: readonly string[]): void => {
  const strange = Object.keys(row).filter((heading) => !headings.includes(heading));
  if (strange.length > 0) throw new Error(`Say what "${strange.join(", ")}" is of a sound in the mixer`);
};
Given("the mixer has:", async (world: World, { rows }: Under) => {
  for (const row of rows) {
    onlyThese(row, HEADINGS);
    const { sound = "", volume = "" } = row;
    await hasVolume(world, sound, Number(volume), { muted: false });
    for (const scene of listed(row["silent in"])) {
      await world.obs.hasScene(scene);
      await world.puts(() => heardIn(world, sound, scene, false));
    }
  }
});
Then("the mixer has:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const now = [];
  for (const row of rows) {
    onlyThese(row, HEADINGS);
    const { sound = "" } = row;
    const scenes = "silent in" in row ? { "silent in": (await silentIn(world, sound)).join(", ") } : {};
    now.push({ sound, volume: String(await volumeOf(world, sound)), ...scenes });
  }
  expect(now).toEqual(rows);
});
/** A sound of the mixer's, a program of mine that is in it from then on, or a song. */
const canBeHeard = async (world: World, name: string, volume?: number): Promise<void> => {
  const isSound = PROGRAMS[name] !== undefined || find((await mixerNow(world)).channels, name) !== undefined;
  if (!isSound) {
    if (volume !== undefined) await hasVolume(world, "Music", volume);
    return viewersHear(world, name);
  }
  if (volume !== undefined) return hasVolume(world, name, volume, { muted: false });
  await haveSound(world, name);
  await world.puts(() => changes(world, name, { muted: false }));
};
Given("viewers can hear {string}", (world: World, name: string) => canBeHeard(world, name));
Given("viewers can hear {string} at {int}", canBeHeard);
Given("viewers can't hear {string} in the scene on air", async (world: World, name: string) => {
  const { id } = await haveSound(world, name);
  const { onAir } = await mixerNow(world);
  if (onAir === null) throw new Error("No scene is on air");
  await world.puts((client) => client.request("mixer.setScene", { id, scene: onAir, heard: false }));
});
for (const [is, muted] of [
  ["is", true],
  ["isn't", false],
] as const)
  Given(`{string} ${is} muted in the mixer`, async (world: World, name: string) => {
    await haveSound(world, name);
    await world.puts(() => changes(world, name, { muted }));
  });
for (const [what, muted] of [
  ["mute", true],
  ["unmute", false],
] as const)
  When(`I ${what} {string} in the mixer`, (world: World, name: string) => world.does(() => changes(world, name, { muted })));
Given("{string} is at {int} in my headphones", async (world: World, name: string, volume: number) => {
  await haveSound(world, name);
  await world.puts(() => changes(world, name, { ears: { volume, muted: false } }));
  // Before anything else is changed: a program that is new to it would come together with this.
  await world.mixer.isTold();
});
/** As the program that mixes has it, and Windows' own slider of each program with it. */
Then("{string} is at {int} in my headphones", async (world: World, name: string, volume: number) => {
  // Moved in Windows, it is taken over once it has been still for a moment.
  await world.time.sees(
    async () => {
      const { id, apps, ears } = await mixerSound(world, name);
      const sliders = apps.filter((app) => world.mixer.isOpen(app.name)).map((app) => world.mixer.slider(app.name));
      const told = world.mixer.told()?.channels.find((one) => one.id === id)?.ears01 ?? 0;
      expect([ears.volume, ...[told, ...sliders].map((loud) => Math.round(loud * 100))]).toEqual([volume, volume, ...sliders.map(() => volume)]);
    },
    100,
    1_000,
  );
});
