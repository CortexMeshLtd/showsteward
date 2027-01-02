/** What each alert plays, and with what of the theme's or of mine. */
import { expect } from "vitest";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { builtInAnimation, OVERLAY_THEMES } from "../../../../packages/protocol/src/index.js";
import type { Play } from "../../run/overlay-world.js";
import { PEOPLE } from "../../run/people.js";
import { When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { alertCalled, alertNow, alertsIn, isAbout, said, sizeOf, type Alert } from "../shared/alerts.js";

/** "Fireworks", by its name; one that a theme has for that alert is "Cosy's". `like`: what the scenario has there. */
const animationOf = (play: Play, like: string): string => {
  const ours = play.document ? undefined : builtInAnimation(play.animation);
  const theirs = OVERLAY_THEMES.find(({ id }) => id === ours?.set);
  const name = play.document?.name ?? ours?.name ?? play.animation;
  return theirs && like.endsWith("'s") ? `${theirs.name}'s` : name;
};

/** An alert may wait for the one before it. */
const THEIR_TURN = 20_000;
/** Each row is one that has played since what I did last; it doesn't say that there were no others. */
export const playAnimations = (world: World, rows: Under["rows"]): Promise<void> =>
  world.time.sees(
    () => {
      const since = alertsIn(world);
      const is = rows.map(({ who, alert = "", animation: like = "" }) => {
        const person = who === undefined ? null : PEOPLE[who]!;
        const play = since.find((one) => isAbout(one, person, alertCalled(alert)));
        if (!play) throw new Error(`${who ?? "Nobody"}'s ${alert} alert hasn't played. What has: ${said(since)}`);
        return { ...(who === undefined ? {} : { who }), alert, animation: animationOf(play, like) };
      });
      expect(is).toEqual(rows);
    },
    100,
    THEIR_TURN,
  );

When("I delete the size {string} of the {alert} alert", async (world: World, size: string, alert: Alert) => {
  const { variations } = await alertNow(world, alert);
  const { min, max } = sizeOf(size);
  const rest = variations.filter((one) => one.min !== min || one.max !== max);
  expect(rest).toHaveLength(variations.length - 1);
  await world.does((client) => client.request("alerts.saveVariations", { id: STARTER_ALERT_IDS[alert], variations: rest }));
});
