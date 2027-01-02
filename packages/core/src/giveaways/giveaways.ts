/**
 * Giveaways (decision 68; S-62, S-63, D-55 to D-57, O-32, O-33, MV-19, D-09-won): saved giveaways run in chat, where
 * everyone who can enter has the same chance.
 *
 * - One giveaway or Coins raffle runs at a time. Run checks first what can't work and says so instead of opening.
 * - One entry each, whichever way somebody comes in: the command word at the start of a message, the channel point
 *   reward ShowSteward made, or the word anywhere in a message (whole word, any capitals). Who can enter depends only
 *   on free things, each asked once, on entry. Never, by rule, anything for Bits, money, tips, subs or gift subs: there
 *   is no setting or code path for them.
 * - A Coins price is taken when the entry counts; somebody who can't pay isn't entered and nothing is taken. Cancel
 *   gives every price back at once and refunds every redemption on Twitch, naming any Twitch refuses. A price paid on
 *   another channel than the one signed in now is kept, and goes back once that channel is signed in again.
 * - A redemption waits in Twitch's queue while the giveaway runs: it is refunded at once when it doesn't count (not
 *   allowed in, already in, closed, full), refunded on Cancel, and marked done when the giveaway ends with its winners.
 * - The draw is made here, with `node:crypto`'s `randomInt` (draw.ts), never in the overlay page. Screens and the
 *   overlay get the winner only when viewers do, after GIVEAWAY_DRAW_MS or once the wheel has landed.
 * - Nothing is drawn again by itself: the claim timer only says whether the winner answered.
 * - Entries, prices and redemptions are kept on disk until the giveaway ends ("giveaway-now"), so one left open when
 *   ShowSteward closes is open again at the next start, with the time it had left (lesson 118: not after
 *   RESTORE_OPEN_MS, when it comes back closed, waiting for the streamer).
 * - Rehearsal and Try it run with pretend entrants: nothing is said in chat, no Coins move, Twitch is not asked, and
 *   the events they publish carry the pretend mark (lesson 138).
 */
import { randomBytes } from "node:crypto";
import {
  GIVEAWAY_CARD_PROP,
  giveawayChatLine,
  giveawayLine,
  GIVEAWAY_CARD_WIDGET,
  GIVEAWAY_DRAW_MS,
  GIVEAWAY_EVENTS,
  GIVEAWAY_KNOWN_BOTS,
  GIVEAWAY_LIMITS,
  GIVEAWAY_MOD_WORD,
  GIVEAWAY_WINNER_SECONDS,
  newGiveaway,
  withLive,
  type ANNOUNCEMENT_COLOURS,
  type GiveawayCsvResult,
  type GiveawayEntrants,
  type GiveawayEntryRow,
  type GiveawayFound,
  type GiveawayHistoryRow,
  type GiveawayLine,
  type GiveawayNow,
  type GiveawayOnStream,
  type GiveawayPerson,
  type GiveawayPickParams,
  type GiveawayRefusal,
  type GiveawaySettings,
  type GiveawaySetup,
  type GiveawaysResult,
  type GiveawaysState,
  type GiveawayVia,
  type GiveawayViewer,
  type GiveawayWhoSettings,
  type GiveawayWinner,
  type StreamEvent,
} from "@showsteward/protocol";
import type { CommandWordKind, CommandWords } from "../commands/index.js";
import { wordTakenMessage } from "../commands/index.js";
import { payloadOf, personOf, type DeliveryMeta, type EventBus, type EventPerson } from "../engine/index.js";
import type { Clock, Logger } from "../ports/index.js";
import { unsavedWords, type Settings } from "../settings/index.js";
import { giveawayHistoryArea, giveawayNowArea, giveawaysArea, type GiveawaysData, type KeptEntry, type KeptNow, type KeptRun } from "./area.js";
import { giveawaysCsv } from "./csv.js";
import { CRYPTO_DRAW, shuffled, type FairDraw } from "./draw.js";
import { byWords, cardWhoWords, giveawayActorWords, listWords, minutesLeft, modOf, refusalWords, whoForChat, whoWords } from "./lines.js";
import { YOU, type GiveawayActor, type Giveaways } from "./types.js";

/** A giveaway left open longer ago than this comes back closed at the next start, waiting for the streamer (lesson 118). */
export const RESTORE_OPEN_MS = 12 * 60 * 60_000;
/** How many pretend entrants Try it brings, a few at a time. */
const PRETEND_ENTRANTS = 24;
const PRETEND_EVERY_MS = 1_500;
/** Names for pretend entrants (Try it, a rehearsal) and a rehearsal's raffle: their ids start "rehearsal-", as no Twitch id does. */
export const PRETEND_NAMES = [
  "mossy_owl",
  "Kettle_Kat",
  "Rookwood",
  "new_neighbour",
  "Peat_and_Moss",
  "DeeDeeBricks",
  "sprout_sam",
  "tin_can_tom",
  "quiet_quill",
  "alexplays",
  "lantern_lou",
  "BrambleBee",
  "pixel_pip",
  "Marrow_Mae",
  "cobble_carl",
  "fernfox",
  "Wren_Waddle",
  "ash_and_oak",
  "glowworm_gil",
  "Mudlark_Meg",
  "Pebble_Pete",
  "thistle_tess",
  "Hollyhock_Hal",
  "Rainy_Roo",
] as const;
const TIMER_NEVER = (): void => undefined;
const n = (v: number): string => v.toLocaleString("en-GB");
const newId = (prefix: "gv" | "gr"): string => `${prefix}-${randomBytes(5).toString("hex")}`;
const USER_ID = /^[A-Za-z0-9_-]{1,64}$/;
const DAY_MS = 86_400_000;

// ---------------------------------------------------------------- ports

/** What giveaways ask Twitch. Each answer may be "can't say" (undefined or null): such a check lets them in. */
export interface GiveawaysTwitch {
  /** When they followed the channel; null for not following; undefined when Twitch couldn't say. */
  followedAt(userId: string): Promise<number | null | undefined>;
  /** When their Twitch account was made; undefined when Twitch couldn't say. */
  createdAt(userId: string): Promise<number | undefined>;
  /** Whether they are a mod or VIP of the channel; undefined when Twitch couldn't say. */
  roles(userId: string): Promise<{ mod: boolean; vip: boolean } | undefined>;
  /** Everyone Twitch lists in the channel's chat now (the streamer left out); null when Twitch couldn't say. */
  chatters(): Promise<GiveawayPerson[] | null>;
  /** The channel can have channel point rewards (Affiliate or Partner); null while not known. */
  canHaveRewards(): boolean | null;
}

/** The giveaway's reward, made by ShowSteward through the rewards module, waiting in Twitch's queue (decision 66). */
export interface GiveawayRewardsPort {
  /** Makes a reward whose redemptions wait in Twitch's queue; its id. Throws in plain words. */
  make(fields: { title: string; cost: number; paused: boolean }): Promise<string>;
  /** Changes it. Throws in plain words; `gone` when Twitch no longer has it. */
  change(id: string, fields: { title?: string; cost?: number; paused?: boolean }): Promise<void>;
  remove(id: string): Promise<void>;
  /** Marks waiting redemptions done ("fulfilled") or refunds them ("canceled"); how many Twitch changed, and which it left. Up to 50 at once. */
  resolve(rewardId: string, redemptionIds: readonly string[], status: "fulfilled" | "canceled"): Promise<{ done: number; left: readonly string[] }>;
  /** The redemptions of this reward still waiting in Twitch's queue; null when Twitch couldn't say. */
  waiting(rewardId: string): Promise<{ redemptionId: string; user: GiveawayPerson }[] | null>;
}

/** Viewer points (decision record 60), for a giveaway's Coins price. */
export interface GiveawayPointsPort {
  on(): boolean;
  currency(id: string): { name: string } | null;
  currencies(): { id: string; name: string }[];
  take(who: { id: string; login: string; name: string }, currency: string, amount: number): { ok: true; left: number } | { ok: false; balance: number };
  give(who: { id: string; login: string; name: string }, currency: string, amount: number): number;
  /** The channel whose balances `take` and `give` reach now (PointsWallet.bookOwner). */
  bookOwner?(): string | null;
  /** Prices taken from another channel's balances: kept on disk, and given back once that channel is signed in. */
  giveBackLater?(run: string, owed: { user: GiveawayPerson; currency: string; amount: number; channel: string }[]): Promise<void>;
  /** Saves the balances now, so a price kept on disk and the balance it came from agree. */
  flush?(): Promise<void>;
}

/** An Activity line. `mod`: the mod who did it and how (the Mod tab). `person`: who it is about, so deleting them in Viewers takes it. */
export interface GiveawayNote {
  words: (string | [string])[];
  mod?: { login: string; name: string; how: string };
  test: boolean;
  warn?: boolean;
  person?: { id: string; login: string; name: string };
}

export interface GiveawaysDeps {
  settings: Pick<Settings, "get" | "set" | "update" | "subscribe">;
  bus: Pick<EventBus, "publish">;
  clock: Clock;
  logger: Logger;
  /** The channel signed in; null when signed out. */
  streamer(): { id: string; login: string; name: string } | null;
  /** The bot account ShowSteward speaks as, when one is signed in. */
  bot(): { id: string; login: string } | null;
  live(): boolean;
  /** A rehearsal runs now (D-47): a giveaway run now is pretend. */
  rehearsing(): boolean;
  /** Says a line in chat in its turn, from the streamer's account like every command's (or the bot account). `typed`: their own line. */
  say(text: string, replyTo: string | null, typed?: string): Promise<void>;
  /** Says a line as Twitch's coloured announcement; false when it couldn't (it is then said as a plain line). */
  announce?(text: string, colour: (typeof ANNOUNCEMENT_COLOURS)[number]): Promise<boolean>;
  /** Sends and pins a line while entries are open; the pinned message's id, or null when it couldn't. */
  pin?(text: string): Promise<string | null>;
  /** Takes off the pin ShowSteward made, if it is still the one pinned. */
  unpin?(messageId: string): Promise<void>;
  twitch?: GiveawaysTwitch;
  rewards?: GiveawayRewardsPort;
  points?: GiveawayPointsPort;
  /** Every command word in use, so the entry word is never one a command, a game or a built-in answers to. */
  words?: Pick<CommandWords, "taken" | "owner">;
  /** A sound (decision 66) has this name: `#name` would play it. */
  soundNamed?(name: string): boolean;
  /** Minutes they watched this stream, from ShowSteward's own watch time (Viewers); null when there is no record. */
  watchMinutes?(userId: string): number | null;
  /** The streamer's own roles somebody has (S-46), by id; and a role's name. */
  rolesOf?(userId: string): readonly string[];
  roleName?(id: string): string | null;
  /** A Coins raffle runs: a giveaway can't run, as both use !join. */
  raffleRunning(): boolean;
  /** The layout on air has a Wheel widget, for "names on the wheel" (O-33). */
  wheelOnAir(): boolean;
  /**
   * Spins the names on the Wheel in its turn, one equal slice each, landing on `landed` (the Core's pick). The wheel's
   * own wheels and choices are untouched. `done` settles once it has landed (true), didn't spin (false) or was ended by
   * ShowSteward closing; `cancel` takes it out of the queue, or off the stream.
   */
  spinNames?(spin: {
    names: readonly string[];
    landed: number;
    title: string;
    test: boolean;
    rehearsal?: boolean;
  }): { ok: true; done: Promise<boolean | "closing">; cancel: () => void } | { ok: false; reason: string };
  /** How many layouts have a Giveaway card (S-63 "In 2 of your layouts"). */
  cardLayouts(): number;
  /** The longest "How long the winner stays" of the Giveaway cards in use (seconds), or null when none says. */
  cardWinnerSeconds(): number | null;
  note?(line: GiveawayNote): void;
  /** Writes a file the window process chose (the CSV). */
  writeFile?(path: string, text: string): Promise<void>;
  draw?: FairDraw;
  setTimer?: (fn: () => void, ms: number) => () => void;
  /** One minute of "Close entries by itself", which a test of the whole app may shorten. */
  closeMinuteMs?: () => number;
}

// ---------------------------------------------------------------- the running giveaway in memory

