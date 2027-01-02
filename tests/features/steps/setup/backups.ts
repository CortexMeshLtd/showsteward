/** Whole copies to a folder of mine: when they are made, what is in one, what it takes to open one, and what can go wrong. */
import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { formatBytes, openBackup } from "../../../../packages/core/src/backups/format.js";
import { BACKUP_PASSWORD_SECRET } from "../../../../packages/core/src/backups/index.js";
import { BACKUP_SPARE_ROOM } from "../../../../packages/protocol/src/index.js";
import { backupsOf, ENDING, MY_BACKUPS } from "../../run/backups-world.js";
import { inABackup, whatIsIn } from "../../run/in-a-backup.js";
import { settingCalled } from "../../run/by-name.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import { unzip } from "../../run/unzip.js";
import type { World } from "../../run/world.js";
import { addsSound, mySound, onceMySound } from "../shared/alerts.js";

const Core = at("core");

// ------------------------------------------------------------ when they are made

Given("backups are made {string}", async (world: World, often: string) => {
  const [, daily] = /^every day at (\d\d:\d\d)$/.exec(often) ?? [];
  const [, day, weekly] = /^every week on (\w+) at (\d\d:\d\d)$/.exec(often) ?? [];
  if (!daily && !weekly && often !== "after each stream") throw new Error(`Backups are never made "${often}"`);
  await backupsOf(world).haveAFolder();
  for (const [name, is] of Object.entries({
    When: daily ? "Every day" : weekly ? "Every week" : "After each stream",
    ...(day ? { Day: day } : {}),
    ...(daily || weekly ? { Time: daily ?? weekly } : {}),
    "A whole copy to a folder": "on",
  }))
    await settingCalled(name).set(world, is);
  await world.time.settle();
});
When("I choose/chose the folder {string} for my backups", (world: World, folder: string) => backupsOf(world).goTo(folder));

/** Since the story last spoke of one. */
Then("{int} backup(s) is/are made", async (world: World, count: number) => {
  const backups = backupsOf(world);
  await backups.isDone();
  const made = await backups.fresh();
  if (made.length !== count) throw new Error(`${made.length} are: ${made.map((file) => path.basename(file)).join(" · ")}`);
  for (const file of made) await backups.open(file, null, ({ entries }) => expect(entries.length).toBeGreaterThan(10));
});
Then("no backup is made", async (world: World) => {
  const backups = backupsOf(world);
  await backups.isDone();
  expect((await backups.fresh()).map((file) => path.basename(file)).join(" · ")).toBe("");
});

// ------------------------------------------------------------ one that is being made

Given("a backup is being made", (world: World) => backupsOf(world).isBeingMade());
When("the backup is finished", async (world: World) => {
  const backups = backupsOf(world);
  await backups.goesOn();
  await backups.isDone();
});
const running = async (world: World) => {
  const { running: now } = await backupsOf(world).state();
  if (!now) throw new Error("No backup is being made");
  return now;
};
const HOW: Record<string, { paused: boolean }> = { "running slowly": { paused: false }, paused: { paused: true } };
Then("the backup is {string}", async (world: World, how: string) => {
  const is = HOW[how];
  if (!is) throw new Error(`A backup is "${Object.keys(HOW).join('" or "')}", and never "${how}"`);
  await backupsOf(world).goesOn();
  // One look at OBS, and what a page is told of twice a second.
  await world.time.advance(1_000);
  const before = await running(world);
  await world.time.advance(1_000);
  const now = await running(world);
  const goesOn = now.phase !== before.phase || now.doneBytes > before.doneBytes;
  if (!now.slow || now.paused !== is.paused || goesOn === is.paused)
    throw new Error(`It was ${JSON.stringify(before)}, and a second later ${JSON.stringify(now)}`);
});

// ------------------------------------------------------------ those I have

