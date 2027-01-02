/**
 * What giveaways keep (decision 68). Each parser fills in defaults, drops unknown keys and throws a plain sentence when
 * the data is bad.
 *
 * - `giveaways`: the saved giveaways (up to 50) and S-62's Settings. No viewers' names: it travels in a set-up file's
 *   "rules" part. A giveaway that can't be read is left out on its own.
 * - `giveaway-history`: each giveaway's prize, date, how many entered and the winners, newest first (up to
 *   GIVEAWAY_LIMITS.history); who entered is kept for the last GIVEAWAY_LIMITS.entrantsKept only. Viewers' names:
 *   stored locally on this computer, never exported, never in a support bundle.
 * - `giveaway-now`: the giveaway running now with every entry, the Coins prices taken and the redemptions waiting in
 *   Twitch's queue, so one left open when ShowSteward closes is open again at the next start (lesson 97). Like
 *   `points-bets`, a "running now" state: never exported, never in a support bundle.
 */
import {
  GIVEAWAY_DRAW_MODES,
  GIVEAWAY_LIMITS,
  GIVEAWAY_PHASES,
  GIVEAWAY_STARTING_SETTINGS,
  GIVEAWAY_VIA,
  giveawayHistoryRowSchema,
  giveawayIdSchema,
  giveawayPersonSchema,
  giveawayRunIdSchema,
  giveawaySettingsShape,
  giveawaySetupShape,
  giveawayWinnerSchema,
  newGiveaway,
  type GiveawayDrawMode,
  type GiveawayHistoryRow,
  type GiveawayPerson,
  type GiveawayPhase,
  type GiveawaySettings,
  type GiveawaySetup,
  type GiveawayVia,
  type GiveawayWinner,
} from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

type Obj = Record<string, unknown>;
const bad = (message: string): never => {
  throw new Error(message);
};
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const obj = (value: unknown, what: string): Obj => (isObj(value) ? value : bad(`${what} must be an object.`));
const list = (value: unknown, max: number, what: string): unknown[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return bad(`${what} must be a list.`);
  return value.slice(0, max);
};
const time = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const CURRENCY_ID = /^[a-z][a-z0-9_]{0,31}$/;

// ---------------------------------------------------------------- saved giveaways and settings

export interface GiveawaysData {
  /** In the order they were made; S-62 sorts them by when they were last run. */
  saved: GiveawaySetup[];
  settings: GiveawaySettings;
}

/** One saved giveaway, what is missing filled from a new one's; null when it can't be read. */
export function parseSavedGiveaway(raw: unknown): GiveawaySetup | null {
  if (!isObj(raw) || !giveawayIdSchema.safeParse(raw.id).success) return null;
  const base = newGiveaway(raw.id as string);
  const part = (key: string): Obj => (isObj(raw[key]) ? raw[key] : {});
  const enter = part("enter");
  const sub = (o: Obj, key: string): Obj => (isObj(o[key]) ? o[key] : {});
  const merged = {
    ...base,
    ...raw,
    enter: {
      command: { ...base.enter.command, ...sub(enter, "command") },
      reward: { ...base.enter.reward, ...sub(enter, "reward") },
      anywhere: { ...base.enter.anywhere, ...sub(enter, "anywhere") },
    },
    who: { ...base.who, ...part("who"), only: { ...base.who.only, ...sub(part("who"), "only") } },
    timer: { ...base.timer, ...part("timer") },
    winners: { ...base.winners, ...part("winners") },
    lines: isObj(raw.lines) ? raw.lines : {},
  };
  const known = Object.keys(giveawaySetupShape.shape);
  const parsed = giveawaySetupShape.safeParse(Object.fromEntries(Object.entries(merged).filter(([k]) => known.includes(k))));
  return parsed.success ? parsed.data : null;
}

export function parseGiveaways(data: unknown): GiveawaysData {
  const d = obj(data, "The giveaways");
  const saved: GiveawaySetup[] = [];
  const ids = new Set<string>();
  for (const raw of list(d.saved, GIVEAWAY_LIMITS.saved, "The saved giveaways")) {
    const one = parseSavedGiveaway(raw);
    if (one && !ids.has(one.id)) {
      ids.add(one.id);
      saved.push(one);
    }
  }
  const s = isObj(d.settings) ? d.settings : {};
  const parsed = giveawaySettingsShape.safeParse({
    modCommands: s.modCommands ?? GIVEAWAY_STARTING_SETTINGS.modCommands,
    neverEnter: Array.isArray(s.neverEnter) ? s.neverEnter.filter((x) => typeof x === "string").slice(0, GIVEAWAY_LIMITS.neverEnter) : [],
    sharedChat: s.sharedChat ?? GIVEAWAY_STARTING_SETTINGS.sharedChat,
  });
  return { saved, settings: parsed.success ? parsed.data : GIVEAWAY_STARTING_SETTINGS };
}

