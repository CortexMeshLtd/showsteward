/**
 * Polls and predictions (decision record 40: D-32, D-33, O-17, O-18): why one can't start, events missed or late, another
 * channel and an early timer. The real Helix client and sign-in run against the fake Twitch. The rest is in tests/features/viewers.
 */
import {
  type PlayerWidget,
  type Poll,
  type PollOnStream,
  type PollsState,
  type PredictionOnStream,
  type TwitchConnectionState,
  type TwitchFeature,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { TwitchNotification } from "../eventsub/index.js";
import { createHelixClient } from "../helix/index.js";
import { memoryOverlay } from "../overlay-fake/index.js";
import { silentLogger, type HttpRequest, type HttpResponse } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import { createTwitchHarness, endingEarly, type FakeUser } from "../twitch-fake/index.js";
import { POLLS_SUBSCRIPTIONS } from "./polls.js";
import { createPollActions, createPolls, pickOutcome, pollsArea } from "./index.js";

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

type Replies = Record<string, (body: Record<string, unknown>) => HttpResponse>;

/** `fs`: what an earlier run of ShowSteward left. `replies`: Twitch's answers from the start. */
interface SetupOptions {
  user?: Partial<FakeUser>;
  features?: TwitchFeature[];
  widgets?: PlayerWidget[];
  earlyTimers?: boolean;
  fs?: MemoryFileSystem;
  replies?: Replies;
}

async function setup(options: SetupOptions = {}) {
  const fs = options.fs ?? createMemoryFileSystem();
  const h = await createTwitchHarness();
  const streamer: FakeUser = { id: "1001", login: "comedymonkey", displayName: "comedymonkey", broadcasterType: "affiliate", ...options.user };
  await h.signIn(streamer, options.features ?? ["polls"]);
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  const settings = createSettings({ root: "/data/settings", clock: h.time.clock, logger: silentLogger, areas: [pollsArea], fs });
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
  const replies: Replies = { ...options.replies };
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
    fs,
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
});

describe("what is on stream", () => {
  const outcomes = [
    { id: "o1", title: "Yes" },
    { id: "o2", title: "No" },
  ];
  const at = (h: Awaited<ReturnType<typeof setup>>, ms: number) => new Date(h.now() + ms).toISOString();

  it("a poll and a prediction kept off stream stay off after a restart, and the next poll shows", async () => {
    const first = await setup();
    const poll = { id: "poll-7", title: "Which boss first?", choices: [{ id: "c1", title: "The wither" }], ends_at: at(first, 600_000) };
    first.notify(first.event("channel.poll.begin", poll));
    first.notify(first.event("channel.prediction.begin", { id: "pred-1", title: "Win?", outcomes, locks_at: at(first, 60_000) }));
    first.polls.hideOnStream("poll", true);
    first.polls.hideOnStream("prediction", true);
    await first.settings.flush();
    const begun = { status: "ACTIVE", started_at: at(first, 0), created_at: at(first, 0) };
    const again = await setup({
      fs: first.fs,
      replies: {
        "GET polls": () => answer(200, { data: [{ ...poll, ...begun, duration: 600 }] }),
        "GET predictions": () => answer(200, { data: [{ id: "pred-1", title: "Win?", outcomes, ...begun, prediction_window: 60 }] }),
      },
    });
    expect(again.polls.state()).toMatchObject({ poll: { id: "poll-7" }, prediction: { id: "pred-1" } });
    expect(again.shown()).toEqual({ poll: undefined, prediction: undefined });
    again.notify(again.event("channel.poll.begin", { ...poll, id: "poll-8", title: "And after that?" }));
    expect(again.shown().poll).toMatchObject({ question: "And after that?" });
  });

  it("a sample never shows over a real prediction, and a cancelled one goes at once when the widget says so", async () => {
    const h = await setup({ widgets: [widget("prediction", { whenCancelled: "hide" })] });
    h.notify(h.event("channel.prediction.begin", { id: "p9", title: "Real one", outcomes, locks_at: at(h, 60_000) }));
    h.polls.test("prediction");
    expect(h.shown().prediction).toMatchObject({ question: "Real one" });
    h.notify(h.event("channel.prediction.end", { id: "p9", title: "Real one", outcomes, status: "canceled", ended_at: at(h, 0) }));
    expect(h.shown().prediction).toBeUndefined();
  });
});

describe("steps in rules", () => {
  it("pay out the place that was chosen, and nobody for one that isn't there", () => {
    const prediction = { outcomes: [{ title: "Yes" }, { title: "No" }, { title: "Not today" }] } as never;
    expect([1, 2, 4].map((place) => pickOutcome(prediction, place, ""))).toEqual([0, 1, null]);
  });

  it("ask a poll's question with what was typed", async () => {
    const h = await setup();
    const start = createPollActions(h.polls).find((a) => a.name === "twitch.poll.start")!;
    const context = { test: false, render: (text: string) => text.replace("{args}", "a lighthouse"), note: () => undefined } as never;
    await start.run(start.parse({ question: "Next build: {args}?", choices: ["Yes", "No"], seconds: 60 }), context);
    expect(h.calls.at(-1)?.body).toMatchObject({ title: "Next build: a lighthouse?" });
  });
});
