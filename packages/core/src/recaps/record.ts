/**
 * The stream under way, counted (S-45, O-26): pure changes to the record kept in "recap-now", and the
 * recap and the end credits made from it.
 */
import {
  banPayloadSchema,
  cheerPayloadSchema,
  chatMessagePayloadSchema,
  DONOR_EVENTS,
  donorPayment,
  cutWords,
  donatedMoney,
  DONATION_EVENTS,
  wishlistGift,
  END_CREDITS_GROUPS,
  END_CREDITS_LIMITS,
  followPayloadSchema,
  giftBatchPayloadSchema,
  giftSinglePayloadSchema,
  PRIVATE_DONOR,
  raidPayloadSchema,
  RECAP_LIMITS,
  resubPayloadSchema,
  subPayloadSchema,
  type CreditKept,
  type EndCreditsGroup,
  type EndCreditsOnStream,
  type Recap,
  type RecapForDiscord,
  type RecapMoment,
  type RecapNow,
  type RecapThank,
  type StreamEvent,
  type ThankKept,
  type WishlistGift,
} from "@showsteward/protocol";
import { formatMoney } from "../engine/index.js";

/** The events a recap and the end credits count. */
export const RECAP_EVENTS: readonly string[] = [
  "twitch.follow",
  "twitch.sub",
  "twitch.resub",
  "twitch.gift.single",
  "twitch.gift.batch",
  "twitch.cheer",
  "twitch.raid",
  "twitch.ban",
  "chat.message",
  ...DONOR_EVENTS,
  // One that is fully funded is from nobody, and those who paid for it are thanked already (decision 110).
  DONATION_EVENTS["wishlist-gift"],
  DONATION_EVENTS["wishlist-chip-in"],
];

const EMPTY_CREDITS: RecapNow["credits"] = Object.fromEntries(END_CREDITS_GROUPS.map((g) => [g, []])) as unknown as RecapNow["credits"];

export function newRecord(id: string, channel: string, startedAt: number): RecapNow {
  return {
    id,
    channel,
    since: startedAt,
    segments: [{ startedAt, endedAt: null, video: null }],
    seenAt: startedAt,
    title: "",
    category: "",
    viewers: { most: null, sum: 0, count: 0 },
    followers: 0,
    subs: 0,
    gifted: 0,
    bits: 0,
    money: [],
    moments: [],
    thank: [],
    parts: [],
    part: null,
    credits: EMPTY_CREDITS,
    banned: [],
    lastWildAt: null,
    noPastStreams: false,
    archived: false,
    finished: false,
    told: false,
    alerts: 0,
    commands: 0,
  };
}

const cut = (text: string, max: number): string => [...text].slice(0, max).join("");
const nameOf = (user: { displayName: string; login: string }): string => cut(user.displayName || user.login, RECAP_LIMITS.name);
const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

/** Adds someone to a group of the credits, once: a second time only brings their words up to date. */
function credit(r: RecapNow, group: EndCreditsGroup, key: string, name: string, detail = ""): RecapNow {
  if (r.banned.includes(key)) return r;
  const list = r.credits[group];
  const at = list.findIndex((c) => c.key === key);
  const entry: CreditKept = { key, name: cut(name, END_CREDITS_LIMITS.name), detail: cut(detail, END_CREDITS_LIMITS.detail) };
  if (at >= 0) {
    const was = list[at]!;
    if (was.name === entry.name && was.detail === entry.detail) return r;
    return { ...r, credits: { ...r.credits, [group]: list.map((c, i) => (i === at ? entry : c)) } };
  }
  // Someone with no name can't be shown, and the settings would refuse the whole record for them.
  if (!entry.name) return r;
  const max = group === "chatters" ? END_CREDITS_LIMITS.chatters : END_CREDITS_LIMITS.perGroup;
  if (list.length >= max) return r;
  return { ...r, credits: { ...r.credits, [group]: [...list, entry] } };
}

function addMoney(sum: RecapNow["money"], currency: string, value: number): RecapNow["money"] {
  const at = sum.findIndex((m) => m.currency === currency);
  const round = (n: number): number => Math.round(n * 100) / 100;
  if (at >= 0) return sum.map((m, i) => (i === at ? { currency, value: round(m.value + value) } : m));
  return sum.length >= 10 ? sum : [...sum, { currency, value: round(value) }];
}

