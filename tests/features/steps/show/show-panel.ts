/** The Running order panel on the dashboard, its hotkeys, and what is under a list of parts. */
import { expect } from "vitest";
import { panelBox, panelCell, foldOf } from "../../run/dashboard-page.js";
import type { Screen } from "../../run/screen.js";
import { barFilled, clockOf, hasClockOrBar, hearsWhatChanges, markedParts, panelButtons, partsOnPanel } from "../../run/show-page.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { changeShow, getsTo, saysWhatWentWrong, thing, withPart } from "../shared/my-show.js";

const { Given, When, Then } = at("screen");
const here = (world: World): Screen => world.windows.front();
const RUNNING_ORDER = "Running order";

/** Each goes wrong as the part "Chat" begins, and all else in it is done. */
const GOES_WRONG: Record<string, { does: string; is: string; so: (world: World) => unknown }> = {
  "The chat message wasn't sent.": { does: "Send a message in chat", is: "Hello!", so: (world) => world.onTwitch.refuses("msg_rejected") },
  "The category didn't change.": { does: "Category", is: "Minecraft", so: (world) => world.onTwitch.hasNotLet("Stream info") },
  "The rule didn't run.": {
    does: "Run a command or a rule",
    is: "Greet",
    so: async (world) => (await world.client()).request("rules.remove", { id: (await world.rules.now("Greet")).id }),
  },
};
Given("the show says this didn't work:", async (world: World, { rows }: Under) => {
  const all = rows.map(({ what = "" }) => {
    const known = GOES_WRONG[what];
    if (!known) throw new Error(`Say how a part comes to say "${what}", in steps/show/show-panel.ts`);
    return known;
  });
  if (all.some(({ is }) => is === "Greet")) await world.rules.have("Greet", await world.rules.read([{ what: "Step", is: "Send a chat message" }]));
  const things = [await thing(world, "Switch scene", "Chat")];
  for (const { does, is } of all) things.push(await thing(world, does, is));
  await changeShow(world, (show) => withPart(show, "Chat", (part) => ({ ...part, things })));
  for (const { so } of all) await so(world);
  await getsTo(world, "Chat");
  await saysWhatWentWrong(world, { rows });
});

Then("the Running order panel's buttons are:", async (world: World, { rows }: Under) => {
  await world.moment();
  expect(await panelButtons(here(world))).toEqual(rows.map(({ button }) => button));
});
Then("its bar is half full", async (world: World) => {
  const filled = await barFilled(here(world));
  expect(filled).toBeGreaterThan(0.45);
  expect(filled).toBeLessThan(0.55);
});
Then("{string} is marked as the part I am in", async (world: World, name: string) => expect(await markedParts(here(world))).toEqual([name]));
Then("the Running order panel has no clock and no bar", async (world: World) => {
  expect((await panelButtons(here(world))).length).toBeGreaterThan(0);
  expect(await hasClockOrBar(here(world))).toBe(false);
});
Then("the part's clock goes on counting up, in amber", async (world: World) => {
  const seconds = async (): Promise<number> => {
    const [, minutes, rest] = /^\+(\d+):(\d\d)$/.exec(await clockOf(here(world)))!;
    return Number(minutes) * 60 + Number(rest);
  };
  const was = await seconds();
  await world.time.advance(3_000);
  expect(await seconds()).toBe(was + 3);
  expect(await here(world).isAmber(await clockOf(here(world)))).toBe(true);
});
When("the {panel} panel is {int} wide", async (world: World, name: string, width: number) => (await world.windows.show("dashboard")).widenPanel(name, width));
/** A button, or the name of a show. */
Then("{string} is on two lines", async (world: World, words: string) => {
  const all = await here(world).linesOf(".ro-go button > span, .sw-shows .shw-name, .sw-head h1, .sw-head h2");
  const it = all.filter((one) => one.words.replace(/\s+/g, " ").trim() === words);
  expect(it.length, all.map((one) => one.words).join(" · ")).toBeGreaterThan(0);
  expect(Math.max(...it.map(({ lines }) => lines))).toBe(2);
});
Then("only the top line of the Running order panel is left", async (world: World) => {
  const dashboard = here(world);
  expect(await foldOf(dashboard, RUNNING_ORDER)).toBe("header");
  expect(await panelCell(dashboard, RUNNING_ORDER).locator(".panel-body").filter({ visible: true }).count()).toBe(0);
});
When("I add the Running order panel to my dashboard", async (world: World) => {
  const dashboard = await world.windows.show("dashboard");
  await dashboard.press("Edit layout");
  await dashboard.press("Add panel");
  await dashboard.choose(RUNNING_ORDER);
  await dashboard.press("Done");
  await panelBox(dashboard, RUNNING_ORDER);
});
/** The list of its parts. */
Then("{string} and {string} are under it", async (world: World, one: string, other: string) => {
  const dashboard = here(world);
  const parts = await partsOnPanel(dashboard);
  for (const name of [one, other]) {
    const box = await dashboard.place(name);
    expect({ name, under: box.y >= parts.y + parts.height - 1 }).toEqual({ name, under: true });
  }
});

// ------------------------------------------------------------ its hotkeys, on its page

const page = (world: World): Screen => world.windows.at("studio") ?? here(world);
const keysOf = async (world: World, name: string): Promise<string> => {
  const [first, ...more] = (
    await Promise.all([`Set the hotkey for ${name}`, `Change the hotkey for ${name}`].map(async (label) => ((await page(world).offers(label)) ? label : "")))
  ).filter(Boolean);
  if (!first || more.length > 0) throw new Error(`No hotkey for "${name}" can be set on this page`);
  return first;
};
When("I set the hotkey for {string} to {string}", async (world: World, name: string, keys: string) => {
  const at = await world.windows.show("studio");
  await at.press(await keysOf(world, name));
  await at.key(keys);
});
Then("I can set a hotkey for these:", async (world: World, { rows }: Under) => {
  for (const { hotkey = "" } of rows) expect({ hotkey, can: await page(world).canPress(await keysOf(world, hotkey)) }).toEqual({ hotkey, can: true });
});
Given("no window is open", async (world: World) => {
  await world.client();
  expect(world.windows.isOpen()).toBe(false);
});

const heard = new WeakMap<World, () => Promise<string[]>>();
Given("a screen reader is on", async (world: World) => void heard.set(world, await hearsWhatChanges(here(world))));
Then("a screen reader has only said {string}", async (world: World, words: string) => {
  const all = heard.get(world);
  if (!all) throw new Error('First comes "a screen reader is on"');
  expect(await all()).toEqual([words]);
});
