/** The Now playing card: its settings, the music it is about, and what is on it. The music itself is said as the music part says it. */
import "../chat/blocked.js";
import "../chat/by-name.js";
import "../chat/on-twitch.js";
import "../music/other-apps.js";
import "../music/playing.js";
import "../music/web-player.js";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import type { MusicSettingsView } from "../../../../packages/protocol/src/index.js";
import { press, setting } from "../../run/by-name.js";
import { aPart } from "../../run/seeing.js";
import { beforeWhen, Given, Then, When } from "../../run/steps.js";
import { inWords } from "../../run/theme-looks.js";
import type { World } from "../../run/world.js";
import { haveSongs, label } from "../music/songs.js";
import { pick } from "../shared/music.js";
import { putsThere } from "../shared/on-stream.js";
import { themeCalled } from "../shared/themes.js";

// ------------------------------------------------------------ its settings

type Card = MusicSettingsView["card"];
const cardSetting = (words: string, get: (card: Card) => string, change: (is: string) => Partial<Card>): void =>
  setting(words, {
    get: async (world) => get((await (await world.client()).request("music.getSettings", {})).card),
    set: async (world, to) => (await world.client()).request("music.setSettings", { card: change(to) }),
  });
const NOW_PLAYING = "Now playing";
const ALWAYS = "Always";
const ON_CHANGE = "When the track changes";
cardSetting(
  "When to show it",
  ({ always }) => (always ? ALWAYS : ON_CHANGE),
  (is) => {
    if (is !== ALWAYS && is !== ON_CHANGE) throw new Error(`"When to show it" is "${ALWAYS}" or "${ON_CHANGE}"`);
    return { always: is === ALWAYS };
  },
);
cardSetting(
  "For how long",
  ({ seconds }) => String(seconds),
  (is) => ({ seconds: Number(is) }),
);
cardSetting(
  "Words for a request",
  ({ requestText }) => requestText,
  (requestText) => ({ requestText }),
);
When("I show the Now playing card now", (world: World) => world.does((client) => client.request("music.showCard", {})));

/** It kept the theme with the card's other settings. */
Given("an older ShowSteward drew the Now playing card in the theme {string}", async (world: World, name: string) => {
  const theme = await themeCalled(world, name);
  await world.puts((client) => client.request("music.setSettings", { card: { artist: true } }));
  await world.closeShowSteward();
  const file = path.join(await world.dir(), "data", "settings", "music.json");
  const kept = JSON.parse(await readFile(file, "utf8")) as { data: { card: Record<string, unknown> } };
  kept.data.card.theme = theme;
  await writeFile(file, JSON.stringify(kept));
});
Then("the settings of {string} have no theme to choose", async (world: World, name: string) => {
  if (name !== "Now playing") throw new Error(`Say where the settings of "${name}" are, in steps/overlays/now-playing.ts`);
  const { card } = await (await world.client()).request("music.getSettings", {});
  expect(Object.keys(card)).toContain("requestText");
  expect(Object.keys(card).filter((key) => /theme|look/i.test(key))).toEqual([]);
});

// ------------------------------------------------------------ what is on it

aPart("Cover", ({ now }) => ((now?.pieces?.cover ?? []).length > 0 ? "yes" : "none"), "now-playing");
aPart("Under the artist", ({ now }) => String(now?.texts.requested ?? ""), "now-playing");
aPart("Mark", ({ now }) => (now?.classes.includes("test") ? "Test" : ""), "now-playing");

Then("nothing sent to my overlay has {string}", (world: World, words: string) => {
  const all = world.overlay.sent;
  if (all.length === 0) throw new Error("My overlay was sent nothing at all");
  const found = all.find((one) => one.includes(words));
  if (found) throw new Error(`It was sent: …${found.slice(Math.max(0, found.indexOf(words) - 150), found.indexOf(words) + 100)}…`);
});

/** It stays there while the song plays, for whatever the story does to it. */
putsThere(NOW_PLAYING, async (world, words, rows) => {
  const has = (what: string): string | undefined => rows.find((row) => row.what === what)?.is;
  const song = has("Title") ?? words;
  if (!song) throw new Error(`Say which song "${NOW_PLAYING}" has`);
  await world.overlay.hasWidget("now-playing");
  await haveSongs(world, [{ song, artist: has("Artist") ?? "", label: "Play on stream", cover: has("Cover") ?? "yes" }]);
  await world.puts((client) => client.request("music.setSettings", { card: { always: true } }));
  await world.music.ready();
  const selection = await pick(world, song);
  await world.puts((client) => client.request("music.play", { selection }));
  await world.time.advance(2_000);
});

