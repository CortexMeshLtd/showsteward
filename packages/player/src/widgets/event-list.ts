/**
 * The event list (O-10, S-O12): the last few follows, subs, gift subs, cheers, raids and
 * donations, newest at the top, on the look's card.
 *
 * The Core keeps the events (packages/core/src/overlay/event-list.ts) and puts them into this
 * widget's `events` prop when it publishes the state, newest first, already without the ones a
 * "Start empty" list leaves out; so a page that loads or reconnects shows the list at once. This
 * widget picks the kinds that are switched on and the number to show. It says for 3 seconds that a
 * new row is lit, and keeps the oldest for the moment it takes to go.
 * No rows: nothing on stream.
 *
 * Props:
 *   events      [{ id, kind, name, amount }] newest first (from the Core); absent shows nothing
 *   title       the small line above, up to 60 characters, default "Recent"; empty hides it
 *   count       how many rows, 1 to 10, default 5
 *   newest      "top" (default) or "bottom": where a new one appears
 *   amounts     show "7 months", "500 bits", "£5.00" ..., default true
 *   kinds       the kinds shown, default all six (follow, sub, gift, cheer, raid, donation)
 *   startEmpty  the Core's: start empty when you go live (default false, "Keep the list")
 *   fontSize    the rows' text in canvas pixels, 12 to 96, default 28
 *   look        "marquee" (default), "clean", "neon" or "cosy"
 *
 * Every string goes in as text.
 */
import { EVENT_LIST_KINDS, EVENT_LIST_LIMITS, fail, ok, type EventListKind, type Result, type TextIcon } from "@showsteward/protocol";
import { eventListNow } from "../looks/kinds/event-list.js";
import { parseLook, textProp, type OverlayLook } from "./look.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

export interface EventListRow {
  readonly id: string;
  readonly kind: EventListKind;
  readonly name: string;
  readonly amount: string;
}

export interface EventListProps {
  readonly events: readonly EventListRow[];
  readonly title: string;
  readonly count: number;
  readonly newest: "top" | "bottom";
  readonly amounts: boolean;
  readonly kinds: readonly EventListKind[];
  readonly startEmpty: boolean;
  readonly fontSize: number;
  readonly look: OverlayLook;
}

export const EVENT_LIST_DEFAULTS = {
  title: "Recent",
  count: EVENT_LIST_LIMITS.defaultShown,
  newest: "top",
  amounts: true,
  kinds: EVENT_LIST_KINDS,
  startEmpty: false,
  fontSize: 28,
} as const;

/** How long a new row keeps the accent behind it, and how long the oldest takes to fade out. */
export const EVENT_LIST_TIMES = { freshMs: 3_000, leaveMs: 400 } as const;

