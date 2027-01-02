/**
 * The event list's events (O-10, S-O12), Core side.
 *
 * - Follows, subs and resubs, gift subs, cheers, raids and payments from donors (under the Donations
 *   switch, whatever they were for) join the list, newest first,
 *   kept in the `overlay-events` settings area so the list comes back as it was after a restart.
 *   Just before the overlay state is published, `withEventListValues` puts them into each event
 *   list widget's `events` prop (its kinds, at most its count, and for "Start empty" only those
 *   since this stream went live). They are never saved in the layout.
 * - "It updates the moment an alert starts, so the list and the alert agree": an event whose alert
 *   waits in the Alerts queue (behind another alert, held, or waiting for approval) joins when the
 *   alert starts. One that is dropped from the queue (a held alert dismissed, an alert rejected)
 *   never joins. One with no alert joins straight away (after a moment for its rule to ask).
 * - A donation that came late (`quiet: "later"`), or was made while ShowSteward was closed, joins at
 *   once, in its own place by time.
 * - Test events never join (tests never reach the bus, and anything marked as a test is left out).
 * - A viewer who is banned leaves the list.
 * - A new stream (stream-status says which is) starts "Start empty" afresh.
 * - A rehearsal's pretend audience (D-47, events marked `rehearsal`) joins a copy of the list that is shown
 *   while it runs and never saved; it goes when the rehearsal ends (rehearsal/pretend-copy.ts).
 *
 * Only on-stream content (decision record 24): the name as it shows on stream and the amount in
 * words. The viewer's id is kept here only to take their rows off after a ban; it never reaches a
 * page.
 */
import {
  banPayloadSchema,
  cheerPayloadSchema,
  DONOR_EVENTS,
  cutWords,
  donorPayment,
  WISHLIST_EVENTS,
  wishlistGift,
  wishlistOnStream,
  EVENT_LIST_KINDS,
  EVENT_LIST_LIMITS,
  followPayloadSchema,
  giftBatchPayloadSchema,
  giftSinglePayloadSchema,
  raidPayloadSchema,
  resubPayloadSchema,
  subPayloadSchema,
  withLive,
  type DonorPayment,
  type EventListItem,
  type EventListKind,
  type PlayerState,
  type QueueState,
  type StreamEvent,
} from "@showsteward/protocol";
import { parseEventListProps } from "@showsteward/player";
import type { DeliveryMeta, EventBus } from "../engine/index.js";
import { formatMoney, streamStartOf } from "../engine/index.js";
import type { Clock, Logger, Schedule } from "../ports/index.js";
import { createPretendCopy, type RehearsalSwitchView } from "../rehearsal/index.js";
import type { PlayOutcome, Scheduler } from "../scheduler/index.js";
import { defineArea, type Settings } from "../settings/index.js";

/** The widget type the player registers (packages/player/src/widgets/event-list.ts). */
export const EVENT_LIST_WIDGET_TYPE = "event-list";

/** One event in the list, with who it was about (for bans; never published). */
export interface StoredEvent extends EventListItem {
  readonly userId: string | null;
}

export interface OverlayEvents {
  /** Newest first. */
  readonly items: readonly StoredEvent[];
  /** When this stream went live (for "Start empty"); null before the first time. */
  readonly since: number | null;
}

const EMPTY: OverlayEvents = { items: [], since: null };

/** The bus events that join the list. */
export const EVENT_LIST_SOURCES = [
  "twitch.follow",
  "twitch.sub",
  "twitch.resub",
  "twitch.gift.single",
  "twitch.gift.batch",
  "twitch.cheer",
  "twitch.raid",
  ...DONOR_EVENTS,
  ...WISHLIST_EVENTS,
];

/** How long an event's rule has to ask for an alert before the event joins on its own. */
export const EVENT_LIST_ALERT_WAIT_MS = 1_500;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const time = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);

