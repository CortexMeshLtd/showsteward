/** Hype trains as viewers see them: the bar, and the alert as one starts and ends. The trains themselves are in steps/shared/support.ts. */
import { aPart, says } from "../../run/seeing.js";
import { PEOPLE } from "../../run/people.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { bestTrainWas, lastTrain, topOfTrain, trainEnds, trainIsSpecial, trainSaysLate, trainStarts } from "../shared/support.js";

const HYPE = "hype-train";
/** Read off the bar's own words: what viewers can't read there is nothing. */
for (const [what, words] of [
  ["Level", /\bLevel (\d+)/],
  ["Top bits", /\btop bits (\S+)/i],
  ["Top subs", /\btop subs (\S+)/i],
] as const)
  aPart(what, ({ words: seen }) => words.exec(seen)?.[1], HYPE);
/** To the whole minute, as how long an alert took before it is in it too. */
aPart(
  "Time left",
  ({ words }) => {
    const [, minutes, seconds] = /\b(\d+):(\d\d) left\b/.exec(words) ?? [];
    return minutes && `${Number(minutes) + (Number(seconds) > 0 ? 1 : 0)} minutes`;
  },
  HYPE,
);

Given("my best hype train is {string}", (world: World, best: string) => bestTrainWas(world, best === "none before this" ? 0 : Number(/\d+$/.exec(best)?.[0])));
When("the top people of the hype train are:", (world: World, { rows }: Under) =>
  topOfTrain(
    world,
    rows.map(({ who = "", for: gave = "" }) => ({ who: PEOPLE[who]!, gave: gave === "bits" ? "bits" : "subscription" })),
  ),
);
When("a hype train starts that is {string}", async (world: World, special: string) => {
  const [, channel] = /^shared with (\w+)$/.exec(special) ?? [];
  if (!channel && special !== "a Golden Kappa train") throw new Error(`No hype train is "${special}"`);
  trainIsSpecial(world, channel ? { sharedWith: PEOPLE[channel]! } : { kind: "golden_kappa" });
  await trainStarts(world);
});
When("Twitch sends the hype train's progress from before its end", trainSaysLate);
/** Whether Twitch tells ShowSteward that it is over, as the next line of the story may have it. */
When("the hype train's time runs out", async (world: World) => {
  await world.time.advance(Date.parse(lastTrain(world).ends) - world.time.now());
  if (world.next !== "Twitch doesn't tell ShowSteward") await trainEnds(world);
});

/** All of these words are on the one that plays. */
Then("the hype train alert plays with:", (world: World, { rows }: Under) =>
  world.time.sees(
    () => {
      const now = world.overlay.shows().filter(({ play }) => play?.lane === "alerts");
      const mine = now.filter(({ play }) => play?.card?.alert === HYPE);
      const missing = rows.map(({ words = "" }) => words).filter((words) => !mine.some((one) => says(one.words, words)));
      if (mine.length === 0 || missing.length > 0)
        throw new Error(`The hype train alert doesn't say "${missing.join('" or "')}". On stream now:\n  ${world.overlay.inWords()}`);
    },
    100,
    5_000,
  ),
);