export const giveawaysArea = defineArea<GiveawaysData>({
  name: "giveaways",
  version: 1,
  defaults: { saved: [], settings: GIVEAWAY_STARTING_SETTINGS },
  parse: parseGiveaways,
});

// ---------------------------------------------------------------- history

/** Somebody who entered, as History keeps them (for the last 20 giveaways). */
export interface KeptEntrant {
  user: GiveawayPerson;
  via: GiveawayVia;
  at: number;
}

export interface KeptRun {
  row: GiveawayHistoryRow;
  /** Null once it is older than the last 20 (S-62 "List not kept"). */
  entrants: KeptEntrant[] | null;
}

export interface GiveawayHistoryData {
  /** Newest first. */
  runs: KeptRun[];
}

function parsePerson(raw: unknown): GiveawayPerson | null {
  const parsed = giveawayPersonSchema.safeParse(isObj(raw) ? { id: raw.id, login: text(raw.login, 64), name: text(raw.name, 64) } : raw);
  return parsed.success ? parsed.data : null;
}

function parseEntrant(raw: unknown): KeptEntrant | null {
  if (!isObj(raw)) return null;
  const user = parsePerson(raw.user);
  const via = GIVEAWAY_VIA.find((v) => v === raw.via);
  const at = time(raw.at);
  return user && via && at !== null ? { user, via, at } : null;
}

export function parseHistory(data: unknown): GiveawayHistoryData {
  const d = obj(data, "The giveaway history");
  const runs: KeptRun[] = [];
  for (const raw of list(d.runs, GIVEAWAY_LIMITS.history, "The giveaway history")) {
    if (!isObj(raw)) continue;
    const row = giveawayHistoryRowSchema.safeParse(raw.row);
    if (!row.success) continue;
    const kept = runs.length < GIVEAWAY_LIMITS.entrantsKept && Array.isArray(raw.entrants);
    const entrants = kept
      ? (raw.entrants as unknown[])
          .slice(0, GIVEAWAY_LIMITS.entrants)
          .map(parseEntrant)
          .filter((e): e is KeptEntrant => e !== null)
      : null;
    runs.push({ row: { ...row.data, entrantsKept: entrants !== null }, entrants });
  }
  return { runs };
}

export const giveawayHistoryArea = defineArea<GiveawayHistoryData>({
  name: "giveaway-history",
  version: 1,
  // A list of people, not something the streamer made: older copies would keep names the list has dropped.
  oneBackup: true,
  defaults: { runs: [] },
  parse: parseHistory,
});

// ---------------------------------------------------------------- the giveaway running now

/** One entry, with what it cost: a Coins price taken, or a redemption waiting in Twitch's queue. */
export interface KeptEntry {
  user: GiveawayPerson;
  via: GiveawayVia;
  at: number;
  /** `channel`: the Twitch user id of the channel whose balances it was taken from; left out when not known. */
  paid: { currency: string; amount: number; channel?: string } | null;
  redemption: { rewardId: string; redemptionId: string } | null;
}

/** The giveaway running now as it is kept on disk. Never a pretend one. */
export interface KeptNow {
  run: string;
  giveaway: string | null;
  name: string;
  prize: string;
  how: string;
  kind: "entries" | "pick";
  phase: GiveawayPhase;
  openedAt: number;
  /** When entries were to close by themselves; null with no timer or once closed. */
  endsAt: number | null;
  /** When this was written: at the next start, the time it had left (endsAt - savedAt) starts again. */
  savedAt: number;
  winnersWanted: number;
  mode: GiveawayDrawMode;
  claimSeconds: number | null;
  winners: GiveawayWinner[];
  /** Drawn and passed over, or won: never in the next draws. */
  leftOut: string[];
  /** The giveaway as it was run: who can be picked, its price and the rest. Null in one kept before this was written. */
  setup: GiveawaySetup | null;
  by: string;
  endedEarly: boolean;
  /** The reward its redemptions came from, while one was on. */
  rewardId: string | null;
  entries: KeptEntry[];
  /** "Pick someone in chat now": everyone in chat when it was made. */
  chatters: GiveawayPerson[];
}