function thank(
  r: RecapNow,
  kind: ThankKept["kind"],
  key: string,
  name: string,
  count: number,
  { money, item }: { money?: { currency: string; value: number }; item?: string } = {},
): RecapNow {
  if (r.banned.includes(key)) return r;
  const at = r.thank.findIndex((t) => t.key === key && t.kind === kind);
  const before = at >= 0 ? r.thank[at]! : { key, kind, name, count: 0, money: [] };
  const next: ThankKept = {
    ...before,
    name,
    count: kind === "raid" ? Math.max(before.count, count) : before.count + count,
    money: money ? addMoney(before.money, money.currency, money.value) : before.money,
    ...(item !== undefined && before.item === undefined ? { item } : {}),
  };
  if (at >= 0) return { ...r, thank: r.thank.map((t, i) => (i === at ? next : t)) };
  return r.thank.length >= 1_000 ? r : { ...r, thank: [...r.thank, next] };
}

function moment(r: RecapNow, m: RecapMoment): RecapNow {
  return r.moments.length >= RECAP_LIMITS.moments ? r : { ...r, moments: [...r.moments, m] };
}

/** Takes someone banned out of the credits and the people to thank, and keeps them out. */
function ban(r: RecapNow, key: string): RecapNow {
  if (r.banned.includes(key)) return r;
  const credits = Object.fromEntries(END_CREDITS_GROUPS.map((g) => [g, r.credits[g].filter((c) => c.key !== key)])) as unknown as RecapNow["credits"];
  return { ...r, credits, thank: r.thank.filter((t) => t.key !== key), banned: r.banned.length >= 1_000 ? r.banned : [...r.banned, key] };
}

const isPrivate = (who: string): boolean => !who || who === PRIVATE_DONOR || who.toLowerCase() === "anonymous";

/** A gift from the wishlist is a thank-you with its item, and never money (decision 110). One that is the streamer's money is a donation instead (111). */
function countWishlistGift(r: RecapNow, gift: WishlistGift): RecapNow {
  const who = (gift.donorName ?? "").trim();
  return isPrivate(who) ? r : thank(r, "wishlist", `d:${who.toLowerCase()}`, cut(who, RECAP_LIMITS.name), 1, { item: gift.item });
}

/** The record after one event; the same object when it counts nothing. The streamer is never in the credits. */
export function countEvent(r: RecapNow, event: Pick<StreamEvent, "type" | "payload">, at: number): RecapNow {
  switch (event.type) {
    case "twitch.follow": {
      const p = followPayloadSchema.safeParse(event.payload);
      if (!p.success) return r;
      return credit({ ...r, followers: r.followers + 1 }, "followers", `u:${p.data.user.id}`, nameOf(p.data.user));
    }
    case "twitch.sub": {
      const p = subPayloadSchema.safeParse(event.payload);
      if (!p.success) return r;
      const counted = { ...r, subs: r.subs + 1, gifted: r.gifted + (p.data.isGift ? 1 : 0) };
      // Those given a sub are thanked through who gave it: a gift of 50 would fill the credits.
      return p.data.isGift ? counted : credit(counted, "subscribers", `u:${p.data.user.id}`, nameOf(p.data.user), "1 month");
    }
    case "twitch.resub": {
      const p = resubPayloadSchema.safeParse(event.payload);
      if (!p.success) return r;
      return credit({ ...r, subs: r.subs + 1 }, "subscribers", `u:${p.data.user.id}`, nameOf(p.data.user), plural(p.data.months, "month"));
    }
    case "twitch.gift.single":
    case "twitch.gift.batch": {
      const p = event.type === "twitch.gift.single" ? giftSinglePayloadSchema.safeParse(event.payload) : giftBatchPayloadSchema.safeParse(event.payload);
      if (!p.success || !p.data.user) return r;
      const key = `u:${p.data.user.id}`;
      const given = thank(r, "gift", key, nameOf(p.data.user), "count" in p.data ? p.data.count : 1);
      const total = given.thank.find((t) => t.key === key && t.kind === "gift")?.count ?? 0;
      return credit(given, "gifted", key, nameOf(p.data.user), total.toLocaleString("en-GB"));
    }
    case "twitch.cheer": {
      const p = cheerPayloadSchema.safeParse(event.payload);
      if (!p.success) return r;
      const counted = { ...r, bits: r.bits + p.data.bits };
      if (!p.data.user) return counted;
      const key = `u:${p.data.user.id}`;
      return credit(thank(counted, "bits", key, nameOf(p.data.user), p.data.bits), "supporters", key, nameOf(p.data.user));
    }
    case "twitch.raid": {
      // Every raider is thanked, welcomed or not; one banned during the stream is taken out (the owner's answer, 2026-12-20).
      const p = raidPayloadSchema.safeParse(event.payload);
      if (!p.success) return r;
      const key = `u:${p.data.user.id}`;
      const name = nameOf(p.data.user);
      const marked = moment(r, { kind: "raid", at, name, viewers: p.data.viewers, welcomed: false });
      return credit(thank(marked, "raid", key, name, p.data.viewers), "raids", key, name, `with ${plural(p.data.viewers, "viewer")}`);
    }
    case "twitch.ban": {
      const p = banPayloadSchema.safeParse(event.payload);
      return p.success && p.data.permanent ? ban(r, `u:${p.data.user.id}`) : r;
    }
    case "chat.message": {
      const p = chatMessagePayloadSchema.safeParse(event.payload);
      if (!p.success || p.data.fromShowSteward) return r;
      const { user } = p.data;
      const roles = user.roles ?? [];
      if (roles.includes("broadcaster")) return r;
      const key = `u:${user.id}`;
      const chatted = credit(r, "chatters", key, nameOf(user));
      return roles.includes("moderator") ? credit(chatted, "mods", key, nameOf(user)) : chatted;
    }
    default: {
      const pay = donorPayment(event) ?? donatedMoney(event);
      const gift = wishlistGift(event);
      if (gift && !pay) return countWishlistGift(r, gift);
      if (!pay) return r;
      const counted = { ...r, money: addMoney(r.money, pay.amount.currency, pay.amount.value) };
      // Private donations have no name here either.
      const who = pay.donorName.trim();
      if (isPrivate(who)) return counted;
      const key = `d:${who.toLowerCase()}`;
      return credit(thank(counted, "donation", key, cut(who, RECAP_LIMITS.name), 0, { money: pay.amount }), "supporters", key, who);
    }
  }
}