interface Live {
  run: string;
  giveaway: string | null;
  name: string;
  prize: string;
  how: string;
  kind: "entries" | "pick";
  phase: GiveawayNow["phase"];
  openedAt: number;
  endsAt: number | null;
  /** The giveaway as it was run (its lines are read from the saved one while it is there: they apply at once). */
  setup: GiveawaySetup;
  entries: Map<string, KeptEntry>;
  /** Pick someone in chat now: everyone Twitch listed in chat. */
  chatters: GiveawayPerson[];
  recent: GiveawayEntryRow[];
  winners: GiveawayWinner[];
  /** Winners drawn and not shown yet (drawing): screens get them when viewers do. By place. */
  hidden: Set<number>;
  leftOut: Set<string>;
  stillInChat: number | null;
  drawingUntil: number | null;
  /** A draw was asked for and Twitch is being asked about it: from the press until "drawing" shows. Nothing else changes the winners meanwhile. */
  picking: boolean;
  drawing: { places: number[]; shuffle: string[]; winner: string; startedAt: number; onWheel: boolean } | null;
  wheelNo: string | null;
  by: string;
  actor: GiveawayActor;
  /** "try": Try it; "rehearsal": run during a rehearsal. Null for a real one. */
  pretend: "try" | "rehearsal" | null;
  restored: boolean;
  endedEarly: boolean;
  cancelled: NonNullable<GiveawayNow["cancelled"]> | null;
  rewardId: string | null;
  pinned: string | null;
  /** The card's "accepted" moment (O-32). */
  shown: { place: number; winner: string; until: number } | null;
  replied: Set<string>;
  messages: string[];
  timers: { close: () => void; remind: () => void; draw: () => void; card: () => void; pretend: () => void; claims: Map<number, () => void> };
}

