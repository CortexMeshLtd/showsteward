/**
 * The Poll (O-17) and Prediction (O-18) widgets: a Twitch poll or prediction while it runs, with a
 * live bar for each choice, then the winner for the widget's winner time, then gone (decision
 * record 40). Settings in S-O17.
 *
 * The Core puts what is running into the props (`poll` or `prediction`, packages/protocol/src/polls.ts)
 * and takes it away when the winner time is over, so this widget only says what it is given, in the theme's
 * HTML (../themes/classic/polls.ts):
 *   poll        phase "live": each choice's share, "126 votes" and "1:12 left" (counting down);
 *               phase "result": the most voted choice won (a tie: each), the others lost, "Final result".
 *   prediction  phase "open": each outcome's share of the points, its points and people, and
 *               "Locks in 0:48"; "locked"; "result": who won and "41 people share the points";
 *               "cancelled": "Cancelled, points returned". Two outcomes take two colours (the
 *               theme's, or Twitch's blue and pink); three or more share one.
 *
 * Props: the settings (parsePollWidgetSettings, parsePredictionWidgetSettings) and the live prop.
 */
import {
  leaders,
  parsePollWidgetSettings,
  parsePredictionWidgetSettings,
  pollOnStreamSchema,
  predictionOnStreamSchema,
  shares,
  type DrawnTheme,
  type PollOnStream,
  type PollWidgetSettings,
  type PredictionOnStream,
  type PredictionWidgetSettings,
  type Result,
} from "@showsteward/protocol";
import { themeDrawn } from "../looks/drawings.js";
import { lookItem } from "../looks/look-now.js";
import { clockWords, mountLiveCard, numberWords, untilNextSecond, type LiveCardView } from "./live-card.js";
import { parseLook, plainTheme, type OverlayLook } from "./look.js";
import { classesOf, secondsOf, type CardNow } from "./on-show.js";
import type { RawProps, WidgetDefinition } from "./types.js";

export interface PollProps extends PollWidgetSettings {
  readonly poll: PollOnStream | null;
}

export interface PredictionProps extends PredictionWidgetSettings {
  /** For a page with no theme of its own to ask, such as the Studio's words beside a preview. */
  readonly look: OverlayLook;
  readonly prediction: PredictionOnStream | null;
}

/** Twitch's own prediction colours, blue then pink (S-O17 "Twitch's blue and pink"). */
export const TWITCH_PREDICTION_COLOURS = ["#387aff", "#f5009b"] as const;

function live<T>(raw: unknown, schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } }, name: string): Result<T | null> {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  const parsed = schema.safeParse(raw);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, error: `${name} must be a ${name} as the Core sends it` };
}

export function parsePollProps(raw: RawProps): Result<PollProps> {
  const { poll: rawPoll, ...rest } = raw;
  const settings = parsePollWidgetSettings(rest);
  if (!settings.ok) return settings;
  const poll = live<PollOnStream>(rawPoll, pollOnStreamSchema, "poll");
  if (!poll.ok) return poll;
  return { ok: true, value: { ...settings.value, poll: poll.value } };
}

export function parsePredictionProps(raw: RawProps): Result<PredictionProps> {
  const look = parseLook(raw);
  if (!look.ok) return look;
  const { prediction: rawPrediction, ...rest } = raw;
  const settings = parsePredictionWidgetSettings(rest);
  if (!settings.ok) return settings;
  const prediction = live<PredictionOnStream>(rawPrediction, predictionOnStreamSchema, "prediction");
  if (!prediction.ok) return prediction;
  return { ok: true, value: { ...settings.value, look: look.value, prediction: prediction.value } };
}

/** What the card says beside the small words of its label, and how it is drawn, that both kinds share. */
const cardLook = (label: string, ended: boolean, question: string, test: boolean | undefined, textSize: number) => ({
  texts: { label: labelWords(label, ended), question, test: test ? "Test" : "" },
  size: textSize === 100 ? null : textSize / 100,
  align: "left",
  bySide: true as const,
});
/** What each choice says, for `.new`: only a change that can be seen is one. */
const choicesSay = (items: CardNow["lists"]): string => JSON.stringify(Object.values(items ?? {}).map((list) => list.map((i) => [i.texts, i.vars])));

/** "Poll", then "Poll · result". */
const labelWords = (label: string, ended: boolean): string => (label === "" ? "" : ended ? `${label} · result` : label);

