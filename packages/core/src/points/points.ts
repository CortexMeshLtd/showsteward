/**
 * Viewer points (S-50, D-09; decision records 34 and 60): one balance per viewer in each currency the streamer
 * names, kept by Twitch user id, so a new name keeps them.
 *
 * - Earning counts only while live and while points are on, never for "Nobody earns" or anyone anonymous:
 *   watching, every few minutes, to everyone Twitch lists as in chat; chatting, at most once in a while, to
 *   anyone who said something; subscribers get "times as many" for both; and a bonus, once, to whoever
 *   followed, subbed, gifted (per sub, to the gifter), cheered (per 100 bits), raided or donated (per 1 of the
 *   streamer's donation currency).
 * - Chat can check (!points) and give (!give @name 50); mods and the streamer add, remove and set. Replies go
 *   from the streamer's account like every command's. With points off the commands say nothing.
 * - A change by hand (S-50, D-09, or a mod's command) is in Activity with who made it.
 * - Reset everyone keeps a copy first (written before anything changes), and Undo adds it back to what people
 *   have now, until the next reset.
 * - The Leaderboard widget's `board` prop is filled here, at most once every few seconds.
 * - A test or the rehearsal's pretend audience changes nothing.
 *
 * Kept in the `viewer-points` area. Earning moves it often, so it is saved a while after a change; settings,
 * changes by hand and resets are saved at once.
 *
 * Each channel has its own balances (lesson 41); the currencies are the streamer's, whichever channel is signed in.
 * Signing in to another channel puts the balances held now aside and takes out that channel's, in one save. With
 * nobody signed in, the last channel's stay, and the page says whose they are.
 */
import {
  donatedMoney,
  DONATION_EVENTS,
  LEADERBOARD_PROP,
  LEADERBOARD_WIDGET,
  POINTS_COMMANDS,
  POINTS_LIMITS,
  POINTS_READY_LINES,
  currencyIdSchema,
  fillPointsLine,
  placeWords,
  LEADERBOARD_DEFAULTS,
  withLive,
  type CommandPrice,
  type LeaderboardOnStream,
  type PlayerState,
  type PointsChangeParams,
  type PointsCommandSettings,
  type PointsCommands,
  type PointsCurrency,
  type PointsLine,
  type PointsList,
  type PointsListParams,
  type PointsResult,
  type PointsRow,
  type PointsState,
  type PointsViewer,
  type StreamEvent,
  type ViewerRef,
} from "@showsteward/protocol";
import { payloadOf, personOf, type DeliveryMeta, type EventPerson, type FollowerCheck } from "../engine/index.js";
import { wordTakenMessage, type CommandWords } from "../commands/index.js";
import { steadyNow, type Clock, type Logger } from "../ports/index.js";
import { unsavedWords, whoseBook, type ChannelHeld, type Settings } from "../settings/index.js";
import {
  CURRENCY_NAME_MAX,
  currencyIdFromName,
  newCurrency,
  pointsForChannel,
  pointsResetArea,
  viewerPointsArea,
  type Currency,
  type HeldBalances,
  type KeptBalance,
  type ResetCopy,
  type ViewerPointsSettings,
} from "./area.js";

/** Earning moves balances often: they are saved this long after a change. */
export const POINTS_SAVE_DELAY_MS = 30_000;
/** Windows are told of a balance change at most this often. */
export const POINTS_TELL_EVERY_MS = 1_000;
/** A viewer is answered at most once in this long for each kind of line (PTS5-6). */
export const POINTS_REPLY_GAP_MS = 10_000;
/** How often the watching payment is looked at. */
export const POINTS_TICK_MS = 15_000;
/** The leaderboard changes at most this often, and a viewer who moves up is lit this long (O-29). */
export const BOARD_EVERY_MS = 3_000;
export const BOARD_LIT_MS = 3_000;

const USER_ID = /^[A-Za-z0-9_-]{1,64}$/;
const LOGIN = /^@?([A-Za-z0-9_]{1,25})$/;

export interface PointsWho {
  id: string;
  login: string;
  name: string;
}

/** What the importer left in its record of the last import, for S-50's banner. */
export interface ImportedPoints {
  at: number;
  /** The channel signed in when they were brought across; null when none was, or in a record from before. */
  channel?: string | null;
  currency: string;
  viewers: number;
  watch: { amount: number; everyMinutes: number };
}

/** A line for Activity: `words` are plain and bold pieces, as Activity's own. */
export interface PointsNote {
  words: (string | [string])[];
  detail: string;
  person: PointsWho;
}

export interface PointsDeps {
  settings: Pick<Settings, "get" | "set" | "setLarge" | "subscribe">;
  logger: Logger;
  clock: Clock;
  /** The signed-in channel's Twitch user id, or null. Each channel has its own balances. */
  channel(): string | null;
  /** Told when the signed-in channel may have changed, so windows see that channel's balances at once. */
  watchChannel?(listener: () => void): () => void;
  /** The streamer, for "Nobody earns: You" and for changes made by hand. */
  streamer(): { id: string; login: string; displayName: string } | null;
  /** The live stream (its `since`, which names it), or null when not live. */
  stream(): number | null;
  /** Everyone Twitch lists as in chat (Get Chatters), the streamer left out. */
  chatters(): Promise<{ ok: true; chatters: { id: string; login: string; displayName: string }[] } | { ok: false; reason: string }>;
  /** Says a line in chat from the streamer's account, as a reply when there is a message. `typed`: their own line, not filled in. */
  say(text: string, replyTo: string | null, typed: string): Promise<void>;
  /** The donation currency, "GBP": a donation in it earns per 1. */
  money(): string;
  /**
   * The Twitch user behind a login now (Helix Get Users), for !give @name and the like (PTS5-5, PTS5-11): somebody
   * with no points yet, or brought in from Firebot, is found, and a login kept from before a rename never reaches
   * whoever has the name now. Null when Twitch has nobody of that name; throws when Twitch can't be asked.
   */
  lookup?(login: string): Promise<PointsWho | null>;
  /** ShowSteward's bot account's Twitch user id, or null: it earns nothing (PTS5-10). */
  botAccount?(): string | null;
  followerCheck?: FollowerCheck;
  activity: { notePoints(note: PointsNote): void };
  /** S-50's banner. */
  imported(): ImportedPoints | null;
  /** The commands with a price in this currency, by name ("!hype"), so it can't be deleted from under them. */
  pricedIn?(currency: string): string[];
  /** The games playing with this currency ("Slots"). */
  gamesIn?(currency: string): string[];
  /** Every command word in use, so a currency's commands never answer to another thing's word. */
  words?: CommandWords;
  /** Default: setTimeout, unref'd. */
  setTimer?: (fn: () => void, ms: number) => () => void;
}

