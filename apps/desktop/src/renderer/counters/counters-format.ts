/**
 * Words and numbers for the counters screens (S-27 list, S-28 editor, D-27 panel). Pure, so it is
 * tested alone. Times of day go through the window's clock setting.
 */
import { spell } from "@showsteward/ui";
import {
  COUNTERS_LIMITS,
  type CounterLastChange,
  type CounterPlacement,
  type CounterPosition,
  type CounterRole,
  type CounterView,
} from "@showsteward/protocol";
import { timeOfDay } from "../clock.js";

/** S-28 "Who can change it" and "Who can ask for the count", in the mock-up's order. */
export const ROLE_CHOICES: readonly { value: CounterRole; label: string }[] = [
  { value: "everyone", label: "Everyone" },
  { value: "followers", label: "Followers" },
  { value: "subscribers", label: "Subs" },
  { value: "vips", label: "VIPs" },
  { value: "moderators", label: "Mods" },
];

/** The badges S-27's Chat column shows for who can change it ("VIPs mods"); words for the rest. */
export function roleBadges(role: CounterRole): { badges: ("vip" | "mod")[]; words: string | null } {
  switch (role) {
    case "moderators":
      return { badges: ["mod"], words: null };
    case "vips":
      return { badges: ["vip", "mod"], words: null };
    case "subscribers":
      return { badges: [], words: "subs" };
    case "followers":
      return { badges: [], words: "followers" };
    default:
      return { badges: [], words: "everyone" };
  }
}

/** S-28's "Who can" cell for asking: "Everyone", "VIPs and you". */
export function whoCanText(role: CounterRole): string {
  return role === "everyone" ? "Everyone" : `${ROLE_CHOICES.find((c) => c.value === role)?.label ?? role} and you`;
}

export const numberText = (n: number): string => n.toLocaleString("en-GB");

/** S-27 "1 at a time". */
export const stepText = (step: number): string => `${numberText(step)} at a time`;

/** The nine places, as S-27 and S-28 say them. */
export const POSITION_LABELS: Readonly<Record<CounterPosition | "custom", string>> = {
  "top-left": "Top left",
  top: "Top, centre",
  "top-right": "Top right",
  left: "Left, middle",
  middle: "Middle",
  right: "Right, middle",
  "bottom-left": "Bottom left",
  bottom: "Bottom, centre",
  "bottom-right": "Bottom right",
  custom: "Where you put it",
};

/** S-28 "Where": `Top right of "ShowSteward Overlay", in every scene that has it.` */
export function whereText(placement: CounterPlacement | null): string {
  if (!placement) return "Not on stream. Switch it on to add it to your overlay.";
  const where = placement.position === "custom" ? "Where you put it on" : `${spell(POSITION_LABELS[placement.position])} of`;
  return `${where} "ShowSteward Overlay", in every scene that has it.`;
}

/**
 * Which of the nine places a widget's box sits at on the canvas, or "custom": the same sums as the
 * Core's counters/placement.ts (counterBoxAt, positionOf), which the window cannot import.
 */
const EDGE_MARGIN = 24;
export function placeOf(box: { x: number; y: number; width: number; height: number }, canvas: { width: number; height: number }): CounterPosition | "custom" {
  const xs = { left: EDGE_MARGIN, center: Math.round((canvas.width - box.width) / 2), right: canvas.width - box.width - EDGE_MARGIN };
  const ys = { top: EDGE_MARGIN, middle: Math.round((canvas.height - box.height) / 2), bottom: canvas.height - box.height - EDGE_MARGIN };
  const at: Record<CounterPosition, [keyof typeof ys, keyof typeof xs]> = {
    "top-left": ["top", "left"],
    top: ["top", "center"],
    "top-right": ["top", "right"],
    left: ["middle", "left"],
    middle: ["middle", "center"],
    right: ["middle", "right"],
    "bottom-left": ["bottom", "left"],
    bottom: ["bottom", "center"],
    "bottom-right": ["bottom", "right"],
  };
  const found = (Object.keys(at) as CounterPosition[]).find((p) => {
    const [row, column] = at[p];
    return Math.abs(xs[column] - box.x) <= 1 && Math.abs(ys[row] - box.y) <= 1;
  });
  return found ?? "custom";
}

/** The nine places inside a sentence: "Gameplay, top right". */
const PLACE_WORDS: Readonly<Record<CounterPosition | "custom", string>> = {
  "top-left": "top left",
  top: "top centre",
  "top-right": "top right",
  left: "middle left",
  middle: "middle",
  right: "middle right",
  "bottom-left": "bottom left",
  bottom: "bottom centre",
  "bottom-right": "bottom right",
  custom: "where you put it",
};