export const EVENT_LIST_ICONS: Readonly<Record<EventListKind, TextIcon>> = {
  follow: "heart",
  sub: "star",
  gift: "gift",
  cheer: "zap",
  raid: "send",
  donation: "dollar",
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const wholeIn = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

function parseRows(raw: unknown): Result<EventListRow[]> {
  if (raw === undefined || raw === null) return ok([]);
  if (!Array.isArray(raw) || raw.length > EVENT_LIST_LIMITS.kept) return fail(`events must be a list of up to ${EVENT_LIST_LIMITS.kept}`);
  const rows: EventListRow[] = [];
  for (const row of raw) {
    if (!isObj(row)) return fail("each event must be an object");
    const { id, kind, name, amount = "" } = row;
    if (typeof id !== "string" || id === "" || id.length > 64) return fail("each event needs an id");
    if (!(EVENT_LIST_KINDS as readonly unknown[]).includes(kind)) return fail(`an event's kind must be ${EVENT_LIST_KINDS.join(", ")}`);
    if (typeof name !== "string" || name.trim() === "" || name.length > EVENT_LIST_LIMITS.name) return fail("each event needs a name");
    if (typeof amount !== "string" || amount.length > EVENT_LIST_LIMITS.amount) return fail("an event's amount must be text");
    rows.push({ id, kind: kind as EventListKind, name, amount });
  }
  return ok(rows);
}

export function parseEventListProps(raw: RawProps): Result<EventListProps> {
  const look = parseLook(raw);
  if (!look.ok) return look;
  const title = textProp(raw, "title", EVENT_LIST_LIMITS.title, EVENT_LIST_DEFAULTS.title);
  if (!title.ok) return title;
  const events = parseRows(raw.events);
  if (!events.ok) return events;
  const {
    count = EVENT_LIST_DEFAULTS.count,
    newest = EVENT_LIST_DEFAULTS.newest,
    amounts = true,
    startEmpty = false,
    fontSize = EVENT_LIST_DEFAULTS.fontSize,
  } = raw;
  if (!wholeIn(count, EVENT_LIST_LIMITS.minShown, EVENT_LIST_LIMITS.maxShown))
    return fail(`count must be a whole number from ${EVENT_LIST_LIMITS.minShown} to ${EVENT_LIST_LIMITS.maxShown}`);
  if (newest !== "top" && newest !== "bottom") return fail('newest must be "top" or "bottom"');
  if (typeof amounts !== "boolean") return fail("amounts must be true or false");
  if (typeof startEmpty !== "boolean") return fail("startEmpty must be true or false");
  if (!wholeIn(fontSize, 12, 96)) return fail("fontSize must be a whole number from 12 to 96");
  const kinds = raw.kinds ?? EVENT_LIST_DEFAULTS.kinds;
  if (!Array.isArray(kinds) || !kinds.every((k) => (EVENT_LIST_KINDS as readonly unknown[]).includes(k)))
    return fail(`kinds must be a list of ${EVENT_LIST_KINDS.join(", ")}`);
  return ok({
    events: events.value,
    title: title.value,
    count,
    newest,
    amounts,
    // In the list's own order, each once.
    kinds: EVENT_LIST_KINDS.filter((k) => (kinds as unknown[]).includes(k)),
    startEmpty,
    fontSize,
    look: look.value,
  });
}

/** The rows the widget shows, top to bottom. */
export function eventListRows(p: Pick<EventListProps, "events" | "kinds" | "count" | "newest">): EventListRow[] {
  const shown = p.events.filter((e) => p.kinds.includes(e.kind)).slice(0, p.count);
  return p.newest === "top" ? shown : shown.reverse();
}

/** A row that is on show. */
export interface EventListShown {
  readonly row: EventListRow;
  readonly lit: boolean;
  readonly leaving: boolean;
}

function mountEventList(ctx: WidgetContext, first: EventListProps) {
  type Shown = { row: EventListRow; lit: boolean; leaving: boolean };
  let props = first;
  /** Top to bottom, those on their way out among them. */
  let shown: Shown[] = [];
  let loaded = false;

  /** `lit`: a new event, not one the page loads with. */
  const come = (row: EventListRow): Shown => {
    const made: Shown = { row, lit: loaded, leaving: false };
    if (loaded)
      ctx.later(() => {
        made.lit = false;
        ctx.listsChanged();
      }, EVENT_LIST_TIMES.freshMs);
    return made;
  };
  const leave = (gone: Shown): void => {
    if (gone.leaving) return;
    gone.leaving = true;
    ctx.later(() => {
      shown = shown.filter((s) => s !== gone);
      ctx.listsChanged();
    }, EVENT_LIST_TIMES.leaveMs);
  };

  const update = (p: EventListProps): void => {
    props = p;
    const there = new Map(shown.filter((s) => !s.leaving).map((s) => [s.row.id, s]));
    const next = eventListRows(p).map((row) => {
      const known = there.get(row.id);
      // A name is covered, or no longer, while its row shows (O-23).
      return known ? Object.assign(known, { row }) : come(row);
    });
    const back = new Set(next.map((s) => s.row.id));
    // What has gone plays out where it was: before whatever came after it.
    let at = next.length;
    for (const old of [...shown].reverse()) {
      const place = next.indexOf(old);
      if (place >= 0) at = place;
      else if (!back.has(old.row.id)) {
        next.splice(at, 0, old);
        leave(old);
      }
    }
    shown = next;
    loaded = true;
  };

  update(first);
  return { update, shows: () => eventListNow(props, shown) };
}

export const eventList: WidgetDefinition<EventListProps> = {
  type: "event-list",
  props: parseEventListProps,
  mount: mountEventList,
};
