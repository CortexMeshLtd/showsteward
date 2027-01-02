/**
 * What a preview in the Studio shows, by what can be seen in it (@real-overlay). The Studio draws some itself, with the player the
 * overlay has, and those with HTML of the streamer's own on a page out of sight (run/look-preview.ts), which paints them for it.
 */
import { expect } from "vitest";
import { previewed, saysDrawn, wordsThere } from "../../run/look-previews.js";
import { says, plain } from "../../run/seeing.js";
import { previews, previewWords } from "../../run/previews.js";
import { OVERLAY_THEMES, ownFontStack, themePartsOf } from "../../../../packages/protocol/src/index.js";
import type { InOverlay, SeenWords } from "../../run/overlay-in-page.mjs";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { themeCalled } from "./themes.js";

declare const overlayThere: InOverlay;

const page = at("screen");
/** It is drawn a moment after the last key, once the page of the previews has loaded it. */
const SOON_MS = 5_000;
const LOOK_MS = 100;
/** Each preview in front of me, by the words in it that can be seen: none, where nothing is drawn yet. */
export async function drawn(world: World): Promise<SeenWords[][]> {
  const screen = world.windows.front();
  const stages = (await screen.front()).locator(".alerts-stage-box, .wl-stage, .op-player").filter({ visible: true });
  const mine = await screen.page.evaluate(() => overlayThere.seen());
  const beside = (await Promise.all([...world.realOverlay.beside].map(({ page }) => page.words()))).flat();
  return Promise.all(
    (await stages.all()).map(async (stage) => {
      const key = await stage.getAttribute("data-stage");
      // Only what has been painted is there to be seen.
      if (key !== null) return (await stage.locator("canvas[data-painted]").count()) > 0 ? beside.filter(({ widget }) => widget === key) : [];
      const box = await stage.boundingBox();
      if (!box) return [];
      const isIn = ({ left, top, right, bottom }: SeenWords["boxes"][number]): boolean =>
        left >= box.x - 1 && top >= box.y - 1 && right <= box.x + box.width + 1 && bottom <= box.y + box.height + 1;
      return mine.filter(({ boxes }) => boxes.length > 0 && boxes.every(isIn));
    }),
  );
}
const inWords = (words: readonly SeenWords[]): string =>
  plain(
    words
      .filter(({ comes }) => !comes)
      .map(({ words }) => words)
      .join(" "),
  );

/** Before what is drawn some other way: a story with the real pages looks at those. */
previewWords.unshift(async (world, words) => {
  if (!world.realOverlay.isUsed || (await drawn(world)).length === 0) return false;
  await world.time.sees(
    async () => {
      const all = (await drawn(world)).map(inWords);
      if (!all.some((one) => says(one, words))) throw new Error(`The preview doesn't show "${words}". It shows: ${all.join(" / ") || "nothing"}`);
    },
    LOOK_MS,
    SOON_MS,
  );
  return true;
});

/** "the colour #b3122b", of any words in it: an animation with no card has the theme's colours too. A theme's own page says it of its stage. */
previews.push(async (world, words) => {
  const [, hex] = /^the colour (#[0-9a-f]{6})$/.exec(words) ?? [];
  if (hex === undefined || !world.realOverlay.isUsed) return false;
  const colour = `rgb(${[1, 3, 5].map((from) => parseInt(hex.slice(from, from + 2), 16)).join(", ")})`;
  await world.time.sees(
    async () => expect([...new Set((await drawn(world)).flat().map((one) => one.colour))], "the colours of the words in the preview").toContain(colour),
    LOOK_MS,
    SOON_MS,
  );
  return true;
});

/** The colour and the font of an alert's words are its theme's. */
page.Then("the preview looks as in {string}", async (world: World, name: string) => {
  const id = await themeCalled(world, name);
  if (!OVERLAY_THEMES.some((one) => one.id === id)) throw new Error(`"${name}" is a theme of mine: say what it looks like`);
  const { alerts } = themePartsOf(id as (typeof OVERLAY_THEMES)[number]["id"], null, null);
  const [red, green, blue] = [1, 3, 5].map((from) => parseInt(alerts.text.slice(from, from + 2), 16));
  await world.time.sees(
    async () => {
      const all = (await drawn(world)).flat().filter(({ comes }) => !comes);
      if (all.length === 0) throw new Error("The preview has no words in it");
      const looks = all.map(({ colour, font }) => ({ colour, font: font.replaceAll('"', "").split(",")[0] }));
      const font = ownFontStack(alerts.font, null).replaceAll('"', "").split(",")[0];
      expect(looks, `the colour and the font of the words in the preview, for "${name}"`).toContainEqual({ colour: `rgb(${red}, ${green}, ${blue})`, font });
    },
    LOOK_MS,
    SOON_MS,
  );
});

/** Its words come from somewhere, or grow, or come into sight: at rest they stay as they are. */
page.Then("the card moves in the preview", async (world: World) => {
  const looks = new Set<string>();
  await world.time.sees(
    async () => {
      looks.add(JSON.stringify((await drawn(world)).flat().map(({ boxes, opacity }) => [boxes, opacity])));
      expect(looks.size, "different pictures of the card in the preview").toBeGreaterThan(3);
    },
    LOOK_MS,
    SOON_MS,
  );
});
page.Then("the preview doesn't show {string}", async (world: World, words: string) => {
  // Had it come, it would have by now.
  await world.time.advance(1_000);
  const all = world.realOverlay.isUsed
    ? (await drawn(world)).map(inWords)
    : [...previewed(world).map((one) => one.words), ...((await wordsThere(world)) ?? [])];
  // A layout may have nothing left on it: that is no preview that hasn't been drawn.
  const isLayout = await world.windows.front().page.locator(".ol-stage").filter({ visible: true }).count();
  if (isLayout === 0) expect(all.length, "what the preview draws").toBeGreaterThan(0);
  expect(all.filter((one) => saysDrawn(one, words))).toEqual([]);
});
