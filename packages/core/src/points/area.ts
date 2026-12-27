/**
 * What viewer points and games keep (decision records 34 and 60).
 *
 * - `viewer-points`: the switch, "Nobody earns", what the commands say, and each currency with its earning, its
 *   chat commands and every viewer's balance by Twitch user id. It travels only in a set-up file's "Quotes and
 *   viewer points, with your viewers' names" part, and never in a support bundle. Version 1 was what the importer
 *   kept before viewer points had a page (decision record 39): a currency with watching only, and balances.
 *   Each channel has its own balances (lesson 41): the currencies hold `channel`'s, and the other channels' are
 *   aside in `elsewhere` (../settings/channel-books.ts). The currencies themselves, how they are earned and their
 *   commands are the streamer's, whichever channel is signed in. Version 2 kept one set of balances for every
 *   channel: they have no owner until a channel is signed in, which then takes them.
 * - `viewer-points-reset`: the copy Reset everyone keeps, so it can be undone until the next reset. Never leaves.
 * - `games`: the three games' switches, limits, chances and lines. Part of a set-up.
 * - `points-bets`: bets taken for a heist or a duel that hasn't ended. ShowSteward gives them back when it
 *   starts again (S-51 "If ShowSteward closes during a heist or a duel, everyone gets their bet back"). Also bets and a
 *   cancelled giveaway's or an unplayed command's prices that wait for the channel they were taken from to be signed in again. Never leaves.
 *
 * Each parser fills in defaults, drops unknown keys and throws a plain sentence when the data is bad.
 */
import {
  GAMES_STARTING_SETTINGS,
  POINTS_LIMITS,
  POINTS_NOTHING_EARNED,
  POINTS_STARTING_EARN,
  POINTS_STARTING_NOBODY,
  gamesSettingsShape,
  pointsCommandsSchema,
  pointsEarnSchema,
  pointsLinesSchema,
  pointsNobodySchema,
  startingPointsCommands,
  type GamesSettings,
  type PointsCommands,
  type PointsEarn,
  type PointsLines,
  type PointsNobody,
} from "@showsteward/protocol";
import { defineArea, parseChannelHeld, switchChannel, type ChannelHeld } from "../settings/index.js";

type Obj = Record<string, unknown>;
const bad = (message: string): never => {
  throw new Error(message);
};
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const obj = (value: unknown, what: string): Obj => (isObj(value) ? value : bad(`${what} must be an object.`));
const list = (value: unknown, max: number, what: string): unknown[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max) return bad(`${what} must be a list of at most ${max.toLocaleString("en-GB")}.`);
  return value;
};
const time = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");

export const CURRENCY_ID = /^[a-z][a-z0-9_]{0,31}$/;
export const USER_ID = /^[0-9A-Za-z_-]{1,64}$/;
/** The longest currency name (points-on-stream.ts currencyNameSchema). */
export const CURRENCY_NAME_MAX = 30;

/** One viewer's balance in one currency, as kept. */
export interface KeptBalance {
  /** Their Twitch user id. */
  userId: string;
  /** Their login when last seen; "" when not known (brought across from another app). */
  login: string;
  /** Their name as chat shows it, when last seen. */
  name: string;
  points: number;
  /** When they were last here (earned or chatted), or null. */
  lastHere: number | null;
  /** The stream (its `since`) that `change` counts, or null. */
  stream: number | null;
  /** Earned and spent in that stream (S-50 "This stream"). */
  change: number;
  /** A mod when they last chatted: the leaderboard can leave them out. */
  mod: boolean;
  /** A subscriber when last seen: they earn faster for watching and chatting. */
  sub: boolean;
  /**
   * They have had the follow bonus in this currency (PTS5-1): following again pays nothing. Kept with the balance, so
   * it outlasts a restart and Reset everyone; absent in what was kept before, which pays once more.
   */
  followed?: boolean;
}

export interface Currency {
  /** "coins"; unique. */
  id: string;
  /** "Coins"; unique, whatever the case. */
  name: string;
  /** How viewers earn it. `amount` every `everyMinutes` is watching, as version 1 kept it. */
  earn: PointsEarn;
  commands: PointsCommands;
  balances: KeptBalance[];
}

/** One channel's balances kept aside, by currency id. */
export type HeldBalances = Record<string, KeptBalance[]>;

export interface ViewerPointsSettings extends ChannelHeld<HeldBalances> {
  /** S-50's switch. */
  on: boolean;
  nobodyEarns: PointsNobody;
  /** Only the lines the streamer changed. */
  lines: PointsLines;
  /** The first can't be deleted. Never empty. */
  currencies: Currency[];
}

