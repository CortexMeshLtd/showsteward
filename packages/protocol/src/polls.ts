/**
 * Twitch polls and predictions, and the hype train bar (decision record 40; mock-ups D-32, D-33,
 * O-17 to O-20, S-O17 and S-O18).
 *
 * - The dashboard's "Poll and prediction" card starts, ends, locks and pays out through the
 *   `polls.*` and `predictions.*` methods, and follows the `polls.state` topic. Polls and
 *   predictions started on Twitch's own site or by a rule show there too: Twitch runs one of each
 *   at a time.
 * - The overlay's Poll, Prediction and Hype train bar widgets (types below) are placed once and
 *   show only while one runs. The Core puts what is running into their props when it publishes
 *   the overlay state (`poll`, `prediction`, `train`), as it does for counters, so a page that
 *   loads or reconnects shows it at once. Only what is shown on stream goes there (decision record
 *   24): titles, counts and the names Twitch shows on its own poll, prediction and train.
 *
 * Twitch's limits (checked against dev.twitch.tv on 2026-12-18): a poll's question is up to 60
 * characters with 2 to 5 choices of up to 25, open for 15 seconds to 30 minutes, with optional
 * channel points for extra votes (1 to 1,000,000 a vote). A prediction's question is up to 45
 * characters with 2 to 10 outcomes of up to 25, open for 1 second to 30 minutes. Affiliates and
 * Partners only.
 *
 * As elsewhere, params are checked for shape and size only; the Core answers a value Twitch would
 * refuse with a sentence a streamer can read.
 */
import { z } from "zod";
import { fail, ok, type Result } from "./validate.js";
import { twitchFeatureSchema } from "./twitch.js";

// ---------------------------------------------------------------- limits

export const POLL_LIMITS = {
  question: 60,
  choice: 25,
  minChoices: 2,
  maxChoices: 5,
  minSeconds: 15,
  maxSeconds: 1800,
  minPointsPerVote: 1,
  maxPointsPerVote: 1_000_000,
  /** D-32 "Recent questions remembers your last ten". */
  recent: 10,
} as const;

export const PREDICTION_LIMITS = {
  question: 45,
  outcome: 25,
  minOutcomes: 2,
  maxOutcomes: 10,
  minSeconds: 1,
  maxSeconds: 1800,
  recent: 10,
} as const;

/** The overlay widget types (S-O02 "Add widget"). */
export const POLL_WIDGET = "poll";
export const PREDICTION_WIDGET = "prediction";
export const HYPE_TRAIN_WIDGET = "hype-train";
export const LIVE_TWITCH_WIDGETS = [POLL_WIDGET, PREDICTION_WIDGET, HYPE_TRAIN_WIDGET] as const;

// ---------------------------------------------------------------- what the streamer fills in

/** D-32's form, a deck button's saved poll, and a rule's "Start a poll". */
export const pollDraftSchema = z.object({
  question: z.string().max(200),
  choices: z.array(z.string().max(100)).max(10),
  /** How long voting is open, in seconds. */
  seconds: z.number().int().min(0).max(86_400),
  /** Channel points for each extra vote; null: no extra votes with channel points. */
  pointsPerVote: z.number().int().min(0).max(10_000_000).nullable(),
});
export type PollDraft = z.output<typeof pollDraftSchema>;

/** D-33's form, a deck button's saved prediction, and a rule's "Start a prediction". */
export const predictionDraftSchema = z.object({
  question: z.string().max(200),
  outcomes: z.array(z.string().max(100)).max(20),
  /** How long viewers can predict, in seconds. */
  seconds: z.number().int().min(0).max(86_400),
});
export type PredictionDraft = z.output<typeof predictionDraftSchema>;

const words = (text: string): string => text.trim().replace(/\s+/g, " ");
const chars = (text: string): number => Array.from(text).length;

