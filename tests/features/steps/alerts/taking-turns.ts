/** Alerts one after another: waiting for my approval, skipped, together, and how many have played. */
import { expect } from "vitest";
import type { QueueLaneState } from "../../../../packages/protocol/src/index.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import type { Person } from "../../run/people.js";
import { Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { alertNow, inWords, isShown, lane, type Alert } from "../shared/alerts.js";
import { haveReward } from "../shared/rewards.js";

type Waiting = QueueLaneState["queued"][number];
const theirs = async (world: World, who: Person | null, alert: Alert): Promise<Waiting> => {
  await world.time.settle();
  const { queued } = await lane(world);
  const it = queued.find(({ ruleId, label }) => ruleId === STARTER_ALERT_IDS[alert] && (who === null || label.includes(who.name)));
  if (!it) throw new Error(`No such ${inWords(alert)} alert is waiting. What is: ${queued.map(({ label }) => label).join(", ") || "none"}`);
  return it;
};
const asksMe = async (world: World, who: Person | null, alert: Alert): Promise<void> => expect((await theirs(world, who, alert)).awaitingApproval).toBe(true);
const answer = async (world: World, how: "approve" | "reject", who: Person | null, alert: Alert): Promise<void> => {
  const { jobId, awaitingApproval } = await theirs(world, who, alert);
  expect(awaitingApproval).toBe(true);
  await world.does((client) => client.request(`queues.${how}`, { jobId }));
};
Then("{who}'s {alert} alert is waiting for my approval", asksMe);
Then("the {alert} alert is waiting for my approval", (world: World, alert: Alert) => asksMe(world, null, alert));
for (const [words, how] of [
  ["accept", "approve"],
  ["reject", "reject"],
] as const) {
  When(`I ${words} {who}'s {alert} alert`, (world: World, who: Person, alert: Alert) => answer(world, how, who, alert));
  When(`I ${words} the {alert} alert`, (world: World, alert: Alert) => answer(world, how, null, alert));
}

/** At once, and not when its time is over. */
Then("the {alert} alert is taken off stream", (world: World, alert: Alert) =>
  world.time.sees(
    () => {
      if (isShown(world, null, alert)) throw new Error(`On stream now:\n  ${world.overlay.inWords()}`);
    },
    100,
    1_000,
  ),
);
Then("{int} alerts are playing at the same time", (world: World, count: number) =>
  world.time.sees(
    () => {
      const now = world.overlay.shows().filter(({ play }) => play?.lane === "alerts");
      if (now.length !== count) throw new Error(`On stream now:\n  ${world.overlay.inWords()}`);
    },
    100,
    1_000,
  ),
);
/** In the whole story, tests too. */
Then("{int} alerts have played", (world: World, count: number) => expect(world.overlay.plays.filter(({ lane: of }) => of === "alerts")).toHaveLength(count));
Then("the alert that waits is called {string}", async (world: World, name: string) => {
  const { queued } = await lane(world);
  expect(queued.map(({ label }) => label)).toEqual([name]);
});

Given("the channel reward {string} plays an alert", async (world: World, title: string) => {
  await haveReward(world, title);
  expect((await alertNow(world, "reward")).enabled).toBe(true);
});