/** A new currency with no balances. `first`: the one a new copy has, with the drawn amounts and commands on. */
export function newCurrency(id: string, name: string, first: boolean, watch?: { amount: number; everyMinutes: number }): Currency {
  const earn = first ? POINTS_STARTING_EARN : POINTS_NOTHING_EARNED;
  return {
    id,
    name: name.slice(0, CURRENCY_NAME_MAX),
    earn: { ...earn, chat: { ...earn.chat }, ...(watch ? { amount: watch.amount, everyMinutes: watch.everyMinutes } : {}) },
    commands: startingPointsCommands(first, id),
    balances: [],
  };
}

/** A new copy: Coins, on, with the drawn amounts; the streamer, Nightbot and StreamElements earn nothing. */
export const POINTS_STARTING: ViewerPointsSettings = {
  on: true,
  nobodyEarns: POINTS_STARTING_NOBODY,
  lines: {},
  currencies: [newCurrency("coins", "Coins", true)],
  channel: null,
  fromBefore: null,
  elsewhere: [],
};

const clamp = (n: unknown, min: number, max: number, fallback: number): number =>
  typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;

function parseBalance(raw: unknown): KeptBalance | null {
  if (!isObj(raw) || typeof raw.userId !== "string" || !USER_ID.test(raw.userId)) return null;
  const points = clamp(raw.points, 0, POINTS_LIMITS.points, 0);
  return {
    userId: raw.userId,
    login: text(raw.login, 64).toLowerCase(),
    name: text(raw.name, 100),
    points,
    lastHere: time(raw.lastHere),
    stream: time(raw.stream),
    change: clamp(raw.change, -POINTS_LIMITS.points, POINTS_LIMITS.points, 0),
    mod: raw.mod === true,
    sub: raw.sub === true,
    ...(raw.followed === true ? { followed: true } : {}),
  };
}

/** Earning as kept, or as version 1 kept it (watching only): what is missing starts at `base`. */
function parseEarn(raw: unknown, base: PointsEarn): PointsEarn {
  const e = isObj(raw) ? raw : {};
  const chat = isObj(e.chat) ? e.chat : {};
  const merged = {
    ...base,
    ...e,
    chat: { ...base.chat, ...chat },
  };
  const parsed = pointsEarnSchema.safeParse({
    amount: merged.amount,
    everyMinutes: merged.everyMinutes,
    chat: { amount: merged.chat.amount, everyMinutes: merged.chat.everyMinutes },
    subTimes: merged.subTimes,
    follow: merged.follow,
    sub: merged.sub,
    giftPerSub: merged.giftPerSub,
    cheerPer100: merged.cheerPer100,
    raid: merged.raid,
    donationPerUnit: merged.donationPerUnit,
  });
  return parsed.success ? parsed.data : bad(`How a currency is earned can't be read: ${parsed.error.issues[0]?.message ?? "it isn't valid"}.`);
}

function parseCommands(raw: unknown, first: boolean, id: string): PointsCommands {
  const start = startingPointsCommands(first, id);
  if (!isObj(raw)) return start;
  const parsed = pointsCommandsSchema.safeParse({
    points: { ...start.points, ...(isObj(raw.points) ? raw.points : {}) },
    give: { ...start.give, ...(isObj(raw.give) ? raw.give : {}) },
    add: { ...start.add, ...(isObj(raw.add) ? raw.add : {}) },
    remove: { ...start.remove, ...(isObj(raw.remove) ? raw.remove : {}) },
    set: { ...start.set, ...(isObj(raw.set) ? raw.set : {}) },
  });
  return parsed.success ? parsed.data : start;
}

/** One currency. `first`: it is the first in the list (its commands are !points and the like). */
export function parseCurrency(value: unknown, first = false): Currency {
  const c = obj(value, "A currency");
  const id = typeof c.id === "string" && CURRENCY_ID.test(c.id) ? c.id : bad("A currency needs an id of lower-case letters, digits or _.");
  const name = (typeof c.name === "string" ? c.name.trim().slice(0, CURRENCY_NAME_MAX) : "") || bad("A currency needs a name.");
  const byId = new Map<string, KeptBalance>();
  for (const one of list(c.balances, POINTS_LIMITS.balances, "The balances")) {
    const b = parseBalance(one);
    if (b) byId.set(b.userId, b);
  }
  return {
    id,
    name,
    earn: parseEarn(c.earn, first ? POINTS_STARTING_EARN : POINTS_NOTHING_EARNED),
    commands: parseCommands(c.commands, first, id),
    balances: [...byId.values()],
  };
}

