/**
 * "Shout out a channel" and "Mark a reward as done" with the real Helix client and sign-in against
 * the fake Twitch. Nothing reaches the network.
 */
import type { StreamEvent, TwitchFeature } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createActionRegistry, parseActionNode, startRun } from "../engine/index.js";
import { createHelixClient } from "../helix/index.js";
import { silentLogger, type HttpResponse } from "../ports/index.js";
import { createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { registerTwitchActions } from "./index.js";

const streamer: FakeUser = { id: "1001", login: "bonesy", displayName: "Bonesy" };
const raider = { id: "2002", login: "pixelpal", displayName: "PixelPal" };
const answer = (status: number, body?: unknown): HttpResponse => ({
  status,
  // Twitch sends its points bucket with every answer; a 429 with points left is a limit of the endpoint itself.
  headers: { "ratelimit-remaining": "799" },
  body: body === undefined ? "" : JSON.stringify(body),
});

async function setup(features: TwitchFeature[] = ["shoutouts", "rewards"]) {
  const h = await createTwitchHarness();
  await h.signIn(streamer, features);
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  const registry = createActionRegistry();
  registerTwitchActions(registry, { helix, broadcasterId: () => streamer.id });
  const run = (event: StreamEvent, action: string, params: Record<string, unknown>, test = false) =>
    startRun(
      { registry, clock: h.time.clock, schedule: h.time.schedule, logger: silentLogger, random: () => 0 },
      {
        runId: "run-1",
        tree: parseActionNode({ type: "action", action, params }),
        event,
        rule: { id: "r1", name: "Rule", kind: "custom" },
        test,
        variables: { args: "@bonesy" },
      },
    ).done;
  return { ...h, run };
}

const raid: StreamEvent = { id: "e1", type: "twitch.raid", timestamp: 0, source: "twitch", payload: { user: raider, viewers: 25 } };
const redeemed: StreamEvent = {
  id: "e2",
  type: "twitch.reward.redeemed",
  timestamp: 0,
  source: "twitch",
  payload: { user: raider, redemptionId: "red-1", reward: { id: "rew-1", title: "Hydrate!", cost: 500 }, input: "" },
};

describe("Shout out a channel", () => {
  it("shouts out the raider, sends nothing in a test run, and says Twitch's limits and refusals in plain words", async () => {
    const { twitch, run } = await setup();
    const sent: Record<string, string | null>[] = [];
    let reply = answer(204);
    twitch.route("POST /helix/chat/shoutouts", (_req, url) => {
      sent.push(Object.fromEntries(["from_broadcaster_id", "to_broadcaster_id", "moderator_id"].map((k) => [k, url.searchParams.get(k)])));
      return reply;
    });

    const test = await run(raid, "twitch.shoutout", { who: "viewer" }, true);
    expect(test.steps[0]?.note).toBe("Test run: would shout out PixelPal on Twitch.");
    expect(sent).toEqual([]);

    expect(await run(raid, "twitch.shoutout", { who: "viewer" })).toMatchObject({ status: "completed", failures: [] });
    expect(sent).toEqual([{ from_broadcaster_id: "1001", to_broadcaster_id: "2002", moderator_id: "1001" }]);

    const failure = async (status: number, message: string) => {
      reply = answer(status, { error: "x", status, message });
      return (await run(raid, "twitch.shoutout", { who: "viewer" })).failures[0]?.reason;
    };
    expect(await failure(429, "The broadcaster exceeded the number of Shoutouts they may send within a given window.")).toBe(
      "PixelPal was not shouted out: Twitch allows one shout-out every 2 minutes.",
    );
    expect(await failure(429, "The broadcaster exceeded the number of Shoutouts they may send the same broadcaster within a given window.")).toBe(
      "PixelPal was not shouted out: Twitch allows one shout-out to the same channel every 60 minutes.",
    );
    expect(await failure(400, "The broadcaster is not streaming live.")).toBe(
      "PixelPal was not shouted out: Twitch only allows shout-outs while you are live.",
    );
    expect(await failure(403, "The broadcaster may not send the specified broadcaster a Shoutout.")).toBe(
      "Twitch does not allow your channel to shout out PixelPal.",
    );

    // A channel named in the rule ("{args}" from "!so @bonesy") is looked up first; your own is refused before sending.
    const own = await run(raid, "twitch.shoutout", { who: "channel", channel: "{args}" });
    expect(own.failures[0]?.reason).toBe("You cannot shout out your own channel.");
    expect(twitch.count("/helix/chat/shoutouts")).toBe(5);
  });

  it("fails before sending, with how to fix it, when the sign-in does not allow shout-outs", async () => {
    const { twitch, run } = await setup([]);
    twitch.route("POST /helix/chat/shoutouts", () => answer(204));
    const report = await run(raid, "twitch.shoutout", { who: "viewer" });
    expect(report.failures[0]?.reason).toMatch(/permission to send shout-outs.*Allow on Twitch/);
    expect(twitch.count("/helix/chat/shoutouts")).toBe(0);
  });
});

describe("Mark a reward as done", () => {
  it("completes or refunds the redemption that started the rule, and says why when Twitch will not", async () => {
    const { twitch, run } = await setup();
    const sent: unknown[] = [];
    let reply = answer(200, { data: [] });
    twitch.route("PATCH /helix/channel_points/custom_rewards/redemptions", (req, url) => {
      sent.push({ query: Object.fromEntries(url.searchParams), body: JSON.parse(String(req.body)) as unknown });
      return reply;
    });

    expect((await run(redeemed, "twitch.reward-done", { status: "fulfilled" }, true)).steps[0]?.note).toBe(
      'Test run: would mark "Hydrate!" as done on Twitch.',
    );
    expect(sent).toEqual([]);
    expect((await run(redeemed, "twitch.reward-done", { status: "fulfilled" })).steps[0]?.note).toBe('Marked "Hydrate!" as done.');
    expect((await run(redeemed, "twitch.reward-done", { status: "canceled" })).steps[0]?.note).toBe('Refunded "Hydrate!".');
    expect(sent).toEqual([
      { query: { id: "red-1", broadcaster_id: "1001", reward_id: "rew-1" }, body: { status: "FULFILLED" } },
      { query: { id: "red-1", broadcaster_id: "1001", reward_id: "rew-1" }, body: { status: "CANCELED" } },
    ]);

    reply = answer(403, { message: "The ID in the Client-Id header must match the client ID used to create the custom reward." });
    expect((await run(redeemed, "twitch.reward-done", {})).failures[0]?.reason).toBe(
      "Only the app that made a reward can mark it. This reward was made on Twitch, so mark it in your reward queue on Twitch.",
    );
    reply = answer(404, { message: "None of the redemptions were found among the reward's UNFULFILLED redemptions." });
    expect((await run(redeemed, "twitch.reward-done", {})).failures[0]?.reason).toMatch(/^Already done or refunded/);
    expect((await run(raid, "twitch.reward-done", {})).failures[0]?.reason).toBe("Only a rule started by a channel point reward can mark it as done.");
  });
});
