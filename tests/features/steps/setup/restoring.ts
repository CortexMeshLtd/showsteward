/** A whole backup brought back here: which one, what it does to what I have, what comes of it when something goes wrong, and "Back on air". */
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { BACKUP_SIGN_INS, type BackupSignIn } from "../../../../packages/protocol/src/index.js";
import { backupsOf } from "../../run/backups-world.js";
import { canBeAsked } from "../../run/asked.js";
import { button, settingCalled } from "../../run/by-name.js";
import { keptNow } from "../../run/my-set-up.js";
import { sourceOf } from "../../run/my-folders.js";
import { hasFoldersOfMine, isOn } from "../../run/outside.js";
import { restoringOf } from "../../run/restoring.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import { alsoSays } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { becomes } from "../shared/stream.js";
import { MADE_BY, SOMETHING } from "./backups.js";
import { isAFirebotFile, isASetupFile } from "./from-another-app.js";
import { isAFileWithAMenu } from "./in-setup.js";

const Core = at("core");
const Page = at("screen");

// ------------------------------------------------------------ restoring, and undoing it

Core.When("I restore the backup {string}", (world: World, name: string) => restoringOf(world).restore(name));
Core.When("I undo the restore", (world: World) => restoringOf(world).undo());
Given("I have restored a backup {int} times", async (world: World, times: number) => {
  for (let i = 0; i < times; i++) {
    await restoringOf(world).restore("Old PC");
    expect(world.answered).toEqual([]);
  }
});
Then("everything of mine is as it was", (world: World) => restoringOf(world).isAsItWas());
Then("everything in the backup {string} is here", async (world: World, name: string) => {
  await restoringOf(world).isOver();
  await backupsOf(world).isHere(name);
});
Core.Then("my commands are:", async (world: World, { rows }: Under) => {
  await restoringOf(world).isOver();
  // "!commands" is ShowSteward's own.
  const all = (await world.commands.all()).filter(({ name }) => name !== "commands").map(({ name }) => ({ name: `!${name}` }));
  const byName = (list: { name?: string }[]) => list.map(({ name = "" }) => name).sort();
  expect(byName(all)).toEqual(byName(rows));
});
When("I choose the backup {string}", async (world: World, name: string) => void (await restoringOf(world).choose(name)));
When("I open the backup {string} with the password {string}", (world: World, name: string, password: string) => restoringOf(world).opens(name, password));
Then("I {can} see what comes back", async (world: World, can: boolean) => expect(await restoringOf(world).isSeen()).toBe(can));
Then("only the copies from before the newest {int} restores are kept", async (world: World, count: number) => {
  const { copies } = restoringOf(world);
  expect(copies.length).toBeGreaterThan(count);
  const place = path.join(await world.dir(), "data", "backups", "whole");
  expect((await readdir(place)).sort()).toEqual(copies.slice(-count).sort());
});

// ------------------------------------------------------------ what goes wrong

