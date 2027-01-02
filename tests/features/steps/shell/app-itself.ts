/** Which ShowSteward this is, what it says the first time and after an update, and what it is made with. */
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { BUILD_INFO_FILE } from "../../../../apps/desktop/src/notices/components.js";
import { removePanel } from "../../../../apps/desktop/src/renderer/dashboard/layout-model.js";
import { STARTER_MUSIC_TRACKS, type DashboardLayouts } from "../../../../packages/protocol/src/index.js";
import { APP, components } from "../../run/built.js";
import type { Screen } from "../../run/screen.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { placeOpens } from "../shared/studio-page.js";

const { Given, When, Then } = at("screen");
const here = (world: World): Screen => world.windows.front();

// ------------------------------------------------------------ this version of it

Given("ShowSteward is version {string}", async (world: World, version: string) => {
  await world.core();
  world.windows.computer.version = version;
});
Given("ShowSteward was built on {string}", async (world: World, day: string) => {
  await world.core();
  const { buildDir } = world.windows;
  await mkdir(buildDir, { recursive: true });
  await writeFile(path.join(buildDir, BUILD_INFO_FILE), JSON.stringify({ builtAt: new Date(`${day} 12:00 UTC`).toISOString() }));
});
Then("none of them says {string}", (world: World, words: string) => {
  const said = seen.get(world);
  if (!said) throw new Error("No pages were opened");
  expect(said.filter(({ text }) => text.includes(words)).map(({ page }) => page)).toEqual([]);
});
const seen = new WeakMap<World, { page: string; text: string }[]>();
When("I open each of these pages:", async (world: World, { rows }: Under) => {
  const all: { page: string; text: string }[] = [];
  for (const { page = "" } of rows) {
    await world.windows.goTo(page);
    all.push({ page, text: await here(world).words() });
  }
  seen.set(world, all);
});

// ------------------------------------------------------------ the first time, and after an update

const guidance = (world: World, change: Record<string, unknown>): Promise<unknown> =>
  world.puts(async (client) => {
    const { value } = await client.request("settings.get", { area: "guidance" });
    return client.request("settings.set", { area: "guidance", value: { ...(value as object), ...change } });
  });
Given("I have never opened the dashboard before", (world: World) => void (world.windows.tipsSeen = false));
/** That button is in the Activity panel, which I can take off. */
Given('the dashboard has no "Test"', (world: World) =>
  world.puts(async (client) => {
    const { value } = await client.request("settings.get", { area: "dashboard-layout" });
    const layouts = value as DashboardLayouts;
    const without = { ...layouts, landscape: removePanel(layouts.landscape, "activity"), portrait: removePanel(layouts.portrait, "activity") };
    return client.request("settings.set", { area: "dashboard-layout", value: without });
  }),
);
Given("I last used ShowSteward {string}", (world: World, version: string) => guidance(world, { lastVersion: version === "never" ? null : version }));
When("I open the dashboard of ShowSteward {string}", async (world: World, version: string) => {
  world.windows.computer.version = version;
  await world.windows.show("dashboard");
});
Then("a tip points at {string}", async (world: World, name: string) => {
  const dashboard = world.windows.at("dashboard")!;
  // It looks for what it points at twice a second.
  await world.time.advance(2_000);
  expect(await dashboard.tipIsAt(name)).toBe(true);
});
Then("the dashboard shows no tips", async (world: World) => {
  await world.time.advance(2_000);
  expect(await world.windows.at("dashboard")!.hasTip()).toBe(false);
});

// ------------------------------------------------------------ what it is made with

