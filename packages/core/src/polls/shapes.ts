/**
 * Twitch's polls and predictions read into ShowSteward's shapes (protocol polls.ts), from Helix
 * (Get Polls, Create Poll, End Poll; Get Predictions, Create Prediction, End Prediction) and from
 * EventSub (channel.poll.begin/progress/end and channel.prediction.begin/progress/lock/end,
 * version 1). Checked against https://dev.twitch.tv/docs/api/reference/#get-polls,
 * .../#get-predictions and https://dev.twitch.tv/docs/eventsub/eventsub-subscription-types/, December 2026.
 *
 * - Helix spells statuses in capitals (ACTIVE, COMPLETED, TERMINATED, ARCHIVED, MODERATED, INVALID;
 *   ACTIVE, LOCKED, RESOLVED, CANCELED); EventSub's end events in lower case (completed, archived,
 *   terminated; resolved, canceled). Both are read.
 * - A poll's votes include channel point votes; bits voting is no longer offered by Twitch.
 * - Anything Twitch leaves out falls back to what was known before (`before`), so a progress event
 *   never wipes a title or an end time.
 */
import type { Poll, PollChoice, Prediction, PredictionOutcome } from "@showsteward/protocol";
import { POLL_LIMITS, PREDICTION_LIMITS } from "@showsteward/protocol";

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const clip = (text: string, max: number): string => Array.from(text).slice(0, max).join("");
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
const time = (v: unknown): number | null => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) && t >= 0 ? t : null;
};

/** Where a poll or prediction came from: started here (a known id) or elsewhere. */
export interface ReadOptions {
  /** What was known before, for fields Twitch leaves out of this message. */
  before?: Poll | Prediction | null;
  startedHere: boolean;
  /** Now, for an end time Twitch did not give. */
  now: number;
}

function pollChoices(raw: unknown, before: readonly PollChoice[]): PollChoice[] {
  if (!Array.isArray(raw)) return [...before];
  const out: PollChoice[] = [];
  for (const c of raw.slice(0, POLL_LIMITS.maxChoices)) {
    if (!isObj(c)) continue;
    const id = clip(str(c.id), 64);
    if (!id) continue;
    const old = before.find((b) => b.id === id);
    out.push({
      id,
      title: clip(str(c.title) || old?.title || "", POLL_LIMITS.choice * 2),
      votes: c.votes === undefined ? (old?.votes ?? 0) : num(c.votes),
      pointsVotes: c.channel_points_votes === undefined ? (old?.pointsVotes ?? 0) : num(c.channel_points_votes),
    });
  }
  return out.length > 0 ? out : [...before];
}

/** A Helix status or an EventSub end status as ShowSteward's. Null: not one it knows. */
function pollStatus(raw: string): { status: Poll["status"]; archived: boolean } | null {
  switch (raw.toLowerCase()) {
    case "active":
      return { status: "running", archived: false };
    case "completed":
    case "terminated":
      return { status: "ended", archived: false };
    case "archived":
      return { status: "ended", archived: true };
    case "moderated":
    case "invalid":
      return { status: "removed", archived: false };
    default:
      return null;
  }
}

/**
 * A poll from Helix or an EventSub event. `phase` says which event (begin and progress are
 * running; end carries its own status). Null when it has no id or no choices.
 */
export function readPoll(raw: unknown, phase: "helix" | "begin" | "progress" | "end", options: ReadOptions): Poll | null {
  if (!isObj(raw)) return null;
  const id = clip(str(raw.id), 64);
  if (!id) return null;
  const before = options.before && options.before.id === id && "choices" in options.before ? options.before : null;
  const choices = pollChoices(raw.choices, before?.choices ?? []);
  if (choices.length === 0) return null;
  const startedAt = time(raw.started_at) ?? before?.startedAt ?? options.now;
  // EventSub gives ends_at; Helix gives started_at and duration (seconds).
  const duration = num(raw.duration);
  const endsAt = time(raw.ends_at) ?? (duration > 0 ? startedAt + duration * 1000 : (before?.endsAt ?? startedAt));
  let status: Poll["status"] = before?.status ?? "running";
  let archived = before?.archived ?? false;
  if (phase === "begin" || phase === "progress") status = "running";
  else {
    const read = pollStatus(str(raw.status));
    if (read) ({ status, archived } = read);
    else if (phase === "end") status = "ended";
  }
  // Points per vote: EventSub's channel_points_voting {is_enabled, amount_per_vote}; Helix's two fields.
  let pointsPerVote = before?.pointsPerVote ?? null;
  if (isObj(raw.channel_points_voting))
    pointsPerVote = raw.channel_points_voting.is_enabled === true ? num(raw.channel_points_voting.amount_per_vote) || null : null;
  else if (typeof raw.channel_points_voting_enabled === "boolean")
    pointsPerVote = raw.channel_points_voting_enabled ? num(raw.channel_points_per_vote) || null : null;
  const ended = status === "running" ? null : (time(raw.ended_at) ?? before?.endedAt ?? options.now);
  return {
    id,
    question: clip(str(raw.title) || before?.question || "", POLL_LIMITS.question * 2),
    choices,
    status,
    archived,
    pointsPerVote,
    startedAt,
    endsAt,
    endedAt: ended,
    startedHere: options.startedHere,
  };
}