/** Checks the saved document; rows it cannot use are dropped rather than refusing the file. */
export function parseOverlayEvents(data: unknown): OverlayEvents {
  if (!isObj(data)) throw new Error("must be an object");
  const items: StoredEvent[] = [];
  for (const raw of Array.isArray(data.items) ? data.items : []) {
    if (!isObj(raw)) continue;
    const { id, kind, name, amount, at, userId } = raw;
    if (typeof id !== "string" || !(EVENT_LIST_KINDS as readonly unknown[]).includes(kind)) continue;
    if (typeof name !== "string" || name.trim() === "" || typeof amount !== "string" || time(at) === null) continue;
    items.push({
      id: id.slice(0, 64),
      kind: kind as EventListKind,
      name: name.slice(0, EVENT_LIST_LIMITS.name),
      amount: amount.slice(0, EVENT_LIST_LIMITS.amount),
      at: at as number,
      userId: typeof userId === "string" && userId.length <= 64 ? userId : null,
    });
    if (items.length >= EVENT_LIST_LIMITS.kept) break;
  }
  return { items, since: time(data.since) };
}

export const overlayEventsArea = defineArea<OverlayEvents>({
  name: "overlay-events",
  version: 1,
  defaults: EMPTY,
  parse: parseOverlayEvents,
});

const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
/** What a payment says beside the name. As short as the other rows' words ("new sub", "5 gift subs"), so the name keeps its room. */
function donorWords(payment: DonorPayment): string {
  const money = formatMoney(payment.amount.value, payment.amount.currency);
  switch (payment.kind) {
    case "donation":
      return money;
    case "membership":
      return payment.first ? "new member" : "renewed";
    case "shop-order":
      return `${money} order`;
    case "commission":
      return "commission";
    case "chat-gift":
      return count(payment.items, "gift to chat", "gifts to chat");
  }
}
const SUB_WORDS = { 1: "new sub", 2: "Tier 2 sub", 3: "Tier 3 sub" } as const;

/** A row for an event, or null for one that does not join (a gifted sub's recipient: the gift joins). */
export function eventListRowOf(
  event: Pick<StreamEvent, "type" | "payload">,
): { kind: EventListKind; name: string; amount: string; userId: string | null } | null {
  const payment = donorPayment(event);
  if (payment) return { kind: "donation", name: payment.donorName.slice(0, 64), userId: null, amount: donorWords(payment) };
  const gift = wishlistGift(event);
  if (gift) {
    // Shown and hidden with donations, as every other thing supporters buy.
    const { who, did } = wishlistOnStream(gift, gift.amount ? formatMoney(gift.amount.value, gift.amount.currency) : "");
    return { kind: "donation", name: who.slice(0, EVENT_LIST_LIMITS.name), userId: null, amount: cutWords(did, EVENT_LIST_LIMITS.amount) };
  }
  const viewer = (u: { id: string; displayName: string; login: string } | null) => ({
    name: (u?.displayName || u?.login || "Anonymous").slice(0, 64),
    userId: u?.id ?? null,
  });
  switch (event.type) {
    case "twitch.follow": {
      const p = followPayloadSchema.safeParse(event.payload);
      return p.success ? { kind: "follow", ...viewer(p.data.user), amount: "followed" } : null;
    }
    case "twitch.sub": {
      const p = subPayloadSchema.safeParse(event.payload);
      return p.success && !p.data.isGift ? { kind: "sub", ...viewer(p.data.user), amount: SUB_WORDS[p.data.tier] } : null;
    }
    case "twitch.resub": {
      const p = resubPayloadSchema.safeParse(event.payload);
      return p.success ? { kind: "sub", ...viewer(p.data.user), amount: count(p.data.months, "month") } : null;
    }
    case "twitch.gift.single": {
      const p = giftSinglePayloadSchema.safeParse(event.payload);
      return p.success ? { kind: "gift", ...viewer(p.data.user), amount: "1 gift sub" } : null;
    }
    case "twitch.gift.batch": {
      const p = giftBatchPayloadSchema.safeParse(event.payload);
      return p.success ? { kind: "gift", ...viewer(p.data.user), amount: count(p.data.count, "gift sub") } : null;
    }
    case "twitch.cheer": {
      const p = cheerPayloadSchema.safeParse(event.payload);
      return p.success ? { kind: "cheer", ...viewer(p.data.user), amount: count(p.data.bits, "bit") } : null;
    }
    case "twitch.raid": {
      const p = raidPayloadSchema.safeParse(event.payload);
      return p.success ? { kind: "raid", ...viewer(p.data.user), amount: count(p.data.viewers, "raider") } : null;
    }
    default:
      return null;
  }
}

