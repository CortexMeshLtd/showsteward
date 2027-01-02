/** Files on my computer, and those of them in Your files: added, renamed, deleted. */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { expect } from "vitest";
import { addedFile, haveFile, keptAt, likeRow, likeThis, manyFiles, myFile, myFiles, whatItIs, whereIs } from "../../run/my-files.js";
import { MB, type Like } from "../../run/media-files.js";
import { beforeWhen, Given, Then, When, type Under } from "../../run/steps.js";
import { alsoTold } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { inAFile } from "../shared/a-file.js";
import { patiently } from "../shared/my-files.js";

/** Files that aren't pictures, sounds, videos or fonts, by the ending of their names: what is in one, and what adding it does. */
export interface OtherFiles {
  has(world: World, name: string, rows: Under["rows"]): Promise<void>;
  adds(world: World, name: string, rows: Under["rows"]): Promise<void>;
  /** I stop it while it is being added. */
  stops?(world: World, name: string): Promise<void>;
}
const others = new Map<string, OtherFiles>();
export const otherFiles = (ending: string, of: OtherFiles): void => void others.set(ending, of);
/** One that is inside another that is being added: null where it isn't that. */
type Waits = (world: World, name: string) => boolean | null;
const inOthers: Waits[] = [];
export const alsoWaits = (waits: Waits): void => void inOthers.push(waits);
const otherOf = (name: string): OtherFiles | undefined => [...others].find(([ending]) => name.endsWith(ending))?.[1];

// ------------------------------------------------------------ on my computer

Given("I have the file {string}", async (world: World, name: string) => void (await (otherOf(name)?.has(world, name, []) ?? haveFile(world, name))));
Given("I have the file {string}, with:", async (world: World, name: string, { rows }: Under) => {
  await (otherOf(name)?.has(world, name, rows) ?? haveFile(world, name, likeThis(rows)));
});
Given("I have these files:", async (world: World, { rows }: Under) => {
  for (const { name = "", ...row } of rows) await haveFile(world, name, likeRow(row));
});
Then("on my computer, the file {string} is as I left it", async (world: World, name: string) => {
  const disk = await world.disk();
  const file = await disk.find(name);
  const was = [...disk.asWritten("D:\\My files")].find(([place]) => place.endsWith(name))?.[1];
  if (!was) throw new Error(`I had no file "${name}"`);
  if (!(await readFile(file)).equals(was)) throw new Error(`"${name}" on my computer has changed`);
});

// ------------------------------------------------------------ being added

