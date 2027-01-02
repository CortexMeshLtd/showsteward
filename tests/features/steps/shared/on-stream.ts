/** What viewers see, of everything on the overlay (run/seeing.ts). */
import { expect } from "vitest";
import { ADDABLE_WIDGET_TYPES } from "../../../../packages/protocol/src/index.js";
import { kindNames, type OnShow } from "../../run/overlay-page.js";
import { columnOf, partOf, plain, says, seenNow, type Seen } from "../../run/seeing.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** What comes of anything is on its way to the page for a moment, and may come in or go out in its own time. */
const SOON = 2_000;
const looks = (world: World, check: (seen: Seen[]) => void | Promise<void>, most = SOON): Promise<void> =>
  world.time.sees(async () => check(await seenNow(world)), 100, most);
/** What comes behind an alert waits for the gap after it. */
const STILL_TO_COME = 2_500;
/** As long as anything takes to go, once it does. */
const WAY_OUT = 1_000;
/** It isn't there, and doesn't turn up a moment later either. What was still there may go in its own time. A story that counts
 * the time from here on says itself when it is back, and looking ahead would use up its seconds. */
async function staysAway(world: World, check: (seen: Seen[]) => void): Promise<void> {
  if (!world.overlay.wasOnAir) throw new Error("No overlay has been on air in this story, so there was nothing for viewers to see it on");
  await looks(world, check, WAY_OUT);
  if (world.toCome.some((step) => / (pass|passes|finishes)$/.test(step))) return;
  for (let waited = 0; waited < STILL_TO_COME; waited += 250) {
    await world.time.advance(250);
    check(await seenNow(world));
  }
}
const inWords = (seen: readonly Seen[]): string => seen.map(({ names, words }) => `${names[0]}: ${words || "no words"}`).join("\n  ") || "nothing";
const nowThere = (world: World, seen: readonly Seen[]): string => `On stream now:\n  ${seen.length > 0 ? inWords(seen) : world.overlay.inWords()}`;

const called = (seen: readonly Seen[], name: string): Seen[] => {
  const all = seen.filter(({ names }) => names.includes(name));
  if (all.length > 0) return all;
  // A row of one of them: "Top cheerer" of the labels.
  const rows = seen.flatMap(({ names, lines }) =>
    lines.filter(({ words }) => plain(words).startsWith(`${plain(name)} `)).map((line) => ({ names, ...line, lines: [] })),
  );
  if (rows.length > 0) return rows;
  // Or words that stand on stream by themselves.
  return seen.filter(({ words }) => plain(words) === plain(name));
};
const theOne = (world: World, seen: readonly Seen[], name: string): Seen => {
  const [one] = called(seen, name);
  if (!one) throw new Error(`"${name}" isn't on stream. ${nowThere(world, seen)}`);
  return one;
};

for (const Is of [Given, Then])
  Is("viewers see {string}", (world: World, words: string) =>
    looks(world, (seen) => {
      if (!seen.some((one) => says(one.words, words))) throw new Error(`Viewers don't see "${words}". ${nowThere(world, seen)}`);
    }),
  );
Then("viewers don't see {string}", (world: World, words: string) =>
  staysAway(world, (seen) => {
    if (seen.some((one) => says(one.words, words))) throw new Error(`Viewers see "${words}". ${nowThere(world, seen)}`);
  }),
);
Then("viewers see:", (world: World, { rows }: Under) =>
  looks(world, (seen) => {
    const missing = rows.map((row) => Object.values(row).join(" ")).filter((words) => !seen.some((one) => says(one.words, words)));
    if (missing.length > 0) throw new Error(`Viewers don't see "${missing.join('" or "')}". ${nowThere(world, seen)}`);
  }),
);
/** A chat box with no messages, or a list with nobody in it, is nothing. */
const isEmpty = ({ words, lines, play, now }: Seen): boolean => words === "" && lines.length === 0 && !play && now !== null;
Then("nothing shows on stream", (world: World) =>
  staysAway(world, (seen) => {
    if (!seen.every(isEmpty)) throw new Error(`Something shows. ${nowThere(world, seen)}`);
  }),
);

