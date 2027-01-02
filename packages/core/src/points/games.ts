/**
 * Games with viewer points (S-51, O-28; decision record 60): slots, a heist and a duel, played in chat; and the Coins
 * raffle (decision 68): a pot of new Coins split evenly between winners drawn fairly from everyone who typed !join.
 *
 * - All four are off in a new copy. They run only while live and while viewer points are on; at other times
 *   their commands say nothing.
 * - A bet is taken when someone plays or joins. A heist's bets are kept on disk until it ends, so if ShowSteward
 *   closes halfway everyone gets their bet back, then or when it starts again. A duel takes nothing until it is
 *   accepted and settles at once.
 * - The heist card (O-28) is fed through the Heist card widget's `heist` prop, like the wheel's `spin`. The two
 *   big wins are events on the bus (POINTS_EVENTS) for the big-win alerts, rules and Activity.
 * - Every chat line can be changed; an empty line says nothing. A test and the pretend audience play nothing.
 * - Randomness comes from `random` (0 inclusive to 1 exclusive), so tests can choose the outcome. The raffle's winners
 *   come from the fair draw (`draw`, node:crypto's randomInt), the same as a giveaway's.
 * - A heist, a duel and a raffle belong to the channel they started on. When another channel signs in they are called off
 *   (followChannel): the heist's bets wait on disk until their own channel is signed in again, and nobody else's
 *   balances are touched. A duel and a raffle had taken nothing.
 * - A raffle never runs while a giveaway is open, as both use !join. If ShowSteward closes during one, it ends with no
 *   winners: joining was free, so nobody lost anything.
 * - A rehearsal (D-47) can run a raffle, with pretend viewers and no Coins moved. It ends with the rehearsal
 *   (`endRehearsal`, lesson 139): no winners, nothing said, and no wait left behind for a real one.
 */
import { randomBytes } from "node:crypto";
import {
  DUEL_READY_LINES,
  GAME_WORDS,
  HEIST_CARD_PROP,
  HEIST_CARD_WIDGET,
  HEIST_READY_LINES,
  POINTS_EVENTS,
  GIVEAWAY_ACTIONS,
  RAFFLE_READY_LINES,
  raffleWonLine,
  raffleStartParamsSchema,
  raffleWinnersFor,
  SLOTS_READY_LINES,
  fillPointsLine,
  heistChanceFor,
  slotsChancesProblem,
  HEIST_CARD_DEFAULTS,
  withLive,
  type RaffleStartParams,
  type GamesRaffleParams,
  type RaffleLine,
  type BigHeistPayload,
  type DuelLine,
  type GamesResult,
  type GamesSettings,
  type GamesState,
  type HeistLine,
  type HeistOnStream,
  type PlayerState,
  type SlotsJackpotPayload,
  type SlotsLine,
  type StreamEvent,
} from "@showsteward/protocol";
import { payloadOf, personOf, type DeliveryMeta, type EventBus, type EventPerson, type FollowerCheck } from "../engine/index.js";
import { wordTakenMessage, type CommandWords } from "../commands/index.js";
import { steadyNow, type Clock, type Logger } from "../ports/index.js";
import { unsavedWords, type Settings } from "../settings/index.js";
import { gamesArea, pointsBetsArea, type KeptBet } from "./area.js";
import type { PointsWallet, PointsWho } from "./points.js";
import {
  byWords,
  CRYPTO_DRAW,
  drawPlaces,
  giveawayActorWords,
  PRETEND_NAMES,
  YOU,
  type FairDraw,
  type GiveawayActor,
  type Random,
} from "../giveaways/index.js";
import type { ActionDefinition } from "../engine/index.js";

/** After "The crew goes in", the result comes this much later. */
export const HEIST_SUSPENSE_MS = 3_000;
/** How long the result shows on the card when no Heist card widget says (O-28 "Show the result for"). */
export const HEIST_RESULT_SECONDS = HEIST_CARD_DEFAULTS.resultSeconds;
const MAX_CREW = 500;
const MAX_DUELS = 50;
/** Most who can join one raffle. */
const MAX_RAFFLE = 5_000;
/** A rehearsal's raffle: pretend viewers join this often. */
const PRETEND_JOIN_MS = 1_500;

const USER_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** Every kind of word owner but giveaways: the raffle shares !join and !raffle with them on purpose (decision 68). */
const NOT_GIVEAWAYS = ["command", "rule", "counter", "wheel", "builtin", "points", "game", "quote"] as const;
const LOGIN = /^@?([A-Za-z0-9_]{1,25})$/;
const n = (v: number): string => v.toLocaleString("en-GB");
const newId = (): string => randomBytes(6).toString("hex");

/** What the reels show. The jackpot is three 7s; the others are fruit and things. */
const SYMBOLS = ["🍒", "🍋", "🔔", "⭐", "💎"] as const;
const SEVEN = "7️⃣";

export interface GamesDeps {
  settings: Pick<Settings, "get" | "set" | "subscribe">;
  points: PointsWallet;
  bus: Pick<EventBus, "publish">;
  logger: Logger;
  clock: Clock;
  /** The live stream (its `since`), or null when not live. */
  stream(): number | null;
  /** Says a line in chat from the streamer's account. `rehearsal`: a rehearsal's raffle says it, so it ends with the rehearsal. */
  say(text: string, replyTo: string | null, typed: string, rehearsal: boolean): Promise<void>;
  /** S-10 "Only for" on the Big heist alert: it plays when the crew takes home at least this much. */
  bigHeistOnlyFor(): number;
  /** The longest "Show the result for" of the Heist card widgets in use (seconds), or null when none says. */
  heistResultSeconds(): number | null;
  /** Saves the balances now, so a bet kept on disk and the balance it came out of agree. */
  flush?(): Promise<void>;
  /** Called when the Twitch sign-in changes: a kept bet waiting for its channel goes back once it is signed in. */
  watchChannel?(listener: () => void): () => void;
  /** Every command word in use: a game never answers to a word of the streamer's own command. */
  words?: CommandWords;
  followerCheck?: FollowerCheck;
  /** A giveaway is open: a raffle can't start, as both use !join (decision 68). */
  giveawayOpen?(): boolean;
  /** Never joins a raffle: the channel's own account and bots (GIVEAWAY_KNOWN_BOTS, the bot account, S-62's list). */
  neverJoins?(who: { id: string; login: string }): boolean;
  /** A rehearsal runs (D-47): a raffle started now has pretend viewers and moves no Coins. */
  rehearsing?(): boolean;
  /** An Activity line: "Raffle started by PixelWarden: 2,000 Coins, 17 joined, 4 won 500 each". */
  note?(line: { words: (string | [string])[]; mod?: { login: string; name: string; how: string }; test: boolean }): void;
  /** The raffle's fair draw; tests pass their own. */
  draw?: FairDraw;
  random?: Random;
  setTimer?: (fn: () => void, ms: number) => () => void;
}

