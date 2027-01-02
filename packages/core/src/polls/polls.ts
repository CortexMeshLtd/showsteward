/**
 * Twitch polls and predictions (decision record 40; mock-ups D-32, D-33, O-17, O-18, S-O17, S-17).
 *
 * - Starts, ends, locks, pays out and cancels through Helix with the channel account's sign-in
 *   (feature "polls": channel:manage:polls and channel:manage:predictions), and follows Twitch's
 *   channel.poll.* and channel.prediction.* events, so ones started on Twitch's site or by a rule
 *   show too. Twitch runs one of each at a time.
 * - Keeps the poll and prediction running now, or the last of each, and the last ten questions of
 *   each (`polls` settings area), so the card shows the result after a restart and "Recent
 *   questions" survives. On sign-in, and each time the live events start again after a gap, it asks
 *   Twitch for the latest of each (Get Polls, Get Predictions), in case one started or ended
 *   meanwhile. A poll or prediction that has ended stays ended whatever arrives late, and they are
 *   kept with their channel: another channel signing in starts with none.
 * - On stream (withPolls): the Poll widget shows the running poll with live counts, then the
 *   result for its "Show the winner for" time, then hides; the Prediction widget shows open,
 *   locked, then the winner (or "Cancelled, points returned") for its time. A poll Twitch's
 *   moderation removes, or one taken out of chat, hides at once. "Hide it on stream" hides the one
 *   running until the next starts. "Test in OBS" shows a sample for 20 seconds, never over a real one.
 *
 * Nothing here throws to a caller: every action answers with what happened (PollsResult).
 */
import {
  checkPollDraft,
  checkPredictionDraft,
  parsePollWidgetSettings,
  parsePredictionWidgetSettings,
  POLL_LIMITS,
  POLL_WIDGET,
  POLL_WIDGET_DEFAULTS,
  PREDICTION_LIMITS,
  PREDICTION_WIDGET,
  PREDICTION_WIDGET_DEFAULTS,
  paidOutWords,
  pollDraftSchema,
  pollSchema,
  predictionDraftSchema,
  predictionSchema,
  withLive,
  type PlayerState,
  type PlayerWidget,
  type Poll,
  type PollDraft,
  type PollOnStream,
  type PollProblem,
  type PollsResult,
  type PollsState,
  type Prediction,
  type PredictionDraft,
  type PredictionOnStream,
  type TwitchFeature,
} from "@showsteward/protocol";
import { onListening, type EventSub, type SubscriptionDeclaration, type TwitchNotification } from "../eventsub/index.js";
import { TwitchApiError, UNSURE_MESSAGE, type HelixClient } from "../helix/index.js";
import { scheduleAt, type Clock, type Logger, type Schedule } from "../ports/index.js";
import { defineArea, type Settings } from "../settings/index.js";
import type { TwitchAuth } from "../twitch-auth/index.js";
import { readPoll, readPrediction } from "./shapes.js";

const channel = (id: string): Record<string, string> => ({ broadcaster_user_id: id });
const POLL_SCOPES = ["channel:read:polls", "channel:manage:polls"];
const PREDICTION_SCOPES = ["channel:read:predictions", "channel:manage:predictions"];

/** Twitch's poll and prediction events (version 1), with the "polls" feature (or the read scopes). */
export const POLLS_SUBSCRIPTIONS: readonly SubscriptionDeclaration[] = [
  { type: "channel.poll.begin", version: "1", condition: channel, feature: "polls", scopes: POLL_SCOPES },
  { type: "channel.poll.progress", version: "1", condition: channel, feature: "polls", scopes: POLL_SCOPES },
  { type: "channel.poll.end", version: "1", condition: channel, feature: "polls", scopes: POLL_SCOPES },
  { type: "channel.prediction.begin", version: "1", condition: channel, feature: "polls", scopes: PREDICTION_SCOPES },
  { type: "channel.prediction.progress", version: "1", condition: channel, feature: "polls", scopes: PREDICTION_SCOPES },
  { type: "channel.prediction.lock", version: "1", condition: channel, feature: "polls", scopes: PREDICTION_SCOPES },
  { type: "channel.prediction.end", version: "1", condition: channel, feature: "polls", scopes: PREDICTION_SCOPES },
];

// ---------------------------------------------------------------- the saved part

export interface PollsSaved {
  /** The channel the poll and prediction ran on; null before this was kept. */
  readonly channel: string | null;
  readonly poll: Poll | null;
  readonly prediction: Prediction | null;
  /** The ids hidden on stream: what is running on Twitch is still running after a restart, and stays hidden. */
  readonly hidden: { readonly poll: string | null; readonly prediction: string | null };
  readonly recentPolls: readonly PollDraft[];
  readonly recentPredictions: readonly PredictionDraft[];
}

