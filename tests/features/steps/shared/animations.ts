/** The animations and the files of my library, by their names. What plays one: plays-animation.ts. */
import { existsSync } from "node:fs";
import { expect } from "vitest";
import { animationFiles } from "../../../../packages/protocol/src/index.js";
import {
  allAnimations,
  changeAnimation,
  copyAnimation,
  documentOf,
  folderCalled,
  haveAnimation,
  haveMany,
  readAnimation,
  theAnimation,
} from "../../run/my-animations.js";
import { keptAt } from "../../run/my-files.js";
import { alsoSeen } from "../../run/seeing.js";
import { beforeWhen, Given, justBefore, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { animationCalled } from "./rewards.js";

const animations = async (world: World) => (await (await world.client()).request("animations.list", {})).animations;
/** One of ShowSteward's own is as its line in the library has it: there is no file of mine to read. */
const document = async (world: World, name: string): Promise<unknown> => {
  const found = (await animations(world)).find((one) => one.name === name);
  if (!found) return undefined;
  const { usedBy: _usedBy, ...line } = found;
  return found.builtIn ? line : (await world.client()).request("animations.get", { id: found.id });
};

/** Each as it was when it was first there: ShowSteward's own change of it is none of mine. */
const left = new WeakMap<World, Map<string, unknown>>();
const seen = async (world: World, name: string): Promise<void> => {
  const all = left.get(world) ?? new Map<string, unknown>();
  left.set(world, all.set(name, all.get(name) ?? (await document(world, name))));
};
beforeWhen(/^the animation "(.*)" is as I left it$/, seen);
/** One that I make among other things I do is seen before the next of them. */
justBefore(/^(?!the animation ".*" is as I left it$)/, async (world) => {
  for (const [name, was] of left.get(world) ?? []) if (!was) await seen(world, name);
});
Then("the animation {string} is as I left it", async (world: World, name: string) => {
  const was = left.get(world)?.get(name);
  if (!was) throw new Error(`I had no animation "${name}"`);
  expect(await document(world, name)).toEqual(was);
});
Then("there is no animation {string}", async (world: World, name: string) => {
  await world.time.settle();
  expect((await animations(world)).map((one) => one.name)).not.toContain(name);
});
Then("there is no file {string}", async (world: World, name: string) => {
  await world.time.settle();
  const { assets } = await (await world.client()).request("assets.list", {});
  expect(assets.map((one) => one.name)).not.toContain(name);
});

/** By a button on my deck, for nobody. */
When("the animation {string} plays", async (world: World, name: string) => {
  const input = { target: await animationCalled(world, name) };
  await world.does((client) => client.request("remote.run", { action: "effects.play", input }));
});

// ------------------------------------------------------------ mine, and what each is like (run/my-animations.ts)

Given("I have the animation {string}, with:", async (world: World, name: string, { rows }: Under) => void (await haveAnimation(world, name, rows)));
/** Each with its name, and what its other headings say of it: "made with", "folder". */
Given("I have these animations:", async (world: World, { rows }: Under) => {
  for (const { name = "", ...more } of rows)
    await haveAnimation(
      world,
      name,
      Object.entries(more).map(([what, is]) => ({ what: what[0]!.toUpperCase() + what.slice(1), is })),
    );
});
When("I change/changed the animation {string} to have:", (world: World, name: string, { rows }: Under) => changeAnimation(world, name, rows));
Then("the animation {string} has:", async (world: World, name: string, { rows }: Under) => {
  // One in a file I add may wait for its videos.
  await world.time.sees(() => theAnimation(world, name), 1_000, 30 * 60_000);
  await world.time.sees(async () => expect(await readAnimation(world, name, rows), `"${name}"`).toEqual(rows), 100, 2_000);
});

When("I copy the animation {string}", (world: World, name: string) => copyAnimation(world, name));
When("I copy the animation {string} to the folder {string}", (world: World, name: string, folder: string) => copyAnimation(world, name, folder));
When("I rename the animation {string} to {string}", async (world: World, name: string, to: string) => {
  const { id } = await theAnimation(world, name);
  await world.does((client) => client.request("animations.rename", { id, name: to }));
});
When("I delete the animation {string}", async (world: World, name: string) => {
  const { id } = await theAnimation(world, name);
  await world.does((client) => client.request("animations.remove", { id }));
});
/** The page that is open hears of it as it would there. */
When("the animation {string} is deleted in another window", async (world: World, name: string) => {
  const { id } = await theAnimation(world, name);
  await world.does((client) => client.request("animations.remove", { id }));
  await world.moment();
});
/** The newest first, each with the folder it is in. */
Then("my animations are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const mine = (await allAnimations(world)).filter(({ builtIn }) => !builtIn);
  const wanted = await Promise.all(rows.map(async ({ name, folder }) => ({ name, ...(folder ? { folder: await folderCalled(world, folder) } : {}) })));
  expect(mine.map(({ name, folder }) => ({ name, ...(rows[0]?.folder ? { folder } : {}) }))).toEqual(wanted);
});
for (const Has of [Given, Then])
  Has("I have {int} animations of my own", async (world: World, count: number) => {
    if (Has === Given) await haveMany(world, count);
    await world.time.settle();
    expect((await allAnimations(world)).filter(({ builtIn }) => !builtIn)).toHaveLength(count);
  });

/** One play is over before the next: a test of the same animation would wait for it. One that stays is left alone. */
export async function playsAreOver(world: World): Promise<void> {
  if (!world.overlay.isSetUp) return;
  const left = (): string[] => world.overlay.shows().flatMap(({ play, names }) => (play?.test && !play.document?.untilHidden ? [names[0]!] : []));
  await world.time.sees(() => expect(left(), "still playing").toEqual([]), 250, 120_000);
}
/** "Test in OBS": as I have it now, saved or not. */
When("I test the animation {string}", async (world: World, name: string) => {
  await world.overlay.isThereForIt();
  if (world.obs.it.running) await playsAreOver(world);
  world.overlay.marks();
  const { id, builtIn } = await theAnimation(world, name);
  const now = await documentOf(world, name);
  const { draft } = builtIn ? { draft: null } : await (await world.client()).request("animationHistory.get", { id });
  const document = draft && now.kind === "html" ? { ...draft.document, html: draft.html, css: draft.css } : now;
  await world.does((client) => client.request("animations.test", { document }));
});
/** What an animation shows is on stream by the name each file has in Your files, while the file is there. */
alsoSeen(async (world) => {
  const shown = world.overlay.shows().flatMap(({ play }) => (play?.document ? [play.document] : []));
  if (shown.length === 0) return [];
  const { assets } = await (await world.client()).request("assets.list", {});
  const names = shown.flatMap((document) => [...animationFiles(document)].filter(([, use]) => use !== "sound").map(([id]) => id));
  const there = await Promise.all(names.map(async (id) => ({ name: assets.find((one) => one.id === id)?.name, is: existsSync(await keptAt(world, id)) })));
  return there.flatMap(({ name, is }) => (name && is ? [{ names: [name], words: name, lines: [] }] : []));
});