export interface Games {
  state(): GamesState;
  subscribe(listener: (state: GamesState) => void): () => void;
  /** The heist card changed: the overlay is sent again. */
  onCard(listener: () => void): () => void;
  heard(event: StreamEvent, meta: DeliveryMeta): void;
  save(settings: GamesSettings): Promise<GamesResult>;
  /** The overlay state with each Heist card widget's `heist` filled. */
  withHeist(state: PlayerState): PlayerState;
  /** The games using this currency, by name ("Slots"), so it can't be deleted from under them. */
  usingCurrency(currency: string): string[];
  /** Gives back bets kept from a heist that never ended (ShowSteward closed halfway). */
  start(): Promise<void>;
  /** Ends a heist that is gathering by giving everyone their bet back, and a raffle with no winners. */
  stop(): Promise<void>;
  /** Starts a Coins raffle (the dashboard, decks, hotkeys, rules, assistants); null is the raffle's own pot or time. */
  raffle(params: GamesRaffleParams, by: GiveawayActor): Promise<GamesResult>;
  /** A Coins raffle is open now. */
  raffleRunning(): boolean;
  /** Coins taken from another channel's balances (a cancelled giveaway's prices): kept on disk, and given back once it is signed in. */
  giveBackLater(owed: readonly KeptBet[]): Promise<void>;
  /**
   * Gives a price back into the balances it was taken from. `channel`: PointsWallet.bookOwner() as it was taken. "now":
   * given; "later": another channel's balances are open, so it is kept on disk until that one is signed in. Never throws.
   */
  refundPrice(paid: { who: PointsWho; currency: string; amount: number; channel: string | null }): "now" | "later";
  /** The rehearsal ended: a raffle it started ends with no winners, and its wait between raffles goes. */
  endRehearsal(): void;
  /** A heist is gathering its crew (S-02's question before using another profile). */
  heistRunning(): boolean;
  /** Calls off a heist that is gathering, giving everyone their bet back (another profile is used, S-02). */
  callOffHeist(): Promise<void>;
  /** Something the state reads changed elsewhere (a giveaway opened or closed): publish again. */
  refresh(): void;
  /** The "raffle.start" rule action. */
  raffleAction: ActionDefinition<RaffleStartParams>;
}

interface Raffle {
  id: string;
  currency: string;
  currencyName: string;
  pot: number;
  endsAt: number;
  by: GiveawayActor;
  /** Newest last. */
  joined: Map<string, PointsWho>;
  /** Started during a rehearsal: pretend viewers join, no Coins move. */
  pretend: boolean;
  cancel: () => void;
  /** The channel it started on (PointsWallet.bookOwner): only its viewers' balances may win. */
  channel: string | null;
}

interface Member {
  who: PointsWho;
  bet: number;
}

interface Heist {
  id: string;
  currency: string;
  currencyName: string;
  starter: PointsWho;
  startedAt: number;
  endsAt: number;
  /** Newest first. */
  crew: Member[];
  result: { gotAway: (Member & { won: number })[]; caught: Member[]; showUntil: number } | null;
  /** "The crew goes in" has been said: nobody joins after it (PTS5-12). */
  goneIn: boolean;
  cancel: (() => void) | null;
  /** The channel whose balances the bets came out of (PointsWallet.bookOwner), kept with each bet. */
  channel: string | null;
}

interface Duel {
  id: string;
  from: PointsWho;
  to: PointsWho;
  amount: number;
  currency: string;
  until: number;
  cancel: () => void;
  /** The channel it was made on (PointsWallet.bookOwner). */
  channel: string | null;
}