const EMPTY: PollsSaved = {
  channel: null,
  poll: null,
  prediction: null,
  hidden: { poll: null, prediction: null },
  recentPolls: [],
  recentPredictions: [],
};

/** Checks the saved document; anything it cannot use is dropped rather than refusing the file. */
export function parsePollsSaved(data: unknown): PollsSaved {
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("must be an object");
  const d = data as Record<string, unknown>;
  const poll = pollSchema.safeParse(d.poll);
  const prediction = predictionSchema.safeParse(d.prediction);
  const list = <T>(raw: unknown, check: (v: unknown) => { success: boolean; data?: T }, max: number): T[] =>
    Array.isArray(raw)
      ? raw
          .map(check)
          .filter((r) => r.success)
          .map((r) => r.data as T)
          .slice(0, max)
      : [];
  const hidden = (typeof d.hidden === "object" && d.hidden !== null ? d.hidden : {}) as Record<string, unknown>;
  // Only of the one kept beside it: another's id would mean nothing.
  const hiddenOf = (kept: { id: string } | undefined, raw: unknown): string | null => (kept && raw === kept.id ? kept.id : null);
  return {
    channel: typeof d.channel === "string" && d.channel !== "" && d.channel.length <= 64 ? d.channel : null,
    poll: poll.success ? poll.data : null,
    prediction: prediction.success ? prediction.data : null,
    hidden: { poll: hiddenOf(poll.data, hidden.poll), prediction: hiddenOf(prediction.data, hidden.prediction) },
    recentPolls: list<PollDraft>(d.recentPolls, (v) => pollDraftSchema.safeParse(v), POLL_LIMITS.recent),
    recentPredictions: list<PredictionDraft>(d.recentPredictions, (v) => predictionDraftSchema.safeParse(v), PREDICTION_LIMITS.recent),
  };
}

export const pollsArea = defineArea<PollsSaved>({
  name: "polls",
  version: 1,
  defaults: EMPTY,
  parse: parsePollsSaved,
  forExport: (saved) => ({ ...saved, prediction: saved.prediction && { ...saved.prediction, biggestWin: null } }),
  keepRunning: (next, { channel, poll, prediction, hidden }) => ({ ...next, channel, poll, prediction, hidden }),
});

// ---------------------------------------------------------------- words for problems

const NOT_SIGNED_IN = "Connect Twitch first: there is no channel signed in.";

export const refused = (problem: PollProblem, reason: string, feature: TwitchFeature | null = null): PollsResult => ({ ok: false, reason, problem, feature });

/**
 * What a Twitch refusal means for the card (D-32, D-33 "If it can't start"). Twitch's own message
 * (`detail`) is only matched for its kind, never shown.
 */
export function pollProblem(err: unknown, what: "poll" | "prediction", action: string): PollsResult {
  const again = what === "poll" ? "press Start poll again" : "press Start prediction again";
  if (!(err instanceof TwitchApiError)) return refused("twitch", UNSURE_MESSAGE);
  switch (err.code) {
    case "not-signed-in":
      return refused("not-signed-in", NOT_SIGNED_IN);
    case "missing-permission":
      return refused("permission", "ShowSteward does not have Twitch's permission to run polls and predictions yet. Choose Allow it on Twitch.", "polls");
    case "rate-limited":
      return refused("twitch", `Couldn't ${action}: Twitch asked ShowSteward to slow down. Try again in a moment.`);
    case "twitch-unavailable":
      return refused("twitch", err.unsure ? UNSURE_MESSAGE : `Couldn't ${action}: Twitch could not be reached. Nothing changed yet. Try again.`);
    case "request-failed":
      break;
  }
  const detail = err.detail ?? "";
  if (err.status === 403) return refused("not-affiliate", "Twitch only lets Affiliates and Partners run polls and predictions.");
  if (/automod|inappropriate|not allowed|blocked|terms/i.test(detail))
    return refused(
      "automod",
      `Twitch's AutoMod didn't allow the question or ${what === "poll" ? "one of the choices" : "one of the outcomes"}. Change it and ${again}.`,
    );
  if (/channel points/i.test(detail)) return refused("points-off", "Channel points are off on your channel.");
  if (/active|already|in progress|currently|one at a time/i.test(detail)) return refused("running", `Twitch runs one ${what} at a time.`);
  if (err.status === 404) return refused("invalid", `Couldn't ${action}: Twitch no longer has that ${what}.`);
  if (err.status === 400) return refused("invalid", `Twitch didn't accept the ${what}. Check the words and the time, then ${again}.`);
  return refused("twitch", `Couldn't ${action}: Twitch would not do that. Try again.`);
}

// ---------------------------------------------------------------- the module