/** What the games and prices use. */
export interface PointsWallet {
  /** Points are on: games, prices and the commands run. */
  on(): boolean;
  /** The currency as viewers see it, or null when it isn't there. */
  currency(id: string): PointsCurrency | null;
  /** What they have; null when points are off or the currency isn't there. */
  balance(userId: string, currency: string): number | null;
  /** Takes `amount` if they have it, as one step: nothing is taken otherwise. */
  take(who: PointsWho, currency: string, amount: number): { ok: true; left: number } | { ok: false; balance: number };
  /** Gives `amount` (a win, a bet given back). */
  give(who: PointsWho, currency: string, amount: number): number;
  /** Somebody with points, by login ("@mossy_owl" or "mossy_owl"). */
  byLogin(login: string): PointsWho | null;
  /** Somebody by login as Twitch has it now, with points or not (PTS5-5, PTS5-11). */
  find(login: string): Promise<PointsWho | null>;
  /**
   * The Twitch user id of the channel whose balances `take` and `give` reach now: the signed-in channel, or with
   * nobody signed in the one signed in last; null for balances no channel has taken yet (lesson 219).
   */
  bookOwner(): string | null;
  /**
   * Says a line to the viewer who asked, at most once in POINTS_REPLY_GAP_MS for each kind of line (PTS5-6): the rest
   * are dropped, so nobody fills the chat lane. `kind` names the line ("slots:limits").
   */
  mayReply(userId: string, kind: string): boolean;
}

export interface Points extends PointsWallet {
  state(): PointsState;
  /** Told after every change; a change to balances at most once a second. */
  subscribe(listener: (state: PointsState) => void): () => void;
  /** The leaderboards changed: the overlay is sent again. */
  onBoard(listener: () => void): () => void;
  /** Every event from the bus that earns, or is a command. */
  heard(event: StreamEvent, meta: DeliveryMeta): void;
  list(params: PointsListParams): PointsList;
  viewer(userId: string): PointsViewer;
  /** `quiet`: no Activity line here, as the caller writes its own (a mod on the mod view, decision record 64). */
  change(params: PointsChangeParams, options?: { quiet?: boolean }): Promise<PointsResult>;
  save(change: { on?: boolean; nobodyEarns?: ViewerPointsSettings["nobodyEarns"]; lines?: ViewerPointsSettings["lines"] }): Promise<PointsResult>;
  saveCurrency(currency: PointsCurrency): Promise<PointsResult>;
  addCurrency(name: string): Promise<PointsResult>;
  removeCurrency(id: string): Promise<PointsResult>;
  reset(currency: string): Promise<PointsResult>;
  undoReset(): Promise<PointsResult>;
  /** The overlay state with each Leaderboard widget's `board` filled. */
  withBoards(state: PlayerState): PlayerState;
  /** S-13 "Costs points": says the command's can't-afford line, if it has one. */
  short(price: Pick<CommandPrice, "amount" | "currency" | "short">, event: StreamEvent): void;
  start(): void;
  flush(): Promise<void>;
  stop(): Promise<void>;
}

const OTHER_RESET = "That reset was of another channel's balances. Sign in to that channel to undo it.";
const NOT_SAVED = "ShowSteward could not save it on this computer. Try again.";
const n = (v: number): string => v.toLocaleString("en-GB");
const commandsOf = (commands: PointsCommands): PointsCommandSettings[] => POINTS_COMMANDS.map((k) => commands[k]);

/** Ordered as the leaderboard and Balances are: most first, and a tie keeps whoever got there first. */
function byMost(a: KeptBalance & { reached?: number }, b: KeptBalance & { reached?: number }): number {
  return b.points - a.points || (a.reached ?? 0) - (b.reached ?? 0);
}

interface Book {
  balances: Map<string, KeptBalance & { reached: number }>;
}

/** The balances worth keeping, as they are at this moment. Everything waits for this, so it is written for 200,000 of them. */
function copiesOf(balances: Iterable<KeptBalance>): KeptBalance[] {
  const out: KeptBalance[] = [];
  for (const { userId, login, name, points, lastHere, stream, change, mod, sub, followed } of balances) {
    if (points <= 0 && change === 0 && followed !== true) continue;
    const kept: KeptBalance = { userId, login, name, points, lastHere, stream, change, mod, sub };
    if (followed === true) kept.followed = true;
    out.push(kept);
  }
  return out;
}

