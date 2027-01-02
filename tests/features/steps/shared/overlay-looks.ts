/** How what is on stream looks, on the real overlay page (@real-overlay, run/overlay-browser.ts). */
import { expect } from "vitest";
import { contrastRatio, parseHex } from "../../../../packages/player/src/widgets/chat-colour.js";
import { overlayTheme } from "../../../../packages/protocol/src/index.js";
import type { Box, SeenWords } from "../../run/overlay-in-page.mjs";
import { Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** Rounding, and the edge of a letter. */
const NEAR = 2;
/** Of a line's height: the letters' own box is higher and wider than what is drawn. */
const SPARE = 0.3;
/** Smaller than this on a screen of 1920 × 1080, nobody reads it on a phone. */
const SMALLEST = 16;
/**
 * How far words have to stand out from what is behind them, 1 being not at all. Under this they are as good as gone. How strong a
 * theme's own colours are is its drawing's matter, and the owner's.
 */
const STANDS_OUT = 2;

const SCREEN: Box = { left: 0, top: 0, right: 1920, bottom: 1080 };
const heightOf = ({ top, bottom }: Box): number => bottom - top;
const isIn = (inner: Box, outer: Box, spare = NEAR): boolean =>
  inner.left >= outer.left - spare && inner.top >= outer.top - spare && inner.right <= outer.right + spare && inner.bottom <= outer.bottom + spare;
const place = ({ left, top, right, bottom }: Box): string =>
  `${Math.round(left)} to ${Math.round(right)} across, ${Math.round(top)} to ${Math.round(bottom)} down`;

async function wordsOf(world: World, name: string): Promise<SeenWords[]> {
  const all = await world.realOverlay.words(name);
  // A page with nothing drawn has nothing wrong with it either.
  if (all.length === 0) throw new Error(`"${name}" is on stream, and no words of it can be seen`);
  return all;
}
/** No line of it leaves the card it is on, and none is cut off in the middle of a letter: at the most it ends in "…". */
async function fits(world: World, name: string): Promise<void> {
  const wrong = (await wordsOf(world, name)).flatMap(({ words, cut, boxes, whole, card }) => {
    // Clean has no card: its words are on the game itself, and have the whole picture.
    const on = card ?? SCREEN;
    const out = boxes.filter((box) => !isIn(box, on)).map((box) => `"${words}" is at ${place(box)}, and ${card ? "its card" : "the picture"} at ${place(on)}`);
    const lost = whole.filter((line) => !cut && !boxes.some((box) => isIn(line, box, heightOf(line) * SPARE)));
    return [...out, ...lost.map((line) => `"${words}" is cut off: all of it takes ${place(line)}`)];
  });
  expect(wrong).toEqual([]);
}
async function reads(world: World, name: string): Promise<void> {
  const all = await wordsOf(world, name);
  const contrasts = await world.realOverlay.contrasts(all);
  const wrong = all.flatMap(({ words, size }, i) => [
    ...(size < SMALLEST ? [`"${words}" is only ${Math.round(size)} px high`] : []),
    ...(contrasts[i]! < STANDS_OUT ? [`"${words}" hardly stands out from what is behind it: ${contrasts[i]!.toFixed(1)}, and ${STANDS_OUT} is the least`] : []),
  ]);
  expect(wrong).toEqual([]);
}
/** By its own colour, as the picture's are rounded. */
Then("{string} stands out from Cosy's cream card by {int} to 1, and hardly more", async (world: World, words: string, least: number) => {
  const line = (await wordsOf(world, "Alerts")).find((one) => one.words.toLowerCase().includes(words.toLowerCase()));
  if (!line) throw new Error(`"${words}" isn't on the alert`);
  // "rgb(204, 114, 144)", or "color(srgb 0.8 0.45 0.56)" for one that is mixed.
  const parts = [...line.colour.replace(/^color\(srgb/, "").matchAll(/[\d.]+/g)].slice(0, 3).map(Number);
  const [r, g, b] = line.colour.startsWith("color(") ? parts.map((part) => part * 255) : parts;
  const by = contrastRatio([r!, g!, b!], parseHex(overlayTheme("cosy").alertSet.colours.card)!);
  expect(by).toBeGreaterThanOrEqual(least);
  expect(by).toBeLessThan(least + 0.1);
});
Then("nothing reaches out of the card", (world: World) => fits(world, "Alerts"));
Then("nothing reaches out of {string} on stream", (world: World, name: string) => fits(world, name));
Then("all the words are easy to read", (world: World) => reads(world, "Alerts"));
Then("all the words of {string} are easy to read on stream", (world: World, name: string) => reads(world, name));

// ------------------------------------------------------------ words too long for their place

const LONG =
  "Bartholomew Featherstonehaugh-Cholmondeley of the Upper Wharfedale Knitting Circle, Grand Custodian of the Eternal Pumpkin Patch and Keeper of the Seventeen Sacred Teapots";
const TIER =
  "Grand Custodian of the Eternal Pumpkin Patch and Keeper of the Seventeen Sacred Teapots, and of every Teapot that is still to come to the Upper Wharfedale";
const longs = new WeakMap<World, Map<string, string>>();
/** "a name of 80 letters", "a tier of 80 letters" in a table: words that long. Any other is as it stands. */
export function longWords(world: World, said: string): string {
  const [, what, letters] = /^an? (.+) of (\d+) letters$/.exec(said) ?? [];
  if (!what) return said;
  const from = what === "tier" ? TIER : LONG;
  if (Number(letters) > from.length) throw new Error(`The longest there is has ${from.length} letters`);
  const words = from.slice(0, Number(letters)).replace(/ $/, "s");
  longs.set(world, (longs.get(world) ?? new Map<string, string>()).set(what, words));
  return words;
}
const endsShort = async (world: World, one: string, other: string): Promise<void> => {
  const all = await wordsOf(world, "Alerts");
  for (const what of [one, other]) {
    const long = longs.get(world)?.get(what);
    if (!long) throw new Error(`No ${what} in this story is a long one`);
    const its = all.filter(({ words }) => words.startsWith(long.slice(0, 8)));
    // Either ShowSteward shortened it, and the "…" is among its words, or the page did.
    const ends = its.some(({ words, cut }) => (!words.startsWith(long) ? long.startsWith(words.split("…")[0]!) && words.includes("…") : cut));
    if (!ends)
      throw new Error(
        `The ${what} on stream is: ${its.map(({ words }) => words).join(" · ") || `not there. What is: ${all.map(({ words }) => words).join(" · ")}`}`,
      );
  }
};
Then('the {word} and the {word} end in "…"', (world: World, one: string, other: string) => endsShort(world, one, other));

/** As a card is with nothing left out: as much room under its last line as over its first, and its lines one under another. */
const hasNoGap = async (world: World): Promise<void> => {
  const all = await wordsOf(world, "Alerts");
  const { card } = all[0]!;
  if (!card) throw new Error("The alert has no card");
  const lines = all.flatMap(({ boxes }) => boxes).sort((a, b) => a.top - b.top);
  const aLine = Math.min(...lines.map(heightOf)) / 2;
  const between = lines.slice(1).map((line, i) => line.top - lines[i]!.bottom);
  const [over, under] = [lines[0]!.top - card.top, card.bottom - Math.max(...lines.map(({ bottom }) => bottom))];
  const said = `over its first line ${Math.round(over)} px, between them ${between.map(Math.round).join(", ")}, under the last ${Math.round(under)}`;
  if (Math.abs(under - over) > aLine || between.some((gap) => gap > aLine)) throw new Error(`There is a gap: ${said}`);
};
Then("the alert on stream has no gap where a line is missing", (world: World) => hasNoGap(world));
