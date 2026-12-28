/**
 * Polls and predictions (decision record 40: D-32, D-33, O-17, O-18) with the real Helix client
 * and sign-in against the fake Twitch, and their rule actions (S-17). Nothing reaches the network.
 */
import {
  type PlayerWidget,
  type Poll,
  type PollOnStream,
  type PollsState,
  type PredictionOnStream,
  type StreamEvent,
  type TwitchConnectionState,
  type TwitchFeature,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { ActionContext } from "../engine/index.js";
import type { TwitchNotification } from "../eventsub/index.js";
import { createHelixClient } from "../helix/index.js";
import { memoryOverlay } from "../overlay-fake/index.js";
import { silentLogger, type HttpRequest, type HttpResponse } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createTwitchHarness, endingEarly, type FakeUser } from "../twitch-fake/index.js";
import { POLLS_SUBSCRIPTIONS } from "./polls.js";
import { createPollActions, createPolls, pickOutcome, pollsArea, TEST_MS } from "./index.js";

const answer = (status: number, body?: unknown): HttpResponse => ({
  status,
  headers: { "ratelimit-remaining": "799" },
  body: body === undefined ? "" : JSON.stringify(body),
});
const widget = (type: string, props: Record<string, unknown> = {}): PlayerWidget => ({
  id: type,
  type,
  x: 0,
  y: 0,
  width: 690,
  height: 780,
  layer: 1,
  visible: true,
  props,
});

async function setup(options: { user?: Partial<FakeUser>; features?: TwitchFeature[]; widgets?: PlayerWidget[]; earlyTimers?: boolean } = {}) {
  const h = await createTwitchHarness();
  const streamer: FakeUser = { id: "1001", login: "comedymonkey", displayName: "comedymonkey", broadcasterType: "affiliate", ...options.user };
  await h.signIn(streamer, options.features ?? ["polls"]);
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  const settings = createSettings({ root: "/data/settings", clock: h.time.clock, logger: silentLogger, areas: [pollsArea], fs: createMemoryFileSystem() });
  await settings.open();
  let notify: (n: TwitchNotification) => void = () => undefined;
  const declared: string[] = [];
  let connection: TwitchConnectionState = { state: "off", since: 0, reason: null, active: [], skipped: [], lastEventAt: null };
  let tell: (s: TwitchConnectionState) => void = () => undefined;
  const eventSub = {
    declare: (d: { type: string; feature: TwitchFeature | null }) => (declared.push(`${d.type} ${d.feature}`), () => undefined),
    onNotification: (listener: (n: TwitchNotification) => void) => ((notify = listener), () => undefined),
    state: () => connection,
    subscribe: (listener: (s: TwitchConnectionState) => void) => ((tell = listener), () => undefined),
  };
  /** The live events drop, or come back. */
  const connect = async (on: boolean) => {
    connection = {
      ...connection,
      state: on ? "connected" : "reconnecting",
      active: on ? POLLS_SUBSCRIPTIONS.map(({ type, version }) => ({ type, version })) : [],
    };
    tell(connection);
    await h.time.advance(0);
  };
  const overlay = memoryOverlay(options.widgets ?? [widget("poll"), widget("prediction")]);
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  const replies: Record<string, (body: Record<string, unknown>) => HttpResponse> = {};
  for (const path of ["polls", "predictions"]) {
    for (const method of ["GET", "POST", "PATCH"]) {
      h.twitch.route(`${method} /helix/${path}`, (req: HttpRequest) => {
        const body = req.body ? (JSON.parse(String(req.body)) as Record<string, unknown>) : {};
        calls.push({ method: `${method} ${path}`, body });
        return replies[`${method} ${path}`]?.(body) ?? answer(200, { data: [] });
      });
    }
  }
  const polls = createPolls({
    helix,
    auth: h.auth,
    eventSub,
    settings,
    findWidget: (type) => overlay.find((w) => w.type === type)?.widget,
    clock: h.time.clock,
    schedule: options.earlyTimers ? endingEarly(h.time.schedule) : h.time.schedule,
    logger: silentLogger,
  });
  const states: PollsState[] = [];
  polls.subscribe((s) => states.push(s));
  polls.start();
  await h.time.advance(0);
  const now = () => h.time.clock.now().getTime();
  const shown = () => {
    const widgets = polls.withPolls(overlay.state()).layout.widgets;
    return {
      poll: widgets.find((w) => w.type === "poll")?.live?.poll as PollOnStream | undefined,
      prediction: widgets.find((w) => w.type === "prediction")?.live?.prediction as PredictionOnStream | undefined,
    };
  };
  /** What the overlay has: it is only given anything when it is told of a change. */
  let given = shown();
  polls.subscribe(() => (given = shown()));
  const event = (type: string, e: Record<string, unknown>): TwitchNotification => ({
    messageId: `n-${type}-${now()}`,
    subscriptionId: "s-1",
    type,
    version: "1",
    timestamp: now(),
    event: { broadcaster_user_id: "1001", broadcaster_user_login: "comedymonkey", broadcaster_user_name: "comedymonkey", ...e },
  });
  return {
    ...h,
    polls,
    settings,
    calls,
    replies,
    states,
    declared,
    shown,
    given: () => given,
    now,
    connect,
    notify: (n: TwitchNotification) => notify(n),
    event,
  };
}

