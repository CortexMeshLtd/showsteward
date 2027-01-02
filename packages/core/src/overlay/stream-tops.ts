/**
 * Top of the stream (O-13, S-O15), Core side: who has given the most this stream.
 *
 * - Kept in the `stream-tops` settings area, so a restart keeps them. Just before the overlay state
 *   is published, `withStreamTops` puts the leaders into each Top of the stream widget's `leaders`
 *   prop, and the words for {top_cheerer}, {top_gifter} and {top_donation} into text widgets. The
 *   same words are template values for chat replies and rules (`variables`).
 * - Rows: top cheerer (most bits in total), top gifter (most gift subs), biggest donation (largest
 *   single one), top donor (most donated in total), biggest cheer (largest single cheer) and
 *   biggest raid. A tie keeps whoever got there first.
 * - The tops start again with each new stream (a drop of up to 10 minutes counts as the same
 *   stream), or with "Start again now", which can be undone for a short while.
 * - Test events, and anonymous gifts and cheers, are not counted.
 * - A rehearsal's pretend audience (D-47, events marked `rehearsal`) counts in a copy that is shown while it
 *   runs and never saved; it goes when the rehearsal ends (rehearsal/pretend-copy.ts).
 * - Donations: ShowSteward has no exchange rates, so donations are compared in the currency of the
 *   first donation of the stream; one in another currency is shown in the event list and alerts
 *   but does not take a top.
 *
 * Only on-stream content (decision record 24): the name as it shows on stream and the amount.
 */
import {
  cheerPayloadSchema,
  DONATED_EVENTS,
  DONATION_EVENTS,
  donatedMoney,
  PRIVATE_DONOR,
  giftBatchPayloadSchema,
  giftSinglePayloadSchema,
  raidPayloadSchema,
  STREAM_TOP_LIMITS,
  STREAM_TOP_VARIABLES,
  streamTopWords,
  withLive,
  withFilledText,
  type PlayerState,
  type StreamEvent,
  type StreamTopLeader,
  type StreamTopLeaders,
} from "@showsteward/protocol";
import type { DeliveryMeta, EventBus } from "../engine/index.js";
import { formatMoney, streamStartOf } from "../engine/index.js";
import type { Clock, Logger } from "../ports/index.js";
import { createPretendCopy, type RehearsalSwitchView } from "../rehearsal/index.js";
import { defineArea, type Settings } from "../settings/index.js";

/** The widget type the player registers (packages/player/src/widgets/stream-tops.ts). */
export const STREAM_TOPS_WIDGET_TYPE = "stream-tops";
const TEXT_WIDGET_TYPE = "text-label";

/** One person's running total (bits, gift subs, money) and when they reached it. */
export interface Tally {
  readonly name: string;
  readonly total: number;
  readonly reachedAt: number;
}

/** One single largest thing (a donation, a cheer, a raid). */
export interface Biggest {
  readonly name: string;
  readonly value: number;
}

export interface StreamTops {
  /** When the tops last started again; null before the first time. */
  readonly startedAt: number | null;
  /** The currency donations are compared in this stream: the first donation's. */
  readonly currency: string | null;
  /** By viewer id (cheers, gifts) or by name (donations, which have no Twitch account). */
  readonly cheerers: Readonly<Record<string, Tally>>;
  readonly gifters: Readonly<Record<string, Tally>>;
  readonly donors: Readonly<Record<string, Tally>>;
  readonly biggestDonation: Biggest | null;
  readonly biggestCheer: Biggest | null;
  readonly biggestRaid: Biggest | null;
}

const FRESH = { cheerers: {}, gifters: {}, donors: {}, biggestDonation: null, biggestCheer: null, biggestRaid: null, currency: null } as const;
const EMPTY: StreamTops = { startedAt: null, ...FRESH };

/** Most people kept in each tally; past it the smallest totals go. */
const MAX_PEOPLE = 500;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const time = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const amount = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1e12 ? v : null);
const name = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, STREAM_TOP_LIMITS.name) : null);

function parseTallies(data: unknown): Record<string, Tally> {
  const out: Record<string, Tally> = {};
  if (!isObj(data)) return out;
  for (const [key, raw] of Object.entries(data).slice(0, MAX_PEOPLE)) {
    if (!isObj(raw)) continue;
    const who = name(raw.name);
    const total = amount(raw.total);
    const at = time(raw.reachedAt);
    if (who && total !== null && at !== null) out[key.slice(0, 100)] = { name: who, total, reachedAt: at };
  }
  return out;
}

function parseBiggest(data: unknown): Biggest | null {
  if (!isObj(data)) return null;
  const who = name(data.name);
  const value = amount(data.value);
  return who && value !== null ? { name: who, value } : null;
}

