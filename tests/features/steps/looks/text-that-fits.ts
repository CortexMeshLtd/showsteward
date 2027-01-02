/** A Text widget with more words than its box has room for, on the real overlay page (@real-overlay). */
import { expect } from "vitest";
import type { Box, SeenWords } from "../../run/overlay-in-page.mjs";
import { beforeWhen, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { onMyOverlay, sets, widgetsOf } from "../shared/widgets.js";

const SENTENCE = "Tonight we are moving the whole village one block to the left, and nobody is allowed to ask why until it is done. ";
const wordsOf = (letters: number): string =>
  SENTENCE.repeat(Math.ceil(letters / SENTENCE.length))
    .slice(0, letters - 1)
    .trimEnd() + ".";
When("the words of my text widget are {int} letters", async (world: World, letters: number) =>
  sets(world, await onMyOverlay(world, "Text"), "Text", [{ what: "Text", is: wordsOf(letters) }]),
);

/** The words, and not the label over them, which is in capitals or small. */
async function its(world: World): Promise<SeenWords> {
  const all = await world.realOverlay.words("Text");
  const [one] = [...all].sort((a, b) => b.words.length - a.words.length);
  if (!one) throw new Error("No words of the text are on stream");
  return one;
}
const first = new WeakMap<World, SeenWords>();
beforeWhen(/^(?:every line of "Text" is whole on stream, and smaller than .+|"Text" is as large on stream as it was at first)$/, async (world) => {
  if (!first.has(world)) first.set(world, await its(world));
});

/** Of the letters, in px. Nobody reads any smaller. */
const SMALLEST = 16;
/** Rounding, and the edge of a letter. */
const NEAR = 2;
/** Up and down only: the space a line ends in hangs out of its side, and nobody sees that. */
interface Line {
  readonly top: number;
  readonly bottom: number;
}
const SCREEN: Line = { top: 0, bottom: 1080 };
const isIn = (inner: Line, outer: Line): boolean => inner.top >= outer.top - NEAR && inner.bottom <= outer.bottom + NEAR;
/** The lines there are, one under another: a font's own box may be higher than the line it is on, and is over the next. */
function linesOf(boxes: readonly Box[]): Line[] {
  const high = Math.min(...boxes.map(({ top, bottom }) => bottom - top));
  const each = boxes.filter((box, i) => boxes.findIndex(({ top }) => Math.abs(top - box.top) < high / 2) === i).sort((a, b) => a.top - b.top);
  const under = each.length > 1 ? each[1]!.top - each[0]!.top : high;
  const over = Math.max(0, (high - under) / 2);
  return each.map(({ top, bottom }) => ({ top: top + over, bottom: bottom - over }));
}
/** Each line can be seen from its top to its bottom, or not at all; `all`: every line there is can be seen. */
function isWhole({ words, boxes, whole, card }: SeenWords, all: boolean): void {
  const lines = linesOf(whole);
  const seen: Line = { top: Math.min(...boxes.map(({ top }) => top)), bottom: Math.max(...boxes.map(({ bottom }) => bottom)) };
  const shown = lines.filter((line) => isIn(line, seen));
  expect(shown.length, `the lines of "${words}" that can be seen whole`).toBeGreaterThan(0);
  const other = lines.filter((line) => !shown.includes(line));
  expect(
    other.filter(({ top }) => top < seen.bottom - NEAR),
    `the lines of "${words}" that are cut through`,
  ).toEqual([]);
  if (all) expect(other, `the lines of "${words}" that aren't there`).toEqual([]);
  for (const line of shown) expect(isIn(line, card ?? SCREEN), `a line of "${words}" is on its card`).toBe(true);
  // By their boxes, which are never lower than the letters' size: that alone leaves out what a theme zooms its card by.
  expect(Math.min(...whole.map(({ top, bottom }) => bottom - top)), "how high the letters are").toBeGreaterThanOrEqual(SMALLEST);
}
Then('every line of "Text" is whole on stream, and smaller than {string} was', async (world: World, was: string) => {
  const [before, now] = [first.get(world)!, await its(world)];
  expect(before.words).toContain(was);
  isWhole(now, true);
  const { layout, id } = await onMyOverlay(world, "Text");
  const { y, height } = (await widgetsOf(world, layout)).find((one) => one.id === id)!;
  if (now.card) expect(isIn(now.card, { top: y, bottom: y + height }), `its card, ${JSON.stringify(now.card)}, is whole`).toBe(true);
  expect(now.cut).toBe(false);
  expect(now.size).toBeLessThan(before.size - 1);
});
Then('every line of "Text" is whole on stream, and ends in "…"', async (world: World) => {
  const now = await its(world);
  isWhole(now, false);
  expect(now.cut).toBe(true);
});
Then('"Text" is as large on stream as it was at first', async (world: World) => expect((await its(world)).size).toBeCloseTo(first.get(world)!.size, 1));