When("my PC goes off before everything is in place", (world: World) => expect(world.isRunning).toBe(false));
Given("one of its files can't be put in place", async (world: World) => {
  (await world.disk()).under.stuck = (from) => /[\\/]restore-pending[\\/]settings[\\/]rules\.json$/.test(from);
});
/** What is really at a file that is called a backup. */
const REALLY: Record<string, (world: World, name: string) => Promise<unknown>> = {
  "a backup that was cut short": async (world, name) => {
    const file = backupsOf(world).placeOf(name);
    const whole = await readFile(file);
    await writeFile(file, whole.subarray(0, Math.floor(whole.length / 2)));
  },
  "a photo": (world, name) =>
    writeFile(backupsOf(world).placeOf(name), Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Buffer.from("JFIF, a photo of a castle"), 0xff, 0xd9])),
  "a backup I deleted a moment ago": async (world, name) => (await world.disk()).delete(backupsOf(world).placeOf(name)),
  "a backup from a newer ShowSteward": (world, name) =>
    backupsOf(world).rewrites(name, (parts) => {
      const manifest = JSON.parse(parts.get("manifest.json")!.toString("utf8")) as object;
      parts.set("manifest.json", Buffer.from(JSON.stringify({ ...manifest, formatVersion: 2, appVersion: "99.0.0" })));
    }),
  "a backup with more files than my disk has room for": async (world) => void ((await world.disk()).under.free = 10_000),
};
Given("I have the file {string}, with:", async (world: World, name: string, { rows }: Under) => {
  const [row, ...more] = rows;
  if (row?.what === "Menu" && more.length === 0) return isAFileWithAMenu(world, name, row.is ?? "");
  if (name.endsWith(".firebotsetup")) return isASetupFile(world, name, rows);
  if (row?.what === "Really" && more.length === 0 && (await isAFirebotFile(world, name, row.is ?? ""))) return;
  const comes = row?.what === "Really" && more.length === 0 && REALLY[row.is ?? ""];
  if (!comes) throw new Error(`A file is "Really" one of these: ${Object.keys(REALLY).join(" · ")}`);
  await backupsOf(world).haveFromElsewhere(name, SOMETHING);
  await comes(world, name);
});

// ------------------------------------------------------------ where it is

Given("the folder {string} has the backup {string}", async (world: World, folder: string, name: string) => {
  await hasFoldersOfMine(world);
  // It closes and starts again once a sentence looks at what came of it.
  restoringOf(world);
  if (!backupsOf(world).has(name)) await backupsOf(world).haveFromElsewhere(name, SOMETHING);
  await backupsOf(world).isAt(name, folder);
});

/** While ShowSteward is open. */
When("I put the backup {string} in the folder {string}", async (world: World, name: string, folder: string) => {
  (await world.disk()).named.set("D:\\Music\\Documents", "Documents");
  await backupsOf(world).isAt(name, folder);
});
/** Its window comes to the front again. */
Page.When("I come back to ShowSteward", async (world: World) => {
  await world.windows.front().page.evaluate("window.dispatchEvent(new Event('focus'))");
  await world.moment();
});
Given("the folder {string} is on {string}", (world: World, folder: string, where: string) => isOn(world, folder, where));
/** The dialog opens in it, so it is there for as long as I am asked. */
Page.Then("I am offered the folder {string}", (world: World, folder: string) => {
  const { computer } = world.windows;
  expect(computer.offered).toBe(path.join(computer.home, ...folder.split("\\")));
  expect(existsSync(computer.offered!)).toBe(true);
});
Page.Then("the folder I was offered is gone again", (world: World) => expect(existsSync(world.windows.computer.offered!)).toBe(false));
Page.Then("I am asked for a folder", (world: World) => expect(world.windows.computer.dialogs).toHaveLength(1));
/** Each is made on its own day, so the one from longest ago comes first, wherever it is in the table. */
Given("I have these backups:", async (world: World, { rows }: Under) => {
  const all = rows.map(({ name = "", made = "", "made by": by = "" }) => ({ name, made, by: by === "this copy" ? "ShowSteward" : by }));
  await backupsOf(world).haveAFolder();
  const folder = (await world.disk()).said((await backupsOf(world).state()).schedule.folder!);
  for (const { name, made, by } of all.sort((a, b) => Date.parse(a.made) - Date.parse(b.made))) {
    const make = MADE_BY[by];
    if (!make) throw new Error(`A backup is made by "this copy" or "another copy of ShowSteward", and never "${by}"`);
    await becomes(world, made);
    await make(world, name, folder);
  }
});

// ------------------------------------------------------------ what belongs to this PC