const pollDraft = { question: "Where do we build next?", choices: ["The nether fortress", "A copper lighthouse"], seconds: 120, pointsPerVote: null };
const predictionDraft = { question: "Do we beat the wither first try?", outcomes: ["Yes, first try", "No chance"], seconds: 60 };

describe("polls (D-32, O-17)", () => {
  it("starts a poll on Twitch, follows its votes, shows the winner on stream for the widget's time, then hides it", async () => {
    const h = await setup({ widgets: [widget("poll", { winnerSeconds: 5 }), widget("prediction")] });
    expect(h.declared).toEqual([
      "channel.poll.begin polls",
      "channel.poll.progress polls",
      "channel.poll.end polls",
      "channel.prediction.begin polls",
      "channel.prediction.progress polls",
      "channel.prediction.lock polls",
      "channel.prediction.end polls",
    ]);
    // Becoming ready asks Twitch for the latest of each.
    expect(h.calls.map((c) => c.method)).toEqual(["GET polls", "GET predictions"]);
    expect(h.polls.state().ready).toEqual({ signedIn: true, permission: true, channel: "affiliate" });

    h.replies["POST polls"] = (b) =>
      answer(200, {
        data: [
          {
            id: "poll-1",
            title: b.title,
            choices: [
              { id: "c1", title: "The nether fortress", votes: 0, channel_points_votes: 0 },
              { id: "c2", title: "A copper lighthouse", votes: 0, channel_points_votes: 0 },
            ],
            status: "ACTIVE",
            duration: 120,
            started_at: new Date(h.now()).toISOString(),
            channel_points_voting_enabled: true,
            channel_points_per_vote: 100,
          },
        ],
      });
    expect(await h.polls.startPoll({ ...pollDraft, pointsPerVote: 100 })).toEqual({ ok: true, done: "Poll started on Twitch" });
    expect(h.calls.at(-1)).toEqual({
      method: "POST polls",
      body: {
        broadcaster_id: "1001",
        title: "Where do we build next?",
        choices: [{ title: "The nether fortress" }, { title: "A copper lighthouse" }],
        duration: 120,
        channel_points_voting_enabled: true,
        channel_points_per_vote: 100,
      },
    });
    expect(h.polls.state()).toMatchObject({
      poll: { id: "poll-1", status: "running", pointsPerVote: 100, startedHere: true },
      recentPolls: [{ question: "Where do we build next?" }],
    });
    expect(h.shown().poll).toMatchObject({ question: "Where do we build next?", phase: "live", choices: [{ votes: 0 }, { votes: 0 }] });
    // One at a time, once Twitch agrees that it still runs.
    h.replies["GET polls"] = () =>
      answer(200, {
        data: [
          {
            id: "poll-1",
            title: pollDraft.question,
            choices: [{ id: "c1" }, { id: "c2" }],
            status: "ACTIVE",
            duration: 120,
            started_at: new Date(h.now()).toISOString(),
          },
        ],
      });
    expect(await h.polls.startPoll(pollDraft)).toMatchObject({ ok: false, problem: "running" });

    h.notify(
      h.event("channel.poll.progress", {
        id: "poll-1",
        choices: [
          { id: "c1", votes: 58 },
          { id: "c2", votes: 39 },
        ],
      }),
    );
    expect(h.shown().poll?.choices.map((c) => c.votes)).toEqual([58, 39]);

    // Hidden on stream: still running on Twitch, not drawn.
    expect(h.polls.hideOnStream("poll", true)).toMatchObject({ ok: true });
    expect(h.shown().poll).toBeUndefined();
    expect(h.polls.state().hiddenOnStream.poll).toBe(true);
    h.polls.hideOnStream("poll", false);

    h.notify(
      h.event("channel.poll.end", {
        id: "poll-1",
        status: "completed",
        choices: [
          { id: "c1", votes: 60 },
          { id: "c2", votes: 40 },
        ],
      }),
    );
    expect(h.polls.state().poll).toMatchObject({ status: "ended", archived: false });
    expect(h.shown().poll).toMatchObject({ phase: "result", choices: [{ votes: 60 }, { votes: 40 }] });
    const before = h.states.length;
    await h.time.advance(5_000);
    // The widget's winner time is up: the overlay is told, and the poll is gone from it.
    expect(h.states.length).toBeGreaterThan(before);
    expect(h.shown().poll).toBeUndefined();
    // Saved for the next start, without the progress counts between saves mattering.
    expect(h.settings.get(pollsArea).poll).toMatchObject({ id: "poll-1", status: "ended" });
  });

  it("ends a poll, or takes it out of chat, and leaves a poll started on Twitch off stream when the widget says so", async () => {
    const h = await setup({ widgets: [widget("poll", { twitchToo: false })] });
    h.notify(
      h.event("channel.poll.begin", {
        id: "poll-2",
        title: "Best mob?",
        choices: [
          { id: "a", title: "Creeper" },
          { id: "b", title: "Axolotl" },
        ],
        ends_at: new Date(h.now() + 60_000).toISOString(),
      }),
    );
    expect(h.polls.state().poll).toMatchObject({ id: "poll-2", status: "running", startedHere: false });
    // "Polls started on Twitch too" off: a poll started on Twitch is not drawn.
    expect(h.shown().poll).toBeUndefined();

    expect(await h.polls.endPoll(true)).toEqual({ ok: true, done: "Poll ended and taken out of chat" });
    expect(h.calls.at(-1)).toEqual({ method: "PATCH polls", body: { broadcaster_id: "1001", id: "poll-2", status: "ARCHIVED" } });
    expect(h.polls.state().poll).toMatchObject({ status: "ended", archived: true });
    expect(await h.polls.endPoll(false)).toMatchObject({ ok: false, problem: "invalid" });
  });

  it("says why it cannot start: not signed in, no permission, not an Affiliate, a bad draft, or what Twitch refused", async () => {
    const plain = await setup({ user: { broadcasterType: "" } });
    expect(plain.polls.state().ready.channel).toBe("other");
    expect(await plain.polls.startPoll(pollDraft)).toMatchObject({ ok: false, problem: "not-affiliate" });

    const noPermission = await setup({ features: [] });
    expect(noPermission.polls.state().ready).toMatchObject({ signedIn: true, permission: false });
    expect(await noPermission.polls.startPrediction(predictionDraft)).toMatchObject({ ok: false, problem: "permission", feature: "polls" });
    // Without the permission it does not ask Twitch for anything.
    expect(noPermission.calls).toEqual([]);

    const h = await setup();
    expect(await h.polls.startPoll({ ...pollDraft, choices: ["Only one"] })).toMatchObject({ ok: false, problem: "invalid" });
    h.replies["POST polls"] = () => answer(400, { error: "Bad Request", status: 400, message: "The title contains a term blocked by AutoMod." });
    expect(await h.polls.startPoll(pollDraft)).toMatchObject({ ok: false, problem: "automod" });
    h.replies["POST polls"] = () => answer(403, { error: "Forbidden", status: 403, message: "The broadcaster is not a partner or affiliate." });
    expect(await h.polls.startPoll(pollDraft)).toMatchObject({ ok: false, problem: "not-affiliate" });
    h.replies["POST predictions"] = () => answer(400, { error: "Bad Request", status: 400, message: "Channel points are not enabled for this channel." });
    expect(await h.polls.startPrediction(predictionDraft)).toMatchObject({ ok: false, problem: "points-off" });
    // Nothing was kept from a refused start.
    expect(h.polls.state()).toMatchObject({ poll: null, prediction: null, recentPolls: [] });
  });
});

