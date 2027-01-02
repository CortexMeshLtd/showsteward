/**
 * S-A11 for rules with no form of their own (a channel point reward), rewards made on Twitch, and
 * "Test first", on the real rule store, with params and results checked against the app contract
 * as the IPC server would. Twitch is the fake one.
 */
import {
  ANIMATION_FORMAT,
  ANIMATION_VERSION,
  animationSounds,
  appContract,
  eventCatalogue,
  parseAnimationDocument,
  type AnimationPlayPayload,
  type AppContract,
  type MethodName,
  type StreamEvent,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createRuleStore, rulesArea } from "../engine/index.js";
import { createHelixClient } from "../helix/index.js";
import { ANIMATION_HOLD_MAX_MS, createHeldPlays } from "../overlay/index.js";
import { silentLogger, type HttpResponse } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { createAnimationUseHandlers } from "./animation-use.js";
import { createChannelRewardsHandler } from "./channel-rewards.js";

/** S-A02's Lower third, as the streamer's own: 6 s, held where it leaves, at 5.5 s. */
const lowerThird = (() => {
  const parsed = parseAnimationDocument({
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: "my-third",
    name: "My lower third",
    stage: { width: 1920, height: 1080 },
    durationMs: 6000,
    untilHidden: true,
    leavesAt: 5500,
    samples: { user: "mossy_owl" },
    kind: "html" as const,
    html: "<p>{user}</p>",
    css: "",
  });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
})();

/** One with a sound in it. */
const loud = { ...lowerThird, id: "my-loud", untilHidden: false, html: '<ss-sound name="fanfare"></ss-sound>' } as typeof lowerThird;

const streamer: FakeUser = { id: "1001", login: "bonesy", displayName: "Bonesy" };
const json = (status: number, body: unknown): HttpResponse => ({ status, headers: {}, body: JSON.stringify(body) });

async function setup(options: { overlay?: boolean; noSound?: boolean } = {}) {
  const h = await createTwitchHarness();
  const clock = h.time.clock;
  const settings = createSettings({ root: "/s", clock, logger: silentLogger, areas: [rulesArea], fs: createMemoryFileSystem() });
  await settings.open();
  let n = 0;
  const rules = createRuleStore({ settings, clock, logger: silentLogger, newId: () => `rule-${++n}` });
  const sent: StreamEvent[] = [];
  const held = createHeldPlays();
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock, logger: silentLogger, schedule: h.time.schedule });
  const signedIn = { id: null as string | null };
  const handlers = {
    ...createAnimationUseHandlers({
      rules,
      alerts: {
        previewUse: () => ({
          animation: "marquee-cheer",
          lane: "alerts",
          variables: { user: "alexplays" },
          text: { main: "Cheered" },
          durationMs: 6000,
          sound: null,
          ...(options.noSound ? { silent: true } : {}),
          variation: null,
        }),
      },
      lookups: { userAnimations: (id) => [lowerThird, loud].find((d) => d.id === id) },
      catalogue: eventCatalogue,
      publish: (event) => (options.overlay === false ? { ok: false, error: "the overlay is not running" } : void sent.push(event)),
      newId: () => `id-${++n}`,
      clock,
      held,
      schedule: h.time.schedule,
    }),
    ...createChannelRewardsHandler({ helix, broadcasterId: () => signedIn.id, rules, order: { arrange: (rewards) => [...rewards] }, logger: silentLogger }),
  };
  const call = async <M extends keyof typeof handlers & MethodName<AppContract>>(method: M, params: unknown): Promise<unknown> => {
    const parsed = appContract.parseParams(method, params);
    if (!parsed.ok) throw new Error(`params refused: ${parsed.error}`);
    const result = await (handlers[method] as (p: unknown) => unknown)(parsed.value);
    const checked = appContract.parseResult(method, result);
    if (!checked.ok) throw new Error(`result refused: ${checked.error}`);
    return checked.value;
  };
  const reward = await rules.add({
    name: "Hydrate",
    kind: "reward",
    triggers: [{ event: "twitch.reward.redeemed", reward: { id: "r-hydrate" } }],
    actions: { type: "action", action: "chat.send", params: { text: "Drink up, {user}!" } },
  });
  const command = await rules.add({
    name: "!gg",
    kind: "command",
    triggers: [{ event: "chat.command", command: { name: "gg", aliases: [] } }],
    actions: { type: "sequence", steps: [], stopOnError: false },
  });
  return { call, rules, sent, reward, command, held, h, signedIn };
}