export function createGiveaways(deps: GiveawaysDeps): Giveaways {
  const log = deps.logger.child("giveaways");
  const draw = deps.draw ?? CRYPTO_DRAW;
  const setTimer =
    deps.setTimer ??
    ((fn: () => void, ms: number) => {
      const t = setTimeout(fn, Math.max(0, ms));
      t.unref?.();
      return () => clearTimeout(t);
    });
  const now = (): number => deps.clock.now().getTime();
  const listeners = new Set<(state: GiveawaysState) => void>();
  const cardListeners = new Set<() => void>();
  let live: Live | null = null;
  let started = false;
  const offs: (() => void)[] = [];

  const data = (): GiveawaysData => deps.settings.get(giveawaysArea);
  const history = (): KeptRun[] => deps.settings.get(giveawayHistoryArea).runs;
  const savedById = (id: string | null): GiveawaySetup | undefined => (id ? data().saved.find((g) => g.id === id) : undefined);
  const roleName = (id: string): string | null => deps.roleName?.(id) ?? null;
  const open = (): Live | null => (live && live.phase !== "done" ? live : null);

  // ---------------------------------------------------------------- state

  function lastMinute(l: Live): number {
    const since = now() - 60_000;
    let count = 0;
    for (const e of l.entries.values()) if (e.at >= since) count++;
    return count;
  }

  function ways(setup: GiveawaySetup): GiveawayNow["ways"] {
    return {
      command: setup.enter.command.on ? `!${setup.enter.command.word}` : null,
      reward: setup.enter.reward.on ? { title: setup.enter.reward.title, cost: setup.enter.reward.cost } : null,
      word: setup.enter.anywhere.on ? setup.enter.anywhere.word : null,
    };
  }

  /** Why the names can't go on the wheel, or null when they can (O-33). */
  function wheelNoFor(l: Live): string | null {
    const pool = poolOf(l).length;
    if (pool > GIVEAWAY_LIMITS.wheelNames) return `more than ${GIVEAWAY_LIMITS.wheelNames} are in the draw`;
    if (!deps.wheelOnAir()) return "the layout on air has no Wheel";
    if (!deps.spinNames) return "the wheel isn't running";
    return null;
  }

  /** What a currency is called, for the words; "Coins" when it can't be found any more. */
  const currencyName = (id: string): string => deps.points?.currency(id)?.name.slice(0, 30) ?? "Coins";

  function nowView(l: Live): GiveawayNow {
    const setup = l.setup;
    const shownWinners = l.winners.filter((w) => !l.hidden.has(w.place) || w.state === "redrawn");
    return {
      run: l.run,
      giveaway: l.giveaway,
      name: l.name.slice(0, GIVEAWAY_LIMITS.name),
      prize: l.prize.slice(0, GIVEAWAY_LIMITS.prize),
      phase: l.phase,
      kind: l.kind,
      openedAt: l.openedAt,
      endsAt: l.phase === "open" ? l.endsAt : null,
      ways: l.kind === "pick" ? { command: null, reward: null, word: null } : ways(setup),
      price: setup.price && l.kind === "entries" ? { amount: setup.price.amount, currency: currencyName(setup.price.currency) } : null,
      whoWords:
        l.kind === "pick" && setup.who.who === "anyone" && !setup.who.accountDays && !setup.who.watchMinutes
          ? "Everyone in chat"
          : whoWords(setup.who, roleName),
      count: l.kind === "pick" ? l.chatters.length : l.entries.size,
      lastMinute: lastMinute(l),
      recent: l.recent.slice(0, GIVEAWAY_LIMITS.recent),
      stillInChat: l.phase === "open" ? null : l.stillInChat,
      inChatAsked: l.setup.winners.inChat,
      winnersWanted: l.setup.winners.count,
      mode: l.setup.winners.mode,
      claimSeconds: l.setup.winners.claimSeconds,
      winners: shownWinners.slice(-GIVEAWAY_LIMITS.winners.max * 10),
      drawingUntil: l.phase === "drawing" ? l.drawingUntil : null,
      wheelNo: l.phase === "closed" || l.phase === "open" ? wheelNoFor(l) : l.wheelNo,
      by: l.by.slice(0, 64),
      pretend: l.pretend !== null,
      restored: l.restored,
      endedEarly: l.endedEarly,
      giveBack: giveBackNow(l),
      ...(l.cancelled ? { cancelled: l.cancelled } : {}),
    };
  }

  /** The channel a price waits for, when it was taken from another channel's balances than those open now; else null. */
  function paidElsewhere(paid: NonNullable<KeptEntry["paid"]>): string | null {
    const owner = deps.points?.bookOwner?.();
    return paid.channel !== undefined && owner !== undefined && deps.points?.giveBackLater && paid.channel !== owner ? paid.channel : null;
  }

  /**
   * What `cancel` would give back now, counted as it counts them, for the Cancel question (D-55, lesson 99): each Coins
   * price whose currency is still there, and each redemption waiting in Twitch's queue. Nothing for a pretend one.
   */
  function giveBackNow(l: Live): GiveawayNow["giveBack"] {
    const back = { coins: 0, people: 0, rewards: 0 };
    if (l.pretend || l.phase === "done") return back;
    for (const e of l.entries.values()) {
      if (e.paid && deps.points?.currency(e.paid.currency) && !paidElsewhere(e.paid)) {
        back.coins += e.paid.amount;
        back.people++;
      }
      if (e.redemption) back.rewards++;
    }
    return back;
  }

  /** S-62's order: open first, then last run first, never-run last. */
  function savedInOrder(): GiveawaySetup[] {
    const running = open()?.giveaway ?? null;
    return [...data().saved].sort((a, b) => {
      if (a.id === running) return -1;
      if (b.id === running) return 1;
      return (b.lastRun ?? -1) - (a.lastRun ?? -1);
    });
  }

  function state(): GiveawaysState {
    const s = deps.streamer();
    const bot = deps.bot();
    return {
      saved: savedInOrder(),
      settings: data().settings,
      now: live ? nowView(live) : null,
      raffleRunning: deps.raffleRunning(),
      history: history()
        .slice(0, 20)
        .map((r) => r.row),
      historyCount: history().length,
      facts: {
        live: deps.live(),
        channel: s !== null,
        rewards: deps.twitch?.canHaveRewards() ?? null,
        pointsOn: deps.points?.on() ?? false,
        login: s?.login.slice(0, 25) ?? null,
        bot: bot?.login.slice(0, 25) ?? null,
        currencies: (deps.points?.currencies() ?? []).slice(0, 10).map((c) => ({ id: c.id, name: c.name.slice(0, 30) })),
        cardLayouts: deps.cardLayouts(),
        pretend: live?.pretend !== null && live?.pretend !== undefined && live.phase !== "done",
      },
    };
  }

  function tell(): void {
    const s = state();
    for (const l of [...listeners]) {
      try {
        l(s);
      } catch (err) {
        log.warn("a giveaways listener failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }
  }
  function cardChanged(): void {
    for (const l of [...cardListeners]) {
      try {
        l();
      } catch (err) {
        log.warn("a giveaway card listener failed", { error: String(err) });
      }
    }
  }
  function changed(): void {
    tell();
    cardChanged();
  }

  const ok = (message: string, id: string | null = null): GiveawaysResult => ({ ok: true, state: state(), message: message.slice(0, 300), id });
  const refused = (reason: string, changedElsewhere = false): GiveawaysResult => ({
    ok: false,
    state: state(),
    reason: reason.slice(0, 300),
    changedElsewhere,
  });

  // ---------------------------------------------------------------- keeping it on disk

  function keptOf(l: Live): KeptNow {
    return {
      run: l.run,
      giveaway: l.giveaway,
      name: l.name,
      prize: l.prize,
      how: l.how,
      kind: l.kind,
      phase: l.phase,
      openedAt: l.openedAt,
      endsAt: l.phase === "open" ? l.endsAt : null,
      savedAt: now(),
      winnersWanted: l.setup.winners.count,
      mode: l.setup.winners.mode,
      claimSeconds: l.setup.winners.claimSeconds,
      winners: l.winners,
      leftOut: [...l.leftOut],
      setup: l.setup,
      by: l.by,
      endedEarly: l.endedEarly,
      rewardId: l.rewardId,
      entries: [...l.entries.values()],
      chatters: l.chatters,
    };
  }

  /** Keeps the giveaway running now on disk; a pretend one never is. Resolves once it is written. */
  async function keep(): Promise<void> {
    const l = live;
    if (l?.pretend) return;
    try {
      await deps.settings.set(giveawayNowArea, { now: l && l.phase !== "done" ? keptOf(l) : null });
    } catch (err) {
      log.warn("the giveaway open now could not be kept on disk", { error: err instanceof Error ? err.message : String(err) });
    }
  }

  async function writeHistory(change: (runs: KeptRun[]) => KeptRun[]): Promise<void> {
    try {
      await deps.settings.update(giveawayHistoryArea, (h) => {
        const runs = change(h.runs).slice(0, GIVEAWAY_LIMITS.history);
        // Who entered is kept for the last 20 only.
        return { runs: runs.map((r, i) => (i < GIVEAWAY_LIMITS.entrantsKept ? r : { row: { ...r.row, entrantsKept: false }, entrants: null })) };
      });
    } catch (err) {
      log.warn("the giveaway history could not be saved", { error: err instanceof Error ? err.message : String(err) });
    }
  }

  function historyRow(l: Live, outcome: GiveawayHistoryRow["outcome"]): GiveawayHistoryRow {
    // By place: one drawn again for the second place stays the second.
    const accepted = l.winners.filter((w) => w.state === "accepted").sort((a, b) => a.place - b.place);
    return {
      run: l.run,
      giveaway: l.giveaway,
      prize: (l.kind === "pick" && !l.prize ? "Picked from chat" : l.prize).slice(0, GIVEAWAY_LIMITS.prize),
      at: l.openedAt,
      entered: l.kind === "pick" ? l.chatters.length : l.entries.size,
      kind: l.kind,
      winners: accepted.slice(0, GIVEAWAY_LIMITS.winners.max).map((w) => w.user),
      redrawn: l.winners
        .filter((w) => w.state === "redrawn")
        .slice(0, GIVEAWAY_LIMITS.winners.max * 10)
        .map((w) => ({ ...w.user, ...(w.why ? { why: w.why } : {}) })),
      outcome,
      givenBack: l.cancelled
        ? {
            coins: l.cancelled.people,
            ...(l.cancelled.people > 0 && l.setup.price ? { currency: currencyName(l.setup.price.currency) } : {}),
            rewards: l.cancelled.rewards,
            refused: l.cancelled.refused.length,
          }
        : null,
      by: l.by.slice(0, 80),
      entrantsKept: true,
      pretend: l.pretend !== null,
    };
  }

  /** History's row for this run, written again; the list of who entered goes with it once it ends. */
  async function saveHistory(l: Live, outcome: GiveawayHistoryRow["outcome"]): Promise<void> {
    // Try it is not kept in History; a rehearsal's giveaway is, marked pretend.
    if (l.pretend === "try") return;
    const row = historyRow(l, outcome);
    const entrants =
      outcome === "open"
        ? null
        : l.kind === "pick"
          ? l.chatters.map((user) => ({ user, via: "chat" as const, at: l.openedAt }))
          : [...l.entries.values()].map(({ user, via, at }) => ({ user, via, at }));
    await writeHistory((runs) => {
      const rest = runs.filter((r) => r.row.run !== l.run);
      const kept = runs.find((r) => r.row.run === l.run);
      return [{ row, entrants: entrants ?? kept?.entrants ?? [] }, ...rest];
    });
  }

  // ---------------------------------------------------------------- chat lines

  const lineSetup = (l: Live): GiveawaySetup => savedById(l.giveaway) ?? l.setup;
  const channelName = (): string => deps.streamer()?.name ?? "";

  function lineValues(l: Live, extra: Record<string, string> = {}): Record<string, string> {
    const setup = l.setup;
    const w = ways(setup);
    const left = l.endsAt !== null ? l.endsAt - now() : null;
    const price = setup.price ? deps.points?.currency(setup.price.currency) : null;
    return {
      prize: l.prize,
      word: w.command ?? (w.word ? `"${w.word}"` : w.reward ? `the reward "${w.reward.title}"` : ""),
      minutes: left !== null ? n(minutesLeft(left)) : "",
      count: n(l.entries.size),
      channel: channelName(),
      price: setup.price ? n(setup.price.amount) : "",
      currency: price?.name ?? "",
      how: l.how,
      who: whoForChat(setup.who, roleName),
      seconds: setup.winners.claimSeconds ? n(setup.winners.claimSeconds) : "",
      ...extra,
    };
  }

  /** Says one of the giveaway's lines; a pretend giveaway says nothing (D-55). `announce`: the opening and winner lines. */
  function sayLine(l: Live, key: GiveawayLine, extra: Record<string, string> = {}, replyTo: string | null = null): void {
    if (l.pretend) return;
    const setup = lineSetup(l);
    const values = lineValues(l, extra);
    const text = giveawayChatLine(setup.lines, setup.lineSet, key, values);
    if (!text) return;
    // The word to enter with is the streamer's own too: "!join to enter" is said as it is typed.
    const typed = giveawayLine(setup.lines, setup.lineSet, key).replaceAll("{word}", () => values.word ?? "");
    const colour = (key === "opening" || key === "winner") && setup.announce ? setup.announce : null;
    const plain = (): void =>
      void deps.say(text, replyTo, typed).catch((err: unknown) => log.warn("a giveaway line was not sent", { line: key, error: String(err) }));
    if (colour && deps.announce) {
      void deps
        .announce(text, colour)
        .then((sent) => {
          if (!sent) plain();
        })
        .catch(() => plain());
      return;
    }
    plain();
  }

  function note(l: Live | null, words: GiveawayNote["words"], by: GiveawayActor | null, extra: Partial<GiveawayNote> = {}): void {
    const mod =
      by?.kind === "mod" ? { login: by.login.slice(0, 25), name: by.name.slice(0, 64), how: by.via === "modview" ? "mod view" : "!giveaway" } : undefined;
    deps.note?.({ words, ...(mod ? { mod } : {}), test: l?.pretend !== null && l?.pretend !== undefined, ...extra });
  }

  function publish(l: Live, type: string, payload: Record<string, unknown>): void {
    const options = l.pretend === "try" ? { test: true } : l.pretend === "rehearsal" ? { test: false, rehearsal: true } : undefined;
    const published = deps.bus.publish({ type, source: "showsteward", payload }, options);
    if (!published.ok) log.warn("a giveaway event could not be published", { type, error: published.error });
  }
  const ref = (l: Live) => ({ id: l.giveaway, name: l.name.slice(0, GIVEAWAY_LIMITS.name), prize: l.prize.slice(0, GIVEAWAY_LIMITS.prize) });
  const viewerRef = (p: GiveawayPerson) => ({ id: p.id, login: p.login || p.id, displayName: p.name || p.login || p.id });
  const personNote = (p: GiveawayPerson) => ({ id: p.id, login: p.login, name: p.name });

  // ---------------------------------------------------------------- the reward on Twitch

  /** Pauses or unpauses the giveaway's reward, remaking it when Twitch no longer has it. Never throws. */
  async function rewardPaused(setup: GiveawaySetup, paused: boolean): Promise<string | null> {
    if (!deps.rewards || !setup.enter.reward.on) return null;
    const r = setup.enter.reward;
    try {
      if (r.id) {
        await deps.rewards.change(r.id, { paused, title: r.title, cost: r.cost });
        return r.id;
      }
    } catch (err) {
      log.info("the giveaway's reward could not be changed, so it is made again", { error: String(err) });
    }
    if (paused) return r.id;
    try {
      const id = await deps.rewards.make({ title: r.title, cost: r.cost, paused });
      await writeSaved((saved) => saved.map((g) => (g.id === setup.id ? { ...g, enter: { ...g.enter, reward: { ...g.enter.reward, id } } } : g)));
      return id;
    } catch (err) {
      log.warn("the giveaway's reward could not be made on Twitch", { error: String(err) });
      return null;
    }
  }

  /** The giveaway as it was run, with the reward it has on Twitch: one made at Run, or since, is never made a second time. */
  function withReward(l: Live): GiveawaySetup {
    const { reward } = l.setup.enter;
    const id = l.rewardId ?? savedById(l.giveaway)?.enter.reward.id ?? reward.id;
    return { ...l.setup, enter: { ...l.setup.enter, reward: { ...reward, id } } };
  }

  /** Resolves redemptions in Twitch's batches of 50. The ones Twitch refused or couldn't be asked about, by entry. */
  async function resolveAll(entries: readonly KeptEntry[], status: "fulfilled" | "canceled"): Promise<KeptEntry[]> {
    const rewards = deps.rewards;
    const waiting = entries.filter((e) => e.redemption !== null);
    if (!rewards || waiting.length === 0) return [];
    const refusedOnes: KeptEntry[] = [];
    const byReward = new Map<string, KeptEntry[]>();
    for (const e of waiting) byReward.set(e.redemption!.rewardId, [...(byReward.get(e.redemption!.rewardId) ?? []), e]);
    for (const [rewardId, list] of byReward) {
      for (let i = 0; i < list.length; i += 50) {
        const batch = list.slice(i, i + 50);
        try {
          const ids = batch.map((e) => e.redemption!.redemptionId);
          const { left } = await rewards.resolve(rewardId, ids, status);
          // D-57 "A refund Twitch refused" names these.
          refusedOnes.push(...batch.filter((e) => left.includes(e.redemption!.redemptionId)));
          continue;
        } catch (err) {
          log.warn("redemptions could not be resolved on Twitch", { status, error: String(err) });
        }
        // One of them may be why it said no: ask one by one.
        for (const e of batch) {
          try {
            const one = await rewards.resolve(rewardId, [e.redemption!.redemptionId], status);
            if (one.done === 0) refusedOnes.push(e);
          } catch {
            refusedOnes.push(e);
          }
        }
      }
    }
    return refusedOnes;
  }

  function refundOne(rewardId: string, redemptionId: string, who: string, why: string, pretend: boolean): void {
    if (pretend || !deps.rewards) return;
    void deps.rewards
      .resolve(rewardId, [redemptionId], "canceled")
      .then(({ done }) => {
        if (done === 0) note(null, [[who], `'s giveaway redemption couldn't be refunded (${why}): Twitch had already marked it done.`], null, { warn: true });
      })
      .catch((err: unknown) => {
        log.warn("a giveaway redemption was not refunded", { error: String(err) });
        note(null, [[who], `'s giveaway redemption couldn't be refunded (${why}). Refund it in Channel rewards.`], null, { warn: true });
      });
  }

  // ---------------------------------------------------------------- saved giveaways

  /** Null once it is saved, or in use and not saved yet with what to say of that; undefined when it isn't in use either. */
  async function writeSaved(change: (saved: GiveawaySetup[]) => GiveawaySetup[], settings?: GiveawaySettings): Promise<string | null | undefined> {
    try {
      await deps.settings.update(giveawaysArea, (d) => ({ saved: change(d.saved), settings: settings ?? d.settings }));
      return null;
    } catch (err) {
      log.warn("the giveaways could not be saved", { error: err instanceof Error ? err.message : String(err) });
      return unsavedWords(err) ?? undefined;
    }
  }

  /** Every kind of word owner except giveaways themselves (and the Coins raffle, which shares !join on purpose). */
  const OTHER_KINDS: readonly CommandWordKind[] = ["command", "rule", "counter", "wheel", "builtin", "points", "game", "quote"];

  /** Why this entry word can't be used, or null: a command, a game, a built-in or a sound has it (S-63). */
  function wordProblem(setup: GiveawaySetup): string | null {
    if (setup.enter.command.on) {
      const word = setup.enter.command.word;
      const taken = deps.words?.taken([word], { kinds: OTHER_KINDS });
      if (taken && !(taken.owner.kind === "game" && taken.owner.id === "raffle")) return `${wordTakenMessage(taken)} Choose another word, or rename that.`;
      if (deps.soundNamed?.(word)) return `!${word} is the name of a sound. Choose another word.`;
    }
    if (setup.enter.anywhere.on && deps.soundNamed?.(setup.enter.anywhere.word.toLowerCase()))
      return `"${setup.enter.anywhere.word}" is the name of a sound. Choose another word.`;
    return null;
  }

  async function syncReward(before: GiveawaySetup | undefined, after: GiveawaySetup): Promise<string | null> {
    if (!deps.rewards) return after.enter.reward.on ? "The reward is made on Twitch once Twitch is connected." : null;
    const r = after.enter.reward;
    const running = open()?.giveaway === after.id && open()?.phase === "open";
    try {
      if (r.on && !r.id) {
        if (deps.twitch?.canHaveRewards() === false) return "Twitch gives channel points to Affiliates and Partners only, so the reward wasn't made.";
        const id = await deps.rewards.make({ title: r.title, cost: r.cost, paused: !running });
        await writeSaved((saved) => saved.map((g) => (g.id === after.id ? { ...g, enter: { ...g.enter, reward: { ...g.enter.reward, id } } } : g)));
        return null;
      }
      if (r.on && r.id && (before?.enter.reward.title !== r.title || before.enter.reward.cost !== r.cost)) {
        await deps.rewards.change(r.id, { title: r.title, cost: r.cost });
        return null;
      }
      if (!r.on && r.id) {
        await deps.rewards.remove(r.id);
        await writeSaved((saved) => saved.map((g) => (g.id === after.id ? { ...g, enter: { ...g.enter, reward: { ...g.enter.reward, id: null } } } : g)));
      }
      return null;
    } catch (err) {
      return `The reward couldn't be changed on Twitch: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  async function save(params: { giveaway: GiveawaySetup; base: number | null }, by: GiveawayActor = YOU): Promise<GiveawaysResult> {
    const sent = params.giveaway;
    const before = savedById(sent.id);
    if (before && params.base !== before.version) return refused("This giveaway was changed somewhere else, so here it is as it is now.", true);
    if (!before && params.base !== null) return refused("This giveaway has been deleted.", true);
    if (!before && data().saved.length >= GIVEAWAY_LIMITS.saved)
      return refused(`You have ${GIVEAWAY_LIMITS.saved} giveaways, the most there can be. Delete one first.`);
    // Kept by the Core: what a window sends for these is ignored.
    const next: GiveawaySetup = {
      ...sent,
      enter: { ...sent.enter, reward: { ...sent.enter.reward, id: before?.enter.reward.id ?? null } },
      lastRun: before?.lastRun ?? null,
      version: before ? before.version + 1 : 0,
    };
    const problem = wordProblem(next);
    if (problem) return refused(problem);
    const unsaved = await writeSaved((saved) => (before ? saved.map((g) => (g.id === next.id ? next : g)) : [...saved, next]));
    if (unsaved === undefined) return refused("ShowSteward could not save it on this computer. Try again.");
    const rewardWords = await syncReward(before, next);
    log.info(before ? "a giveaway was changed" : "a giveaway was made", { by: by.kind });
    tell();
    if (unsaved && before) return refused(unsaved);
    return ok(unsaved ?? rewardWords ?? "Saved.", next.id);
  }

  async function remove(id: string): Promise<GiveawaysResult> {
    const g = savedById(id);
    if (!g) return ok("Deleted.", null);
    if (open()?.giveaway === id) return refused(`${g.name} is running. End or cancel it on the dashboard first.`);
    let left = false;
    if (g.enter.reward.id && deps.rewards) {
      try {
        await deps.rewards.remove(g.enter.reward.id);
      } catch (err) {
        left = true;
        log.warn("a giveaway's reward was not deleted from Twitch", { error: String(err) });
      }
    }
    const unsaved = await writeSaved((saved) => saved.filter((x) => x.id !== id));
    if (unsaved === undefined) return refused("ShowSteward could not save it on this computer. Try again.");
    tell();
    return ok(unsaved ?? (left ? `${g.name} deleted. Its reward couldn't be deleted from Twitch: delete it in Channel rewards.` : `${g.name} deleted.`), null);
  }

  async function duplicate(id: string): Promise<GiveawaysResult> {
    const g = savedById(id);
    if (!g) return refused("This giveaway has been deleted.", true);
    if (data().saved.length >= GIVEAWAY_LIMITS.saved) return refused(`You have ${GIVEAWAY_LIMITS.saved} giveaways, the most there can be. Delete one first.`);
    const end = " (copy)";
    const copy: GiveawaySetup = {
      ...g,
      id: newId("gv"),
      name: `${g.name.slice(0, GIVEAWAY_LIMITS.name - end.length)}${end}`,
      enter: { ...g.enter, reward: { ...g.enter.reward, on: false, id: null } },
      lastRun: null,
      version: 0,
    };
    const unsaved = await writeSaved((saved) => [...saved, copy]);
    if (unsaved === undefined) return refused("ShowSteward could not save it on this computer. Try again.");
    tell();
    return ok(unsaved ?? `${copy.name} added.`, copy.id);
  }

  async function saveSettings(settings: GiveawaySettings): Promise<GiveawaysResult> {
    const unsaved = await writeSaved((saved) => saved, settings);
    if (unsaved === undefined) return refused("ShowSteward could not save it on this computer. Try again.");
    tell();
    return unsaved ? refused(unsaved) : ok("Saved.");
  }

  // ---------------------------------------------------------------- running one

  function newLive(setup: GiveawaySetup, kind: "entries" | "pick", by: GiveawayActor, pretend: Live["pretend"], prize: string): Live {
    return {
      run: newId("gr"),
      giveaway: kind === "pick" ? null : setup.id,
      name: kind === "pick" ? "Picked from chat" : setup.name,
      prize,
      how: setup.how,
      kind,
      phase: "open",
      openedAt: now(),
      endsAt: null,
      setup,
      entries: new Map(),
      chatters: [],
      recent: [],
      winners: [],
      hidden: new Set(),
      leftOut: new Set(),
      stillInChat: null,
      drawingUntil: null,
      picking: false,
      drawing: null,
      wheelNo: null,
      by: giveawayActorWords(by, by.kind === "mod" && by.via === "chat" ? "open" : undefined),
      actor: by,
      pretend,
      restored: false,
      endedEarly: false,
      cancelled: null,
      rewardId: null,
      pinned: null,
      shown: null,
      replied: new Set(),
      messages: [],
      timers: { close: TIMER_NEVER, remind: TIMER_NEVER, draw: TIMER_NEVER, card: TIMER_NEVER, pretend: TIMER_NEVER, claims: new Map() },
    };
  }

  function clearTimers(l: Live): void {
    l.timers.close();
    l.timers.remind();
    l.timers.draw();
    l.timers.pretend();
    for (const off of l.timers.claims.values()) off();
    l.timers.claims.clear();
    l.timers.close = l.timers.remind = l.timers.draw = l.timers.pretend = TIMER_NEVER;
  }

  const minuteMs = deps.closeMinuteMs ?? (() => 60_000);
  /** The close timer and the reminders, from `endsAt` and the giveaway's "Remind chat every". */
  function armOpen(l: Live): void {
    l.timers.close();
    l.timers.remind();
    l.timers.close = l.timers.remind = TIMER_NEVER;
    if (l.endsAt !== null) {
      const run = l.run;
      l.timers.close = setTimer(() => {
        if (live?.run === run && live.phase === "open") void closeEntries(live, null);
      }, l.endsAt - now());
    }
    const every = l.setup.timer.remindMinutes;
    if (every) {
      const run = l.run;
      const tick = (): void => {
        if (live?.run !== run || live.phase !== "open") return;
        sayLine(live, "reminder");
        live.timers.remind = setTimer(tick, every * 60_000);
      };
      l.timers.remind = setTimer(tick, every * 60_000);
    }
  }

  /** What stops this giveaway running now, in plain words; null when it can run. */
  function runProblem(g: GiveawaySetup, pretend: boolean): string | null {
    const running = open();
    if (running) return `${running.name} is open. One giveaway runs at a time: end or cancel it on the dashboard first.`;
    if (deps.raffleRunning()) return "A Coins raffle is running. Run the giveaway once it has ended.";
    if (!g.prize.trim()) return "Write the prize first.";
    if (!g.enter.command.on && !g.enter.reward.on && !g.enter.anywhere.on) return "Switch on at least one way to enter.";
    if (g.who.who === "only" && !g.who.only.mods && !g.who.only.vips && g.who.only.roles.length === 0)
      return "Choose who can enter under Only…, or pick another Who.";
    if (pretend) return null;
    if (!deps.streamer()) return "Connect Twitch first: there is no channel signed in.";
    const word = wordProblem(g);
    if (word) return word;
    if (g.enter.reward.on && deps.twitch?.canHaveRewards() === false)
      return "Twitch gives channel points to Affiliates and Partners only. Switch the reward off for this giveaway.";
    if (g.enter.reward.on && !deps.rewards) return "The channel point reward needs Twitch connected.";
    if (g.price) {
      if (!deps.points?.on()) return `Entering costs ${currencyName(g.price.currency)}, but viewer points are off. Switch them on, or make it free.`;
      if (!deps.points.currency(g.price.currency)) return "The currency its price is in has been deleted. Choose another.";
    }
    return null;
  }

  async function openRun(g: GiveawaySetup, by: GiveawayActor, pretend: Live["pretend"]): Promise<GiveawaysResult> {
    const l = newLive(g, "entries", by, pretend, g.prize);
    l.endsAt = g.timer.closeMinutes ? l.openedAt + g.timer.closeMinutes * minuteMs() : null;
    live = l;
    armOpen(l);
    if (!pretend) {
      await writeSaved((saved) => saved.map((x) => (x.id === g.id ? { ...x, lastRun: l.openedAt } : x)));
      await keep();
      void saveHistory(l, "open");
    }
    sayLine(l, "opening");
    if (!pretend && g.pin && deps.pin) {
      const word = ways(g).command ?? (g.enter.anywhere.on ? `"${g.enter.anywhere.word}"` : `the reward "${g.enter.reward.title}"`);
      void deps
        .pin(`Giveaway open: type ${word}`.slice(0, 500))
        .then((id) => {
          if (live?.run === l.run && live.phase === "open") live.pinned = id;
          else if (id) void deps.unpin?.(id);
        })
        .catch((err: unknown) => log.warn("the giveaway's message was not pinned", { error: String(err) }));
    }
    if (!pretend && g.enter.reward.on) {
      const rewardId = await rewardPaused(g, false);
      if (live?.run === l.run) l.rewardId = rewardId;
      if (live?.run === l.run && l.phase !== "open" && rewardId)
        void rewardPaused({ ...g, enter: { ...g.enter, reward: { ...g.enter.reward, id: rewardId } } }, true);
      await keep();
    }
    publish(l, GIVEAWAY_EVENTS.opened, { giveaway: ref(l), ...(modOf(by) ? { mod: modOf(by) } : {}) });
    note(l, ["Giveaway opened: ", [l.name], ` · by ${byWords(by, "open")}`], by);
    log.info("a giveaway opened", { by: by.kind, pretend: pretend ?? "no" });
    // Try it and a rehearsal both bring pretend entrants: the rehearsal's pretend audience never types the entry word.
    if (pretend !== null) pretendEntrants(l);
    changed();
    return ok(`${l.name} is open.`, g.id);
  }

  async function run(id: string, by: GiveawayActor = YOU): Promise<GiveawaysResult> {
    const g = savedById(id);
    if (!g) return refused("That giveaway has been deleted.", true);
    const running = open();
    // A Run for the one already open does nothing (decks, hotkeys, a rule).
    if (running?.giveaway === id && running.phase === "open") return ok(`${g.name} is open already.`, id);
    const pretend = deps.rehearsing() ? "rehearsal" : null;
    const problem = runProblem(g, pretend !== null);
    if (problem) return refused(problem);
    if (live?.phase === "done") dropDone();
    return openRun(g, by, pretend);
  }

  async function tryIt(id: string): Promise<GiveawaysResult> {
    const g = savedById(id);
    if (!g) return refused("That giveaway has been deleted.", true);
    const problem = runProblem(g, true);
    if (problem) return refused(problem);
    if (live?.phase === "done") dropDone();
    return openRun(g, YOU, "try");
  }

  /** Try it: pretend entrants come in a few at a time, with the shape of real ones (lesson 141). */
  function pretendEntrants(l: Live): void {
    let next = 0;
    const tick = (): void => {
      if (live !== l || l.phase !== "open" || next >= PRETEND_ENTRANTS) return;
      const batch = next === 0 ? 6 : 2;
      for (let i = 0; i < batch && next < PRETEND_ENTRANTS; i++, next++) {
        const name = PRETEND_NAMES[next % PRETEND_NAMES.length]!;
        addEntry(
          l,
          { id: `rehearsal-${900 + next}`, login: name.toLowerCase(), name },
          next % 5 === 4 && l.setup.enter.reward.on ? "reward" : "pretend",
          null,
          null,
        );
      }
      changed();
      l.timers.pretend = setTimer(tick, PRETEND_EVERY_MS);
    };
    tick();
  }

  function dropDone(): void {
    if (!live) return;
    clearTimers(live);
    live.timers.card();
    live = null;
  }

  // ---------------------------------------------------------------- entering

  interface Asker {
    person: GiveawayPerson;
    roles: readonly string[] | undefined;
    isFollower: boolean | undefined;
  }

  const personFrom = (p: EventPerson): GiveawayPerson => ({
    id: p.id.slice(0, 64),
    login: (p.login || p.id).slice(0, 64),
    name: (p.displayName || p.login || p.id).slice(0, 64),
  });

  function neverEnters(person: GiveawayPerson): boolean {
    const login = person.login.toLowerCase();
    const s = deps.streamer();
    const bot = deps.bot();
    if (s && (s.id === person.id || s.login.toLowerCase() === login)) return true;
    if (bot && (bot.id === person.id || bot.login.toLowerCase() === login)) return true;
    return (GIVEAWAY_KNOWN_BOTS as readonly string[]).includes(login) || data().settings.neverEnter.includes(login);
  }

  /** Winners of earlier runs of this saved giveaway (accepted), by user id. */
  function pastWinners(giveaway: string | null): Set<string> {
    if (!giveaway) return new Set();
    return new Set(
      history()
        .filter((r) => r.row.giveaway === giveaway && !r.row.pretend && r.row.outcome === "done")
        .flatMap((r) => r.row.winners.map((w) => w.id)),
    );
  }

  type Judged = { kind: GiveawayRefusal; why: string } | null;
  const no = (kind: GiveawayRefusal, detail?: Parameters<typeof refusalWords>[1]): Judged => ({ kind, why: refusalWords(kind, detail) });

  /**
   * Whether somebody may enter: only free checks, each asked of Twitch once, on entry. Someone Twitch can't answer for
   * is let in (decision 68, S-63): unlike a permission (lesson 31), a check here only narrows a free draw, and the
   * owner chose to let them in rather than turn away a real viewer because Twitch was slow. A pretend entrant is never
   * asked about.
   */
  async function judge(who: GiveawayWhoSettings, asker: Asker, pretend: boolean, leaveOut: Set<string>): Promise<Judged> {
    const { person } = asker;
    // The streamer by their badge too: what they type while rehearsing with no Twitch signed in comes as "You".
    if (neverEnters(person) || asker.roles?.includes("broadcaster") === true) return no("neverEnters");
    if (leaveOut.has(person.id)) return no("pastWinner");
    const roles = asker.roles;
    if (who.who === "followers") {
      if (!pretend && (who.followDays !== null || asker.isFollower !== true)) {
        const at = asker.isFollower === false ? null : await deps.twitch?.followedAt(person.id);
        if (at === null) return no("notFollowing");
        if (at !== undefined && who.followDays !== null) {
          const days = Math.floor((now() - at) / DAY_MS);
          if (days < who.followDays) return no("followAge", { days });
        }
      }
    } else if (who.who === "only") {
      const own = deps.rolesOf?.(person.id) ?? [];
      const hasOwn = who.only.roles.some((r) => own.includes(r));
      const isStreamer = roles?.includes("broadcaster") === true;
      let mod = roles ? roles.includes("moderator") || isStreamer : undefined;
      let vip = roles ? roles.includes("vip") : undefined;
      if (!hasOwn && (who.only.mods || who.only.vips) && (mod === undefined || vip === undefined) && !pretend) {
        const asked = await deps.twitch?.roles(person.id);
        mod = asked?.mod;
        vip = asked?.vip;
      }
      const allowed = hasOwn || (who.only.mods && mod === true) || (who.only.vips && vip === true);
      // Twitch couldn't say whether they are a mod or a VIP: let in.
      const unknown = !hasOwn && ((who.only.mods && mod === undefined) || (who.only.vips && vip === undefined)) && !pretend;
      if (!allowed && !unknown) return no("notInRoles");
    }
    if (who.accountDays !== null && !pretend) {
      const made = await deps.twitch?.createdAt(person.id);
      if (made !== undefined) {
        const days = Math.floor((now() - made) / DAY_MS);
        if (days < who.accountDays) return no("accountAge", { days });
      }
    }
    // Watch time this stream is ShowSteward's own; off stream there is no "this stream" to judge, so it lets in.
    if (who.watchMinutes !== null && !pretend && deps.live() && deps.watchMinutes) {
      const minutes = deps.watchMinutes(person.id) ?? 0;
      if (minutes < who.watchMinutes) return no("watchTime", { minutes });
    }
    return null;
  }

  function addRow(l: Live, person: GiveawayPerson, via: GiveawayVia, refusal: Judged): void {
    l.recent.unshift({ user: person, via, at: now(), refused: refusal ? { kind: refusal.kind, why: refusal.why.slice(0, 120) } : null });
    if (l.recent.length > GIVEAWAY_LIMITS.recent) l.recent.length = GIVEAWAY_LIMITS.recent;
  }

  /** Puts somebody in, with what they paid. */
  function addEntry(l: Live, person: GiveawayPerson, via: GiveawayVia, paid: KeptEntry["paid"], redemption: KeptEntry["redemption"]): void {
    l.entries.set(person.id, { user: person, via, at: now(), paid, redemption });
    addRow(l, person, via, null);
    publish(l, GIVEAWAY_EVENTS.entered, { giveaway: ref(l), user: viewerRef(person), via, count: l.entries.size });
  }

  /** "You're in" or "Not this time", once each per giveaway, only with entry replies on (S-63). */
  function reply(l: Live, person: GiveawayPerson, key: "youreIn" | "notThisTime", replyTo: string | null): void {
    if (!l.setup.replies || l.replied.has(person.id)) return;
    l.replied.add(person.id);
    sayLine(l, key, { user: person.name }, replyTo);
  }

  /**
   * Somebody tried to enter. `redemption`: the reward they redeemed (refunded at once when the entry doesn't count).
   * `pretend`: a rehearsal's pretend viewer (or Try it's): nothing asked of Twitch, nothing taken.
   */
  async function tryEnter(asker: Asker, via: GiveawayVia, redemption: KeptEntry["redemption"], replyTo: string | null, pretend: boolean): Promise<void> {
    const l = open();
    const { person } = asker;
    const refundIt = (why: string): void => {
      // A real viewer's redemption is refunded whatever is running; a pretend one has nothing on Twitch to refund.
      if (redemption) refundOne(redemption.rewardId, redemption.redemptionId, person.name, why, pretend);
    };
    if (!l || l.kind !== "entries") return refundIt("no giveaway is open");
    // A pretend giveaway takes only pretend entrants; a real one never takes a pretend viewer (lesson 140).
    if ((l.pretend !== null) !== pretend) return refundIt("the giveaway is a rehearsal");
    if (l.phase !== "open") {
      addRow(l, person, via, no("closed"));
      refundIt("entries were closed");
      tell();
      return;
    }
    if (l.entries.has(person.id)) {
      // One entry each, whichever way they come in: a second redemption is refunded at once.
      if (redemption) {
        addRow(l, person, via, no("already"));
        refundIt("they were already in");
        tell();
      }
      return;
    }
    if (l.entries.size >= GIVEAWAY_LIMITS.entrants) {
      addRow(l, person, via, no("full"));
      refundIt("the giveaway was full");
      tell();
      return;
    }
    const run = l.run;
    const leave = l.setup.who.leaveOutPastWinners ? pastWinners(l.giveaway) : new Set<string>();
    let judged: Judged;
    try {
      judged = await judge(l.setup.who, asker, pretend, leave);
    } catch (err) {
      log.warn("an entry could not be checked, so it was let in", { error: String(err) });
      judged = null;
    }
    // Still the same giveaway, still open, and they didn't get in another way meanwhile (lesson 18).
    const still = live;
    if (!still || still.run !== run) return refundIt("the giveaway ended");
    if (still.phase !== "open") {
      addRow(still, person, via, no("closed"));
      refundIt("entries were closed");
      tell();
      return;
    }
    if (still.entries.has(person.id)) {
      if (redemption) refundIt("they were already in");
      return;
    }
    if (judged) {
      addRow(still, person, via, judged);
      refundIt(judged.why);
      if (judged.kind !== "neverEnters" && judged.kind !== "pastWinner") reply(still, person, "notThisTime", replyTo);
      tell();
      return;
    }
    let paid: KeptEntry["paid"] = null;
    const price = still.setup.price;
    if (price && !pretend && deps.points?.on()) {
      const taken = deps.points.take(person, price.currency, price.amount);
      if (!taken.ok) {
        const currency = deps.points.currency(price.currency)?.name ?? "Coins";
        addRow(still, person, via, no("cantPay", { price: `${n(price.amount)} ${currency}` }));
        refundIt("they couldn't pay the price");
        tell();
        return;
      }
      const channel = deps.points.bookOwner?.() ?? null;
      paid = { currency: price.currency, amount: price.amount, ...(channel === null ? {} : { channel }) };
    }
    addEntry(still, person, via, paid, pretend ? null : redemption);
    reply(still, person, "youreIn", replyTo);
    changed();
    // The price is kept with the entry first: if ShowSteward stops before the balance is saved, it is given back.
    await keep();
    if (paid) await deps.points?.flush?.();
  }

  /** The whole-word, any-capitals match of the word anywhere in a message. */
  function hasWord(text: string, word: string): boolean {
    const target = word.toLocaleLowerCase();
    return text
      .toLocaleLowerCase()
      .split(/[^\p{L}\p{N}_]+/u)
      .some((w) => w === target);
  }

  function seen(l: Live, messageId: string | null): boolean {
    if (!messageId) return false;
    if (l.messages.includes(messageId)) return true;
    l.messages.push(messageId);
    if (l.messages.length > 50) l.messages.shift();
    return false;
  }

  function onChat(event: StreamEvent, meta: DeliveryMeta): void {
    const p = payloadOf(event);
    const person = personOf(event);
    if (!person || !USER_ID.test(person.id) || p.fromShowSteward === true || typeof p.text !== "string") return;
    const l = live;
    if (!l) return;
    const messageId = typeof p.messageId === "string" ? p.messageId : null;
    // A winner's answer (D-56): any message from them since the draw.
    const pretend = meta.rehearsal === true;
    if ((l.pretend !== null) === pretend) answered(l, person.id, p.text);
    if (l.phase !== "open" || l.kind !== "entries") return;
    const setup = l.setup;
    if (setup.enter.anywhere.on && hasWord(p.text, setup.enter.anywhere.word)) {
      if (seen(l, messageId)) return;
      void tryEnter({ person: personFrom(person), roles: person.roles, isFollower: person.isFollower }, "word", null, messageId, pretend).catch(
        (err: unknown) => log.warn("an entry failed", { error: String(err) }),
      );
    }
  }

  function answered(l: Live, userId: string, text: string): void {
    let changedAny = false;
    for (const w of l.winners) {
      if (w.user.id !== userId || l.hidden.has(w.place) || (w.state !== "waiting" && w.state !== "answered" && w.state !== "timedOut")) continue;
      const at = now();
      if (w.answeredAt === null) w.answeredAt = at;
      if (w.state === "waiting") w.state = "answered";
      w.chatSince.push({ at, text: text.slice(0, 500) });
      if (w.chatSince.length > GIVEAWAY_LIMITS.chatSince) w.chatSince.shift();
      changedAny = true;
    }
    if (changedAny) {
      tell();
      void keep();
    }
  }

  function onCommand(event: StreamEvent, meta: DeliveryMeta): void {
    const p = payloadOf(event);
    const person = personOf(event);
    if (typeof p.command !== "string" || !person || !USER_ID.test(person.id)) return;
    const word = p.command.toLowerCase();
    const messageId = typeof p.messageId === "string" ? p.messageId : null;
    const pretend = meta.rehearsal === true;
    if (word === GIVEAWAY_MOD_WORD) {
      const args = Array.isArray(p.args) ? p.args.filter((a): a is string => typeof a === "string") : [];
      if (!pretend) void modCommand(person, args, messageId);
      return;
    }
    const l = open();
    if (!l || l.kind !== "entries" || !l.setup.enter.command.on || l.setup.enter.command.word !== word) return;
    // A command of the streamer's own with this word answers instead (it was made after the giveaway ran).
    const owner = deps.words?.owner(word, { kinds: OTHER_KINDS });
    if (owner && !(owner.kind === "game" && owner.id === "raffle")) return;
    if (seen(l, messageId)) return;
    void tryEnter({ person: personFrom(person), roles: person.roles, isFollower: person.isFollower }, "command", null, messageId, pretend).catch(
      (err: unknown) => log.warn("an entry failed", { error: String(err) }),
    );
  }

  function onReward(event: StreamEvent, meta: DeliveryMeta): void {
    const p = payloadOf(event);
    const reward = p.reward as { id?: unknown } | undefined;
    const person = personOf(event);
    if (typeof reward?.id !== "string" || !person) return;
    const rewardId = reward.id;
    const redemption = { rewardId, redemptionId: typeof p.redemptionId === "string" ? p.redemptionId : event.id };
    const pretend = meta.rehearsal === true;
    const l = open();
    const ours = l && l.kind === "entries" && (l.rewardId === rewardId || l.setup.enter.reward.id === rewardId);
    if (!ours) {
      // A saved giveaway's reward redeemed while it isn't open: the points go back.
      const owner = data().saved.find((g) => g.enter.reward.id === rewardId);
      if (owner) refundOne(rewardId, redemption.redemptionId, person.displayName || person.login, "the giveaway isn't open", pretend);
      return;
    }
    void tryEnter({ person: personFrom(person), roles: person.roles, isFollower: person.isFollower }, "reward", redemption, null, pretend).catch(
      (err: unknown) => log.warn("an entry failed", { error: String(err) }),
    );
  }

  // ---------------------------------------------------------------- closing, opening again, reminding, more time

  async function closeEntries(l: Live, by: GiveawayActor | null): Promise<void> {
    if (l.phase !== "open") return;
    l.phase = "closed";
    // Closed now, here: no longer "brought back after a restart" (D-57's banner says that only of one that came back).
    l.restored = false;
    const minutes = l.setup.timer.closeMinutes;
    l.endsAt = null;
    l.timers.close();
    l.timers.remind();
    l.timers.pretend();
    l.timers.close = l.timers.remind = l.timers.pretend = TIMER_NEVER;
    sayLine(l, "closed");
    if (l.pinned) {
      const pinned = l.pinned;
      l.pinned = null;
      void deps.unpin?.(pinned)?.catch((err: unknown) => log.warn("the giveaway's pin was not taken off", { error: String(err) }));
    }
    if (!l.pretend && l.rewardId) void rewardPaused(withReward(l), true);
    publish(l, GIVEAWAY_EVENTS.closed, { giveaway: ref(l), count: l.entries.size, ...(by && modOf(by) ? { mod: modOf(by) } : {}) });
    note(
      l,
      [
        "Entries closed for ",
        [l.prize],
        `: ${n(l.entries.size)} entered · ${by ? `by ${byWords(by, "close")}` : `by itself after ${n(minutes ?? 0)} minute${minutes === 1 ? "" : "s"}`}`,
      ],
      by,
    );
    changed();
    await keep();
  }

  async function close(by: GiveawayActor = YOU): Promise<GiveawaysResult> {
    const l = open();
    if (!l) return refused("No giveaway is running.");
    if (l.phase !== "open") return ok("Entries are closed already.", l.giveaway);
    await closeEntries(l, by);
    return ok(`Entries closed for ${l.name}: ${n(l.entries.size)} entered.`, l.giveaway);
  }

  async function reopen(by: GiveawayActor = YOU): Promise<GiveawaysResult> {
    const l = open();
    if (!l) return refused("No giveaway is running.");
    if (l.phase === "open") return ok(`${l.name} is open already.`, l.giveaway);
    if (l.kind === "pick") return refused("Picking someone in chat has no entries to open.");
    if (beingDrawn(l)) return refused(BEING_DRAWN);
    if (l.phase !== "closed" || l.winners.length > 0) return refused("A winner has been drawn, so entries can't open again.");
    if (deps.raffleRunning()) return refused("A Coins raffle is running. Open it again once the raffle has ended.");
    l.phase = "open";
    l.restored = false;
    l.endsAt = l.setup.timer.closeMinutes ? now() + l.setup.timer.closeMinutes * minuteMs() : null;
    armOpen(l);
    if (!l.pretend && l.setup.enter.reward.on) l.rewardId = (await rewardPaused(withReward(l), false)) ?? l.rewardId;
    note(l, ["Entries open again for ", [l.prize], ` · by ${byWords(by)}`], by);
    changed();
    await keep();
    return ok(`${l.name} is open again.`, l.giveaway);
  }

  function remind(): Promise<GiveawaysResult> {
    const l = open();
    if (!l || l.phase !== "open") return Promise.resolve(refused("No giveaway is open."));
    sayLine(l, "reminder");
    return Promise.resolve(ok(l.pretend ? "A pretend giveaway says nothing in chat." : "Reminder sent.", l.giveaway));
  }

  async function addTime(by: GiveawayActor = YOU): Promise<GiveawaysResult> {
    const l = open();
    if (!l || l.phase !== "open") return refused("No giveaway is open.");
    if (l.endsAt === null) return refused("This giveaway has no timer: close entries by hand.");
    l.endsAt += GIVEAWAY_LIMITS.addMinutes * 60_000;
    armOpen(l);
    note(l, [`${n(GIVEAWAY_LIMITS.addMinutes)} minutes added to `, [l.prize], ` · by ${byWords(by)}`], by);
    changed();
    await keep();
    return ok(`${GIVEAWAY_LIMITS.addMinutes} minutes added.`, l.giveaway);
  }

  // ---------------------------------------------------------------- cancelling

  async function cancel(by: GiveawayActor = YOU): Promise<GiveawaysResult> {
    const l = open();
    if (!l) return refused("No giveaway is running.");
    clearTimers(l);
    l.phase = "done";
    // Coins prices back at once, in ShowSteward.
    let coins = 0;
    let people = 0;
    let later = 0;
    let currency = "Coins";
    const entries = [...l.entries.values()];
    if (!l.pretend) {
      const owed: { user: GiveawayPerson; currency: string; amount: number; channel: string }[] = [];
      for (const e of entries) {
        if (!e.paid || !deps.points?.currency(e.paid.currency)) continue;
        currency = currencyName(e.paid.currency);
        const channel = paidElsewhere(e.paid);
        if (channel !== null) {
          owed.push({ user: e.user, currency: e.paid.currency, amount: e.paid.amount, channel });
          later += e.paid.amount;
          continue;
        }
        deps.points.give(e.user, e.paid.currency, e.paid.amount);
        coins += e.paid.amount;
        people++;
      }
      // The given-back balances are saved before the kept prices go.
      await deps.points?.flush?.();
      if (owed.length > 0) await deps.points?.giveBackLater?.(l.run, owed);
    }
    const withRedemption = l.pretend ? [] : entries.filter((e) => e.redemption);
    const refusedOnes = await resolveAll(withRedemption, "canceled");
    for (const e of entries) e.redemption = null;
    l.cancelled = {
      coins,
      people,
      rewards: withRedemption.length - refusedOnes.length,
      refused: refusedOnes.slice(0, GIVEAWAY_LIMITS.found).map((e) => e.user.name.slice(0, 64)),
    };
    sayLine(l, "cancelled");
    if (l.pinned) void deps.unpin?.(l.pinned)?.catch(() => undefined);
    l.pinned = null;
    if (!l.pretend && l.rewardId) void rewardPaused(withReward(l), true);
    l.shown = null;
    l.timers.card();
    publish(l, GIVEAWAY_EVENTS.cancelled, {
      giveaway: ref(l),
      count: l.kind === "pick" ? l.chatters.length : l.entries.size,
      ...(modOf(by) ? { mod: modOf(by) } : {}),
    });
    const back = [
      ...(coins > 0 ? [`${n(coins)} ${currency} to ${n(people)} ${people === 1 ? "person" : "people"}`] : []),
      ...(l.cancelled.rewards > 0 ? [`${n(l.cancelled.rewards)} redemption${l.cancelled.rewards === 1 ? "" : "s"} refunded`] : []),
    ];
    note(
      l,
      [
        "Giveaway cancelled: ",
        [l.prize],
        back.length > 0 ? ` · ${listWords(back)}` : "",
        later > 0 ? ` · ${n(later)} ${currency} paid on another channel go back once it's signed in again` : "",
        refusedOnes.length > 0 ? ` · Twitch refused to refund ${listWords(l.cancelled.refused)}` : "",
        ` · by ${byWords(by)}`,
      ],
      by,
      refusedOnes.length > 0 ? { warn: true } : {},
    );
    await saveHistory(l, "cancelled");
    changed();
    await keep();
    const wait = later > 0 ? ` ${n(later)} ${currency} were paid on another channel, and go back once it's signed in again.` : "";
    return ok(
      refusedOnes.length > 0
        ? `${l.name} is cancelled. ${n(refusedOnes.length)} redemption${refusedOnes.length === 1 ? "" : "s"} couldn't be refunded: ${listWords(l.cancelled.refused)}.${wait}`
        : wait
          ? `${l.name} is cancelled.${wait}`
          : `${l.name} is cancelled and everything was given back.`,
      l.giveaway,
    );
  }

  // ---------------------------------------------------------------- drawing

  const BEING_DRAWN = "A winner is being drawn now.";
  /** From the press until the winner shows: a second draw, an Accept, an End or an Open again waits for it. A cancel doesn't. */
  const beingDrawn = (l: Live): boolean => l.picking || l.phase === "drawing";

  /** One draw at a time: `work` waits on Twitch and on the disk, and a second press meanwhile would draw beside it. */
  async function whilePicking(l: Live, work: () => Promise<GiveawaysResult>): Promise<GiveawaysResult> {
    l.picking = true;
    try {
      return await work();
    } finally {
      l.picking = false;
    }
  }

  /** Who can still be drawn: everyone in, less those drawn already (won, or passed over by Draw again). */
  function poolOf(l: Live): GiveawayPerson[] {
    const people = l.kind === "pick" ? l.chatters : [...l.entries.values()].map((e) => e.user);
    return people.filter((p) => !l.leftOut.has(p.id));
  }

  /** What Twitch says about a winner at the draw (D-56): following, account age. Nothing is asked for a pretend one. */
  async function factsOf(l: Live, person: GiveawayPerson, inChat: boolean | null): Promise<GiveawayWinner["facts"]> {
    if (l.pretend || !deps.twitch) return { inChat };
    const [followed, made] = await Promise.all([
      deps.twitch.followedAt(person.id).catch(() => undefined),
      deps.twitch.createdAt(person.id).catch(() => undefined),
    ]);
    return { inChat, ...(followed !== undefined ? { followedAt: followed } : {}), ...(made !== undefined ? { accountCreatedAt: made } : {}) };
  }

  /** Twitch's list of who is in chat now, by id; null when Twitch can't say (nobody is left out then). A pretend giveaway never asks. */
  async function inChatNow(l: Live): Promise<Set<string> | null> {
    if (l.pretend || !deps.twitch) return null;
    try {
      const list = await deps.twitch.chatters();
      return list ? new Set(list.map((c) => c.id)) : null;
    } catch {
      return null;
    }
  }

  /**
   * Picks one person from `pool` with the fair draw. For Pick someone in chat now, the free checks are made on whoever
   * is picked, and somebody who doesn't pass is set aside and the draw made again from the rest: every one who passes
   * has the same chance. Null when nobody can be drawn.
   */
  async function pickOne(l: Live, pool: GiveawayPerson[]): Promise<GiveawayPerson | null> {
    const left = [...pool];
    const checks = l.kind === "pick";
    for (let tries = 0; left.length > 0 && tries < 200; tries++) {
      const at = draw.index(left.length, left);
      const person = left[at]!;
      if (!checks) return person;
      const judged = neverEnters(person)
        ? no("neverEnters")
        : await judge(l.setup.who, { person, roles: undefined, isFollower: undefined }, l.pretend !== null, new Set());
      if (!judged) return person;
      left[at] = left[left.length - 1]!;
      left.pop();
    }
    return null;
  }

  /** `again`: the winner drawn again for. Nothing about them changes until somebody is drawn in their place. */
  async function drawWinners(
    l: Live,
    places: number[],
    by: GiveawayActor,
    look: "card" | "wheel" | null,
    again: GiveawayWinner | null,
  ): Promise<GiveawaysResult> {
    const run = l.run;
    // Cancelled while Twitch was asked (lesson 18): it is still the one on screen, and done.
    const over = (): boolean => live?.run !== run || live.phase === "done";
    const ENDED = "The giveaway ended while the winner was being drawn.";
    const chat = l.setup.winners.inChat || l.kind === "pick" ? await inChatNow(l) : null;
    if (over()) return refused(ENDED);
    let pool = poolOf(l);
    if (chat) {
      l.stillInChat = (l.kind === "pick" ? l.chatters : [...l.entries.values()].map((e) => e.user)).filter((p) => chat.has(p.id)).length;
      if (l.setup.winners.inChat) pool = pool.filter((p) => chat.has(p.id));
    } else l.stillInChat = null;
    if (pool.length === 0) return refused("Nobody left to draw.");
    const inDraw = pool.length;
    const picked: GiveawayPerson[] = [];
    for (const _place of places) {
      const person = await pickOne(
        l,
        pool.filter((p) => !picked.some((x) => x.id === p.id)),
      );
      if (!person) break;
      picked.push(person);
    }
    if (over()) return refused(ENDED);
    if (picked.length === 0) return refused("Nobody left to draw.");
    const facts = await Promise.all(picked.map((p) => factsOf(l, p, chat ? chat.has(p.id) : null)));
    if (over()) return refused(ENDED);
    if (again) passOver(l, again, by);
    const at = now();
    const wantWheel = (look ?? l.setup.drawLook) === "wheel";
    l.wheelNo = wantWheel ? wheelNoFor(l) : null;
    const onWheel = wantWheel && l.wheelNo === null && picked.length === 1;
    const added: GiveawayWinner[] = picked.map((user, i) => ({
      place: places[i]!,
      user,
      state: "waiting",
      drawnAt: at,
      inDraw,
      claimUntil: null,
      answeredAt: null,
      chatSince: [],
      facts: facts[i]!,
    }));
    for (const w of added) {
      l.winners.push(w);
      l.hidden.add(w.place);
      l.leftOut.add(w.user.id);
    }
    // The card's shuffle: up to 30 names in an order from the fair draw, the winner among them. Never the pool's order.
    const others = shuffled(
      draw,
      pool.filter((p) => !picked.some((x) => x.id === p.id)),
    ).slice(0, GIVEAWAY_LIMITS.shuffleNames - 1);
    const shuffle = shuffled(draw, [...others, picked[0]!]).map((p) => p.name.slice(0, 64));
    l.phase = "drawing";
    l.drawing = { places: added.map((w) => w.place), shuffle, winner: picked[0]!.name.slice(0, 64), startedAt: at, onWheel };
    l.drawingUntil = at + GIVEAWAY_DRAW_MS;
    // A pretend giveaway has no redemptions; a real one's are kept until it ends.
    await keep();
    if (over()) return refused(ENDED);
    const reveal = (): void => {
      if (live?.run !== run || live.phase !== "drawing") return;
      revealDrawn(live, added, inDraw, by, again?.user ?? null);
    };
    if (onWheel && deps.spinNames) {
      const names = shuffled(draw, pool).map((p) => p.name.slice(0, 64));
      const landed = names.indexOf(picked[0]!.name.slice(0, 64));
      const spun = deps.spinNames({
        names,
        landed,
        title: l.prize.slice(0, 40) || "Giveaway",
        test: l.pretend !== null,
        rehearsal: l.pretend === "rehearsal",
      });
      if (spun.ok) {
        l.drawingUntil = null;
        // Cancelled: the wheel stops with the giveaway, and never names a winner of nothing.
        l.timers.draw = spun.cancel;
        // The wheels close before this does. The pick is kept, so it is said once: at the next start, when rules and chat hear it.
        void spun.done.then((how) => (how === "closing" ? undefined : reveal()), reveal);
      } else {
        l.wheelNo = spun.reason.slice(0, 200);
        l.drawing.onWheel = false;
        l.timers.draw = setTimer(reveal, GIVEAWAY_DRAW_MS);
      }
    } else l.timers.draw = setTimer(reveal, GIVEAWAY_DRAW_MS);
    changed();
    // The answer never names the winner: screens get them when viewers do.
    return ok(l.drawing.onWheel ? `The names are on the wheel: ${n(inDraw)} in the draw.` : `Drawing from ${n(inDraw)} in the draw.`, l.giveaway);
  }

  /** Draw again found somebody: the one before is passed over, and why is kept for History. */
  function passOver(l: Live, w: GiveawayWinner, by: GiveawayActor): void {
    w.why = w.state === "timedOut" ? "noAnswer" : "passedOver";
    w.state = "redrawn";
    l.timers.claims.get(w.place)?.();
    l.timers.claims.delete(w.place);
    const why = w.why === "noAnswer" ? "didn't answer" : "was passed over";
    note(l, ["Drew again: ", [w.user.name], ` ${why} · by ${byWords(by, "draw")}`], by, { person: personNote(w.user) });
  }

  /** The drawing is over: the winner shows on the panel, the card and in chat at once. */
  function revealDrawn(l: Live, added: GiveawayWinner[], inDraw: number, by: GiveawayActor, againFor: GiveawayPerson | null): void {
    l.phase = "winner";
    l.drawing = null;
    l.drawingUntil = null;
    const at = now();
    const claim = l.kind === "pick" ? null : l.setup.winners.claimSeconds;
    for (const w of added) {
      l.hidden.delete(w.place);
      w.drawnAt = at;
      if (claim) {
        w.claimUntil = at + claim * 1000;
        armClaim(l, w);
      }
      sayLine(l, "winner", { winner: w.user.name, seconds: claim ? n(claim) : "", count: n(inDraw) });
      publish(l, GIVEAWAY_EVENTS.drawn, { giveaway: ref(l), user: viewerRef(w.user), place: w.place, inDraw, ...(modOf(by) ? { mod: modOf(by) } : {}) });
      note(
        l,
        againFor
          ? ["Drew ", [w.user.name], ` from ${n(inDraw)} in the draw, in place of `, [againFor.name], ` · by ${byWords(by, "draw")}`]
          : ["Drew ", [w.user.name], ` from ${n(inDraw)} in the draw · by ${byWords(by, "draw")}`],
        by,
        { person: personNote(w.user) },
      );
    }
    changed();
    void keep();
  }

  function armClaim(l: Live, w: GiveawayWinner): void {
    l.timers.claims.get(w.place)?.();
    if (w.claimUntil === null) return;
    const run = l.run;
    const place = w.place;
    const drawnAt = w.drawnAt;
    l.timers.claims.set(
      place,
      setTimer(() => {
        if (live?.run !== run) return;
        const now_ = live.winners.find((x) => x.place === place && x.drawnAt === drawnAt);
        if (!now_ || now_.state !== "waiting") return;
        // Nothing is drawn again by itself (decision 68): the panel says so and waits.
        now_.state = "timedOut";
        changed();
        void keep();
      }, w.claimUntil - now()),
    );
  }

  /** The places not filled yet, lowest first. A place is filled by a winner not passed over. */
  function freePlaces(l: Live): number[] {
    const filled = new Set(l.winners.filter((w) => w.state !== "redrawn").map((w) => w.place));
    const out: number[] = [];
    for (let p = 1; p <= l.setup.winners.count; p++) if (!filled.has(p)) out.push(p);
    return out;
  }

  const waitingWinner = (w: GiveawayWinner): boolean => w.state === "waiting" || w.state === "answered" || w.state === "timedOut";

  async function drawNow(look: "card" | "wheel" | null, by: GiveawayActor = YOU): Promise<GiveawaysResult> {
    const l = open();
    if (!l) return refused("No giveaway is running.");
    if (beingDrawn(l)) return refused(BEING_DRAWN);
    return whilePicking(l, async () => {
      if (l.phase === "open") await closeEntries(l, by);
      if (live !== l || l.phase === "done") return refused("The giveaway ended.");
      const waiting = l.winners.filter(waitingWinner);
      if (l.setup.winners.mode === "oneByOne" && waiting.length > 0) return refused(`Accept ${waiting[0]!.user.name} or draw again first.`);
      const places = freePlaces(l);
      if (places.length === 0) return refused("Every winner has been drawn.");
      return drawWinners(l, l.setup.winners.mode === "allAtOnce" ? places : places.slice(0, 1), by, look, null);
    });
  }

  async function redraw(place: number | null, by: GiveawayActor = YOU): Promise<GiveawaysResult> {
    const l = open();
    if (!l) return refused("No giveaway is running.");
    if (beingDrawn(l)) return refused(BEING_DRAWN);
    const w = place === null ? l.winners.findLast(waitingWinner) : l.winners.find((x) => x.place === place && waitingWinner(x));
    if (!w) return refused(place === null ? "There is no winner waiting to draw again for." : "That winner isn't waiting any more.");
    const pool = poolOf(l).filter((p) => p.id !== w.user.id);
    if (pool.length === 0) return refused("Nobody left to draw.");
    const done = await whilePicking(l, () => drawWinners(l, [w.place], by, null, w));
    // Nobody could be drawn: how many are still in chat may have changed all the same.
    if (!done.ok) changed();
    return done;
  }

  // ---------------------------------------------------------------- accepting and ending

  async function accept(place: number | null, by: GiveawayActor = YOU): Promise<GiveawaysResult> {
    const l = open();
    if (!l) return refused("No giveaway is running.");
    if (beingDrawn(l)) return refused(BEING_DRAWN);
    const waiting = l.winners.filter((w) => waitingWinner(w) && !l.hidden.has(w.place));
    const chosen = place === null ? (l.setup.winners.mode === "allAtOnce" ? waiting : waiting.slice(-1)) : waiting.filter((w) => w.place === place);
    if (chosen.length === 0) return refused("There is no winner waiting to accept.");
    const showFor = (deps.cardWinnerSeconds() ?? GIVEAWAY_WINNER_SECONDS[1]) * 1000;
    for (const w of chosen) {
      w.state = "accepted";
      l.timers.claims.get(w.place)?.();
      l.timers.claims.delete(w.place);
      sayLine(l, "accepted", { winner: w.user.name });
      publish(l, GIVEAWAY_EVENTS.accepted, { giveaway: ref(l), user: viewerRef(w.user), place: w.place, ...(modOf(by) ? { mod: modOf(by) } : {}) });
      note(l, [[w.user.name], " won ", [l.prize], ` · accepted by ${byWords(by)}`], by, { person: personNote(w.user) });
    }
    const last = chosen[chosen.length - 1]!;
    showAccepted(l, last, showFor);
    const accepted = l.winners.filter((w) => w.state === "accepted").length;
    if (accepted >= l.setup.winners.count) {
      await finish(l, false);
      return ok(chosen.length === 1 ? `${last.user.name} won ${l.prize}.` : `${listWords(chosen.map((w) => w.user.name))} won ${l.prize}.`, l.giveaway);
    }
    l.phase = l.winners.some((w) => waitingWinner(w)) ? "winner" : "closed";
    changed();
    await keep();
    return ok(`${listWords(chosen.map((w) => w.user.name))} accepted. ${n(accepted)} of ${n(l.setup.winners.count)} drawn.`, l.giveaway);
  }

  /** The card's accepted moment, for "How long the winner stays" (S-O30). */
  function showAccepted(l: Live, w: GiveawayWinner, ms: number): void {
    l.timers.card();
    l.shown = { place: w.place, winner: w.user.name.slice(0, 64), until: now() + ms };
    const run = l.run;
    l.timers.card = setTimer(() => {
      if (live?.run !== run) return;
      live.shown = null;
      cardChanged();
      tell();
    }, ms);
  }

  async function end(by: GiveawayActor = YOU): Promise<GiveawaysResult> {
    const l = open();
    if (!l) return refused("No giveaway is running.");
    if (beingDrawn(l)) return refused(BEING_DRAWN);
    const accepted = l.winners.filter((w) => w.state === "accepted").length;
    const waiting = l.winners.find((w) => waitingWinner(w));
    if (waiting) return refused(`Accept ${waiting.user.name} or draw again first.`);
    if (accepted === 0) return refused("Nobody has been accepted yet. Draw a winner, or cancel the giveaway.");
    l.endedEarly = accepted < l.setup.winners.count;
    note(l, ["Ended ", [l.prize], ` with ${n(accepted)} winner${accepted === 1 ? "" : "s"} · by ${byWords(by)}`], by);
    await finish(l, true);
    return ok(`${l.name} ended with ${n(accepted)} winner${accepted === 1 ? "" : "s"}.`, l.giveaway);
  }

  /** Every winner accepted (or "End with N"): redemptions are marked done, History keeps it, the disk copy goes. */
  async function finish(l: Live, _early: boolean): Promise<void> {
    clearTimers(l);
    l.phase = "done";
    l.drawing = null;
    if (l.pinned) void deps.unpin?.(l.pinned)?.catch(() => undefined);
    l.pinned = null;
    if (!l.pretend) {
      const entries = [...l.entries.values()].filter((e) => e.redemption);
      const refusedOnes = await resolveAll(entries, "fulfilled");
      if (refusedOnes.length > 0) log.info("some redemptions were not marked done", { count: refusedOnes.length });
      for (const e of l.entries.values()) e.redemption = null;
      if (l.rewardId) void rewardPaused(withReward(l), true);
    }
    await saveHistory(l, "done");
    changed();
    await keep();
  }

  function dismiss(): Promise<GiveawaysResult> {
    if (!live) return Promise.resolve(ok("", null));
    if (live.phase !== "done") return Promise.resolve(refused("The giveaway is still running."));
    dropDone();
    changed();
    return Promise.resolve(ok("", null));
  }

  // ---------------------------------------------------------------- pick someone in chat now

  async function pick(params: GiveawayPickParams, by: GiveawayActor = YOU): Promise<GiveawaysResult> {
    if (open()) return refused(`${open()!.name} is running. One giveaway runs at a time: end or cancel it on the dashboard first.`);
    if (deps.raffleRunning()) return refused("A Coins raffle is running. Pick someone once it has ended.");
    const pretend = deps.rehearsing() ? "rehearsal" : null;
    if (!pretend && !deps.streamer()) return refused("Connect Twitch first: there is no channel signed in.");
    const who = params.who ?? newGiveaway("gv-pick000").who;
    const setup: GiveawaySetup = {
      ...newGiveaway("gv-pick000", "Picked from chat", params.prize),
      who: { ...who, leaveOutPastWinners: false },
      winners: { count: 1, mode: "oneByOne", inChat: false, claimSeconds: null },
    };
    let chatters: GiveawayPerson[] | null;
    if (pretend) chatters = PRETEND_NAMES.map((name, i) => ({ id: `rehearsal-${800 + i}`, login: name.toLowerCase(), name }));
    else {
      try {
        chatters = (await deps.twitch?.chatters()) ?? null;
      } catch {
        chatters = null;
      }
    }
    if (!chatters) return refused("Twitch didn't say who is in your chat. Try again in a moment.");
    if (open()) return refused("Another giveaway started meanwhile.");
    if (live?.phase === "done") dropDone();
    const l = newLive(setup, "pick", by, pretend, params.prize);
    l.phase = "closed";
    l.chatters = chatters.filter((c) => !neverEnters(c)).slice(0, GIVEAWAY_LIMITS.entrants);
    l.stillInChat = l.chatters.length;
    live = l;
    const opened = async (): Promise<void> => {
      note(l, [`Pick someone in chat: ${n(l.chatters.length)} in chat · by ${byWords(by)}`], by);
      await keep();
      changed();
    };
    if (!params.draw) {
      await opened();
      return ok(`${n(l.chatters.length)} in your chat now.`, null);
    }
    return whilePicking(l, async () => {
      await opened();
      if (l.chatters.length === 0) return refused("Nobody is in your chat to pick from.");
      return drawWinners(l, [1], by, "card", null);
    });
  }

  // ---------------------------------------------------------------- !giveaway for mods and the streamer

  async function modCommand(person: EventPerson, args: readonly string[], replyTo: string | null): Promise<void> {
    if (!data().settings.modCommands) return;
    const roles = person.roles ?? [];
    const streamer = roles.includes("broadcaster");
    if (!streamer && !roles.includes("moderator")) return;
    // A command of the streamer's own called !giveaway answers instead.
    const owner = deps.words?.owner(GIVEAWAY_MOD_WORD, { kinds: OTHER_KINDS });
    if (owner) return;
    const by: GiveawayActor = streamer
      ? YOU
      : { kind: "mod", login: person.login.slice(0, 25), name: (person.displayName || person.login).slice(0, 64), via: "chat" };
    const what = (args[0] ?? "").toLowerCase();
    let result: GiveawaysResult;
    if (what === "open") {
      const start = args.slice(1).join(" ").trim().toLowerCase();
      const saved = data().saved;
      const g = start ? saved.find((x) => x.name.toLowerCase().startsWith(start)) : [...saved].sort((a, b) => (b.lastRun ?? -1) - (a.lastRun ?? -1))[0];
      if (!g) result = refused(start ? `There is no giveaway whose name starts with "${start}".` : "There is no saved giveaway to open.");
      else result = await run(g.id, by);
    } else if (what === "close") result = await close(by);
    else if (what === "draw") result = await drawNow(null, by);
    else return;
    if (!result.ok) {
      note(live, [`!giveaway ${what} by `, [by.kind === "mod" ? by.name : "you"], `: ${result.reason}`], by, { warn: true });
      deps.say(`@${person.displayName || person.login} ${result.reason}`.slice(0, 500), replyTo).catch(() => undefined);
    }
  }

  // ---------------------------------------------------------------- the card (O-32)

  function cardValue(): GiveawayOnStream {
    const l = live;
    if (!l) return null;
    const test = l.pretend !== null;
    const base = { id: l.run, prize: l.prize.slice(0, GIVEAWAY_LIMITS.prize) };
    if (l.shown && l.shown.until > now()) {
      return { phase: "accepted", ...base, winner: l.shown.winner, place: l.shown.place, of: l.setup.winners.count, showUntil: l.shown.until, test };
    }
    if (l.phase === "done") return null;
    if (l.phase === "open") {
      const last = [...l.entries.values()].slice(-10).reverse();
      const w = ways(l.setup);
      return {
        phase: "open",
        ...base,
        openedAt: l.openedAt,
        endsAt: l.endsAt,
        count: l.entries.size,
        last: last.map((e) => ({ name: e.user.name.slice(0, 64), at: e.at })),
        enter: { command: w.command, reward: w.reward?.title ?? null, word: w.word },
        who: cardWhoWords(l.setup.who, roleName),
        test,
      };
    }
    const count = l.kind === "pick" ? l.chatters.length : l.entries.size;
    if (l.phase === "drawing" && l.drawing) {
      return {
        phase: "drawing",
        ...base,
        count,
        shuffle: l.drawing.shuffle,
        winner: l.drawing.winner,
        startedAt: l.drawing.startedAt,
        onWheel: l.drawing.onWheel,
        test,
      };
    }
    if (l.phase === "winner") {
      const w = l.winners.findLast((x) => waitingWinner(x) && !l.hidden.has(x.place));
      if (w) return { phase: "winner", ...base, winner: w.user.name.slice(0, 64), claimUntil: w.claimUntil, place: w.place, of: l.setup.winners.count, test };
    }
    return { phase: "closed", ...base, count, test };
  }

  // ---------------------------------------------------------------- reading

  function find(text: string): GiveawayFound {
    const l = live;
    if (!l) return [];
    const q = text.trim().toLowerCase();
    const people = l.kind === "pick" ? l.chatters.map((user) => ({ user, via: "chat" as const, at: l.openedAt })) : [...l.entries.values()];
    return people
      .filter((e) => !q || e.user.name.toLowerCase().includes(q) || e.user.login.toLowerCase().includes(q))
      .slice(-GIVEAWAY_LIMITS.found)
      .reverse()
      .map((e) => ({ user: e.user, via: e.via, at: e.at, refused: null }));
  }

  function entrants(runId: string): GiveawayEntrants {
    const kept = history().find((r) => r.row.run === runId);
    if (!kept) {
      const l = live;
      if (l?.run === runId) {
        const won = new Set(l.winners.filter((w) => w.state === "accepted").map((w) => w.user.id));
        return {
          run: runId,
          prize: l.prize.slice(0, GIVEAWAY_LIMITS.prize),
          entrants: [...l.entries.values()].map((e) => ({ user: e.user, via: e.via, at: e.at, won: won.has(e.user.id) })),
        };
      }
      return { run: runId, prize: "", entrants: null };
    }
    const won = new Set(kept.row.winners.map((w) => w.id));
    // The giveaway open now: its list is with the entries, not yet in History.
    if (live?.run === runId && live.phase !== "done") {
      return {
        run: runId,
        prize: kept.row.prize,
        entrants: [...live.entries.values()].map((e) => ({ user: e.user, via: e.via, at: e.at, won: won.has(e.user.id) })),
      };
    }
    return { run: runId, prize: kept.row.prize, entrants: kept.entrants ? kept.entrants.map((e) => ({ ...e, won: won.has(e.user.id) })) : null };
  }

  function viewer(userId: string): GiveawayViewer {
    const runs = history().filter((r) => !r.row.pretend);
    const entered = runs.filter((r) => r.entrants?.some((e) => e.user.id === userId) || r.row.winners.some((w) => w.id === userId)).length;
    const won = runs
      .filter((r) => r.row.outcome === "done" && r.row.winners.some((w) => w.id === userId))
      .map((r) => ({ prize: r.row.prize, at: r.row.at }))
      .slice(0, GIVEAWAY_LIMITS.history);
    return { entered, won };
  }

  function winnerIds(): ReadonlySet<string> {
    return new Set(
      history()
        .filter((r) => !r.row.pretend && r.row.outcome === "done")
        .flatMap((r) => r.row.winners.map((w) => w.id)),
    );
  }

  async function forgetViewer(userId: string): Promise<void> {
    const scrub = (people: GiveawayPerson[]): GiveawayPerson[] => people.filter((p) => p.id !== userId);
    await writeHistory((runs) =>
      runs.map((r) => ({
        row: { ...r.row, winners: scrub(r.row.winners), redrawn: scrub(r.row.redrawn) },
        entrants: r.entrants ? r.entrants.filter((e) => e.user.id !== userId) : null,
      })),
    );
    tell();
  }

  async function clearHistory(): Promise<GiveawaysResult> {
    try {
      // Everything about who entered goes from this computer, backups included.
      await deps.settings.update(giveawayHistoryArea, (h) => ({ runs: h.runs.filter((r) => r.row.outcome === "open" && r.row.run === live?.run) }));
    } catch {
      return refused("ShowSteward could not clear it on this computer. Try again.");
    }
    tell();
    return ok("History cleared.");
  }

  async function saveCsv(path: string): Promise<GiveawayCsvResult> {
    if (!deps.writeFile) return { ok: false, reason: "This copy of ShowSteward can't save files." };
    const { text, rows } = giveawaysCsv(history());
    try {
      await deps.writeFile(path, text);
    } catch (err) {
      log.warn("the giveaways CSV could not be saved", { error: err instanceof Error ? err.message : String(err) });
      return { ok: false, reason: "The file couldn't be saved there. Choose another folder." };
    }
    return { ok: true, rows, message: `Saved ${n(rows)} row${rows === 1 ? "" : "s"}.` };
  }

  // ---------------------------------------------------------------- starting and stopping

  /** A giveaway kept from before ShowSteward closed: open again with its entries, or closed when it is too old. */
  async function restore(frozen: KeptNow): Promise<void> {
    // What the settings store gives back is frozen; the giveaway's winners, entries and chatters change as it goes on.
    const kept = structuredClone(frozen);
    const saved = savedById(kept.giveaway);
    const winners = { count: kept.winnersWanted, mode: kept.mode, claimSeconds: kept.claimSeconds };
    // As it was run: its saved giveaway may have been changed since. One kept before this was written has only the saved one to go by.
    const setup: GiveawaySetup =
      kept.setup ??
      (saved
        ? { ...saved, winners: { ...saved.winners, ...winners } }
        : {
            ...newGiveaway(kept.giveaway ?? "gv-pick000", kept.name || "Giveaway", kept.prize),
            winners: { ...winners, inChat: kept.kind === "entries" },
          });
    const l = newLive(setup, kept.kind, YOU, null, kept.prize);
    l.run = kept.run;
    l.name = kept.name;
    l.how = kept.how;
    l.openedAt = kept.openedAt;
    l.by = kept.by;
    l.entries = new Map(kept.entries.map((e) => [e.user.id, e]));
    l.chatters = kept.chatters;
    l.winners = kept.winners;
    l.leftOut = new Set(kept.leftOut);
    l.rewardId = kept.rewardId;
    l.endedEarly = kept.endedEarly;
    l.restored = true;
    l.recent = [...kept.entries]
      .slice(-GIVEAWAY_LIMITS.recent)
      .reverse()
      .map((e) => ({ user: e.user, via: e.via, at: e.at, refused: null }));
    const age = now() - kept.savedAt;
    live = l;
    if (kept.phase === "open" && age <= RESTORE_OPEN_MS) {
      // The time it had left starts again from now (D-57).
      l.phase = "open";
      l.endsAt = kept.endsAt !== null ? now() + Math.max(0, kept.endsAt - kept.savedAt) : null;
      armOpen(l);
      note(l, [[l.name], ` is still open: it was open when ShowSteward closed. ${n(l.entries.size)} entries are kept.`], null);
    } else if (kept.phase === "open") {
      // Too long ago to go on by itself (lesson 118): it waits, closed, for the streamer.
      l.phase = "closed";
      l.endsAt = null;
      note(l, [[l.name], " was open when ShowSteward closed, long ago: entries are closed. Draw a winner or cancel it."], null);
    } else if (kept.phase === "drawing") {
      // The pick was made and kept before the drawing showed: it shows now.
      l.phase = "drawing";
      // Only those: the others were said before it closed.
      const last = Math.max(...l.winners.map((w) => w.drawnAt));
      const shown = l.winners.filter((w) => w.state === "waiting" && w.drawnAt === last);
      revealDrawn(l, shown, shown[0]?.inDraw ?? l.entries.size, YOU, null);
    } else l.phase = kept.phase === "done" ? "closed" : kept.phase;
    if (l.phase !== "open") {
      for (const w of l.winners) {
        if (w.state !== "waiting" || w.claimUntil === null) continue;
        if (w.claimUntil <= now()) w.state = "timedOut";
        else armClaim(l, w);
      }
    }
    // The reward: on while open, paused otherwise. Redemptions made while ShowSteward was closed are handled now.
    if (l.rewardId && deps.rewards) {
      const own = withReward(l);
      void rewardPaused({ ...own, enter: { ...own.enter, reward: { ...own.enter.reward, on: true } } }, l.phase !== "open");
      try {
        const waiting = await deps.rewards.waiting(l.rewardId);
        const known = new Set([...l.entries.values()].flatMap((e) => (e.redemption ? [e.redemption.redemptionId] : [])));
        for (const r of waiting ?? []) {
          if (known.has(r.redemptionId)) continue;
          const redemption = { rewardId: l.rewardId, redemptionId: r.redemptionId };
          if (l.phase === "open") await tryEnter({ person: r.user, roles: undefined, isFollower: undefined }, "reward", redemption, null, false);
          else refundOne(l.rewardId, r.redemptionId, r.user.name, "ShowSteward closed before the draw", false);
        }
      } catch (err) {
        log.warn("the giveaway's waiting redemptions could not be read", { error: String(err) });
      }
    }
    log.info("a giveaway kept from before was brought back", { phase: l.phase, entries: l.entries.size });
    changed();
    await keep();
  }

  async function start(): Promise<void> {
    if (started) return;
    started = true;
    offs.push(
      deps.settings.subscribe(giveawaysArea, () => tell()),
      deps.settings.subscribe(giveawayHistoryArea, () => tell()),
    );
    const kept = deps.settings.get(giveawayNowArea).now;
    // A row History still shows as open, for a giveaway that isn't kept any more, ended when ShowSteward closed.
    const stale = history().filter((r) => r.row.outcome === "open" && r.row.run !== kept?.run);
    if (stale.length > 0)
      await writeHistory((runs) => runs.map((r) => (stale.some((s) => s.row.run === r.row.run) ? { ...r, row: { ...r.row, outcome: "cancelled" } } : r)));
    if (kept && !live) await restore(kept);
  }

  async function stop(): Promise<void> {
    started = false;
    for (const off of offs.splice(0)) off();
    const l = live;
    if (!l) return;
    clearTimers(l);
    l.timers.card();
    if (l.pretend) {
      live = null;
      return;
    }
    // Kept on disk for the next start; the reward is paused so nobody pays while ShowSteward is closed.
    await keep();
    if (l.rewardId && l.phase === "open") await rewardPaused(withReward(l), true).catch(() => null);
    live = null;
  }

  return {
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    save,
    remove: (id) => remove(id),
    duplicate: (id) => duplicate(id),
    saveSettings,
    run,
    tryIt,
    pick,
    close,
    reopen,
    remind: () => remind(),
    addTime,
    cancel,
    draw: (params, by) => drawNow(params.look, by),
    accept: (params, by) => accept(params.place, by),
    redraw: (params, by) => redraw(params.place, by),
    end,
    dismiss,
    async endRehearsal() {
      const l = open();
      if (l?.pretend === "rehearsal") await cancel(YOU);
    },
    find,
    history: () => history().map((r) => r.row),
    entrants,
    clearHistory,
    saveCsv,
    viewer,
    winnerIds,
    forgetViewer,
    isOpen: () => open() !== null,
    neverEnters: (person) => neverEnters({ id: person.id, login: person.login, name: person.login }),
    heard(event, meta) {
      if (meta.test) return;
      try {
        if (event.type === "chat.message") onChat(event, meta);
        else if (event.type === "chat.command") onCommand(event, meta);
        else if (event.type === "twitch.reward.redeemed") onReward(event, meta);
      } catch (err) {
        log.warn("a giveaway event failed", { type: event.type, error: err instanceof Error ? err.message : String(err) });
      }
    },
    heardOther(message) {
      // Shared chat (S-62): another channel's viewer, only with "Let viewers from the other channels enter" on.
      const l = open();
      if (!l || l.phase !== "open" || l.kind !== "entries" || l.pretend) return;
      const person: GiveawayPerson = { id: message.user.id.slice(0, 64), login: message.user.login.slice(0, 64), name: message.user.name.slice(0, 64) };
      const text = message.text;
      const cmd = l.setup.enter.command.on && new RegExp(`^!${l.setup.enter.command.word}(?![\\p{L}\\p{N}_])`, "iu").test(text.trim());
      const word = l.setup.enter.anywhere.on && hasWord(text, l.setup.enter.anywhere.word);
      if (!cmd && !word) return;
      if (!data().settings.sharedChat) {
        if (!l.entries.has(person.id)) {
          addRow(l, person, cmd ? "command" : "word", no("otherChannel"));
          tell();
        }
        return;
      }
      if (seen(l, message.messageId)) return;
      void tryEnter({ person, roles: undefined, isFollower: undefined }, cmd ? "command" : "word", null, null, false).catch((err: unknown) =>
        log.warn("an entry failed", { error: String(err) }),
      );
    },
    withGiveaway(playerState) {
      if (!playerState.layout.widgets.some((w) => w.type === GIVEAWAY_CARD_WIDGET)) return playerState;
      const value = cardValue();
      return withLive(playerState, GIVEAWAY_CARD_WIDGET, () => ({ [GIVEAWAY_CARD_PROP]: value }));
    },
    onCard(listener) {
      cardListeners.add(listener);
      return () => void cardListeners.delete(listener);
    },
    refresh: () => tell(),
    start,
    stop,
  };
}
