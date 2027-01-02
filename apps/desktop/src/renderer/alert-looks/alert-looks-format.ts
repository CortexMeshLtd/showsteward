/** Words and small sums for alerts' HTML in the Studio (S-O67 to S-O77, decisions 72 and 76). Pure, so it is tested alone. */
import {
  ALERT_LOOK_KINDS,
  ALERT_LOOK_VALUES,
  ALERT_LOOK_WORDS,
  LONG_NAME_LETTERS,
  LOOK_OWN_WAY,
  alertNoun,
  alertNouns,
  alertType,
  isHidden,
  type AlertCardFault,
  type AlertLookAlert,
  type AlertLookKind,
  type AlertLookNow,
  type AlertLookState,
  type AlertsTried,
  type AnyAlertKey,
  type LookOwnWay,
  type LookSummary,
} from "@showsteward/protocol";
import type { PreviewedLook } from "../overlays/look-preview.js";
import type { CheckRow } from "../overlays/looks-format.js";
import { timeOfDay } from "../clock.js";
import { tenths, type AlertTimes } from "./alert-clock.js";
import type { AlertNow, AlertTry } from "./alert-view.js";

/** The kinds as they are, with nothing left out of their types. */
export const KINDS: Readonly<Record<AnyAlertKey, AlertLookKind>> = ALERT_LOOK_KINDS;
export const KIND_KEYS = Object.keys(ALERT_LOOK_KINDS) as AnyAlertKey[];

const aOrAn = (words: string): string => (/^[aeiou]/i.test(words) ? "an" : "a");