function predictionOutcomes(
  raw: unknown,
  before: readonly PredictionOutcome[],
): { outcomes: PredictionOutcome[]; top: Map<string, { name: string; won: number }> } {
  const top = new Map<string, { name: string; won: number }>();
  if (!Array.isArray(raw)) return { outcomes: [...before], top };
  const out: PredictionOutcome[] = [];
  raw.slice(0, PREDICTION_LIMITS.maxOutcomes).forEach((o, i) => {
    if (!isObj(o)) return;
    const id = clip(str(o.id), 64);
    if (!id) return;
    const old = before.find((b) => b.id === id);
    const colour = str(o.color).toLowerCase();
    out.push({
      id,
      title: clip(str(o.title) || old?.title || "", PREDICTION_LIMITS.outcome * 2),
      points: o.channel_points === undefined ? (old?.points ?? 0) : num(o.channel_points),
      people: o.users === undefined ? (old?.people ?? 0) : num(o.users),
      colour: colour === "pink" ? "pink" : colour === "blue" ? "blue" : (old?.colour ?? (i === 1 ? "pink" : "blue")),
    });
    // The biggest win on this outcome, should it win (Twitch fills channel_points_won at the end).
    if (Array.isArray(o.top_predictors)) {
      for (const p of o.top_predictors) {
        if (!isObj(p)) continue;
        const name = clip(str(p.user_name) || str(p.user_login), 64);
        const won = num(p.channel_points_won);
        const best = top.get(id);
        if (name && won > 0 && (!best || won > best.won)) top.set(id, { name, won });
      }
    }
  });
  return { outcomes: out.length > 0 ? out : [...before], top };
}

function predictionStatus(raw: string): Prediction["status"] | null {
  switch (raw.toLowerCase()) {
    case "active":
      return "open";
    case "locked":
      return "locked";
    case "resolved":
      return "paid";
    case "canceled":
    case "cancelled":
      return "cancelled";
    default:
      return null;
  }
}

/** A prediction from Helix or an EventSub event. Null when it has no id or no outcomes. */
export function readPrediction(raw: unknown, phase: "helix" | "begin" | "progress" | "lock" | "end", options: ReadOptions): Prediction | null {
  if (!isObj(raw)) return null;
  const id = clip(str(raw.id), 64);
  if (!id) return null;
  const before = options.before && options.before.id === id && "outcomes" in options.before ? options.before : null;
  const { outcomes, top } = predictionOutcomes(raw.outcomes, before?.outcomes ?? []);
  if (outcomes.length === 0) return null;
  // EventSub: started_at and locks_at. Helix: created_at and prediction_window (seconds).
  const startedAt = time(raw.started_at) ?? time(raw.created_at) ?? before?.startedAt ?? options.now;
  const window = num(raw.prediction_window);
  const locksAt = time(raw.locks_at) ?? (window > 0 ? startedAt + window * 1000 : (before?.locksAt ?? startedAt));
  let status: Prediction["status"] = before?.status ?? "open";
  if (phase === "begin" || phase === "progress") status = before?.status === "locked" ? "locked" : "open";
  else if (phase === "lock") status = "locked";
  else status = predictionStatus(str(raw.status)) ?? (phase === "end" ? "paid" : status);
  const winnerId = clip(str(raw.winning_outcome_id), 64) || before?.winnerId || null;
  const lockedAt = time(raw.locked_at) ?? before?.lockedAt ?? (status === "locked" ? options.now : null);
  const ended = status === "paid" || status === "cancelled" ? (time(raw.ended_at) ?? before?.endedAt ?? options.now) : null;
  const best = status === "paid" && winnerId ? (top.get(winnerId) ?? null) : null;
  return {
    id,
    question: clip(str(raw.title) || before?.question || "", PREDICTION_LIMITS.question * 2),
    outcomes,
    status,
    startedAt,
    locksAt,
    lockedAt: status === "open" ? null : lockedAt,
    endedAt: ended,
    winnerId: status === "paid" ? winnerId : null,
    biggestWin: best ? { name: best.name, points: best.won } : (before?.biggestWin ?? null),
    startedHere: options.startedHere,
  };
}
