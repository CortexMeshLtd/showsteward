/** Updates to ShowSteward itself, and what starts with this computer (run/updates-world.ts, run/electron.ts). */
import { expect } from "vitest";
import { button, setting } from "../../run/by-name.js";
import { actionStep } from "../../run/rules-world.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { Goes } from "../../run/updates-world.js";
import type { World } from "../../run/world.js";

const Core = at("core");
const Page = at("screen");
const here = (world: World) => world.windows.front();

Given("ShowSteward is version {string}", async (world: World, version: string) => void ((await computerOf(world)).version = version));
/** This computer is made as ShowSteward starts on it. */
async function computerOf(world: World): Promise<World["computer"]> {
  await world.core();
  return world.computer;
}
Given("ShowSteward has not looked for an update yet", async (world: World) => {
  await world.updates.controller();
  expect(world.updates.looks).toBe(0);
});
Page.When("ShowSteward finds no update", async (world: World) => {
  expect(world.updates.looks).toBe(1);
  await world.moment();
});

const COMES: Record<string, (world: World) => void> = {
  downloading: (world) => void (world.updates.slow = true),
  ready: (world) => void (world.updates.slow = false),
  out: () => undefined,
};
export const comes = async (world: World, version: string, how: string): Promise<void> => {
  if (!COMES[how]) throw new Error(`An update that comes is one of: ${Object.keys(COMES).join(" · ")}`);
  const controller = await world.updates.controller();
  world.updates.newest = version;
  COMES[how](world);
  void controller.check();
  await world.moment();
  expect(controller.snapshot().state).toMatchObject({ kind: how, version });
};
Given("the update {string} is {string}", comes);
When("the update {string} is {string}", comes);
Then("the update {string} is {string}", async (world: World, version: string, how: string) => {
  await world.moment();
  const { installed } = world.updates;
  if (how === "installed") return expect(installed?.version).toBe(version);
  expect(installed).toBeNull();
  // Closed since, it is still what it had: the installer waits until I ask for it.
  if (world.isRunning) expect((await world.updates.controller()).snapshot().state).toMatchObject({ kind: how, version });
});
Then("ShowSteward doesn't start again by itself", (world: World) => {
  expect(world.isRunning).toBe(false);
  expect(world.updates.installed?.startsAgain ?? false).toBe(false);
});
Page.Then('"Updates" has the buttons:', async (world: World, { rows }: Under) => {
  await world.moment();
  const row = here(world).page.getByRole("region", { name: "Updates" }).locator("[role=status]");
  const there = (await row.getByRole("button").allInnerTexts()).map((words) => words.trim());
  expect(there.sort()).toEqual(rows.map((one) => one.button!).sort());
});

button("When I next quit", async (world) => (await world.updates.controller()).later());
Given("my copy of ShowSteward is a test copy that isn't signed", (world: World) => void (world.updates.isTestCopy = true));
/** In the app's words to me. */
const INSTALLS: Record<string, string> = {
  "only once I choose it": "is ready. Nothing installs until you choose it",
  "when I next quit ShowSteward, not when I only close it": "installs when you next quit ShowSteward. Nothing to do.",
};
Page.Then("{string} says that it installs {string}", async (world: World, name: string, when: string) => {
  if (!INSTALLS[when]) throw new Error(`Say how "${when}" is said, in steps/shell/updates.ts`);
  await here(world).saysOf(name, INSTALLS[when]);
});
Given("I chose {string} for the update", async (world: World, name: string) => {
  if (name === "nothing") return;
  if (name !== "When I next quit") throw new Error(`Say what "${name}" does with an update, in steps/shell/updates.ts`);
  (await world.updates.controller()).later();
});

const WRONG: Record<string, Goes> = {
  "the update server can't be reached": "no server",
  "the download breaks off": "breaks off",
  "the file isn't signed by ShowSteward": "not signed",
  "the installer can't start": "can't start",
};
When("the update goes wrong, as {string}", async (world: World, why: string) => {
  if (!WRONG[why]) throw new Error(`Say how "${why}" goes, in steps/shell/updates.ts`);
  const { updates } = world;
  const controller = await updates.controller();
  updates.newest = "2.0.4";
  updates.goes = WRONG[why];
  await world.time.during(controller.check());
  await world.time.during(controller.install());
});

// ------------------------------------------------------------ with something of mine not saved

Core.Given("I have changed the rule {string} and not saved it", async (world: World, name: string) => {
  await world.rules.have(name, { steps: [actionStep("chat.send", { text: "Tea!" })] });
  world.updates.unsaved = name;
});
/** Asked first, on the dashboard. What comes after may ask as well. */
button("Restart and update", (world) => {
  world.question = {
    asks: `Restart and update to ${world.updates.newest}?`,
    answers: {
      "Restart and update": async () => {
        void (await world.updates.controller()).install();
        await world.time.settle();
      },
    },
  };
  return Promise.resolve();
});
Core.Then("ShowSteward is still open", async (world: World) => {
  await world.time.settle();
  expect({ isRunning: world.isRunning, installed: world.updates.installed }).toEqual({ isRunning: true, installed: null });
});

// ------------------------------------------------------------ looking for one by itself

const FOUND: Record<string, Goes | null> = { "found none": null, "it didn't work": "no server" };
Core.Given("ShowSteward looked for an update {time} ago, and {string}", async (world: World, ago: number, found: string) => {
  if (!(found in FOUND)) throw new Error(`Say what "${found}" is, in steps/shell/updates.ts`);
  const { updates } = world;
  updates.goes = FOUND[found]!;
  await world.time.during((await updates.controller()).check());
  updates.looks = 0;
  await world.time.leap(ago);
  await updates.keepsLooking();
});
Core.Then("ShowSteward {string} for an update", (world: World, looks: string) => {
  const wanted: Record<string, number> = { looks: 1, "doesn't look": 0 };
  expect(world.updates.looks).toBe(wanted[looks]);
});

// ------------------------------------------------------------ starting with this computer

Page.Given("ShowSteward is switched off in the startup apps of Windows", (world: World) => {
  const [it] = world.computer.loginItems;
  if (!it) throw new Error("It isn't among them");
  it.enabled = false;
});
setting("Start with Windows", {
  get: (world) => Promise.resolve(world.computer.loginItems.length > 0 ? "on" : "off"),
  set: async (world, to) =>
    void ((await computerOf(world)).loginItems = to === "on" ? [{ name: "ShowSteward", path: process.execPath, args: ["--background"], enabled: true }] : []),
});
Page.Given("ShowSteward is on a Mac", async (world: World) => {
  await world.core();
  world.computer.isMac = true;
});
Page.Then("{string} has a lock and says {string}", async (world: World, name: string, words: string) => {
  const row = await here(world).thing(name);
  await here(world).saysOf(name, words);
  expect(await row.locator("svg").count(), "a lock").toBe(1);
});
Page.Then("no line under a switch starts with {string}", async (world: World, words: string) => {
  const lines = await here(world).page.locator(".setting:has([role=switch]) .grow span").allInnerTexts();
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.filter((line) => line.trim().startsWith(words))).toEqual([]);
});
