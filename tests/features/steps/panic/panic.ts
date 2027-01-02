/** The panic button in the Core: set off and undone from everywhere, what its steps say, and what is held meanwhile. */
import { expect } from "vitest";
import { panicCounts, type DeckInfo, type DeckPanic, type PanicState } from "../../../../packages/protocol/src/index.js";
import type { WebDeck } from "../../run/decks.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { idOf, panicNow } from "../shared/panic.js";

const Core = at("core");
const reaches = (world: World, phase: PanicState["phase"]): Promise<void> =>
  world.time.sees(async () => expect((await panicNow(world)).phase).toBe(phase), 100, 60_000);

// ------------------------------------------------------------ from where

/** Its panic key, as its page asks it. */
const onDeck = async (deck: WebDeck, what: DeckPanic): Promise<void> => {
  await deck.connected();
  await deck.ask("/deck/panic", what);
};
type Does = "press" | "undo";
const HOTKEY: Record<Does, string> = { press: "Set off the panic button", undo: "Undo the panic button" };
const asks =
  (from: "dashboard" | "studio" | "tray") =>
  (world: World, what: Does): Promise<void> =>
    world.does((client) => client.request(`panic.${what}`, { from }));
const FROM: Record<string, (world: World, what: Does) => Promise<unknown>> = {
  "the dashboard": asks("dashboard"),
  "the Studio": asks("studio"),
  "the tray menu": asks("tray"),
  "a hotkey": async (world, what) => {
    await world.decks.keyboard.press(HOTKEY[what]);
    // Twice, as it is until I choose otherwise.
    if (what === "press" && (await panicNow(world)).pressAgainUntil !== null) await world.decks.keyboard.press(HOTKEY[what]);
  },
  "my deck": ({ decks }, what) => onDeck(decks.phone, { do: what }),
  "my phone": ({ decks }, what) => onDeck(decks.phone, { do: what }),
  "my tablet": ({ decks }, what) => onDeck(decks.tablet, { do: what }),
};
const from = async (world: World, where: string, what: Does): Promise<void> => {
  const does = FROM[where];
  if (!does) throw new Error(`Panic can be set off from: ${Object.keys(FROM).join(" · ")}, and not from "${where}"`);
  await does(world, what);
  await world.time.settle();
  // Each step has its go, and what it began is over. One that was refused changes nothing.
  const { phase } = await panicNow(world);
  if (phase === "running") await reaches(world, "on");
  if (phase === "undoing") await reaches(world, "undone");
};
When("I set off panic from {string}", (world: World, where: string) => from(world, where, "press"));
When("I undo panic from {string}", (world: World, where: string) => from(world, where, "undo"));

/** Its keys are chosen as I first press it (run/decks.ts), so there is one as soon as it has some. */
Given("I have a hotkey for {string}", (world: World, name: string) => world.decks.keyboard.set(name, "Ctrl + Alt + U"));
When("I press the hotkey for {string}", (world: World, name: string) => world.decks.keyboard.press(name));

// ------------------------------------------------------------ in a hurry

/** Whether each step is done by then or not. */
When("I set off panic, and {int} second(s) pass(es)", async (world: World, seconds: number) => {
  await world.does((client) => client.request("panic.press", { from: "dashboard" }));
  await world.time.advance(seconds * 1_000);
});
/** At once: no step but the first has had its turn. */
When("I set off panic, and undo it before the scene has changed", async (world: World) => {
  await world.does((client) => client.request("panic.press", { from: "dashboard" }));
  await world.does((client) => client.request("panic.undo", { from: "dashboard" }));
  await reaches(world, "undone");
});
When("I undo panic, and close ShowSteward before that is done", async (world: World) => {
  await world.does((client) => client.request("panic.undo", { from: "dashboard" }));
  expect((await panicNow(world)).phase, "panic, as I close ShowSteward").toBe("undoing");
  await world.closeShowSteward();
});
When("I undo panic, and set it off again before that is done", async (world: World) => {
  await world.does((client) => client.request("panic.undo", { from: "dashboard" }));
  await world.time.advance(1_000);
  expect((await panicNow(world)).phase, "panic, a second after Undo").toBe("undoing");
  await world.does((client) => client.request("panic.press", { from: "dashboard" }));
});