/** A copy of the state with each event list widget's rows filled in. Other widgets are untouched. */
export function withEventListValues(state: PlayerState, events: OverlayEvents): PlayerState {
  return withLive(state, EVENT_LIST_WIDGET_TYPE, ({ props }) => {
    const parsed = parseEventListProps(props);
    if (!parsed.ok) return null;
    const { kinds, count: shown, startEmpty } = parsed.value;
    const rows = events.items
      .filter((e) => kinds.includes(e.kind) && (!startEmpty || events.since === null || e.at >= events.since))
      .slice(0, shown)
      .map(({ id, kind, name, amount }) => ({ id, kind, name, amount }));
    return { events: rows };
  });
}

export interface OverlayEventsDeps {
  /** Must be open, with `overlayEventsArea` registered. */
  settings: Settings;
  bus: Pick<EventBus, "subscribe">;
  /** The scheduler: when each event's alert starts, and how each one ends. */
  queue: Pick<Scheduler, "state" | "subscribe" | "onOutcome">;
  /** Rehearsal (D-47): what its pretend audience adds is shown while it runs, and goes when it ends. */
  rehearsal?: RehearsalSwitchView;
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
}

export interface OverlayEventsTracker {
  start(): void;
  stop(): void;
  values(): OverlayEvents;
  /** Called after the list changes. */
  subscribe(listener: (events: OverlayEvents) => void): () => void;
}

interface Pending {
  readonly item: StoredEvent;
  /** The alert asked for a turn: wait for it to start. */
  queued: boolean;
  /** A rehearsal's pretend audience made it. */
  pretend: boolean;
  cancel: () => void;
}

/** What the Alerts lane says about an event: it started, it was dropped, it waits, or nothing about it. */
function alertOf(state: QueueState, eventId: string): "started" | "dropped" | "waiting" | null {
  const lane = state.lanes.find((l) => l.id === "alerts");
  if (!lane) return null;
  if (lane.running.some((r) => r.eventId === eventId)) return "started";
  const done = lane.recent.filter((r) => r.eventId === eventId);
  // Played, or counted in a bundle or a catch-up alert. One that ran and was then skipped joined
  // when it started; skipped, rejected or timed out before it ran, it never shows.
  if (done.some((r) => r.outcome === "played" || r.outcome === "bundled" || r.outcome === "caught-up")) return "started";
  if (lane.queued.some((q) => q.eventId === eventId)) return "waiting";
  if (done.length > 0) return "dropped";
  return null;
}