/** "a", "a and b", "a, b and c". */
export const listed = (names: readonly string[]): string => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)!}`);

// ---------------------------------------------------------------- which HTML

export const lookById = (looks: readonly LookSummary[], id: string | null | undefined): LookSummary | null => looks.find((l) => l.id === id) ?? null;
/** An alert, or one of its sizes: by its number, with the words of what it is for ("Tier 2"). */
export interface AlertSizeNow {
  readonly type: AnyAlertKey;
  readonly variation: { readonly number: number; readonly words: string } | null;
}
/** Viewers see none of this HTML's words in the alert, so it has the built-in card on stream. */
export function hidesIt({ hides = [] }: Pick<LookSummary, "hides">, { type, variation }: AlertSizeNow): boolean {
  // The tier its made-up one has, where the size is for none.
  const tier = /^Tier ([123])/.exec(variation?.words ?? "")?.[1] ?? alertType(type)?.sample.tier;
  return isHidden(hides, type, [...(tier ? [`tier-${tier}`] : []), ...(variation ? [`variation-${variation.number}`] : [])]);
}
/** What the next alert has: the built-in card while its HTML is off, waits to be looked at, has failed, or shows nothing for this alert. */
export const showing = (looks: readonly LookSummary[], now: Pick<AlertLookNow, "look">, alert: AlertSizeNow): PreviewedLook => {
  const look = lookById(looks, now.look);
  return look && !look.held && look.passes && !look.fault && !hidesIt(look, alert) ? { id: look.id, hash: look.hash } : "built-in";
};

/** HTML of the streamer's own that viewers see an alert in, or one of its variations, in the theme on stream: for a picture of it. */
export function artLook(
  looks: readonly LookSummary[],
  alert: Pick<AlertLookAlert, "type" | "hasCard" | "now" | "variations"> | undefined,
  number: number | null = null,
): PreviewedLook {
  const variation = alert?.variations.find((v) => v.number === number) ?? null;
  const at = number === null ? alert : variation;
  return alert && at?.hasCard ? showing(looks, at.now, { type: alert.type, variation }) : "built-in";
}

/** The alert page's amber note: a line that is written, and that the HTML leaves out. */
export const leavesOut = (html: string | null, line: "main" | "second", written: string): boolean =>
  html !== null && written.trim() !== "" && !html.replace(/<!--[\s\S]*?(?:-->|$)/g, "").includes(`{${line}}`);

// ---------------------------------------------------------------- trying it (S-O67)

/** What a kind of alert can be tried with, and why not. */
export function tryWith(kind: AnyAlertKey): { readonly longName: string | null; readonly longMessage: string | null; readonly big: string | null } {
  const { values, number } = KINDS[kind];
  return {
    longName: values.includes("user") ? null : "This alert names nobody",
    longMessage: values.includes("message") || values.includes("input") ? null : "This alert has no message",
    big: number === null || kind === "catch-up" ? "This alert has no amount to make bigger" : null,
  };
}
/** Another alert: what it can't be tried with is off. */
export function tryAs(now: AlertTry, next: Pick<AlertTry, "kind" | "id">): AlertTry {
  const { id: _id, variation: _variation, kind: _kind, longName, longMessage, big, ...rest } = now;
  const can = tryWith(next.kind);
  return {
    ...rest,
    kind: next.kind,
    ...(next.id === undefined ? {} : { id: next.id }),
    ...(longName && !can.longName ? { longName } : {}),
    ...(longMessage && !can.longMessage ? { longMessage } : {}),
    ...(big && !can.big ? { big } : {}),
  };
}
/** "Try it as": every alert the streamer has, then the kinds they have none of. `moneyFirst`: donations before all of them, for a look somebody else made. */
export function tryOptions(
  state: Pick<AlertLookState, "alerts"> | null,
  moneyFirst = false,
): { readonly key: string; readonly label: string; readonly is: Pick<AlertTry, "kind" | "id"> }[] {
  const alerts = state?.alerts ?? [];
  const missing = KIND_KEYS.filter((k) => !alerts.some((a) => a.type === k));
  const all = [
    ...alerts.map((a) => ({ key: a.id, label: a.label, is: { kind: a.type, id: a.id } })),
    ...missing.map((kind) => ({ key: `kind:${kind}`, label: KINDS[kind].label, is: { kind } })),
  ];
  const paid = (o: (typeof all)[number]): boolean => o.is.kind === "donation";
  return moneyFirst ? [...all.filter(paid), ...all.filter((o) => !paid(o))] : all;
}
export const tryKey = ({ kind, id }: Pick<AlertTry, "kind" | "id">, options: ReturnType<typeof tryOptions>): string =>
  (options.find((o) => id !== undefined && o.is.id === id) ?? options.find((o) => o.is.kind === kind))?.key ?? "";

/** The first alert or variation that has this HTML now, so it is seen where it is used. */
export function whereUsed(state: Pick<AlertLookState, "alerts"> | null, look: string | null): AlertTry | null {
  if (!state || look === null) return null;
  for (const a of state.alerts) {
    if (a.hasCard && a.now.look === look) return { kind: a.type, id: a.id };
    const line = a.variations.find((v) => v.hasCard && v.now.look === look);
    if (line) return { kind: a.type, id: a.id, variation: line.number };
  }
  return null;
}

/** Which animations "a big one" and "a small one" are: those of the theme the alerts' own are from, or Marquee's. */
export const setAnimation = (set: string | null, size: "big" | "small", there: (id: string) => boolean): string => {
  const mine = `${set ?? "marquee"}-${size}-cheer`;
  return there(mine) ? mine : `marquee-${size}-cheer`;
};

// ---------------------------------------------------------------- the editor's tabs (S-O67)

export interface AlertValueRow {
  readonly written: string;
  readonly text: string;
  readonly now?: string;
}
const said = (value: string | undefined): string => (value === undefined || value.trim() === "" ? "empty" : value);

export function valueGroups(kind: AnyAlertKey, now: Pick<AlertNow, "texts"> | null): { readonly heading: string; readonly rows: readonly AlertValueRow[] }[] {
  const { label, values, className } = KINDS[kind];
  const row = (name: string, text: string): AlertValueRow => ({ written: `{${name}}`, text, ...(now ? { now: said(now.texts[name]) } : {}) });
  return [
    { heading: "Every alert has these", rows: Object.entries(ALERT_LOOK_WORDS).map(([name, text]) => row(name, text)) },
    { heading: `${label} also has`, rows: values.map((name) => row(name, (ALERT_LOOK_VALUES as Readonly<Record<string, string>>)[name] ?? "")) },
    {
      heading: "For some alerts only",
      rows: [
        { written: `.${className}`, text: `On the card when the alert is ${aOrAn(label)} ${label}. Every alert has its own` },
        { written: ".has-message", text: "When there is a second line" },
        { written: ".long-name", text: `When the big line is over ${LONG_NAME_LETTERS} letters` },
        { written: ".tier-2", text: "The sub's tier: 1, 2 or 3" },
        { written: ".variation-1", text: "Which size it is. Each keeps its number when you move it or add another" },
      ],
    },
  ];
}
const secs = (ms: number): string => `${tenths(ms)}s`;
export function momentRows({ lengthMs, inMs, outMs }: AlertTimes): readonly AlertValueRow[] {
  return [
    { written: ".coming-in", text: `The first ${tenths(inMs)} seconds` },
    { written: ".on-show", text: `The ${tenths(Math.max(0, lengthMs - inMs - outMs))} seconds in between` },
    { written: ".going-out", text: `The last ${tenths(outMs)} seconds` },
  ];
}
export function timeRows({ lengthMs, inMs, outMs }: AlertTimes, number: number): readonly AlertValueRow[] {
  return [
    { written: "--alert-length", text: "How long the whole alert is", now: secs(lengthMs) },
    { written: "--alert-in", text: "How long coming in takes", now: secs(inMs) },
    { written: "--alert-out", text: "How long going out takes", now: secs(outMs) },
    { written: "--number", text: "The number that matters, for sizes and bars", now: String(number) },
  ];
}

/** What "Try it again" says where this alert keeps the built-in card. Null: the HTML shows it now. */
export function stillHidden(hides: readonly string[], type: AnyAlertKey): string | null {
  if (hides.includes(`${type} *`)) return `Your HTML still doesn't show ${alertNouns(type)}, so they keep the built-in card`;
  return hides.some((h) => h.split(" ")[0] === type) ? `Your HTML still doesn't show some of your ${alertNouns(type)}, so those keep the built-in card` : null;
}

