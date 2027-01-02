/** How the Now playing card comes in, goes, and shows a title that is too long for it: on the real page (@real-overlay). */
import { expect } from "vitest";
import type { LooksLike } from "../../run/overlay-in-page.mjs";
import { Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { pick } from "../shared/music.js";

const LONG = "The Lighthouse Keeper's Daughter Counts the Ships Home on the Longest Night of the Year (Extended Harbour Version)";
/** How often it is looked at: it comes in and goes in less than half a second. */
const LOOK_MS = 50;
/** How far to the right of its own place a transform puts it: under nought, to the left. */
const across = ({ style: { transform = "none" } }: LooksLike): number => {
  const [, three, numbers = ""] = /^matrix(3d)?\((.*)\)$/.exec(transform) ?? [];
  return Number(numbers.split(",")[three ? 12 : 4] ?? 0);
};
const cardNow = async (world: World): Promise<LooksLike | undefined> => (await world.realOverlay.looksLike(".card", ["transform", "opacity"]))[0];
const sideOf = (x: number): string => (x > 1 ? "right" : x < -1 ? "left" : "nowhere");

const cameFrom = new WeakMap<World, string>();
When("a song with a title too long for the card starts", async (world: World) => {
  await world.music.ready();
  const selection = await pick(world, LONG);
  const played = (await world.client()).request("music.play", { selection });
  let from: string | null = null;
  for (let waited = 0; waited < 10_000; waited += LOOK_MS) {
    await world.time.advance(LOOK_MS);
    const card = await cardNow(world);
    if (!card) continue;
    const x = across(card);
    from ??= sideOf(x);
    // It is in its place.
    if (Math.abs(x) <= 1) break;
  }
  await played;
  if (from === null) throw new Error("The card hasn't come");
  cameFrom.set(world, from);
});
Then("on stream, {string} slides in from the {string}", (world: World, _name: string, side: string) => expect(cameFrom.get(world)).toBe(side));

interface Title {
  /** It scrolls, or stands at its end. */
  isOut: boolean;
  /** How far it has scrolled, in px. */
  at: number;
  /** All of its end can be seen. */
  isAtEnd: boolean;
  isShortened: boolean;
}
async function titleNow(world: World): Promise<Title> {
  const [[line], [words]] = await Promise.all([
    world.realOverlay.looksLike(".title", ["text-overflow"]),
    world.realOverlay.looksLike(".title > span", ["transform", "display"]),
  ]);
  if (!line || !words) throw new Error("The card has gone, and its title with it");
  const isOut = words.style.display === "inline-block";
  return {
    isOut,
    at: isOut ? Math.round(-across(words)) : 0,
    isAtEnd: isOut && words.box.right <= line.box.right + 2,
    isShortened: !isOut && line.style["text-overflow"] === "ellipsis" && line.isCut,
  };
}
const MOMENT_MS = 700;
/** It takes its time over a title: seconds, and not the half of one that the card comes in. */
const READS_MS = 250;
Then('its title waits a moment, scrolls to its end once, then stands still and ends in "…"', async (world: World) => {
  const all: Title[] = [];
  const until = async (what: string, is: (title: Title) => boolean, atMost: number): Promise<number> => {
    for (let waited = 0; waited < atMost; waited += READS_MS) {
      const now = await titleNow(world);
      if (is(now)) return waited;
      all.push(now);
      await world.time.advance(READS_MS);
    }
    throw new Error(`${what}. How far it had scrolled at each look: ${all.map(({ at }) => at).join(" ")}`);
  };
  expect(await until("It doesn't scroll", ({ isOut }) => isOut, 3_000), "how long it stands still first").toBeGreaterThan(MOMENT_MS);
  expect(all.every(({ isShortened }) => isShortened)).toBe(true);
  all.length = 0;
  await until("Its end isn't seen", ({ isAtEnd }) => isAtEnd, 10_000);
  const way = all.map(({ at }) => at);
  expect(way, "it only goes on").toEqual([...way].sort((a, b) => a - b));
  expect(await until("It isn't shortened", ({ isShortened }) => isShortened, 3_000), "how long its end stays").toBeGreaterThan(MOMENT_MS);
});
Then("on stream, {string} tucks away to the {string}", async (world: World, name: string, side: string) => {
  let last = 0;
  for (let waited = 0; waited < 10_000; waited += LOOK_MS) {
    const [card, title] = await Promise.all([cardNow(world), titleNow(world).catch(() => null)]);
    if (!card || Number(card.style.opacity) === 0) {
      expect(sideOf(last)).toBe(side);
      return;
    }
    // Once is enough: it doesn't scroll again before it goes.
    expect(title?.at).toBe(0);
    last = across(card);
    await world.time.advance(LOOK_MS);
  }
  throw new Error(`"${name}" is still there`);
});