/** A track that played on stream, once. */
export function countTrack(r: RecapNow, track: { key: string; title: string; artist: string }): RecapNow {
  if (!track.title.trim()) return r;
  return credit(r, "music", `t:${track.key}`, track.title.trim(), track.artist.trim());
}

/** A marker the streamer made, for the moments. */
export function countMarker(r: RecapNow, note: string, at: number): RecapNow {
  return moment(r, { kind: "marker", at, note: cut(note, RECAP_LIMITS.marker) });
}

/** How far apart a raid's moment and raid welcome's note of the same raid may be: both are noted as it arrives. */
export const WELCOME_MATCH_MS = 60_000;

/**
 * "You welcomed them": the raid by that name that came at `at` (when raid welcome noted it), not just the newest by
 * that name, as the same channel may raid twice in a stream (RAID4-15).
 */
export function countWelcome(r: RecapNow, name: string, at: number): RecapNow {
  let best = -1;
  r.moments.forEach((m, i) => {
    if (m.kind !== "raid" || m.name.toLowerCase() !== name.toLowerCase() || Math.abs(m.at - at) > WELCOME_MATCH_MS) return;
    const was = r.moments[best];
    if (best < 0 || (was && Math.abs(m.at - at) < Math.abs(was.at - at))) best = i;
  });
  if (best < 0) return r;
  return { ...r, moments: r.moments.map((m, i) => (i === best && m.kind === "raid" ? { ...m, welcomed: true } : m)) };
}

/** Chat went wild: a new moment, or the one just made growing while the minute goes on. */
export function countWild(r: RecapNow, wild: { at: number; times: number; quotes: string[] }, apartMs: number): { record: RecapNow; isNew: boolean } {
  const last = r.moments.findLastIndex((m) => m.kind === "wild");
  const was = last >= 0 ? r.moments[last] : undefined;
  if (was?.kind === "wild" && wild.at - was.at < apartMs) {
    // What they say may come after the rush began (a "!join" first): it has words from then on.
    const isBusier = wild.times > was.times;
    if (!isBusier && (was.quotes.length > 0 || wild.quotes.length === 0)) return { record: r, isNew: false };
    const grown: RecapMoment = { ...was, times: Math.max(wild.times, was.times), quotes: wild.quotes.length > 0 ? wild.quotes : was.quotes };
    return { record: { ...r, moments: r.moments.map((m, i) => (i === last ? grown : m)) }, isNew: false };
  }
  if (r.lastWildAt !== null && wild.at - r.lastWildAt < apartMs) return { record: r, isNew: false };
  const added = moment(r, { kind: "wild", at: wild.at, times: wild.times, quotes: wild.quotes });
  return { record: { ...added, lastWildAt: wild.at }, isNew: added !== r };
}