/** "2 minutes", "1 minute 30 seconds", "45 seconds". */
export function secondsWords(total: number): string {
  const s = Math.max(0, Math.round(total));
  const m = Math.floor(s / 60);
  const rest = s % 60;
  const sec = (n: number) => (n === 1 ? "1 second" : `${n} seconds`);
  if (m === 0) return sec(rest);
  const min = m === 1 ? "1 minute" : `${m} minutes`;
  return rest ? `${min} ${sec(rest)}` : min;
}

/**
 * A poll as Twitch would take it: words trimmed, empty choices left out, and every limit checked.
 * The error is one sentence a streamer can read.
 */
export function checkPollDraft(draft: PollDraft): Result<PollDraft> {
  const L = POLL_LIMITS;
  const question = words(draft.question);
  if (!question) return fail("Type the question.");
  if (chars(question) > L.question) return fail(`The question can be at most ${L.question} characters.`);
  const choices = draft.choices.map(words).filter((c) => c !== "");
  if (choices.length < L.minChoices) return fail(`A poll needs at least ${L.minChoices} choices.`);
  if (choices.length > L.maxChoices) return fail(`Twitch allows at most ${L.maxChoices} choices.`);
  const long = choices.findIndex((c) => chars(c) > L.choice);
  if (long >= 0) return fail(`Choice ${long + 1} is too long: each can be at most ${L.choice} characters.`);
  if (new Set(choices.map((c) => c.toLowerCase())).size !== choices.length) return fail("Two choices are the same. Change one of them.");
  if (!Number.isInteger(draft.seconds) || draft.seconds < L.minSeconds || draft.seconds > L.maxSeconds)
    return fail("Voting can be open for 15 seconds to 30 minutes.");
  const points = draft.pointsPerVote;
  if (points !== null && (!Number.isInteger(points) || points < L.minPointsPerVote || points > L.maxPointsPerVote))
    return fail("Extra votes can cost 1 to 1,000,000 channel points each.");
  return ok({ question, choices, seconds: draft.seconds, pointsPerVote: points });
}

/** A prediction as Twitch would take it. */
export function checkPredictionDraft(draft: PredictionDraft): Result<PredictionDraft> {
  const L = PREDICTION_LIMITS;
  const question = words(draft.question);
  if (!question) return fail("Type the question.");
  if (chars(question) > L.question) return fail(`The question can be at most ${L.question} characters.`);
  const outcomes = draft.outcomes.map(words).filter((c) => c !== "");
  if (outcomes.length < L.minOutcomes) return fail(`A prediction needs at least ${L.minOutcomes} outcomes.`);
  if (outcomes.length > L.maxOutcomes) return fail(`Twitch allows at most ${L.maxOutcomes} outcomes.`);
  const long = outcomes.findIndex((c) => chars(c) > L.outcome);
  if (long >= 0) return fail(`Outcome ${long + 1} is too long: each can be at most ${L.outcome} characters.`);
  if (new Set(outcomes.map((c) => c.toLowerCase())).size !== outcomes.length) return fail("Two outcomes are the same. Change one of them.");
  if (!Number.isInteger(draft.seconds) || draft.seconds < L.minSeconds || draft.seconds > L.maxSeconds)
    return fail("Viewers can predict for 1 second to 30 minutes.");
  return ok({ question, outcomes, seconds: draft.seconds });
}

// ---------------------------------------------------------------- what Twitch says is running

const id = z.string().min(1).max(64);
const count = z.number().int().min(0).max(1_000_000_000_000);
const epoch = z.number().int().nonnegative();
const name = z.string().min(1).max(64);

export const pollChoiceSchema = z.object({
  id,
  title: z.string().max(POLL_LIMITS.choice * 2),
  /** Every vote, channel point votes included, as Twitch counts them. */
  votes: count,
  /** Of those, votes bought with channel points. */
  pointsVotes: count,
});
export type PollChoice = z.output<typeof pollChoiceSchema>;

export const POLL_STATUSES = ["running", "ended", "removed"] as const;