/** Seconds as typed for a look's own way in or out: null when it is no such time. */
export function ownWayMs(typed: string): number | null {
  const seconds = Number(typed.trim().replace(",", "."));
  if (typed.trim() === "" || !Number.isFinite(seconds)) return null;
  return Math.round(Math.max(LOOK_OWN_WAY.minMs, Math.min(LOOK_OWN_WAY.maxMs, seconds * 1_000)));
}
export const START_WAY: LookOwnWay = { inMs: LOOK_OWN_WAY.startMs, outMs: LOOK_OWN_WAY.startMs };

/** The kinds of alert nobody would see its words in, by name; null with none. */
export function unseenRow(blank: readonly AnyAlertKey[]): CheckRow | null {
  if (blank.length === 0) return null;
  const names = blank.map((k) => KINDS[k].label);
  const shown = names.length > 6 ? [...names.slice(0, 5), `${names.length - 5} more`] : names;
  return blank.length === KIND_KEYS.length
    ? { tone: "warn", title: "Its words can't be seen in any alert", text: "Your viewers would have the built-in card" }
    : {
        tone: "warn",
        title: blank.length === 1 ? "Its words can't be seen in one kind of alert" : `Its words can't be seen in ${blank.length} kinds of alert`,
        text: `${listed(shown)}. Your viewers have the built-in card for ${blank.length === 1 ? "that one" : "those"}`,
      };
}
/** What came of trying it as every kind of alert there is. */
function triedRow(tried: AlertsTried | undefined): CheckRow {
  if (!tried?.done) return { tone: "wait", title: "Trying it as every kind of alert", text: "It may be fine in one and not in another" };
  if (tried.stuck)
    return {
      tone: "bad",
      title: `It never finishes drawing a ${alertNoun(tried.stuck)}`,
      text: "Look for columns, or many boxes inside each other, in its CSS",
    };
  return unseenRow(tried.blank) ?? { tone: "good", title: "Its words show in every kind of alert", text: "Tried with long names and large amounts too" };
}