const where = new WeakMap<World, unknown>();
Given("my windows are where I like them", async (world: World) => {
  const place = (x: number) => ({ monitor: null, x, y: 40, width: 1200, height: 900, maximized: false, fullScreen: false, offEdge: false });
  await world.keepInstead("windows", () => ({ places: { dashboard: place(10), studio: place(700) }, compactMode: false, openExtras: [] }), 2);
  where.set(world, await keptNow(world, "windows"));
});
Then("my windows open in the same places", async (world: World) => expect(await keptNow(world, "windows")).toEqual(where.get(world)));
Then("backups are made {string}", async (world: World, often: string) => {
  const [, time] = /^every day at (\d\d:\d\d)$/.exec(often) ?? [];
  if (!time) throw new Error(`Say how it shows that backups are made "${often}"`);
  const is: Record<string, string> = {};
  for (const name of ["A whole copy to a folder", "When", "Time"]) is[name] = await settingCalled(name).get(world);
  expect(is).toEqual({ "A whole copy to a folder": "on", When: "Every day", Time: time });
});

// ------------------------------------------------------------ "Back on air"

const NAMES: Record<string, BackupSignIn> = { Twitch: "twitch", "Ko-fi": "kofi", Discord: "discord", Tiltify: "tiltify" };
const serviceCalled = (name: string): BackupSignIn => {
  const found = NAMES[name] ?? BACKUP_SIGN_INS.find((one) => one === name.toLowerCase());
  if (!found) throw new Error(`"Back on air" has no "${name}". It has: ${Object.keys(NAMES).join(" · ")}`);
  return found;
};
const walk = async (world: World) => {
  await restoringOf(world).isOver();
  const { restore } = await (await world.client()).request("backups.getAfterRestore", {});
  if (!restore) throw new Error('There is no "Back on air"');
  return restore;
};
alsoSays(async (world, name) => (name === "Back on air" ? (await walk(world)).look : undefined));
Core.Then("{string} has:", async (world: World, name: string, { rows }: Under) => {
  if (name !== "Back on air") throw new Error(`Say what "${name}" has`);
  // Each ticks itself a moment after its service has answered.
  await world.time.sees(async () => {
    const { signIns, done, later } = await walk(world);
    // OBS has a step of its own there.
    const is = signIns
      .filter((one) => one !== "obs")
      .map((one) => ({
        service: Object.entries(NAMES).find(([, id]) => id === one)?.[0] ?? one,
        is: done.includes(one) ? "Done" : later.includes(one) ? "Later" : "to do",
      }));
    expect(is).toEqual(rows);
  });
});
for (const [words, as] of [
  ["Done on …", "done"],
  ["Later on …", "later"],
] as const)
  button(words, async (world, name = "") => (await world.client()).request("backups.markAfterRestore", { step: serviceCalled(name), as }));
button("Use this folder on …", async (world, folder = "") =>
  (await world.client()).request("musicLibrary.useFolder", { id: (await sourceOf(world, folder)).id }),
);
const STEPS = { "Sign in again": "sign-ins", OBS: "obs", "What else needs a look": "look" } as const;
Given("only {string} is still to do on {string}", async (world: World, left: string, on: string) => {
  expect(on).toBe("Back on air");
  expect(Object.keys(STEPS)).toContain(left);
  for (const [name, step] of Object.entries(STEPS))
    if (name !== left) await world.puts((client) => client.request("backups.markAfterRestore", { step, as: "later" }));
});

