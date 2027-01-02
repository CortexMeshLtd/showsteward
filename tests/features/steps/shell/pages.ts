/** The pages about my profiles, set-up files and backups: what they need to be there first, and what they alone show. */
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { expect } from "vitest";
import { backupName, formatStamp } from "../../../../packages/core/src/settings/backups.js";
import { EXPORT_PART_LABELS, EXPORT_PARTS } from "../../../../packages/protocol/src/index.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { mySound } from "../shared/alerts.js";
import { until } from "../shared/stream.js";
import { songFile } from "../../run/song-file.js";

const Page = at("screen");
const MINUTE = 60_000;
const here = (world: World) => world.windows.front();

// ------------------------------------------------------------ so many commands and alerts

interface Kept {
  rules: { id: string; triggers: { command?: { name: string } }[] }[];
}
const alertIds = new Set<string>(Object.values(STARTER_ALERT_IDS));
const isCommand = (rule: Kept["rules"][number]): boolean => rule.triggers.some(({ command }) => command !== undefined);
const isAlert = (rule: Kept["rules"][number]): boolean => alertIds.has(rule.id);
/** With so many of each: some of those there are, and the other rules as they were. */
const only = (kept: Kept, commands: number, alerts: number): Kept => {
  const some = [...kept.rules.filter(isCommand).slice(0, commands), ...kept.rules.filter(isAlert).slice(0, alerts)];
  expect(some).toHaveLength(commands + alerts);
  return { ...kept, rules: [...some, ...kept.rules.filter((rule) => !isCommand(rule) && !isAlert(rule))] };
};
async function haveCommands(world: World, count: number): Promise<void> {
  for (let i = (await world.commands.all()).length + 1; i <= count; i++) await world.commands.have(`!command${i}`);
}
Page.Given("I have the profile {string}, with:", async (world: World, name: string, { rows }: Under) => {
  const of = (what: string): string => rows.find((row) => row.what === what)!.is!;
  expect([name, of("Theme")]).toEqual(["Main", "Marquee"]);
  await haveCommands(world, Number(of("Commands")));
  await world.keepInstead("rules", (kept) => ({ ...only(kept as unknown as Kept, Number(of("Commands")), Number(of("Alerts"))) }));
});

// ------------------------------------------------------------ backups of this and that time

const folderOf = async (world: World): Promise<string> => path.join(await world.dir(), "data", "settings", "backups");
/** One on the disk, as ShowSteward would have made it then. */
async function writes(world: World, area: string, time: number, reason: string, change: (data: unknown) => unknown = (data) => data): Promise<void> {
  const folder = await folderOf(world);
  await mkdir(folder, { recursive: true });
  const { schemaVersion } = JSON.parse(await readFile(path.join(folder, "..", `${area}.json`), "utf8")) as { schemaVersion: number };
  const { value } = await (await world.client()).request("settings.get", { area });
  await writeFile(path.join(folder, backupName(area, formatStamp(new Date(time)), reason)), JSON.stringify({ schemaVersion, data: change(value) }));
}
const noBackups = async (world: World): Promise<void> => rm(await folderOf(world), { recursive: true, force: true });
const WHY: Record<string, string> = {
  "ShowSteward did it before a change": "rolling",
  "before I opened a set-up file": "pre-import",
  "before I went back to another backup": "pre-restore",
  "before ShowSteward was updated": "pre-migration-v1",
  "before I switched profile": "pre-switch",
};
/** "Today, 19:02" and "Yesterday, 23:40". */
function timeOf(world: World, said: string): number {
  const [, day, clock] = /^(Today|Yesterday), (\d\d:\d\d)$/.exec(said) ?? [];
  if (!clock) throw new Error(`Say when "${said}" is`);
  const time = new Date(world.time.now());
  const [hours = 0, minutes = 0] = clock.split(":").map(Number);
  time.setHours(hours, minutes, 0, 0);
  if (day === "Yesterday") time.setDate(time.getDate() - 1);
  return time.getTime();
}
const held = new WeakMap<World, Map<string, [commands: number, alerts: number]>>();
Page.Given("I have these backups:", async (world: World, { rows }: Under) => {
  // What it keeps as its overlay goes into OBS is none of the story's either.
  await world.overlay.ready();
  await haveCommands(world, Math.max(...rows.map(({ commands }) => Number(commands))));
  await noBackups(world);
  const all = new Map<string, [number, number]>();
  held.set(world, all);
  for (const { taken = "", alerts, commands, why = "" } of rows) {
    const reason = WHY[why];
    if (!reason) throw new Error(`Say what a backup made "${why}" is called, in steps/shell/pages.ts`);
    all.set(taken, [Number(commands), Number(alerts)]);
    await writes(world, "rules", timeOf(world, taken), reason, (data) => only(data as Kept, Number(commands), Number(alerts)));
  }
});
Page.Given("nothing has changed since {string}", async (world: World, taken: string) => {
  const [commands, alerts] = held.get(world)!.get(taken)!;
  await world.keepInstead("rules", (kept) => ({ ...only(kept as unknown as Kept, commands, alerts) }));
  // What it kept of its own as it started for this is none of the story's.
  await world.time.advance(30_000);
  const folder = await folderOf(world);
  for (const name of await readdir(folder))
    if (!name.startsWith("rules.") || ![...held.get(world)!.keys()].some((at) => name.includes(formatStamp(new Date(timeOf(world, at))))))
      await rm(path.join(folder, name));
});
Page.Given("I have {int} backups", async (world: World, count: number) => {
  await world.commands.have("!lurk");
  await noBackups(world);
  for (let i = 1; i <= count; i++) await writes(world, "rules", world.time.now() - i * 30 * MINUTE, "rolling");
});
Page.Given("I have the backup {string}", async (world: World, name: string) => {
  const [, clock] = /^Yesterday, (\d\d:\d\d)$/.exec(name) ?? [];
  if (!clock) throw new Error(`Say when "${name}" is`);
  await world.commands.have("!mods");
  await world.timers.have("Socials");
  // Set once before, so that the backup has it.
  await SINCE["turned on Try new features early"]!(world);
  await early(world, "stable");
  await world.time.leap(until(world, clock));
  await world.puts((client) => client.request("settings.backupNow", {}));
  await world.time.leap(12 * 60 * MINUTE);
});
async function early(world: World, channel: "beta" | "stable"): Promise<void> {
  const { value } = await (await world.client()).request("settings.get", { area: "updates" });
  await world.puts((client) => client.request("settings.set", { area: "updates", value: { ...(value as object), channel } }));
}
const SINCE: Record<string, (world: World) => Promise<unknown>> = {
  "made the command !lurk": (world) => world.commands.make("!lurk"),
  "turned off the command !mods": (world) => world.commands.turn("!mods", false),
  "deleted the timed message Socials": async (world) => {
    const { id } = (await world.timers.all()).find(({ name }) => name === "Socials")!;
    await world.puts((client) => client.request("timedMessages.remove", { id }));
  },
  "turned on Try new features early": (world) => early(world, "beta"),
};
Page.Given("I have since done these:", async (world: World, { rows }: Under) => {
  for (const { what = "" } of rows) {
    if (!SINCE[what]) throw new Error(`Say how I "${what}", in steps/shell/pages.ts`);
    await SINCE[what](world);
  }
});
Page.Given("I have a backup of the overlay's address", async (world: World) => {
  // Only a file has it: nothing in ShowSteward changes the port.
  await world.keepInstead("overlay", (kept) => ({ port: 4747, ...kept }));
  await noBackups(world);
  await writes(world, "overlay", world.time.now() - 60 * MINUTE, "manual");
});