/** How something comes to say what it says before the story, for what doesn't by itself: each part says its own. */
/** `rows`: of a table, "what | is". */
type Puts = (world: World, words: string, rows: Under["rows"]) => Promise<void>;
const isPutThere = new Map<string, Puts>();
export const putsThere = (name: string, code: Puts): void => void isPutThere.set(name, code);
/** Of a widget, before the story: it is on the layout every scene has, and that is on air. */
async function hasIt(world: World, name: string): Promise<void> {
  await world.overlay.ready();
  const type = ADDABLE_WIDGET_TYPES.find((one) => kindNames(one).includes(name));
  if (type) return void (await world.overlay.hasWidget(type));
  // How it comes there is said by its own part.
  if (isPutThere.has(name)) return;
  // An animation of its own: I play it.
  await world.decks.keyboard.press(`Play "${name}"`);
}
for (const Is of [Given, Then]) {
  Is("on stream, {string} says {string}", async (world: World, name: string, words: string) => {
    if (Is === Given) {
      await world.overlay.isThereForIt();
      await isPutThere.get(name)?.(world, words, []);
    }
    await looks(world, (seen) => {
      theOne(world, seen, name);
      if (!called(seen, name).some((one) => says(one.words, words)))
        throw new Error(`"${name}" doesn't say "${words}". ${nowThere(world, called(seen, name))}`);
    });
  });
  Is("on stream, {string} {is} showing", async (world: World, name: string, is: boolean) => {
    if (Is === Given && is) {
      await hasIt(world, name);
      await isPutThere.get(name)?.(world, "", []);
    }
    await (Is === Then && !is ? staysAway : looks)(world, (seen) => {
      if (called(seen, name).length > 0 !== is) throw new Error(`"${name}" ${is ? "isn't" : "is"} showing. ${nowThere(world, seen)}`);
    });
  });
}
Then("on stream, {string} has no bar to fill", (world: World, name: string) =>
  looks(world, (seen) => {
    const { bar } = theOne(world, seen, name);
    if (!bar) throw new Error(`The theme of "${name}" draws no bar at all, so there is nothing to see of this`);
    if (bar.shows) throw new Error(`"${name}" has a bar. ${nowThere(world, seen)}`);
  }),
);
Then("on stream, {string} is empty", (world: World, name: string) =>
  looks(world, (seen) => {
    const { lines } = theOne(world, seen, name);
    if (lines.length > 0) throw new Error(`"${name}" has: ${lines.map(({ words }) => words).join(" / ")}`);
  }),
);
/** Exactly these, in this order: each a line of its list, or else a part of it by name. */
Given("on stream, {string} has:", async (world: World, name: string, under: Under) => {
  const puts = isPutThere.get(name);
  if (!puts) throw new Error(`Say how "${name}" comes to have something, with putsThere() in steps/<part>`);
  await hasIt(world, name);
  await puts(world, "", under.rows);
  await hasOnStream(world, name, under);
});
Then("on stream, {string} has:", (world: World, name: string, under: Under) => hasOnStream(world, name, under));
async function hasOnStream(world: World, name: string, { rows }: Under): Promise<void> {
  const heads = Object.keys(rows[0] ?? {});
  await looks(world, async (seen) => {
    const one = theOne(world, seen, name);
    if (heads.join() === "what,is") {
      const is = [];
      for (const { what = "" } of rows) is.push({ what, is: plain(await partOf(world, one, what)) });
      return expect(is).toEqual(rows.map(({ what, is: words = "" }) => ({ what, is: plain(words) })));
    }
    const has = [];
    for (const line of one.lines) {
      const own: [string, string][] = [];
      for (const head of heads) {
        const read = columnOf(one, head);
        if (read) own.push([head, await read(line, one, world)]);
      }
      // Where every heading has a column of its own, the line may have more on it: a badge.
      has.push({ ...(Object.fromEntries(own) as Record<string, string>), ...(own.length < heads.length ? { words: plain(line.words) } : {}) });
    }
    const wanted = rows.map((row) => {
      const inWords = heads.filter((head) => !columnOf(one, head));
      const own = heads.filter((head) => columnOf(one, head)).map((head): [string, string] => [head, row[head] ?? ""]);
      const words = inWords.map((head) => row[head]).filter(Boolean);
      return { ...(Object.fromEntries(own) as Record<string, string>), ...(inWords.length > 0 ? { words: plain(words.join(" ")) } : {}) };
    });
    expect(has, `"${name}" on stream`).toEqual(wanted);
  });
}
Then("nothing is sent to my overlay", async (world: World) => {
  // Longer than ShowSteward gathers what it has for it.
  await world.time.advance(1_000);
  expect(world.overlay.onAir().length).toBeGreaterThan(0);
  expect(world.overlay.toldSince()).toBe(0);
});

// ------------------------------------------------------------ an alert

/** It may still be on its way, or have to wait for the gap after the one before it. */
export const alertOnStream = async (world: World): Promise<OnShow> => {
  const on = (): OnShow | undefined => world.overlay.shows().find(({ play }) => play?.lane === "alerts");
  await world.time.sees(
    () => {
      if (!on()) throw new Error(`No alert is on stream. On stream now:\n  ${world.overlay.inWords()}`);
    },
    100,
    5_000,
  );
  return on()!;
};
Then("the alert on stream has no second line", async (world: World) => {
  const { lines, now: told } = await alertOnStream(world);
  const { main = "", title = "" } = told?.texts ?? {};
  expect(lines.map(({ words }) => words).filter((words) => words !== main && words !== title)).toEqual([]);
});

/** The whole of it, by its hotkey. */
When("I hide my overlay", async (world: World) => {
  await world.overlay.ready();
  await world.decks.keyboard.press("Hide or show the whole overlay");
  await looks(world, () => expect(world.overlay.shows()).toEqual([]));
});