/** Checks the saved document; anything it cannot use is dropped rather than refusing the file. */
export function parseStreamTops(data: unknown): StreamTops {
  if (!isObj(data)) throw new Error("must be an object");
  return {
    startedAt: time(data.startedAt),
    currency: typeof data.currency === "string" && /^[A-Z]{3}$/.test(data.currency) ? data.currency : null,
    cheerers: parseTallies(data.cheerers),
    gifters: parseTallies(data.gifters),
    donors: parseTallies(data.donors),
    biggestDonation: parseBiggest(data.biggestDonation),
    biggestCheer: parseBiggest(data.biggestCheer),
    biggestRaid: parseBiggest(data.biggestRaid),
  };
}

export const streamTopsArea = defineArea<StreamTops>({
  name: "stream-tops",
  version: 1,
  defaults: EMPTY,
  parse: parseStreamTops,
});

const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

/** The most, and of equals whoever got there first. */
function lead(tallies: Readonly<Record<string, Tally>>): Tally | null {
  let best: Tally | null = null;
  for (const t of Object.values(tallies)) if (!best || t.total > best.total || (t.total === best.total && t.reachedAt < best.reachedAt)) best = t;
  return best;
}

/** Who leads each row, with the amount in words. */
export function streamTopLeaders(tops: StreamTops): StreamTopLeaders {
  const money = (value: number) => (tops.currency ? formatMoney(value, tops.currency) : String(value));
  const of = (who: { name: string } | null, words: (n: number) => string, n: number | undefined): StreamTopLeader | null =>
    who && n !== undefined ? { name: who.name, amount: words(n) } : null;
  const cheerer = lead(tops.cheerers);
  const gifter = lead(tops.gifters);
  const donor = lead(tops.donors);
  return {
    "top-cheerer": of(cheerer, (n) => count(n, "bit"), cheerer?.total),
    "top-gifter": of(gifter, (n) => count(n, "sub"), gifter?.total),
    "biggest-donation": of(tops.biggestDonation, money, tops.biggestDonation?.value),
    "top-donor": of(donor, money, donor?.total),
    "biggest-cheer": of(tops.biggestCheer, (n) => count(n, "bit"), tops.biggestCheer?.value),
    "biggest-raid": of(tops.biggestRaid, (n) => count(n, "raider"), tops.biggestRaid?.value),
  };
}

/** {top_cheerer}, {top_gifter} and {top_donation}: "name (amount)", or "" before anyone. */
export function streamTopVariables(leaders: StreamTopLeaders): Record<string, string> {
  return Object.fromEntries(Object.entries(STREAM_TOP_VARIABLES).map(([variable, kind]) => [variable, streamTopWords(leaders[kind])]));
}

const VARIABLE = /\{(top_cheerer|top_gifter|top_donation)\}/g;

/**
 * A copy of the state with each Top of the stream widget's leaders filled in, and the tops' words
 * in text widgets that use them. Other widgets are untouched. `nameOnStream`: how a name goes on
 * stream (O-23); in a text widget it can not be told from the streamer's words afterwards.
 */
export function withStreamTops(state: PlayerState, tops: StreamTops, nameOnStream: (name: string) => string = (name) => name): PlayerState {
  if (!state.layout.widgets.some((w) => w.type === STREAM_TOPS_WIDGET_TYPE || w.type === TEXT_WIDGET_TYPE)) return state;
  const leaders = streamTopLeaders(tops);
  const words = streamTopVariables(
    Object.fromEntries(Object.entries(leaders).map(([top, who]) => [top, who && { ...who, name: nameOnStream(who.name) }])) as StreamTopLeaders,
  );
  const filled = withFilledText(state, "{top_", (t) => t.replace(VARIABLE, (_m, v: string) => words[v] ?? ""));
  return withLive(filled, STREAM_TOPS_WIDGET_TYPE, () => ({ leaders }));
}

/** Adds to someone's total; the smallest totals go past the limit. */
function add(tallies: Readonly<Record<string, Tally>>, key: string, who: string, by: number, at: number): Record<string, Tally> {
  const before = tallies[key];
  const next = { ...tallies, [key]: { name: who, total: Math.round(((before?.total ?? 0) + by) * 100) / 100, reachedAt: at } };
  const keys = Object.keys(next);
  if (keys.length > MAX_PEOPLE) {
    const smallest = keys.reduce((a, b) => (next[a]!.total <= next[b]!.total ? a : b));
    delete next[smallest];
  }
  return next;
}

const bigger = (now: Biggest | null, who: string, value: number): Biggest | null => (!now || value > now.value ? { name: who, value } : now);

