/** An alert on the Studio's preview: what it says and when, and how much of its stage a picture shows (S-O67). Pure sums. */
import { builtInLibrary, cardSampleNow, type CardBox } from "@showsteward/player";
import { ALERT_STAGE, type AlertSampleAsk } from "@showsteward/protocol";
import type { AlertClock, ClockCommand } from "./alert-clock.js";

export type AlertNow = NonNullable<ReturnType<typeof cardSampleNow>>;

/** Read once for each made-up alert: a time line that moves is another, and a list has several pictures. */
const read = new WeakMap<object, AlertNow | null>();
/** What the preview says of an alert, from what it is drawn from (`props` of LookPreviewState). Null before it is drawn. */
export function alertNow(props: Readonly<Record<string, unknown>> | undefined): AlertNow | null {
  const sample = props?.cardSample;
  if (typeof sample !== "object" || sample === null) return null;
  const known = read.get(sample);
  if (known !== undefined) return known;
  const now = cardSampleNow(sample, builtInLibrary());
  read.set(sample, now);
  return now;
}
/** The clock follows whatever alert the preview shows. */
export const tellClock = (clock: AlertClock, now: AlertNow | null): void => {
  if (now) clock.setTimes(now);
};

/** A picture in a list: a cheer, resting in the middle of itself. */
export const STILL: AlertSampleAsk = { kind: "cheer", at: 2_700, playing: false, turn: 0 };
/** A short alert's picture is of its own middle: at STILL's time it would be leaving. A new time is a new `turn`, or the overlay's page stays where it is. */
export function restingAt(ask: AlertSampleAsk, now: Pick<AlertNow, "lengthMs" | "inMs" | "outMs"> | null): AlertSampleAsk {
  const middle = now ? Math.round((now.inMs + now.lengthMs - now.outMs) / 2) : ask.at;
  return middle < ask.at ? { ...ask, at: middle, turn: middle } : ask;
}
/** Which made-up alert, without where on its time line. */
export type AlertTry = Omit<AlertSampleAsk, keyof ClockCommand>;
/** The same, of the alert the picture is about. */
export const stillOf = (ask: AlertTry): AlertSampleAsk => ({ ...STILL, ...ask });

/** "close": the card, as big as there is room for. "whole": the whole screen, as viewers have it. */
export type AlertView = "close" | "whole";

export interface Seen {
  /** The part of the alert's stage that shows. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** How big it is drawn, and where in the picture it starts. */
  readonly scale: number;
  readonly left: number;
  readonly top: number;
}

const CARD_ROOM = 0.94;
/** Until it is known where the card is. */
const MIDDLE: CardBox = { x: 480, y: 180, width: 960, height: 360 };

export function seenOf(view: AlertView, box: CardBox | null | undefined, room: { readonly width: number; readonly height: number }): Seen {
  const { width, height } = ALERT_STAGE;
  const card = box ?? MIDDLE;
  const whole = view === "whole" || box === null;
  const scale = whole
    ? Math.max(room.width / width, room.height / height)
    : Math.min((room.width * CARD_ROOM) / card.width, (room.height * CARD_ROOM) / card.height);
  const from = {
    x: (whole ? width / 2 : card.x + card.width / 2) - room.width / 2 / scale,
    y: (whole ? height / 2 : card.y + card.height / 2) - room.height / 2 / scale,
  };
  const x = Math.max(0, from.x);
  const y = Math.max(0, from.y);
  return {
    x,
    y,
    width: Math.max(1, Math.min(width, from.x + room.width / scale) - x),
    height: Math.max(1, Math.min(height, from.y + room.height / scale) - y),
    scale,
    left: (x - from.x) * scale,
    top: (y - from.y) * scale,
  };
}