/** "Old PC" is from the computer I had before, with something in it that I don't have here. */
export const SOMETHING = [{ what: "Commands", is: "!old" }];
Given("I have the backup {string}", (world: World, name: string) =>
  name === "Old PC" ? backupsOf(world).haveFromElsewhere(name, SOMETHING) : backupsOf(world).have(name),
);
Given("I have the backup {string}, with:", async (world: World, name: string, { rows }: Under) => {
  const all = rows.map(({ what = "", is = "" }) => ({ what, is }));
  // However much there is in it, that is all a story says of it: it is one of my own here.
  if (all.length === 1 && all[0]!.what === "Size") {
    const [, size, unit = ""] = /^(\d+) (MB|GB)$/.exec(all[0]!.is) ?? [];
    if (!size) throw new Error(`A backup is "640 MB" or "2 GB", and never "${all[0]!.is}"`);
    const bytes = Number(size) * 1024 ** (unit === "GB" ? 3 : 2);
    const { under } = await world.disk();
    const video = await (await world.disk()).write("D:\\Pictures\\Party.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
    const added = await world.time.during((await world.client()).request("assets.import", { path: video, name: "Party" }));
    if (!added.added) throw new Error("There is nothing in it that could be so large");
    under.sizes.set(ENDING, bytes);
    await backupsOf(world).have(name);
    // Each one is as large as what goes in it, which ShowSteward works out as it starts.
    under.sizes.set(added.asset.id, bytes);
    await world.closeShowSteward();
    return world.startShowSteward();
  }
  await backupsOf(world).haveFromElsewhere(name, all);
});
Given("I have the backup {string}, made on another PC", (world: World, name: string) => backupsOf(world).haveFromElsewhere(name, SOMETHING));
Given("I have the backup {string}, locked with {string}", (world: World, name: string, password: string) =>
  backupsOf(world).haveFromElsewhere(name, SOMETHING, async () => {
    // Nobody can change a locked one afterwards, so it is that channel's from the start.
    const [, channel] = /from the channel "(.+)"$/.exec(world.toCome.find((said) => said.startsWith(`the backup "${name}" is from `)) ?? "") ?? [];
    if (channel) await world.onTwitch.signIn(channel);
    await lock(world, password);
  }),
);
Given("the backup {string} is from the channel {string}", (world: World, name: string, channel: string) =>
  expect(path.basename(backupsOf(world).placeOf(name))).toContain(` ${channel.toLowerCase()} `),
);
/** Files by who made them, and what I have done to them since. */
export const MADE_BY: Record<string, (world: World, name: string, folder: string) => Promise<unknown>> = {
  me: async (world, name, folder) => (await world.disk()).write(`${folder}\\${name}`, "A picture of mine"),
  ShowSteward: (world, name) => backupsOf(world).have(name),
  "ShowSteward, and I renamed it": async (world, name) => {
    const backups = backupsOf(world);
    const file = await backups.have(name);
    const to = path.join(path.dirname(file), `${name}${ENDING}`);
    await rename(file, to);
    await backups.call(to, name);
  },
  "ShowSteward, and I changed it": async (world, name) => {
    const backups = backupsOf(world);
    const file = await backups.have(name);
    await appendFile(file, "changed");
    await backups.call(file, name);
  },
  "another copy of ShowSteward": async (world, name, folder) => {
    const backups = backupsOf(world);
    await backups.elsewhere(async () => {
      await backups.goTo(folder);
      await backups.have(name);
    });
  },
};
Given("the folder {string} has:", async (world: World, folder: string, { rows }: Under) => {
  // None of them takes an earlier one away while they are put there.
  const keep = settingCalled("How many to keep");
  const kept = await keep.get(world);
  await keep.set(world, "100");
  await backupsOf(world).goTo(folder);
  for (const { file = "", "made by": by = "" } of rows) {
    const make = MADE_BY[by];
    if (!make) throw new Error(`A file is made by "${Object.keys(MADE_BY).join('", "')}", and never "${by}"`);
    await make(world, file, folder);
  }
  await keep.set(world, kept);
  await world.time.settle();
});
Core.Then("the folder {string} has:", async (world: World, folder: string, { rows }: Under) => {
  const backups = backupsOf(world);
  await backups.isDone();
  const files = rows.map(({ file = "" }) => file);
  expect((await backups.inFolder(folder, files)).sort()).toEqual([...files].sort());
});
Then("the backup {string} is as I left it", (world: World, name: string) => backupsOf(world).isAsMade(name));
Core.Then("the folder {string} is as I left it", (world: World, folder: string) => backupsOf(world).folderIsUntouched(folder));
Core.Then("the file {string} is as I left it", async (world: World, name: string) => backupsOf(world).isUntouched(name));

// ------------------------------------------------------------ a folder that isn't there, and other trouble

/** Deleted, so that nobody can put anything in it without making it again. */
const goes = async (world: World, folder: string): Promise<void> => {
  const disk = await world.disk();
  await disk.delete(disk.real(folder));
};
Given("the folder {string} {can} be found", async (world: World, folder: string, can: boolean) => {
  if (can) throw new Error("It can be found unless a story says otherwise");
  await goes(world, folder);
});
Then("there is no folder {string}", async (world: World, folder: string) => {
  await world.time.settle();
  const place = (await world.disk()).real(folder);
  const why = await stat(place).then(
    () => "it is there",
    ({ code }: NodeJS.ErrnoException) => code,
  );
  expect(why).toBe("ENOENT");
});
Then("nothing is saved anywhere else", async (world: World) => {
  await world.time.settle();
  const { now, before } = await (await world.disk()).everything();
  expect([...now.keys()].filter((file) => !before.has(file))).toEqual([]);
});
Given("the last {int} backups weren't made", async (world: World, count: number) => {
  const backups = backupsOf(world);
  await goes(world, MY_BACKUPS);
  for (let i = 0; i < count; i++) {
    await world.puts((client) => client.request("backups.runNow", {}));
    await backups.isDone();
  }
  await mkdir((await world.disk()).real(MY_BACKUPS), { recursive: true });
  expect(await backups.fresh()).toEqual([]);
  expect((await backups.state()).problem?.missed).toBe(count);
});
Given("my last backup is {int} days old", async (world: World, days: number) => {
  const backups = backupsOf(world);
  await backups.have("The last one");
  // ShowSteward has been closed since: it would have made more.
  await world.closeShowSteward();
  await world.time.leap(days * 24 * 60 * 60_000);
  if (!world.toCome.some((said) => said.includes("I start ShowSteward"))) await world.startShowSteward();
});
for (const [words, attention] of [
  ["my backups need my attention", true],
  ["my backups don't need my attention", false],
] as const)
  Then(words, async (world: World) => {
    await world.time.settle();
    expect((await backupsOf(world).state()).problem?.attention ?? false).toBe(attention);
  });

const MB = 1_000_000;
const TROUBLE: Record<string, (world: World) => Promise<void>> = {
  "it reads back wrong": async (world) => void ((await world.disk()).under.spoils = /\.partial$/),
  "it needs 2 GB and 500 MB is free": async (world) => {
    const { under } = await world.disk();
    const sound = await addsSound(world, "A long one");
    under.sizes.set(sound, Math.floor((2_000 * MB) / (1 + BACKUP_SPARE_ROOM)));
    under.free = 500 * MB;
    expect(formatBytes(under.free)).toBe("500 MB");
  },
};
Given("the next backup goes wrong, as {string}", async (world: World, trouble: string) => {
  const comes = TROUBLE[trouble];
  if (!comes) throw new Error(`Say how a backup goes wrong when "${trouble}"`);
  await comes(world);
});

// ------------------------------------------------------------ what is in one

inABackup(/^the sound (.+)$/, async (world, { holds }, name) => {
  const id = (await mySound(world, name)) ?? onceMySound(world, name);
  if (!id) throw new Error(`I never had a sound "${name}"`);
  return holds.has(`files/${id}`);
});
for (const [words, all] of [
  ["the new backup has:", true],
  ["the new backup has none of these:", false],
] as const)
  Then(words, async (world: World, { rows }: Under) => {
    await backupsOf(world).isDone();
    const file = (await backupsOf(world).all()).at(-1)!;
    const said = rows.map(({ what = "" }) => what);
    expect(await whatIsIn(world, file, await world.secrets.get(BACKUP_PASSWORD_SECRET), said)).toEqual(said.map((what) => ({ what, "is in it": all })));
  });

// ------------------------------------------------------------ what it takes to open them

const lock = (world: World, password: string): Promise<void> => world.does((client) => client.request("backups.setPassword", { password }));
Given("my backups are locked with {string}", async (world: World, password: string) => {
  await lock(world, password);
  expect(world.answered).toEqual([]);
});
When("I lock my backups with {string}", lock);
Given("this computer's secure store isn't working", async (world: World) => {
  await world.core();
  world.passwords.failWith = new Error("Credential Manager isn't running");
});
Given("the password has gone from this computer's secure store", async (world: World) => {
  expect(await world.secrets.get(BACKUP_PASSWORD_SECRET)).not.toBeNull();
  await world.secrets.delete(BACKUP_PASSWORD_SECRET);
});

const NONE = "none, in any zip tool";
const anyToolReads = (file: string): Promise<boolean> =>
  Promise.resolve()
    .then(() => unzip(file).has("manifest.json"))
    .catch(() => false);
/** Whether a password opens a backup, by what is in the file. Each try is half a second of work that is slow on purpose, and the same file gives the same answer. */
const tried = new WeakMap<World, Map<string, boolean>>();
async function opens(world: World, file: string, password: string, tempDir: string): Promise<boolean> {
  const before = tried.get(world) ?? new Map<string, boolean>();
  tried.set(world, before);
  const key = `${createHash("sha256")
    .update(await readFile(file))
    .digest("hex")} ${password}`;
  const known = before.get(key);
  if (known !== undefined) return known;
  const opened = await openBackup(file, { password, tempDir });
  const itOpens = !("problem" in opened);
  if (itOpens) await opened.close();
  before.set(key, itOpens);
  return itOpens;
}
/** Each of them in turn, the oldest first: with its own password, and with nothing else. */
Then("the backups open with:", async (world: World, { rows }: Under) => {
  const backups = backupsOf(world);
  await backups.isDone();
  const tempDir = path.join(await world.dir(), "looks");
  const passwords = [...new Set(rows.map(({ password = "" }) => password))].filter((one) => one !== NONE);
  const found = [];
  for (const file of await backups.all()) {
    const by = (await anyToolReads(file)) ? [NONE] : [];
    for (const password of passwords) {
      // One without a lock opens with any.
      if (by[0] !== NONE && (await opens(world, file, password, tempDir))) by.push(password);
    }
    found.push({ password: by.join(" and ") || "nothing" });
  }
  await rm(tempDir, { recursive: true, force: true });
  expect(found).toEqual(rows);
});