/** The tops after one event; the same object when it changes nothing. */
export function countForTops(tops: StreamTops, event: Pick<StreamEvent, "type" | "payload">, at: number): StreamTops {
  switch (event.type) {
    case "twitch.cheer": {
      const p = cheerPayloadSchema.safeParse(event.payload);
      if (!p.success || !p.data.user) return tops;
      const { user, bits } = p.data;
      const who = user.displayName || user.login;
      return { ...tops, cheerers: add(tops.cheerers, user.id, who, bits, at), biggestCheer: bigger(tops.biggestCheer, who, bits) };
    }
    case "twitch.gift.single":
    case "twitch.gift.batch": {
      const p = event.type === "twitch.gift.single" ? giftSinglePayloadSchema.safeParse(event.payload) : giftBatchPayloadSchema.safeParse(event.payload);
      if (!p.success || !p.data.user) return tops;
      const subs = "count" in p.data ? p.data.count : 1;
      return { ...tops, gifters: add(tops.gifters, p.data.user.id, p.data.user.displayName || p.data.user.login, subs, at) };
    }
    case "twitch.raid": {
      const p = raidPayloadSchema.safeParse(event.payload);
      if (!p.success) return tops;
      return { ...tops, biggestRaid: bigger(tops.biggestRaid, p.data.user.displayName || p.data.user.login, p.data.viewers) };
    }
    case DONATION_EVENTS.donation:
    case DONATION_EVENTS["wishlist-chip-in"]: {
      const given = donatedMoney(event);
      if (!given) return tops;
      const who = name(given.donorName);
      const { value, currency } = given.amount;
      if (!who || (tops.currency !== null && tops.currency !== currency)) return tops;
      // Hidden donors all arrive as "Someone" (or "Anonymous"): one of them can have the biggest donation, but
      // they are not one person to add up.
      const hidden = ["anonymous", PRIVATE_DONOR.toLowerCase()].includes(who.toLowerCase());
      return {
        ...tops,
        currency,
        donors: hidden ? tops.donors : add(tops.donors, who.toLowerCase(), who, value, at),
        biggestDonation: bigger(tops.biggestDonation, who, value),
      };
    }
    default:
      return tops;
  }
}

export interface StreamTopsDeps {
  /** Must be open, with `streamTopsArea` registered. */
  settings: Settings;
  bus: Pick<EventBus, "subscribe">;
  /** Rehearsal (D-47): what its pretend audience gives is shown while it runs, and goes when it ends. */
  rehearsal?: RehearsalSwitchView;
  clock: Clock;
  logger: Logger;
}

export interface StreamTopsTracker {
  start(): void;
  stop(): void;
  values(): StreamTops;
  leaders(): StreamTopLeaders;
  /** {top_cheerer}, {top_gifter} and {top_donation}. */
  variables(): Record<string, string>;
  /** "Start again now". */
  reset(): Promise<void>;
  /** Puts the tops back as they were before the last "Start again now". False when there is nothing to put back. */
  undoReset(): Promise<boolean>;
  canUndo(): boolean;
  subscribe(listener: (tops: StreamTops) => void): () => void;
}

/** How long "Start again now" can be undone (the toast's 10 seconds, and a little more). */
export const STREAM_TOPS_UNDO_MS = 15_000;

export const STREAM_TOP_SOURCES = ["twitch.cheer", "twitch.gift.single", "twitch.gift.batch", "twitch.raid", ...DONATED_EVENTS];

export function createStreamTops(deps: StreamTopsDeps): StreamTopsTracker {
  const log = deps.logger.child("stream-tops");
  const stops: (() => void)[] = [];
  const now = () => deps.clock.now().getTime();
  const kept = createPretendCopy({
    settings: deps.settings,
    area: streamTopsArea,
    ...(deps.rehearsal ? { rehearsal: deps.rehearsal } : {}),
    onError: (err) => log.warn("a tops listener failed", { error: err }),
  });
  /** What is shown: a rehearsal's while one runs. Saved changes go through `change`. */
  const current = kept.shown;
  let undo: { tops: StreamTops; until: number } | null = null;

  const change = (make: (tops: StreamTops) => StreamTops, pretend = false) =>
    kept.change(make, pretend).catch((err: unknown) => log.warn("could not save the tops", { error: err }));

  const onEvent = (event: StreamEvent, meta: DeliveryMeta) => {
    if (meta.test) return;
    if (event.type === "stream.started") {
      if (!streamStartOf(event).newStream || meta.rehearsal === true) return;
      undo = null;
      void change((tops) => ({ ...tops, ...FRESH, startedAt: now() }));
      return;
    }
    void change((tops) => countForTops(tops, event, now()), meta.rehearsal === true);
  };

  return {
    start() {
      if (stops.length > 0) return;
      stops.push(deps.bus.subscribe(onEvent, { types: [...STREAM_TOP_SOURCES, "stream.started"] }));
    },
    stop() {
      for (const stop of stops.splice(0)) stop();
    },
    values: current,
    leaders: () => streamTopLeaders(current()),
    variables: () => streamTopVariables(streamTopLeaders(current())),
    async reset() {
      // What is saved, not what a rehearsal shows: "Undo" puts back the real tops.
      const tops = deps.settings.get(streamTopsArea);
      undo = { tops, until: now() + STREAM_TOPS_UNDO_MS };
      await kept.change((t) => ({ ...t, ...FRESH, startedAt: now() }), false);
      log.info("tops started again by hand");
    },
    async undoReset() {
      if (!undo || now() > undo.until) return false;
      const { tops } = undo;
      undo = null;
      await kept.change(() => tops, false);
      return true;
    },
    canUndo: () => undo !== null && now() <= undo.until,
    subscribe: kept.subscribe,
  };
}