/** One layout that shows the counter, and where. */
export interface CounterInLayout {
  layout: string;
  place: CounterPosition | "custom";
}

/**
 * S-28 "Where", for an overlay with layouts (decision 61): "In 2 of your 3 overlay layouts: Gameplay,
 * top right, and Just Chatting, top left." `total`: how many layouts there are.
 */
export function whereInLayouts(found: readonly CounterInLayout[], total: number): string {
  if (found.length === 0) return "Not on stream. Switch it on to add it to your overlay.";
  // Each part has a comma of its own, so "and" always has one before it.
  const parts = found.map((f) => `${f.layout}, ${spell(PLACE_WORDS[f.place])}`);
  const list = parts.length < 2 ? parts[0]! : `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)!}`;
  if (total === 1) return `In your overlay layout: ${list}.`;
  if (found.length === total) return `In all ${total} of your overlay layouts: ${list}.`;
  return `In ${found.length} of your ${total} overlay layouts: ${list}.`;
}

const signed = (n: number): string => (n > 0 ? `+${numberText(n)}` : n < 0 ? `−${numberText(-n)}` : "0");

/** D-27 "Last: +1 by PixelWarden in chat, 21:04". */
export function lastText(last: CounterLastChange): string {
  const what = last.kind === "set" ? `Set to ${numberText(last.to)}` : last.kind === "reset" ? `Reset to ${numberText(last.to)}` : signed(last.delta);
  let who: string;
  switch (last.via) {
    case "chat":
      who = last.by ? `by ${last.by} in chat` : "from chat";
      break;
    case "window":
      who = "by you";
      break;
    case "hotkey":
      who = "from a hotkey";
      break;
    case "deck":
      who = "from a deck button";
      break;
    case "assistant":
      who = "by an AI assistant";
      break;
    case "stream":
      who = "as the stream started";
      break;
    default:
      who = "by a rule";
  }
  return `Last: ${what} ${who}, ${timeOfDay(last.at)}`;
}

/** D-27's line under a counter's name. */
export function panelLine(counter: CounterView): { text: string; offStream: boolean } {
  if (!counter.onStream) return { text: "Not on stream", offStream: true };
  return { text: counter.last ? lastText(counter.last) : "On stream", offStream: false };
}

/** S-28's table of what viewers can type. */
export function chatForms(command: string, step: number, prefix = "!"): { typed: string; what: string; change: boolean }[] {
  const c = `${prefix}${command || "counter"}`;
  const s = numberText(step);
  return [
    { typed: c, what: "Replies with the count", change: false },
    { typed: `${c} +`, what: `Adds ${s}. ${c} +3 adds 3.`, change: true },
    { typed: `${c} -`, what: `Takes ${s} away. ${c} -3 takes 3 away.`, change: true },
    { typed: `${c} 20`, what: "Sets it to 20", change: true },
  ];
}

/** The reply as chat would see it: {count}, {user}, {label}. */
export function replyText(template: string, values: { count: number; user: string; label: string }): string {
  return template.replace(/\{\{|\}\}|\{(count|user|label)\}/g, (token, name: string | undefined) => {
    if (token === "{{") return "{";
    if (token === "}}") return "}";
    if (name === "count") return numberText(values.count);
    if (name === "user") return values.user;
    return values.label;
  });
}

/** The values S-28's "Click to insert" offers. */
export const REPLY_VALUES: readonly { token: string; help: string }[] = [
  { token: "{count}", help: "The count after the change" },
  { token: "{user}", help: "Who typed the command" },
  { token: "{label}", help: "The text shown on stream" },
];

/** A whole number typed in a box, or null. Spaces and separators are allowed ("1,250"). */
export function readWhole(text: string): number | null {
  const t = text.trim().replace(/[,\s]/g, "").replace(/^[−–]/, "-");
  if (!/^-?\d{1,10}$/.test(t)) return null;
  const n = Number(t);
  return n >= COUNTERS_LIMITS.minValue && n <= COUNTERS_LIMITS.maxValue ? n : null;
}

/** "Reset to 0", "Reset to 3": Reset goes to the lowest value (decision 36). */
export const resetLabel = (counter: Pick<CounterView, "min">): string => `Reset to ${numberText(counter.min)}`;

/** S-27 "3 of 50". */
export const countOf = (shown: number): string => `${shown} of ${COUNTERS_LIMITS.max}`;

/** The counters screens' route: #counters, #counters/new, #counters/<id>. */
export function counterRouteOf(hash: string): { page: "list" } | { page: "new" } | { page: "editor"; id: string } {
  const part = hash.split("/")[1];
  if (!part) return { page: "list" };
  if (part === "new") return { page: "new" };
  return { page: "editor", id: decodeURIComponent(part) };
}
