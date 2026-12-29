/**
 * Where an alert's card is in an animation, when it comes in and goes out, and what it says: for the HTML that draws it
 * (html-page.ts) and for a streamer's own in its place (decision 72). Pure: the numbers come from the document the alert is
 * played from.
 */
import {
  ALERT_ENTRANCE_MS,
  ALERT_LOOK_BOX,
  alertCardNow,
  animationTextVariables,
  animationWords,
  COUNTDOWN_VARIABLE,
  ownWayIn,
  type AlertEntrance,
  type AlertLines,
  type AnimationCard,
  type AnimationDocument,
  type AnimationPlayCard,
  type LookOwnWay,
} from "@showsteward/protocol";
import type { CardNow, CardTimes } from "../looks/alert-cards.js";
import { fillText, isBlank, type Variables } from "./text.js";

/** New words for its lines, by their names: an alert's or a command's own. */
export type Said = Readonly<Record<string, string>>;

/** Its card, or null for an animation with none. */
export const cardOf = (doc: AnimationDocument): AnimationCard | null => (doc.kind === "html" && animationWords(doc).hasCard ? doc.card : null);
export const cardSize = (k: number): { readonly width: number; readonly height: number } => ({
  width: ALERT_LOOK_BOX.width * k,
  height: ALERT_LOOK_BOX.height * k,
});

/** When it starts to go, by its own time. */
export const leavesOf = (doc: AnimationDocument): number => doc.leavesAt ?? cardOf(doc)?.leavesMs ?? doc.durationMs;

/** When the card is in, and when it starts to go. */
export function cardTimes(doc: AnimationDocument, durationMs: number | null, stays: boolean, entrance: AlertEntrance, ownWay?: LookOwnWay): CardTimes {
  const lengthMs = durationMs ?? doc.durationMs;
  if (ownWay) return { lengthMs, stays, ...ownWayIn(ownWay, lengthMs) };
  const inMs = Math.min(lengthMs, Math.max(doc.comesInMs, entrance === "animation" ? 0 : ALERT_ENTRANCE_MS));
  return { lengthMs, stays, inMs, outMs: Math.min(lengthMs - inMs, Math.max(0, doc.durationMs - leavesOf(doc))) };
}

/** The three lines, as the card says them: one whose values are all empty is empty. */
export function cardLines(doc: AnimationDocument, text: Said, variables: Variables): AlertLines {
  const own = animationWords(doc).lines;
  const say = (name: "title" | "main" | "second"): string => {
    const words = Object.hasOwn(text, name) ? (text[name] ?? "") : (own[name] ?? "");
    return isBlank(words, variables) ? "" : fillText(words, variables).trim();
  };
  return { title: say("title"), main: say("main"), second: say("second") };
}

/** Cards this much bigger or smaller than an ordinary alert's have a class of their own. */
const BIG = 1.2;
const SMALL = 0.8;
/** Where in the animation it is, as classes: which edge it is held at, and its size beside an ordinary alert's. */
function placeOf(card: AnimationCard | null): string[] {
  if (!card) return [];
  const [x, y] = card.anchor;
  return [...(y === 0 ? ["at-top"] : []), ...(x === 1 ? ["at-right"] : []), ...(card.scale > BIG ? ["big"] : card.scale < SMALL ? ["small"] : [])];
}

/** What a card says of its alert: a streamer's own HTML and the theme's are told the same. `room`: how wide it may be, px. */
export function cardSays(
  doc: AnimationDocument,
  { alert, values, variation }: Omit<AnimationPlayCard, "look">,
  text: Said,
  variables: Variables,
  room: number = ALERT_LOOK_BOX.width,
): CardNow {
  const now = alertCardNow({ alert, values }, { ...cardLines(doc, text, variables), variation });
  const counts = Object.values({ ...animationWords(doc).lines, ...text }).some((words) => animationTextVariables(words).includes(COUNTDOWN_VARIABLE));
  return { ...now, vars: { ...now.vars, "--room": room }, classes: [...now.classes, ...placeOf(cardOf(doc)), ...(counts ? ["counts-down"] : [])] };
}