describe("S-A11: what a reward plays, and Test first", () => {
  it("puts an animation before a reward's own steps, in place of the one it had, takes it out again, and leaves commands to their editor", async () => {
    const { call, rules, reward, command } = await setup();
    const own = { type: "action", action: "chat.send", params: { text: "Drink up, {user}!" } };
    const steps = () => (rules.get(reward.id)?.actions as { steps: { action: string; params: { animation?: string } }[] }).steps;
    await call("rules.useAnimation", { id: reward.id, animation: "marquee-reward" });
    expect(await call("rules.useAnimation", { id: reward.id, animation: "marquee-cheer" })).toMatchObject({ animations: ["marquee-cheer"] });
    expect(steps().map((s) => s.params.animation ?? s)).toEqual(["marquee-cheer", own]);
    expect(steps()[0]?.params).toMatchObject({ lane: "effects" }); // never in front of an alert
    expect(await call("rules.useAnimation", { id: reward.id, animation: null })).toMatchObject({ animations: [] });
    expect(steps()).toEqual([own]);

    await expect(call("rules.useAnimation", { id: command.id, animation: "marquee-cheer" })).rejects.toThrow(
      "Commands change their animation in the command editor.",
    );
  });

  it("tests an animation with the words of the alert it was made for, and says when the overlay is not running", async () => {
    const { call, sent } = await setup();
    await call("rules.testAnimation", { animation: "marquee-raid" });
    expect((sent[0]?.payload as AnimationPlayPayload).variables).toMatchObject({ user: "BlockByBlockBea", viewers: "42" });
    const off = await setup({ overlay: false });
    await expect(off.call("rules.testAnimation", { animation: "marquee-follow" })).rejects.toThrow(
      "The test could not be sent to the overlay: the overlay is not running",
    );
  });

  it("tests an animation without its own sounds for an alert with No sound, as on stream", async () => {
    for (const noSound of [true, false]) {
      const t = await setup({ noSound });
      const alert = await t.rules.add({
        name: "Cheer alert",
        kind: "alert",
        triggers: [{ event: "twitch.cheer" }],
        actions: { type: "sequence", steps: [], stopOnError: false },
      });
      await t.call("rules.testAnimation", { animation: loud.id, id: alert.id });
      const { silent, document } = t.sent[0]!.payload as AnimationPlayPayload;
      expect([silent === true, animationSounds(document!).length]).toEqual(noSound ? [true, 0] : [false, 1]);
    }
  });
});

describe("S-A11: channel point rewards made on Twitch", () => {
  /** Get Custom Reward on the fake Twitch: every reward, or with only_manageable_rewards only ShowSteward's. */
  const rewardsOnTwitch = (h: Awaited<ReturnType<typeof setup>>["h"], answer: { status: number } = { status: 200 }) =>
    h.twitch.route("GET /helix/channel_points/custom_rewards", (_req, url) => {
      if (answer.status !== 200) return json(answer.status, { message: "The broadcaster is not a partner or affiliate." });
      expect(url.searchParams.get("broadcaster_id")).toBe(streamer.id);
      const mine = { id: "r-hydrate", title: "Hydrate!", cost: 300, is_enabled: true, is_paused: false };
      const onTwitch = { id: "r-next-game", title: "Choose the next game", cost: 10_000, is_enabled: true, is_paused: true };
      return json(200, { data: url.searchParams.get("only_manageable_rewards") === "true" ? [mine] : [onTwitch, mine] });
    });

  it("lists every reward on the channel, also ones made on Twitch, and says plainly when Twitch cannot be asked", async () => {
    const { call, h, signedIn, reward } = await setup();
    expect(await call("rules.channelRewards", {})).toEqual({ rewards: [], unavailable: "Connect Twitch to see the rewards on your channel." });
    await h.signIn(streamer, ["alerts"]);
    signedIn.id = streamer.id;
    const answer = { status: 200 };
    rewardsOnTwitch(h, answer);
    expect(await call("rules.channelRewards", {})).toEqual({
      rewards: [
        { id: "r-next-game", title: "Choose the next game", cost: 10_000, madeHere: false, paused: true, enabled: true, rule: null },
        { id: "r-hydrate", title: "Hydrate!", cost: 300, madeHere: true, paused: false, enabled: true, rule: reward.id },
      ],
      unavailable: null,
    });
    answer.status = 403;
    expect(await call("rules.channelRewards", {})).toEqual({ rewards: [], unavailable: "Channel point rewards need Twitch Affiliate or Partner." });
  });

  it("finds the rule it made for a reward made on Twitch again, and refuses to take off what isn't there", async () => {
    const { call, rules, h, signedIn } = await setup();
    await h.signIn(streamer, ["alerts"]);
    signedIn.id = streamer.id;
    rewardsOnTwitch(h);
    const target = { id: "r-next-game", title: "Choose the next game" };
    const made = (await call("rules.useAnimation", { reward: target, animation: "marquee-reward" })) as { id: string };
    const count = rules.list().length;
    expect(await call("rules.useAnimation", { reward: target, animation: "marquee-cheer" })).toMatchObject({ id: made.id, animations: ["marquee-cheer"] });
    expect(rules.list()).toHaveLength(count);
    expect(((await call("rules.channelRewards", {})) as { rewards: { rule: string | null }[] }).rewards[0]?.rule).toBe(made.id);
    await expect(call("rules.useAnimation", { reward: { id: "r-other", title: "Other" }, animation: null })).rejects.toThrow(
      "Nothing plays for that reward, so there is nothing to take off.",
    );
    await expect(call("rules.useAnimation", { id: made.id, reward: target, animation: null })).rejects.toThrow(
      "give either the rule's id or a reward, not both",
    );
  });
});

describe("S-A11: a test of one that stays until hidden", () => {
  it("goes by itself after an hour", async () => {
    const { call, sent, held, h } = await setup();
    const hides = () => sent.filter((e) => e.type === "overlay.animation.hide").map((e) => e.payload);
    await call("rules.testAnimation", { animation: "my-third" });
    const play = sent.at(-1)?.payload as AnimationPlayPayload;
    await h.time.advance(ANIMATION_HOLD_MAX_MS - 1);
    expect([hides(), held.list().length]).toEqual([[], 1]);
    await h.time.advance(1);
    expect([hides(), held.list().length]).toEqual([[{ id: play.id }], 0]);
  });
});