Then("the list has only components with the licence {string}", async (world: World, licence: string) => {
  const rows = (await here(world).lists()).flat();
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.filter((row) => !row.includes(licence))).toEqual([]);
});
Then("the list starts with:", async (world: World, { rows }: Under) => {
  // There are several fonts, each by its own name.
  const [fonts, others] = [rows.findIndex(({ component }) => component === "the fonts"), rows.filter(({ component }) => component !== "the fonts")];
  const first = (await here(world).lists()).flat();
  expect(first.slice(0, others.length).map((row) => row[1])).toEqual(others.map(({ component }) => component));
  expect(fonts).toBe(others.length);
  expect(first[others.length]![0]).toMatch(/ font\b/);
});
const ownLicence = async (name: string): Promise<string> => {
  if (name === "ShowSteward") return readFile(path.join(APP, "..", "..", "LICENSE.md"), "utf8");
  const it = (await components()).find((one) => one.name === name);
  if (!it) throw new Error(`Nothing of ShowSteward is called "${name}"`);
  return it.text;
};
const flat = (words: string): string => words.replace(/\s+/g, " ").trim();
Then("the whole licence of {string} shows", async (world: World, name: string) => {
  const words = await ownLicence(name);
  expect(words.length).toBeGreaterThan(500);
  expect(flat(await here(world).words())).toContain(flat(words));
});
placeOpens("zod's own site", async (world) => {
  const { homepage } = (await components()).find(({ name }) => name === "zod")!;
  expect(world.windows.computer.opened).toEqual([homepage]);
});
Then("the file has every component, with its licence in full", async (world: World) => {
  const file = await readFile(path.join(world.windows.computer.home, "Desktop", NOTICES), "utf8");
  const missing = (await components()).filter(({ name, text }) => !(file.includes(name === "electron" ? "Electron" : name) && file.includes(text.trim())));
  expect(missing.map(({ name }) => name)).toEqual([]);
});
const NOTICES = "ShowSteward third-party notices.txt";
When("I save it on my desktop", async (world: World) => {
  const desktop = path.join(world.windows.computer.home, "Desktop");
  await mkdir(desktop, { recursive: true });
  await world.time.during(world.windows.computer.choose(path.join(desktop, NOTICES)));
  await world.moment();
});
When("I open the dashboard again", async (world: World) => {
  await world.windows.shut("dashboard");
  await world.windows.show("dashboard");
});

const CREDITED: Record<string, (world: World) => Promise<{ title: string; licence: string }[]>> = {
  "the built-in sounds": (world) => builtIn(world, "sound"),
  "the fonts": (world) => builtIn(world, "font"),
  "the songs of the starter music": () => Promise.resolve(STARTER_MUSIC_TRACKS.map(({ title }) => ({ title, licence: "CC0" }))),
};
const builtIn = async (world: World, kind: string): Promise<{ title: string; licence: string }[]> => {
  const { assets } = await (await world.client()).request("assets.list", { origin: "built-in" });
  return assets.flatMap((one) => (one.kind === kind && one.credits ? [{ title: one.credits.title, licence: one.credits.licence }] : []));
};
Then("these are in the list:", async (world: World, { rows }: Under) => {
  const listed = (await here(world).lists()).flat();
  for (const { what = "", licence } of rows) {
    if (!CREDITED[what]) throw new Error(`The credits are of ${Object.keys(CREDITED).join(", ")}, and not of "${what}"`);
    const all = await CREDITED[what](world);
    expect(all.length, what).toBeGreaterThan(1);
    if (licence !== "its own") expect(new Set(all.map((one) => one.licence)), what).toEqual(new Set([licence]));
    expect(
      all.filter((one) => !listed.some((row) => row.includes(one.title) && row.includes(one.licence))),
      `${what} that aren't there with their licence`,
    ).toEqual([]);
  }
});
/** Every file there was as the dialog asked where. */
const before = new WeakMap<World, string[]>();
const files = async (world: World): Promise<string[]> => {
  const { home } = world.windows.computer;
  return existsSync(home) ? (await readdir(home, { recursive: true })).sort() : [];
};
When("I cancel choosing where", async (world: World) => {
  before.set(world, await files(world));
  void world.windows.computer.choose();
  await world.moment();
});
Then("no file is made", async (world: World) => {
  const were = before.get(world);
  if (!were) throw new Error("I haven't been asked where a file goes");
  expect(await files(world)).toEqual(were);
});

// ------------------------------------------------------------ what it writes

const CURRENCIES: Record<string, string> = { pounds: "GBP", euros: "EUR", "US dollars": "USD" };
Given("my donations are in {string}", async (world: World, money: string) => {
  const currency = CURRENCIES[money];
  if (!currency) throw new Error(`Money is ${Object.keys(CURRENCIES).join(", ")}, and "${money}" isn't known yet`);
  await (await world.client()).request("donations.setCurrency", { currency });
});
Then("I have copied the whole licence of {string}", async (world: World, name: string) =>
  expect(flat(await here(world).copied())).toBe(flat(await ownLicence(name))),
);
