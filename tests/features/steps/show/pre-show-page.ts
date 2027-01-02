/** The pre-show check as it is drawn: on my dashboard, and on its own page in the Studio. */
import { expect } from "vitest";
import type { PreshowKind } from "../../../../packages/protocol/src/index.js";
import type { Screen } from "../../run/screen.js";
import { at, Given, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Page = at("screen");
const here = (world: World): Screen => world.windows.front();

/** What the page has for each. */
const LOOKS_AT: Record<string, PreshowKind> = {
  "OBS and your scenes": "obs",
  Microphone: "microphone",
  "Title and category": "stream-info",
  "Alerts and overlay": "alerts",
  Music: "music",
  Donations: "donations",
};
Given("the pre-show check looks at {string}", async (world: World, only: string) => {
  if (only !== "nothing" && !LOOKS_AT[only]) throw new Error(`The check looks at ${Object.keys(LOOKS_AT).join(", ")}, and never "${only}"`);
  const client = await world.client();
  const { settings } = await client.request("preshow.get", {});
  const looksAt = Object.fromEntries(Object.entries(LOOKS_AT).map(([name, kind]) => [kind, name === only])) as typeof settings.looksAt;
  await client.request("preshow.saveSettings", { settings: { ...settings, looksAt } });
});
Page.When("I turn off everything it can look at", async (world: World) => {
  for (const name of Object.keys(LOOKS_AT)) await here(world).turn(name, false);
});
Given("I have no music of my own", async (world: World) => {
  const { sources } = await (await world.client()).request("musicLibrary.sources", {});
  // Those that play in the web player are only the sites it knows.
  expect(sources.filter(({ id }) => !id.startsWith("web/"))).toEqual([]);
});
Given("I have {int} reminders", async (world: World, count: number) => {
  const client = await world.client();
  const { settings } = await client.request("preshow.get", {});
  const reminders = Array.from({ length: count }, (_, i) => ({ id: `rm-remind${i + 1}`, text: `Reminder ${i + 1}` }));
  await client.request("preshow.saveSettings", { settings: { ...settings, reminders } });
});
Given("OBS has the microphones:", async (world: World, { rows }: Under) => {
  const { it } = world.obs;
  if (it.running) await world.obs.closes();
  const names = rows.map(({ name = "" }) => name);
  const mic = it.inputs.find(({ name }) => name === names[0]);
  if (!mic) throw new Error(`OBS has no microphone "${names[0]}" to begin with`);
  for (const name of names.slice(1)) it.inputs.push({ ...mic, name, uuid: `${name}-in-obs` });
  it.micNames = names;
  await world.obs.opens();
});

/** Each stands in a box of its own, where I can change it. */
const reminders = (world: World) => here(world).page.locator("[data-reminder] input").filter({ visible: true });
const written = async (world: World): Promise<string[]> =>
  reminders(world).evaluateAll((them) => (them as unknown as { value: string }[]).map(({ value }) => value));
Page.Then("my reminders are:", async (world: World, { rows }: Under) => {
  await world.moment();
  expect((await written(world)).map((reminder) => ({ reminder }))).toEqual(rows);
});
Page.When("I change the reminder {string} to {string}", async (world: World, from: string, to: string) => {
  const at = (await written(world)).indexOf(from);
  if (at < 0) throw new Error(`There is no reminder "${from}". There are: ${(await written(world)).join(" · ")}`);
  await reminders(world).nth(at).fill(to);
  await here(world).key("Enter");
});

/** Words of 300 ms with 200 ms between: it goes up with each, and down again. */
Page.Then("the bar moves with my voice", async (world: World) => {
  const bar = here(world).page.locator(".ck-meter").filter({ visible: true });
  const levels: number[] = [];
  for (let gone = 0; gone < 1_000 && (await bar.count()) === 1; gone += 100) {
    levels.push(Number(await bar.getAttribute("data-level")));
    await world.time.advance(100);
  }
  if (levels.length === 0) throw new Error("There is no bar to be seen");
  if (Math.max(...levels) - Math.min(...levels) < 0.1) throw new Error(`It goes: ${levels.join(", ")}`);
});
const COLOURS: Record<string, string> = { bad: "red", look: "amber", ok: "green" };
Page.Then("the pre-show check says, in this order:", async (world: World, { rows }: Under) => {
  const lines = here(world).page.locator(".ck-line[data-level]").filter({ visible: true });
  const all = await lines.evaluateAll((them) =>
    (them as unknown as { getAttribute(name: string): string; querySelector(selector: string): { innerText: string } }[]).map((el) => ({
      line: el.querySelector("b").innerText.trim(),
      colour: el.getAttribute("data-level"),
    })),
  );
  expect(all.map(({ line, colour }) => ({ line, colour: COLOURS[colour] ?? colour }))).toEqual(rows);
});
/** On my dashboard, or on the page: its verdict and its lines. */
const checkOn = (on: Screen) => on.page.locator(".ck-card").filter({ visible: true }).first();
Page.Then("the pre-show check says {string}", async (world: World, words: string) => {
  await world.moment();
  await here(world).says(words, checkOn(here(world)));
});
Page.Then("the pre-show check doesn't say {string}", async (world: World, words: string) => {
  // It looks again by itself once something has changed.
  await world.time.advance(2_000);
  expect((await checkOn(here(world)).innerText()).trim()).not.toBe("");
  await here(world).saysNot(words, checkOn(here(world)));
});
const fold = (on: Screen) => on.page.locator(".ck-fold").filter({ visible: true });
Page.Then("one row says how many others are fine", async (world: World) => {
  const lines = (await (await world.client()).request("preshow.get", {})).check!.lines.filter(({ level }) => level === "ok");
  expect(lines.length).toBeGreaterThan(1);
  expect((await fold(here(world)).innerText()).trim()).toMatch(new RegExp(`\\b${lines.length}\\b.*fine`));
});
Page.When("I open that row", async (world: World) => {
  await fold(here(world)).click();
  await world.moment();
});