// ------------------------------------------------------------ how it looks (@real-overlay)

const styleOf = async (world: World, selector: string, style: string): Promise<string> => {
  const [it] = await world.realOverlay.looksLike(selector, [style]);
  if (!it) throw new Error(`The card has no "${selector}" that can be seen`);
  return it.style[style] ?? "";
};
aPart(
  "Words",
  async (_seen, world) => {
    const [, ...rgb] = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(await styleOf(world, ".title", "color")) ?? [];
    return inWords(`#${rgb.map((one) => Number(one).toString(16).padStart(2, "0")).join("")}`, "clean");
  },
  "now-playing",
);
aPart("Corners", async (_seen, world) => (parseFloat(await styleOf(world, ".card", "border-top-left-radius")) === 0 ? "square" : "round"), "now-playing");

interface Size {
  card: number;
  words: number;
}
const sizeNow = async (world: World): Promise<Size> => {
  const [card] = await world.realOverlay.looksLike(".card");
  if (!card) throw new Error("There is no card on stream");
  return { card: card.box.bottom - card.box.top, words: parseFloat(await styleOf(world, ".title", "font-size")) };
};
const sizeWas = new WeakMap<World, Size>();
beforeWhen(/^on stream, "Now playing" is [\d.]+ times as big$/, async (world) => {
  sizeWas.set(world, await sizeNow(world));
});
Then("on stream, {string} is {float} times as big", async (world: World, name: string, times: number) => {
  expect(name).toBe(NOW_PLAYING);
  const [was, is] = [sizeWas.get(world)!, await sizeNow(world)];
  for (const what of ["card", "words"] as const) expect(is[what] / was[what], `the ${what}: ${was[what]} px, and now ${is[what]} px`).toBeCloseTo(times, 1);
});

// ------------------------------------------------------------ the music

Given("no music is playing", async (world: World) => expect((await world.music.state()).status).toBe("idle"));
When("I pause the music", (world: World) => press(world, "Pause"));
When("I play the music again", (world: World) => press(world, "Play"));
/** With the button beside it in the queue, when it waits there: it keeps who asked for it. */
When("I skip to {string}", async (world: World, song: string) => {
  await world.music.ready();
  const client = await world.client();
  const { items } = await client.request("music.getQueue", {});
  const waiting = items.find(({ track }) => track.title === song);
  const goesOn = (answer: Promise<unknown>): Promise<unknown> => (slow.get(world)?.has(song) ? Promise.resolve() : answer);
  // The answer comes once it is heard, and the story goes on before then.
  if (!waiting) {
    const selection = await pick(world, song);
    return world.does(() => goesOn(client.request("music.play", { selection })));
  }
  await client.request("music.queueMove", { key: waiting.key, toIndex: 0 });
  const { status } = await world.music.state();
  await world.does(() => goesOn(client.request("music.control", { action: status === "idle" ? "play" : "next" })));
});
/** Its drive has to wake up first. */
const slow = new WeakMap<World, Set<string>>();
Given("{string} takes {int} seconds to load", async (world: World, song: string, seconds: number) => {
  (await world.disk()).isAsleep(world.music.files.get(song)!, seconds * 1_000);
  slow.set(world, new Set([...(slow.get(world) ?? []), song]));
});
When("I mark {string} as {string}", async (world: World, song: string, words: string) => {
  await label(world, song, words);
  await world.time.settle();
});

// ------------------------------------------------------------ a site, and another app

const SITE = "Epidemic Sound";
When("Epidemic Sound plays in the web player, with no title yet", async (world: World) => {
  world.sites.site(SITE).shares = false;
  await world.sites.play(SITE);
  await world.time.settle();
});
const says = (world: World, title: string, artist: string): Promise<void> => {
  world.sites.site(SITE).shares = true;
  return world.sites.playsSong(SITE, title, artist);
};
When("the web player's site says it plays {string}", (world: World, title: string) => says(world, title, ""));
When("the web player's site says it plays {string} by {string}", says);
When("{string} stops", async (world: World, name: string) => {
  world.sites.otherAppStops(name);
  await world.time.settle();
});
/** From the apps that play something now. */
When("I add the app {string}", async (world: World, name: string) => {
  const client = await world.client();
  const { follow } = await client.request("otherApps.get", {});
  const id = world.sites.idOf(name);
  await world.does(() => client.request("otherApps.set", { follow: [...follow, { id, name, exe: id.toLowerCase() }] }));
});
Then("ShowSteward hasn't asked Windows what is playing", async (world: World) => {
  await world.time.settle();
  expect(world.tray.says("media") ?? "off").toBe("off");
});