/** The rows Checks has for an alert's HTML alone. `drawn`: what the preview says of it, when it has drawn this version. */
export function alertCheckRows(drawn: { readonly blank?: boolean; readonly readyMs?: number; readonly alerts?: AlertsTried } | null): CheckRow[] {
  const { blank, readyMs } = drawn ?? {};
  return [
    blank === undefined
      ? { tone: "wait", title: "Finding out what shows half-way through", text: "Looked at in the middle of the alert in the preview" }
      : blank
        ? { tone: "warn", title: "Its words don't show half-way through", text: "In the middle of the alert in the preview, nobody could read them" }
        : { tone: "good", title: "Something shows half-way through", text: "Looked at in the middle of the alert in the preview" },
    triedRow(drawn?.alerts),
    readyMs === undefined
      ? { tone: "wait", title: "Finding out how soon it is ready", text: "It is made ready before an alert needs it" }
      : readyMs > SLOW_READY_MS
        ? {
            tone: "warn",
            title: `Slow to be ready: ${tenths(readyMs)} seconds`,
            text: "An alert that comes before that has the built-in card. Smaller pictures help",
          }
        : { tone: "good", title: `Ready in time: ${tenths(Math.max(100, readyMs))} seconds`, text: "It is made ready before an alert needs it" },
  ];
}
const SLOW_READY_MS = 2_000;

// ---------------------------------------------------------------- S-O68

export interface GivesRow {
  readonly kind: AnyAlertKey;
  readonly label: string;
  readonly className: string;
  readonly values: readonly { readonly name: string; readonly text: string }[];
  /** What {number} is, as its value: "{amount}". */
  readonly number: string | null;
}
export const GIVES: readonly GivesRow[] = KIND_KEYS.map((kind) => {
  const { label, className, values, number } = KINDS[kind];
  return {
    kind,
    label,
    className: `.${className}`,
    values: values.map((name) => ({ name: `{${name}}`, text: (ALERT_LOOK_VALUES as Readonly<Record<string, string>>)[name] ?? "" })),
    number: number === null ? null : `{${number}}`,
  };
});
/** By an alert's name, its class, or a value's name or what it is. */
export function findGives(typed: string): readonly GivesRow[] {
  const find = typed.trim().toLowerCase();
  if (find === "") return GIVES;
  return GIVES.filter((r) => [r.label, r.className, ...r.values.flatMap((v) => [v.name, v.text])].some((w) => w.toLowerCase().includes(find)));
}
export const givesCount = (shown: number): string => (shown === GIVES.length ? `${shown} alerts` : `${shown} of ${GIVES.length} alerts`);

// ---------------------------------------------------------------- HTML that failed (S-O71)

/** "3.2", or "7" for a whole number. */
const short = (ms: number): string => tenths(ms).replace(/\.0$/, "");
/** What viewers saw, one piece after the other. */
export function sawParts({ untilMs, lengthMs }: Pick<AlertCardFault, "untilMs" | "lengthMs">): { name: string; text: string; ms: number; builtIn: boolean }[] {
  const all = short(lengthMs);
  if (untilMs <= 0) return [{ name: "Built-in card", text: `0 to ${all} seconds, the whole alert`, ms: lengthMs, builtIn: true }];
  return [
    { name: "Your HTML", text: `0 to ${short(untilMs)} seconds`, ms: untilMs, builtIn: false },
    { name: "Built-in card", text: `${short(untilMs)} to ${all} seconds, same words, same length`, ms: Math.max(1, lengthMs - untilMs), builtIn: true },
  ];
}
/** "At 20:41. Its HTML stays off until …" */
export const faultText = ({ at, text }: Pick<AlertCardFault, "at" | "text">): string => `At ${timeOfDay(at)}. ${text}`;
/** The first sentence of what may have caused it, and the rest. */
export function causeWords({ cause }: Pick<AlertCardFault, "cause">): { title: string; text: string } | null {
  if (!cause) return null;
  const [title = cause, ...rest] = cause.split(/(?<=\.) /);
  return { title: title.replace(/\.$/, ""), text: rest.join(" ") };
}