export const pollSchema = z.object({
  id,
  question: z.string().max(POLL_LIMITS.question * 2),
  choices: z.array(pollChoiceSchema).min(1).max(POLL_LIMITS.maxChoices),
  /**
   * "running"; "ended" (time up, or ended early); "removed": Twitch's moderation took it down, so it
   * has no result.
   */
  status: z.enum(POLL_STATUSES),
  /** Ended and taken out of chat ("End and take it out of chat"). */
  archived: z.boolean(),
  /** Channel points for each extra vote, or null when extra votes are off. */
  pointsPerVote: z.number().int().min(0).max(10_000_000).nullable(),
  startedAt: epoch,
  /** When voting closes (Twitch's end time). */
  endsAt: epoch,
  endedAt: epoch.nullable(),
  /** Started from ShowSteward (the card, a deck button or a rule) rather than on Twitch's site. */
  startedHere: z.boolean(),
});
export type Poll = z.output<typeof pollSchema>;

export const PREDICTION_COLOURS = ["blue", "pink"] as const;

export const predictionOutcomeSchema = z.object({
  id,
  title: z.string().max(PREDICTION_LIMITS.outcome * 2),
  /** Channel points put on it. */
  points: count,
  /** People who chose it. */
  people: count,
  /** Twitch's colour for it. */
  colour: z.enum(PREDICTION_COLOURS),
});
export type PredictionOutcome = z.output<typeof predictionOutcomeSchema>;

export const PREDICTION_STATUSES = ["open", "locked", "paid", "cancelled"] as const;

export const predictionSchema = z.object({
  id,
  question: z.string().max(PREDICTION_LIMITS.question * 2),
  outcomes: z.array(predictionOutcomeSchema).min(1).max(PREDICTION_LIMITS.maxOutcomes),
  /** "open" (viewers can predict), "locked", "paid" (a winner was picked) or "cancelled" (points went back). */
  status: z.enum(PREDICTION_STATUSES),
  startedAt: epoch,
  /** When Twitch stops taking predictions. */
  locksAt: epoch,
  lockedAt: epoch.nullable(),
  endedAt: epoch.nullable(),
  winnerId: id.nullable(),
  /** D-33 "Biggest win: alexplays, 2,300 points", from Twitch's top predictors on the winning outcome. */
  biggestWin: z.object({ name, points: count }).nullable(),
  startedHere: z.boolean(),
});
export type Prediction = z.output<typeof predictionSchema>;

/** Who won the points of a paid prediction: the same words where it is paid out and on the card (D-33). */
export function paidOutWords(p: Prediction): string {
  const count = (value: number, one: string, many: string): string => `${value.toLocaleString("en-GB")} ${value === 1 ? one : many}`;
  const winner = p.outcomes.find((o) => o.id === p.winnerId);
  const total = count(
    p.outcomes.reduce((a, o) => a + o.points, 0),
    "point",
    "points",
  );
  if (!winner || winner.people === 0) return `Nobody chose "${winner?.title ?? "the winner"}", so nobody won points.`;
  if (winner.people === 1) return `1 person won all ${total}.`;
  return `${count(winner.people, "person", "people")} shared ${total}.`;
}

/** Whether the card can start things, and why not. */
export const pollsReadySchema = z.object({
  signedIn: z.boolean(),
  /** The channel account has the "polls" permission (starting, ending and reading polls and predictions). */
  permission: z.boolean(),
  /** Twitch's broadcaster type: polls and predictions are for Affiliates and Partners. Null while not known. */
  channel: z.enum(["affiliate", "partner", "other"]).nullable(),
});

/** `polls.get` and the `polls.state` topic. */
export const pollsStateSchema = z.object({
  /** The poll running now, or the last one (its result stays on the card until the next). */
  poll: pollSchema.nullable(),
  prediction: predictionSchema.nullable(),
  /** "Recent questions", newest first. */
  recentPolls: z.array(pollDraftSchema).max(POLL_LIMITS.recent),
  recentPredictions: z.array(predictionDraftSchema).max(PREDICTION_LIMITS.recent),
  ready: pollsReadySchema,
  /** D-32 "Hide it on stream": the one running is hidden on the overlay but still runs on Twitch. */
  hiddenOnStream: z.object({ poll: z.boolean(), prediction: z.boolean() }),
});
export type PollsState = z.output<typeof pollsStateSchema>;