const plural = (n: number, one: string, many = `${one}s`): string => `${numberWords(n)} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------- poll

const pollFigure = (p: PollProps, votes: number, share: number): string =>
  p.share === "votes" ? plural(votes, "vote") : p.share === "both" ? `${plural(votes, "vote")} · ${share}%` : `${share}%`;
const pollStatus = (p: PollProps, now: number): string =>
  p.poll!.phase === "result" ? "Final result" : p.showTimeLeft ? `${clockWords(p.poll!.endsAt - now)} left` : "";

export function pollNow(p: PollProps, now: number): CardNow {
  const { phase, question, choices, endsAt, test } = p.poll!;
  const ended = phase === "result";
  const { texts, ...rest } = cardLook(p.label, ended, question, test, p.textSize);
  const votes = choices.map((c) => c.votes);
  const share = shares(votes);
  const won = new Set(ended ? leaders(votes) : []);
  const left = !ended && p.showTimeLeft ? endsAt - now : null;
  const lists = {
    choice: choices.map((choice, i) => ({
      ...lookItem(String(i), { name: choice.title, share: pollFigure(p, choice.votes, share[i]!) }, ended ? [won.has(i) ? "won" : "lost"] : []),
      vars: { "--percent": share[i]! },
    })),
  };
  const total = votes.reduce((a, b) => a + b, 0);
  return {
    ...rest,
    texts: { ...texts, votes: p.showTotal ? plural(total, "vote") : "", time: left === null ? "" : clockWords(left), status: pollStatus(p, now) },
    vars: { "--seconds": left === null ? 0 : secondsOf(left) },
    classes: [ended ? "ended" : "open"],
    newness: choicesSay(lists),
    lists,
  };
}

const pollView: LiveCardView<PollProps> = {
  key: (p) => (p.poll ? `${p.poll.id}\n${p.poll.test ? "t" : ""}` : null),
  nextTick: (p, now) => (p.poll && p.poll.phase === "live" && p.showTimeLeft ? untilNextSecond(p.poll.endsAt, now) : null),
  says: pollNow,
};

// ---------------------------------------------------------------- prediction

const pointsInAll = (pr: PredictionOnStream): string => `${numberWords(pr.outcomes.reduce((a, o) => a + o.points, 0))} points in all`;

function predictionStatus(p: PredictionProps, now: number): string {
  const pr = p.prediction!;
  switch (pr.phase) {
    case "open":
      return p.showLockTime ? `Locks in ${clockWords(pr.locksAt - now)}` : "";
    case "locked":
      return "Locked";
    case "result": {
      const people = pr.winner !== null ? (pr.outcomes[pr.winner]?.people ?? 0) : 0;
      return people === 1 ? "1 person gets the points" : `${numberWords(people)} people share the points`;
    }
    case "cancelled":
      return "Cancelled, points returned";
  }
}

/** One colour for each of two outcomes, and the same for all of any other number. */
function outcomeColours({ colours, prediction }: PredictionProps, { parts, knobs }: DrawnTheme): readonly string[] {
  const { accent, borderColour, borderWidth } = parts.widgets;
  const main = knobs["--ss-x-first"] ?? (borderWidth > 0 ? borderColour : accent);
  const { outcomes } = prediction!;
  if (outcomes.length !== 2) return outcomes.map(() => main);
  return colours === "twitch" ? TWITCH_PREDICTION_COLOURS : [main, knobs["--ss-x-second"] ?? accent];
}

export function predictionNow(p: PredictionProps, now: number, theme: DrawnTheme = themeDrawn(plainTheme(p.look))): CardNow {
  const pr = p.prediction!;
  const ended = pr.phase === "result";
  const { texts, ...rest } = cardLook(p.label, ended, pr.question, pr.test, p.textSize);
  const share = shares(pr.outcomes.map((o) => o.points));
  const left = pr.phase === "open" && p.showLockTime ? pr.locksAt - now : null;
  const colours = outcomeColours(p, theme);
  const lists = {
    outcome: pr.outcomes.map((o, i) => {
      const texts = {
        name: o.title,
        share: `${share[i]}%`,
        points: p.showPoints ? plural(o.points, "point") : "",
        people: p.showPeople ? plural(o.people, "person", "people") : "",
      };
      return {
        ...lookItem(String(i), texts, ended ? [pr.winner === i ? "won" : "lost"] : []),
        vars: { "--percent": share[i]! },
        colours: { "--colour": colours[i]! },
      };
    }),
  };
  return {
    ...rest,
    texts: { ...texts, points: pointsInAll(pr), time: left === null ? "" : clockWords(left), status: predictionStatus(p, now) },
    vars: { "--seconds": left === null ? 0 : secondsOf(left) },
    classes: classesOf({ open: pr.phase === "open", locked: pr.phase === "locked", ended, cancelled: pr.phase === "cancelled" }),
    newness: choicesSay(lists),
    lists,
  };
}

const predictionView: LiveCardView<PredictionProps> = {
  key: (p) =>
    p.prediction && !(p.prediction.phase === "cancelled" && p.whenCancelled === "hide") ? `${p.prediction.id}\n${p.prediction.test ? "t" : ""}` : null,
  nextTick: (p, now) => (p.prediction && p.prediction.phase === "open" && p.showLockTime ? untilNextSecond(p.prediction.locksAt, now) : null),
  says: predictionNow,
};

export const poll: WidgetDefinition<PollProps> = {
  type: "poll",
  props: parsePollProps,
  mount: (ctx, props) => mountLiveCard(ctx, props, pollView),
};

export const prediction: WidgetDefinition<PredictionProps> = {
  type: "prediction",
  props: parsePredictionProps,
  mount: (ctx, props) => mountLiveCard(ctx, props, predictionView),
};
