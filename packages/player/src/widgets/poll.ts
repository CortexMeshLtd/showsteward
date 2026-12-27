/**
 * The Poll (O-17) and Prediction (O-18) widgets: a Twitch poll or prediction while it runs, with a
 * live bar for each choice, then the winner for the widget's winner time, then gone (decision
 * record 40). Settings in S-O17.
 *
 * The Core puts what is running into the props (`poll` or `prediction`, packages/protocol/src/polls.ts)
 * and takes it away when the winner time is over, so this widget only draws what it is given:
 *   poll        phase "live": each choice's share, "126 votes" and "1:12 left" (counting down);
 *               phase "result": the most voted choice lit with "Winner" (a tie lights each), the
 *               others dimmed, "Final result".
 *   prediction  phase "open": each outcome's share of the points, its points and people, and
 *               "Locks in 0:48"; "locked"; "result": the winner lit with "Won" and "41 people share
 *               the points"; "cancelled": "Cancelled, points returned". Two outcomes take two
 *               colours (the theme's, or Twitch's blue and pink); three or more share one.
 *
 * Props: the settings (parsePollWidgetSettings, parsePredictionWidgetSettings), `look`, and the
 * live prop. Every string goes in as text.
 */
import {
  leaders,
  parsePollWidgetSettings,
  parsePredictionWidgetSettings,
  pollOnStreamSchema,
  predictionOnStreamSchema,
  shares,
  type PollOnStream,
  type PollWidgetSettings,
  type PredictionOnStream,
  type PredictionWidgetSettings,
  type Result,
} from "@showsteward/protocol";
import { buildMark } from "./icon.js";
import { clockWords, el, mountLiveCard, numberWords, testTag, untilNextSecond, type LiveCardView } from "./live-card.js";
import { parseLook, type OverlayLook } from "./look.js";
import { classesOf, secondsOf, type CardNow } from "./on-show.js";
import { lookItem } from "../looks/look-now.js";
import type { RawProps, WidgetDefinition } from "./types.js";

export interface PollProps extends PollWidgetSettings {
  readonly look: OverlayLook;
  readonly poll: PollOnStream | null;
}

export interface PredictionProps extends PredictionWidgetSettings {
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
  const look = parseLook(raw);
  if (!look.ok) return look;
  const { poll: rawPoll, ...rest } = raw;
  const settings = parsePollWidgetSettings(rest);
  if (!settings.ok) return settings;
  const poll = live<PollOnStream>(rawPoll, pollOnStreamSchema, "poll");
  if (!poll.ok) return poll;
  return { ok: true, value: { ...settings.value, look: look.value, poll: poll.value } };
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
});
/** What each choice says, for `.new`: only a change that can be seen is one. */
const choicesSay = (items: CardNow["lists"]): string => JSON.stringify(Object.values(items ?? {}).map((list) => list.map((i) => [i.texts, i.vars])));

/** "Poll", then "Poll · result". */
const labelWords = (label: string, ended: boolean): string => (label === "" ? "" : ended ? `${label} · result` : label);

const plural = (n: number, one: string, many = `${one}s`): string => `${numberWords(n)} ${n === 1 ? one : many}`;

/** The card, its label ("Poll", "Poll · result") with the Test tag, and the question. */
function cardTop(doc: Document, label: string, question: string, test: boolean | undefined): HTMLElement {
  const card = el(doc, "div", "ss-card ss-live__card");
  if (label !== "" || test) {
    const lab = el(doc, "div", "ss-card__label ss-live__label");
    if (label !== "") lab.append(el(doc, "span", "ss-live__label-text", label));
    if (test) lab.append(testTag(doc));
    card.append(lab);
  }
  card.append(el(doc, "div", "ss-live__q", question));
  return card;
}

/** One choice or outcome: its title (with the Winner mark), its figure, and its bar. */
function choiceRow(doc: Document, title: string, figure: string, share: number, mark: string | null): HTMLElement {
  const row = el(doc, "div", "ss-live__ch");
  const top = el(doc, "div", "ss-live__t");
  const name = el(doc, "span", "ss-live__title", title);
  if (mark) {
    const won = el(doc, "span", "ss-live__won");
    won.append(buildMark(doc, "check", "ss-live__mark"), doc.createTextNode(mark));
    name.append(won);
  }
  top.append(name, el(doc, "em", "ss-live__share", figure));
  const bar = el(doc, "div", "ss-live__bar");
  const fill = el(doc, "i", "ss-live__fill");
  fill.style.setProperty("--ss-live-p", `${share}%`);
  bar.append(fill);
  row.append(top, bar);
  return row;
}

function footer(doc: Document, left: string, right: string | HTMLElement): HTMLElement {
  const ft = el(doc, "div", "ss-live__ft");
  const l = el(doc, "span", "ss-live__ft-left", left);
  const r = el(doc, "span", "ss-live__ft-right");
  if (typeof right === "string") r.textContent = right;
  else r.append(right);
  l.hidden = left === "";
  ft.append(l, r);
  return ft;
}

// ---------------------------------------------------------------- poll

const pollFigure = (p: PollProps, votes: number, share: number): string =>
  p.share === "votes" ? plural(votes, "vote") : p.share === "both" ? `${plural(votes, "vote")} · ${share}%` : `${share}%`;
const pollStatus = (p: PollProps, now: number): string =>
  p.poll!.phase === "result" ? "Final result" : p.showTimeLeft ? `${clockWords(p.poll!.endsAt - now)} left` : "";

