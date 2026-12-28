/**
 * Where an alert's card is in an animation, when it comes in and goes out, and what it says: for the theme's HTML that draws
 * it (decision 91, theme-card.ts) and for a streamer's own in its place (decision 72). The card is the group with the big
 * line in it (and Clean's second group, with the message); everything else of the animation is as it is. Pure: the numbers
 * come from the document the alert is played from.
 */
import {
  ALERT_CARD_LAYERS,
  ALERT_ENTRANCE_MS,
  ALERT_LOOK_BOX,
  alertCardNow,
  animationTextVariables,
  COUNTDOWN_VARIABLE,
  EXIT_MARKER,
  ownWayIn,
  type AlertEntrance,
  type AlertLines,
  type AnimationDocument,
  type AnimationLayer,
  type AnimationPlayCard,
  type GroupLayer,
  type LookOwnWay,
  type TextLayer,
} from "@showsteward/protocol";
import type { CardNow, CardTimes } from "../looks/alert-cards.js";
import { layerWindow } from "./sample.js";
import { fillText, isBlank, type Variables } from "./text.js";

const WORDS = new Set<string>(Object.values(ALERT_CARD_LAYERS));
/** The sizes of an ordinary alert's words in the four sets (animation-packs/card.ts), where the look's box is its full size. */
const USUAL = { icon: 42.24, second: 36.48, title: 84 } as const;
const SCALE = { least: 0.25, most: 3 } as const;

const lines = (group: GroupLayer): TextLayer[] => group.children.filter((c): c is TextLayer => c.type === "text" && WORDS.has(c.id));
/** A group the built-in card is drawn with. */
export const isCardGroup = (layer: AnimationLayer): layer is GroupLayer => layer.type === "group" && lines(layer).length > 0;
/** The one a look goes in the place of. */
export const holdsCard = (layer: AnimationLayer): layer is GroupLayer => layer.type === "group" && lines(layer).some((l) => l.id === ALERT_CARD_LAYERS.title);
export const cardGroup = (doc: Pick<AnimationDocument, "layers">): GroupLayer | null => doc.layers.find(holdsCard) ?? null;

/** How big a look is drawn here beside its own 960 x 360: as much as this card's words are beside an ordinary alert's. */
export function cardScale(doc: Pick<AnimationDocument, "layers">, group: GroupLayer): number {
  const all = doc.layers.filter(isCardGroup).flatMap(lines);
  const line = (id: string): TextLayer | undefined => all.find((l) => l.id === id);
  const icon = line(ALERT_CARD_LAYERS.main)?.icon;
  const second = line(ALERT_CARD_LAYERS.second);
  const title = lines(group).find((l) => l.id === ALERT_CARD_LAYERS.title);
  const k = icon ? icon.size / USUAL.icon : second ? second.font.size / USUAL.second : (title?.font.size ?? USUAL.title) / USUAL.title;
  return Math.round(Math.min(SCALE.most, Math.max(SCALE.least, k)) * 1_000) / 1_000;
}
export const cardSize = (k: number): { readonly width: number; readonly height: number } => ({
  width: ALERT_LOOK_BOX.width * k,
  height: ALERT_LOOK_BOX.height * k,
});

/** How the card fades in: as one, or where it is there from the start (Celebrations), as its big line does. */
export function fadesIn(group: GroupLayer): { readonly fade: NonNullable<GroupLayer["tracks"]["opacity"]>; readonly byLine: boolean } {
  const own = group.tracks.opacity ?? [];
  const line = lines(group).find((l) => l.id === ALERT_CARD_LAYERS.title)?.tracks.opacity ?? [];
  const byLine = (own[0]?.value ?? 1) > 0.98 && (line[0]?.value ?? 1) < 0.02;
  return { fade: byLine ? line : own, byLine };
}

/** When the card is in, and when it starts to go: as it fades in and out in the animation. */
export function cardTimes(doc: AnimationDocument, durationMs: number | null, stays: boolean, entrance: AlertEntrance, ownWay?: LookOwnWay): CardTimes {
  const lengthMs = durationMs ?? doc.durationMs;
  if (ownWay) return { lengthMs, stays, ...ownWayIn(ownWay, lengthMs) };
  const group = cardGroup(doc);
  const fade = group?.tracks.opacity ?? [];
  const comes = group ? fadesIn(group).fade : [];
  const most = (frames: typeof fade): number => Math.max(...frames.map((f) => f.value), 0) * 0.98;
  const full = most(fade);
  const arrived = comes.find((f) => f.value >= most(comes))?.t ?? (group ? layerWindow(group, doc.durationMs).start : 0);
  const leaves = doc.markers.find((m) => m.name === EXIT_MARKER)?.t ?? [...fade].reverse().find((f) => f.value >= full)?.t ?? doc.durationMs;
  const inMs = Math.min(lengthMs, Math.max(arrived, entrance === "animation" ? 0 : ALERT_ENTRANCE_MS));
  return { lengthMs, stays, inMs, outMs: Math.min(lengthMs - inMs, Math.max(0, doc.durationMs - leaves)) };
}

/** The three lines, as the built-in card says them. */
export function cardLines(doc: Pick<AnimationDocument, "layers">, text: Readonly<Record<string, string>>, variables: Variables): AlertLines {
  const all = doc.layers.filter(isCardGroup).flatMap(lines);
  const say = (id: string): string => {
    const layer = all.find((l) => l.id === id);
    if (!layer || layer.hidden) return "";
    const words = Object.hasOwn(text, id) ? (text[id] ?? "") : layer.text;
    return layer.hideWhenBlank && isBlank(words, variables) ? "" : fillText(words, variables).trim();
  };
  return { title: say(ALERT_CARD_LAYERS.title), main: say(ALERT_CARD_LAYERS.main), second: say(ALERT_CARD_LAYERS.second) };
}

/** Cards this much bigger or smaller than an ordinary alert's have a class of their own. */
const BIG = 1.2;
const SMALL = 0.8;
/** Where in the animation it is, as classes: which edge it is held at, and its size beside an ordinary alert's. */
function placeOf(doc: Pick<AnimationDocument, "layers">): string[] {
  const group = cardGroup(doc);
  if (!group) return [];
  const [x, y] = group.anchor;
  const k = cardScale(doc, group);
  return [...(y === 0 ? ["at-top"] : []), ...(x === 1 ? ["at-right"] : []), ...(k > BIG ? ["big"] : k < SMALL ? ["small"] : [])];
}

/** What a card says of its alert: a streamer's own HTML and the theme's are told the same. `room`: how wide it may be, px. */
export function cardSays(
  doc: Pick<AnimationDocument, "layers">,
  { alert, values, variation }: Omit<AnimationPlayCard, "look">,
  text: Readonly<Record<string, string>>,
  variables: Variables,
  room: number = ALERT_LOOK_BOX.width,
): CardNow {
  const now = alertCardNow({ alert, values }, { ...cardLines(doc, text, variables), variation });
  const counts = doc.layers
    .filter(isCardGroup)
    .flatMap(lines)
    .some((l) => animationTextVariables(text[l.id] ?? l.text).includes(COUNTDOWN_VARIABLE));
  return { ...now, vars: { ...now.vars, "--room": room }, classes: [...now.classes, ...placeOf(doc), ...(counts ? ["counts-down"] : [])] };
}
