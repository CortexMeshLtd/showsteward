/**
 * "Catch up in one" (mock-ups D-28 and O-09; decision records 29 and 36; roadmap 6a.8): while
 * alerts are held, what was held can come back as one catch-up alert that names every kind of event
 * once, with how many, and thanks the people behind them.
 *
 * The kinds, always in this order: followers, subs (new subs and resubs together), gifted subs,
 * bits (added up), donations (counted, not totalled; memberships, shop orders and commissions
 * count as donations, and so does a wishlist payment that is the streamer's own money) and wishlist
 * gifts (buying one and chipping in each count as one; one that is fully paid for was counted as it was
 * bought). Kinds with nothing are left out. Raids are
 * never held for it (they always play on their own, straight away), and test alerts are never
 * counted. Up to six people are named, then "and 15 more". When everyone fits, they are named kind
 * by kind; when not, one from each kind in turn, so every kind is thanked.
 *
 * Pure: the Core builds the catch-up event's payload with `buildCatchUp`, the event's text variables
 * come from `catchUpVariables`, and the windows word the held strip with `catchUpSummary`.
 */
import { z } from "zod";
import { MISSED_KINDS } from "./alert-look-rules.js";
import { DONATION_EVENTS, DONOR_EVENTS, isDonorEvent, isWishlistEvent, PRIVATE_DONOR, wishlistPaysStreamer } from "./donation-services.js";

/** The event the Core publishes when held alerts are let play as one. The Catch-up alert plays on it. */
export const CATCH_UP_EVENT = "alerts.catch_up";

export const CATCH_UP_KINDS = ["followers", "subs", "gifted-subs", "bits", "donations", "wishlist-gifts"] as const;
export type CatchUpKind = (typeof CATCH_UP_KINDS)[number];

export const CATCH_UP_LIMITS = {
  /** People named before "and N more" (decision record 36). */
  names: 6,
  /** Column places in a catch-up card: nine for up to five kinds, centred on half steps, and an eleventh for a sixth kind. */
  slots: 11,
  /** O-09: four or more kinds stay longer. */
  longKinds: 4,
  /** O-09: "about 8 seconds, 10 when there are four or more kinds". */
  longerByMs: 2000,
} as const;

/** The event types that fold into each kind. A raid is not one: it always plays on its own. */
const KIND_OF_TYPE: Readonly<Record<string, CatchUpKind>> = {
  "twitch.follow": "followers",
  "twitch.sub": "subs",
  "twitch.resub": "subs",
  "twitch.gift.batch": "gifted-subs",
  "twitch.gift.single": "gifted-subs",
  "twitch.cheer": "bits",
  // Each thing a donor pays for counts as one donation (decision record 51).
  ...Object.fromEntries(DONOR_EVENTS.map((type) => [type, "donations"] as const)),
  // Decision 110. "wishlist.funded" is no kind: everybody who paid for it was counted as they did.
  [DONATION_EVENTS["wishlist-gift"]]: "wishlist-gifts",
  [DONATION_EVENTS["wishlist-chip-in"]]: "wishlist-gifts",
};

/** How each kind is named: on stream (O-09) and in the window (D-28), where a follower is a follow. */
const wordsOf = (kind: CatchUpKind, style: "stream" | "window" = "stream"): readonly [one: string, many: string] => {
  if (kind === "followers" && style === "window") return ["follow", "follows"];
  const [, one, many] = MISSED_KINDS.find(([name]) => name === CATCH_UP_KIND_VARIABLES[kind])!;
  return [one, many];
};

/** The variable each kind's count is in: {followers}, {subs}, {giftedSubs}, {bits}, {donations}, {wishlistGifts}. */
export const CATCH_UP_KIND_VARIABLES: Readonly<Record<CatchUpKind, string>> = {
  followers: "followers",
  subs: "subs",
  "gifted-subs": "giftedSubs",
  bits: "bits",
  donations: "donations",
  "wishlist-gifts": "wishlistGifts",
};

const count = z.number().int().min(1).max(1_000_000_000);

/** The catch-up event's payload. */
export const catchUpPayloadSchema = z.object({
  /** In CATCH_UP_KINDS order, only kinds with something. */
  kinds: z
    .array(z.object({ kind: z.enum(CATCH_UP_KINDS), count }))
    .min(1)
    .max(CATCH_UP_KINDS.length),
  /** Up to six people, as they are named. */
  names: z.array(z.string().min(1).max(64)).max(CATCH_UP_LIMITS.names),
  /** People behind it who are not named. */
  more: z.number().int().min(0).max(1_000_000_000),
  /** How many held events it stands for. */
  events: count,
});
export type CatchUpPayload = z.output<typeof catchUpPayloadSchema>;