export function createOverlayEvents(deps: OverlayEventsDeps): OverlayEventsTracker {
  const log = deps.logger.child("overlay-events");
  const stops: (() => void)[] = [];
  const pending = new Map<string, Pending>();
  const now = () => deps.clock.now().getTime();
  const kept = createPretendCopy({
    settings: deps.settings,
    area: overlayEventsArea,
    ...(deps.rehearsal ? { rehearsal: deps.rehearsal } : {}),
    onError: (err) => log.warn("an event list listener failed", { error: err }),
  });
  const change = (make: (list: OverlayEvents) => OverlayEvents, pretend = false) =>
    void kept.change(make, pretend).catch((err: unknown) => log.warn("could not save the event list", { error: err }));

  const join = (item: StoredEvent, pretend: boolean) =>
    change((list) => {
      if (list.items.some((e) => e.id === item.id)) return list;
      const before = list.items.findIndex((e) => e.at <= item.at);
      const items = before === -1 ? [...list.items, item] : list.items.toSpliced(before, 0, item);
      return { ...list, items: items.slice(0, EVENT_LIST_LIMITS.kept) };
    }, pretend);

  const settle = (id: string, p: Pending, state: QueueState) => {
    const said = alertOf(state, id);
    if (said === "started") {
      pending.delete(id);
      p.cancel();
      join({ ...p.item, at: now() }, p.pretend);
    } else if (said === "dropped") {
      pending.delete(id);
      p.cancel();
    } else if (said === "waiting") p.queued = true;
  };

  const onQueue = (state: QueueState) => {
    for (const [id, p] of [...pending]) settle(id, p, state);
  };

  /** Told of every alert that ends: the queue's state lists only the last few, too few for a catch-up or a cleared queue. */
  const onOutcome = (ended: PlayOutcome) => {
    if (ended.lane !== "alerts" || ended.test) return;
    const id = ended.eventId.slice(0, 64);
    const p = pending.get(id);
    if (!p) return;
    const shown = ended.ran || ended.outcome === "bundled" || ended.outcome === "caught-up";
    // Another rule's alert for the same event may still be waiting.
    if (!shown && deps.queue.state().lanes.some((l) => l.id === "alerts" && [...l.running, ...l.queued].some((q) => q.eventId === id))) return;
    pending.delete(id);
    p.cancel();
    if (shown) join({ ...p.item, at: now() }, p.pretend);
  };

  const onEvent = (event: StreamEvent, meta: DeliveryMeta) => {
    if (meta.test) return;
    const pretend = meta.rehearsal === true;
    if (event.type === "stream.started") {
      if (streamStartOf(event).newStream && !pretend) change((list) => ({ ...list, since: now() }));
      return;
    }
    if (event.type === "twitch.ban") {
      const p = banPayloadSchema.safeParse(event.payload);
      if (!p.success || !p.data.permanent) return;
      const banned = p.data.user.id;
      for (const [id, waiting] of [...pending]) {
        if (waiting.item.userId !== banned) continue;
        pending.delete(id);
        waiting.cancel();
      }
      // A pretend ban is not a ban (D-47): it takes them off only what the rehearsal shows.
      change((list) => (list.items.some((e) => e.userId === banned) ? { ...list, items: list.items.filter((e) => e.userId !== banned) } : list), pretend);
      return;
    }
    const row = eventListRowOf(event);
    if (!row) return;
    const item: StoredEvent = { id: event.id.slice(0, 64), ...row, at: now() };
    /** For one that comes without its alert, which may be long after it was made. */
    const ownTime = Math.min(event.timestamp, now());
    if (meta.quiet === "later" || meta.quiet === "everything") return join({ ...item, at: ownTime }, pretend);
    const p: Pending = { item, queued: false, pretend, cancel: () => {} };
    pending.set(item.id, p);
    // Too many waiting (a long hold): the oldest join now rather than be lost.
    if (pending.size > 500) {
      const [oldest, first] = pending.entries().next().value as [string, Pending];
      pending.delete(oldest);
      first.cancel();
      join(first.item, first.pretend);
    }
    p.cancel = deps.schedule(() => {
      if (pending.get(item.id) !== p) return;
      settle(item.id, p, deps.queue.state());
      // No alert asked for a turn: it joins now.
      if (pending.get(item.id) === p && !p.queued) {
        pending.delete(item.id);
        join({ ...item, at: meta.quiet ? ownTime : now() }, pretend);
      }
    }, EVENT_LIST_ALERT_WAIT_MS);
  };

  return {
    start() {
      if (stops.length > 0) return;
      stops.push(deps.bus.subscribe(onEvent, { types: [...EVENT_LIST_SOURCES, "twitch.ban", "stream.started"] }));
      stops.push(deps.queue.onOutcome(onOutcome));
      stops.push(deps.queue.subscribe(onQueue));
    },
    stop() {
      for (const stop of stops.splice(0)) stop();
      for (const p of pending.values()) p.cancel();
      pending.clear();
    },
    values: kept.shown,
    subscribe: kept.subscribe,
  };
}
