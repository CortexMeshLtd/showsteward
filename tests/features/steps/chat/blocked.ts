/** The words blocked on Twitch, and how strict its AutoMod is (run/twitch-world.ts). */
import { expect } from "vitest";
import type { Locator } from "@playwright/test";
import { LEVELS } from "../../../../apps/desktop/src/renderer/chat-filters/chat-filters-format.js";
import { STRONGEST_WORDS, wordsOf as wordsOfLevel } from "../../../../packages/core/src/words/index.js";
import { BLOCKED_TERMS_REFRESH_MS } from "../../../../packages/core/src/blocked-terms/index.js";
import { SWEAR_LEVELS, type BlockedWord } from "../../../../packages/protocol/src/index.js";
import { asSaid } from "../../run/not-written.js";
import { personCalled, type Person } from "../../run/people.js";
import { at, beforeWhen, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** The words a scenario only speaks of: those family friendly blocks. */
const SPOKEN_OF: Record<string, readonly string[]> = {
  "[the strongest swear words]": STRONGEST_WORDS,
  "[one of its words]": STRONGEST_WORDS.slice(0, 1),
  "[the rest of its words]": STRONGEST_WORDS.slice(1),
};
const wordsOf = (said: string): readonly string[] => SPOKEN_OF[said] ?? [said];
const onTwitch = ({ onTwitch: twitch }: World): string[] => [...twitch.blocked.values()];

/** "me", "ModMina on 3 January", "AutoMod, until 21:40 today". */
function blockedBy(world: World, said: string): [Person, number, number?] {
  const now = world.time.now();
  const [, by = said, day, time] = /^(.+?)(?: on (.+)|, until (\d+:\d+) today)$/.exec(said) ?? [];
  const who = by === "me" ? world.onTwitch.me : personCalled(by);
  if (day) return [who, Date.parse(`${day} ${new Date(now).getFullYear()} 12:00`)];
  if (!time) return [who, now];
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return [who, now, new Date(now).setHours(hours, minutes, 0, 0)];
}
Given("these words are blocked on Twitch:", async (world: World, { rows }: Under) => {
  for (const { word = "", "added by": by = "me" } of rows) {
    if (by === "Family friendly") {
      // It has blocked them itself, as only then are they its own.
      const [, count] = /^\[(\d+) swear words\]$/.exec(word) ?? [];
      expect(STRONGEST_WORDS).toHaveLength(Number(count));
      await (await world.client()).request("chatFilters.setFamily", { on: true });
      await world.time.sees(() => expect(onTwitch(world)).toEqual(expect.arrayContaining([...STRONGEST_WORDS])));
    } else world.onTwitch.blocks(word, ...blockedBy(world, by));
  }
});
/** Twitch takes a few of them, and none after that until ShowSteward has started again. */
const HALF_WAY = /^ShowSteward restarts, half way through blocking its words$/;
beforeWhen(HALF_WAY, ({ onTwitch: twitch }) => {
  twitch.blocksOnly ??= Math.floor(STRONGEST_WORDS.length / 2);
  return Promise.resolve();
});
When("ShowSteward restarts, half way through blocking its words", async (world: World) => {
  const there = onTwitch(world).filter((word) => STRONGEST_WORDS.includes(word)).length;
  expect({ "half of them": there > 0 && there < STRONGEST_WORDS.length }).toEqual({ "half of them": true });
  await world.closeShowSteward();
  world.onTwitch.blocksOnly = Infinity;
  await world.startShowSteward();
  await world.time.advance(60_000);
});
Given("{int} words are blocked on Twitch", (world: World, count: number) => {
  for (let i = 1; i <= count; i++) world.onTwitch.blocks(`word number ${i}`);
});
Given("the word {string} is blocked on Twitch", async (world: World, word: string) => {
  world.onTwitch.blocks(word);
  // Twitch says nothing of a word added there, so ShowSteward looks now and then. It has, by when the story begins.
  if (world.isRunning) await world.time.leap(BLOCKED_TERMS_REFRESH_MS);
});
Then("the word {string} {is} blocked on Twitch", async (world: World, said: string, is: boolean) => {
  await world.core();
  await world.time.settle();
  const there = onTwitch(world);
  const words = wordsOf(said);
  expect({ [said]: words.filter((word) => there.includes(word)).length }).toEqual({ [said]: is ? words.length : 0 });
});

const listed = async (world: World): Promise<BlockedWord[]> => (await (await world.client()).request("blockedWords.list", {})).words ?? [];
/** Exactly these: on Twitch, and as ShowSteward shows them. */
Then("these words are blocked on Twitch:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const by = ({ from, by: name }: BlockedWord): string => (from === "you" ? "me" : from === "mod" ? (name ?? "a moderator") : from);
  const shown = (await listed(world)).map((one) => ({ word: one.text, "added by": by(one) }));
  const sorted = (all: Record<string, string>[]): string[] => all.map((one) => `${one.word}, by ${one["added by"]}`).sort();
  expect(sorted(shown)).toEqual(sorted(rows));
  expect(onTwitch(world).sort()).toEqual(rows.map(({ word }) => word).sort());
});
const Core = at("core");
Core.When("I block the word {string}", (world: World, said: string) =>
  world.does(async (client) => {
    let answer: unknown;
    for (const text of wordsOf(said)) answer = await client.request("blockedWords.add", { text });
    return answer;
  }),
);
Core.When("I unblock the word {string}", (world: World, said: string) =>
  world.does(async (client) => {
    const words = await listed(world);
    let answer: unknown;
    for (const text of wordsOf(said)) {
      const word = words.find((one) => one.text === text);
      if (!word) throw new Error(`"${said}" isn't on my list of blocked words`);
      answer = await client.request("blockedWords.remove", { id: word.id });
    }
    return answer;
  }),
);

