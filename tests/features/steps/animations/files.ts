/** Animation files: one I am sent, brought in, and one of mine that I export. The files in Your files are steps/media/files.ts. */
import { existsSync } from "node:fs";
import { mkdir, readdir, truncate, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { packageFileName, type PackageApplyResult, type PackageImportProgress } from "../../../../packages/protocol/src/index.js";
import { animationFile, bringsWith, inTheAnimationFile } from "../../run/animation-files.js";
import { filesIn, filesOf, folderCalled, saysOf, theAnimation } from "../../run/my-animations.js";
import { MB } from "../../run/media-files.js";
import { at, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { inAFile, standsFor } from "../shared/a-file.js";
import { goesToAnotherPc } from "../shared/another-pc.js";
import { alsoWaits, otherFiles } from "../media/files.js";
import "../media/by-name.js";

const HERE = "D:\\My files";
const EXPORTS = "D:\\Exports";
/** Where the save box opens (apps/desktop/src/bridge/exported-files.ts). */
const exportsFolder = async (world: World): Promise<string> => {
  // It is this computer's own, which is there once ShowSteward has been started on it.
  await world.client();
  return path.join(world.windows.computer.home, "Videos", "ShowSteward", "Exports");
};

/** What an animation's file must never say of me. */
standsFor("my channel's name", async (world) => {
  const name = await world.onTwitch.signedInAs();
  return name ? [name, name.toLowerCase()] : [];
});
standsFor("a folder of my computer", async (world) => [path.basename(HERE), path.basename(EXPORTS), path.basename(await world.dir())]);
standsFor("what plays it", () => ["Follow", "usedBy", "playedBy"]);

// ------------------------------------------------------------ brought in

/** One that is being added. */
interface Adding {
  importId: string;
  answer: PackageApplyResult | null;
  now: PackageImportProgress | null;
}
const adding = new WeakMap<World, Adding>();
const ACTIONS = { "Keep both": "keep-both", "Replace mine": "replace" } as const;

/** From the file being chosen to all of it being in the library, or to where it waits. */
async function adds(world: World, name: string, rows: Under["rows"]): Promise<void> {
  const said = Object.fromEntries(rows.map(({ what = "", is = "" }) => [what, is]));
  const { "Goes in": to = "Base animations", "Same name": same = "Keep both", ...more } = said;
  if (Object.keys(more).length > 0) throw new Error(`Say what "${Object.keys(more).join('", "')}" of an import is, in steps/animations/files.ts`);
  const client = await world.client();
  const folder = await folderCalled(world, to);
  const disk = await world.disk();
  const sent = disk.real(`${HERE}\\${name}`);
  // Or one that a story has just exported.
  const file = existsSync(sent) ? sent : await disk.find(name);
  let importId: string | null = null;
  const names = new Map<number, string>();
  await world.does(async (core) => {
    const found = await core.request("animationPackages.inspect", { path: file });
    if (!found.ok) return found;
    importId = found.importId;
    for (const { index, conflict } of found.animations) if (conflict) names.set(index, conflict.name);
    return undefined;
  });
  if (importId === null) return;
  const it: Adding = { importId, answer: null, now: null };
  adding.set(world, it);
  const stop = client.subscribe("animationPackages.importing", (now) => void (it.now = now));
  const action = ACTIONS[same as keyof typeof ACTIONS];
  void client.request("animationPackages.apply", { importId, choices: [...names.keys()].map((index) => ({ index, action })) }).then(async (answer) => {
    // Its page puts what is new in the folder I chose.
    if (answer.added) for (const { id, replaced } of answer.animations) if (!replaced) await client.request("animations.move", { id, folder });
    it.answer = answer;
    stop();
  });
  // Until it is done, or it waits for my stream. One that I stop half way is left going.
  const isStopped = world.toCome.some((sentence) => sentence === `I stop adding the file "${name}"`);
  await world.time.sees(() => expect(isStopped || it.answer !== null || it.now?.heldWhileLive, `"${name}" is added`).toBeTruthy(), 250, 30 * 60_000);
  world.answered = it.answer?.added === false ? [it.answer.reason] : [];
}

otherFiles(".showsteward-anim", {
  async has(world, name, rows) {
    const disk = await world.disk();
    const really = rows.find(({ what }) => what === "Really")?.is;
    const tooLarge = /^larger than (\d+) MB$/.exec(really ?? "");
    const goneSince = really === "deleted a moment ago";
    const content = await animationFile(tooLarge || goneSince ? [] : rows.filter(({ what }) => what !== "Folder"));
    for (const id of bringsWith.get(content) ?? []) world.windows.notThereYet.add(id);
    const folder = rows.find(({ what }) => what === "Folder")?.is;
    if (folder) {
      if (folder !== "my exports folder") throw new Error(`Say where "${folder}" is, in steps/animations/files.ts`);
      // A place of ShowSteward's own on this computer, and not of the pretend disk.
      const exports = await exportsFolder(world);
      await mkdir(exports, { recursive: true });
      const there = path.join(exports, name);
      await writeFile(there, content);
      disk.called.set(name, there);
      return;
    }
    const file = await disk.write(`${HERE}\\${name}`, content);
    if (tooLarge) await truncate(file, Number(tooLarge[1]) * MB + 1);
    if (!goneSince) return;
    await disk.delete(file);
    // It is still asked for where it was.
    disk.called.set(name, file);
  },
  adds,
  async stops(world) {
    const it = adding.get(world);
    if (!it || it.answer) throw new Error("No animation file is being added");
    await world.does((client) => client.request("animationPackages.cancel", { importId: it.importId }));
    await world.time.sees(() => expect(it.answer, "it has stopped").not.toBeNull(), 50);
    const { answer } = it as { answer: PackageApplyResult };
    world.answered = answer.added ? [] : [answer.reason];
  },
});
/** A video in one that is being added: it has no line of its own in Add files. */
alsoWaits((world, name) => {
  const now = adding.get(world)?.now;
  return now?.name === name ? now.heldWhileLive : null;
});

// ------------------------------------------------------------ exported

async function exports(world: World, name: string, rows: Under["rows"]): Promise<void> {
  const said = Object.fromEntries(rows.map(({ what = "", is = "" }) => [what, is]));
  const { "Made by": by, "Left out": out = "", ...more } = said;
  if (Object.keys(more).length > 0) throw new Error(`Say what "${Object.keys(more).join('", "')}" of an export is, in steps/animations/files.ts`);
  const client = await world.client();
  const { id } = await theAnimation(world, name);
  const { defaults, media, fonts } = await client.request("animationPackages.plan", { id });
  const left = filesIn(out).map((one) => one.name);
  const refsOf = (all: readonly { name: string; ref: string }[]): string[] => all.filter((one) => left.includes(one.name)).map(({ ref }) => ref);
  const files = { leaveOut: refsOf(media), leaveOutFonts: refsOf(fonts) };
  expect(files.leaveOut.length + files.leaveOutFonts.length, `there is ${out}`).toBe(left.length);
  const folder = await (await world.disk()).folder(EXPORTS);
  const to = `${folder}/${packageFileName(defaults.name)}`;
  await world.does((core) => core.request("animationPackages.export", { id, ...defaults, ...(by === undefined ? {} : { madeBy: by }), ...files, path: to }));
}
When("I export the animation {string}", (world: World, name: string) => exports(world, name, []));
When("I export the animation {string}, with:", (world: World, name: string, { rows }: Under) => exports(world, name, rows));

/** On their own computer: from here on, "the animation …" and the viewers are my friend's. */
When("a friend with none of my files adds the file {string}", async (world: World, name: string) => {
  await goesToAnotherPc(world);
  await adds(world, name, []);
});

/** One of the files in Your files, on the computer the story is on now: what isn't there has only its number. */
Then("on stream, the words of {string} are in the font {string}", async (world: World, name: string, font: string) => {
  const document = world.overlay.called(name)[0]?.play?.document;
  if (document?.kind !== "html") throw new Error(`"${name}" isn't on stream, or it has no words. What is:\n  ${world.overlay.inWords()}`);
  expect((await filesOf(world, document, font)).split(", "), "its files").toContain(font);
  expect(document.css, "its words").toMatch(new RegExp(`\\.words \\{[^}]*font-family: "${font}"`));
});

const Page = at("screen");
/** From its page, the box is the computer's own. */
Page.When("I close the save box", async (world: World) => {
  void world.windows.computer.choose();
  await world.moment();
});
Page.When("I save it where it suggests", async (world: World) => {
  const { computer } = world.windows;
  const file = computer.offered;
  if (!file) throw new Error("The save box suggests nothing");
  await world.time.during(computer.choose(file));
  await world.moment();
  (await world.disk()).called.set(path.basename(file), file);
});
Page.Then("ShowSteward saves the file {string}", async (world: World, name: string) => {
  await world.moment();
  const file = path.join(world.windows.computer.home, ...name.split("\\"));
  expect(path.dirname(file)).toBe(await exportsFolder(world));
  expect(await readdir(await exportsFolder(world))).toContain(path.basename(file));
});
Page.Then("no file is made", async (world: World) => {
  await world.time.settle();
  const all = await readdir(world.windows.computer.home, { recursive: true });
  expect(all.filter((one) => one.endsWith(".showsteward-anim"))).toEqual([]);
  expect([...(await (await world.disk()).everything()).now.keys()].filter((one) => one.endsWith(".showsteward-anim"))).toEqual([]);
});
Page.Then("my exports folder opens", async (world: World) => {
  expect(world.windows.computer.opened.map((one) => path.resolve(one))).toContain(path.resolve(await exportsFolder(world)));
});

inAFile(".showsteward-anim", async (world, name, rows) => {
  const { manifest, documents, media, fonts } = await inTheAnimationFile(await (await world.disk()).find(name));
  const names = [...media, ...fonts].map(({ item }) => item.name);
  return Promise.all(
    rows.map(async ({ what = "", is = "" }) => {
      if (what === "Name") return { what, is: manifest.name };
      if (what === "Made by") return { what, is: manifest.madeBy };
      if (what !== "Files") return { what, is: await saysOf(world, documents[0]!, what, is) };
      const wanted = filesIn(is).map((one) => one.name);
      return { what, is: [...wanted.filter((one) => names.includes(one)), ...names.filter((one) => !wanted.includes(one))].join(", ") };
    }),
  );
});
