/** Diagnostics: the checks and what each found, the background service, the log, and a support bundle for somebody who helps me. */
import { appendFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { GIVEAWAY_STARTING_SETTINGS } from "../../../../packages/protocol/src/index.js";
import type { HealthReport, LogEntry } from "../../../../packages/core/src/diagnostics/index.js";
import { logLines } from "../../../../packages/core/src/app-pages/app-pages.js";
import { personCalled } from "../../run/people.js";
import { at, Given, type Under } from "../../run/steps.js";
import { isWarned } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { comes } from "./updates.js";
import { inAFile, standsFor, wordsIn } from "../shared/a-file.js";
import { check, stateOf, type State } from "../shared/diagnostics.js";
import { follows } from "../shared/stream.js";

const Core = at("core");
const Page = at("screen");
const here = (world: World) => world.windows.front();

// ------------------------------------------------------------ what the checks find

/** Before ShowSteward has started: its page shows these and no others. */
function finds(world: World, found: HealthReport[]): void {
  if (world.isRunning) throw new Error("ShowSteward has started already: say this first");
  world.options.healthForTests = () => found;
}
const made = (name: string, state: State): HealthReport => ({
  name,
  state,
  reason: state === "ok" ? "" : `Something about ${name}.`,
  ...(state === "off" ? { off: "not-set-up" as const } : {}),
});
Page.Given("Diagnostics says:", (world: World, { rows }: Under) => {
  finds(
    world,
    rows.map((row) => made(row.check!, stateOf(row["how it is"]!))),
  );
});
Page.Given("the checks say:", (world: World, { rows: [row = {}] }: Under) => {
  const some = (heading: string, state: State) => Array.from({ length: Number(row[heading]) }, (_, i) => made(`${heading} ${i + 1}`, state));
  finds(world, [...some("passed", "ok"), ...some("not set up", "off"), ...some("warnings", "degraded"), ...some("problems", "failed")]);
});
/** On Home, as many as this: a problem and a warning are checks, and an update is news. */
Page.Given('"Needs attention" has:', async (world: World, { rows: [row = {}] }: Under) => {
  const some = (heading: string, state: State) => Array.from({ length: Number(row[heading]) }, (_, i) => made(`${heading} ${i + 1}`, state));
  finds(world, [...some("problems", "failed"), ...some("warnings", "degraded")]);
  // Nothing else needs a look.
  await world.overlay.ready();
  if (row.updates !== "0") await comes(world, "2.0.4", "ready");
});
Given("the check of my rules fails", async (world: World) => {
  await world.closeShowSteward();
  world.options.healthForTests = (found) =>
    found.map((one) => (one.name === "rules" ? { ...one, state: "failed" as const, reason: "The rules can't be read." } : one));
  await world.startShowSteward();
});
Page.Then("the page has {int} lines with {string}", async (world: World, count: number, word: string) => {
  const chips = (await here(world).listCalled("Health checks")).getByRole("listitem").getByText(word, { exact: true }).filter({ visible: true });
  expect(await chips.count()).toBe(count);
});
Page.Then("{string} is grey", async (world: World, name: string) => expect(await here(world).isDimmed(name)).toBe(true));
Page.Then("{string} has the button {string}", async (world: World, name: string, button: string) => {
  await here(world).thingWith(name, button);
});

// ------------------------------------------------------------ what makes them so

Given("the scene on air has no overlay", async (world: World) => {
  // In another scene, so that it isn't only that there is none anywhere.
  await world.obs.scenes([
    { scene: "Gaming", sources: [] },
    { scene: "Guests", sources: [] },
  ]);
  await world.overlay.isIn([{ scene: "Gaming", layout: "Main" }]);
  await world.obs.does((obs) => obs.switchScene("Guests"));
});
Given("FFmpeg is missing", async (world: World) => {
  if (world.isRunning) throw new Error("ShowSteward has started already: say this first");
  world.converter.isThere = false;
  expect((await isWarned(world)).some((words) => /converter \(FFmpeg\) is missing/.test(words))).toBe(true);
});
Given("OBS has never been connected", async (world: World) => {
  // Setting up isn't finished either.
  world.options.setup = true;
  expect(await check(world, "OBS")).toMatchObject({ state: "off", off: "not-set-up" });
});
Given("OBS was open earlier, and is closed", async (world: World) => {
  await world.obs.opens();
  await world.obs.closes();
  await world.time.advance(1_000);
});
Given("I disconnected OBS", async (world: World) => {
  await world.obs.opens();
  await world.puts((client) => client.request("obs.configure", { enabled: false }));
});

// ------------------------------------------------------------ the background service

const MINUTE = 60_000;
Given("ShowSteward has been running for {int} minutes", async (world: World, minutes: number) => {
  const { uptimeSeconds } = await (await world.client()).request("app.getStatus", {});
  await world.time.advance(minutes * MINUTE - uptimeSeconds * 1_000);
});
Page.Then("{string} says which one it runs on", (world: World, name: string) =>
  here(world).saysOf(name, { Version: "0.0.0-test", Node: process.versions.node }[name] ?? `the version of ${name}`),
);

// ------------------------------------------------------------ the log

const logged = (world: World, lines: number, warnings: number): LogEntry[] =>
  Array.from({ length: lines }, (_, i) => ({
    time: new Date(world.time.now() - (lines - i) * MINUTE).toISOString(),
    // Not the newest, and not one after the other.
    level: i % 5 === 2 && i < warnings * 5 ? "warn" : "info",
    scope: "core",
    message: `Line ${i + 1} of the log`,
  }));
Page.Given("ShowSteward has logged {int} lines, {int} of them warnings", (world: World, lines: number, warnings: number) => {
  const log = logged(world, lines, warnings);
  expect(log.filter(({ level }) => level === "warn")).toHaveLength(warnings);
  world.service.instead.set("diagnostics.recentLog", ({ view, limit }: { view: "warnings" | "everything"; limit: number }) => ({
    lines: logLines(log, view, limit),
  }));
});
const linesOf = async (world: World, name: string): Promise<string[]> =>
  (await here(world).page.getByRole("log", { name, exact: true }).innerText())
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
Page.Then("the list {string} has {int} lines", async (world: World, name: string, count: number) => expect(await linesOf(world, name)).toHaveLength(count));
Page.Then("the newest line is at the top", async (world: World) => {
  const lines = await linesOf(world, "Recent log");
  expect(lines[0]).toContain(`Line ${lines.length} of the log`);
  expect(lines.at(-1)).toContain("Line 1 of the log");
});
Page.Then("the folder with ShowSteward's logs opens on my PC", async (world: World) => {
  expect(world.windows.computer.opened).toEqual([path.join(await world.dir(), "data", "logs")]);
});
Page.Then("the folder {string} opens on my PC, with the file chosen", async (world: World, folder: string) => {
  const [file = ""] = world.windows.computer.opened;
  expect(path.basename(path.dirname(file))).toBe(folder);
  expect(await readdir(path.dirname(file))).toContain(path.basename(file));
});

Page.Then("I have copied the {int} lines of the log", async (world: World, count: number) => {
  const lines = (await here(world).copied()).split("\n").filter(Boolean);
  expect(lines).toHaveLength(count);
  for (let i = 1; i <= count; i++)
    expect(
      lines.filter((line) => line.endsWith(`Line ${i} of the log`)),
      `line ${i}`,
    ).toHaveLength(1);
});

// ------------------------------------------------------------ a support bundle

Page.When("I save it in the folder {string}, which can't be written", async (world: World, folder: string) => {
  const place = path.join(world.computer.home, folder);
  await mkdir(world.computer.home, { recursive: true });
  // A file of that name: nothing can be put in it.
  await writeFile(place, "");
  void world.windows.computer.choose(path.join(place, "bundle.zip"));
  await world.moment();
});
Page.Then("no support bundle is made", async (world: World) => {
  await world.time.settle();
  const all = await readdir(await world.dir(), { recursive: true });
  expect(all.filter((file) => file.endsWith(".zip"))).toEqual([]);
});

const KITTY = "Kettle_Kat";
const ABOUT: Record<string, (world: World) => Promise<unknown>> = {
  "250 Coins": async (world) => {
    const { id, login, name } = personCalled(KITTY);
    const { currencies } = await (await world.client()).request("points.get", {});
    const coins = currencies.find((one) => one.name === "Coins")!;
    await world.puts((client) => client.request("points.change", { currency: coins.id, who: { id, login, name }, how: "set", amount: 250 }));
  },
  "a quote": (world) => world.puts((client) => client.request("quotes.add", { text: "Mind the lava", by: KITTY, game: "", at: null })),
  "a follow": (world) => follows(world, personCalled(KITTY)),
  "a donation of £5.00 on Ko-fi": async (world) => {
    await world.donations.connect("kofi");
    await world.donations.pays("kofi", { name: KITTY, money: { value: 5, currency: "GBP" } });
  },
  "the last use of the command !lurk": async (world) => {
    await world.commands.have("!lurk");
    await world.says(personCalled(KITTY), "!lurk");
  },
  "the last change of the counter Deaths": async (world) => {
    await world.counters.have("Deaths", [{ what: "Who can change it", is: "Everyone" }]);
    await world.says(personCalled(KITTY), "!deaths +");
    await world.time.settle();
    const { last } = await world.counters.now("Deaths");
    expect(JSON.stringify(last)).toContain(KITTY);
  },
  "a place on the list of who can never enter my giveaways": (world) =>
    world.puts((client) => client.request("giveaways.saveSettings", { settings: { ...GIVEAWAY_STARTING_SETTINGS, neverEnter: [personCalled(KITTY).login] } })),
};
Core.Given("these are about Kettle_Kat:", async (world: World, { rows }: Under) => {
  await world.onTwitch.isSignedIn();
  for (const { what = "" } of rows) {
    if (!ABOUT[what]) throw new Error(`Say how "${what}" comes to be about ${KITTY}, in steps/shell/diagnostics.ts`);
    await ABOUT[what](world);
    await world.time.advance(1_000);
  }
});
Core.Given("ShowSteward has warned that a rule couldn't switch scene in OBS", async (world: World) => {
  const rows = [
    { what: "When", is: "someone follows" },
    { what: "Then", is: 'Switch scene to "Gaming"' },
  ];
  await world.rules.have("To the game", await world.rules.read(rows));
  await world.obs.opens();
  await world.obs.losesTouch();
  await follows(world, personCalled("Rookwood"));
  await world.time.advance(MINUTE);
});
/** What a story calls something in the bundle, as it stands there. */
const IN_BUNDLE: Record<string, (text: string) => boolean> = {
  "the checks": (text) => (JSON.parse(text) as { health: { name: string }[] }).health.some(({ name }) => name === "OBS"),
  "the command !lurk": (text) => /"name": "!lurk"/.test(text),
  "the counter Deaths": (text) => text.includes('"Deaths"'),
  "the warning about OBS": (text) => text.split("\n").some((line) => /\bwarn\b/i.test(line) && /obs/i.test(line)),
};
inAFile("support bundle", async (world, name, rows) => {
  const texts = await wordsIn(world, name);
  return rows.map(({ file = "", what = "" }) => {
    const has = IN_BUNDLE[what];
    if (!has) throw new Error(`Say what "${what}" is in a support bundle, in steps/shell/diagnostics.ts`);
    const text = texts.get(file);
    return {
      file: text === undefined ? `not there: there are ${[...texts.keys()].join(" and ")}` : file,
      what: text !== undefined && has(text) ? what : "not in it",
    };
  });
});
Core.Then("the file {string} is one zip file", async (world: World, name: string) => {
  const file = await (await world.disk()).find(name);
  expect(await readdir(path.dirname(file))).toEqual([path.basename(file)]);
  expect((await readFile(file)).subarray(0, 2).toString("latin1")).toBe("PK");
});

const MAIL = "molly.kettle@example.com";
const USER = "mollykettle";
standsFor("her name as Twitch writes it", () => [personCalled(KITTY).login]);
standsFor("her number on Twitch", () => [personCalled(KITTY).id]);
standsFor("my e-mail address", () => [MAIL]);
standsFor("my user name in Windows", () => [USER]);
/** In the file of the log, as a part of ShowSteward that didn't mind its words would have written it. */
export async function isInLog(world: World, words: string[]): Promise<void> {
  const folder = path.join(await world.dir(), "data", "logs");
  await world.time.settle();
  await mkdir(folder, { recursive: true });
  const line = (message: string): string => `${JSON.stringify({ time: new Date(world.time.now()).toISOString(), level: "info", scope: "core", message })}\n`;
  await appendFile(path.join(folder, "showsteward.log"), words.map((one) => line(`Said: ${one}`)).join(""));
}
export const OF_MINE: Record<string, string[]> = {
  "my e-mail address": [MAIL],
  "my user name in Windows": [`C:\\Users\\${USER}\\Music`, `C:/Users/${USER}/Videos`],
};
