/**
 * The words, samples and preview states for the event list (S-O12), the emote wall (S-O14) and Top
 * of the stream (S-O15). Pure, so they are tested alone.
 *
 * Their previews run the real overlay player (preview-player.ts) on a small canvas holding just the
 * one widget, so what shows is what OBS shows, a little closer up.
 */
import {
  nextWeekly,
  OVERLAY_WIDGET_EVENTS,
  STREAM_TOP_KINDS,
  STREAM_TOP_LIMITS,
  STREAM_TOP_NAMES,
  type ChatLinePayload,
  type ChatPanelEntry,
  type EventListItem,
  type EventListKind,
  type NextStreamOnStream,
  type PlayerState,
  type PlayerTheme,
  type PlayerWidget,
  type StreamEvent,
  type StreamTopKind,
  type WidgetType,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { dateLocale } from "../language.js";
import { placeBack } from "../shell/put-back.js";

/** The widget types these pages are for. */
export const STREAM_WIDGET_TYPES = ["event-list", "emote-wall", "stream-tops"] as const;
export const isStreamWidget = (type: string): boolean => (STREAM_WIDGET_TYPES as readonly string[]).includes(type);

/** The icon beside each kind, as on stream. */
export const EVENT_KIND_ICONS: Readonly<Record<EventListKind, IconName>> = {
  follow: "heart",
  sub: "star",
  gift: "gift",
  cheer: "zap",
  raid: "send",
  donation: "dollar",
};

export const TOP_KIND_ICONS: Readonly<Record<StreamTopKind, IconName>> = {
  "top-cheerer": "zap",
  "top-gifter": "gift",
  "biggest-donation": "dollar",
  "top-donor": "heart",
  "biggest-cheer": "zap",
  "biggest-raid": "send",
};

/** The mock-up's list, for an overlay that has had no events yet. */
export const SAMPLE_EVENTS: readonly EventListItem[] = [
  { id: "sample-1", kind: "follow", name: "mossy_owl", amount: "followed", at: 5 },
  { id: "sample-2", kind: "gift", name: "alexplays", amount: "5 gift subs", at: 4 },
  { id: "sample-3", kind: "cheer", name: "tin_can_tom", amount: "500 bits", at: 3 },
  { id: "sample-4", kind: "raid", name: "BlockByBlockBea", amount: "42 raiders", at: 2 },
  { id: "sample-5", kind: "donation", name: "DeeDeeBricks", amount: "£5.00", at: 1 },
];

/** "Add a sample event": a sub, then the other kinds in turn. */
const MORE_SAMPLES: readonly Omit<EventListItem, "id" | "at">[] = [
  { kind: "sub", name: "Rookwood", amount: "new sub" },
  { kind: "cheer", name: "teacup_dragon", amount: "100 bits" },
  { kind: "follow", name: "quiet_harbour", amount: "followed" },
  { kind: "gift", name: "PixelWarden", amount: "1 gift sub" },
  { kind: "raid", name: "CosyCrafts", amount: "18 raiders" },
  { kind: "donation", name: "Oakley", amount: "£3.00" },
];

export function sampleEvent(n: number, at: number): EventListItem {
  const s = MORE_SAMPLES[n % MORE_SAMPLES.length]!;
  return { ...s, id: `added-${n}`, at };
}

/** What "Add a sample event" says. */
export function sampleEventToast(n: number, newest: "top" | "bottom"): string {
  const kind = MORE_SAMPLES[n % MORE_SAMPLES.length]!.kind;
  const words: Record<EventListKind, string> = { follow: "follow", sub: "sub", gift: "gift sub", cheer: "cheer", raid: "raid", donation: "donation" };
  return `A sample ${words[kind]} added to the ${newest} of the preview`;
}

// ---------------------------------------------------------------- Top of the stream rows

export interface TopRow {
  kind: StreamTopKind;
  label: string;
}

/** The rows as saved, or the widget's three by default. */
export function topRowsOf(raw: unknown): TopRow[] {
  if (!Array.isArray(raw))
    return ["top-cheerer", "top-gifter", "biggest-donation"].map((k) => ({ kind: k as StreamTopKind, label: STREAM_TOP_NAMES[k as StreamTopKind] }));
  return raw.flatMap((r): TopRow[] => {
    if (typeof r !== "object" || r === null) return [];
    const { kind, label } = r as { kind?: unknown; label?: unknown };
    if (!(STREAM_TOP_KINDS as readonly unknown[]).includes(kind)) return [];
    return [{ kind: kind as StreamTopKind, label: typeof label === "string" && label.trim() ? label : STREAM_TOP_NAMES[kind as StreamTopKind] }];
  });
}

/** A row's kind changed: its label follows when it was the old kind's own name. */
export function changeRowKind(rows: readonly TopRow[], index: number, kind: StreamTopKind): TopRow[] {
  return rows.map((r, i) => (i === index ? { kind, label: r.label === STREAM_TOP_NAMES[r.kind] ? STREAM_TOP_NAMES[kind] : r.label } : r));
}

/** "Add a row": the first kind not in a row yet. */
export function addRow(rows: readonly TopRow[]): TopRow[] {
  const kind = STREAM_TOP_KINDS.find((k) => !rows.some((r) => r.kind === k));
  return kind && rows.length < 3 ? [...rows, { kind, label: STREAM_TOP_NAMES[kind] }] : [...rows];
}

/** Why a removed row can't come back, or null when it can: its kind has another row by now, or there are three. */
export function whyRowStaysOut(rows: readonly TopRow[], row: TopRow): string | null {
  if (rows.some((r) => r.kind === row.kind)) return `Another row shows ${STREAM_TOP_NAMES[row.kind]} now.`;
  return rows.length >= STREAM_TOP_LIMITS.rows ? "There are three rows again, which is the most. Remove one first." : null;
}

/** Undo of a removed row: that row alone, among the rows there are now. `order`: the kinds' order from when it was removed (put-back.ts). */
export function putBackRow(rows: readonly TopRow[], row: TopRow, order: readonly string[]): TopRow[] {
  const at = placeBack(
    rows.map((r) => r.kind),
    row.kind,
    order,
  );
  return rows.toSpliced(at, 0, row);
}

/** Moves a row up (-1) or down (+1). */
export function moveRow(rows: readonly TopRow[], index: number, by: -1 | 1): TopRow[] {
  const to = index + by;
  if (to < 0 || to >= rows.length) return [...rows];
  const next = [...rows];
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
}

/** "When you go live. Last started today at 19:02." */
export function startedWords(startedAt: number | null, now: number, timeOfDay: (at: number) => string): string {
  if (startedAt === null) return "When you go live";
  const day = (t: number) => new Date(t).toDateString();
  const when =
    day(startedAt) === day(now)
      ? "today"
      : day(startedAt) === day(now - 86_400_000)
        ? "yesterday"
        : `on ${new Date(startedAt).toLocaleDateString(dateLocale(), { day: "numeric", month: "short" })}`;
  return `When you go live. Last started ${when} at ${timeOfDay(startedAt)}`;
}

/** "Start the tops again now?": what it does. */
export function startAgainWords(rows: number, emptyText: string): string {
  const which = ["", `The row goes back to "${emptyText}"`, `Both rows go back to "${emptyText}"`, `All three rows go back to "${emptyText}"`][
    Math.min(rows, 3)
  ];
  const first = which ? `${which}, on stream as well.` : "They count from nothing again.";
  return `${first} Nothing else changes. This happens by itself each time you go live.`;
}

// ---------------------------------------------------------------- the emote wall's chat

/** A dashboard chat line as the overlay's chat gets it (emotes as pictures), or null for one that never reaches the overlay. */
export function overlayChatLine(entry: ChatPanelEntry): ChatLinePayload | null {
  // A follow or sub line in the chat panel (gap fixes 2026-12-22) is not something the viewer said.
  if (!entry.user || entry.event || entry.fromShowSteward || entry.deleted || entry.test || entry.caught || (entry.held && entry.held.state !== "allowed"))
    return null;
  const fragments = entry.display?.fragments.length
    ? entry.display.fragments.map((f) => (f.type === "emote" && /^[A-Za-z0-9_]{1,64}$/.test(f.id) ? { emote: f.id, text: f.text } : { text: f.text }))
    : [{ text: entry.text }];
  return {
    id: entry.key.slice(0, 64) || "line",
    userId: entry.user.id || entry.user.login || "viewer",
    name: entry.user.displayName,
    badges: [],
    action: entry.display?.isAction ?? false,
    fragments,
  };
}

const chatEvent = (payload: ChatLinePayload, at: number): StreamEvent => ({
  id: `preview-${payload.id}`,
  type: OVERLAY_WIDGET_EVENTS.chatMessage,
  timestamp: at,
  source: "overlay",
  payload,
});

/** The real chat of the last minute, oldest first, as overlay chat events. */
export function recentChatEvents(entries: readonly ChatPanelEntry[], now: number, seen: ReadonlySet<string> = new Set()): StreamEvent[] {
  return entries.flatMap((e) => {
    if (now - e.at > 60_000 || seen.has(e.key)) return [];
    const line = overlayChatLine(e);
    return line ? [chatEvent(line, now)] : [];
  });
}

/** "Try a combo": eight people send the same emote, a moment apart. */
export const COMBO_PEOPLE = ["mossy_owl", "alexplays", "tin_can_tom", "Rookwood", "teacup_dragon", "PixelWarden", "quiet_harbour", "DeeDeeBricks"];
export const COMBO_EMOTE = { emote: "creepHug", text: "creepHug" };
export function comboEvent(i: number, run: number, at: number): StreamEvent {
  const name = COMBO_PEOPLE[i % COMBO_PEOPLE.length]!;
  return chatEvent({ id: `combo-${run}-${i}`, userId: `sample-${name}`, name, badges: [], action: false, fragments: [COMBO_EMOTE] }, at);
}

// ---------------------------------------------------------------- the preview's state

/** Each page's small canvas, and where the widget sits on it (as the mock-ups place it). */
const STAGES: Readonly<
  Partial<Record<WidgetType, { canvas: { width: number; height: number }; box: (w: PlayerWidget) => { x: number; y: number; width: number; height: number } }>>
> = {
  "event-list": { canvas: { width: 1152, height: 648 }, box: () => ({ x: 552, y: 8, width: 600, height: 470 }) },
  "stream-tops": { canvas: { width: 960, height: 540 }, box: () => ({ x: 2, y: 0, width: 620, height: 460 }) },
  "emote-wall": { canvas: { width: 1280, height: 720 }, box: () => ({ x: 0, y: 0, width: 1280, height: 720 }) },
  "next-stream": { canvas: { width: 1920, height: 1080 }, box: () => ({ x: 60, y: 240, width: 1800, height: 600 }) },
  // O-26: the whole canvas, as on stream.
  "end-credits": { canvas: { width: 1920, height: 1080 }, box: () => ({ x: 0, y: 0, width: 1920, height: 1080 }) },
  // S-O25, S-O26 (decision record 60): the card on the right of a small game picture, as drawn.
  "heist-card": { canvas: { width: 1200, height: 675 }, box: () => ({ x: 518, y: 0, width: 668, height: 675 }) },
  leaderboard: { canvas: { width: 1200, height: 675 }, box: () => ({ x: 602, y: 1, width: 572, height: 674 }) },
  // S-O30 (decision 68): the card on the right of a small game picture, as drawn (56% of it wide, 5% in, 6% down).
  "giveaway-card": { canvas: { width: 1200, height: 675 }, box: () => ({ x: 422, y: 0, width: 764, height: 675 }) },
};

/** O-24's stream, on the next Friday, for a channel with nothing on its schedule. */
export const sampleNextStream = (now: number, zone: string): NextStreamOnStream => ({
  startsAt: nextWeekly(4, "19:00", zone, now),
  title: "Charity build night",
  category: "Minecraft",
  zone,
  holidayUntil: null,
});

/** The page's preview: just this widget, in the theme, with what the Core would fill in. */
export function widgetPreviewState(widget: PlayerWidget, theme: PlayerTheme, filled: Record<string, unknown>): PlayerState {
  const stage = STAGES[widget.type as WidgetType] ?? {
    canvas: { width: 1280, height: 720 },
    box: (w: PlayerWidget) => ({ x: 0, y: 0, width: w.width, height: w.height }),
  };
  const { locked: _locked, anchor: _anchor, ...rest } = widget;
  return {
    layout: {
      canvas: stage.canvas,
      widgets: [{ ...rest, ...stage.box(widget), layer: 1, visible: true, live: { ...filled, look: theme.look } }],
    },
    theme,
  };
}
