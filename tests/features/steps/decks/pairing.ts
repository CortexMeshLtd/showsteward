/** Pairing a phone: the code on the Decks page, what my PC asks, what each device is told, and who can call ShowSteward at all. */
import { expect } from "vitest";
import { at, Given, Then, When } from "../../run/steps.js";
import { alsoAsked } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { toldApp } from "./apps.js";

const Core = at("core");

Given("the Decks page shows a code", (world: World) => world.decks.showsACode());
When("I leave the Decks page", (world: World) => world.decks.leavesPage());
alsoAsked(async (world) => {
  if (world.part !== "decks" || !world.isRunning) return [];
  const client = await world.client();
  const { asking } = (await client.request("remote.get", {})).pairing;
  const answers = (id: string, allow: boolean) => () => client.request("remote.pairAnswer", { id, allow });
  return asking.map(({ id, name }) => ({
    asks: `Allow "${name}" to control ShowSteward?`,
    answers: { Allow: answers(id, true), Refuse: answers(id, false) },
  }));
});

const theCode = (world: World): string => {
  if (world.decks.code === null) throw new Error("The Decks page has shown no code");
  return world.decks.code;
};
/** The one it shows, or has shown: a phone may be slower than the page. */
Core.When("{string} types/typed the code", (world: World, name: string) => world.decks.device(name).types(theCode(world)));
Given("{string} has typed the code", (world: World, name: string) => world.decks.device(name).types(theCode(world)));
Core.When("{string} types the code that {string} used", (world: World, name: string, other: string) =>
  world.decks.device(name).types(world.decks.device(other).typed),
);
/** Six digits that aren't those. */
const wrong = (world: World, i: number): string => String((Number(theCode(world)) + 1 + i) % 1_000_000).padStart(6, "0");
async function guesses(world: World, name: string, times: number): Promise<void> {
  for (let i = 0; i < times; i++) {
    await world.decks.device(name).types(wrong(world, i));
    expect(world.decks.device(name).told).toBe("That code doesn't match. Check the code on your PC and try again.");
  }
}
Given("{string} has typed {int} wrong codes", guesses);
When("{int} strangers on my Wi-Fi each type {int} wrong codes", async (world: World, strangers: number, times: number) => {
  for (let i = 1; i <= strangers; i++) await guesses(world, `Stranger${i} · Chrome`, times);
});

Given("{string} is paired", (world: World, name: string) => world.decks.device(name).isPaired());
When("another {string} is paired", (world: World, name: string) => world.decks.device(`${name} 2`).isPaired());
When("{string} cancels as I am answering {string}", async (world: World, name: string, answer: string) => {
  expect(answer).toBe("Allow");
  const { asking } = (await (await world.client()).request("remote.get", {})).pairing;
  await Promise.all([
    world.decks.device(name).cancels(),
    world.does((client) => client.request("remote.pairAnswer", { id: asking.find((one) => one.name === name)!.id, allow: true })),
  ]);
});
Then("my PC and {string} show the same four digits", async (world: World, name: string) => {
  const { asking } = (await (await world.client()).request("remote.get", {})).pairing;
  const { check } = world.decks.device(name);
  expect(check).toMatch(/^\d{4}$/);
  expect(asking.find((one) => one.name === name)?.check).toBe(check);
});
Then("{string} can press its buttons", async (world: World, name: string) => expect(await world.decks.device(name).canPress()).toBe(true));
Then("{string} can't press its buttons", async (world: World, name: string) => expect(await world.decks.device(name).canPress()).toBe(false));
Then("{string} is told {string}", async (world: World, name: string, words: string) => {
  await world.time.settle();
  expect(toldApp(world, name) ?? world.decks.device(name).told).toBe(words);
});

// ------------------------------------------------------------ who gets an answer at the web deck's address

interface Caller {
  address: string;
  origin?: string;
}
const CALLERS: Record<string, (world: World) => Caller> = {
  "a phone on my home Wi-Fi": (world) => ({ address: world.homeNetwork.address() }),
  "somebody on the internet": () => ({ address: "203.0.113.9" }),
  "another website open on my own PC": () => ({ address: "127.0.0.1", origin: "https://another-website.example" }),
};
const got = new WeakMap<World, string>();
When("{string} opens the web deck's address", async (world: World, who: string) => {
  const caller = CALLERS[who]?.(world);
  if (!caller) throw new Error(`Say who "${who}" is, in steps/decks/pairing.ts`);
  const answer = await world.homeNetwork.call({
    port: await world.decks.webDeckPort(),
    path: "/",
    address: caller.address,
    headers: caller.origin ? { Origin: caller.origin } : {},
  });
  if (!answer) return void got.set(world, "nothing");
  got.set(world, answer.type.startsWith("text/html") ? answer.text : (JSON.parse(answer.text) as { error: { message: string } }).error.message);
});
Then("{string} gets {string}", (world: World, _: string, what: string) => expect(got.get(world)).toBe(what));
