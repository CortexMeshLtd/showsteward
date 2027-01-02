/** The demo in OBS: the layout I have open plays there, with made-up alerts and chat. Told by what the overlay's pages are sent and show. */
import { expect } from "vitest";
import { DEMO_ID } from "../../../../packages/protocol/src/index.js";
import { aSwitch } from "../../run/by-name.js";
import type { OverlayPage } from "../../run/overlay-page.js";
import { Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { alertCalled } from "../shared/alerts.js";
import { layoutNamed, pageFor } from "../shared/layouts.js";
import { activity } from "../shared/told.js";

aSwitch(
  "Demo in OBS",
  (client) =>
    // Whoever hears this keeps the demo going, so it is let go of at once.
    new Promise((resolve) => {
      const leave = client.subscribe("layoutDemo.state", ({ on }) => {
        resolve(on);
        // It may be told before it knows how to leave.
        queueMicrotask(() => leave());
      });
    }),
  (client, on) => client.request("layoutDemo.setOn", { on }),
);

/** Longer than from one alert of the demo to the next, and than any it leaves its first one for. */
const ITS_NEXT = 15_000;
/** What of it can be seen on a page now. */
const left = (world: World, page: OverlayPage): string[] => {
  const lines = world.overlay.madeUp.flatMap(({ words }) => (words ? [words] : []));
  return page.shows().flatMap(({ names, words, play }) => {
    if (play !== null) return play.id.startsWith(DEMO_ID) ? [`${names[0]}: ${words}`] : [];
    return lines.filter((line) => words.includes(line)).map((line) => `${names[0]}: ${line}`);
  });
};
/** One in no scene of OBS is looked at in a browser. */
async function itsPage(world: World, name: string): Promise<OverlayPage> {
  const { obs, address } = await layoutNamed(world, name);
  return obs === null || obs.scenes.length === 0 ? world.overlay.lookAt(address!) : pageFor(world, name);
}
Then("the demo is playing in the layout {string}", async (world: World, name: string) => {
  const { address } = await itsPage(world, name);
  const from = world.overlay.madeUp.length;
  const since = () => world.overlay.madeUp.slice(from);
  await world.time.sees(() => expect(since().length, "what the demo has sent since").toBeGreaterThan(0), 250, ITS_NEXT);
  expect([...new Set(since().map((one) => one.address))], "the pages it is sent to").toEqual([address]);
  await world.time.sees(async () => expect(left(world, await itsPage(world, name)), `the demo in "${name}"`).not.toEqual([]), 250, ITS_NEXT);
});
Then("the demo isn't playing", async (world: World) => {
  // Its page may only be drawn again: it goes on for a moment after I have left it.
  await world.time.advance(2_000);
  const from = world.overlay.madeUp.length;
  await world.time.advance(ITS_NEXT);
  expect(
    world.overlay.madeUp.slice(from).map(({ alert, words }) => alert ?? words),
    "what the demo has sent since",
  ).toEqual([]);
  expect(
    world.overlay.all().flatMap((page) => left(world, page)),
    "what is left of the demo",
  ).toEqual([]);
});
/** In the whole story. */
const hasPlayed = (world: World, what: string): boolean => {
  if (what === "a chat line") return world.overlay.madeUp.some(({ words }) => words !== null);
  const [, alert] = /^an? (.+) alert$/.exec(what) ?? [];
  if (alert === undefined) throw new Error(`The demo plays alerts ("a follow alert") and "a chat line", and not "${what}"`);
  return world.overlay.madeUp.some((one) => one.alert === alertCalled(alert));
};
Then("the demo has played {string}", (world: World, what: string) => expect({ [what]: hasPlayed(world, what) }).toEqual({ [what]: true }));
Then("the demo hasn't played {string}", async (world: World, what: string) => {
  // Every kind of alert has had its turn by now.
  await world.time.advance(3 * 60_000);
  expect({ [what]: hasPlayed(world, what) }).toEqual({ [what]: false });
});
const itsAlerts = (world: World): string[] =>
  world.overlay.shows().flatMap(({ play }) => (play?.lane === "alerts" && play.id.startsWith(DEMO_ID) ? [play.id] : []));
When("one of the demo's alerts comes on stream", async (world: World) => {
  const there = itsAlerts(world);
  await world.time.sees(
    () =>
      expect(
        itsAlerts(world).filter((id) => !there.includes(id)),
        "a new alert of the demo",
      ).toHaveLength(1),
    100,
    30_000,
  );
});
Then("the demo's alert goes at once", (world: World) => world.time.sees(() => expect(itsAlerts(world)).toEqual([]), 100, 500));
Then("nothing of the demo is in Activity", async (world: World) => {
  const people = [...new Set(world.overlay.madeUp.flatMap(({ who }) => (who ? [who] : [])))];
  expect(people.length, "the people of the demo").toBeGreaterThan(0);
  expect((await activity(world)).filter((line) => people.some((who) => line.includes(who)))).toEqual([]);
});
When("my stream starts from another computer", (world: World) => world.goLive(0, "from another PC"));
/** It is found again, and that is the one thing it doesn't say. */
When("OBS doesn't answer whether I am streaming", async (world: World) => {
  await world.obs.losesTouch();
  world.obs.it.failing.add("GetStreamStatus");
  await world.obs.isBack();
});