const pollView: LiveCardView<PollProps> = {
  className: "ss-poll",
  key: (p) => (p.poll ? `${p.poll.id}\n${p.poll.test ? "t" : ""}` : null),
  nextTick: (p, now) => (p.poll && p.poll.phase === "live" && p.showTimeLeft ? untilNextSecond(p.poll.endsAt, now) : null),
  build(doc, p, now) {
    const poll = p.poll!;
    const result = poll.phase === "result";
    const card = cardTop(doc, labelWords(p.label, result), poll.question, poll.test);
    card.dataset.phase = poll.phase;
    const votes = poll.choices.map((c) => c.votes);
    const share = shares(votes);
    const won = new Set(result ? leaders(votes) : []);
    poll.choices.forEach((choice, i) => {
      const row = choiceRow(doc, choice.title, pollFigure(p, choice.votes, share[i]!), share[i]!, won.has(i) ? "Winner" : null);
      if (result) row.classList.add(won.has(i) ? "is-win" : "is-lose");
      card.append(row);
    });
    const total = votes.reduce((a, b) => a + b, 0);
    const right = pollStatus(p, now);
    if (p.showTotal || right !== "") card.append(footer(doc, p.showTotal ? plural(total, "vote") : "", right));
    return card;
  },
  look(p, now) {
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
  },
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

/** The colour the built-in card's bar for it has: the theme's own, or Twitch's (player.css). Null where styles can't be read. */
function outcomeColour(root: HTMLElement | undefined, i: number): string | null {
  const row = root?.querySelectorAll?.(".ss-live__card:not(.is-going) > .ss-live__ch")[i];
  const style = row && root?.ownerDocument.defaultView?.getComputedStyle(row);
  const colour = style && (style.getPropertyValue("--ss-live-colour") || style.getPropertyValue("--ss-accent")).trim();
  return colour && /^#[0-9a-f]{6}$/i.test(colour) ? colour : null;
}

/** Four outcomes fill the box a prediction is given; Twitch allows ten. How much smaller they are drawn, so none is off the stream. */
export const outcomesFit = (outcomes: number): number => Math.min(1, Math.round((19.6 / (6.6 + 3.25 * outcomes)) * 100) / 100);

const predictionView: LiveCardView<PredictionProps> = {
  className: "ss-pred",
  key: (p) =>
    p.prediction && !(p.prediction.phase === "cancelled" && p.whenCancelled === "hide") ? `${p.prediction.id}\n${p.prediction.test ? "t" : ""}` : null,
  nextTick: (p, now) => (p.prediction && p.prediction.phase === "open" && p.showLockTime ? untilNextSecond(p.prediction.locksAt, now) : null),
  build(doc, p, now) {
    const pr = p.prediction!;
    const result = pr.phase === "result";
    const card = cardTop(doc, labelWords(p.label, result), pr.question, pr.test);
    card.dataset.phase = pr.phase;
    const two = pr.outcomes.length === 2;
    card.dataset.colours = two ? p.colours : "one";
    if (outcomesFit(pr.outcomes.length) < 1) card.style.setProperty("--ss-live-fit", String(outcomesFit(pr.outcomes.length)));
    if (two && p.colours === "twitch") {
      card.style.setProperty("--ss-pred-c1", TWITCH_PREDICTION_COLOURS[0]);
      card.style.setProperty("--ss-pred-c2", TWITCH_PREDICTION_COLOURS[1]);
    }
    const share = shares(pr.outcomes.map((o) => o.points));
    pr.outcomes.forEach((o, i) => {
      const win = result && pr.winner === i;
      const row = choiceRow(doc, o.title, `${share[i]}%`, share[i]!, win ? "Won" : null);
      if (two) row.classList.add(i === 0 ? "is-c1" : "is-c2");
      if (result) row.classList.add(win ? "is-win" : "is-lose");
      if (p.showPoints || p.showPeople) {
        const under = el(doc, "div", "ss-live__ft ss-live__under");
        if (p.showPoints) under.append(el(doc, "span", "ss-live__points", plural(o.points, "point")));
        if (p.showPeople) under.append(el(doc, "span", "ss-live__people", plural(o.people, "person", "people")));
        row.append(under);
      }
      card.append(row);
    });
    const status = predictionStatus(p, now);
    let right: string | HTMLElement = status;
    if (pr.phase === "locked") {
      right = el(doc, "span", "ss-live__lock");
      right.append(buildMark(doc, "lock", "ss-live__mark"), doc.createTextNode(status));
    }
    card.append(footer(doc, pointsInAll(pr), right));
    return card;
  },
  look(p, now, root) {
    const pr = p.prediction!;
    const ended = pr.phase === "result";
    const { texts, ...rest } = cardLook(p.label, ended, pr.question, pr.test, p.textSize);
    const share = shares(pr.outcomes.map((o) => o.points));
    const left = pr.phase === "open" && p.showLockTime ? pr.locksAt - now : null;
    const lists = {
      outcome: pr.outcomes.map((o, i) => {
        const colour = outcomeColour(root, i);
        const texts = {
          name: o.title,
          share: `${share[i]}%`,
          points: p.showPoints ? plural(o.points, "point") : "",
          people: p.showPeople ? plural(o.people, "person", "people") : "",
        };
        return {
          ...lookItem(String(i), texts, ended ? [pr.winner === i ? "won" : "lost"] : []),
          vars: { "--percent": share[i]! },
          ...(colour ? { colours: { "--colour": colour } } : {}),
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
  },
};

export const pollNow = (props: PollProps, now: number): CardNow => pollView.look(props, now);
export const predictionNow = (props: PredictionProps, now: number): CardNow => predictionView.look(props, now);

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