/** One channel's balances aside. A balance that can't be read is left out on its own. */
function parseHeld(raw: unknown): HeldBalances {
  const d = obj(raw, "A channel's balances");
  const out: HeldBalances = {};
  for (const [id, balances] of Object.entries(d)) {
    if (!CURRENCY_ID.test(id)) continue;
    const byId = new Map<string, KeptBalance>();
    for (const one of list(balances, POINTS_LIMITS.balances, "The balances")) {
      const b = parseBalance(one);
      if (b) byId.set(b.userId, b);
    }
    out[id] = [...byId.values()];
  }
  return out;
}

/** Version 1 to 2: the importer's currencies gain the rest of S-50, and a copy without any gains Coins. */
function fromVersion1(data: unknown): unknown {
  const d = isObj(data) ? data : {};
  return { on: true, nobodyEarns: POINTS_STARTING_NOBODY, lines: {}, currencies: Array.isArray(d.currencies) ? d.currencies : [] };
}

export function parseViewerPoints(data: unknown): ViewerPointsSettings {
  const d = obj(data, "The viewer points");
  const raw = list(d.currencies, POINTS_LIMITS.currencies, "The currencies");
  const currencies = raw.length === 0 ? POINTS_STARTING.currencies.map((c) => ({ ...c, balances: [] })) : raw.map((c, i) => parseCurrency(c, i === 0));
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const c of currencies) {
    if (ids.has(c.id)) bad(`Two currencies have the id "${c.id}".`);
    if (names.has(c.name.toLowerCase())) bad(`There are two currencies called "${c.name}".`);
    ids.add(c.id);
    names.add(c.name.toLowerCase());
  }
  const nobody = pointsNobodySchema.safeParse(d.nobodyEarns);
  const lines = pointsLinesSchema.safeParse(d.lines ?? {});
  const held = parseChannelHeld(d, parseHeld, "The viewer points");
  // Balances aside for a currency that has been deleted are not kept: a new currency with that id starts at nothing.
  const known = new Set(currencies.map((c) => c.id));
  return {
    on: d.on !== false,
    nobodyEarns: nobody.success ? nobody.data : POINTS_STARTING_NOBODY,
    lines: lines.success ? lines.data : {},
    currencies,
    channel: held.channel,
    fromBefore: held.fromBefore,
    elsewhere: held.elsewhere.map((e) => ({ channel: e.channel, held: Object.fromEntries(Object.entries(e.held).filter(([id]) => known.has(id))) })),
  };
}

const noBalances = (held: HeldBalances): boolean => Object.values(held).every((b) => b.length === 0);

/**
 * The viewer points with `channel`'s balances in the currencies, and the balances that were there put aside; the
 * same object when they already are. With no channel signed in, nothing moves.
 */
export function pointsForChannel(kept: ViewerPointsSettings, channel: string | null): ViewerPointsSettings {
  if (channel === null) return kept;
  const active: HeldBalances = Object.fromEntries(kept.currencies.map((c) => [c.id, c.balances]));
  const next = switchChannel(kept, active, channel, (): HeldBalances => ({}), noBalances);
  if (!next) return kept;
  const theirs = next.active;
  return {
    ...kept,
    channel: next.channel,
    fromBefore: next.fromBefore,
    elsewhere: next.elsewhere,
    currencies: kept.currencies.map((c) => ({ ...c, balances: theirs[c.id] ?? [] })),
  };
}

/** The currencies with their earning and balances. In a set-up file only with the "viewers" part ticked. */
export const viewerPointsArea = defineArea<ViewerPointsSettings>({
  name: "viewer-points",
  version: 3,
  defaults: POINTS_STARTING,
  parse: parseViewerPoints,
  migrations: [
    { from: 1, migrate: fromVersion1 },
    // Version 2 kept one set of balances for every channel: the first channel signed in takes them.
    { from: 2, migrate: (data) => ({ ...obj(data, "The viewer points"), channel: null, fromBefore: null, elsewhere: [] }) },
  ],
});

/** "Coins (Firebot)" -> "coins_firebot", made unique among `taken`. */
export function currencyIdFromName(name: string, taken: ReadonlySet<string>): string {
  let base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!/^[a-z]/.test(base)) base = `points${base ? `_${base}` : ""}`;
  base = base.slice(0, 32).replace(/_+$/, "");
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const id = `${base.slice(0, 32 - String(n).length - 1)}_${n}`;
    if (!taken.has(id)) return id;
  }
}