describe("polls from a backup or a set-up file (FIXC3-1)", () => {
  it("brings back the questions asked last, and neither starts nor ends a poll", async () => {
    const h = await setup();
    const poll: Poll = {
      id: "old",
      question: pollDraft.question,
      choices: pollDraft.choices.map((title, i) => ({ id: `c${i}`, title, votes: 0, pointsVotes: 0 })),
      status: "running",
      archived: false,
      pointsPerVote: null,
      startedAt: h.now(),
      endsAt: h.now() + 120_000,
      endedAt: null,
      startedHere: true,
    };
    await h.settings.set(pollsArea, { ...pollsArea.defaults, channel: "1001", poll, recentPolls: [pollDraft] });
    expect(h.settings.get(pollsArea).poll).toEqual(poll);
    const [backup] = await h.settings.backupNow();
    await h.settings.set(pollsArea, pollsArea.defaults);
    const told = h.states.length;
    await h.settings.restoreBackups([backup!]);
    expect(h.states.length).toBeGreaterThan(told);
    expect(h.states.at(-1)).toMatchObject({ poll: null, prediction: null, recentPolls: [{ question: pollDraft.question }] });
    expect(h.settings.get(pollsArea).poll).toBeNull();

    // With one running now, that one goes on.
    expect(await h.polls.startPoll({ ...pollDraft, question: "Which biome next?" })).toMatchObject({ ok: true });
    const running = h.polls.state().poll;
    expect(running).toMatchObject({ question: "Which biome next?", status: "running" });
    await h.settings.restoreBackups([backup!]);
    expect([h.settings.get(pollsArea).poll, h.polls.state().poll]).toEqual([running, running]);
  });
});

