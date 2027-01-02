/** My numbers as Twitch has them, and as ShowSteward shows them: who watches, who follows, my subs. */
import { expect } from "vitest";
import type { StreamStats } from "../../../../packages/protocol/src/index.js";
import { Given, Then, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** On Twitch, and what ShowSteward has of it. */
const NUMBERS: Record<string, { put: (world: World, is: number) => void; read: (stats: StreamStats) => number | null | undefined }> = {
  Viewers: {
    put: (world, is) => {
      world.watching = is;
      if (world.stats.state.stream) world.stats.state.stream.viewers = is;
    },
    read: ({ viewers }) => viewers,
  },
  // Twitch counts me with them, and ShowSteward says how many others there are. A page asks for them when it opens.
  "In chat": {
    put: (world, is) => void (world.onTwitch.crowd = is),
    read: () => undefined,
  },
  Followers: { put: (world, is) => void (world.stats.state.followers = is), read: ({ followers }) => followers },
  Subs: { put: (world, is) => void (world.stats.state.subs.total = is), read: ({ subs }) => subs?.total },
  "Sub points": { put: (world, is) => void (world.stats.state.subs.points = is), read: ({ subs }) => subs?.points },
};
const number = (what: string): (typeof NUMBERS)[string] => {
  const found = NUMBERS[what];
  if (!found) throw new Error(`Say what "${what}" is, in steps/shared/twitch-numbers.ts. There are: ${Object.keys(NUMBERS).join(" · ")}`);
  return found;
};
Given("my numbers on Twitch are:", async (world: World, { rows }: Under) => {
  for (const { what = "", is = "" } of rows) number(what).put(world, Number(is.replaceAll(",", "")));
  // It asks every five minutes at the most, and each minute while I am live.
  if (world.isRunning) await world.time.advance(5 * 60_000);
});
Then("my numbers on Twitch are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const stats = await (await world.client()).request("streamStats.get", {});
  expect(rows.map(({ what = "" }) => ({ what, is: String(number(what).read(stats) ?? "none") }))).toEqual(rows);
});