export interface GiveawayNowData {
  now: KeptNow | null;
}

function parseEntry(raw: unknown): KeptEntry | null {
  const base = parseEntrant(raw);
  if (!base || !isObj(raw)) return null;
  const p = isObj(raw.paid) ? raw.paid : null;
  const amount = p ? time(p.amount) : null;
  const paid =
    p && amount !== null && amount > 0 && typeof p.currency === "string" && CURRENCY_ID.test(p.currency)
      ? { currency: p.currency, amount, ...(typeof p.channel === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(p.channel) ? { channel: p.channel } : {}) }
      : null;
  const r = isObj(raw.redemption) ? raw.redemption : null;
  const redemption =
    r && typeof r.rewardId === "string" && typeof r.redemptionId === "string" && r.rewardId && r.redemptionId
      ? { rewardId: r.rewardId.slice(0, 64), redemptionId: r.redemptionId.slice(0, 64) }
      : null;
  return { ...base, paid, redemption };
}

export function parseNow(data: unknown): GiveawayNowData {
  const d = obj(data, "The giveaway open now");
  if (d.now === null || d.now === undefined) return { now: null };
  const n = obj(d.now, "The giveaway open now");
  const run = giveawayRunIdSchema.safeParse(n.run);
  if (!run.success) return bad("The giveaway open now has no run id.");
  const giveaway = giveawayIdSchema.safeParse(n.giveaway);
  const phase = GIVEAWAY_PHASES.find((p) => p === n.phase) ?? "closed";
  const mode = GIVEAWAY_DRAW_MODES.find((m) => m === n.mode) ?? "oneByOne";
  const winners = list(n.winners, GIVEAWAY_LIMITS.winners.max * 10, "The winners")
    .map((w) => giveawayWinnerSchema.safeParse(w))
    .flatMap((w) => (w.success ? [w.data] : []));
  const want = typeof n.winnersWanted === "number" && Number.isInteger(n.winnersWanted) ? n.winnersWanted : 1;
  const claim = time(n.claimSeconds);
  const entries = new Map<string, KeptEntry>();
  for (const raw of list(n.entries, GIVEAWAY_LIMITS.entrants, "The entries")) {
    const e = parseEntry(raw);
    if (e && !entries.has(e.user.id)) entries.set(e.user.id, e);
  }
  const prize = text(n.prize, GIVEAWAY_LIMITS.prize);
  // A pick from chat may have no prize, which a saved giveaway can't be without: read with one, and given back its own.
  const setup = isObj(n.setup) ? parseSavedGiveaway({ ...n.setup, prize: prize.trim() || "A prize" }) : null;
  return {
    now: {
      run: run.data,
      giveaway: giveaway.success ? giveaway.data : null,
      name: text(n.name, GIVEAWAY_LIMITS.name),
      prize,
      how: text(n.how, GIVEAWAY_LIMITS.how),
      kind: n.kind === "pick" ? "pick" : "entries",
      phase,
      openedAt: time(n.openedAt) ?? 0,
      endsAt: time(n.endsAt),
      savedAt: time(n.savedAt) ?? 0,
      winnersWanted: Math.min(GIVEAWAY_LIMITS.winners.max, Math.max(GIVEAWAY_LIMITS.winners.min, want)),
      mode,
      claimSeconds: claim !== null && claim > 0 ? Math.min(GIVEAWAY_LIMITS.claimSeconds.max, claim) : null,
      winners,
      leftOut: list(n.leftOut, GIVEAWAY_LIMITS.entrants, "Those left out").filter((x): x is string => typeof x === "string" && x.length <= 64),
      setup: setup && { ...setup, prize },
      by: text(n.by, 64) || "you",
      endedEarly: n.endedEarly === true,
      rewardId: typeof n.rewardId === "string" && n.rewardId ? n.rewardId.slice(0, 64) : null,
      entries: [...entries.values()],
      chatters: list(n.chatters, GIVEAWAY_LIMITS.entrants, "Those in chat")
        .map(parsePerson)
        .filter((p): p is GiveawayPerson => p !== null),
    },
  };
}

export const giveawayNowArea = defineArea<GiveawayNowData>({
  name: "giveaway-now",
  version: 1,
  oneBackup: true,
  defaults: { now: null },
  parse: parseNow,
  // What is running is no part of a set-up or a backup: nothing starts or stops by itself when one is brought in.
  keepRunning: (_next, now) => now,
});