describe("predictions (D-33, O-18)", () => {
  async function started(widgets?: PlayerWidget[]) {
    const h = await setup(widgets ? { widgets } : {});
    h.replies["POST predictions"] = (b) =>
      answer(200, {
        data: [
          {
            id: "pred-1",
            title: b.title,
            outcomes: [
              { id: "o1", title: "Yes, first try", users: 0, channel_points: 0, color: "BLUE" },
              { id: "o2", title: "No chance", users: 0, channel_points: 0, color: "PINK" },
            ],
            prediction_window: 60,
            status: "ACTIVE",
            created_at: new Date(h.now()).toISOString(),
          },
        ],
      });
    expect(await h.polls.startPrediction(predictionDraft)).toEqual({ ok: true, done: "Prediction started on Twitch" });
    return h;
  }

  it("starts, locks and pays out, showing predicting, locked and the winner on stream", async () => {
    const h = await started();
    expect(h.calls.at(-1)).toEqual({
      method: "POST predictions",
      body: {
        broadcaster_id: "1001",
        title: "Do we beat the wither first try?",
        outcomes: [{ title: "Yes, first try" }, { title: "No chance" }],
        prediction_window: 60,
      },
    });
    expect(h.shown().prediction).toMatchObject({ phase: "open", winner: null });
    h.notify(
      h.event("channel.prediction.progress", {
        id: "pred-1",
        outcomes: [
          { id: "o1", users: 41, channel_points: 12_400 },
          { id: "o2", users: 27, channel_points: 6_900 },
        ],
      }),
    );
    expect(h.shown().prediction?.outcomes).toEqual([
      { title: "Yes, first try", points: 12_400, people: 41 },
      { title: "No chance", points: 6_900, people: 27 },
    ]);

    expect(await h.polls.lockPrediction()).toEqual({ ok: true, done: "Locked. Nobody can predict now." });
    expect(h.calls.at(-1)?.body).toEqual({ broadcaster_id: "1001", id: "pred-1", status: "LOCKED" });
    expect(h.shown().prediction?.phase).toBe("locked");

    expect(await h.polls.payOut("nope")).toMatchObject({ ok: false, problem: "invalid" });
    expect(await h.polls.payOut("o2")).toEqual({ ok: true, done: "Paid out. 27 people shared 19,300 points." });
    expect(h.calls.at(-1)?.body).toEqual({ broadcaster_id: "1001", id: "pred-1", status: "RESOLVED", winning_outcome_id: "o2" });
    expect(h.shown().prediction).toMatchObject({ phase: "result", winner: 1 });
    // Twitch's end event later names the biggest win.
    h.notify(
      h.event("channel.prediction.end", {
        id: "pred-1",
        status: "resolved",
        winning_outcome_id: "o2",
        outcomes: [{ id: "o1" }, { id: "o2", top_predictors: [{ user_name: "Kim", channel_points_won: 9_000 }] }],
      }),
    );
    expect(h.polls.state().prediction).toMatchObject({ status: "paid", biggestWin: { name: "Kim", points: 9_000 } });
    await h.time.advance(10_000);
    expect(h.shown().prediction).toBeUndefined();
  });

  it("cancels with everyone's points back, saying so on stream unless the widget hides it", async () => {
    const say = await started();
    expect(await say.polls.cancelPrediction()).toEqual({ ok: true, done: "Cancelled. Everyone got their points back." });
    expect(say.calls.at(-1)?.body).toEqual({ broadcaster_id: "1001", id: "pred-1", status: "CANCELED" });
    expect(say.shown().prediction?.phase).toBe("cancelled");

    const hide = await started([widget("prediction", { whenCancelled: "hide" })]);
    await hide.polls.cancelPrediction();
    expect(hide.shown().prediction).toBeUndefined();
  });
});