export function createPoints(deps: PointsDeps): Points {
  const log = deps.logger.child("points");
  const setTimer =
    deps.setTimer ??
    ((fn: () => void, ms: number) => {
      const t = setTimeout(fn, ms);
      t.unref?.();
      return () => clearTimeout(t);
    });
  const now = (): number => deps.clock.now().getTime();
  const steady = steadyNow(deps.clock);
  const listeners = new Set<(state: PointsState) => void>();
  const boardListeners = new Set<() => void>();
  /** Currency id -> its book. Read on first use: settings open after the Core is built. */
  let memory: Map<string, Book> | null = null;
  /** Whose balances `memory` holds, and the other channels' (lesson 41). Read with it. */
  let held: ChannelHeld<HeldBalances> = { channel: null, fromBefore: null, elsewhere: [] };
  let order = 0;
  let writing = false;
  let dirty = false;
  let cancelSave: (() => void) | null = null;
  let cancelTell: (() => void) | null = null;
  let cancelTick: (() => void) | null = null;
  let version = 0;
  let started = false;
  let stopped = false;
  const offs: (() => void)[] = [];
  /** The stream earning is counted for, and when watching and chatting were last paid in it. */
  let earningStream: number | null = null;
  const lastWatch = new Map<string, number>();
  const lastChat = new Map<string, number>();
  /** Who chatted since the last watching payment, for when Twitch can't say who is in chat. */
  const chattedSince = new Map<string, PointsWho & { sub: boolean }>();
  let paying = false;
  /** "<user>:<kind>" -> when they were last answered (steady time), for mayReply. */
  const answered = new Map<string, number>();
  function mayReply(userId: string, kind: string): boolean {
    const t = steady();
    const key = `${userId}:${kind}`;
    const last = answered.get(key);
    if (last !== undefined && t - last < POINTS_REPLY_GAP_MS) return false;
    if (answered.size >= 5_000) for (const [k, at] of answered) if (t - at >= POINTS_REPLY_GAP_MS) answered.delete(k);
    answered.delete(key);
    answered.set(key, t);
    return true;
  }
  /** Undo of Reset everyone is running: a second press waits for nothing and adds nothing (PTS5-2). */
  let undoing = false;

  const data = (): ViewerPointsSettings => deps.settings.get(viewerPointsArea);

  /** Holds `from`'s balances in memory; when it isn't what is saved, it is saved soon. */
  function load(from: ViewerPointsSettings): Map<string, Book> {
    const loaded = new Map(from.currencies.map((c) => [c.id, { balances: new Map(c.balances.map((b) => [b.userId, { ...b, reached: order++ }])) }]));
    memory = loaded;
    held = { channel: from.channel, fromBefore: from.fromBefore, elsewhere: from.elsewhere };
    if (from !== data()) {
      dirty = true;
      cancelSave ??= setTimer(() => void save().catch(() => undefined), POINTS_SAVE_DELAY_MS);
    }
    return loaded;
  }

  function books(): Map<string, Book> {
    const want = deps.channel();
    if (!memory) return load(pointsForChannel(data(), want));
    if (want !== null && want !== held.channel) {
      // Another channel is signed in: what is held now goes aside, theirs comes out, and both are saved at once.
      const next = pointsForChannel(snapshotOf(memory, data()), want);
      const loaded = load(next);
      boards.clear();
      lastWatch.clear();
      lastChat.clear();
      chattedSince.clear();
      void write(next).catch(() => undefined);
      return loaded;
    }
    return memory;
  }
  function book(id: string): Book {
    const all = books();
    let b = all.get(id);
    if (!b) {
      b = { balances: new Map() };
      all.set(id, b);
    }
    return b;
  }

  /** The area as it is, with the balances as they are now. */
  function snapshot(base: ViewerPointsSettings = data()): ViewerPointsSettings {
    return snapshotOf(books(), base);
  }
  function snapshotOf(all: Map<string, Book>, base: ViewerPointsSettings): ViewerPointsSettings {
    return {
      ...base,
      channel: held.channel,
      fromBefore: held.fromBefore,
      // A deleted currency's balances go for every channel.
      elsewhere: held.elsewhere.map((e) => ({
        channel: e.channel,
        held: Object.fromEntries(base.currencies.filter((c) => e.held[c.id] !== undefined).map((c) => [c.id, e.held[c.id]!])),
      })),
      currencies: base.currencies.map((c) => ({
        ...c,
        balances: copiesOf(all.get(c.id)?.balances.values() ?? []),
      })),
    };
  }

  /** `how`: what the streamer changed is checked whole; balances, which only this made, go a slice at a time (PERF-04). */
  async function write(next: ViewerPointsSettings, how: "set" | "setLarge" = "setLarge"): Promise<void> {
    cancelSave?.();
    cancelSave = null;
    dirty = false;
    writing = true;
    const saving = deps.settings[how](viewerPointsArea, next);
    writing = false;
    try {
      await saving;
    } catch (err) {
      log.warn("could not save the viewer points; trying again", { error: err instanceof Error ? err.message : String(err) });
      if (!stopped) balancesChanged();
      throw err;
    }
  }

  async function save(): Promise<void> {
    if (!memory || !dirty) return;
    await write(snapshot());
  }

  /** A balance changed: saved in a while, windows told in a moment, the leaderboards soon. */
  function balancesChanged(): void {
    dirty = true;
    version++;
    boardDirty = true;
    cancelSave ??= setTimer(() => void save().catch(() => undefined), POINTS_SAVE_DELAY_MS);
    cancelTell ??= setTimer(() => {
      cancelTell = null;
      tell();
    }, POINTS_TELL_EVERY_MS);
    scheduleBoard();
  }

  function tell(): void {
    if (listeners.size === 0) return;
    const s = state();
    for (const listener of [...listeners]) {
      try {
        listener(s);
      } catch (err) {
        log.warn("a points listener failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }
  }
  function tellNow(): void {
    version++;
    cancelTell?.();
    cancelTell = null;
    tell();
  }

  function currencyView(c: Currency): PointsCurrency {
    return { id: c.id, name: c.name, earn: c.earn, commands: c.commands };
  }

  function state(): PointsState {
    const d = data();
    const all = books();
    const totals: PointsState["totals"] = {};
    for (const c of d.currencies) {
      let viewers = 0;
      let sum = 0;
      for (const b of all.get(c.id)?.balances.values() ?? []) {
        if (b.points <= 0) continue;
        viewers++;
        sum += b.points;
      }
      totals[c.id] = { viewers, points: Math.min(sum, Number.MAX_SAFE_INTEGER) };
    }
    const kept = deps.settings.get(pointsResetArea).last;
    const reset = kept && mine(kept) ? kept : null;
    const live = deps.stream() !== null;
    return {
      on: d.on,
      currencies: d.currencies.map(currencyView),
      nobodyEarns: d.nobodyEarns,
      lines: d.lines,
      totals,
      lastReset: reset && d.currencies.some((c) => c.id === reset.currency) ? { currency: reset.currency, at: reset.at, viewers: reset.balances.length } : null,
      imported: importedHere(),
      live,
      channel: deps.channel() !== null,
      balancesOf: whoseBook(deps.channel(), held.channel),
      money: deps.money().slice(0, 3),
      version,
    };
  }

  const currencyOf = (id: string): Currency | undefined => data().currencies.find((c) => c.id === id);

  /**
   * Whose balances something was: its own channel, or, from before balances were per channel, the channel that
   * took the balances kept then. Read after books(), so `held` is the signed-in channel's.
   */
  const ownerOf = (channel: string | null | undefined): string | null => channel ?? held.fromBefore ?? held.channel;
  /** The reset copy is of the balances held now: one of another channel's can't be undone here. */
  const mine = (copy: ResetCopy): boolean => ownerOf(copy.channel) === held.channel;

  /** S-50's banner, only over the balances the import went into. */
  function importedHere(): PointsState["imported"] {
    const last = deps.imported();
    if (!last || ownerOf(last.channel) !== held.channel) return null;
    return { at: last.at, currency: last.currency, viewers: last.viewers, watch: last.watch };
  }

  // ---------------------------------------------------------------- balances

  /** Who is left out of earning: the streamer when "You" is ticked, and the logins listed. */
  function earnsNothing(who: { id: string; login: string }): boolean {
    const d = data();
    if (d.nobodyEarns.you && (who.id === deps.channel() || who.id === deps.streamer()?.id)) return true;
    // ShowSteward's own bot account is never a viewer (PTS5-10).
    const bot = deps.botAccount?.() ?? null;
    if (bot !== null && who.id === bot) return true;
    return d.nobodyEarns.logins.includes(who.login.toLowerCase());
  }

  /** Adds (or, negative, takes) points, as one step: never below 0 or above the most. Returns what they have now. */
  function adjust(currency: string, who: PointsWho, delta: number, extra: { mod?: boolean; sub?: boolean } = {}): number {
    const b = book(currency);
    const stream = deps.stream();
    let kept = b.balances.get(who.id);
    if (!kept) {
      if (delta <= 0 && extra.mod === undefined) return 0;
      if (b.balances.size >= POINTS_LIMITS.balances) {
        log.warn("a currency is full: nobody new can be added", { currency });
        return 0;
      }
      kept = { userId: who.id, login: "", name: "", points: 0, lastHere: null, stream: null, change: 0, mod: false, sub: false, reached: order++ };
      b.balances.set(who.id, kept);
    }
    if (who.login) kept.login = who.login.toLowerCase().slice(0, 64);
    if (who.name) kept.name = who.name.slice(0, 100);
    if (extra.mod !== undefined) kept.mod = extra.mod;
    if (extra.sub !== undefined) kept.sub = extra.sub;
    const before = kept.points;
    kept.points = Math.max(0, Math.min(POINTS_LIMITS.points, before + delta));
    const moved = kept.points - before;
    if (moved !== 0) {
      kept.reached = order++;
      if (stream !== null) {
        if (kept.stream !== stream) {
          kept.stream = stream;
          kept.change = 0;
        }
        kept.change += moved;
      }
      balancesChanged();
    }
    return kept.points;
  }

  function placeOf(currency: string, userId: string): { place: number | null; of: number } {
    const all = [...book(currency).balances.values()].filter((b) => b.points > 0);
    const me = book(currency).balances.get(userId);
    if (!me || me.points <= 0) return { place: null, of: all.length };
    let ahead = 0;
    for (const b of all) if (b !== me && byMost(b, me) < 0) ahead++;
    return { place: ahead + 1, of: all.length };
  }

  const thisStream = (b: KeptBalance): number | null => {
    const stream = deps.stream();
    return stream !== null && b.stream === stream ? b.change : null;
  };

  function byLogin(login: string): PointsWho | null {
    const want = login.replace(/^@/, "").toLowerCase();
    if (!want) return null;
    for (const c of data().currencies)
      for (const b of book(c.id).balances.values()) if (b.login === want) return { id: b.userId, login: b.login, name: b.name || b.login };
    return null;
  }

  // ---------------------------------------------------------------- earning

  const multiplier = (c: Currency, sub: boolean): number => (sub ? c.earn.subTimes : 1);
  const earning = (): boolean => data().on && deps.stream() !== null;

  /** A new stream: watching and chatting are counted from its start. */
  function streamNow(): number | null {
    const stream = deps.stream();
    if (stream !== earningStream) {
      earningStream = stream;
      lastWatch.clear();
      lastChat.clear();
      chattedSince.clear();
    }
    return stream;
  }

  const subOf = (currency: string, userId: string): boolean => book(currency).balances.get(userId)?.sub === true;

  async function tick(): Promise<void> {
    cancelTick = null;
    try {
      if (stopped) return;
      if (streamNow() === null || !data().on || paying) return;
      const t = steady();
      const due = data().currencies.filter((c) => {
        if (c.earn.amount <= 0) return false;
        const last = lastWatch.get(c.id);
        if (last === undefined) {
          lastWatch.set(c.id, t);
          return false;
        }
        return t - last >= c.earn.everyMinutes * 60_000;
      });
      if (due.length === 0) return;
      paying = true;
      const stream = deps.stream();
      const channel = bookOwner();
      const answer = await deps.chatters();
      // Still the same stream and channel, still on (lesson 18): one channel's chatters are never paid on another.
      if (stopped || deps.stream() !== stream || !data().on || bookOwner() !== channel) return;
      let people: PointsWho[];
      if (answer.ok) people = answer.chatters.map((c) => ({ id: c.id, login: c.login, name: c.displayName }));
      else {
        // Twitch couldn't say who is in chat: those who chatted since the last payment are there for certain.
        log.info("Twitch couldn't say who is in chat; paying those who chatted", { reason: answer.reason });
        people = [...chattedSince.values()];
      }
      // Who had a sub badge as they chatted, with no points of this kind yet to keep that beside.
      const badges = new Map([...chattedSince.values()].map((p) => [p.id, { sub: p.sub }]));
      chattedSince.clear();
      const paidAt = steady();
      for (const c of due) {
        lastWatch.set(c.id, paidAt);
        for (const p of people) {
          if (!USER_ID.test(p.id) || earnsNothing(p)) continue;
          const badge = badges.get(p.id);
          adjust(c.id, p, c.earn.amount * multiplier(c, badge?.sub ?? subOf(c.id, p.id)), badge);
          const kept = book(c.id).balances.get(p.id);
          if (kept) kept.lastHere = now();
        }
      }
    } catch (err) {
      log.warn("watching points could not be paid", { error: err instanceof Error ? err.message : String(err) });
    } finally {
      paying = false;
      if (started && !stopped) cancelTick = setTimer(() => void tick(), POINTS_TICK_MS);
    }
  }

  const who = (p: EventPerson): PointsWho => ({ id: p.id, login: p.login, name: p.displayName || p.login });

  function chatted(event: StreamEvent): void {
    const person = personOf(event);
    if (!person || !USER_ID.test(person.id)) return;
    const roles = person.roles ?? [];
    const sub = roles.includes("subscriber");
    const mod = roles.includes("moderator") || roles.includes("broadcaster");
    const p = who(person);
    // Their name follows the account, and whether they are a mod or a sub, in every currency they have.
    for (const c of data().currencies) {
      const kept = book(c.id).balances.get(p.id);
      if (!kept) continue;
      if (p.login) kept.login = p.login.toLowerCase();
      if (p.name) kept.name = p.name;
      kept.mod = mod;
      kept.sub = sub;
      kept.lastHere = now();
    }
    if (streamNow() === null || !data().on || earnsNothing(p)) return;
    chattedSince.set(p.id, { ...p, sub });
    const t = steady();
    for (const c of data().currencies) {
      if (c.earn.chat.amount <= 0) continue;
      const key = `${c.id}:${p.id}`;
      const last = lastChat.get(key);
      if (last !== undefined && t - last < c.earn.chat.everyMinutes * 60_000) continue;
      lastChat.set(key, t);
      adjust(c.id, p, c.earn.chat.amount * multiplier(c, sub), { mod, sub });
    }
  }

  /** A bonus for supporting, once, to the person who did it. */
  function bonus(person: ViewerRef | EventPerson | null | undefined, amountOf: (c: Currency) => number, extra: { sub?: boolean } = {}): void {
    if (!person || !USER_ID.test(person.id) || !earning()) return;
    const p: PointsWho = { id: person.id, login: person.login, name: person.displayName || person.login };
    if (earnsNothing(p)) return;
    for (const c of data().currencies) {
      const amount = amountOf(c);
      if (amount > 0) adjust(c.id, p, amount, extra);
      else if (extra.sub !== undefined) {
        const kept = book(c.id).balances.get(p.id);
        if (kept) kept.sub = extra.sub;
      }
    }
  }

  /** The follow bonus, once per viewer in each currency, however often they follow again (PTS5-1). */
  function followed(person: ViewerRef | EventPerson | null | undefined): void {
    if (!person || !USER_ID.test(person.id) || !earning()) return;
    const p: PointsWho = { id: person.id, login: person.login, name: person.displayName || person.login };
    if (earnsNothing(p)) return;
    for (const c of data().currencies) {
      if (c.earn.follow <= 0 || book(c.id).balances.get(p.id)?.followed === true) continue;
      adjust(c.id, p, c.earn.follow);
      const kept = book(c.id).balances.get(p.id);
      if (kept) kept.followed = true;
    }
  }

  /** A donor is not a Twitch account: paid only when their name is exactly the login of somebody with points. */
  function donated(event: StreamEvent): void {
    const given = donatedMoney(event);
    if (given?.amount.currency !== deps.money()) return;
    const match = LOGIN.exec(given.donorName);
    const found = match?.[1] ? byLogin(match[1]) : null;
    if (!found) return;
    const units = Math.floor(given.amount.value);
    bonus({ id: found.id, login: found.login, displayName: found.name }, (c) => units * c.earn.donationPerUnit);
  }

  function earnFrom(event: StreamEvent): void {
    const p = payloadOf(event);
    const user = personOf(event);
    switch (event.type) {
      case "chat.message":
        if (p.fromShowSteward !== true) chatted(event);
        return;
      case "twitch.follow":
        return followed(user);
      case "twitch.sub":
        // A gifted sub's bonus is the gifter's; the one given it is a subscriber now.
        if (p.isGift === true) return bonus(user, () => 0, { sub: true });
        return bonus(user, (c) => c.earn.sub, { sub: true });
      case "twitch.resub":
        return bonus(user, (c) => c.earn.sub, { sub: true });
      case "twitch.gift.single":
        return bonus(user, (c) => c.earn.giftPerSub);
      case "twitch.gift.batch":
        return bonus(user, (c) => c.earn.giftPerSub * (typeof p.count === "number" ? p.count : 1));
      // Bits spent on one of Twitch's Power-ups count as cheered bits.
      case "twitch.cheer":
      case "twitch.power_up":
        return bonus(user, (c) => Math.floor((typeof p.bits === "number" ? p.bits : 0) / 100) * c.earn.cheerPer100);
      case "twitch.raid":
        return bonus(user, (c) => c.earn.raid);
      case DONATION_EVENTS.donation:
      case DONATION_EVENTS["wishlist-chip-in"]:
        return donated(event);
      default:
        return;
    }
  }

  // ---------------------------------------------------------------- chat commands

  const lineOf = (key: PointsLine): string => data().lines[key] ?? POINTS_READY_LINES[key];

  function sayLine(key: PointsLine, values: Record<string, string>, replyTo: string | null, to: string | null = null): void {
    if (to !== null && !mayReply(to, `points:${key}`)) return;
    const text = fillPointsLine(lineOf(key), values).trim();
    if (!text) return;
    deps.say(text, replyTo, lineOf(key)).catch((err: unknown) => log.warn("a points reply was not sent", { error: String(err) }));
  }

  /** "@Name 50" -> the login, the name as it was typed, and the amount; null when either is missing. */
  function nameAndAmount(args: readonly string[]): { login: string; typed: string; amount: number } | null {
    const words = args.slice(0, 3);
    let typed: string | null = null;
    let amount: number | null = null;
    for (const w of words) {
      const digits = w.replace(/,/g, "");
      if (amount === null && /^\d{1,13}$/.test(digits)) amount = Number(digits);
      else if (typed === null) typed = LOGIN.exec(w)?.[1] ?? null;
    }
    return typed !== null && amount !== null ? { login: typed.toLowerCase(), typed, amount } : null;
  }

  async function allowed(level: "everyone" | "followers" | "mods", person: EventPerson): Promise<boolean> {
    const roles = person.roles ?? [];
    if (roles.includes("broadcaster")) return true;
    if (level === "mods") return roles.includes("moderator");
    if (level === "everyone") return true;
    if (roles.includes("moderator") || roles.includes("vip") || roles.includes("subscriber")) return true;
    if (person.isFollower !== undefined) return person.isFollower;
    try {
      return (await deps.followerCheck?.(person.id)) === true;
    } catch {
      return false;
    }
  }

  /**
   * Who a login is now. Twitch is asked first (PTS5-11): a login kept from before a rename may be somebody else's
   * now. Only when Twitch can't be asked is the login kept with a balance used.
   */
  async function target(login: string): Promise<PointsWho | null> {
    return (await lookUp(login)).who;
  }

  /**
   * `target`, with why nobody was found, for the reply: Twitch has nobody by that name ("nobody"), or Twitch couldn't
   * be asked and nobody with points has that login ("unasked").
   */
  async function lookUp(login: string): Promise<{ who: PointsWho } | { who: null; why: "nobody" | "unasked" }> {
    const want = login.replace(/^@/, "").toLowerCase();
    // Not a login Twitch can have.
    if (!LOGIN.test(want)) return { who: null, why: "nobody" };
    if (deps.lookup) {
      try {
        const found = await deps.lookup(want);
        return found && USER_ID.test(found.id) ? { who: found } : { who: null, why: "nobody" };
      } catch {
        // Twitch can't be asked: the login as last seen in chat.
      }
    }
    const kept = byLogin(want);
    return kept ? { who: kept } : { who: null, why: "unasked" };
  }

  async function command(event: StreamEvent): Promise<void> {
    const p = payloadOf(event);
    const person = personOf(event);
    if (typeof p.command !== "string" || !person || !USER_ID.test(person.id)) return;
    if (!data().on) return;
    const word = p.command.toLowerCase();
    // A command, rule or anything else of the streamer's with this word answers instead.
    const owner = deps.words?.owner(word);
    if (owner && owner.kind !== "points") return;
    const currency = data().currencies.find((c) => commandsOf(c.commands).some((cmd) => cmd.on && cmd.word === word));
    if (!currency) return;
    const kind = POINTS_COMMANDS.map((k) => [k, currency.commands[k]] as const).find(([, cmd]) => cmd.on && cmd.word === word);
    if (!kind) return;
    const [what, settings] = kind;
    const replyTo = typeof p.messageId === "string" ? p.messageId : null;
    const args = Array.isArray(p.args) ? p.args.filter((a): a is string => typeof a === "string") : [];
    const me = who(person);
    const base = { user: me.name, currency: currency.name, command: `!${settings.word}` };
    const channel = bookOwner();
    const level = what === "points" || what === "give" ? settings.who : "mods";
    if (!(await allowed(level, person))) return;
    // Points switched off or the currency deleted while Twitch was asked (lesson 18).
    const still = currencyOf(currency.id);
    if (!data().on || !still || bookOwner() !== channel) return;

    // Lines that cost nothing to ask for go to each viewer at most once in a while (PTS5-6). A gift or a mod's change
    // is always answered: it is paid for, or a mod's.
    const say = (key: PointsLine, values: Record<string, string>): void => sayLine(key, values, replyTo, me.id);
    if (what === "points") {
      const kept = book(currency.id).balances.get(me.id);
      if (!kept || kept.points <= 0) return say("noPoints", base);
      const { place, of } = placeOf(currency.id, me.id);
      return say("points", { ...base, balance: n(kept.points), place: place === null ? "" : placeWords(place), count: n(of) });
    }
    const asked = nameAndAmount(args);
    // !setpoints @name 0 is a real answer (PTS5-9); giving, adding or taking nothing is not.
    if (!asked || asked.amount < 0 || (asked.amount === 0 && what !== "set")) return say(what === "give" ? "giveHow" : "changeHow", base);
    if (asked.login === me.login.toLowerCase() && what === "give") return;
    const found = await lookUp(asked.login);
    // Another channel signed in meanwhile: what was typed in this one's chat changes nothing there.
    if (!data().on || !currencyOf(currency.id) || bookOwner() !== channel) return;
    if (found.who === null) return say(found.why === "nobody" ? "noOne" : "notAsked", { ...base, target: asked.typed });
    const other = found.who;
    if (other.id === me.id && what === "give") return;
    const values = { ...base, target: other.name || other.login, points: n(asked.amount) };
    if (what === "give") {
      const pointsOf = (id: string): number => book(currency.id).balances.get(id)?.points ?? 0;
      if (pointsOf(me.id) < asked.amount) return say("giveShort", { ...values, balance: n(pointsOf(me.id)) });
      // Nobody can have more than the most: only what really went to them is taken, and said.
      const before = pointsOf(other.id);
      const has = adjust(currency.id, other, asked.amount);
      const given = Math.max(0, has - before);
      take(me, currency.id, given);
      return sayLine("gave", { ...values, points: n(given), balance: n(has) }, replyTo);
    }
    const done = byHand(currency.id, other, what, asked.amount, me.name);
    done.note();
    // What really moved, as Activity says it: no more can be taken than they had, or given than anyone can have.
    const points = n(what === "set" ? done.has : done.moved);
    sayLine(what === "add" ? "added" : what === "remove" ? "removed" : "set", { ...values, points, balance: n(done.has) }, replyTo);
  }

  /**
   * Add, remove or set, by the streamer or a mod. Returns what they have now, how much really moved, and `note`, which
   * lists it in Activity with who did it: called once the change is kept (PTS5-8).
   */
  function byHand(
    currency: string,
    other: PointsWho,
    how: "add" | "remove" | "set",
    amount: number,
    by: string | null,
  ): { has: number; moved: number; note: () => void } {
    const c = currencyOf(currency);
    if (!c) return { has: 0, moved: 0, note: () => undefined };
    const before = book(currency).balances.get(other.id)?.points ?? 0;
    const delta = how === "add" ? amount : how === "remove" ? -Math.min(amount, before) : amount - before;
    const has = adjust(currency, other, delta, { mod: book(currency).balances.get(other.id)?.mod ?? false });
    const name = other.name || other.login;
    const moved = Math.abs(has - before);
    const words: (string | [string])[] =
      how === "add"
        ? [by === null ? "You" : [by], " gave ", [name], ` ${n(moved)} ${c.name}`]
        : how === "remove"
          ? [by === null ? "You" : [by], ` took ${n(moved)} ${c.name} from `, [name]]
          : [by === null ? "You" : [by], " set ", [name], `'s ${c.name} to ${n(has)}`];
    return {
      has,
      moved,
      note: () => {
        deps.activity.notePoints({ words, detail: `They have ${n(has)}`, person: { id: other.id, login: other.login, name } });
        log.info("points changed by hand", { currency, how, by: by === null ? "you" : "a mod" });
      },
    };
  }

  /** The channel whose balances are open. Reading the books first swaps in the signed-in channel's. */
  function bookOwner(): string | null {
    books();
    return held.channel;
  }

  /** A copy of a currency's balances, to put back when a change by hand can't be saved (PTS5-8). */
  function copyOf(currency: string): Map<string, KeptBalance & { reached: number }> {
    return new Map([...book(currency).balances].map(([id, b]) => [id, { ...b }]));
  }
  /** `owner`: whose they were. Never over the balances of another channel that signed in meanwhile. */
  function putBack(currency: string, copy: Map<string, KeptBalance & { reached: number }>, owner: string | null): void {
    if (bookOwner() !== owner) return;
    book(currency).balances = copy;
    boards.clear();
    // What else changed meanwhile (earning) is saved in a while, with this put back.
    balancesChanged();
    tellNow();
  }

  function take(whoTakes: PointsWho, currency: string, amount: number): { ok: true; left: number } | { ok: false; balance: number } {
    const balance = book(currency).balances.get(whoTakes.id)?.points ?? 0;
    if (!currencyOf(currency) || balance < amount) return { ok: false, balance };
    return { ok: true, left: adjust(currency, whoTakes, -amount) };
  }

  // ---------------------------------------------------------------- the leaderboard (O-29)

  interface Board {
    rows: LeaderboardOnStream["rows"];
    movedUp: LeaderboardOnStream["movedUp"];
  }
  const boards = new Map<string, Board>();
  let boardDirty = false;
  let cancelBoard: (() => void) | null = null;
  let lastBoardAt = -Infinity;

  /** The widget's settings, as the overlay's Leaderboard page saves them (LEADERBOARD_DEFAULTS). */
  function boardKey(props: Record<string, unknown>): { key: string; currency: Currency | undefined; howMany: number; leaveOutMods: boolean } {
    const list = data().currencies;
    const asked = typeof props.currency === "string" ? props.currency : "";
    const currency = list.find((c) => c.id === asked) ?? list.find((c) => c.name.toLowerCase() === asked.toLowerCase()) ?? list[0];
    const howMany = props.howMany === 3 || props.howMany === 10 ? props.howMany : LEADERBOARD_DEFAULTS.howMany;
    const leaveOutMods = props.leaveOutMods === true;
    return { key: `${currency?.id ?? ""}:${howMany}:${leaveOutMods}`, currency, howMany, leaveOutMods };
  }

  function topOf(currency: Currency, howMany: number, leaveOutMods: boolean): LeaderboardOnStream["rows"] {
    const top: (KeptBalance & { reached: number })[] = [];
    for (const b of book(currency.id).balances.values()) {
      if (b.points <= 0 || (leaveOutMods && b.mod) || earnsNothing({ id: b.userId, login: b.login })) continue;
      top.push(b);
      if (top.length > howMany * 4) {
        top.sort(byMost);
        top.length = howMany;
      }
    }
    top.sort(byMost);
    return top.slice(0, howMany).map((b, i) => ({
      place: i + 1,
      user: { id: b.userId, login: (b.login || b.userId).slice(0, 64), displayName: (b.name || b.login || b.userId).slice(0, 64) },
      balance: b.points,
    }));
  }

  function recompute(key: string, currency: Currency, howMany: number, leaveOutMods: boolean): Board {
    const rows = topOf(currency, howMany, leaveOutMods);
    const before = boards.get(key);
    let movedUp = before?.movedUp && before.movedUp.until > now() ? before.movedUp : null;
    if (before) {
      const was = new Map(before.rows.map((r) => [r.user.id, r.place]));
      const up = rows.find((r) => {
        const place = was.get(r.user.id);
        return place === undefined || r.place < place;
      });
      if (up) movedUp = { userId: up.user.id, until: now() + BOARD_LIT_MS };
    }
    const board = { rows, movedUp };
    boards.set(key, board);
    return board;
  }

  function scheduleBoard(immediately = false): void {
    if (!boardDirty && !immediately) return;
    if (cancelBoard && !immediately) return;
    cancelBoard?.();
    const wait = immediately ? 0 : Math.max(0, lastBoardAt + BOARD_EVERY_MS - steady());
    cancelBoard = setTimer(() => {
      cancelBoard = null;
      lastBoardAt = steady();
      boardDirty = false;
      const keys = [...boards.keys()];
      for (const key of keys) {
        const [id = "", how = "5", mods = "false"] = key.split(":");
        const c = currencyOf(id);
        if (c) recompute(key, c, Number(how), mods === "true");
        else boards.delete(key);
      }
      for (const l of [...boardListeners]) l();
    }, wait);
  }

  function withBoards(playerState: PlayerState): PlayerState {
    return withLive(playerState, LEADERBOARD_WIDGET, (w) => {
      const { key, currency, howMany, leaveOutMods } = boardKey(w.props);
      if (!currency) return { [LEADERBOARD_PROP]: null };
      const board = boards.get(key) ?? recompute(key, currency, howMany, leaveOutMods);
      // O-29 "Light up whoever moves up" (LEADERBOARD_DEFAULTS: on).
      const movedUp = w.props.lightUpMoves !== false && board.movedUp && board.movedUp.until > now() ? board.movedUp : null;
      const value: LeaderboardOnStream = { currency: currency.name.slice(0, CURRENCY_NAME_MAX), rows: data().on ? board.rows : [], movedUp };
      return { [LEADERBOARD_PROP]: value };
    });
  }

  // ---------------------------------------------------------------- answers

  const refused = (reason: string): PointsResult => ({ ok: false, state: state(), reason });

  /** Writes new settings with the balances as they are, and tells windows. */
  async function writeSettings(next: ViewerPointsSettings, message?: string): Promise<PointsResult> {
    try {
      await write(snapshot(next), "set");
    } catch (err) {
      scheduleBoard(true);
      return refused(unsavedWords(err) ?? NOT_SAVED);
    }
    tellNow();
    scheduleBoard(true);
    return { ok: true, state: state(), ...(message ? { message } : {}) };
  }

  /** Why these commands can't be used, or null: a word used twice, or by another currency. */
  function wordsProblem(currency: PointsCurrency): string | null {
    const mine = commandsOf(currency.commands).map((c) => c.word);
    const dup = mine.find((w, i) => mine.indexOf(w) !== i);
    if (dup) return `!${dup} is used twice.`;
    for (const other of data().currencies) {
      if (other.id === currency.id) continue;
      const clash = commandsOf(other.commands).find((c) => mine.includes(c.word));
      if (clash) return `!${clash.word} is already ${other.name}'s.`;
    }
    const games = ["slots", "heist", "duel", "accept"];
    const game = mine.find((w) => games.includes(w));
    if (game) return `!${game} is a game's command.`;
    const on = POINTS_COMMANDS.filter((k) => currency.commands[k].on).map((k) => currency.commands[k].word);
    const taken = deps.words?.taken(on, { except: { kind: "points", id: currency.id } });
    return taken ? wordTakenMessage(taken) : null;
  }

  /**
   * Adds a reset's copy back. The copy is cleared first, so a second press finds nothing to add (PTS5-2); if the
   * balances then can't be saved, they and the copy are put back as they were.
   */
  async function undoWith(copy: ResetCopy, c: Currency): Promise<PointsResult> {
    try {
      await deps.settings.set(pointsResetArea, { last: null });
    } catch {
      return refused("ShowSteward couldn't save, so nothing was put back. Try again.");
    }
    // Another channel signed in meanwhile: the copy isn't of its balances, and is kept for the one it is of.
    const owner = bookOwner();
    if (!mine(copy)) {
      await deps.settings.set(pointsResetArea, { last: copy }).catch(() => undefined);
      return refused(OTHER_RESET);
    }
    const was = copyOf(copy.currency);
    // What they had then, added to what they have earned since.
    const b = book(copy.currency);
    for (const kept of copy.balances) {
      const nowHas = b.balances.get(kept.userId);
      if (nowHas) {
        nowHas.points = Math.min(POINTS_LIMITS.points, nowHas.points + kept.points);
        if (!nowHas.name) nowHas.name = kept.name;
        if (!nowHas.login) nowHas.login = kept.login;
      } else b.balances.set(kept.userId, { ...kept, reached: order++ });
    }
    boards.clear();
    balancesChanged();
    try {
      await write(snapshot());
    } catch {
      putBack(copy.currency, was, owner);
      await deps.settings.set(pointsResetArea, { last: copy }).catch(() => undefined);
      return refused(NOT_SAVED);
    }
    tellNow();
    scheduleBoard(true);
    return { ok: true, state: state(), message: `Everyone's ${c.name} are back as they were, with what they earned since.` };
  }

  return {
    state,
    on: () => data().on,
    currency(id) {
      const c = currencyOf(id);
      return c ? currencyView(c) : null;
    },
    balance(userId, currency) {
      if (!data().on || !currencyOf(currency)) return null;
      return book(currency).balances.get(userId)?.points ?? 0;
    },
    take,
    give: (to, currency, amount) => (currencyOf(currency) ? adjust(currency, to, amount) : 0),
    byLogin,
    find: target,
    bookOwner,
    mayReply,

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    onBoard(listener) {
      boardListeners.add(listener);
      return () => void boardListeners.delete(listener);
    },

    heard(event, meta) {
      // A test and the pretend audience are seen and heard, and kept by nobody.
      if (stopped || meta.test || meta.rehearsal === true) return;
      try {
        if (event.type === "chat.command") void command(event).catch((err: unknown) => log.warn("a points command failed", { error: String(err) }));
        else earnFrom(event);
      } catch (err) {
        log.warn("could not count viewer points", { error: err instanceof Error ? err.message : String(err) });
      }
    },

    list({ currency, find, order: sort }) {
      const all = [...book(currency).balances.values()].filter((b) => b.points > 0);
      const ranked = [...all].sort(byMost);
      const places = new Map(ranked.map((b, i) => [b.userId, i + 1]));
      const needle = find.trim().toLowerCase().replace(/^@/, "");
      const found = needle === "" ? ranked : ranked.filter((b) => b.name.toLowerCase().includes(needle) || b.login.includes(needle));
      const byName = (a: KeptBalance, b: KeptBalance): number => (a.name || a.login).localeCompare(b.name || b.login, undefined, { sensitivity: "base" });
      const sorted =
        sort === "fewest"
          ? [...found].reverse()
          : sort === "name"
            ? [...found].sort(byName)
            : sort === "last"
              ? [...found].sort((a, b) => (b.lastHere ?? -1) - (a.lastHere ?? -1))
              : found;
      const rows: PointsRow[] = sorted.slice(0, POINTS_LIMITS.shown).map((b) => ({
        place: places.get(b.userId) ?? 1,
        userId: b.userId,
        login: b.login,
        name: b.name || b.login || b.userId,
        balance: b.points,
        thisStream: thisStream(b),
        lastHere: b.lastHere,
      }));
      return { rows, found: found.length, of: all.length };
    },

    viewer(userId) {
      const d = data();
      return {
        on: d.on,
        balances: d.currencies.map((c) => {
          const kept = book(c.id).balances.get(userId);
          const { place, of } = placeOf(c.id, userId);
          return { currency: c.id, name: c.name, balance: kept?.points ?? 0, place, of, thisStream: kept ? thisStream(kept) : null };
        }),
      };
    },

    async change({ currency, who: other, how, amount }, options) {
      const c = currencyOf(currency);
      if (!c) return refused("That currency has been deleted.");
      if (how === "remove" && (book(currency).balances.get(other.id)?.points ?? 0) < amount) {
        const has = book(currency).balances.get(other.id)?.points ?? 0;
        return refused(`${other.name || other.login} has ${n(has)} ${c.name}, so no more than that can be taken.`);
      }
      const owner = bookOwner();
      const was = copyOf(currency);
      const done = byHand(currency, other, how, amount, null);
      try {
        await write(snapshot());
      } catch {
        // Not kept, so it is put back: pressing again changes it once, not twice (PTS5-8).
        putBack(currency, was, owner);
        return refused(NOT_SAVED);
      }
      if (options?.quiet !== true) done.note();
      tellNow();
      return { ok: true, state: state() };
    },

    async save(change) {
      const d = data();
      return writeSettings({
        ...d,
        ...(change.on !== undefined ? { on: change.on } : {}),
        ...(change.nobodyEarns ? { nobodyEarns: { you: change.nobodyEarns.you, logins: [...new Set(change.nobodyEarns.logins)] } } : {}),
        ...(change.lines ? { lines: change.lines } : {}),
      });
    },

    async saveCurrency(currency) {
      const d = data();
      const at = d.currencies.findIndex((c) => c.id === currency.id);
      if (at === -1) return refused("That currency has been deleted.");
      const name = currency.name.trim();
      if (!name) return refused("A currency needs a name.");
      if (d.currencies.some((c) => c.id !== currency.id && c.name.toLowerCase() === name.toLowerCase()))
        return refused(`There is already a currency called ${name}.`);
      const words = wordsProblem(currency);
      if (words) return refused(words);
      const currencies = d.currencies.map((c, i) => (i === at ? { ...c, name, earn: currency.earn, commands: currency.commands } : c));
      return writeSettings({ ...d, currencies });
    },

    async addCurrency(raw) {
      const d = data();
      const name = raw.trim().slice(0, CURRENCY_NAME_MAX);
      if (!name) return refused("Give the currency a name.");
      if (d.currencies.length >= POINTS_LIMITS.currencies) return refused(`ShowSteward keeps up to ${POINTS_LIMITS.currencies} currencies.`);
      if (d.currencies.some((c) => c.name.toLowerCase() === name.toLowerCase())) return refused(`There is already a currency called ${name}.`);
      const id = currencyIdFromName(name, new Set(d.currencies.map((c) => c.id)));
      if (!currencyIdSchema.safeParse(id).success) return refused("That name can't be used. Try another.");
      const made = newCurrency(id, name, false);
      // Its commands are off to start with, and named after it; one already taken is left for the streamer to rename.
      return writeSettings({ ...d, currencies: [...d.currencies, made] }, `${name} added. It earns nothing until you set it`);
    },

    async removeCurrency(id) {
      const d = data();
      const at = d.currencies.findIndex((c) => c.id === id);
      if (at === -1) return { ok: true, state: state() };
      if (at === 0) return refused("The first currency can't be deleted.");
      const c = d.currencies[at]!;
      const users = [...(deps.gamesIn?.(id) ?? []), ...(deps.pricedIn?.(id) ?? [])];
      if (users.length > 0) return refused(`${c.name} is used by ${users.join(", ")}. Change those to another currency first.`);
      memory?.delete(id);
      return writeSettings({ ...d, currencies: d.currencies.filter((x) => x.id !== id) });
    },

    async reset(currency) {
      const c = currencyOf(currency);
      if (!c) return refused("That currency has been deleted.");
      if (undoing) return refused("Undo is still putting the last reset back. Try again in a moment.");
      const owner = bookOwner();
      const was = copyOf(currency);
      const copyBefore = deps.settings.get(pointsResetArea).last;
      const balances = [...was.values()].filter((b) => b.points > 0).map(({ reached: _, ...b }) => b);
      // The copy is written before anything changes (lesson 7).
      try {
        await deps.settings.set(pointsResetArea, { last: { currency, channel: held.channel, name: c.name, at: now(), balances } });
      } catch {
        return refused("ShowSteward couldn't keep a copy first, so nothing was reset. Try again.");
      }
      // Another channel signed in while the copy was kept: its balances have no copy, so they are left alone.
      if (bookOwner() !== owner) {
        await deps.settings.set(pointsResetArea, { last: copyBefore }).catch(() => undefined);
        return refused("Another Twitch channel signed in just then, so nothing was reset.");
      }
      // Back to 0. Who has had the follow bonus keeps that mark (PTS5-1), so following again still pays nothing.
      const b = book(currency);
      for (const [id, kept] of [...b.balances]) {
        if (kept.followed === true) Object.assign(kept, { points: 0, change: 0, stream: null });
        else b.balances.delete(id);
      }
      boards.clear();
      balancesChanged();
      try {
        await write(snapshot());
      } catch {
        // Not kept: everyone has what they had, and the copy is as it was, so Undo can't add it twice (PTS5-8).
        putBack(currency, was, owner);
        await deps.settings.set(pointsResetArea, { last: copyBefore }).catch(() => undefined);
        return refused(NOT_SAVED);
      }
      tellNow();
      scheduleBoard(true);
      log.info("everyone's points were reset", { currency, viewers: balances.length });
      return { ok: true, state: state(), message: `Everyone's ${c.name} are back to 0. Undo is in Balances until the next reset.` };
    },

    async undoReset() {
      // A second press, or a second window, while one runs adds nothing (PTS5-2).
      if (undoing) return refused("The reset is already being undone.");
      const copy = deps.settings.get(pointsResetArea).last;
      if (!copy) return refused("There is no reset to undo.");
      books();
      if (!mine(copy)) return refused(OTHER_RESET);
      const c = currencyOf(copy.currency);
      if (!c) return refused(`${copy.name} has been deleted since, so the reset can't be undone.`);
      undoing = true;
      try {
        return await undoWith(copy, c);
      } finally {
        undoing = false;
      }
    },

    withBoards,

    short(price, event) {
      if (!data().on) return;
      const c = currencyOf(price.currency);
      const person = personOf(event);
      if (!c || !person || !price.short.trim()) return;
      // Once in a while to each viewer, so pressing a priced command again and again doesn't fill the chat (PTS5-6).
      if (!mayReply(person.id, `short:${c.id}`)) return;
      const balance = book(c.id).balances.get(person.id)?.points ?? 0;
      const text = fillPointsLine(price.short, {
        user: person.displayName || person.login,
        price: n(price.amount),
        currency: c.name,
        balance: n(balance),
      }).trim();
      const replyTo = payloadOf(event).messageId;
      if (text)
        deps
          .say(text, typeof replyTo === "string" ? replyTo : null, price.short)
          .catch((err: unknown) => log.warn("a price line was not sent", { error: String(err) }));
    },

    start() {
      if (started) return;
      started = true;
      stopped = false;
      offs.push(
        deps.settings.subscribe(viewerPointsArea, () => {
          // An import, its undo, or a set-up file replaced the area: read it again.
          if (writing) return;
          memory = null;
          dirty = false;
          cancelSave?.();
          cancelSave = null;
          boards.clear();
          tellNow();
          scheduleBoard(true);
        }),
        deps.settings.subscribe(pointsResetArea, () => tellNow()),
      );
      // Another channel signed in: its balances come out now, and windows are told.
      let told = deps.channel();
      const settle = (): void => {
        const signedIn = deps.channel();
        books();
        if (signedIn === told) return;
        told = signedIn;
        tellNow();
        scheduleBoard(true);
      };
      if (deps.watchChannel) offs.push(deps.watchChannel(settle));
      settle();
      cancelTick = setTimer(() => void tick(), POINTS_TICK_MS);
    },

    flush: () => save().catch(() => undefined),

    async stop() {
      stopped = true;
      started = false;
      cancelTick?.();
      cancelTick = null;
      cancelTell?.();
      cancelTell = null;
      cancelBoard?.();
      cancelBoard = null;
      for (const off of offs.splice(0)) off();
      await save().catch(() => undefined);
    },
  };
}