// ---------------------------------------------------------------- Reset everyone's copy

export interface ResetCopy {
  currency: string;
  /** The channel whose balances they were; null in a copy from before balances were per channel. */
  channel: string | null;
  /** Its name then, for the undo's words. */
  name: string;
  at: number;
  balances: KeptBalance[];
}

export interface PointsResetSettings {
  last: ResetCopy | null;
}

export const pointsResetArea = defineArea<PointsResetSettings>({
  name: "viewer-points-reset",
  version: 1,
  oneBackup: true,
  defaults: { last: null },
  parse(data) {
    const d = obj(data, "The reset copy");
    if (d.last === null || d.last === undefined) return { last: null };
    const l = obj(d.last, "The reset copy");
    const currency = typeof l.currency === "string" && CURRENCY_ID.test(l.currency) ? l.currency : bad("The reset copy must name its currency.");
    const balances = list(l.balances, POINTS_LIMITS.balances, "The reset copy's balances")
      .map(parseBalance)
      .filter((b): b is KeptBalance => b !== null);
    const channel = typeof l.channel === "string" && USER_ID.test(l.channel) ? l.channel : null;
    return { last: { currency, channel, name: text(l.name, CURRENCY_NAME_MAX), at: time(l.at) ?? 0, balances } };
  },
});

// ---------------------------------------------------------------- games

export const gamesArea = defineArea<GamesSettings>({
  name: "games",
  version: 1,
  defaults: GAMES_STARTING_SETTINGS,
  parse(data) {
    const d = obj(data, "The games");
    // A game that can't be read starts as a new copy's, on its own.
    const one = <K extends keyof GamesSettings>(key: K): GamesSettings[K] => {
      const parsed = gamesSettingsShape.shape[key].safeParse({ ...GAMES_STARTING_SETTINGS[key], ...(isObj(d[key]) ? d[key] : {}) });
      return parsed.success ? (parsed.data as GamesSettings[K]) : GAMES_STARTING_SETTINGS[key];
    };
    return { slots: one("slots"), heist: one("heist"), duel: one("duel"), raffle: one("raffle") };
  },
});

// ---------------------------------------------------------------- bets in a heist or a duel

export interface KeptBet {
  /** "giveaway": a Coins price of a cancelled giveaway; "price": of a command or a sound that didn't play. Both wait for the channel they were paid on. */
  game: "heist" | "duel" | "giveaway" | "price";
  /** The heist's, the duel's or the giveaway run's id; "" for a price. */
  id: string;
  userId: string;
  login: string;
  name: string;
  currency: string;
  amount: number;
  at: number;
  /**
   * The Twitch user id of the channel whose balances the bet was taken from: it goes back into that channel's, even
   * when another channel is signed in at the next start (it waits for its channel). Null for a bet kept before bets
   * named their channel, which goes back into the balances there are.
   */
  channel: string | null;
}

/** Room for the prices of a full giveaway or two waiting for their channel (GIVEAWAY_LIMITS.entrants), and a heist. */
const MOST_BETS = 50_000;

export interface PointsBetsSettings {
  bets: KeptBet[];
}

export const pointsBetsArea = defineArea<PointsBetsSettings>({
  name: "points-bets",
  version: 1,
  defaults: { bets: [] },
  parse(data) {
    const d = obj(data, "The bets");
    const bets: KeptBet[] = [];
    for (const raw of list(d.bets, MOST_BETS, "The bets")) {
      if (!isObj(raw)) continue;
      const amount = clamp(raw.amount, 0, POINTS_LIMITS.points, 0);
      if (
        (raw.game !== "heist" && raw.game !== "duel" && raw.game !== "giveaway" && raw.game !== "price") ||
        typeof raw.userId !== "string" ||
        !USER_ID.test(raw.userId) ||
        amount <= 0
      )
        continue;
      if (typeof raw.currency !== "string" || !CURRENCY_ID.test(raw.currency)) continue;
      bets.push({
        game: raw.game,
        id: text(raw.id, 40),
        userId: raw.userId,
        login: text(raw.login, 64),
        name: text(raw.name, 100),
        currency: raw.currency,
        amount,
        at: time(raw.at) ?? 0,
        channel: typeof raw.channel === "string" && USER_ID.test(raw.channel) ? raw.channel : null,
      });
    }
    return { bets };
  },
});