describe("polls and predictions Twitch changed while nothing was listening", () => {
  const iso = (ms: number) => new Date(ms).toISOString();
  const choices = [
    { id: "a", title: "Creeper", votes: 3 },
    { id: "b", title: "Axolotl", votes: 5 },
  ];
  const outcomes = [
    { id: "o1", title: "Yes" },
    { id: "o2", title: "No" },
  ];
  const pollBegin = (h: Awaited<ReturnType<typeof setup>>, id = "poll-5") =>
    h.event("channel.poll.begin", { id, title: "Best mob?", choices, started_at: iso(h.now()), ends_at: iso(h.now() + 60_000) });
  const predictionBegin = (h: Awaited<ReturnType<typeof setup>>) =>
    h.event("channel.prediction.begin", { id: "pred-5", title: "Win?", outcomes, started_at: iso(h.now()), locks_at: iso(h.now() + 60_000) });

  it("reads both again after a reconnect, so a missed end leaves the overlay, and asks before refusing a new prediction", async () => {
    const h = await setup();
    await h.connect(true);
    h.notify(pollBegin(h));
    h.notify(predictionBegin(h));
    expect(h.shown()).toMatchObject({ poll: { phase: "live" }, prediction: { phase: "open" } });
    await h.connect(false);
    const ended = h.now() + 60_000;
    await h.time.advance(2 * 60 * 60_000);
    h.replies["GET polls"] = () =>
      answer(200, {
        data: [{ id: "poll-5", title: "Best mob?", choices, status: "COMPLETED", duration: 60, started_at: iso(ended - 60_000), ended_at: iso(ended) }],
      });
    h.replies["GET predictions"] = () =>
      answer(200, {
        data: [{ id: "pred-5", title: "Win?", outcomes, status: "RESOLVED", winning_outcome_id: "o1", created_at: iso(ended - 60_000), ended_at: iso(ended) }],
      });
    await h.connect(true);
    expect(h.polls.state()).toMatchObject({ poll: { status: "ended" }, prediction: { status: "paid" } });
    expect(h.shown()).toEqual({ poll: undefined, prediction: undefined });

    // Missed again, with nothing reconnecting: starting one asks Twitch first.
    h.notify(h.event("channel.prediction.begin", { id: "pred-6", title: "Again?", outcomes, started_at: iso(h.now()), locks_at: iso(h.now() + 60_000) }));
    h.replies["GET predictions"] = () =>
      answer(200, { data: [{ id: "pred-6", title: "Again?", outcomes, status: "CANCELED", created_at: iso(h.now()), ended_at: iso(h.now()) }] });
    expect(await h.polls.startPrediction(predictionDraft)).toMatchObject({ ok: true });
  });

  it("leaves an ended one ended when progress, a lock or a begin arrives late", async () => {
    const h = await setup();
    h.notify(pollBegin(h));
    h.notify(h.event("channel.poll.end", { id: "poll-5", status: "completed", choices }));
    h.notify(h.event("channel.poll.progress", { id: "poll-5", choices }));
    expect(h.polls.state().poll).toMatchObject({ status: "ended" });
    h.notify(predictionBegin(h));
    h.notify(h.event("channel.prediction.end", { id: "pred-5", status: "resolved", winning_outcome_id: "o1", outcomes }));
    h.notify(h.event("channel.prediction.lock", { id: "pred-5", outcomes }));
    expect(h.polls.state().prediction).toMatchObject({ status: "paid" });
    // The end of one never heard of, then its begin.
    h.notify(h.event("channel.poll.end", { id: "poll-6", status: "completed", choices }));
    h.notify(pollBegin(h, "poll-6"));
    expect(h.polls.state().poll).toMatchObject({ id: "poll-6", status: "ended" });
  });

  it("does not show the result of a poll that ended long before it was read", async () => {
    const h = await setup();
    h.replies["GET polls"] = () =>
      answer(200, {
        data: [
          { id: "old", title: "Last year", choices, status: "COMPLETED", duration: 60, started_at: "2026-01-02T10:00:00Z", ended_at: "2026-01-02T10:01:00Z" },
        ],
      });
    await h.connect(true);
    expect(h.polls.state().poll).toMatchObject({ id: "old", status: "ended" });
    expect(h.shown().poll).toBeUndefined();
  });

  it("keeps nothing of the old channel when another one signs in, and shows nothing while signed out", async () => {
    const h = await setup();
    h.notify(pollBegin(h));
    h.notify(predictionBegin(h));
    h.calls.length = 0;
    await h.signIn({ id: "2002", login: "other", displayName: "Other", broadcasterType: "affiliate" }, ["polls"], undefined, true);
    await h.time.advance(0);
    expect(h.polls.state()).toMatchObject({ poll: null, prediction: null });
    expect(h.shown()).toEqual({ poll: undefined, prediction: undefined });
    expect(h.calls.map((c) => c.method)).toEqual(["GET polls", "GET predictions"]);
    expect(await h.polls.startPrediction(predictionDraft)).toMatchObject({ ok: true });
    expect(h.calls.at(-1)?.body).toMatchObject({ broadcaster_id: "2002" });
    expect(h.settings.get(pollsArea)).toMatchObject({ channel: "2002", poll: null });

    await h.auth.signOut("broadcaster");
    expect(h.shown().prediction).toBeUndefined();
  });
});