/** The running order's part changed (or stopped, `part` null): the time in the last one is added up. */
export function countPart(r: RecapNow, part: { id: string; name: string; plannedMinutes: number | null } | null, at: number): RecapNow {
  if ((r.part?.id ?? null) === (part?.id ?? null)) return r;
  let parts = r.parts;
  if (r.part) {
    const { id, since } = r.part;
    parts = parts.map((p) => (p.id === id ? { ...p, ms: p.ms + Math.max(0, at - since) } : p));
  }
  if (part && !parts.some((p) => p.id === part.id) && parts.length < RECAP_LIMITS.parts)
    parts = [...parts, { id: part.id, name: cut(part.name, 60), plannedMinutes: part.plannedMinutes, ms: 0 }];
  return { ...r, parts, part: part ? { id: part.id, since: at } : null };
}

/** Minutes on air, the drops left out. `now` for a segment still running. */
export function minutesOnAir(r: Pick<RecapNow, "segments">, now: number): number {
  const ms = r.segments.reduce((n, s) => n + Math.max(0, (s.endedAt ?? now) - s.startedAt), 0);
  return Math.round(ms / 60_000);
}

const KIND_ORDER: readonly ThankKept["kind"][] = ["gift", "donation", "wishlist", "raid", "bits"];
/** "Mug", "Mug and 2 more": as long as a recap's words may be. */
const WORDS_MAX = 60;

function thankWords(t: ThankKept): string {
  switch (t.kind) {
    case "gift":
      return plural(t.count, "gift sub");
    case "donation":
      return t.money.map((m) => formatMoney(m.value, m.currency)).join(" and ");
    case "wishlist": {
      const more = t.count > 1 ? ` and ${(t.count - 1).toLocaleString("en-GB")} more` : "";
      return `${cutWords(t.item ?? "a gift", WORDS_MAX - more.length)}${more}`;
    }
    case "raid":
      return `raid of ${t.count.toLocaleString("en-GB")}`;
    case "bits":
      return plural(t.count, "bit");
  }
}

/** Who to thank, biggest first within each kind: gift subs, donations, wishlist gifts, raids, then bits. */
export function thankList(r: RecapNow): RecapThank[] {
  const size = (t: ThankKept): number => (t.kind === "donation" ? (t.money[0]?.value ?? 0) : t.count);
  return [...r.thank]
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || size(b) - size(a))
    .map((t) => ({ kind: t.kind, name: t.name, words: thankWords(t) }));
}

/** The recap as S-45 shows it, from the record as it is now. */
export function recapOf(r: RecapNow, now: number, endedAt: number): Recap {
  const closed = countPart(r, null, endedAt);
  const thank = thankList(r);
  return {
    id: r.id,
    channel: r.channel,
    startedAt: r.since,
    endedAt,
    minutes: minutesOnAir(r, now),
    title: r.title,
    category: r.category,
    viewers: { most: r.viewers.most, average: r.viewers.count > 0 ? Math.round(r.viewers.sum / r.viewers.count) : null },
    followers: r.followers,
    subs: r.subs,
    gifted: r.gifted,
    money: r.money,
    bits: r.bits,
    moments: [...r.moments].sort((a, b) => a.at - b.at),
    thank: thank.slice(0, RECAP_LIMITS.thank),
    thankMore: Math.max(0, thank.length - RECAP_LIMITS.thank),
    parts: closed.parts.map((p) => ({ name: p.name, plannedMinutes: p.plannedMinutes, doneMinutes: Math.round(p.ms / 60_000) })),
    segments: r.segments.slice(-RECAP_LIMITS.segments),
    noPastStreams: r.noPastStreams,
    pastStreamGone: false,
    postedAt: null,
    alerts: r.alerts,
    commands: r.commands,
  };
}

/** What Discord is told (F): names only, never amounts. `name`: how a name may be shown in public (family friendly). */
export function forDiscord(recap: Recap, name: (n: string) => string): RecapForDiscord {
  return {
    title: recap.title,
    category: recap.category,
    durationMinutes: recap.minutes,
    newFollowers: recap.followers,
    thanks: [...new Set(recap.thank.map((t) => name(t.name)))],
  };
}

/** The end credits from the record: each group in the order people came. */
export function creditsOf(r: RecapNow | null): EndCreditsOnStream {
  const of = (g: EndCreditsGroup) => (r ? r.credits[g].map(({ name, detail }) => ({ name, detail })) : []);
  return Object.fromEntries(END_CREDITS_GROUPS.map((g) => [g, of(g)])) as unknown as EndCreditsOnStream;
}
