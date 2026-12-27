/**
 * Words and small decisions for the dashboard's "Poll and prediction" card (mock-ups D-32, D-33;
 * decision record 40). Pure, so it is tested alone.
 */
import {
  leaders,
  POLL_LIMITS,
  PREDICTION_LIMITS,
  shares,
  type Poll,
  type PollDraft,
  type PollProblem,
  type PollsState,
  type Prediction,
  type PredictionDraft,
  type PredictionOutcome,
} from "@showsteward/protocol";
import { spelt, type IconName } from "@showsteward/ui";
import { timeOfDay } from "../clock.js";

/** Twitch's help page on the Affiliate programme (the same link X-12 uses). */
export const AFFILIATE_HELP = "https://help.twitch.tv/s/article/joining-the-affiliate-program";

const n = (value: number): string => value.toLocaleString("en-GB");
const chars = (text: string): number => Array.from(text).length;
const plural = (value: number, one: string, many: string): string => `${n(value)} ${value === 1 ? one : many}`;

/** "23 of 60": characters typed against the limit. */
export const countText = (text: string, max: number): string => `${chars(text)} of ${max}`;
/** "3 of 5": choices or outcomes written against how many there can be (UX-110). */
export const listCount = (items: readonly unknown[], max: number): string => `${items.length} of ${max}`;

