/** The Alerts widget of my overlay: the side its alerts come in from, how long they stay, and where a reward's animation plays. */
import { expect } from "vitest";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import type { AlertEntrance } from "../../../../packages/protocol/src/index.js";
import { previews } from "../../run/previews.js";
import { Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { haveReward } from "../shared/rewards.js";

const SIDES: Readonly<Record<string, AlertEntrance>> = { "the left": "left", "the right": "right", "the top": "top" };
const sideOf = (words: string): AlertEntrance => {
  const side = SIDES[words];
  if (!side) throw new Error(`Alerts come in from "${Object.keys(SIDES).join('", "')}", and never from "${words}"`);
  return side;
};

/** The plain cards from before there were animations: ShowSteward has had one widget for alerts since. */
const TEXT_ALERTS = { id: "text-alerts", type: "alert-stage", x: 660, y: 80, width: 600, height: 200, layer: 20, visible: true, props: {} };
When("ShowSteward starts again, with Text alerts from an older version in the layout {string}", (world: World, name: string) =>
  world.keepInstead("overlay-layout", (data) => {
    const layouts = data.layouts as { name: string; widgets: unknown[] }[];
    if (!layouts.some((one) => one.name === name)) throw new Error(`There is no layout "${name}" in it`);
    return { ...data, layouts: layouts.map((one) => (one.name === name ? { ...one, widgets: [...one.widgets, TEXT_ALERTS] } : one)) };
  }),
);

Then("on stream, {string} comes in from {string}", (world: World, name: string, from: string) =>
  world.time.sees(() => {
    const [now] = world.overlay.called(name);
    if (!now) throw new Error(`"${name}" isn't on stream. On stream now:\n  ${world.overlay.inWords()}`);
    expect({ [name]: now.comesFrom ?? "its animation's own way" }).toEqual({ [name]: sideOf(from) });
  }),
);
/** "an alert coming in from the left": the sample one beside the settings. */
previews.push(async (world, words) => {
  const [, from] = /^an alert coming in from (.+)$/.exec(words) ?? [];
  if (from === undefined) return false;
  const now = await world.windows.front().alertsPlayed("Alerts, as they come in");
  expect(now).toEqual([sideOf(from)]);
  return true;
});

/** One of them, from when it is seen to when it has gone. It goes out in its own time, which is no part of how long it stays. */
Then("alerts stay for {int} second(s)", async (world: World, seconds: number) => {
  const isThere = (): boolean => world.overlay.called("Alerts").length > 0;
  await world.overlay.ready();
  await world.puts((client) => client.request("alerts.test", { id: STARTER_ALERT_IDS.follow }));
  await world.time.sees(() => expect(isThere(), "a follow alert shows").toBe(true), 100, 5_000);
  const came = world.time.now();
  await world.time.sees(() => expect(isThere(), "the follow alert is still there").toBe(false), 100, 65_000);
  const stayed = (world.time.now() - came) / 1_000;
  expect(Math.abs(stayed - seconds), `It stayed for ${stayed} seconds, and not for ${seconds}`).toBeLessThan(0.7);
});

/** As version 2 of the rules had it: with the alerts, and not in Full-screen effects. */
const withAlerts = (step: unknown): unknown => {
  if (Array.isArray(step)) return step.map(withAlerts);
  if (typeof step !== "object" || step === null) return step;
  const it = Object.fromEntries(Object.entries(step).map(([key, is]) => [key, withAlerts(is)]));
  return it.lane === "effects" ? { ...it, lane: "alerts" } : it;
};
Given("an earlier ShowSteward saved a rule that plays an animation with alerts for the reward {string}", async (world: World, title: string) => {
  await haveReward(world, title, [
    { what: "Made on", is: "Twitch" },
    // Long enough to be there still when an alert comes.
    { what: "Animation", is: "Marquee · Gift storm" },
  ]);
  await world.overlay.ready();
  await world.closeShowSteward();
  const { rules } = await world.keeps<{ rules: { name: string }[] }>("rules");
  const before = rules.map((rule) => (rule.name === title ? withAlerts(rule) : rule));
  expect(before, "its rule was one of Full-screen effects").not.toEqual(rules);
  world.older("rules", 2, { rules: before });
  await world.startShowSteward();
});
