/** The automatic backups of my settings, on the Restore from a backup page: when one is taken, what is in it, and going back to it. */
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { backupPoints, onlyWords, reasonWords, whenWords, type BackupPoint } from "../../../../apps/desktop/src/renderer/app-pages/app-pages-format.js";
import { PROFILE_AREAS } from "../../../../packages/protocol/src/index.js";
import { button } from "../../run/by-name.js";
import { at, beforeWhen, Given, Then, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { whatItStandsFor } from "../shared/a-file.js";
import { isWhole, restoreBackup } from "../shared/backups.js";
import { until } from "../shared/stream.js";

const Core = at("core");
const HOUR = 60 * 60_000;

/** The lines of that page, the newest first. */
export async function backupsOf(world: World): Promise<BackupPoint[]> {
  await world.time.settle();
  return backupPoints((await (await world.client()).request("settings.backups", {})).backups);
}
/** By when it was taken ("Yesterday, 23:40"), or why ("Taken before an import"): the newest there is. */
async function backupCalled(world: World, name: string): Promise<BackupPoint> {
  const all = await backupsOf(world);
  const found = all.find((one) => whenWords(one.time, world.time.now()) === name || reasonWords(one.reason) === name);
  if (!found)
    throw new Error(
      `There is no backup "${name}". There are: ${all.map((one) => `${whenWords(one.time, world.time.now())} (${reasonWords(one.reason)})`).join(" · ") || "none"}`,
    );
  return found;
}
const folderOf = async (world: World): Promise<string> => path.join(await world.dir(), "data", "settings", "backups");
const fileOf = async (world: World, name: string): Promise<string> => path.join(await folderOf(world), name);
/** What it holds of a part, as it is on the disk. */
async function heldIn(world: World, point: BackupPoint, area: string): Promise<unknown> {
  const backup = point.backups.find((one) => one.area === area);
  if (!backup) throw new Error(`The backup holds no ${area}. It holds: ${point.backups.map((one) => one.label).join(" · ")}`);
  return (JSON.parse(await readFile(await fileOf(world, backup.name), "utf8")) as { data: unknown }).data;
}

// ------------------------------------------------------------ taking one

button("Back up now", async (world) => {
  const { made } = await (await world.client()).request("settings.backupNow", {});
  return { message: made > 0 ? "Backup saved now" : "Nothing to back up yet" };
});
/** Long enough after what the story began with to have a line of its own. */
beforeWhen(/^the newest backup (?:says|has) /, (world) => world.time.advance(60_000));

Core.Then("the newest backup says {string}", async (world: World, words: string) => {
  const [newest] = await backupsOf(world);
  expect(newest && reasonWords(newest.reason)).toBe(words);
});
Core.Then("the newest backup has the counter {string}", async (world: World, name: string) => {
  const [newest] = await backupsOf(world);
  const { counters } = (await heldIn(world, newest!, "counters")) as { counters: { name: string }[] };
  expect(counters.map((one) => one.name)).toContain(name);
});
interface Rule {
  name: string;
  actions: unknown;
}
Then("I have the command {string}", async (world: World, name: string) => expect(await world.commands.named(name)).not.toBeNull());
async function commandIn(world: World, name: string): Promise<Rule> {
  const [newest] = await backupsOf(world);
  const { rules } = (await heldIn(world, newest!, "rules")) as { rules: (Rule & { triggers?: { command?: { name?: string } }[] })[] };
  const found = rules.find((one) => one.triggers?.some(({ command }) => command?.name === name.replace(/^!/, "")));
  if (!found) throw new Error(`The newest backup has no command "${name}"`);
  return found;
}
Core.Then("the newest backup has the command {string}", commandIn);

/** How many there were when I last did something. */
const before = new WeakMap<World, string[]>();
const names = async (world: World): Promise<string[]> => (await backupsOf(world)).flatMap(({ backups }) => backups.map(({ name }) => name));
beforeWhen(/^(no backup is taken|there (?:is|are) \d+ new backups?)$/, async (world) => void before.set(world, await names(world)));
const fresh = async (world: World): Promise<string[]> => (await names(world)).filter((name) => !before.get(world)!.includes(name));
Then("no backup is taken", async (world: World) => expect(await fresh(world)).toEqual([]));

// ------------------------------------------------------------ one before I change something

Given("I have changed no command for {time}", async (world: World, ms: number) => {
  await world.commands.have("!lurk");
  await world.time.leap(ms);
});
const replyNow = (count: number): string => `This is the ${count}. one`;
/** What the command was before the first of them. */
const firstReply = new WeakMap<World, string>();
Core.When("I change the command {string} {int} times in {time}", async (world: World, name: string, times: number, ms: number) => {
  firstReply.set(world, (await world.commands.now(name)).reply);
  for (let i = 1; i <= times; i++) {
    if (i > 1) await world.time.advance(ms / (times - 1));
    await world.commands.change(name, [{ what: "Reply in chat", is: replyNow(i) }]);
  }
});
Core.Then("there is/are {int} new backup(s)", async (world: World, count: number) => {
  const made = await fresh(world);
  if (made.length !== count) throw new Error(`There are ${made.length}: ${made.join(" · ")}`);
});
Core.Then("the newest backup has the command {string} as it was before the first change", async (world: World, name: string) => {
  const was = JSON.stringify(firstReply.get(world));
  const { actions } = await commandIn(world, name);
  if (!JSON.stringify(actions).includes(was)) throw new Error(`It says: ${JSON.stringify(actions)}`);
});
/** When each of them was changed, the oldest first: a backup is taken before each, as they are hours apart. */
const changedAt = new WeakMap<World, number[]>();
Core.When("I change my commands every {int} hours for {int} days", async (world: World, hours: number, days: number) => {
  const when: number[] = [];
  for (let i = 0; i < (days * 24) / hours; i++) {
    // Nothing goes on in between that this is about.
    await world.time.sleeps(hours * HOUR);
    when.push(world.time.now());
    await world.commands.change("!lurk", [{ what: "Reply in chat", is: replyNow(i) }]);
  }
  changedAt.set(world, when);
});
/** Those of my commands, the newest first, by the time in their names. The copy of what was saved last is for a damaged file, and none of them. */
const ofCommands = async (world: World): Promise<number[]> => {
  const { backups } = await (await world.client()).request("settings.backups", {});
  const listed = backups.filter(({ area }) => area === "rules");
  const files = (await readdir(await folderOf(world))).filter((name) => name.startsWith("rules.") && !name.includes(".latest"));
  expect(files.sort()).toEqual(listed.map(({ name }) => name).sort());
  return listed.map(({ time }) => time);
};
const dayOf = (time: number): string => new Date(time).toISOString().slice(0, 10);
Core.Then("there are the newest {int} backups, and one a day for {int} days", async (world: World, newest: number, days: number) => {
  const all = [...changedAt.get(world)!].reverse();
  const lastOfDay = [...new Set(all.map(dayOf))].slice(0, days).map((day) => all.find((time) => dayOf(time) === day)!);
  const wanted = [...new Set([...all.slice(0, newest), ...lastOfDay])].sort((a, b) => b - a);
  // A name has the moment of the save, some milliseconds after I pressed it.
  expect((await ofCommands(world)).map((time) => Math.floor(time / 60_000))).toEqual(wanted.map((time) => Math.floor(time / 60_000)));
});
Core.Then("the older backups are gone", async (world: World) => {
  const day = 24 * HOUR;
  const oldest = (await ofCommands(world)).at(-1)!;
  expect(world.time.now() - oldest).toBeLessThan(8 * day);
  const [first] = changedAt.get(world)!;
  expect(world.time.now() - first!).toBeGreaterThan(8 * day);
});

// ------------------------------------------------------------ having one, and going back to it

/** Things of mine that a backup can hold, each set to something and then to something else since. */
const HOLDS: Record<string, { area: string; was: (world: World) => Promise<unknown>; since: (world: World) => Promise<unknown> }> = {
  alerts: {
    area: "rules",
    was: (world) => world.commands.have("!then"),
    since: (world) => world.commands.have("!since"),
  },
  counters: {
    area: "counters",
    was: (world) => world.counters.have("Then"),
    since: (world) => world.counters.have("Since"),
  },
};
Core.Given("I have the backup {string}, with:", async (world: World, name: string, { rows }: Under) => {
  const holds = rows.map(({ what = "" }) => {
    const it = HOLDS[what];
    if (!it) throw new Error(`Say what a backup has of "${what}", in steps/shell/backups.ts. There are: ${Object.keys(HOLDS).join(" · ")}`);
    return it;
  });
  await world.core();
  const [, clock] = /^Yesterday, (\d\d:\d\d)$/.exec(name) ?? [];
  if (!clock) throw new Error(`Say when "${name}" is`);
  await world.time.leap(until(world, clock));
  for (const { was } of holds) await was(world);
  await world.puts((client) => client.request("settings.backupNow", {}));
  await world.time.leap(12 * HOUR);
  for (const { since } of holds) await since(world);
  const point = await backupCalled(world, name);
  expect(point.backups.map(({ area }) => area)).toEqual(expect.arrayContaining(holds.map(({ area }) => area)));
});
Core.Given("the counters in the backup {string} are damaged", async (world: World, name: string) => {
  const { backups } = await backupCalled(world, name);
  const file = await fileOf(world, backups.find(({ area }) => area === "counters")!.name);
  const whole = await readFile(file, "utf8");
  await writeFile(file, whole.slice(0, whole.length / 2));
});
/** The names of the files each backup is, as the page has them since it was opened: a file can go meanwhile. */
const onPage = new WeakMap<World, Map<string, string[]>>();
Core.Given("the backup {string} is gone from its folder", async (world: World, name: string) => {
  const { backups } = await backupCalled(world, name);
  const files = backups.map((one) => one.name);
  onPage.set(world, new Map([[name, files]]));
  for (const file of files) await rm(await fileOf(world, file));
});

/** What puts back what was there before the last restore. */
const undo = new WeakMap<World, string[]>();
async function restores(world: World, files: string[]): Promise<void> {
  await world.does(async (client) => {
    undo.set(world, (await client.request("settings.restoreBackup", { names: files })).undo);
  });
}
Core.When("I restore the backup {string}", async (world: World, name: string) => {
  if (isWhole(world, name)) return restoreBackup(world);
  const files = onPage.get(world)?.get(name) ?? (await backupCalled(world, name)).backups.map((one) => one.name);
  await restores(world, files);
});
Core.When("I restore only {string} from the backup {string}", async (world: World, only: string, name: string) => {
  const { backups } = await backupCalled(world, name);
  const files = backups.filter(({ label }) => label === only || onlyWords(label) === only);
  if (files.length !== 1) throw new Error(`The backup has no "${only}". It has: ${backups.map(({ label }) => label).join(" · ")}`);
  await restores(
    world,
    files.map((one) => one.name),
  );
});
Core.When("I undo the restore", async (world: World) => {
  const names = undo.get(world);
  if (!names) throw new Error("Nothing was restored before this");
  await world.does((client) => client.request("settings.restoreBackup", { names }));
});

type Settings = Record<string, unknown>;
/** All that a restore could change: each profile's own parts, and those they share that I set. */
const ALL = [...PROFILE_AREAS, "quotes", "chat-filters", "app", "appearance", "updates", "music", "notifications", "obs", "overlay", "twitch"];
async function settingsNow(world: World, areas: readonly string[]): Promise<Settings> {
  await world.time.settle();
  const client = await world.client();
  const all: Settings = {};
  for (const area of areas) all[area] = (await client.request("settings.get", { area })).value;
  return all;
}
const beforeRestore = new WeakMap<World, Settings>();
beforeWhen(/^everything else is as it was before the restore$/, async (world) => {
  if (!beforeRestore.has(world)) beforeRestore.set(world, await settingsNow(world, ALL));
});
Core.Then("everything else is as it was before the restore", async (world: World) => {
  expect(await settingsNow(world, ALL)).toEqual(beforeRestore.get(world));
});
const mine = new WeakMap<World, Settings>();
const MINE = ["rules", "counters"];
beforeWhen(/^my alerts and my counters are as I left them$/, async (world) => void mine.set(world, await settingsNow(world, MINE)));
Core.Then("my alerts and my counters are as I left them", async (world: World) => expect(await settingsNow(world, MINE)).toEqual(mine.get(world)));

Core.Then("my backups have none of these:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const files = await readdir(await folderOf(world));
  expect(files.length).toBeGreaterThan(0);
  for (const { words = "" } of rows) {
    const secrets = await whatItStandsFor(world, words);
    for (const file of files) {
      const text = await readFile(await fileOf(world, file), "utf8");
      if (secrets.some((secret) => text.includes(secret))) throw new Error(`${words} is in ${file}`);
    }
  }
});