/** "alexplays, mossy_owl and Rookwood". */
export function namesInWords(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** "45 seconds", "1 minute", "9 minutes". */
export function waitWords(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds < 60) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

export type SlotsOutcome = "jackpot" | "three" | "two" | "lost";

/** One spin, from a number from 0 to 1: the jackpot first, then three the same, then two. */
export function slotsOutcome(s: Pick<GamesSettings["slots"], "jackpot" | "three" | "two">, r: number): SlotsOutcome {
  const jackpot = 1 / s.jackpot.oneIn;
  const three = jackpot + 1 / s.three.oneIn;
  const two = three + 1 / s.two.oneIn;
  return r < jackpot ? "jackpot" : r < three ? "three" : r < two ? "two" : "lost";
}

/** What the reels show for an outcome. Three the same is never three 7s; nothing won never shows two the same. */
export function slotsReels(outcome: SlotsOutcome, random: Random): string {
  const pick = (from: readonly string[]): string => from[Math.min(from.length - 1, Math.floor(random({ reel: from }) * from.length))]!;
  if (outcome === "jackpot") return `${SEVEN} ${SEVEN} ${SEVEN}`;
  if (outcome === "three") {
    const s = pick(SYMBOLS);
    return `${s} ${s} ${s}`;
  }
  const all = [...SYMBOLS, SEVEN];
  if (outcome === "two") {
    const same = pick(all);
    const other = pick(all.filter((x) => x !== same));
    const at = Number(pick(["0", "1", "2"]));
    const reels = [same, same, same];
    reels[at] = other;
    return reels.join(" ");
  }
  const first = pick(all);
  const second = pick(all.filter((x) => x !== first));
  const third = pick(all.filter((x) => x !== first && x !== second));
  return `${first} ${second} ${third}`;
}

export function createGames(deps: GamesDeps): Games {
  const log = deps.logger.child("games");
  const random: Random = deps.random ?? Math.random;
  const setTimer =
    deps.setTimer ??
    ((fn: () => void, ms: number) => {
      const t = setTimeout(fn, ms);
      t.unref?.();
      return () => clearTimeout(t);
    });
  const now = (): number => deps.clock.now().getTime();
  const steady = steadyNow(deps.clock);
  const listeners = new Set<(state: GamesState) => void>();
  const cardListeners = new Set<() => void>();
  const lastSpin = new Map<string, number>();
  const lastDuel = new Map<string, number>();
  const duels: Duel[] = [];
  let heist: Heist | null = null;
  let nextHeistAt: number | null = null;
  let raffle: Raffle | null = null;
  let nextRaffleAt: number | null = null;
  /** The wait between raffles came from a rehearsal's raffle: it goes when the rehearsal ends. */
  let pretendWait = false;
  const draw = deps.draw ?? CRYPTO_DRAW;
  let stopped = false;
  const offs: (() => void)[] = [];

  const settings = (): GamesSettings => deps.settings.get(gamesArea);
  const playing = (): boolean => !stopped && deps.points.on() && deps.stream() !== null;

  function state(): GamesState {
    return {
      settings: settings(),
      pointsOn: deps.points.on(),
      live: deps.stream() !== null,
      rehearsing: deps.rehearsing?.() === true,
      heist: heist
        ? { phase: heist.result ? "result" : "gathering", crew: heist.crew.length, endsAt: heist.result ? heist.result.showUntil : heist.endsAt }
        : null,
      nextHeistAt: nextHeistAt !== null && nextHeistAt > now() ? nextHeistAt : null,
      duels: duels.length,
      raffle: raffle
        ? { pot: raffle.pot, endsAt: raffle.endsAt, joined: raffle.joined.size, by: raffleBy(raffle.by).slice(0, 64), pretend: raffle.pretend }
        : null,
      nextRaffleAt: nextRaffleAt !== null && nextRaffleAt > now() ? nextRaffleAt : null,
      giveawayOpen: deps.giveawayOpen?.() ?? false,
      bigHeist: Math.max(0, Math.round(deps.bigHeistOnlyFor())),
    };
  }
  function tell(): void {
    const s = state();
    for (const l of [...listeners]) {
      try {
        l(s);
      } catch (err) {
        log.warn("a games listener failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }
  }
  function cardChanged(): void {
    for (const l of [...cardListeners]) l();
    tell();
  }

  /**
   * Says a game's line. `to` is given for a line that costs the viewer nothing (too soon, outside the limits, not
   * enough): it goes to each viewer at most once in a while, and the rest are dropped (PTS5-6).
   * `pretend`: a rehearsal's raffle. Everything else here was asked for by a real viewer (`heard`), whatever has started since.
   */
  function say(text: string, values: Record<string, string>, replyTo: string | null, to?: { id: string; kind: string }, pretend = false): void {
    if (to && !deps.points.mayReply(to.id, `games:${to.kind}`)) return;
    const line = fillPointsLine(text, values).trim();
    if (!line) return;
    deps.say(line.slice(0, 500), replyTo, text, pretend).catch((err: unknown) => log.warn("a game line was not sent", { error: String(err) }));
  }
  const slotsLine = (key: SlotsLine): string => settings().slots.lines[key] ?? SLOTS_READY_LINES[key];
  const heistLine = (key: HeistLine): string => settings().heist.lines[key] ?? HEIST_READY_LINES[settings().heist.set][key];
  const duelLine = (key: DuelLine): string => settings().duel.lines[key] ?? DUEL_READY_LINES[key];
  const raffleLine = (key: RaffleLine): string => settings().raffle.lines[key] ?? RAFFLE_READY_LINES[settings().raffle.set][key];
  /** "you", "PixelWarden", "a rule": who started a raffle, for the dashboard. */
  const raffleBy = (by: GiveawayActor): string => (by.kind === "mod" ? by.name : byWords(by));

  const whoOf = (p: EventPerson): PointsWho => ({ id: p.id, login: p.login, name: p.displayName || p.login });
  const ref = (w: PointsWho): { id: string; login: string; displayName: string } => ({
    id: w.id,
    login: (w.login || w.id).slice(0, 64),
    displayName: (w.name || w.login || w.id).slice(0, 64),
  });

  /** The first whole number in what they typed ("!slots 100", "!heist all" is not a number). */
  function amountIn(args: readonly string[]): number | null {
    for (const a of args.slice(0, 3)) {
      const digits = a.replace(/,/g, "");
      if (/^\d{1,13}$/.test(digits)) return Number(digits);
    }
    return null;
  }

  async function mayStartHeist(person: EventPerson): Promise<boolean> {
    const who = settings().heist.who;
    const roles = person.roles ?? [];
    if (who === "everyone" || roles.includes("broadcaster") || roles.includes("moderator")) return true;
    if (who === "subscribers") return roles.includes("subscriber") || roles.includes("vip");
    if (roles.includes("subscriber") || roles.includes("vip")) return true;
    if (person.isFollower !== undefined) return person.isFollower;
    try {
      return (await deps.followerCheck?.(person.id)) === true;
    } catch {
      return false;
    }
  }

  // ---------------------------------------------------------------- bets kept on disk

  /** Bets kept from a heist that never ended, and a cancelled giveaway's prices, waiting for their channel to be signed in again (giveBackKept). */
  let waiting: KeptBet[] = [];

  const betsOf = (h: Heist): KeptBet[] =>
    h.crew.map((m) => ({
      game: "heist",
      id: h.id,
      userId: m.who.id,
      login: m.who.login,
      name: m.who.name,
      currency: h.currency,
      amount: m.bet,
      at: h.startedAt,
      channel: h.channel,
    }));

  async function keepBets(): Promise<void> {
    const bets = heist && !heist.result ? betsOf(heist) : [];
    try {
      await deps.settings.set(pointsBetsArea, { bets: [...waiting, ...bets] });
    } catch (err) {
      log.warn("the heist's bets could not be kept on disk", { error: err instanceof Error ? err.message : String(err) });
    }
  }

  /**
   * Gives back the bets kept from a heist that never ended, each into the balances of the channel it was taken from
   * (a bet kept before bets named their channel goes into the balances there are). One whose channel isn't the one
   * whose balances are open now waits for it: this runs at start and whenever the Twitch sign-in changes.
   */
  async function giveBackKept(): Promise<void> {
    if (waiting.length === 0) return;
    const owner = deps.points.bookOwner();
    const due = waiting.filter((b) => b.channel === null || b.channel === owner);
    if (due.length === 0) return;
    // Taken off the list before anything waits, so a second call never gives the same bet twice.
    waiting = waiting.filter((b) => !due.includes(b));
    for (const b of due) {
      if (deps.points.currency(b.currency)) deps.points.give({ id: b.userId, login: b.login, name: b.name }, b.currency, b.amount);
    }
    log.info("bets from a heist that didn't end were given back", { bets: due.length, waiting: waiting.length });
    // Saved first: cleared before, a crash within the save's delay lost both the bets and the balances (PTS5-7).
    await deps.flush?.();
    await keepBets();
  }

  async function giveBackLater(owed: readonly KeptBet[]): Promise<void> {
    waiting.push(...owed);
    await keepBets();
    await giveBackKept();
  }

  /**
   * Another channel's balances are open: what started on the one before is called off, as `give` and `take` no longer
   * reach it. A heist's bets go to `waiting`, in the same turn, for giveBackKept. Asked when the sign-in changes, and
   * again before every command and every pay-out, so no order of the two can pay the wrong channel.
   */
  function followChannel(): void {
    const owner = deps.points.bookOwner();
    // Balances that were nobody's yet became this channel's (lesson 219), and what started on them with them.
    for (const mine of [heist, raffle, ...duels]) if (mine) mine.channel ??= owner;
    const moved = duels.filter((d) => d.channel !== owner);
    for (const d of moved) {
      d.cancel();
      duels.splice(duels.indexOf(d), 1);
    }
    const r = raffle;
    const raffleMoved = r !== null && !r.pretend && r.channel !== owner;
    if (r && raffleMoved) {
      r.cancel();
      raffle = null;
      raffleNote(r, `Raffle started by ${raffleStarter(r.by)}: ${n(r.pot)} ${r.currencyName}, ended with no winners: another Twitch channel was signed in`);
    }
    const h = heist;
    if (h && !h.result && h.channel !== owner) {
      h.cancel?.();
      waiting.push(...betsOf(h));
      heist = null;
      log.info("a heist was called off, as another channel was signed in; its bets wait for their own", { bets: h.crew.length });
      cardChanged();
      void keepBets();
    } else if (moved.length > 0 || raffleMoved) tell();
  }

  // ---------------------------------------------------------------- slots

  function slots(person: EventPerson, args: readonly string[], replyTo: string | null): void {
    const s = settings().slots;
    if (!s.on) return;
    const currency = deps.points.currency(s.currency);
    if (!currency) return;
    const me = whoOf(person);
    const base = { user: me.name, currency: currency.name, min: n(s.bets.min), max: n(s.bets.max) };
    const last = lastSpin.get(me.id);
    const t = steady();
    if (last !== undefined && t - last < s.waitSeconds * 1000)
      return say(slotsLine("tooSoon"), { ...base, wait: waitWords(s.waitSeconds * 1000 - (t - last)) }, replyTo, { id: me.id, kind: "slots:tooSoon" });
    const bet = amountIn(args);
    if (bet === null || bet < s.bets.min || bet > s.bets.max) return say(slotsLine("limits"), base, replyTo, { id: me.id, kind: "slots:limits" });
    const taken = deps.points.take(me, s.currency, bet);
    if (!taken.ok) return say(slotsLine("short"), { ...base, balance: n(taken.balance), points: n(bet) }, replyTo, { id: me.id, kind: "slots:short" });
    lastSpin.set(me.id, t);
    const outcome = slotsOutcome(s, random({ slots: s }));
    const reels = slotsReels(outcome, random);
    const won = outcome === "lost" ? 0 : bet * s[outcome].pays;
    if (won > 0) deps.points.give(me, s.currency, won);
    say(slotsLine(outcome), { ...base, reels, won: n(won), points: n(bet) }, replyTo);
    if (outcome === "jackpot") {
      const payload: SlotsJackpotPayload = { user: ref(me), won, bet, currency: currency.name.slice(0, 30) };
      const published = deps.bus.publish({ type: POINTS_EVENTS.slotsJackpot, source: "showsteward", payload });
      if (!published.ok) log.warn("the jackpot could not be published", { error: published.error });
    }
  }

  // ---------------------------------------------------------------- heist

  function heistValue(): HeistOnStream {
    if (!heist) return null;
    if (heist.result) {
      return {
        phase: "result",
        id: heist.id,
        currency: heist.currencyName,
        gotAway: heist.result.gotAway.slice(0, MAX_CREW).map((m) => ({ user: ref(m.who), bet: m.bet, won: m.won })),
        caught: heist.result.caught.slice(0, MAX_CREW).map((m) => ({ user: ref(m.who), bet: m.bet })),
        showUntil: heist.result.showUntil,
      };
    }
    return {
      phase: "gathering",
      id: heist.id,
      currency: heist.currencyName,
      startedAt: heist.startedAt,
      endsAt: heist.endsAt,
      crew: heist.crew.slice(0, MAX_CREW).map((m) => ({ user: ref(m.who), bet: m.bet })),
      joinLine: `!${GAME_WORDS.heist} ${settings().heist.bets.min}`.slice(0, 60),
    };
  }

  async function heistCommand(person: EventPerson, args: readonly string[], replyTo: string | null): Promise<void> {
    const s = settings().heist;
    if (!s.on) return;
    const currency = deps.points.currency(s.currency);
    if (!currency) return;
    const me = whoOf(person);
    const base = { user: me.name, currency: currency.name, min: n(s.bets.min), max: n(s.bets.max) };
    if (heist?.result) return; // The result is showing: the next can start once it has gone.
    if (heist?.goneIn) return; // The crew has gone in: too late to join (PTS5-12).
    if (heist && heist.crew.some((m) => m.who.id === me.id)) return;
    if (!heist) {
      if (nextHeistAt !== null && nextHeistAt > now())
        return say(heistLine("tooSoon"), { ...base, wait: waitWords(nextHeistAt - now()) }, replyTo, { id: me.id, kind: "heist:tooSoon" });
      if (!(await mayStartHeist(person))) return;
      // Still on, still live, nobody else started one while Twitch was asked (lesson 18).
      if (!playing() || heist || !settings().heist.on) return;
    }
    const bet = amountIn(args);
    if (bet === null || bet < s.bets.min || bet > s.bets.max) return say(heistLine("limits"), base, replyTo, { id: me.id, kind: "heist:limits" });
    if (heist && (heist.crew.length >= MAX_CREW || heist.goneIn)) return;
    const taken = deps.points.take(me, s.currency, bet);
    if (!taken.ok) return say(heistLine("short"), { ...base, balance: n(taken.balance), points: n(bet) }, replyTo, { id: me.id, kind: "heist:short" });
    if (!heist) {
      const startedAt = now();
      const id = newId();
      heist = {
        id,
        currency: s.currency,
        currencyName: currency.name.slice(0, 30),
        starter: me,
        startedAt,
        endsAt: startedAt + s.gatherSeconds * 1000,
        crew: [{ who: me, bet }],
        result: null,
        goneIn: false,
        cancel: null,
        channel: deps.points.bookOwner(),
      };
      heist.cancel = setTimer(() => goIn(id), s.gatherSeconds * 1000);
      say(heistLine("start"), { ...base, points: n(bet), seconds: n(s.gatherSeconds) }, replyTo);
      log.info("a heist started");
    } else {
      heist.crew.unshift({ who: me, bet });
      say(heistLine("join"), { ...base, points: n(bet) }, replyTo);
    }
    cardChanged();
    // The bet is kept first: if ShowSteward stops before the balance is saved, it is given back.
    await keepBets();
    await deps.flush?.();
  }

  function goIn(id: string): void {
    followChannel();
    if (!heist || heist.id !== id || heist.result || stopped) return;
    heist.goneIn = true;
    say(heistLine("goIn"), { crew: n(heist.crew.length), currency: heist.currencyName }, null);
    heist.cancel = setTimer(() => void settle(id), HEIST_SUSPENSE_MS);
  }

  async function settle(id: string): Promise<void> {
    followChannel();
    const h = heist;
    if (!h || h.id !== id || h.result || stopped) return;
    const s = settings().heist;
    const chance = heistChanceFor(s.chances, h.crew.length);
    const gotAway: (Member & { won: number })[] = [];
    const caught: Member[] = [];
    // The crew in the order they joined.
    for (const m of [...h.crew].reverse()) {
      if (random({ heist: m.who.name }) < chance) gotAway.push({ ...m, won: m.bet * s.pays });
      else caught.push(m);
    }
    for (const m of gotAway) deps.points.give(m.who, h.currency, m.won);
    const won = gotAway.reduce((sum, m) => sum + m.won, 0);
    const seconds = deps.heistResultSeconds() ?? HEIST_RESULT_SECONDS;
    h.result = { gotAway, caught, showUntil: now() + seconds * 1000 };
    nextHeistAt = now() + s.waitMinutes * 60_000;
    const values = {
      winners: namesInWords(gotAway.map((m) => `${m.who.name} (${n(m.won)})`)),
      caught: namesInWords(caught.map((m) => m.who.name)),
      won: n(won),
      currency: h.currencyName,
      crew: n(h.crew.length),
    };
    say(heistLine(caught.length === 0 ? "allAway" : gotAway.length === 0 ? "allCaught" : "result"), values, null);
    log.info("a heist ended", { crew: h.crew.length, away: gotAway.length });
    cardChanged();
    // The winnings are saved before the kept bets go.
    await deps.flush?.();
    await keepBets();
    h.cancel = setTimer(() => {
      if (heist !== h) return;
      heist = null;
      cardChanged();
      // The big-win alert plays after the card's result (S-10 "Only for").
      const onlyFor = deps.bigHeistOnlyFor();
      if (gotAway.length > 0 && won >= onlyFor) {
        const payload: BigHeistPayload = {
          user: ref(h.starter),
          won,
          currency: h.currencyName,
          crew: gotAway.length,
          winners: namesInWords(gotAway.map((m) => m.who.name)).slice(0, 500),
          winnerNames: gotAway.slice(0, 500).map((m) => m.who.name.slice(0, 64)),
        };
        const published = deps.bus.publish({ type: POINTS_EVENTS.bigHeist, source: "showsteward", payload });
        if (!published.ok) log.warn("the big heist could not be published", { error: published.error });
      }
    }, seconds * 1000);
  }

  /** Everyone in a heist that hasn't ended gets their bet back: at once, or once its channel is signed in again. */
  async function giveBack(): Promise<void> {
    followChannel();
    const h = heist;
    if (!h) return keepBets();
    if (h.result) return;
    h.cancel?.();
    for (const m of h.crew) deps.points.give(m.who, h.currency, m.bet);
    heist = null;
    log.info("a heist was called off and the bets given back", { crew: h.crew.length });
    // The given-back balances are saved before the kept bets go (PTS5-7).
    await deps.flush?.();
    await keepBets();
  }

  // ---------------------------------------------------------------- duel

  async function duel(person: EventPerson, args: readonly string[], replyTo: string | null): Promise<void> {
    const s = settings().duel;
    if (!s.on) return;
    const currency = deps.points.currency(s.currency);
    if (!currency) return;
    const me = whoOf(person);
    const base = { user: me.name, currency: currency.name, min: n(s.bets.min), max: n(s.bets.max) };
    const t = steady();
    const last = lastDuel.get(me.id);
    if (last !== undefined && t - last < s.waitSeconds * 1000)
      return say(duelLine("tooSoon"), { ...base, wait: waitWords(s.waitSeconds * 1000 - (t - last)) }, replyTo, { id: me.id, kind: "duel:tooSoon" });
    if (duels.some((d) => d.from.id === me.id)) return;
    const named = args.map((a) => LOGIN.exec(a)?.[1]).find((a) => a !== undefined && !/^\d+$/.test(a));
    const bet = amountIn(args);
    if (bet === null || bet < s.bets.min || bet > s.bets.max) return say(duelLine("limits"), base, replyTo, { id: me.id, kind: "duel:limits" });
    if (!named) return;
    // Twitch says who the login is now: somebody with no points yet, and never the old owner of a renamed login.
    const other = await deps.points.find(named);
    // Still on, still live, and no challenge of theirs made while Twitch was asked (lesson 18).
    if (!playing() || !settings().duel.on || settings().duel.currency !== s.currency || !deps.points.currency(s.currency)) return;
    if (duels.some((d) => d.from.id === me.id)) return;
    const again = lastDuel.get(me.id);
    if (again !== undefined && again !== last) return;
    if (!other || other.id === me.id) {
      if (!other) say(duelLine("targetShort"), { ...base, target: named, points: n(bet) }, replyTo, { id: me.id, kind: "duel:targetShort" });
      return;
    }
    const mine = deps.points.balance(me.id, s.currency) ?? 0;
    if (mine < bet) return say(duelLine("short"), { ...base, balance: n(mine), points: n(bet) }, replyTo, { id: me.id, kind: "duel:short" });
    if ((deps.points.balance(other.id, s.currency) ?? 0) < bet)
      return say(duelLine("targetShort"), { ...base, target: other.name, points: n(bet) }, replyTo, { id: me.id, kind: "duel:targetShort" });
    if (duels.length >= MAX_DUELS) return;
    lastDuel.set(me.id, t);
    const id = newId();
    const until = now() + s.acceptSeconds * 1000;
    const cancel = setTimer(() => {
      const at = duels.findIndex((d) => d.id === id);
      if (at === -1) return;
      const [d] = duels.splice(at, 1);
      if (d) say(duelLine("noAnswer"), { user: d.from.name, target: d.to.name, currency: currency.name }, null);
      tell();
    }, s.acceptSeconds * 1000);
    duels.push({ id, from: me, to: other, amount: bet, currency: s.currency, until, cancel, channel: deps.points.bookOwner() });
    say(duelLine("challenge"), { ...base, target: other.name, points: n(bet), seconds: n(s.acceptSeconds) }, replyTo);
    tell();
  }

  function accept(person: EventPerson, replyTo: string | null): void {
    const at = duels.findIndex((d) => d.to.id === person.id);
    if (at === -1) return;
    const [d] = duels.splice(at, 1);
    if (!d) return;
    d.cancel();
    tell();
    const currency = deps.points.currency(d.currency);
    if (!currency) return;
    const to: PointsWho = { ...d.to, ...whoOf(person) };
    const values = { user: d.from.name, target: to.name, points: n(d.amount), currency: currency.name };
    // Both still have it: taken from both, or from neither.
    const fromTaken = deps.points.take(d.from, d.currency, d.amount);
    if (!fromTaken.ok) return say(duelLine("short"), { ...values, user: d.from.name, balance: n(fromTaken.balance) }, replyTo);
    const toTaken = deps.points.take(to, d.currency, d.amount);
    if (!toTaken.ok) {
      deps.points.give(d.from, d.currency, d.amount);
      return say(duelLine("short"), { ...values, user: to.name, balance: n(toTaken.balance) }, replyTo);
    }
    const challengerWins = random({ duel: { from: d.from.name, to: to.name } }) < 0.5;
    const winner = challengerWins ? d.from : to;
    const loser = challengerWins ? to : d.from;
    deps.points.give(winner, d.currency, d.amount * 2);
    say(duelLine("won"), { ...values, winner: winner.name, loser: loser.name, won: n(d.amount * 2) }, replyTo);
  }

  // ---------------------------------------------------------------- the Coins raffle (decision 68)

  const RAFFLE_JOIN = `!${GAME_WORDS.join}`;
  /** Who started it, for Activity: "you", "PixelWarden", "PixelWarden (mod view)", "a rule". */
  const raffleStarter = (by: GiveawayActor): string =>
    by.kind === "mod" ? (by.via === "modview" ? `${by.name} (mod view)` : by.name) : by.kind === "you" ? "you" : giveawayActorWords(by);
  const raffleNote = (r: Raffle, words: string): void =>
    deps.note?.({
      words: [words],
      ...(r.by.kind === "mod" ? { mod: { login: r.by.login, name: r.by.name, how: r.by.via === "modview" ? "mod view" : "!raffle" } } : {}),
      test: r.pretend,
    });

  /** Why a raffle can't start now, or null; with the line to say back when it came from chat and has one. */
  function raffleProblem(): { reason: string; line?: { key: RaffleLine; values: Record<string, string> } } | null {
    const s = settings().raffle;
    if (stopped) return { reason: "ShowSteward is closing." };
    if (!s.on) return { reason: "The Coins raffle is switched off. Switch it on in Games." };
    if (!deps.points.on()) return { reason: "Viewer points are off. Switch them on to run a raffle." };
    // A rehearsal is the one time a raffle runs offline: with pretend viewers, moving no Coins (S-51).
    if (deps.stream() === null && deps.rehearsing?.() !== true) return { reason: "A raffle runs only while you're live." };
    if (!deps.points.currency(s.currency)) return { reason: "The raffle's currency has been deleted. Choose another in Games." };
    // Both use !join: one at a time (decision 68).
    if (deps.giveawayOpen?.()) return { reason: "A giveaway is open. Start the raffle once it's done.", line: { key: "giveawayOpen", values: {} } };
    if (raffle) return { reason: "A raffle is already running." };
    if (nextRaffleAt !== null && nextRaffleAt > now()) {
      const wait = waitWords(nextRaffleAt - now());
      return { reason: `The next raffle can start in ${wait}.`, line: { key: "tooSoon", values: { wait } } };
    }
    return null;
  }

  function startRaffle(params: GamesRaffleParams, by: GiveawayActor, chat: { who: PointsWho; replyTo: string | null } | null): GamesResult {
    const problem = raffleProblem();
    const user = chat?.who.name ?? raffleBy(by);
    if (problem) {
      if (problem.line && chat)
        say(raffleLine(problem.line.key), { user, ...problem.line.values }, chat.replyTo, { id: chat.who.id, kind: `raffle:${problem.line.key}` });
      return refused(problem.reason);
    }
    const s = settings().raffle;
    const currency = deps.points.currency(s.currency);
    if (!currency) return refused("The raffle's currency has been deleted. Choose another in Games.");
    // Up to the largest pot (S-51 "Largest pot"), whatever !raffle or a button asked for.
    const pot = Math.max(1, Math.min(params.pot ?? s.pot, s.maxPot));
    const seconds = Math.max(5, Math.min(600, params.seconds ?? s.seconds));
    const id = newId();
    const r: Raffle = {
      id,
      currency: s.currency,
      currencyName: currency.name.slice(0, 30),
      pot,
      endsAt: now() + seconds * 1000,
      by,
      joined: new Map(),
      pretend: deps.rehearsing?.() === true,
      cancel: () => undefined,
      channel: deps.points.bookOwner(),
    };
    raffle = r;
    const stopEnd = setTimer(() => void endRaffle(id).catch((err: unknown) => log.warn("a raffle didn't end well", { error: String(err) })), seconds * 1000);
    let stopPretend = (): void => undefined;
    if (r.pretend) {
      // A rehearsal: the pretend audience joins, a few seconds apart (D-47).
      let next = 0;
      const tick = (): void => {
        if (raffle !== r || next >= PRETEND_NAMES.length) return;
        const name = PRETEND_NAMES[next]!;
        const id = `rehearsal-${900 + next++}`;
        r.joined.set(id, { id, login: name.toLowerCase(), name });
        tell();
        stopPretend = setTimer(tick, PRETEND_JOIN_MS);
      };
      stopPretend = setTimer(tick, PRETEND_JOIN_MS);
    }
    r.cancel = () => {
      stopEnd();
      stopPretend();
    };
    say(
      raffleLine("start"),
      { user, pot: n(pot), currency: r.currencyName, word: RAFFLE_JOIN, seconds: n(seconds) },
      chat?.replyTo ?? null,
      undefined,
      r.pretend,
    );
    log.info("a raffle started", { pot, seconds });
    tell();
    return { ok: true, state: state(), message: `A raffle for ${n(pot)} ${r.currencyName} is open for ${n(seconds)} seconds.` };
  }

  /** `!join` while a raffle runs: free, once each; the streamer and bots never join. */
  function joinRaffle(person: EventPerson): void {
    const r = raffle;
    if (!r || r.pretend || now() >= r.endsAt || r.joined.size >= MAX_RAFFLE || r.joined.has(person.id)) return;
    if ((person.roles ?? []).includes("broadcaster") || deps.neverJoins?.({ id: person.id, login: person.login })) return;
    r.joined.set(person.id, whoOf(person));
    tell();
  }

  /** `!raffle [pot] [seconds]`: mods (or only the streamer, S-51 "Who can start one from chat"). */
  function raffleCommand(person: EventPerson, args: readonly string[], replyTo: string | null): void {
    const s = settings().raffle;
    if (!s.on || raffle) return;
    const roles = person.roles ?? [];
    const streamer = roles.includes("broadcaster");
    if (!streamer && !(s.who === "mods" && roles.includes("moderator"))) return;
    const numbers = args
      .slice(0, 3)
      .map((a) => a.replace(/,/g, ""))
      .filter((a) => /^\d{1,13}$/.test(a))
      .map(Number);
    const pot = numbers[0] !== undefined && numbers[0] >= 1 ? numbers[0] : null;
    const seconds = numbers[1] ?? null;
    const by: GiveawayActor = streamer
      ? YOU
      : { kind: "mod", login: person.login.slice(0, 25), name: (person.displayName || person.login).slice(0, 64), via: "chat" };
    startRaffle({ pot, seconds }, by, { who: whoOf(person), replyTo });
  }

  /** Time is up: the winners come from the fair draw and the pot is split evenly, rounded down. New Coins, from nobody. */
  async function endRaffle(id: string): Promise<void> {
    followChannel();
    const r = raffle;
    if (!r || r.id !== id) return;
    r.cancel();
    raffle = null;
    const s = settings().raffle;
    nextRaffleAt = now() + s.waitMinutes * 60_000;
    pretendWait = r.pretend;
    const joined = [...r.joined.values()];
    const head = `Raffle started by ${raffleStarter(r.by)}: ${n(r.pot)} ${r.currencyName}`;
    if (stopped || !deps.points.on() || !deps.points.currency(r.currency)) {
      raffleNote(r, `${head}, ended with no winners: ${stopped ? "ShowSteward closed" : "viewer points were switched off"}`);
      tell();
      return;
    }
    // Never more winners than Coins in the pot, so each gets at least 1.
    const count = Math.min(raffleWinnersFor(s.winners, joined.length), r.pot);
    if (count === 0) {
      say(raffleLine("nobody"), { pot: n(r.pot), currency: r.currencyName }, null, undefined, r.pretend);
      raffleNote(r, `${head}, nobody joined`);
      tell();
      return;
    }
    const winners = drawPlaces(draw, joined.length, count, joined).map((i) => joined[i]!);
    const each = Math.floor(r.pot / count);
    if (!r.pretend) {
      for (const w of winners) deps.points.give(w, r.currency, each);
      await deps.flush?.();
    }
    say(
      raffleWonLine(raffleLine("winners"), count),
      { winners: namesInWords(winners.map((w) => w.name)), each: n(each), currency: r.currencyName, pot: n(r.pot), joined: n(joined.length) },
      null,
      undefined,
      r.pretend,
    );
    raffleNote(r, `${head}, ${n(joined.length)} joined, ${n(count)} won ${n(each)}${count === 1 ? "" : " each"}`);
    log.info("a raffle ended", { joined: joined.length, winners: count });
    tell();
  }

  const raffleAction: ActionDefinition<RaffleStartParams> = {
    name: GIVEAWAY_ACTIONS.raffle,
    label: "Start a Coins raffle",
    outsideEffects: true,
    parse(params) {
      const parsed = raffleStartParamsSchema.safeParse(params);
      if (!parsed.success) throw new Error("The pot is a whole number of Coins, and the time 5 to 600 seconds.");
      return parsed.data;
    },
    problem: () => (settings().raffle.on ? null : "The Coins raffle is switched off. Switch it on in Games."),
    run(params, ctx) {
      if (ctx.test) {
        const s = settings().raffle;
        return ctx.note(`Test run: would start a Coins raffle for ${n(Math.min(params.pot ?? s.pot, s.maxPot))}.`);
      }
      const result = startRaffle({ pot: params.pot ?? null, seconds: params.seconds ?? null }, { kind: "rule" }, null);
      if (!result.ok) throw new Error(result.reason);
      ctx.note(result.message ?? "The raffle started.");
    },
  };

  // ---------------------------------------------------------------- answers

  function refused(reason: string): GamesResult {
    return { ok: false, state: state(), reason };
  }

  function settingsProblem(next: GamesSettings): string | null {
    const names = { slots: "Slots", heist: "Heist", duel: "Duel" } as const;
    for (const game of ["slots", "heist", "duel"] as const) {
      const g = next[game];
      if (g.bets.min > g.bets.max) return `${names[game]}: the smallest bet is more than the largest.`;
      if (!deps.points.currency(g.currency)) return `${names[game]}: that currency has been deleted. Choose another.`;
    }
    for (const game of ["slots", "heist", "duel"] as const) {
      if (!next[game].on) continue;
      const words = game === "duel" ? [GAME_WORDS.duel, GAME_WORDS.accept] : [GAME_WORDS[game]];
      const taken = deps.words?.taken(words, { except: { kind: "game", id: game } });
      if (taken) return `${names[game]}: ${wordTakenMessage(taken)} Rename or switch that off first.`;
    }
    const r = next.raffle;
    if (!deps.points.currency(r.currency)) return "Raffle: that currency has been deleted. Choose another.";
    if (r.pot > r.maxPot) return "Raffle: the pot is more than the largest pot.";
    if (r.winners.min > r.winners.max) return 'Raffle: "at least" is more than "at most".';
    if (r.on) {
      // !join and !raffle are kept for giveaways and the raffle together (decision 68): only the others count here.
      const taken = deps.words?.taken([GAME_WORDS.raffle, GAME_WORDS.join], { except: { kind: "game", id: "raffle" }, kinds: NOT_GIVEAWAYS });
      if (taken) return `Raffle: ${wordTakenMessage(taken)} Rename or switch that off first.`;
    }
    return slotsChancesProblem(next.slots);
  }

  return {
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    onCard(listener) {
      cardListeners.add(listener);
      return () => void cardListeners.delete(listener);
    },

    heard(event, meta) {
      if (meta.test || meta.rehearsal === true || event.type !== "chat.command" || !playing()) return;
      const p = payloadOf(event);
      const person = personOf(event);
      if (typeof p.command !== "string" || !person || !USER_ID.test(person.id)) return;
      const owner = deps.words?.owner(p.command.toLowerCase());
      if (owner && owner.kind !== "game") return;
      const args = Array.isArray(p.args) ? p.args.filter((a): a is string => typeof a === "string") : [];
      const replyTo = typeof p.messageId === "string" ? p.messageId : null;
      try {
        followChannel();
        switch (p.command.toLowerCase()) {
          case GAME_WORDS.slots:
            return slots(person, args, replyTo);
          case GAME_WORDS.heist:
            void heistCommand(person, args, replyTo).catch((err: unknown) => log.warn("a heist command failed", { error: String(err) }));
            return;
          case GAME_WORDS.duel:
            void duel(person, args, replyTo).catch((err: unknown) => log.warn("a duel command failed", { error: String(err) }));
            return;
          case GAME_WORDS.accept:
            return accept(person, replyTo);
          case GAME_WORDS.raffle:
            return raffleCommand(person, args, replyTo);
          case GAME_WORDS.join:
            return joinRaffle(person);
          default:
            return;
        }
      } catch (err) {
        log.warn("a game command failed", { error: err instanceof Error ? err.message : String(err) });
      }
    },

    async save(next) {
      const problem = settingsProblem(next);
      if (problem) return refused(problem);
      try {
        await deps.settings.set(gamesArea, next);
      } catch (err) {
        return refused(unsavedWords(err) ?? "ShowSteward could not save it on this computer. Try again.");
      }
      tell();
      return { ok: true, state: state() };
    },

    raffle: (params, by) => Promise.resolve(startRaffle(params, by, null)),
    raffleRunning: () => raffle !== null,
    refresh: () => tell(),
    raffleAction,

    withHeist(playerState) {
      if (!playerState.layout.widgets.some((w) => w.type === HEIST_CARD_WIDGET)) return playerState;
      const value = heistValue();
      return withLive(playerState, HEIST_CARD_WIDGET, () => ({ [HEIST_CARD_PROP]: value }));
    },

    usingCurrency(currency) {
      const s = settings();
      return [
        s.slots.currency === currency ? "Slots" : null,
        s.heist.currency === currency ? "Heist" : null,
        s.duel.currency === currency ? "Duel" : null,
        s.raffle.currency === currency ? "Raffle" : null,
      ].filter((x): x is string => x !== null);
    },

    async start() {
      stopped = false;
      offs.push(deps.settings.subscribe(gamesArea, () => tell()));
      // Bets from a heist that never ended: everyone gets theirs back, in the channel they were taken from. One taken
      // from another channel's balances waits until that channel is signed in again.
      waiting = [...deps.settings.get(pointsBetsArea).bets];
      if (deps.watchChannel)
        offs.push(
          deps.watchChannel(() => {
            followChannel();
            void giveBackKept().catch((err: unknown) => log.warn("kept bets could not be given back", { error: String(err) }));
          }),
        );
      await giveBackKept();
    },

    giveBackLater,

    refundPrice({ who, currency, amount, channel }) {
      if (channel === null || channel === deps.points.bookOwner()) {
        deps.points.give(who, currency, amount);
        return "now";
      }
      giveBackLater([{ game: "price", id: "", userId: who.id, login: who.login, name: who.name, currency, amount, at: now(), channel }]).catch((err: unknown) =>
        log.warn("a price kept for its channel could not be given back", { error: String(err) }),
      );
      return "later";
    },

    endRehearsal() {
      // Lesson 139: what the rehearsal started ends with it. Joining was free and nothing has moved, so nothing goes back.
      const r = raffle;
      if (r?.pretend) {
        r.cancel();
        raffle = null;
        raffleNote(r, `Raffle started by ${raffleStarter(r.by)}: ${n(r.pot)} ${r.currencyName}, ended with no winners: the rehearsal ended`);
        log.info("a rehearsal's raffle ended with the rehearsal");
      }
      if (pretendWait) {
        nextRaffleAt = null;
        pretendWait = false;
      }
      tell();
    },

    heistRunning: () => heist !== null && !heist.result,

    async callOffHeist() {
      if (!heist || heist.result) return;
      await giveBack();
      cardChanged();
    },

    async stop() {
      stopped = true;
      for (const off of offs.splice(0)) off();
      for (const d of duels.splice(0)) d.cancel();
      // A raffle ends with no winners: joining was free, so nobody lost anything.
      const r = raffle;
      if (r) {
        r.cancel();
        raffle = null;
        raffleNote(r, `Raffle started by ${raffleStarter(r.by)}: ${n(r.pot)} ${r.currencyName}, ended with no winners: ShowSteward closed`);
      }
      if (heist && !heist.result) {
        stopped = false;
        await giveBack();
        stopped = true;
      } else {
        heist?.cancel?.();
        heist = null;
      }
    },
  };
}
