/** The alerts money plays, as this part counts them. What each says is in steps/shared. */
import { expect } from "vitest";
import { builtInAnimation } from "../../../../packages/protocol/src/index.js";
import type { Person } from "../../run/people.js";
import { seenNow } from "../../run/seeing.js";
import { Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { alertsIn, isShown, type Alert } from "../shared/alerts.js";
import { msOf } from "../shared/words.js";

Then("{int} alert(s) play(s)", async (world: World, count: number) => {
  const client = await world.client();
  const all = async (): Promise<string[]> => {
    const { queued, paused, held } = (await client.request("queues.getState", {})).lanes.find(({ id }) => id === "alerts")!;
    const played = world.overlay
      .since()
      .flatMap(({ lane, card, variables }) => (lane === "alerts" ? [`${card?.alert} of ${card?.values.user ?? variables.user}`] : []));
    // One behind another plays as well.
    return [...played, ...(paused || held ? [] : queued.map(({ label }) => label))];
  };
  await world.time.sees(async () => expect((await all()).length).toBeGreaterThanOrEqual(count), 250, 30_000);
  // And not one more: longer than any takes to come.
  await world.time.advance(1_000);
  const now = await all();
  if (now.length !== count) throw new Error(`These have played, or wait behind one: ${now.join(", ") || "none"}`);
});

/** Their alert has come on, and how many of the alerts of all those who gave before they did were still to come. */
Then("{who}'s donation alert plays before at least {int} of the late ones", async (world: World, who: Person, count: number) => {
  const isTheirs = (play: World["overlay"]["plays"][number]): boolean => play.card?.alert === "donation" && play.card.values.user === who.name;
  await world.time.sees(() => expect(world.overlay.plays.some(isTheirs)).toBe(true), 250, 5 * 60_000);
  const late = (await world.donations.recent("kofi")).filter(({ donorName }) => donorName !== who.name);
  const played = world.overlay.plays.slice(0, world.overlay.plays.findIndex(isTheirs)).filter(({ card }) => card?.alert === "donation");
  expect(late.length - played.length).toBeGreaterThanOrEqual(count);
  // They do come, all the same.
  await world.time.sees(() => expect(world.overlay.plays.filter(({ card }) => card?.alert === "donation")).toHaveLength(late.length + 1), 1_000, 10 * 60_000);
});

/** "3 seconds", or beside the time the animation has of its own. */
Then("the {alert} alert is up for {string}", async (world: World, alert: Alert, time: string) => {
  await world.time.sees(() => expect(isShown(world, null, alert)).toBe(true), 50, 5_000);
  const play = alertsIn(world).find(({ card }) => card?.alert === alert)!;
  const usual = (play.document ?? builtInAnimation(play.animation))!.durationMs;
  await world.time.sees(() => expect(isShown(world, null, alert)).toBe(false), 50, 60_000);
  const wanted = time === "its usual time" ? usual : time.endsWith(" longer than usual") ? usual + msOf(time.replace(" longer than usual", "")) : msOf(time);
  const is = world.time.now() - play.from;
  // It goes out in its own time, and it is looked for each twentieth of a second.
  if (Math.abs(is - wanted) > 250) throw new Error(`It was up for ${is / 1_000} seconds, and its usual time is ${usual / 1_000}`);
});
/** What somebody wrote is one letter over and over (steps/donations/tests.ts): N for a name, m for a message. */
Then("viewers see {int} letters of the {string}", async (world: World, count: number, what: string) => {
  const letter = { name: "N", message: "m" }[what];
  if (!letter) throw new Error(`Say which letter the "${what}" is made of`);
  await world.time.sees(
    async () => {
      const runs = (await seenNow(world)).flatMap(({ words }) => words.match(new RegExp(`${letter}+`, "g")) ?? []);
      if (Math.max(0, ...runs.map((run) => run.length)) !== count) throw new Error(`On stream now:\n  ${world.overlay.inWords()}`);
    },
    100,
    2_000,
  );
});
