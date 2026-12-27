/**
 * The event list (O-10, S-O12): the last few follows, subs, gift subs, cheers, raids and
 * donations, newest at the top, on the look's card.
 *
 * The Core keeps the events (packages/core/src/overlay/event-list.ts) and puts them into this
 * widget's `events` prop when it publishes the state, newest first, already without the ones a
 * "Start empty" list leaves out; so a page that loads or reconnects shows the list at once. This
 * widget picks the kinds that are switched on and the number to show. A new row slides in with the
 * accent colour behind it for 3 seconds and the oldest fades out (CSS; nothing waits for a frame).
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
import { applyLook, parseLook, textProp, type OverlayLook } from "./look.js";
import { buildIcon } from "./icon.js";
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

interface Shown {
  readonly li: HTMLElement;
  readonly name: HTMLElement;
  stopFresh: (() => void) | null;
}

function mountEventList(ctx: WidgetContext, first: EventListProps) {
  const doc = ctx.element.ownerDocument;
  const root = ctx.element;
  root.classList.add("ss-events");
  const card = doc.createElement("div");
  card.className = "ss-card ss-card--events";
  const label = doc.createElement("div");
  label.className = "ss-card__label";
  const list = doc.createElement("ol");
  list.className = "ss-events__list";
  card.append(label, list);
  root.append(card);

  const shown = new Map<string, Shown>();
  let loaded = false;

  const buildRow = (row: EventListRow): Pick<Shown, "li" | "name"> => {
    const li = doc.createElement("li");
    li.className = "ss-events__row";
    li.dataset.kind = row.kind;
    const name = doc.createElement("b");
    name.className = "ss-events__name";
    name.textContent = row.name;
    const amount = doc.createElement("em");
    amount.className = "ss-events__amount";
    amount.textContent = row.amount;
    li.append(buildIcon(doc, EVENT_LIST_ICONS[row.kind], "ss-events__icon"), name, amount);
    return { li, name };
  };

  const show = (p: EventListProps) => {
    applyLook(root, p.look);
    root.dataset.newest = p.newest;
    root.dataset.amounts = p.amounts ? "on" : "off";
    root.style.setProperty("--ss-events-size", `${p.fontSize}px`);
    label.textContent = p.title;
    label.hidden = p.title === "";
    const rows = eventListRows(p);
    const wanted = new Set(rows.map((r) => r.id));
    // The oldest fade out where they are (CSS), then go.
    for (const [id, s] of shown) {
      if (wanted.has(id)) continue;
      shown.delete(id);
      s.stopFresh?.();
      s.li.classList.add("is-leaving");
      ctx.later(() => s.li.remove(), EVENT_LIST_TIMES.leaveMs);
    }
    const ordered = rows.map((row) => {
      const known = shown.get(row.id);
      if (known) {
        // A name is covered, or no longer, while its row shows (O-23).
        if (known.name.textContent !== row.name) known.name.textContent = row.name;
        return known.li;
      }
      const s: Shown = { ...buildRow(row), stopFresh: null };
      const { li } = s;
      // A new event (not the rows a page loads with) gets the accent for a moment.
      if (loaded) {
        li.classList.add("is-new");
        s.stopFresh = ctx.later(() => {
          s.stopFresh = null;
          li.classList.remove("is-new");
        }, EVENT_LIST_TIMES.freshMs);
      }
      shown.set(row.id, s);
      return li;
    });
    // Only new rows are put in: moving one that is already there starts its animation again.
    let at = 0;
    for (const li of ordered) {
      while (list.children[at]?.classList.contains("is-leaving")) at++;
      if (list.children[at] !== li) list.insertBefore(li, list.children[at] ?? null);
      at++;
    }
    card.hidden = rows.length === 0;
    loaded = true;
  };

  show(first);
  return { update: show };
}

export const eventList: WidgetDefinition<EventListProps> = {
  type: "event-list",
  props: parseEventListProps,
  mount: mountEventList,
};