describe("a timer that ends a millisecond before the clock says so (POLL-EARLY-TIMER)", () => {
  it("still takes the winner of a poll, and of a prediction, off the overlay", async () => {
    const h = await setup({ earlyTimers: true, widgets: [widget("poll", { winnerSeconds: 5 }), widget("prediction", { winnerSeconds: 5 })] });
    const at = () => new Date(h.now()).toISOString();
    h.notify(
      h.event("channel.poll.end", {
        id: "p1",
        title: "Which?",
        choices: [
          { id: "a", title: "A", votes: 3 },
          { id: "b", title: "B", votes: 1 },
        ],
        status: "completed",
        started_at: new Date(h.now() - 60_000).toISOString(),
        ended_at: at(),
      }),
    );
    h.notify(
      h.event("channel.prediction.end", {
        id: "p2",
        title: "Will it?",
        outcomes: [
          { id: "a", title: "A", users: 2, channel_points: 20 },
          { id: "b", title: "B", users: 1, channel_points: 10 },
        ],
        status: "resolved",
        winning_outcome_id: "a",
        started_at: new Date(h.now() - 60_000).toISOString(),
        ended_at: at(),
      }),
    );
    expect(h.given()).toMatchObject({ poll: { phase: "result" }, prediction: { phase: "result" } });
    await h.time.advance(4_990);
    expect(h.given()).toMatchObject({ poll: { phase: "result" }, prediction: { phase: "result" } });
    await h.time.advance(60_000);
    expect(h.given()).toEqual({ poll: undefined, prediction: undefined });
  });

  it("still shows a sample's result, and takes the sample off", async () => {
    const h = await setup({ earlyTimers: true });
    h.polls.test("poll");
    await h.time.advance(TEST_MS - 5_000);
    expect(h.given().poll).toMatchObject({ test: true, phase: "result" });
    await h.time.advance(60_000);
    expect(h.given().poll).toBeUndefined();
  });
});