/** O-09's short break, for tests and previews. */
export const CATCH_UP_SAMPLE: CatchUpPayload = {
  kinds: [
    { kind: "followers", count: 3 },
    { kind: "subs", count: 2 },
    { kind: "bits", count: 500 },
  ],
  names: ["mossy_owl", "Kettle_Kat", "quietlurker22", "Rookwood", "DeeDeeBricks", "tin_can_tom"],
  more: 0,
  events: 6,
};

/** One held event, as much as the catch-up needs. */
export interface CatchUpSource {
  readonly id: string;
  readonly type: string;
  readonly payload: unknown;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const text = (v: unknown): string | undefined => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined);

/** The kind an event folds into, or null (a raid, a reward, a command, a gifted sub's recipient). */
export function catchUpKindOf(type: string, payload: unknown): CatchUpKind | null {
  const kind = KIND_OF_TYPE[type];
  if (!kind) return null;
  // A gifted sub's recipient: the gift itself is counted.
  if (type === "twitch.sub" && isObj(payload) && payload.isGift === true) return null;
  if (kind === "wishlist-gifts" && isObj(payload) && wishlistPaysStreamer(text(payload.provider) ?? "")) return "donations";
  return kind;
}

/** What an event adds to its kind: bits cheered, subs gifted, else one. */
function amountOf(kind: CatchUpKind, type: string, payload: unknown): number {
  const p = isObj(payload) ? payload : {};
  if (kind === "bits") return Math.max(0, Math.round(num(p.bits) ?? 0));
  if (kind === "gifted-subs") return type === "twitch.gift.single" ? 1 : Math.max(1, Math.round(num(p.count) ?? 1));
  return 1;
}

/** Who to thank: the viewer, or a donor's name. Null for anonymous cheers and gifts, and for a donor who asked to stay private. */
function nameOf(type: string, payload: unknown): string | null {
  if (!isObj(payload)) return null;
  if (isDonorEvent(type) || isWishlistEvent(type)) {
    const donor = text(payload.donorName)?.slice(0, 64) ?? null;
    return donor === PRIVATE_DONOR ? null : donor;
  }
  const user = payload.user;
  if (!isObj(user)) return null;
  return (text(user.displayName) ?? text(user.login))?.slice(0, 64) ?? null;
}

interface Person {
  name: string;
  amount: number;
  order: number;
}

/**
 * The catch-up for some held events, or null when none of them folds into one. Each event counts
 * once (by id), and each person is named once.
 */
export function buildCatchUp(events: readonly CatchUpSource[]): CatchUpPayload | null {
  const seen = new Set<string>();
  const totals = new Map<CatchUpKind, number>();
  const people = new Map<CatchUpKind, Map<string, Person>>();
  let folded = 0;
  let order = 0;
  for (const event of events) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    const kind = catchUpKindOf(event.type, event.payload);
    if (!kind) continue;
    folded++;
    const amount = amountOf(kind, event.type, event.payload);
    totals.set(kind, (totals.get(kind) ?? 0) + amount);
    const name = nameOf(event.type, event.payload);
    if (!name) continue;
    const byName = people.get(kind) ?? new Map<string, Person>();
    people.set(kind, byName);
    const key = name.toLowerCase();
    const known = byName.get(key);
    if (known) known.amount += amount;
    else byName.set(key, { name, amount, order: order++ });
  }
  if (folded === 0) return null;
  const kinds = CATCH_UP_KINDS.flatMap((kind) => {
    const total = totals.get(kind) ?? 0;
    // Cheers of no bits and the like still count as held, but a kind of nothing is left out.
    return total > 0 ? [{ kind, count: Math.min(total, 1_000_000_000) }] : [];
  });
  if (kinds.length === 0) return null;

  // Each kind's people: the biggest bits and gifts first, everyone else in the order they came.
  const lists = CATCH_UP_KINDS.map((kind) => {
    const list = [...(people.get(kind)?.values() ?? [])];
    return kind === "bits" || kind === "gifted-subs" ? list.sort((a, b) => b.amount - a.amount || a.order - b.order) : list.sort((a, b) => a.order - b.order);
  });
  // Each person once, in their first kind.
  const named = new Set<string>();
  const unique = lists.map((list) =>
    list.filter((p) => {
      const key = p.name.toLowerCase();
      if (named.has(key)) return false;
      named.add(key);
      return true;
    }),
  );
  const everyone = unique.flat();
  let names: string[];
  if (everyone.length <= CATCH_UP_LIMITS.names) {
    names = everyone.map((p) => p.name);
  } else {
    // One from each kind in turn, so every kind is thanked.
    names = [];
    for (let i = 0; names.length < CATCH_UP_LIMITS.names; i++) {
      let any = false;
      for (const list of unique) {
        const p = list[i];
        if (!p) continue;
        any = true;
        if (names.length < CATCH_UP_LIMITS.names) names.push(p.name);
      }
      if (!any) break;
    }
  }
  return { kinds, names, more: everyone.length - names.length, events: folded };
}