// ---------------------------------------------------------------- method shapes

/** Why something could not be done, for the card's banners (D-32, D-33). */
export const POLL_PROBLEMS = ["not-signed-in", "permission", "not-affiliate", "running", "points-off", "automod", "invalid", "twitch"] as const;
export type PollProblem = (typeof POLL_PROBLEMS)[number];

/** Never fails as a call: the result says what happened. */
export const pollsResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), done: z.string().max(300) }),
  z.object({
    ok: z.literal(false),
    reason: z.string().max(500),
    problem: z.enum(POLL_PROBLEMS),
    /** The permission to ask for, when that is what is missing. */
    feature: twitchFeatureSchema.nullable(),
  }),
]);
export type PollsResult = z.output<typeof pollsResultSchema>;

/** "End now" (keep the result in chat) or "End and take it out of chat". */
export const pollEndParamsSchema = z.object({ removeFromChat: z.boolean() });
export const pollsHideParamsSchema = z.object({ kind: z.enum(["poll", "prediction"]), hidden: z.boolean() });
export const predictionPayOutParamsSchema = z.object({ outcomeId: id });
/** S-O17 and S-O18 "Test in OBS": a sample on the overlay, nothing on Twitch. */
export const pollsTestParamsSchema = z.object({ widget: z.enum(LIVE_TWITCH_WIDGETS) });

// ---------------------------------------------------------------- shares

/**
 * Whole-number percentages that add up to 100 (largest remainder), for bars and labels: 58, 39
 * and 29 votes are 46%, 31% and 23%. All zero when nothing has been counted yet.
 */