describe("Test in OBS (S-O17)", () => {
  it("shows a sample for 20 seconds, its result for the last 8, and never over a real one", async () => {
    const h = await setup();
    expect(h.polls.test("poll")).toEqual({ ok: true, done: "A sample poll is showing on your overlay for 20 seconds" });
    expect(h.shown().poll).toMatchObject({ test: true, phase: "live" });
    await h.time.advance(TEST_MS - 8_000);
    expect(h.shown().poll?.phase).toBe("result");
    await h.time.advance(8_000);
    expect(h.shown().poll).toBeUndefined();

    h.notify(
      h.event("channel.prediction.begin", {
        id: "p9",
        title: "Real one",
        outcomes: [
          { id: "a", title: "A" },
          { id: "b", title: "B" },
        ],
        locks_at: new Date(h.now() + 60_000).toISOString(),
      }),
    );
    expect(h.polls.test("prediction").ok).toBe(true);
    expect(h.shown().prediction).toMatchObject({ question: "Real one" });
    expect(h.shown().prediction?.test).toBeUndefined();
  });
});

describe("poll and prediction actions (S-17, S-22)", () => {
  const ctx = (test: boolean, args = ""): ActionContext & { notes: string[] } => {
    const notes: string[] = [];
    return {
      runId: "r1",
      event: { id: "e1", type: "chat.command", source: "twitch", timestamp: 0, payload: {} } as unknown as StreamEvent,
      rule: { id: "rule-1", name: "Polls" },
      test,
      signal: new AbortController().signal,
      runSignal: new AbortController().signal,
      variables: { args },
      render: (t: string) => t.replace("{args}", args),
      sleep: () => Promise.resolve(true),
      sleepWith: () => Promise.resolve(true),
      now: () => 0,
      logger: silentLogger,
      chain: [],
      note: (t: string) => void notes.push(t),
      notes,
    } as unknown as ActionContext & { notes: string[] };
  };

  it("picks the winner by place or by what the command said", () => {
    const p = { outcomes: [{ title: "Yes, first try" }, { title: "No chance" }, { title: "Not today" }] } as never;
    expect(pickOutcome(p, 2, "")).toBe(1);
    expect(pickOutcome(p, 4, "")).toBeNull();
    expect(pickOutcome(p, "args", "3")).toBe(2);
    expect(pickOutcome(p, "args", "  no CHANCE ")).toBe(1);
    expect(pickOutcome(p, "args", "yes")).toBe(0);
    // "no" starts two outcomes' words: not a winner.
    expect(pickOutcome(p, "args", "no")).toBeNull();
    expect(pickOutcome(p, "args", "")).toBeNull();
  });

  it("runs the steps on Twitch, changes nothing in a test run, and fails with Twitch's reason", async () => {
    const h = await setup();
    const actions = new Map(createPollActions(h.polls).map((a) => [a.name, a]));
    expect([...actions.keys()]).toEqual([
      "twitch.poll.start",
      "twitch.poll.end",
      "twitch.prediction.start",
      "twitch.prediction.lock",
      "twitch.prediction.resolve",
    ]);
    const start = actions.get("twitch.poll.start")!;
    const params = start.parse({ question: "Next build: {args}?", choices: ["Yes", "No"], seconds: 60 });
    expect(() => start.parse({ question: "Q", choices: ["A", "B"], seconds: 60, pointsPerVote: 0 })).toThrow();

    const test = ctx(true, "a lighthouse");
    await start.run(params, test);
    expect(test.notes.join(" ")).toMatch(/^Test run: would/);
    expect(h.calls.filter((c) => c.method === "POST polls")).toEqual([]);

    await start.run(params, ctx(false, "a lighthouse"));
    expect(h.calls.at(-1)).toMatchObject({ method: "POST polls", body: { title: "Next build: a lighthouse?", duration: 60 } });

    const resolve = actions.get("twitch.prediction.resolve")!;
    await expect(resolve.run(resolve.parse({ do: "pay-out", winner: "args" }), ctx(false, "2"))).rejects.toThrow(/no prediction/i);
  });
});
