/** What floats up on the emote wall. */
import "../viewers/on-twitch.js";
import { expect } from "vitest";
import { beforeWhen, Then, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

interface Floats {
  emote: string;
  size: string;
}
const wall = (world: World) => world.overlay.called("Emote wall").map(({ now }) => now)[0] ?? null;
/** Each that has floated since a story last asked, by its own key on the wall: looked at every tenth of a second. */
const floated = new WeakMap<World, Map<string, Floats>>();
const seen = new WeakMap<World, Set<string>>();
const look = (world: World): void => {
  const now = wall(world);
  const before = seen.get(world)!;
  for (const { key, texts } of now?.lists?.emote ?? []) {
    if (before.has(key)) continue;
    before.add(key);
    floated.get(world)!.set(key, { emote: String(texts.emote), size: String(now!.vars?.["--size"]) });
  }
};
beforeWhen(/^(these emotes float up:?|emotes and emoji float up)$/, async (world) => {
  if (seen.has(world)) return;
  await world.overlay.ready();
  seen.set(world, new Set());
  floated.set(world, new Map());
  const looks = setInterval(() => look(world), 100);
  world.after(() => clearInterval(looks));
});
/** These, and no others. */
Then("these emotes float up:", async (world: World, { rows }: Under) => {
  await world.time.advance(200);
  look(world);
  const all = [...floated.get(world)!.values()];
  const is = rows.map(({ emote = "", size }) => ({
    emote,
    times: String(all.filter((one) => one.emote === emote).length),
    ...(size === undefined ? {} : { size: all.find((one) => one.emote === emote)?.size }),
  }));
  expect(is).toEqual(rows);
  expect({ others: all.filter(({ emote }) => !rows.some((row) => row.emote === emote)) }).toEqual({ others: [] });
  floated.get(world)!.clear();
});
Then("emotes and emoji float up", async (world: World) => {
  // Those there is no room for yet come a moment after the first.
  await world.time.advance(1_000);
  look(world);
  const all = [...floated.get(world)!.values()].map(({ emote }) => emote);
  const isEmoji = (emote: string): boolean => /\p{Extended_Pictographic}/u.test(emote);
  expect({ emotes: all.some((emote) => !isEmoji(emote)), emoji: all.some(isEmoji) }, `what floated up: ${all.join(" ") || "nothing"}`).toEqual({
    emotes: true,
    emoji: true,
  });
});
Then("on stream, {string} has {int} emotes", async (world: World, _: string, count: number) => {
  await world.time.settle();
  expect(wall(world)?.lists?.emote ?? []).toHaveLength(count);
});