export function shares(values: readonly number[]): number[] {
  const total = values.reduce((a, b) => a + Math.max(0, b), 0);
  if (total <= 0) return values.map(() => 0);
  const exact = values.map((v) => (Math.max(0, v) * 100) / total);
  const out = exact.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const order = exact.map((v, i) => ({ i, r: v - Math.floor(v) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    out[i]! += 1;
    left--;
  }
  return out;
}

/** The indexes of the most voted choices (a tie lights each). Empty when nobody voted. */
export function leaders(values: readonly number[]): number[] {
  const most = Math.max(0, ...values);
  if (most <= 0) return [];
  return values.flatMap((v, i) => (v === most ? [i] : []));
}

// ---------------------------------------------------------------- the widgets' own settings (S-O17, S-O18)

export const POLL_WIDGET_LIMITS = {
  label: 30,
  minWinnerSeconds: 3,
  maxWinnerSeconds: 60,
  /** "Text size", a percentage of the theme's size. */
  minTextSize: 50,
  maxTextSize: 200,
} as const;

export interface PollWidgetSettings {
  /** "Label above the question"; empty: no label. */
  readonly label: string;
  /** "Show each choice's share". */
  readonly share: "percent" | "votes" | "both";
  readonly showTimeLeft: boolean;
  readonly showTotal: boolean;
  /** "Show the winner for", seconds. */
  readonly winnerSeconds: number;
  /** "Polls started on Twitch too"; off: only polls started from ShowSteward show. */
  readonly twitchToo: boolean;
  readonly textSize: number;
}

export interface PredictionWidgetSettings {
  readonly label: string;
  /** "Under each outcome": points and people. */
  readonly showPoints: boolean;
  readonly showPeople: boolean;
  /** "Two outcomes are drawn in": the theme's two colours, or Twitch's blue and pink. */
  readonly colours: "theme" | "twitch";
  readonly showLockTime: boolean;
  readonly winnerSeconds: number;
  /** "When it's cancelled": say points were returned (for the winner time), or just hide it. */
  readonly whenCancelled: "say" | "hide";
  readonly textSize: number;
}

export interface HypeTrainWidgetSettings {
  readonly showTimeLeft: boolean;
  /** "Under the bar": top cheerer and top gifter, how far to the next level only, or nothing. */
  readonly under: "tops" | "progress" | "nothing";
  /** "Say who it is shared with". */
  readonly sayShared: boolean;
  /** "Label special trains" (Golden Kappa and the other kinds Twitch sends). */
  readonly labelSpecial: boolean;
  readonly textSize: number;
}

export const POLL_WIDGET_DEFAULTS: PollWidgetSettings = {
  label: "Poll",
  share: "percent",
  showTimeLeft: true,
  showTotal: true,
  winnerSeconds: 10,
  twitchToo: true,
  textSize: 100,
};

export const PREDICTION_WIDGET_DEFAULTS: PredictionWidgetSettings = {
  label: "Prediction",
  showPoints: true,
  showPeople: true,
  colours: "theme",
  showLockTime: true,
  winnerSeconds: 10,
  whenCancelled: "say",
  textSize: 100,
};

export const HYPE_TRAIN_WIDGET_DEFAULTS: HypeTrainWidgetSettings = {
  showTimeLeft: true,
  under: "tops",
  sayShared: true,
  labelSpecial: true,
  textSize: 100,
};

type Raw = Readonly<Record<string, unknown>>;
const whole = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const bool = (v: unknown): v is boolean => typeof v === "boolean";

function checkCommon(p: Record<string, unknown>, keys: readonly string[]): string | null {
  const L = POLL_WIDGET_LIMITS;
  for (const key of keys) if (!bool(p[key])) return `${key} must be true or false`;
  if ("label" in p && (typeof p.label !== "string" || p.label.length > L.label)) return `label must be text of up to ${L.label} characters`;
  if ("winnerSeconds" in p && !whole(p.winnerSeconds, L.minWinnerSeconds, L.maxWinnerSeconds))
    return `winnerSeconds must be a whole number from ${L.minWinnerSeconds} to ${L.maxWinnerSeconds}`;
  if (!whole(p.textSize, L.minTextSize, L.maxTextSize)) return `textSize must be a whole number from ${L.minTextSize} to ${L.maxTextSize}`;
  return null;
}

/** A Poll widget's settings from its props, defaults filled in. Never throws. */
export function parsePollWidgetSettings(raw: Raw): Result<PollWidgetSettings> {
  const p = { ...POLL_WIDGET_DEFAULTS, ...raw } as Record<string, unknown>;
  const problem = checkCommon(p, ["showTimeLeft", "showTotal", "twitchToo"]);
  if (problem) return fail(problem);
  if (p.share !== "percent" && p.share !== "votes" && p.share !== "both") return fail('share must be "percent", "votes" or "both"');
  const v = p as unknown as PollWidgetSettings;
  return ok({
    label: v.label,
    share: v.share,
    showTimeLeft: v.showTimeLeft,
    showTotal: v.showTotal,
    winnerSeconds: v.winnerSeconds,
    twitchToo: v.twitchToo,
    textSize: v.textSize,
  });
}

/** A Prediction widget's settings from its props, defaults filled in. Never throws. */
export function parsePredictionWidgetSettings(raw: Raw): Result<PredictionWidgetSettings> {
  const p = { ...PREDICTION_WIDGET_DEFAULTS, ...raw } as Record<string, unknown>;
  const problem = checkCommon(p, ["showPoints", "showPeople", "showLockTime"]);
  if (problem) return fail(problem);
  if (p.colours !== "theme" && p.colours !== "twitch") return fail('colours must be "theme" or "twitch"');
  if (p.whenCancelled !== "say" && p.whenCancelled !== "hide") return fail('whenCancelled must be "say" or "hide"');
  const v = p as unknown as PredictionWidgetSettings;
  return ok({
    label: v.label,
    showPoints: v.showPoints,
    showPeople: v.showPeople,
    colours: v.colours,
    showLockTime: v.showLockTime,
    winnerSeconds: v.winnerSeconds,
    whenCancelled: v.whenCancelled,
    textSize: v.textSize,
  });
}

/** A Hype train bar's settings from its props, defaults filled in. Never throws. */
export function parseHypeTrainWidgetSettings(raw: Raw): Result<HypeTrainWidgetSettings> {
  const p = { ...HYPE_TRAIN_WIDGET_DEFAULTS, ...raw } as Record<string, unknown>;
  const problem = checkCommon(p, ["showTimeLeft", "sayShared", "labelSpecial"]);
  if (problem) return fail(problem);
  if (p.under !== "tops" && p.under !== "progress" && p.under !== "nothing") return fail('under must be "tops", "progress" or "nothing"');
  const v = p as unknown as HypeTrainWidgetSettings;
  return ok({ showTimeLeft: v.showTimeLeft, under: v.under, sayShared: v.sayShared, labelSpecial: v.labelSpecial, textSize: v.textSize });
}

// ---------------------------------------------------------------- what the Core puts in the widgets' props

const title = z.string().max(120);

/**
 * The Poll widget's `poll` prop while one shows (O-17). `phase` "live" while voting is open, then
 * "result" for the widget's winner time. Absent: nothing shows.
 */
export const pollOnStreamSchema = z.object({
  id,
  question: title,
  choices: z
    .array(z.object({ title, votes: count }))
    .min(1)
    .max(POLL_LIMITS.maxChoices),
  /** When voting closes; the widget counts down to it. */
  endsAt: epoch,
  phase: z.enum(["live", "result"]),
  /** From "Test in OBS": a sample, nothing on Twitch. */
  test: z.boolean().optional(),
});
export type PollOnStream = z.output<typeof pollOnStreamSchema>;

/** The Prediction widget's `prediction` prop while one shows (O-18). */
export const predictionOnStreamSchema = z.object({
  id,
  question: title,
  outcomes: z
    .array(z.object({ title, points: count, people: count }))
    .min(1)
    .max(PREDICTION_LIMITS.maxOutcomes),
  locksAt: epoch,
  /** "open", "locked", "result" (the winner, for the winner time) or "cancelled" ("Cancelled, points returned"). */
  phase: z.enum(["open", "locked", "result", "cancelled"]),
  /** The winning outcome's index, in "result". */
  winner: z.number().int().min(0).max(PREDICTION_LIMITS.maxOutcomes).nullable(),
  test: z.boolean().optional(),
});
export type PredictionOnStream = z.output<typeof predictionOnStreamSchema>;

/** The Hype train bar's `train` prop while a train runs (O-19). */
export const hypeTrainOnStreamSchema = z.object({
  id,
  level: z.number().int().min(1).max(1000),
  /** Points towards the next level so far, and what it needs. */
  progress: count,
  goal: count,
  /** Twitch's end time; null when Twitch has not said. */
  endsAt: epoch.nullable(),
  /** The top cheerer and top gifter as Twitch reports them; anonymous gifts are never named. */
  topBits: name.nullable(),
  topSubs: name.nullable(),
  /** The other channels when channels share one train. */
  sharedWith: z.array(name).max(10),
  /** Twitch's kind: "regular", "golden_kappa", "treasure", ... */
  kind: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/),
  /** When the last new level was reached: the level number pulses for a moment after it. */
  levelUpAt: epoch.nullable(),
  test: z.boolean().optional(),
});
export type HypeTrainOnStream = z.output<typeof hypeTrainOnStreamSchema>;

/** "Golden Kappa" for "golden_kappa"; null for a regular train. */
export function hypeTrainKindLabel(kind: string): string | null {
  if (kind === "regular" || kind === "") return null;
  if (kind === "golden_kappa") return "Golden Kappa";
  const spaced = kind.replace(/_/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
