/** A goal of mine on Twitch, the bar that follows it, and the bar for my donations. */
import { expect } from "vitest";
import type { PlayerWidget } from "../../../../packages/protocol/src/index.js";
import { seenNow, says } from "../../run/seeing.js";
import { Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** What Twitch tells of it, and lists while it runs. */
const goalOn = (world: World) => ({ ...world.onTwitch.goals[0]!, current_amount: world.onTwitch.goals[0]!.current_amount });
const tells = (world: World, what: "begin" | "progress" | "end", more: Record<string, unknown> = {}): Promise<void> =>
  world.happens(`channel.goal.${what}`, { ...goalOn(world), started_at: goalOn(world).created_at, ...more });

Given("my follower goal on Twitch is {string}, at {int} of {int}", async (world: World, description: string, current: number, target: number) => {
  world.onTwitch.goals.splice(0, world.onTwitch.goals.length, {
    id: "goal-1",
    broadcaster_id: world.onTwitch.me.id,
    type: "follower",
    description,
    current_amount: current,
    target_amount: target,
    created_at: new Date(world.time.now()).toISOString(),
  });
  // Before the story, or as I make it there.
  if (world.isRunning) await tells(world, "begin");
});
When("my follower goal on Twitch is at {int} of {int}", async (world: World, current: number, target: number) => {
  Object.assign(world.onTwitch.goals[0]!, { current_amount: current, target_amount: target });
  await tells(world, "progress");
});
When("my follower goal on Twitch ends", async (world: World) => {
  await tells(world, "end", { is_achieved: false, ended_at: new Date(world.time.now()).toISOString() });
  world.onTwitch.goals.splice(0, 1);
});

export const goalBar = async (world: World): Promise<{ layout: string; widget: PlayerWidget }> => {
  const client = await world.client();
  await world.overlay.hasWidget("goal");
  const { defaultLayout: layout } = await client.request("overlayLayouts.get", {});
  const { widgets } = await client.request("overlayWidgets.list", { layout });
  return { layout, widget: widgets.find(({ type }) => type === "goal")! };
};
const sets = async (world: World, props: Record<string, unknown>): Promise<void> => {
  const { layout, widget } = await goalBar(world);
  await (await world.client()).request("overlayWidgets.setProps", { layout, id: widget.id, props, merge: true });
  await world.overlay.ready();
};
Given("my goal bar follows it, and when none is running: {string}", (world: World, none: string) => {
  const whenNone = { Hide: "hide", "Keep the last": "keep" }[none];
  if (!whenNone) throw new Error(`It can be "Hide" or "Keep the last", and never "${none}"`);
  return sets(world, { follows: "twitch", whenNone });
});

Given("my donation goal is at £{int}", (world: World, current: number) =>
  sets(world, { label: "My donation goal", counts: "donations", currency: "GBP", current, target: 100 }),
);
/** As it is kept, and as viewers see it. */
Then("my donation goal is at £{int}", async (world: World, current: number) => {
  await world.time.sees(
    async () => {
      const it = (await seenNow(world)).find(({ names, words }) => names.includes("Goal bar") || words.includes("My donation goal"));
      if (!it || !says(it.words, `£${current} of`)) throw new Error(`On stream it says: ${it?.words ?? "nothing"}`);
    },
    100,
    5_000,
  );
  expect((await goalBar(world)).widget.props).toMatchObject({ current });
});
