/** How an animation and its name tag look to the viewers, on the real overlay page (@real-overlay, run/overlay-browser.ts). */
import { expect } from "vitest";
import { drawnTheme, OVERLAY_THEME_IDS } from "../../../../packages/protocol/src/index.js";
import { OLDER } from "../../run/animation-files.js";
import type { Box, SeenWords } from "../../run/overlay-in-page.mjs";
import { Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { themeCalled } from "../shared/themes.js";

/** It isn't a widget of its own: it is on the stage of what plays, and is known by what it says. */
async function theTag(world: World): Promise<SeenWords[]> {
  const said = world.overlay.shows().flatMap(({ play }) => (play?.tag ? [play.tag.name, play.tag.what] : []));
  if (said.length === 0) throw new Error(`No name tag is on stream:\n  ${world.overlay.inWords()}`);
  const all = (await world.realOverlay.words()).filter(({ words, card }) => card && said.some((one) => words.includes(one)));
  if (all.length === 0) throw new Error(`Nobody can see the name tag, which says: ${said.join(" ")}`);
  return all;
}
/** "rgb(255, 95, 168)" as "#ff5fa8". */
const hex = (colour: string): string =>
  `#${[...colour.matchAll(/\d+/g)]
    .slice(0, 3)
    .map(([n]) => Number(n).toString(16).padStart(2, "0"))
    .join("")}`;

Then('on stream, "Name tag" has the look of the theme {string}', async (world: World, name: string) => {
  const look = OVERLAY_THEME_IDS.find((one) => one === name.toLowerCase());
  if (!look) throw new Error(`Say what the look of "${await themeCalled(world, name)}" is, in steps/animations/on-the-overlay.ts`);
  const { text } = drawnTheme({ look, accent: null, font: "theme" }).parts.tags;
  if (/^#fff/i.test(text)) throw new Error(`Words are white in most themes, so nothing tells ${name}'s from another's. Take Cosy`);
  expect(
    (await theTag(world)).map(({ colour }) => hex(colour)),
    "the colour of its words",
  ).toContain(text.toLowerCase());
});
Then('on stream, "Name tag" is small and at the bottom left', async (world: World) => {
  const { left, top, right, bottom } = (await theTag(world))[0]!.card!;
  const place = `${Math.round(left)} to ${Math.round(right)} across, ${Math.round(top)} to ${Math.round(bottom)} down`;
  expect({ left: left < 1920 * 0.1, bottom: bottom > 1080 * 0.85, small: right - left < 1920 / 2 && bottom - top < 1080 / 5 }, place).toEqual({
    left: true,
    bottom: true,
    small: true,
  });
});

// ------------------------------------------------------------ one from before animations were HTML

const inside = (box: Box, place: Box): boolean =>
  box.left >= place.left - 1 && box.top >= place.top - 1 && box.right <= place.right + 1 && box.bottom <= place.bottom + 1;
const LOOK_MS = 100;
/** Each look at them, from the first: they only ever go to the right, and are where they were once the second is over. */
Then("on stream, the words of {string} come in from the left for 1 second, to where they were", async (world: World, name: string) => {
  const looks: Box[] = [];
  for (let gone = 0; gone < OLDER.comesInMs + 5 * LOOK_MS; gone += LOOK_MS) {
    const [line] = (await world.realOverlay.wordsNow(name)).flatMap(({ whole }) => whole);
    if (line) looks.push(line);
    await world.time.advance(LOOK_MS);
  }
  const lefts = looks.map(({ left }) => Math.round(left));
  const said = `they were at ${lefts.join(", ")}`;
  expect(lefts.length, said).toBeGreaterThan(5);
  expect(lefts[0], said).toBeLessThan(OLDER.words.left - 100);
  expect(
    [...lefts].sort((a, b) => a - b),
    said,
  ).toEqual(lefts);
  expect(new Set(lefts.slice(-3)).size, `still at the end: ${said}`).toBe(1);
  expect(new Set(lefts).size, `they move, and don't jump: ${said}`).toBeGreaterThan(5);
  const last = looks.at(-1)!;
  expect(inside(last, OLDER.words), `they are at ${JSON.stringify(last)}`).toBe(true);
});
Then("on stream, {string} is where it was in {string}", async (world: World, file: string, name: string) => {
  if (!world.overlay.called(name).some((one) => one.play)) throw new Error(`"${name}" isn't on stream:\n  ${world.overlay.inWords()}`);
  const pictures = (await world.realOverlay.looksLike("img")).filter(({ parts }) => parts.some(({ picture }) => picture));
  expect(
    pictures.map(({ box }) => box),
    `where ${file} is`,
  ).toEqual([OLDER.picture]);
});