Given("AutoMod is at {string} on Twitch", (world: World, words: string) => world.onTwitch.automodIsAt(words));
When("AutoMod is at {string} on Twitch", (world: World, words: string) => world.onTwitch.automodIsAt(words));
Then("AutoMod is at {string} on Twitch", async (world: World, words: string) => {
  await world.core();
  await world.time.settle();
  // Of a mix, the kinds it names.
  const { automodSays: now } = world.onTwitch;
  const named = words.startsWith("my own mix: ") ? words.slice(12).split(", ") : [];
  if (named.length > 0 && now.startsWith("my own mix: ")) expect(now.slice(12).split(", ")).toEqual(expect.arrayContaining(named));
  else expect(now).toBe(words);
});

// ------------------------------------------------------------ how the page has them

const Page = at("screen");
const grid = (world: World): Locator => world.windows.front().page.getByRole("list", { name: "Blocked words" });
const sides = (rows: Locator): Promise<number[]> =>
  rows.evaluateAll((all) => (all as unknown as { getBoundingClientRect(): { left: number } }[]).map((el) => Math.round(el.getBoundingClientRect().left)));

Page.Then("{int} of them are a first letter and dots", async (world: World, count: number) => {
  const words = await grid(world).locator(".cf-word > [aria-hidden]").allInnerTexts();
  expect(words.filter((word) => /^\*?[^•\s]•+( •+)*\*?$/.test(word.trim()))).toHaveLength(count);
});
/** Those of a level on the Swearing page, all of them and as ShowSteward has them. */
Page.Then("the page lists the words of {string}", async (world: World, level: string) => {
  const id = SWEAR_LEVELS.find((one) => LEVELS[one].label === level);
  if (!id) throw new Error(`There is no level "${level}"`);
  const words = await world.windows
    .front()
    .page.getByRole("list", { name: `${level}: the words` })
    .getByRole("listitem")
    .allInnerTexts();
  expect(words.sort()).toEqual([...wordsOfLevel(id)].sort());
});
Page.Then("the words are in {int} columns", async (world: World, count: number) => {
  await world.moment();
  const from = await sides(grid(world).getByRole("listitem"));
  expect(new Set(from).size).toBe(count);
});
Page.When("I scroll to the end of the page", async (world: World) => {
  const last = grid(world).getByRole("listitem").last();
  await last.scrollIntoViewIfNeeded();
  await world.moment();
});

/** All that the page has at any time, what is only read out and what is in its tips as well: looked at each time anything on it changes. */
interface Watching {
  looks: number;
  had: string[];
}
beforeWhen(/^the word itself was never on the page$/, async (world) => {
  const { page } = await world.windows.show("studio");
  await page.evaluate((word) => {
    const { document, MutationObserver, ...it } = globalThis as unknown as {
      document: { documentElement: { outerHTML: string } };
      MutationObserver: new (changed: () => void) => { observe(what: unknown, how: Record<string, boolean>): void };
    } & { watching?: Watching };
    if (it.watching) return;
    const watching: Watching = { looks: 0, had: [] };
    Object.assign(globalThis, { watching });
    new MutationObserver(() => {
      watching.looks++;
      const html = document.documentElement.outerHTML.toLowerCase();
      if (html.includes(word)) watching.had.push(html.slice(Math.max(0, html.indexOf(word) - 80), html.indexOf(word)));
    }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
  }, asSaid("[a swear word: c and 5 letters]"));
});
Page.Then("the word itself was never on the page", async (world: World) => {
  const { looks, had } = await world.windows.front().page.evaluate(() => (globalThis as unknown as { watching: Watching }).watching);
  expect(looks).toBeGreaterThan(0);
  expect(had).toEqual([]);
});