/** "1:12": minutes and seconds left (never below 0:00). */
export function clockText(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** "1:12 left". */
export const timeLeftText = (endsAt: number, now: number): string => `${clockText(endsAt - now)} left`;
/** "Locks in 0:48". */
export const locksInText = (locksAt: number, now: number): string => `Locks in ${clockText(locksAt - now)}`;

export const votesText = (votes: number): string => plural(votes, "vote", "votes");
export const pointsText = (points: number): string => plural(points, "point", "points");
export const peopleText = (people: number): string => plural(people, "person", "people");
/** "19,300 points · 68 people". */
export const pointsPeopleText = (points: number, people: number): string => `${pointsText(points)} · ${peopleText(people)}`;

export const pollVotes = (poll: Poll): number => poll.choices.reduce((a, c) => a + c.votes, 0);
const pollPointsVotes = (poll: Poll): number => poll.choices.reduce((a, c) => a + c.pointsVotes, 0);
export const predictionPoints = (p: Prediction): number => p.outcomes.reduce((a, o) => a + o.points, 0);
export const predictionPeople = (p: Prediction): number => p.outcomes.reduce((a, o) => a + o.people, 0);

/** "Extra votes with channel points: 100 points a vote · 18 of the votes", or null when they are off. */
export function pointsVotingLine(poll: Poll): string | null {
  if (poll.pointsPerVote === null) return null;
  const used = pollPointsVotes(poll);
  return `Extra votes with channel points: ${pointsText(poll.pointsPerVote)} a vote · ${used === 0 ? "none of the votes yet" : `${n(used)} of the votes`}`;
}

export type RowLook = "win" | "lose" | null;

/** The one line above a locked prediction's outcomes (UX-046): each line has its own Won button. */
export const PAY_OUT_HINT = "Which one happened? Press Won on its line. You can check before Twitch pays out.";
/** A Won button's spoken name: '"No chance" won'. */
export const wonName = (outcome: string): string => `"${outcome}" won`;

export interface ChoiceRow {
  id: string;
  title: string;
  /** "58 votes" or "12,400 points · 41 people". */
  detail: string;
  /** The same in a narrow panel (UX-046): "58 votes", or a prediction's points alone, "12,400". */
  short: string;
  share: number;
  look: RowLook;
  /** Prediction outcomes: Twitch's second colour (the card's `o2`). */
  second: boolean;
}

/** A poll's rows: share of the votes, and once it has ended the winner lit and the rest dimmed (a tie lights each). */
export function pollRows(poll: Poll): ChoiceRow[] {
  const votes = poll.choices.map((c) => c.votes);
  const pc = shares(votes);
  const won = poll.status === "ended" ? new Set(leaders(votes)) : null;
  return poll.choices.map((c, i) => ({
    id: c.id,
    title: c.title,
    detail: votesText(c.votes),
    short: votesText(c.votes),
    share: pc[i] ?? 0,
    look: won && won.size > 0 ? (won.has(i) ? "win" : "lose") : null,
    second: false,
  }));
}

/** A prediction's rows: share of the points; once paid, the winner lit. Two outcomes are blue and pink, as on Twitch. */
export function predictionRows(p: Prediction): ChoiceRow[] {
  const pc = shares(p.outcomes.map((o) => o.points));
  return p.outcomes.map((o, i) => ({
    id: o.id,
    title: o.title,
    detail: pointsPeopleText(o.points, o.people),
    short: n(o.points),
    share: pc[i] ?? 0,
    look: p.status === "paid" && p.winnerId ? (o.id === p.winnerId ? "win" : "lose") : null,
    second: p.outcomes.length === 2 && i === 1,
  }));
}

/** D-32 "Nothing running": 'Last poll, 20:31: "Which boss first?" The wither won with 61%.' */
export function lastPollLine(poll: Poll): string {
  const head = `Last poll, ${timeOfDay(poll.endedAt ?? poll.startedAt)}: "${poll.question}"`;
  if (poll.status === "removed") return `${head} Twitch's moderation took it down.`;
  const votes = poll.choices.map((c) => c.votes);
  const lead = leaders(votes);
  const pc = shares(votes);
  if (lead.length === 0) return `${head} Nobody voted.`;
  const names = lead.map((i) => poll.choices[i]!.title);
  const share = pc[lead[0]!] ?? 0;
  if (names.length === 1) return `${head} ${names[0]} won with ${share}%.`;
  return `${head} ${names.slice(0, -1).join(", ")} and ${names.at(-1)} tied with ${share}% each.`;
}

/** The same for the last prediction. */
export function lastPredictionLine(p: Prediction): string {
  const head = `Last prediction, ${timeOfDay(p.endedAt ?? p.startedAt)}: "${p.question}"`;
  if (p.status === "cancelled") return spelt`${head} It was cancelled and everyone got their points back.`;
  const winner = p.outcomes.find((o) => o.id === p.winnerId);
  return winner ? `${head} "${winner.title}" won.` : head;
}

/** D-33 "41 people shared 19,300 points. Biggest win: alexplays, 2,300 points." */
export function paidOutLine(p: Prediction): string {
  const winner = p.outcomes.find((o) => o.id === p.winnerId);
  const total = predictionPoints(p);
  const shared =
    !winner || winner.people === 0
      ? `Nobody chose "${winner?.title ?? "the winner"}", so nobody won points.`
      : winner.people === 1
        ? `1 person won all ${pointsText(total)}.`
        : `${peopleText(winner.people)} shared ${pointsText(total)}.`;
  return p.biggestWin ? `${shared} Biggest win: ${p.biggestWin.name}, ${pointsText(p.biggestWin.points)}.` : shared;
}

/** The check before paying out (D-33): it can't be undone. */
export function payOutCheck(p: Prediction, outcome: PredictionOutcome): { title: string; body: string } {
  const total = predictionPoints(p);
  const who =
    outcome.people === 0
      ? "Nobody chose it, so nobody wins points and the points put on the others are gone."
      : outcome.people === 1
        ? `The 1 person who chose it gets all ${pointsText(total)}.`
        : `The ${n(outcome.people)} people who chose it share all ${pointsText(total)}.`;
  return { title: `"${outcome.title}" won?`, body: `${who} This can't be undone.` };
}

/** D-32 voting times and D-33 prediction times, in seconds; the last button is "Other…". */
export const POLL_TIMES = [
  { seconds: 60, label: "1 min" },
  { seconds: 120, label: "2 min" },
  { seconds: 300, label: "5 min" },
] as const;
export const PREDICTION_TIMES = [
  { seconds: 30, label: "30 s" },
  { seconds: 60, label: "1 min" },
  { seconds: 120, label: "2 min" },
  { seconds: 300, label: "5 min" },
] as const;

/**
 * "Other…": a typed length in seconds. Takes "90", "90s", "1:30", "2m", "2 min", "1m 30s".
 * Null when it cannot be read.
 */
export function readDuration(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  const clock = /^(\d{1,3}):([0-5]\d)$/.exec(t);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const parts = /^(?:(\d{1,3})\s*m(?:in(?:ute)?s?)?)?\s*(?:(\d{1,4})\s*s(?:ec(?:ond)?s?)?)?$/.exec(t);
  if (parts && (parts[1] || parts[2])) return Number(parts[1] ?? 0) * 60 + Number(parts[2] ?? 0);
  if (/^\d{1,5}$/.test(t)) return Number(t);
  return null;
}

/** A whole number typed in a box ("1,000" too), or null. */
export function readWhole(text: string): number | null {
  const t = text.trim().replace(/[,\s]/g, "");
  return /^\d{1,9}$/.test(t) ? Number(t) : null;
}

/** "Run it again": the form filled with the same question, choices, time and points. */
export function draftFromPoll(poll: Poll): PollDraft {
  return {
    question: poll.question,
    choices: poll.choices.map((c) => c.title),
    seconds: Math.min(POLL_LIMITS.maxSeconds, Math.max(POLL_LIMITS.minSeconds, Math.round((poll.endsAt - poll.startedAt) / 1000))),
    pointsPerVote: poll.pointsPerVote,
  };
}

export function draftFromPrediction(p: Prediction): PredictionDraft {
  return {
    question: p.question,
    outcomes: p.outcomes.map((o) => o.title),
    seconds: Math.min(PREDICTION_LIMITS.maxSeconds, Math.max(PREDICTION_LIMITS.minSeconds, Math.round((p.locksAt - p.startedAt) / 1000))),
  };
}

/** The card's banner for something that could not be done (D-32, D-33 "If it can't start"). */
export interface ProblemBanner {
  tone: "bad" | "warn" | "neutral" | "info";
  icon: IconName;
  title: string;
  text: string;
  /** The button it offers. */
  action: "end-poll" | "learn-more" | "allow" | "retry" | null;
}

export type CardAction = "start-poll" | "end-poll" | "start-prediction" | "lock" | "pay-out" | "cancel" | "hide";

const FAILED_TITLE: Readonly<Record<CardAction, string>> = {
  "start-poll": "Couldn't start the poll",
  "end-poll": "Couldn't end the poll",
  "start-prediction": "Couldn't start the prediction",
  lock: "Couldn't lock the prediction",
  "pay-out": "Couldn't pay out",
  cancel: "Couldn't cancel the prediction",
  hide: "Couldn't change it on stream",
};

/** The two banners every state can show: not an Affiliate, and the permission still to give (D-32). */
export const NOT_AFFILIATE: ProblemBanner = {
  tone: "neutral",
  icon: "info",
  title: "Polls are for Affiliates and Partners",
  text: "Twitch only lets Affiliates and Partners run polls and predictions.",
  action: "learn-more",
};
export const NEEDS_PERMISSION: ProblemBanner = {
  tone: "info",
  icon: "shield",
  title: "Run polls and predictions from here",
  text: "Twitch asks you to allow one more thing: letting ShowSteward start and end them.",
  action: "allow",
};
export const NOT_SIGNED_IN: ProblemBanner = {
  tone: "neutral",
  icon: "plug",
  title: "Connect Twitch to run polls and predictions",
  text: "Polls and predictions run on Twitch, so ShowSteward needs your channel connected first. Connect it under Connections.",
  action: null,
};

/** What the card says up front, before anything is tried: not connected, not an Affiliate, or the permission to give. */
export function standingBanner(ready: PollsState["ready"]): ProblemBanner | null {
  if (!ready.signedIn) return NOT_SIGNED_IN;
  if (ready.channel === "other") return NOT_AFFILIATE;
  if (!ready.permission) return NEEDS_PERMISSION;
  return null;
}

/** The banner for a refused action, in the mock-ups' words where they have them, else Twitch's reason. */
export function problemBanner(action: CardAction, problem: PollProblem, reason: string, state: PollsState | null): ProblemBanner {
  const prediction = action === "start-prediction" || action === "lock" || action === "pay-out" || action === "cancel";
  switch (problem) {
    case "not-signed-in":
      return NOT_SIGNED_IN;
    case "permission":
      return NEEDS_PERMISSION;
    case "not-affiliate":
      return NOT_AFFILIATE;
    case "running": {
      if (!prediction) {
        const other = state?.poll?.status === "running" ? state.poll : null;
        const where = other && !other.startedHere ? " was started on Twitch and shows here" : " is running";
        return {
          tone: "warn",
          icon: "sort",
          title: "A poll is already running",
          text: other
            ? `Twitch runs one poll at a time. "${other.question}"${where}; end it to start yours.`
            : "Twitch runs one poll at a time. End it to start yours.",
          action: other ? "end-poll" : null,
        };
      }
      const other = state?.prediction && (state.prediction.status === "open" || state.prediction.status === "locked") ? state.prediction : null;
      return {
        tone: "warn",
        icon: "lock",
        title: other?.status === "open" ? "A prediction is already running" : "A prediction is still waiting for its winner",
        text: other
          ? other.status === "open"
            ? `Twitch runs one at a time. Lock "${other.question}" and pick its winner, or cancel it, first.`
            : `Twitch runs one at a time. Pick the winner of "${other.question}", or cancel it, first.`
          : "Twitch runs one at a time. Pick the winner of the last one, or cancel it, first.",
        action: null,
      };
    }
    case "points-off":
      return prediction
        ? {
            tone: "warn",
            icon: "award",
            title: "Predictions need channel points",
            text: "Channel points are off on your channel. Turn them on in your Twitch settings, then try again.",
            action: null,
          }
        : {
            tone: "warn",
            icon: "award",
            title: "Channel points are off on your channel",
            text: "Extra votes need channel points. Switch it off here, or turn channel points on in your Twitch settings.",
            action: null,
          };
    case "automod":
      return { tone: "bad", icon: "alert", title: FAILED_TITLE[action], text: reason, action: null };
    case "invalid":
      return { tone: "bad", icon: "alert", title: FAILED_TITLE[action], text: reason, action: null };
    case "twitch":
      return { tone: "bad", icon: "alert", title: FAILED_TITLE[action], text: reason, action: action === "pay-out" ? "retry" : null };
  }
}

/**
 * How long a finished poll or prediction stays on the card when the card did not see it end (the
 * app was closed, say). One it watched end stays until the next one starts (D-32 "When it ends").
 */
export const RESULT_STAYS_MS = 15 * 60_000;

/** Whether a finished poll or prediction still shows its result rather than "Nothing running". */
export const showsResult = (endedAt: number | null, watched: boolean, now: number): boolean => watched || (endedAt !== null && now - endedAt < RESULT_STAYS_MS);

/** Which side the card opens on: the one running, else the newer result, else polls. */
export function startingSide(state: PollsState | null, now = Date.now()): "poll" | "prediction" {
  if (state?.poll?.status === "running") return "poll";
  const p = state?.prediction;
  if (p && (p.status === "open" || p.status === "locked")) return "prediction";
  const pollEnded = state?.poll && showsResult(state.poll.endedAt, false, now) ? (state.poll.endedAt ?? 0) : -1;
  const predictionEnded = p && showsResult(p.endedAt, false, now) ? (p.endedAt ?? 0) : -1;
  return predictionEnded > pollEnded ? "prediction" : "poll";
}

/** A recent question's menu line: 'Where do we build next? (3 choices)'. */
export const recentPollLabel = (d: PollDraft): string => `${d.question} (${d.choices.length} choices)`;
export const recentPredictionLabel = (d: PredictionDraft): string => `${d.question} (${d.outcomes.length} outcomes)`;
