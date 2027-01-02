/** Words too long for their place, in a widget's preview as it is really drawn (@real-overlay): what the page of previews has measured. */
import { expect } from "vitest";
import { ALERT_STAGE } from "../../../../packages/protocol/src/index.js";
import type { Box, SeenWords } from "../../run/overlay-in-page.mjs";
import { previews } from "../../run/previews.js";
import { plain } from "../../run/seeing.js";
import { beforeWhen } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { drawn } from "../shared/previews.js";
import { DRAWN_SOON } from "./alert-preview.js";

/** What "a very long title" and the like are: the first words of it, as more may be cut off. */
const LONG: Readonly<Record<string, string>> = {
  "a very long title": "",
  "a lot of words": "Tonight we are moving the whole village",
  "ten long answers": "Not even once, honestly",
  "a long message": "it's Create with a few extras",
  "a very long prize": "A signed copy of the big book of bridges",
};
/** Two widgets have a very long title. */
const TITLES = ["The Night We Lost the Map", "Moving the whole village one block"];
const ANSWERS = [
  "Not even once, honestly",
  "Once, right at the start",
  "Twice, and both on camera",
  "Three times before lunch",
  "Four, with a dog on it",
].concat(["Five and we give up on it", "Six, one for each corner", "Seven, the lucky one", "Eight, and it's on fire", "Nobody is counting it now"]);
/** Rounding, and the edge of a letter. */
const NEAR = 2;
/** Of a line's height: the letters' own box is higher than what is drawn. */
const SPARE = 0.3;
const isIn = (inner: Box, outer: Box, spare = NEAR): boolean =>
  inner.left >= outer.left - spare && inner.top >= outer.top - spare && inner.right <= outer.right + spare && inner.bottom <= outer.bottom + spare;
/** All of each of its lines is there to be seen, unless a theme shortens it with "…". */
const isWhole = ({ cut, boxes, whole }: SeenWords): boolean =>
  !cut && whole.length > 0 && whole.every((line) => boxes.some((box) => isIn(line, box, (line.bottom - line.top) * SPARE)));
const linesOf = ({ whole }: SeenWords): number => new Set(whole.map(({ top }) => Math.round(top / 4))).size;

const seen = async (world: World): Promise<SeenWords[]> => (await drawn(world)).flat().filter(({ comes }) => !comes);
async function its(world: World, words: string): Promise<SeenWords> {
  const all = await seen(world);
  const wanted = words in LONG ? (LONG[words] === "" ? TITLES : [LONG[words]!]) : [words];
  const one = all.find((line) => wanted.some((start) => plain(line.words).includes(plain(start))));
  if (!one) throw new Error(`"${words}" isn't in the preview. In it: ${all.map((line) => line.words).join(" / ") || "nothing"}`);
  return one;
}

/** How large each line of words is as I press the button. */
const sizes = new WeakMap<World, number>();
beforeWhen(/^the preview shows "[^"]+, drawn smaller(?: with every line whole)?"$/, async (world) => {
  await world.time.sees(async () => expect(await seen(world)).not.toEqual([]), 100, DRAWN_SOON);
  sizes.set(world, Math.max(...(await seen(world)).map(({ size }) => size)));
});

/** How much of the stream is in the alert's picture, and how large that makes each of its pixels on the page. */
async function pictured(world: World): Promise<{ share: number; large: number }> {
  const [sheet] = [...world.realOverlay.beside].flatMap((one) => one.sheet() ?? []);
  const [widget, ...more] = sheet?.widgets ?? [];
  if (!widget || more.length > 0) throw new Error(`There are ${more.length + (widget ? 1 : 0)} previews, not one`);
  const canvas = world.windows.front().page.locator("canvas.wl-picture").filter({ visible: true });
  const { pixels, wide } = await canvas.evaluate((el) => {
    const { width, clientWidth } = el as unknown as { width: number; clientWidth: number };
    return { pixels: width, wide: clientWidth };
  });
  const across = pixels / (sheet!.scale * widget.zoom);
  return { share: across / ALERT_STAGE.width, large: wide / across };
}
const onAWholeStream = new WeakMap<World, number>();