export interface PollsDeps {
  helix: Pick<HelixClient, "request">;
  auth: Pick<TwitchAuth, "state" | "subscribe">;
  eventSub: Pick<EventSub, "declare" | "onNotification" | "state" | "subscribe">;
  /** Must be open, with `pollsArea` registered, before start(). */
  settings: Settings;
  /** The overlay layout, for the widgets' own settings (winner time, "Polls started on Twitch too"). */
  /** A widget's settings (how long a result stays), from the layout showing, else another that has it. */
  findWidget: (type: string) => PlayerWidget | undefined;
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
}

export type PollsTestKind = "poll" | "prediction";

export interface Polls {
  /** Follows Twitch's events and the sign-in. Returns a function that stops it. */
  start(): () => void;
  state(): PollsState;
  /** Called after every change of state() and of what shows on stream. */
  subscribe(listener: (state: PollsState) => void): () => void;
  /** The overlay state with the poll and prediction to show put into their widgets' props. */
  withPolls(state: PlayerState): PlayerState;
  startPoll(draft: PollDraft): Promise<PollsResult>;
  endPoll(removeFromChat: boolean): Promise<PollsResult>;
  hideOnStream(kind: "poll" | "prediction", hidden: boolean): PollsResult;
  startPrediction(draft: PredictionDraft): Promise<PollsResult>;
  lockPrediction(): Promise<PollsResult>;
  payOut(outcomeId: string): Promise<PollsResult>;
  cancelPrediction(): Promise<PollsResult>;
  /** "Test in OBS": a sample for TEST_MS on the overlay. */
  test(kind: PollsTestKind): PollsResult;
  /** Asks Twitch for the latest poll and prediction. Never throws. */
  refresh(): Promise<void>;
}

/** "Test in OBS" (S-O17): how long the sample shows, and how much of it is the result. */
export const TEST_MS = 20_000;
const TEST_RESULT_MS = 8_000;

/** S-O17's sample poll and O-18's sample prediction. */
export function samplePoll(now: number, phase: PollOnStream["phase"]): PollOnStream {
  return {
    id: "test-poll",
    question: "Where do we build next?",
    choices: [
      { title: "The nether fortress", votes: 58 },
      { title: "A copper lighthouse", votes: 39 },
      { title: "An underwater dome", votes: 29 },
    ],
    endsAt: now + 72_000,
    phase,
    test: true,
  };
}

export function samplePrediction(now: number, phase: PredictionOnStream["phase"]): PredictionOnStream {
  return {
    id: "test-prediction",
    question: "Do we beat the wither first try?",
    outcomes: [
      { title: "Yes, first try", points: 12_400, people: 41 },
      { title: "No chance", points: 6_900, people: 27 },
    ],
    locksAt: now + 48_000,
    phase,
    winner: phase === "result" ? 0 : null,
    test: true,
  };
}

/** Ended polls and predictions remembered, so a late event cannot start one again. */
const MAX_OVER = 50;

function remember<T extends { question: string }>(list: readonly T[], item: T, max: number): T[] {
  const key = item.question.toLowerCase();
  return [item, ...list.filter((x) => x.question.toLowerCase() !== key)].slice(0, max);
}