/** The sources of ShowSteward's that OBS had, and has no more. */
const gone = new WeakMap<World, { layout: string; name: string }[]>();
Given("{int} of ShowSteward's sources are missing from OBS", async (world: World, count: number) => {
  const client = await world.client();
  // Each layout of every group in a scene of its own, as I had it before.
  for (const group of await groupsOf(world))
    for (const layout of group.layouts) {
      const name = `${group.name}, ${layout.name}`;
      await world.obs.does((obs) => obs.addScene(name));
      const scenes = [{ name, uuid: world.obs.scene(name).uuid }];
      expect(await world.time.during(client.request("overlayLayouts.setScenes", { layout: layout.id, scenes }))).toMatchObject({ problem: null });
    }
  const all = (await groupsOf(world)).flatMap(({ layouts }) => layouts.map(({ id, obs }) => ({ layout: id, name: obs!.source! })));
  expect(all.length).toBeGreaterThanOrEqual(count);
  gone.set(world, all.slice(-count));
  for (const { name } of gone.get(world)!)
    // Taken out of the only scene it is in, it is gone.
    await world.obs.does((obs) => {
      for (const scene of [...obs.scenes]) if (scene.items.some(({ sourceName }) => sourceName === name)) obs.removeSceneItem(scene.name, name);
    });
  await world.time.advance(3_000);
});
const groupsOf = async (world: World) => {
  const client = await world.client();
  const { groups } = await client.request("gameLayouts.get", {});
  return Promise.all(groups.map(async ({ id, name }) => ({ name, layouts: (await client.request("overlayLayouts.get", { group: id })).layouts })));
};
Page.Then("the list {string} has every layout of the groups {string} and {string}", async (world: World, list: string, ...names: string[]) => {
  const page = world.windows.front();
  const rows = (await page.lists(await page.listCalled(list))).flat(2);
  const wanted = (await groupsOf(world)).filter(({ name }) => names.includes(name)).flatMap(({ layouts }) => layouts.map(({ obs }) => obs!.source ?? ""));
  expect(wanted.length).toBeGreaterThan(1);
  for (const source of [...wanted.filter(Boolean), ...gone.get(world)!.map(({ name }) => name)]) expect(rows).toContain(source);
});
/** One of the group in use is mended, and one of another group is given its scenes again. */
Page.Then("ShowSteward is asked to {string}, with only those {int} sources", (world: World, words: string, count: number) => {
  expect(words).toBe("Put back in OBS");
  const puts = world.windows.asks.filter(({ method }) => method === "overlayLayouts.fix" || method === "overlayLayouts.setScenes");
  const asked = [...new Set(puts.map(({ params }) => (params as { layout: string }).layout))];
  expect(asked).toHaveLength(count);
  expect([...asked].sort()).toEqual(
    gone
      .get(world)!
      .map(({ layout }) => layout)
      .sort(),
  );
});

/** One that used no service of any kind. */
Given("I restored the backup {string}", async (world: World, name: string) => {
  await backupsOf(world).haveFromElsewhere(name, SOMETHING, () => world.onTwitch.signOut());
  await restoringOf(world).restore(name);
  expect(world.answered).toEqual([]);
});
Given("I restored the backup {string}, with:", async (world: World, name: string, { rows }: Under) => {
  await backupsOf(world).haveFromElsewhere(
    name,
    rows.map(({ what = "", is = "" }) => ({ what, is })),
  );
  await restoringOf(world).restore(name);
  expect(world.answered).toEqual([]);
});
/** Which one it was, by what waits to be put in place: a choice goes by a number that means nothing afterwards. */
canBeAsked("Restore the backup", "backups.restore", {
  with: async (_asked, world) => {
    const file = path.join(await world.dir(), "data", "restore-pending", "plan.json");
    // It copies everything there is first, which is the disk's to do.
    await world.time.until("The restore waits for the next start", () => existsSync(file), 50, Infinity);
    const { madeAt } = JSON.parse(await readFile(file, "utf8")) as { madeAt: string };
    return { Backup: await backupsOf(world).madeAt(madeAt) };
  },
});
Given("I undid the restore", (world: World) => restoringOf(world).undo());
/** With a new link pasted into Ko-fi: the one there was needs a key that no backup holds. */
Core.When("I connect Ko-fi", async (world: World) => {
  expect(await world.donations.asksForLink("kofi", "a new one")).not.toBeNull();
  await world.donations.sendsTest({ value: 3, currency: "GBP" });
  await world.time.sees(async () => expect((await world.donations.state("kofi")).status).toBe("on"));
});