type Shows = readonly [RegExp, (world: World, words: string) => Promise<void>];
/** Looked at until it is so. */
const SHOWS: readonly Shows[] = [
  [
    /^(my card) on a whole stream$/,
    async (world, words) => {
      const { share, large } = await pictured(world);
      expect(share, "how much of the stream is in the preview").toBeCloseTo(1, 1);
      expect(await seen(world), `the words of ${words}`).not.toEqual([]);
      onAWholeStream.set(world, large);
    },
  ],
  [
    /^(my card), large$/,
    async (world) => {
      const before = onAWholeStream.get(world);
      if (before === undefined) throw new Error("Look at it on a whole stream first");
      expect((await pictured(world)).large / before, "how much larger it is than on the whole screen").toBeGreaterThan(1.3);
      expect(await seen(world), "its words").not.toEqual([]);
    },
  ],
  [
    /^(.+) inside its card$/,
    async (world, words) => {
      const one = await its(world, words.replace(/,$/, ""));
      expect(one.cut || isWhole(one), `"${one.words}" ends in the middle of a letter`).toBe(true);
      const { card } = one;
      if (card)
        for (const line of one.cut ? one.boxes : one.whole)
          expect(isIn(line, card), `"${one.words}" is on its card: ${JSON.stringify({ line, card })}`).toBe(true);
    },
  ],
  [
    /^(.+), on two lines at most$/,
    async (world, words) => {
      const one = await its(world, words);
      const lines = one.boxes.filter(({ top, bottom }) => bottom - top > one.size * SPARE);
      expect(new Set(lines.map(({ top }) => Math.round(top / 4))).size, "how many lines of it there are").toBeLessThanOrEqual(2);
      // The rest of it is known to be cut off, with "…".
      expect(one.cut || isWhole(one), `"${one.words}" ends in the middle of a letter`).toBe(true);
    },
  ],
  [
    /^(.+), on several lines$/,
    async (world, words) => {
      const one = await its(world, words);
      expect(linesOf(one), "how many lines of it there are").toBeGreaterThan(1);
      expect(one.cut || isWhole(one), `"${one.words}" ends in the middle of a letter`).toBe(true);
    },
  ],
  [
    /^(.+), drawn smaller(?: with every line whole)?$/,
    async (world, words) => {
      const all = words === "ten long answers" ? await Promise.all(ANSWERS.map((one) => its(world, one))) : [await its(world, words)];
      for (const one of all) {
        expect(isWhole(one), `all of "${one.words}" can be seen`).toBe(true);
        expect(one.size, `how large "${one.words}" is`).toBeLessThan(sizes.get(world)!);
      }
    },
  ],
];
previews.unshift(async (world, words) => {
  if (!world.realOverlay.isUsed) return false;
  for (const [said, isSo] of SHOWS) {
    const [, what] = said.exec(words) ?? [];
    if (what === undefined) continue;
    await world.time.sees(() => isSo(world, what), 100, DRAWN_SOON);
    return true;
  }
  return false;
});

/** Longer than the longest takes to its end and back. */
const THERE_AND_BACK = 30_000;
previews.unshift(async (world, words) => {
  const [, what] = /^(.+), scrolling to its end once, then shortened$/.exec(words) ?? [];
  if (!what) return false;
  await world.time.sees(async () => void (await its(world, what)), 100, DRAWN_SOON);
  /** How far its beginning is from where it began, and whether its last letters are in sight. */
  let [far, atEnd, times] = [0, false, 0];
  const { left } = (await its(world, what)).whole[0]!;
  await world.time.sees(
    async () => {
      const one = await its(world, what);
      const [line, box] = [one.whole[0]!, one.boxes.at(-1)!];
      const now = left - line.left;
      if (now > NEAR && far <= NEAR) times++;
      far = now;
      atEnd ||= now > NEAR && line.right <= box.right + NEAR;
      expect({ atEnd, cut: one.cut, atItsStart: Math.abs(far) <= NEAR }).toEqual({ atEnd: true, cut: true, atItsStart: true });
    },
    // It rests at its end for longer than this.
    250,
    THERE_AND_BACK,
  );
  await world.time.advance(3_000);
  expect(Math.abs((await its(world, what)).whole[0]!.left - left), "how far it is from where it began, a while later").toBeLessThanOrEqual(NEAR);
  expect(times, "how often it has scrolled").toBe(1);
  return true;
});

const numberOf = (words: string | undefined): number => Number.parseFloat(words ?? "");
/** Along the middle of each slice, and nowhere higher than the slice is wide there. */
previews.unshift(async (world, words) => {
  if (words !== "very long choices, each inside its own slice") return false;
  await world.time.sees(
    async () => {
      const [beside] = world.realOverlay.beside;
      const [wheel] = await beside!.page.looksLike(".wheel", ["width"]);
      const all = await beside!.page.looksLike(".choice span", ["width", "height", "--share"]);
      expect(
        all.filter(({ parts }) => parts[0]!.words.length > 60),
        "the very long choices",
      ).toHaveLength(2);
      const radius = (wheel!.box.right - wheel!.box.left) / 2;
      const [x, y] = [(wheel!.box.left + wheel!.box.right) / 2, (wheel!.box.top + wheel!.box.bottom) / 2];
      const scale = numberOf(wheel!.style.width) / (2 * radius);
      for (const { box, style, parts } of all) {
        const [long, high] = [numberOf(style.width) / scale, numberOf(style.height) / scale];
        const middle = Math.hypot((box.left + box.right) / 2 - x, (box.top + box.bottom) / 2 - y);
        const from = middle - long / 2;
        const room = 2 * from * Math.tan(numberOf(style["--share"]) * Math.PI);
        expect(high * (1 - SPARE), `how high "${parts[0]!.words}" is, where its slice begins to be ${Math.round(room)} px wide`).toBeLessThanOrEqual(
          room + NEAR,
        );
        expect(middle + long / 2, `how far out "${parts[0]!.words}" goes`).toBeLessThanOrEqual(radius + NEAR);
      }
    },
    100,
    DRAWN_SOON,
  );
  return true;
});
