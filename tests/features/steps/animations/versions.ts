/** Writing an animation of mine: what is typed, what is saved, what was before, and what can't be in it. */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import type { HtmlAnimation } from "../../../../packages/protocol/src/index.js";
import { allAnimations, documentOf, haveAnimation, theAnimation, withWords, wordsOf } from "../../run/my-animations.js";
import { at, beforeWhen, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { animationCalled } from "../shared/rewards.js";

/** The version I have in front of me, of each I have opened: a save says which it was made from. */
const inFront = new WeakMap<World, Map<string, number>>();
const opened = (world: World): Map<string, number> => {
  if (!inFront.has(world)) inFront.set(world, new Map());
  return inFront.get(world)!;
};
/** At @screen it is a page: steps/shared/open-pages.ts. */
at("core").Given("I have the animation {string} open", async (world: World, name: string) => {
  await animationCalled(world, name);
  const { id, updatedAt } = await theAnimation(world, name);
  opened(world).set(id, updatedAt!);
});
const htmlOf = async (world: World, name: string): Promise<HtmlAnimation> => {
  const document = await documentOf(world, name);
  if (document.kind !== "html") throw new Error(`"${name}" isn't written in HTML`);
  return document;
};
async function saves(world: World, name: string, change: (document: HtmlAnimation) => HtmlAnimation, over = false): Promise<void> {
  const { id, updatedAt } = await theAnimation(world, name);
  const madeFrom = over ? updatedAt! : (opened(world).get(id) ?? updatedAt!);
  const document = change(await htmlOf(world, name));
  await world.does((client) => client.request("animations.save", { document, madeFrom }));
  if (world.answered.length > 0) return;
  // As its page does then: what I have in front of me is what is saved.
  await world.puts((client) => client.request("animationHistory.keepDraft", { id, draft: null }));
  opened(world).delete(id);
  await world.time.advance(1_000);
}
const saying =
  (words: string) =>
  (document: HtmlAnimation): HtmlAnimation =>
    withWords(document, words) as HtmlAnimation;
When("I save the animation {string} with {string}", (world: World, name: string, words: string) => saves(world, name, saying(words)));
When("I save the animation {string} with {string} over the newer one", (world: World, name: string, words: string) => saves(world, name, saying(words), true));
/** Each time another one: "1st", "2nd". */
When("I save the animation {string} {int} time(s)", async (world: World, name: string, count: number) => {
  const had = await versionsOf(world, name);
  for (let nth = 1; nth <= count; nth++) await saves(world, name, saying(`Version ${(had.at(-1)?.version ?? 0) + nth}`));
});
When("the animation {string} is saved with {string} in another window", async (world: World, name: string, words: string) => {
  const { updatedAt: madeFrom } = await theAnimation(world, name);
  const document = saying(words)(await htmlOf(world, name));
  await world.time.advance(1_000);
  await world.puts((client) => client.request("animations.save", { document, madeFrom: madeFrom! }));
});

// ------------------------------------------------------------ what was typed

/** Its editor keeps it, a moment after the last letter. */
When("I type {string} in the animation {string}", async (world: World, words: string, name: string) => {
  const { id, updatedAt } = await theAnimation(world, name);
  const { html, css } = await htmlOf(world, name);
  // As it is typed: it needn't be right yet.
  const typed = html.replace(/(<(\w+)[^>]* data-line="main"[^>]*>)[^]*?(<\/\2>)/, (_all, open: string, _tag, close: string) => open + words + close);
  const document = await htmlOf(world, name);
  const draft = { html: typed, css, document, madeFrom: opened(world).get(id) ?? updatedAt! };
  await world.does((client) => client.request("animationHistory.keepDraft", { id, draft }));
});
Then("the animation {string} has {string} typed and not saved", async (world: World, name: string, words: string) => {
  const { id } = await theAnimation(world, name);
  const { draft } = await (await world.client()).request("animationHistory.get", { id });
  expect(draft?.html ?? "nothing typed").toContain(`>${words}</`);
  expect(wordsOf(await documentOf(world, name)), "what is saved").not.toBe(words);
});

// ------------------------------------------------------------ what was before

interface Version {
  version: number;
  words: string;
}
/** The oldest first, and the one that is saved now after them. */
async function versionsOf(world: World, name: string): Promise<Version[]> {
  await world.time.settle();
  const client = await world.client();
  const { id } = await theAnimation(world, name);
  const { versions } = await client.request("animationHistory.get", { id });
  const all: Version[] = [];
  for (const { number } of versions.toReversed())
    all.push({ version: number, words: wordsOf(await client.request("animationHistory.version", { id, number })) });
  return [...all, { version: (all.at(-1)?.version ?? 0) + 1, words: wordsOf(await documentOf(world, name)) }];
}
const asRows = (versions: readonly Version[]): Under["rows"] => versions.map(({ version, words }) => ({ version: String(version), words }));
Given("the animation {string} has these versions:", async (world: World, name: string, { rows }: Under) => {
  const [first, ...later] = rows;
  await haveAnimation(world, name, [{ what: "Words", is: first!.words! }]);
  for (const { words = "" } of later) await saves(world, name, saying(words));
  expect(asRows(await versionsOf(world, name))).toEqual(rows);
});
Then("the animation {string} has these versions:", async (world: World, name: string, { rows }: Under) => {
  expect(asRows(await versionsOf(world, name))).toEqual(rows);
});
Then("the animation {string} has {int} earlier version(s)", async (world: World, name: string, count: number) => {
  expect((await versionsOf(world, name)).slice(0, -1)).toHaveLength(count);
});
Then("the oldest version of the animation {string} is gone", async (world: World, name: string) => {
  const all = await versionsOf(world, name);
  expect(all.map(({ version }) => version)).not.toContain(1);
  expect(all[0]?.version, "the oldest there is").toBe(2);
});
const files = async (world: World): Promise<string[]> => {
  const all = await readdir(path.join(await world.dir(), "data"), { recursive: true, withFileTypes: true });
  // What happened is written down there too, and that says no more than its name.
  return all.filter((one) => one.isFile() && !/[\\/](logs|activity)$/.test(one.parentPath)).map((one) => path.join(one.parentPath, one.name));
};
const has = async (file: string, id: string): Promise<boolean> =>
  path.basename(file).startsWith(`${id}.`) || (file.endsWith(".json") && (await readFile(file, "utf8")).includes(`"id":"${id}"`));
const gone = new WeakMap<World, Map<string, string>>();
const keptOf = async (world: World, id: string): Promise<string[]> => {
  const kept: string[] = [];
  for (const file of await files(world)) if (await has(file, id)) kept.push(path.relative(await world.dir(), file));
  return kept;
};
beforeWhen(/^nothing of the animation "(.*)" is kept/, async (world, name) => {
  const it = (await allAnimations(world)).find((one) => one.name === name);
  if (!it) return;
  gone.set(world, (gone.get(world) ?? new Map<string, string>()).set(name, it.id));
  expect(await keptOf(world, it.id), "what is kept of it while I have it").not.toEqual([]);
});
Then("nothing of the animation {string} is kept on my computer", async (world: World, name: string) => {
  await world.time.advance(2_000);
  expect((await allAnimations(world)).map((one) => one.name)).not.toContain(name);
  const id = gone.get(world)?.get(name);
  if (!id) throw new Error(`I had no animation "${name}"`);
  expect(await keptOf(world, id)).toEqual([]);
});

// ------------------------------------------------------------ what can't be in one

const MISTAKES: Record<string, { part: "HTML" | "CSS"; line: string }> = {
  "a script": { part: "HTML", line: "<script>steals()</script>" },
  "something that runs when it is clicked": { part: "HTML", line: '<p onclick="steals()">Click me</p>' },
  "a picture from the internet": { part: "HTML", line: '<img src="https://example.com/card.png" alt="">' },
  "a font from the internet": { part: "CSS", line: '@font-face { font-family: "Theirs"; src: url("https://example.com/theirs.woff2"); }' },
  "another web page": { part: "HTML", line: '<iframe src="https://example.com"></iframe>' },
};
/** Where I put the last one. */
const mistake = new WeakMap<World, { part: string; line: number }>();
When("I save the animation {string} with {string} in it", async (world: World, name: string, what: string) => {
  const it = MISTAKES[what];
  if (!it) throw new Error(`Say what "${what}" is, in steps/animations/versions.ts. There are: ${Object.keys(MISTAKES).join(" · ")}`);
  const withIt = (text: string): string => `${text}\n${it.line}`;
  const now = await htmlOf(world, name);
  mistake.set(world, { part: it.part, line: (it.part === "HTML" ? now.html : now.css).split("\n").length + 1 });
  await saves(world, name, (document) => (it.part === "HTML" ? { ...document, html: withIt(document.html) } : { ...document, css: withIt(document.css) }));
});
Then("I am told which line is wrong", (world: World) => {
  const { part, line } = mistake.get(world)!;
  expect(world.answered.join("\n")).toContain(`${part}, line ${line}:`);
});