const number = (n: number): string => n.toLocaleString("en-GB");

/** "and" before the last: "a, b and c". */
function listWords(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1] ?? ""}`;
}

/** One kind with its count: "3 followers", "1 sub", "1,250 bits"; in the window "3 follows". */
export function catchUpKindWords(kind: CatchUpKind, n: number, style: "stream" | "window" = "stream"): string {
  const [one, many] = wordsOf(kind, style);
  return `${number(n)} ${n === 1 ? one : many}`;
}

/** What was held, in words: "3 followers, 2 subs and 500 bits" (O-09), "3 follows, 2 subs and 500 bits" (D-28). */
export function catchUpSummary(kinds: CatchUpPayload["kinds"], style: "stream" | "window" = "stream"): string {
  return listWords(kinds.map((k) => catchUpKindWords(k.kind, k.count, style)));
}

/** The people to thank: "mossy_owl, Rookwood and tin_can_tom", "… and 15 more"; "" when nobody is named. */
export function catchUpNames(names: readonly string[], more: number): string {
  if (names.length === 0) return more > 0 ? `${number(more)} ${more === 1 ? "person" : "people"}` : "";
  if (more <= 0) return listWords(names);
  return `${names.join(", ")} and ${number(more)} more`;
}

/** Which column places hold `n` kinds, centred: 3 kinds use 3, 5 and 7. A sixth kind has the place after the ninth, so cards made for five keep theirs. */
export function catchUpSlots(n: number): number[] {
  const kinds = Math.max(0, Math.min(CATCH_UP_KINDS.length, Math.round(n)));
  return Array.from({ length: kinds }, (_, i) => 5 - (Math.min(kinds, 5) - 1) + 2 * i);
}

/** The variable names of column place `slot` (1 to 11): its number, and the kind's word under it. */
export const catchUpSlotVariables = (slot: number): { count: string; kind: string } => ({ count: `tally${slot}`, kind: `tally${slot}Kind` });

/** How long the catch-up plays when it has `kinds` kinds and plays at its own length: two seconds more for four or more. */
export function catchUpExtraMs(kinds: number): number {
  return kinds >= CATCH_UP_LIMITS.longKinds ? CATCH_UP_LIMITS.longerByMs : 0;
}

/**
 * The catch-up event's text variables: {summary}, {names}, {total}, {kinds}, each kind's count
 * ({followers}, {subs}, {giftedSubs}, {bits}, {donations}, {wishlistGifts}; blank when there were none), and the
 * cards' columns ({tally1} to {tally11} and {tally1Kind} to {tally11Kind}; blank where unused).
 */
export function catchUpVariables(payload: CatchUpPayload): Record<string, string> {
  const vars: Record<string, string> = {
    summary: catchUpSummary(payload.kinds),
    names: catchUpNames(payload.names, payload.more),
    total: String(payload.events),
    kinds: String(payload.kinds.length),
  };
  for (const kind of CATCH_UP_KINDS) vars[CATCH_UP_KIND_VARIABLES[kind]] = "";
  for (const k of payload.kinds) vars[CATCH_UP_KIND_VARIABLES[k.kind]] = String(k.count);
  for (let slot = 1; slot <= CATCH_UP_LIMITS.slots; slot++) {
    const v = catchUpSlotVariables(slot);
    vars[v.count] = "";
    vars[v.kind] = "";
  }
  const slots = catchUpSlots(payload.kinds.length);
  payload.kinds.forEach((k, i) => {
    const slot = slots[i];
    if (slot === undefined) return;
    const v = catchUpSlotVariables(slot);
    vars[v.count] = number(k.count);
    vars[v.kind] = wordsOf(k.kind)[k.count === 1 ? 0 : 1];
  });
  return vars;
}

/** The variables a catch-up's words can use, for S-10's chips, with what each one holds. */
export const CATCH_UP_VARIABLE_WORDS: Readonly<Record<string, string>> = {
  summary: 'What was held, as "3 followers, 2 subs and 500 bits"',
  names: 'Up to six people to thank, then "and 15 more"',
  total: "How many held alerts it stands for",
  followers: "New followers while held",
  subs: "New subs and resubs while held",
  giftedSubs: "Subs gifted while held",
  bits: "Bits cheered while held, added up",
  donations: "Donations, memberships, shop orders and commissions while held, counted",
  wishlistGifts: "Wishlist gifts while held, counted",
};
