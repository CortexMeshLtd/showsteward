/** The icons in the main window's bar: what each says and shows, and the panel that opens beside it. */
import { expect } from "vitest";
import { MAIN_ICONS } from "../../../../packages/protocol/src/index.js";
import { canBeAsked } from "../../run/asked.js";
import { aSwitch } from "../../run/by-name.js";
import { at, shape, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { mixerIs } from "../shared/mixer.js";
import { liveFor } from "../shared/stream.js";

const Page = at("screen");
const here = (world: World) => world.windows.front();
const lessMotion = new WeakSet<World>();

/** "is playing", "are playing" and the like of my music, as an outline has them. */
shape("so", /"[^"]*"/, (said) => said.slice(1, -1));

Page.Given("every icon is in the bar", (world: World) =>
  world.puts((client) => client.request("settings.set", { area: "main-icons", value: { icons: [...MAIN_ICONS] } })),
);
/** By its name, whatever it says beside it: "Music. Playing: …". */
const icon = async (world: World, name: string) => {
  const it = (await world.windows.show("dashboard")).page
    .locator(".rail-item")
    .and(world.windows.front().page.getByRole("button", { name: new RegExp(`^${name}([.:,] |$)`) }));
  await it.waitFor({ state: "visible" });
  return it;
};
const panelOf = (world: World, name: string) => here(world).page.getByRole("dialog", { name, exact: true });
Page.When("I press the {string} icon", async (world: World, name: string) => {
  await (await icon(world, name)).click();
  await world.moment();
});
Page.Then("the {string} icon says {string}", async (world: World, name: string, words: string) => {
  await world.moment();
  expect(await (await icon(world, name)).getAttribute("aria-label")).toBe(words);
});
/** It is there, and wakes up later: pressing it opens nothing. */
Page.Then("I can't press the {string} icon", async (world: World, name: string) => {
  const it = await icon(world, name);
  expect(await it.getAttribute("aria-disabled")).toBe("true");
  const { x, y, width, height } = (await it.boundingBox())!;
  await here(world).page.mouse.click(x + width / 2, y + height / 2);
  await isOpen(world, name, false);
});
const isOpen = async (world: World, name: string, open: boolean): Promise<void> => {
  await world.moment();
  expect({ name, open: await panelOf(world, name).isVisible() }).toEqual({ name, open });
};
Page.Then("the {string} icon's panel opens", (world: World, name: string) => isOpen(world, name, true));
Page.Then("the {string} icon's panel is open", (world: World, name: string) => isOpen(world, name, true));
Page.Then("the {string} icon's panel closes", (world: World, name: string) => isOpen(world, name, false));

/** The one on the dashboard, and the one its icon opens over it. */
const bothSay = async (world: World, name: string, words: string[]): Promise<void> => {
  await world.moment();
  const { page } = here(world);
  const beside = panelOf(world, name);
  const onBoard = page.locator(".dash-cell").filter({ has: page.locator(".panel-head").getByRole("heading", { name, exact: true }) });
  expect({ onTheDashboard: await onBoard.count(), beside: await beside.count() }).toEqual({ onTheDashboard: 1, beside: 1 });
  for (const one of [onBoard, beside])
    for (const word of words) {
      // "Deaths: 4": a count is a button there, and is read out so.
      // "Play": so is a button that is only a picture.
      const isButton = (await here(world).names(["button"], one)).some((button) => button === word || button.startsWith(`${word}. `));
      if (!isButton) await here(world).says(word, one);
    }
};
Page.Then("both {panel} panels say {string}", (world: World, name: string, words: string) => bothSay(world, name, [words]));
Page.Then("both {panel} panels say:", (world: World, name: string, { rows }: Under) =>
  bothSay(
    world,
    name,
    rows.map(({ words = "" }) => words),
  ),
);
Page.Then("both {panel} panels say how long I've been live", async (world: World, name: string) => {
  await world.moment();
  const { page } = here(world);
  const seconds = (said: string): number => said.split(":").reduce((all, part) => all * 60 + Number(part), 0);
  const now = seconds(await liveFor(world));
  for (const one of [
    page.locator(".dash-cell").filter({ has: page.locator(".panel-head").getByRole("heading", { name, exact: true }) }),
    panelOf(world, name),
  ]) {
    const [said = ""] = /\d+:\d\d:\d\d/.exec(await one.innerText()) ?? [];
    // The page counts once a second, so it is a second behind at the most.
    expect([now, now - 1], `"${said}"`).toContain(seconds(said));
  }
});
Page.When("I press {string} on the {string} icon's panel", async (world: World, button: string, name: string) => {
  await panelOf(world, name).getByRole("button", { name: button, exact: true }).click();
  await world.moment();
});
Page.Then("I {can} change {string} on the {string} icon's panel", async (world: World, can: boolean, slider: string, name: string) =>
  expect(await panelOf(world, name).getByRole("slider", { name: slider, exact: true }).isEnabled()).toBe(can),
);
/** From its top to its foot. */
Page.Then("the Music panel has:", async (world: World, { rows }: Under) => {
  const panel = panelOf(world, "Music");
  const tops: { what: string; top: number; bottom: number }[] = [];
  for (const { what = "" } of rows) {
    const it = /^the cover of /.test(what)
      ? panel.locator(".rail-now > :first-child")
      : panel
          .getByRole("button", { name: what, exact: true })
          .or(panel.getByRole("radio", { name: what, exact: true }))
          .or(panel.getByRole("tab", { name: what, exact: true }))
          .or(panel.getByText(what, { exact: true }))
          .filter({ visible: true });
    if ((await it.count()) === 0) throw new Error(`The panel has no "${what}"`);
    const { y, height } = (await it.first().boundingBox())!;
    tops.push({ what, top: Math.round(y), bottom: Math.round(y + height) });
  }
  // Two on one line are at the same height.
  const wrong = tops.filter(({ top, bottom }, i) => i > 0 && bottom <= tops[i - 1]!.top && top < tops[i - 1]!.top);
  expect(wrong).toEqual([]);
});
Page.When("I ask Windows for less motion", (world: World) => void lessMotion.add(world));
Page.Then("the Mixer panel has these sounds:", async (world: World, { rows }: Under) => {
  await world.moment();
  const lines = await panelOf(world, "Mixer")
    .locator(".mx-panel-rows > li")
    .evaluateAll((all) =>
      (all as unknown as { querySelector(selector: string): { innerText: string } | null }[]).map((line) => ({
        name: line.querySelector(".mx-panel-name")?.innerText.trim() ?? "",
        volume: line.querySelector(".mx-value")?.innerText.trim() ?? "",
        mute: line.querySelector("button.mx-mute") ? "yes" : "",
        level: line.querySelector("[data-meter], .mx-meter, .mx-level") ? "yes" : "",
      })),
    );
  const sounds: Record<string, string>[] = [];
  for (const { name, volume, mute, level } of lines) {
    if (name === "Effects") sounds.at(-1)!["under it"] = name;
    else sounds.push({ sound: name, "volume for viewers": volume, mute, level, "under it": "" });
  }
  expect(sounds).toEqual(rows);
});
const WITHOUT_MIXER: Record<string, (world: World) => Promise<unknown>> = {
  "not set up": (world) => mixerIs(world, false),
  "set up and switched off": async (world) => {
    await mixerIs(world, true);
    await world.puts((client) => client.request("mixer.switch", { on: false }));
  },
  "not possible, on a Mac": async (world) => {
    await mixerIs(world, false);
    world.options.mixerForTests = { ...world.options.mixerForTests!, platform: "darwin" };
    // It asks what computer this is as it starts.
    await world.keepInstead("mixer-here", (kept) => kept);
  },
};
Page.Given("the mixer is {string}", async (world: World, how: string) => {
  const is = WITHOUT_MIXER[how];
  if (!is) throw new Error(`Say how the mixer is "${how}", in steps/shell/bar.ts`);
  await is(world);
});
/** What a counter's row has, by what each is called there. */
const ON_A_COUNTER: Record<string, (name: string) => string> = {
  "one fewer": (name) => `Take 1 away from ${name}`,
  "the number": (name) => `${name}: `,
  "one more": (name) => `Add 1 to ${name}`,
};
Page.Then("on each of these I can press:", async (world: World, { rows }: Under) => {
  for (const { on = "", buttons = "" } of rows) {
    const row = panelOf(world, "Counters").getByRole("listitem").filter({ hasText: on });
    for (const what of buttons.split(", ")) {
      const button = ON_A_COUNTER[what];
      if (!button) throw new Error(`Say what "${what}" is called, in steps/shell/bar.ts`);
      expect({ on, what, can: await here(world).canPress(button(on), row) }).toEqual({ on, what, can: true });
    }
  }
});

/** What is drawn there, in words. */
async function looks(world: World, name: string): Promise<string> {
  const it = await icon(world, name);
  const drawn = it.locator(".rail-music");
  if ((await drawn.count()) === 0)
    return (await it.getAttribute("aria-disabled")) === "true"
      ? "grey"
      : (await it
          .locator(".rail-count")
          .innerText()
          .catch(() => "")) || "no number";
  const [mark, badge] = [await drawn.getAttribute("data-mark"), await drawn.getAttribute("data-badge")];
  if (mark === "paused") return "a pause sign";
  const ring = drawn.locator("circle[pathLength]");
  const full = (await ring.count()) === 0 ? 0 : Number((await ring.getAttribute("stroke-dasharray"))!.split(" ")[0]);
  const bars = await drawn.locator(".rail-music-bars i").count();
  // The windows are told to show less motion, so that a picture of one is always the same: here it is as Windows comes, unless I asked.
  await here(world).page.emulateMedia({ reducedMotion: lessMotion.has(world) ? "reduce" : "no-preference" });
  const moving = await drawn
    .locator(".rail-music-bars i")
    .first()
    .evaluate((el) => (globalThis as unknown as { getComputedStyle(of: unknown): { animationName: string } }).getComputedStyle(el).animationName !== "none");
  const three = `${bars === 3 ? "three" : bars} ${moving ? "moving" : "still"} bars`;
  if (badge === "me") return `${three}, with headphones in the corner`;
  if (badge === "bad") return `${three}, with a warning sign`;
  return `${three}, in ${full === 0 ? "an empty ring" : Math.abs(full - 50) <= 2 ? "a ring that is half full" : `a ring that is ${full} % full`}`;
}
Page.Then("the {string} icon shows {string}", async (world: World, name: string, picture: string) => {
  await world.moment();
  if (picture === "the plain Music icon") return expect(await (await icon(world, name)).locator(".rail-music").count()).toBe(0);
  expect(await looks(world, name)).toBe(picture);
});

// ------------------------------------------------------------ my music

const SONG_SECONDS = 200;
/** One song of an artist's, as an outline has it. */
const MUSIC: Record<string, (world: World, song: string) => Promise<unknown>> = {
  "playing, half way through": (world) => world.time.advance((SONG_SECONDS / 2) * 1_000),
  paused: (world) => world.puts((client) => client.request("music.control", { action: "pause" })),
  "playing, with ShowSteward Music gone from OBS": (world) => world.obs.scenes([{ scene: "Gaming", sources: ["Webcam"] }]),
  "playing, with Send music to stream off": (world) => world.puts((client) => client.request("music.setMode", { sendToStream: false })),
};
Page.Given("my music is {string} by {string}, {so}", async (world: World, song: string, artist: string, how: string) => {
  const goesOn = MUSIC[how];
  const only = how === "in my library, and not playing";
  // A site of the web player: ShowSteward knows what it plays, and not how long that is.
  if (how === "playing, from a web radio with no length") return world.sites.playsSong("Moss Radio", song, artist);
  if (!goesOn && !only) throw new Error(`Say how my music is "${how}", in steps/shell/bar.ts`);
  await world.music.have([{ title: song, tags: { title: song, artist }, seconds: SONG_SECONDS }]);
  if (only) return;
  await world.music.ready();
  const track = await world.music.key(song);
  await world.puts((client) => client.request("music.play", { selection: { kind: "tracks", tracks: [track] } }));
  await world.time.sees(async () => expect((await world.music.state()).status).toBe("playing"), 100, 5_000);
  await goesOn!(world, song);
});
canBeAsked<{ selection: { kind: string; tracks?: { provider: string; id: string }[]; id?: string } }>("Play", "music.play", {
  with: async ({ selection }, world) => {
    const client = await world.client();
    if (selection.kind === "playlist") {
      const { playlists } = await client.request("music.getPlaylists", {});
      return { playlist: playlists.find(({ id }) => id === selection.id)?.name };
    }
    if (selection.kind === "favourites") return { playlist: "Favourites" };
    const [key] = selection.tracks ?? [];
    if (!key) return {};
    return {
      song: (await client.request("musicLibrary.songs", { limit: 200 })).tracks.find(({ id, provider }) => id === key.id && provider === key.provider)?.title,
    };
  },
});

// ------------------------------------------------------------ who is there, and what waits

canBeAsked<{ action: string; user: { name: string } }>("Ban", "chat.moderate", {
  is: ({ action }) => action === "ban",
  with: ({ user }) => ({ Who: user.name }),
});
aSwitch(
  "Starter music",
  async (client) => (await client.request("musicLibrary.sources", {})).starter?.on === true,
  // A copy that comes with none has it off.
  async (client, on) => ((await client.request("musicLibrary.sources", {})).starter ? client.request("musicLibrary.setStarter", { on }) : null),
);
Page.Given("I have no music of my own", async (world: World) => {
  const { sources } = await (await world.client()).request("musicLibrary.sources", {});
  expect(sources.filter(({ provider }) => provider === "local")).toEqual([]);
});