// ------------------------------------------------------------ one at a time

const putsBack = async (world: World, ids: readonly string[]): Promise<void> => {
  for (const id of ids) await world.does((client) => client.request("panic.putBack", { id }));
  await world.time.sees(async () => expect((await panicNow(world)).steps.filter(({ undo }) => undo === "running")).toEqual([]), 100, 10_000);
};
When("I put back {string} on its own", async (world: World, name: string) => putsBack(world, [idOf(await panicNow(world), name)]));
When("I put back everything but {string}", async (world: World, name: string) => {
  const now = await panicNow(world);
  const but = idOf(now, name);
  await putsBack(
    world,
    now.steps.filter(({ id, canPutBack }) => canPutBack && id !== but).map(({ id }) => id),
  );
});

// ------------------------------------------------------------ what its steps say

/** As its line on the dashboard has it: why it wasn't done or put back, or what putting it back did, or what it did. */
const says = ({ problem, undone, text }: PanicState["steps"][number]): string => problem?.reason ?? undone ?? text;
Then("panic's steps say:", async (world: World, { rows }: Under) => {
  // Twitch's answer to one that came late may still be on its way.
  await world.time.sees(
    async () => {
      const now = await panicNow(world);
      const all = rows.map(({ step = "" }) => ({ step, says: says(now.steps.find(({ id }) => id === idOf(now, step))!) }));
      expect(all).toEqual(rows);
    },
    100,
    5_000,
  );
});
Then("{int} of {int} steps of panic are done", async (world: World, done: number, all: number) => {
  const counts = panicCounts(await panicNow(world));
  expect({ done: counts.done, all: counts.total }).toEqual({ done, all });
});
Then("only panic's step {string} isn't put back", async (world: World, name: string) => {
  const now = await panicNow(world);
  expect(now.steps.filter(({ undo }) => undo === "failed").map(({ id }) => id)).toEqual([idOf(now, name)]);
});
Core.Then("the panic bar closes", async (world: World) => {
  await world.time.settle();
  expect((await panicNow(world)).phase).toBe("off");
});

// ------------------------------------------------------------ what is held

Then("{int} command(s) is/are held", async (world: World, count: number) => expect((await panicNow(world)).heldCommands).toBe(count));
When("I turn {switch} {string} on my phone", async (world: World, on: boolean, name: string) => {
  if (name !== "Drop everything held") throw new Error(`The panic bar on my phone has no "${name}"`);
  await onDeck(world.decks.phone, { do: "drop", on });
  await world.time.settle();
});

// ------------------------------------------------------------ a device's own key

When("I turn {switch} {string} for my phone", async (world: World, on: boolean, name: string) => {
  if (name !== "Panic key") throw new Error(`A device has no "${name}"`);
  const { id, scopes } = (await (await world.client()).request("remote.get", {})).clients.find((one) => one.name === world.decks.phone.name)!;
  await world.does((client) => client.request("remote.updateClient", { id, name: world.decks.phone.name, scopes, panicKey: on }));
});
const hasKey = async (deck: WebDeck, is: boolean): Promise<void> => {
  const { panicKey } = JSON.parse((await deck.ask("/deck")).text) as DeckInfo;
  expect({ [deck.name]: panicKey }).toEqual({ [deck.name]: is });
};
for (const [name, of] of [["my phone", ({ decks }: World) => decks.phone] as const, ["my tablet", ({ decks }: World) => decks.tablet] as const]) {
  Then(`${name} has a panic key`, (world: World) => hasKey(of(world), true));
  Then(`${name} has no panic key`, (world: World) => hasKey(of(world), false));
}