export function createPolls(deps: PollsDeps): Polls {
  const log = deps.logger.child("polls");
  const listeners = new Set<(state: PollsState) => void>();
  const now = (): number => deps.clock.now().getTime();
  /** Ids started from ShowSteward this session. */
  const ours = new Set<string>();
  /** The live poll and prediction, kept in memory between saves (progress events are not saved). */
  let poll: Poll | null = null;
  let prediction: Prediction | null = null;
  /** The channel they ran on. */
  let owner: string | null = null;
  /** Ids of polls and predictions that have ended: a late progress or lock does not start them again. */
  const over = new Set<string>();
  let loaded = false;
  /** Until when a finished one shows its result on stream (set when ShowSteward sees it finish). */
  let pollResultUntil = 0;
  let predictionResultUntil = 0;
  const hidden = { poll: null as string | null, prediction: null as string | null };
  const tests: { poll: number; prediction: number; started: { poll: number; prediction: number } } = {
    poll: 0,
    prediction: 0,
    started: { poll: 0, prediction: 0 },
  };
  const timers = new Map<string, () => void>();

  const saved = (): PollsSaved => deps.settings.get(pollsArea);
  const load = (): void => {
    if (loaded) return;
    loaded = true;
    const s = saved();
    poll = s.poll;
    prediction = s.prediction;
    owner = s.channel;
    hidden.poll = s.hidden.poll;
    hidden.prediction = s.hidden.prediction;
    if (poll && !pollRuns()) over.add(poll.id);
    if (prediction && !predictionRuns()) over.add(prediction.id);
  };

  const pollRuns = (): boolean => poll?.status === "running";
  const predictionRuns = (): boolean => prediction?.status === "open" || prediction?.status === "locked";

  function ended(id: string): void {
    if (!id) return;
    over.delete(id);
    over.add(id);
    if (over.size > MAX_OVER) over.delete(over.keys().next().value!);
  }

  /** The channel signed in, also while its sign-in needs renewing; null when signed out. */
  const account = (): string | null => {
    const s = deps.auth.state();
    return s.available && s.broadcaster.status !== "signed-out" ? (s.broadcaster.account?.userId ?? null) : null;
  };

  /** Whether the poll and prediction are the signed-in channel's: nothing shows once it signs out. Ones saved before the channel was kept count as its own. */
  const isMine = (): boolean => owner === null || owner === account();

  /** Another channel has signed in: nothing of the last one's stays. */
  function claim(): void {
    load();
    const id = account();
    if (id === null || id === owner) return;
    if (owner !== null) {
      poll = null;
      prediction = null;
      pollResultUntil = 0;
      predictionResultUntil = 0;
      hidden.poll = null;
      hidden.prediction = null;
      over.clear();
    }
    owner = id;
    save({});
  }

  function ready(): PollsState["ready"] {
    const s = deps.auth.state();
    const b = s.broadcaster;
    const signedIn = s.available && b.status === "signed-in" && b.account !== null;
    const type = b.broadcasterType;
    return {
      signedIn,
      permission: signedIn && b.granted.includes("polls"),
      channel: !signedIn || type === null || type === undefined ? null : type === "" ? "other" : type,
    };
  }

  function state(): PollsState {
    load();
    const s = saved();
    const mine = isMine();
    return {
      poll: mine ? poll : null,
      prediction: mine ? prediction : null,
      recentPolls: [...s.recentPolls],
      recentPredictions: [...s.recentPredictions],
      ready: ready(),
      hiddenOnStream: { poll: poll !== null && hidden.poll === poll.id, prediction: prediction !== null && hidden.prediction === prediction.id },
    };
  }

  function notify(): void {
    const next = state();
    for (const listener of [...listeners]) {
      try {
        listener(next);
      } catch (err) {
        log.error("a polls listener failed", { error: err });
      }
    }
  }

  /** Calls notify again when `at` comes, so the overlay drops a result or a test. */
  function wakeAt(key: string, at: number): void {
    timers.get(key)?.();
    if (at <= now()) return;
    timers.set(
      key,
      scheduleAt(deps.schedule, now, at, () => {
        timers.delete(key);
        notify();
      }),
    );
  }

  const save = (patch: Partial<PollsSaved>): void => {
    void deps.settings
      .set(pollsArea, { ...saved(), channel: owner, poll, prediction, hidden: { ...hidden }, ...patch })
      .catch((err: unknown) => log.warn("could not save polls", { error: err }));
  };

  const winnerMs = (type: string): number => {
    const w = deps.findWidget(type);
    if (type === POLL_WIDGET) {
      const p = w ? parsePollWidgetSettings(w.props) : null;
      return (p?.ok ? p.value.winnerSeconds : POLL_WIDGET_DEFAULTS.winnerSeconds) * 1000;
    }
    const p = w ? parsePredictionWidgetSettings(w.props) : null;
    return (p?.ok ? p.value.winnerSeconds : PREDICTION_WIDGET_DEFAULTS.winnerSeconds) * 1000;
  };

  /** When a finished one's result started showing: now for one seen to end, or when it ended for one only read about. */
  const resultFrom = (endedAt: number | null, read: boolean): number => (read && endedAt !== null ? Math.min(endedAt, now()) : now());

  /** A new poll from Twitch or from here. `persist`: also write it (not for progress). `read`: from asking Twitch, so it may have ended long ago. */
  function setPoll(next: Poll, persist: boolean, read = false): void {
    const was = poll;
    const finished = next.status === "ended" && (was?.id !== next.id || was.status === "running");
    poll = next;
    if (next.status !== "running") ended(next.id);
    if (finished && !next.archived) {
      pollResultUntil = resultFrom(next.endedAt, read) + winnerMs(POLL_WIDGET);
      wakeAt("poll-result", pollResultUntil);
    } else if (next.status !== "ended" || next.archived) {
      // Running again (a new one), removed by Twitch's moderation, or taken out of chat: no result on stream.
      pollResultUntil = 0;
    }
    if (persist || was?.status !== next.status || was?.id !== next.id) save({});
    notify();
  }

  function setPrediction(next: Prediction, persist: boolean, read = false): void {
    const was = prediction;
    const finished = (next.status === "paid" || next.status === "cancelled") && (was?.id !== next.id || was.status === "open" || was.status === "locked");
    prediction = next;
    if (!predictionRuns()) ended(next.id);
    if (finished) {
      predictionResultUntil = resultFrom(next.endedAt, read) + winnerMs(PREDICTION_WIDGET);
      wakeAt("prediction-result", predictionResultUntil);
    } else if (next.status === "open" || next.status === "locked") predictionResultUntil = 0;
    if (persist || was?.status !== next.status || was?.id !== next.id) save({});
    notify();
  }

  // ---- what shows on stream

  function pollOnStream(settingsTwitchToo: boolean, t: number): PollOnStream | null {
    const p = isMine() ? poll : null;
    if (p && hidden.poll !== p.id && (settingsTwitchToo || p.startedHere || ours.has(p.id))) {
      const choices = p.choices.map((c) => ({ title: c.title, votes: c.votes }));
      if (p.status === "running") return { id: p.id, question: p.question, choices, endsAt: p.endsAt, phase: "live" };
      if (p.status === "ended" && !p.archived && t < pollResultUntil) return { id: p.id, question: p.question, choices, endsAt: p.endsAt, phase: "result" };
    }
    if (t < tests.poll && !(p && p.status === "running")) return samplePoll(tests.started.poll, t >= tests.poll - TEST_RESULT_MS ? "result" : "live");
    return null;
  }

  function predictionOnStream(sayCancelled: boolean, t: number): PredictionOnStream | null {
    const p = isMine() ? prediction : null;
    if (p && hidden.prediction !== p.id) {
      const outcomes = p.outcomes.map((o) => ({ title: o.title, points: o.points, people: o.people }));
      const base = { id: p.id, question: p.question, outcomes, locksAt: p.locksAt, winner: null };
      if (p.status === "open") return { ...base, phase: "open" };
      if (p.status === "locked") return { ...base, phase: "locked" };
      if (t < predictionResultUntil) {
        if (p.status === "paid") {
          const winner = p.outcomes.findIndex((o) => o.id === p.winnerId);
          return { ...base, phase: "result", winner: winner >= 0 ? winner : null };
        }
        if (p.status === "cancelled" && sayCancelled) return { ...base, phase: "cancelled" };
      }
    }
    const busy = p && (p.status === "open" || p.status === "locked");
    if (t < tests.prediction && !busy) return samplePrediction(tests.started.prediction, t >= tests.prediction - TEST_RESULT_MS ? "result" : "open");
    return null;
  }

  /** The widget's "Polls started on Twitch too". */
  function twitchPollsToo(props: PlayerWidget["props"]): boolean {
    const settings = parsePollWidgetSettings(props);
    return settings.ok ? settings.value.twitchToo : true;
  }

  function withPolls(playerState: PlayerState): PlayerState {
    if (!playerState.layout.widgets.some((w) => w.type === POLL_WIDGET || w.type === PREDICTION_WIDGET)) return playerState;
    load();
    const t = now();
    const polled = withLive(playerState, POLL_WIDGET, ({ props }) => {
      const shown = pollOnStream(twitchPollsToo(props), t);
      return shown ? { poll: shown } : null;
    });
    return withLive(polled, PREDICTION_WIDGET, ({ props }) => {
      const settings = parsePredictionWidgetSettings(props);
      const shown = predictionOnStream(settings.ok ? settings.value.whenCancelled === "say" : true, t);
      return shown ? { prediction: shown } : null;
    });
  }

  // ---- Twitch

  function me(): { id: string } | null {
    const s = deps.auth.state();
    const b = s.broadcaster;
    return s.available && b.status === "signed-in" && b.account ? { id: b.account.userId } : null;
  }

  /** The common checks before asking Twitch: signed in, permission, an Affiliate or Partner. */
  function cannot(): PollsResult | null {
    const r = ready();
    if (!r.signedIn) return refused("not-signed-in", NOT_SIGNED_IN);
    if (!r.permission)
      return refused("permission", "ShowSteward does not have Twitch's permission to run polls and predictions yet. Choose Allow it on Twitch.", "polls");
    if (r.channel === "other") return refused("not-affiliate", "Twitch only lets Affiliates and Partners run polls and predictions.");
    return null;
  }

  /** `pollProblem`, and after a change Twitch gave no answer to, what it has now is asked for. */
  function problemOf(err: unknown, what: "poll" | "prediction", action: string): PollsResult {
    const result = pollProblem(err, what, action);
    if (!result.ok && (result.problem === "running" || (err instanceof TwitchApiError && err.unsure))) void refresh();
    return result;
  }

  const firstOf = (body: unknown): unknown =>
    typeof body === "object" && body !== null && Array.isArray((body as { data?: unknown }).data) ? (body as { data: unknown[] }).data[0] : null;

  async function startPoll(draft: PollDraft): Promise<PollsResult> {
    load();
    const checked = checkPollDraft(draft);
    if (!checked.ok) return refused("invalid", checked.error);
    const no = cannot();
    if (no) return no;
    // It may have ended without ShowSteward hearing: ask before saying no.
    if (pollRuns() && poll!.endsAt > now()) await refresh();
    if (poll?.status === "running" && poll.endsAt > now()) return refused("running", `Twitch runs one poll at a time. "${poll.question}" is running.`);
    const d = checked.value;
    const self = me();
    if (!self) return refused("not-signed-in", NOT_SIGNED_IN);
    try {
      const res = await deps.helix.request("broadcaster", {
        method: "POST",
        path: "polls",
        body: {
          broadcaster_id: self.id,
          title: d.question,
          choices: d.choices.map((title) => ({ title })),
          duration: d.seconds,
          ...(d.pointsPerVote !== null ? { channel_points_voting_enabled: true, channel_points_per_vote: d.pointsPerVote } : {}),
        },
        feature: "polls",
      });
      const created = readPoll(firstOf(res.body), "helix", { startedHere: true, now: now() });
      if (me()?.id !== self.id) return { ok: true, done: "Poll started on Twitch" };
      const at = now();
      const next: Poll = created ?? {
        id: `started-${at}`,
        question: d.question,
        choices: d.choices.map((title, i) => ({ id: `c${i}`, title, votes: 0, pointsVotes: 0 })),
        status: "running",
        archived: false,
        pointsPerVote: d.pointsPerVote,
        startedAt: at,
        endsAt: at + d.seconds * 1000,
        endedAt: null,
        startedHere: true,
      };
      ours.add(next.id);
      hidden.poll = null;
      save({ recentPolls: remember(saved().recentPolls, d, POLL_LIMITS.recent) });
      setPoll({ ...next, startedHere: true }, true);
      log.info("poll started", { seconds: d.seconds, choices: d.choices.length });
      return { ok: true, done: "Poll started on Twitch" };
    } catch (err) {
      const result = problemOf(err, "poll", "start the poll");
      if (!result.ok && (result.problem === "twitch" || result.problem === "invalid")) log.warn("a poll was refused", { error: err });
      return result;
    }
  }

  async function endPoll(removeFromChat: boolean): Promise<PollsResult> {
    load();
    const no = cannot();
    if (no) return no;
    const p = poll;
    const self = me();
    if (!self || !isMine() || !p || p.status !== "running") return refused("invalid", "There is no poll running.");
    try {
      const res = await deps.helix.request("broadcaster", {
        method: "PATCH",
        path: "polls",
        body: { broadcaster_id: self.id, id: p.id, status: removeFromChat ? "ARCHIVED" : "TERMINATED" },
        feature: "polls",
      });
      const answer = readPoll(firstOf(res.body), "helix", { before: p, startedHere: p.startedHere, now: now() });
      if (me()?.id === self.id)
        setPoll(answer && answer.status !== "running" ? answer : { ...p, status: "ended", archived: removeFromChat, endedAt: now() }, true);
      return { ok: true, done: removeFromChat ? "Poll ended and taken out of chat" : "Poll ended. The result shows in chat and on stream." };
    } catch (err) {
      return problemOf(err, "poll", "end the poll");
    }
  }

  function hideOnStream(kind: "poll" | "prediction", hide: boolean): PollsResult {
    load();
    const current = !isMine() ? null : kind === "poll" ? poll : prediction;
    if (!current) return refused("invalid", `There is no ${kind} to hide.`);
    hidden[kind] = hide ? current.id : null;
    save({});
    notify();
    return { ok: true, done: hide ? `The ${kind} is hidden on stream. It still runs on Twitch.` : `The ${kind} shows on stream again.` };
  }

  async function startPrediction(draft: PredictionDraft): Promise<PollsResult> {
    load();
    const checked = checkPredictionDraft(draft);
    if (!checked.ok) return refused("invalid", checked.error);
    const no = cannot();
    if (no) return no;
    // It may have ended without ShowSteward hearing: ask before saying no.
    if (predictionRuns()) await refresh();
    const self = me();
    if (!self) return refused("not-signed-in", NOT_SIGNED_IN);
    if (prediction && predictionRuns())
      return refused("running", `Twitch runs one prediction at a time. Pick the winner of "${prediction.question}", or cancel it, first.`);
    const d = checked.value;
    try {
      const res = await deps.helix.request("broadcaster", {
        method: "POST",
        path: "predictions",
        body: { broadcaster_id: self.id, title: d.question, outcomes: d.outcomes.map((title) => ({ title })), prediction_window: d.seconds },
        feature: "polls",
      });
      if (me()?.id !== self.id) return { ok: true, done: "Prediction started on Twitch" };
      const at = now();
      const created = readPrediction(firstOf(res.body), "helix", { startedHere: true, now: at });
      const next: Prediction = created ?? {
        id: `started-${at}`,
        question: d.question,
        outcomes: d.outcomes.map((title, i) => ({ id: `o${i}`, title, points: 0, people: 0, colour: i === 1 ? "pink" : "blue" })),
        status: "open",
        startedAt: at,
        locksAt: at + d.seconds * 1000,
        lockedAt: null,
        endedAt: null,
        winnerId: null,
        biggestWin: null,
        startedHere: true,
      };
      ours.add(next.id);
      hidden.prediction = null;
      save({ recentPredictions: remember(saved().recentPredictions, d, PREDICTION_LIMITS.recent) });
      setPrediction({ ...next, startedHere: true }, true);
      log.info("prediction started", { seconds: d.seconds, outcomes: d.outcomes.length });
      return { ok: true, done: "Prediction started on Twitch" };
    } catch (err) {
      const result = problemOf(err, "prediction", "start the prediction");
      if (!result.ok && (result.problem === "twitch" || result.problem === "invalid")) log.warn("a prediction was refused", { error: err });
      return result;
    }
  }

  /** PATCH /predictions with a status. */
  async function endPrediction(
    status: "LOCKED" | "RESOLVED" | "CANCELED",
    winner: string | null,
    action: string,
    done: (p: Prediction) => string,
  ): Promise<PollsResult> {
    load();
    const no = cannot();
    if (no) return no;
    const p = prediction;
    const self = me();
    if (!self || !isMine() || !p || (p.status !== "open" && p.status !== "locked")) return refused("invalid", "There is no prediction waiting.");
    if (status === "LOCKED" && p.status === "locked") return { ok: true, done: "It is already locked." };
    try {
      const res = await deps.helix.request("broadcaster", {
        method: "PATCH",
        path: "predictions",
        body: { broadcaster_id: self.id, id: p.id, status, ...(winner ? { winning_outcome_id: winner } : {}) },
        feature: "polls",
      });
      const fallback: Prediction =
        status === "LOCKED"
          ? { ...p, status: "locked", lockedAt: now() }
          : status === "RESOLVED"
            ? { ...p, status: "paid", winnerId: winner, endedAt: now(), lockedAt: p.lockedAt ?? now() }
            : { ...p, status: "cancelled", endedAt: now() };
      const read = readPrediction(firstOf(res.body), "helix", { before: p, startedHere: p.startedHere, now: now() });
      const next = read && read.status === fallback.status ? read : fallback;
      if (me()?.id === self.id) setPrediction(next, true);
      return { ok: true, done: done(next) };
    } catch (err) {
      return problemOf(err, "prediction", action);
    }
  }

  const lockPrediction = (): Promise<PollsResult> => endPrediction("LOCKED", null, "lock it", () => "Locked. Nobody can predict now.");

  function payOut(outcomeId: string): Promise<PollsResult> {
    load();
    const p = prediction;
    if (p && !p.outcomes.some((o) => o.id === outcomeId)) return Promise.resolve(refused("invalid", "That outcome is not in the prediction."));
    return endPrediction("RESOLVED", outcomeId, "pay out", (done) => `Paid out. ${paidOutWords({ ...done, winnerId: outcomeId })}`);
  }

  const cancelPrediction = (): Promise<PollsResult> => endPrediction("CANCELED", null, "cancel it", () => "Cancelled. Everyone got their points back.");

  function test(kind: PollsTestKind): PollsResult {
    load();
    const t = now();
    if (isMine() && (kind === "poll" ? pollRuns() : predictionRuns())) {
      // No sample is started: it would turn up on stream as the real one ends. The real one may be off the overlay too:
      // hidden on stream, or started on Twitch with the widget leaving those out.
      const shows = kind === "poll" ? pollOnStream(twitchPollsToo(deps.findWidget(POLL_WIDGET)?.props ?? {}), t) : predictionOnStream(true, t);
      return {
        ok: true,
        done: shows
          ? `A real ${kind} is running, so it shows instead of the sample.`
          : `A real ${kind} is running and is kept off your overlay, so the sample doesn't show.`,
      };
    }
    tests[kind] = t + TEST_MS;
    tests.started[kind] = t;
    wakeAt(`test-${kind}-result`, t + TEST_MS - TEST_RESULT_MS);
    wakeAt(`test-${kind}`, t + TEST_MS);
    notify();
    return { ok: true, done: `A sample ${kind} is showing on your overlay for ${TEST_MS / 1000} seconds` };
  }

  async function refresh(): Promise<void> {
    const self = me();
    if (!self || !ready().permission) return;
    claim();
    const current = (): boolean => me()?.id === self.id;
    // What an event said while Twitch was being asked is newer than its answer.
    const pollBefore = poll;
    try {
      const got = await deps.helix.request("broadcaster", { path: "polls", query: { broadcaster_id: self.id, first: 1 }, feature: "polls" });
      if (!current()) return;
      const latest = readPoll(firstOf(got.body), "helix", { before: poll, startedHere: false, now: now() });
      if (poll !== pollBefore || (latest?.status === "running" && over.has(latest.id))) {
        // Left as it is.
      } else if (!latest && pollRuns()) {
        poll = null;
        save({});
        notify();
      } else if (latest && (pollRuns() || latest.status === "running" || latest.id === poll?.id || !poll || latest.startedAt > poll.startedAt)) {
        setPoll({ ...latest, startedHere: latest.id === poll?.id ? poll.startedHere : ours.has(latest.id) }, true, true);
      }
    } catch (err) {
      log.warn("could not read the latest poll", { error: err });
    }
    if (!current()) return;
    const predictionBefore = prediction;
    try {
      const got = await deps.helix.request("broadcaster", { path: "predictions", query: { broadcaster_id: self.id, first: 1 }, feature: "polls" });
      if (!current()) return;
      const latest = readPrediction(firstOf(got.body), "helix", { before: prediction, startedHere: false, now: now() });
      const latestRuns = latest?.status === "open" || latest?.status === "locked";
      if (prediction !== predictionBefore || (latest && latestRuns && over.has(latest.id))) {
        // Left as it is.
      } else if (!latest && predictionRuns()) {
        prediction = null;
        save({});
        notify();
      } else if (latest && (predictionRuns() || latestRuns || latest.id === prediction?.id || !prediction || latest.startedAt > prediction.startedAt)) {
        setPrediction({ ...latest, startedHere: latest.id === prediction?.id ? prediction.startedHere : ours.has(latest.id) }, true, true);
      }
    } catch (err) {
      log.warn("could not read the latest prediction", { error: err });
    }
  }

  function onNotification(n: TwitchNotification): void {
    if (n.version !== "1" || !(n.type.startsWith("channel.poll.") || n.type.startsWith("channel.prediction."))) return;
    const self = me();
    if (self && typeof n.event.broadcaster_user_id === "string" && n.event.broadcaster_user_id !== self.id) return;
    claim();
    const phase = n.type.slice(n.type.lastIndexOf(".") + 1);
    try {
      if (n.type.startsWith("channel.poll.")) {
        if (phase !== "begin" && phase !== "progress" && phase !== "end") return;
        const id = typeof n.event.id === "string" ? n.event.id : "";
        // Twitch does not promise the order: an end is final, whatever comes after it.
        if (over.has(id) && (phase !== "end" || poll?.id !== id)) return;
        if (phase === "end") ended(id);
        // A progress for an older poll than the one known (a late message) is left alone.
        if (phase !== "begin" && poll && poll.id !== id && poll.status === "running") return;
        const next = readPoll(n.event, phase, { before: poll, startedHere: ours.has(id) || (poll?.id === id && poll.startedHere), now: now() });
        if (next) setPoll(next, phase !== "progress");
      } else {
        if (phase !== "begin" && phase !== "progress" && phase !== "lock" && phase !== "end") return;
        const id = typeof n.event.id === "string" ? n.event.id : "";
        if (over.has(id) && (phase !== "end" || prediction?.id !== id)) return;
        if (phase === "end") ended(id);
        if (phase !== "begin" && prediction && prediction.id !== id && (prediction.status === "open" || prediction.status === "locked")) return;
        const next = readPrediction(n.event, phase, {
          before: prediction,
          startedHere: ours.has(id) || (prediction?.id === id && prediction.startedHere),
          now: now(),
        });
        if (next) setPrediction(next, phase !== "progress");
      }
    } catch (err) {
      log.warn("a poll or prediction event could not be read", { type: n.type, error: err });
    }
  }

  return {
    start() {
      load();
      const stops = POLLS_SUBSCRIPTIONS.map((d) => deps.eventSub.declare(d));
      stops.push(deps.eventSub.onNotification(onNotification));
      /** The channel Twitch was last asked about. */
      let asked: string | null = null;
      const follow = (): void => {
        claim();
        const to = ready().permission ? (me()?.id ?? null) : null;
        if (to !== null && to !== asked) void refresh();
        asked = to;
        notify();
      };
      stops.push(deps.auth.subscribe(follow));
      // The recent questions may have changed.
      stops.push(deps.settings.onReplaced((areas) => areas.includes(pollsArea.name) && notify()));
      // Back after a gap: one may have started or ended meanwhile.
      const types = POLLS_SUBSCRIPTIONS.map((d) => d.type);
      stops.push(onListening(deps.eventSub, types, () => void refresh()));
      follow();
      return () => {
        for (const stop of stops.splice(0)) stop();
        for (const cancel of timers.values()) cancel();
        timers.clear();
      };
    },
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    withPolls,
    startPoll,
    endPoll,
    hideOnStream,
    startPrediction,
    lockPrediction,
    payOut,
    cancelPrediction,
    test,
    refresh,
  };
}
