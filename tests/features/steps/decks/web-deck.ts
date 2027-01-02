/** The web deck on my phone and my tablet: what they are told, sliders, a page that is behind, and what is on them (run/decks.ts). */
import { expect } from "vitest";
import { aSwitch } from "../../run/by-name.js";
import { beforeWhen, Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { A_SONG, putOn } from "../shared/music.js";
import { asksFirst } from "./layout.js";

aSwitch(
  "Web deck",
  async (client) => (await client.request("remote.get", {})).lan.enabled,
  (client, on) => client.request("remote.setLan", { enabled: on }),
);

When("I drag {string} to {int} on my phone", (world: World, name: string, value: number) => world.decks.phone.drag(name, value));
When("my phone doesn't know it yet", (world: World) => world.decks.phone.doesntKnowYet());
When("{string} is pressed on my phone without my yes", (world: World, name: string) => world.decks.phone.pressWithoutAYes(name));
When("my phone still shows {string} in the place of {string}, and I press it", (world: World, old: string, now: string) =>
  world.decks.phone.pressWhatWasThere(old, now),
);
When("something on my phone asks to {string}", (world: World, words: string) => world.decks.phone.asksFor(words));
When("I hold down the panic key on my tablet", (world: World) => world.decks.tablet.setsOffPanic());
When("I close the deck on my phone", (world: World) => world.decks.phone.closes());
When("my PC hears nothing from my phone for {time}", (world: World, ms: number) => world.decks.phone.isSilentFor(ms));

Given("my chat filters stop the word {string}", (world: World, text: string) => void world.onTwitch.blocks(text));
/** Music that is turned up or down on a deck is music that is playing. */
const heard = new WeakSet<World>();
beforeWhen(/^the music is at \d+$/, async (world) => {
  if (heard.has(world)) return;
  heard.add(world);
  if ((await world.music.state()).status === "idle") await putOn(world, A_SONG);
  if (world.music.viewersHear().song === null) await world.music.inEveryScene();
});
When("I pause alerts on the dashboard", (world: World) => world.does((client) => client.request("queues.pause", { lane: "alerts" })));
Then("no alert is skipped", async (world: World) => {
  const { entries } = await (await world.client()).request("activity.get", {});
  const lines = entries.map(({ words }) => words.map(({ text }) => text).join(""));
  expect(lines.filter((line) => /skip/i.test(line))).toEqual([]);
});
Then("on every deck, only {string} says {string}", async (world: World, scene: string, words: string) => {
  expect(words).toBe("Live now");
  for (const deck of [world.decks.phone, world.decks.tablet]) await world.time.sees(async () => expect(await deck.liveScenes()).toEqual([scene]), 100, 2_000);
});
Then("my tablet gets only {who}'s message", async (world: World, { name }: { name: string }) => {
  await world.time.advance(1_000);
  expect((await world.decks.tablet.readsChat()).map((line) => line.name)).toEqual([name]);
});

// ------------------------------------------------------------ one of them, on the Decks page

type Device = { id: string; name: string; scopes: ("look" | "control" | "moderate")[] };
const NAMES: Record<string, string> = { "my phone": "iPhone · Safari", "my tablet": "iPad · Safari" };
async function called(world: World, name: string): Promise<Device> {
  const { clients } = await (await world.client()).request("remote.get", {});
  const found = clients.find((one) => one.name === (NAMES[name] ?? name));
  if (!found) throw new Error(`Nothing on the Decks page is called "${name}". There are: ${clients.map((one) => one.name).join(" · ") || "none"}`);
  return found;
}
/** What it may do besides pressing buttons, by the words of its switch. */
const MAY: Record<string, "moderate"> = { "Moderation keys": "moderate" };
When("I turn {switch} {string} for {string}", async (world: World, on: boolean, name: string, whose: string) => {
  if (name === "Ask before running") return asksFirst(world, whose, on);
  const scope = MAY[name];
  if (!scope) throw new Error(`Say what "${name}" is for "${whose}", in steps/decks/web-deck.ts`);
  const { id, scopes } = await called(world, whose);
  await world.does((client) => client.request("remote.updateClient", { id, scopes: on ? [...scopes, scope] : scopes.filter((one) => one !== scope) }));
});
When("I revoke/revoked {string}", async (world: World, name: string) => {
  const { id } = await called(world, name);
  await world.does((client) => client.request("remote.revoke", { id }));
});
Given("I revoked the key {string}", async (world: World, name: string) => {
  const { id } = await called(world, name);
  await world.puts((client) => client.request("remote.revoke", { id }));
});
Then("my paired devices are:", async (world: World, { rows }: { rows: Record<string, string>[] }) => {
  const { clients } = await (await world.client()).request("remote.get", {});
  expect(clients.filter(({ kind }) => kind === "device").map(({ name }) => ({ name }))).toEqual(rows);
});
Then("I have no paired devices", async (world: World) => {
  await world.time.settle();
  const { clients } = await (await world.client()).request("remote.get", {});
  expect(clients.filter(({ kind }) => kind === "device")).toEqual([]);
});