Page.Then("only these would change:", async (world: World, { rows }: Under) => {
  await world.moment();
  const items = here(world).page.locator(".ap-restore-side .list [role=listitem]");
  const all = await items.evaluateAll((every) => (every as unknown as { innerText: string }[]).map(({ innerText }) => innerText.split("\n").filter(Boolean)));
  const now = all.map(([happens = "", what = ""]) => ({ what, happens })).filter(({ happens }) => !["No change", "Kept"].includes(happens));
  const sorted = (list: object[]): string[] => list.map((one) => JSON.stringify(one)).sort();
  expect(sorted(now)).toEqual(sorted(rows.map(({ what = "", happens = "" }) => ({ what, happens }))));
});

const line = async (world: World, place: number) => (await here(world).listCalled("Automatic backups")).getByRole("option").nth(place - 1);
Page.When("I choose the backup on line {int}", async (world: World, place: number) => {
  await (await line(world, place)).click();
  await world.moment();
});
Page.Then("the top line of the list says {string}", async (world: World, words: string) => here(world).says(words, await line(world, 1)));
Page.Then("the backup on line {int} is chosen, and what it would change shows", async (world: World, place: number) => {
  await world.moment();
  const it = await line(world, place);
  expect(await it.getAttribute("aria-selected")).toBe("true");
  // The time is the first of its words.
  const [when = ""] = /^\w+, \d\d:\d\d/.exec((await it.innerText()).trim()) ?? [];
  expect(when).not.toBe("");
  await here(world).says(`What changes if you restore ${when}`);
});

// ------------------------------------------------------------ profiles, and saving one

Page.Then("{string} has no button {string}", async (world: World, name: string, button: string) => {
  const it = await here(world).thing(name);
  expect(await it.getByRole("button", { name: button }).filter({ visible: true }).count()).toBe(0);
  // The row itself, and not only its words.
  expect((await it.innerText()).trim().length).toBeGreaterThan(name.length);
});
const PARTS = EXPORT_PARTS.map((part) => EXPORT_PART_LABELS[part]);
Page.Given("my alerts use {string}", async (world: World, what: string) => {
  const [, size] = /^one sound of my own of (\d+) KB$/.exec(what) ?? [];
  if (!size) {
    // As they come: each has its theme's.
    expect(what).toBe("sounds that come with ShowSteward");
    return;
  }
  const song = songFile(2);
  const file = await (await world.disk()).write("D:\\Sounds\\Chime.mp3", Buffer.concat([song, Buffer.alloc(Number(size) * 1024 - song.length)]));
  await world.puts((client) => client.request("assets.import", { path: file, name: "Chime" }));
  const asset = (await mySound(world, "Chime"))!;
  await world.puts((client) => client.request("alerts.save", { alert: { id: STARTER_ALERT_IDS.follow, sound: { source: "file", asset } } }));
});
Page.Then("these are on:", async (world: World, { rows }: Under) => {
  for (const { part = "" } of rows) await here(world).is(part, "on");
});
const turn = async (world: World, parts: string[], on: boolean): Promise<void> => {
  for (const part of parts) await here(world).turn(part, on);
};
Page.When("I turn off 3 of the 4 parts", (world: World) => turn(world, PARTS.slice(0, 3), false));
Page.When("I turn off the last part", (world: World) => turn(world, PARTS.slice(3), false));
Page.When("I turn on all 4 parts", (world: World) => turn(world, PARTS, true));