type Job = Awaited<ReturnType<typeof jobsNow>>[number];
const jobsNow = async (world: World) => (await (await world.client()).request("assets.importJobs", {})).jobs;
/** What the last thing I did was about: only of those am I told anything now. */
const lately = new WeakMap<World, string[]>();
for (const words of [/^I am told "/, /^I am told how/]) beforeWhen(words, (world) => Promise.resolve(void lately.delete(world)));
const latelyAdded = async (world: World): Promise<Job[]> => {
  const ids = lately.get(world);
  return ids ? (await jobsNow(world)).filter(({ id }) => ids.includes(id)) : [];
};
alsoTold(async (world) => (await latelyAdded(world)).map(({ message }) => message));

/** Every state each file has been in, in the order it all happened. */
const events = new WeakMap<World, { name: string; state: string }[]>();
async function starts(world: World, files: readonly { name: string; like?: Like }[]): Promise<void> {
  const client = await world.client();
  if (!events.has(world)) {
    const seen: { name: string; state: string }[] = [];
    events.set(world, seen);
    client.subscribe("assets.imports", ({ jobs }) => {
      for (const { fileName: name, state } of jobs) if (seen.findLast((one) => one.name === name)?.state !== state) seen.push({ name, state });
    });
    await world.time.settle();
  }
  const ids: string[] = [];
  for (const { name, like } of files) {
    const file = await whereIs(world, name, like);
    ids.push((await world.puts((core) => core.request("assets.importStart", { path: file }))).job.id);
  }
  lately.set(world, ids);
}
const isOver = ({ state }: Job): boolean => state === "added" || state === "not-added" || state === "cancelled";
/** A video takes a hundred seconds, one after the other. */
const inWords = (jobs: readonly Job[]): string => jobs.map(({ fileName, state, message }) => `${fileName}: ${state}, ${message}`).join("\n  ") || "nothing";
const areOver = (world: World): Promise<void> =>
  patiently(world, async () => {
    const left = (await jobsNow(world)).filter((job) => !isOver(job) && !job.heldWhileLive);
    if (left.length > 0) throw new Error(`Still being added: ${inWords(left)}`);
  });
const jobOf = async (world: World, name: string): Promise<Job> => {
  const jobs = await jobsNow(world);
  const job = jobs.findLast(({ fileName }) => fileName === name);
  if (!job) throw new Error(`"${name}" isn't being added. What is: ${inWords(jobs)}`);
  return job;
};
/** Added by itself, until that is done, or it has to wait for my stream. */
export async function addsFile(world: World, name: string, rows: Under["rows"] = []): Promise<void> {
  const other = otherOf(name);
  if (other) return other.adds(world, name, rows);
  await starts(world, [{ name, ...(rows.length > 0 ? { like: likeThis(rows) } : {}) }]);
  await areOver(world);
}
When("I add the file {string}", (world: World, name: string) => addsFile(world, name));
When("I add the file {string}, with:", (world: World, name: string, { rows }: Under) => addsFile(world, name, rows));
/** All at once: what comes of each is waited for by what looks at it. */
When("I add these files:", (world: World, { rows }: Under) =>
  starts(
    world,
    rows.map(({ name = "", ...row }) => ({ name, like: likeRow(row) })),
  ),
);
async function stops(world: World, name: string): Promise<void> {
  const { id } = await jobOf(world, name);
  lately.set(world, [id]);
  expect(await world.puts((client) => client.request("assets.importCancel", { id }))).toEqual({ cancelled: true });
}
When("I stop adding the file {string}", async (world: World, name: string) => {
  const other = otherOf(name);
  if (other?.stops) return other.stops(world, name);
  await stops(world, name);
  await world.time.sees(async () => expect(isOver(await jobOf(world, name))).toBe(true), 50);
});
When("the file {string} is ready at the moment I stop adding it", async (world: World, name: string) => {
  const disk = await world.disk();
  let itIs = false;
  // What came of it is about to be put among my files.
  void disk.waitsAt(/\.webm$/).is.then(() => (itIs = true));
  await patiently(world, () => Promise.resolve(expect(itIs, `"${name}" is ready`).toBe(true)));
  await stops(world, name);
  disk.goesOn();
  await world.time.sees(async () => expect(isOver(await jobOf(world, name))).toBe(true), 50);
});
/** Given: it has just begun, or waits. */
const comesTo = async (world: World, name: string, what: string, met: (job: Job) => boolean): Promise<void> => {
  if (!(await jobsNow(world)).some(({ fileName }) => fileName === name)) await starts(world, [{ name }]);
  await world.time.sees(async () => {
    const job = await jobOf(world, name);
    if (!met(job)) throw new Error(`"${name}" ${what}. It is: ${inWords([job])}`);
  }, 250);
};
for (const Is of [Given, Then]) {
  Is("the file {string} is being converted", (world: World, name: string) =>
    comesTo(world, name, "isn't being converted", ({ state }) => state === "converting"),
  );
  Is("the file {string} waits for my stream to end", async (world: World, name: string) => {
    if (Is === Given) await comesTo(world, name, "doesn't wait", ({ heldWhileLive }) => heldWhileLive);
    // However long that takes.
    else await waitsForTheStream(world, name);
  });
}
async function waitsForTheStream(world: World, name: string): Promise<void> {
  const inside = (): boolean | null => inOthers.map((waits) => waits(world, name)).find((it) => it !== null) ?? null;
  if (inside() !== null) {
    await world.time.advance(200_000);
    return expect(inside(), `"${name}" waits`).toBe(true);
  }
  await comesTo(world, name, "doesn't wait", ({ heldWhileLive }) => heldWhileLive);
  await world.time.advance(200_000);
  expect(await jobOf(world, name)).toMatchObject({ state: "waiting", heldWhileLive: true });
}
Then("the files are added one after the other, in that order", async (world: World) => {
  await areOver(world);
  const names = (await latelyAdded(world)).map(({ fileName }) => fileName);
  const seen = events.get(world)!;
  // Waiting is how each begins. Whatever else it was, it was between the one before it and the one after it.
  const worked = seen.filter(({ name, state }) => names.includes(name) && state !== "waiting").map(({ name }) => name);
  expect(worked.filter((name, i) => name !== worked[i - 1])).toEqual(names);
  expect((await latelyAdded(world)).map(({ state }) => state)).toEqual(names.map(() => "added"));
});

// ------------------------------------------------------------ in Your files

Given("I added the file {string}", async (world: World, name: string) => void (await addedFile(world, name)));
Then("the file {string} is added", async (world: World, name: string) => {
  await patiently(world, async () => {
    const all = (await myFiles(world)).map((one) => one.name);
    if (!all.includes(name)) throw new Error(`"${name}" isn't in Your files. There are: ${all.join(" · ") || "none"}\n  ${inWords(await jobsNow(world))}`);
  });
  // Named, and there for the overlay.
  const { id } = await myFile(world, name);
  if (!existsSync(await keptAt(world, id))) throw new Error(`"${name}" is in Your files, and the file itself isn't there`);
});
Then("the file {string} isn't added", async (world: World, name: string) => {
  await areOver(world);
  expect((await myFiles(world)).map((one) => one.name)).not.toContain(name);
});
for (const Has of [Given, Then])
  Has("I have {int} files of my own", async (world: World, count: number) => {
    if (Has === Given) await manyFiles(world, count);
    await world.time.settle();
    expect(await myFiles(world)).toHaveLength(count);
  });
When("I delete the file {string}", async (world: World, name: string) => {
  const { id } = await myFile(world, name);
  await world.does((client) => client.request("assets.remove", { id }));
});

/** `the file "raid.mp4" has:` is of the one in Your files. */
for (const ending of [".mp4", ".mov", ".webm", ".gif", ".png", ".jpg", ".flac", ".wav", ".mp3", ".ogg", ".ttf"])
  inAFile(ending, async (world, name, rows) => {
    const file = await myFile(world, name);
    return rows.map(({ what = "" }) => ({ what, is: whatItIs(file, what) }));
  });
/** "48 MB", "6.2 MB", "3 KB". */
function inShort(bytes: number): string {
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${bytes < 10 * MB ? Number((bytes / MB).toFixed(1)) : Math.round(bytes / MB)} MB`;
}
Then("I am told how big the file {string} was and how big it is now", async (world: World, name: string) => {
  const was = (await readFile(await (await world.disk()).find(name))).length;
  const now = (await readFile(await keptAt(world, (await myFile(world, name)).id))).length;
  const job = await jobOf(world, name);
  expect(job.conversion).toMatchObject({ bytesBefore: was, bytesAfter: now });
  const said = [was, now].map(inShort);
  if (!said.every((one) => job.message.includes(one))) throw new Error(`"${job.message}" doesn't say ${said.join(" and ")}`);
});
