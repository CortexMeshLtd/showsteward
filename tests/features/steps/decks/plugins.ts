/** ShowSteward's plugins on my Stream Deck and my Loupedeck: finding ShowSteward, dials, and what each is told (run/decks.ts). */
import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

When("my Stream Deck looks for ShowSteward", (world: World) => world.decks.streamDeck.runs());
Given("{string} is too old for the other", (world: World, older: string) => world.decks.streamDeck.isTooOld(older as "plugin" | "ShowSteward"));
Then("the Stream Deck plugin says {string}", (world: World, words: string) =>
  world.time.sees(() => expect(world.decks.streamDeck.says()).toContain(words), 100, 5_000),
);
When("I go to another page of my Stream Deck", (world: World) => world.decks.streamDeck.goesToAnotherPage());

const clicks = async (world: World, name: string, count: number, way: string): Promise<void> => {
  const { streamDeck, loupedeck } = world.decks;
  const by = way === "up" ? count : -count;
  return streamDeck.hasDial(name) ? streamDeck.turn(name, by) : loupedeck.turn(name, by);
};
for (const way of ["up", "down"])
  When(`I turn the dial {string} {int} click(s) ${way}`, (world: World, name: string, count: number) => clicks(world, name, count, way));
When("I turn the dial {string} {int} click(s) up less than a second later", (world: World, name: string, count: number) => clicks(world, name, count, "up"));
When("I press the dial {string}", (world: World, name: string) => world.decks.streamDeck.pushDial(name));

const APPS: Record<string, string> = { "Stream Deck": "stream-deck", Loupedeck: "loupedeck" };
Then("the {string} {is} connected, and its plugin's version is known", async (world: World, name: string, is: boolean) => {
  await world.time.settle();
  const { localApps } = await (await world.client()).request("remote.get", {});
  const app = localApps.find(({ id }) => id === APPS[name]);
  expect({ connected: app?.connected, version: app?.version }).toEqual({ connected: is, version: expect.stringMatching(/^\d+(\.\d+){2,3}$/) as string });
});

When("the Loupedeck plugin starts, with {string} on a dial", async (world: World) => {
  // Longer since the counter was set than chat has to wait before it counts again.
  await world.time.advance(10_000);
  await world.decks.loupedeck.connected();
});
When("the Loupedeck plugin stops", (world: World) => world.decks.loupedeck.stops());
When("my Loupedeck asks what its keys can do", async (world: World) => void (await world.decks.loupedeck.connected()));
Then("my Loupedeck is told of:", async (world: World, { rows }: Under) => {
  const all = await world.decks.loupedeck.isToldOf();
  const now = rows.map(({ kind, name, with: what = "" }) => {
    const found = all.find((one) => one.kind === kind && one.name === name);
    return { kind, name, with: !found ? "it isn't there" : what === "" || found.with.includes(what) ? what : found.with.join(" · ") };
  });
  expect(now).toEqual(rows);
});

/** What OBS has for sound besides what the computer plays, by what I would call it. */
const SOUND: Record<string, string> = { microphone: "wasapi_input_capture" };
Given("OBS has the sources:", async (world: World, { rows }: Under) => {
  const { it } = world.obs;
  // With OBS closed: to ShowSteward they are simply there.
  if (it.running) await world.obs.closes();
  const made = rows.map(({ source = "", kind = "" }) => {
    if (!SOUND[kind]) throw new Error(`Say what a "${kind}" is in OBS, in steps/decks/plugins.ts`);
    return { name: source, uuid: randomUUID(), kind: SOUND[kind], muted: false, active: true };
  });
  it.inputs = [...it.inputs.filter(({ kind }) => !made.some((one) => one.kind === kind)), ...made];
  it.micNames = made.map(({ name }) => name);
  await world.obs.opens();
});
