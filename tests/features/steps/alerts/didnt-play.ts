/** "these alerts didn't play:", each for the reason beside it, which really comes about. */
import { expect } from "vitest";
import { personCalled, type Person } from "../../run/people.js";
import { actionStep } from "../../run/rules-world.js";
import { Given, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { allPlayed, lane } from "../shared/alerts.js";
import { cheers } from "../shared/support.js";

const follows = (world: World, who: Person): Promise<void> =>
  world.happens("channel.follow", { user_id: who.id, user_login: who.login, user_name: who.name, followed_at: new Date(world.time.now()).toISOString() });
const comes = async (world: World, name: string, alert: string): Promise<void> => {
  const [, amount] = /^£([\d.]+) donation$/.exec(alert) ?? [];
  if (amount) return world.donations.pays("kofi", { name, money: { value: Number(amount), currency: "GBP" }, buys: { kind: "donation" } });
  if (alert === "follow") return follows(world, personCalled(name));
  if (alert === "cheer") return cheers(world, personCalled(name), 100);
  throw new Error(`Say how a ${alert} comes in, in steps/alerts/didnt-play.ts`);
};

const alerts = { lane: "alerts" } as const;
/** While they wait, and then what was waiting is let go. */
const whilePaused = async (world: World, happens: () => Promise<unknown>): Promise<void> => {
  const client = await world.client();
  await client.request("queues.pause", alerts);
  await happens();
  await world.time.settle();
  await client.request("queues.resume", alerts);
};
const approving = async (world: World, on: boolean): Promise<void> => {
  const client = await world.client();
  await client.request("queues.saveSettings", { settings: { approveAlerts: on } });
};
const waitsTooLong = async (world: World): Promise<void> => {
  const { alertMaxWaitMs } = await (await world.client()).request("queues.getSettings", {});
  await world.time.leap(alertMaxWaitMs + 1_000);
};
const FULL = 50;
type Because = (world: World, happens: () => Promise<void>) => Promise<void>;
const BECAUSE: Record<string, Because> = {
  "it waited longer than I allow": (world, happens) =>
    whilePaused(world, async () => {
      await happens();
      await waitsTooLong(world);
    }),
  "I never approved it": async (world, happens) => {
    await approving(world, true);
    await happens();
    await waitsTooLong(world);
    await approving(world, false);
  },
  /** Those before it are a rule's of mine, which have no line in Activity. */
  "50 were waiting already": async (world, happens) => {
    await world.rules.have("One of many", {
      steps: [actionStep("overlay.animation", { animation: "theme:cheer", lane: "alerts", sound: { source: "none" }, wait: false })],
    });
    const client = await world.client();
    await whilePaused(world, async () => {
      for (let i = 0; i < FULL; i++) await world.rules.run("One of many");
      await world.time.settle();
      expect((await lane(world)).queued).toHaveLength(FULL);
      await happens();
      await world.time.settle();
      await client.request("queues.clear", alerts);
    });
  },
  "I skipped it": async (world, happens) => {
    await happens();
    await world.time.sees(async () => expect((await lane(world)).running).toHaveLength(1), 100, 5_000);
    await (await world.client()).request("queues.skip", alerts);
  },
  /** Five of them in ten seconds become one, and it is the last. */
  "it was joined to an earlier follow's": (world, happens) =>
    whilePaused(world, async () => {
      for (const who of ["Moss_And_Rain", "Tide_Pool", "Fern_Green", "Sunny_Day"]) await follows(world, personCalled(who));
      await happens();
    }),
  "no overlay was open in OBS": async (world, happens) => {
    const { running } = world.obs.it;
    if (running) await world.obs.closes();
    await happens();
    await allPlayed(world);
    if (running) await world.obs.opens();
  },
};
/** Who they were for. */
export const didntPlay = new WeakMap<World, string[]>();
Given("these alerts didn't play:", async (world: World, { rows }: Under) => {
  const unknown = rows.filter(({ because = "" }) => !(because in BECAUSE));
  if (unknown.length > 0) throw new Error(`Say how it comes about that ${unknown.map(({ because }) => because).join(" · ")}, in steps/alerts/didnt-play.ts`);
  didntPlay.set(
    world,
    rows.map(({ who = "" }) => who),
  );
  await world.overlay.ready();
  await allPlayed(world);
  for (const { who = "", alert = "", because = "" } of rows) {
    await BECAUSE[because]!(world, () => comes(world, who, alert));
    await allPlayed(world);
  }
});
