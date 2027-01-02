/**
 * Viewer points and games (decision records 34 and 60; mock-ups S-50, S-51, S-13 "Costs points", D-09):
 * the shapes behind the `points.*` and `games.*` methods and their topics. What goes on stream is in
 * points-on-stream.ts.
 *
 * - Currencies are named by the streamer; a new copy has one, Coins, earning the drawn amounts. The first
 *   can't be deleted, and two can't share a name. Each has its own earning, chat commands and balances.
 * - Balances are kept by Twitch user id, so a new name keeps them. Points never go below 0.
 * - Earning counts only while live. Games run only while live and while points are on.
 * - The games' chat lines start from ready-made sets; only the lines the streamer changed are kept, so
 *   "Start from" swaps the rest and a changed line stays.
 */
import { z } from "zod";
import { currencyNameSchema } from "./points-on-stream.js";

export const POINTS_LIMITS = {
  /** Currencies kept (the importer's limit too). */
  currencies: 10,
  /** Viewers with a balance, per currency. */
  balances: 200_000,
  /** The most points one viewer can have. */
  points: 1_000_000_000_000,
  /** The most a single earning setting gives. */
  earn: 1_000_000,
  /** Minutes between watching or chatting payments. */
  minutes: { min: 1, max: 1440 },
  /** "Subscribers earn faster": times as many. */
  subTimes: { min: 1, max: 10 },
  /** One chat line the games or commands say (Twitch cuts longer messages). */
  line: 400,
  /** Names in "Nobody earns". */
  nobodyEarns: 50,
  /** Twitch's longest login. */
  login: 25,
  /** Rows one `points.list` answer holds; `found` says how many there are in all. */
  shown: 200,
  /** The longest search. */
  find: 100,
  /** A command word, without the "!". */
  word: 50,
} as const;

/** A currency's id: "coins". */
export const currencyIdSchema = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/, "not a currency id");
/** A Twitch user id as ShowSteward keeps it. */
export const pointsUserIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "not a Twitch user id");
/** A chat command's word, lower case, without the "!". */
export const pointsWordSchema = z.string().regex(/^[a-z0-9_]{1,50}$/, "Use letters, digits or _, with no spaces.");

const whole = (min: number, max: number, what: string) =>
  z
    .number()
    .int(`${what}: write a whole number.`)
    .min(min, `${what}: write a number from ${min.toLocaleString("en-GB")} to ${max.toLocaleString("en-GB")}.`)
    .max(max, `${what}: write a number from ${min.toLocaleString("en-GB")} to ${max.toLocaleString("en-GB")}.`);
const earnAmount = (what: string) => whole(0, POINTS_LIMITS.earn, what);
const minutes = (what: string) => whole(POINTS_LIMITS.minutes.min, POINTS_LIMITS.minutes.max, what);
const points = z.number().int().min(0).max(POINTS_LIMITS.points);

// ---------------------------------------------------------------- earning (S-50 "How viewers earn")

/**
 * How one currency is earned. `amount` every `everyMinutes` minutes is watching, as the importer has always
 * kept it ("watching as Firebot had it").
 */
export const pointsEarnShape = z.strictObject({
  /** Watching: to everyone Twitch lists as in chat, every `everyMinutes` minutes while live. */
  amount: earnAmount("Watching"),
  everyMinutes: minutes("Minutes between watching"),
  /** Chatting: on top of watching, to anyone who said something since the last one, at most once in `everyMinutes`. */
  chat: z.strictObject({ amount: earnAmount("Chatting"), everyMinutes: minutes("Minutes between chatting") }),
  /** Subscribers get this many times as much for watching and chatting, any tier. */
  subTimes: whole(POINTS_LIMITS.subTimes.min, POINTS_LIMITS.subTimes.max, "Subscribers earn faster"),
  follow: earnAmount("A follow"),
  /** A sub or resub, to the one who subscribed. */
  sub: earnAmount("A sub or resub"),
  /** To the gifter, for each sub gifted. Anonymous gifts earn nothing. */
  giftPerSub: earnAmount("Gift subs"),
  /** For every 100 bits. Anonymous cheers earn nothing. */
  cheerPer100: earnAmount("Cheering"),
  /** To the channel who raids. */
  raid: earnAmount("A raid"),
  /** For every 1 of the streamer's donation currency (S-50 "for every £1"). */
  donationPerUnit: earnAmount("A donation"),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface PointsEarn extends z.output<typeof pointsEarnShape> {}
export const pointsEarnSchema: z.ZodType<PointsEarn, PointsEarn> = pointsEarnShape;

/** Decision record 60, "After the drawings": a new copy's amounts. */
export const POINTS_STARTING_EARN: PointsEarn = {
  amount: 10,
  everyMinutes: 5,
  chat: { amount: 2, everyMinutes: 5 },
  subTimes: 2,
  follow: 50,
  sub: 250,
  giftPerSub: 100,
  cheerPer100: 10,
  raid: 100,
  donationPerUnit: 20,
};

/** A second currency earns nothing until it is set ("Gems added. It earns nothing until you set it"). */
export const POINTS_NOTHING_EARNED: PointsEarn = {
  amount: 0,
  everyMinutes: 5,
  chat: { amount: 0, everyMinutes: 5 },
  subTimes: 1,
  follow: 0,
  sub: 0,
  giftPerSub: 0,
  cheerPer100: 0,
  raid: 0,
  donationPerUnit: 0,
};

// ---------------------------------------------------------------- chat commands (S-50 "Chat commands")

export const POINTS_COMMANDS = ["points", "give", "add", "remove", "set"] as const;
export type PointsCommand = (typeof POINTS_COMMANDS)[number];
/** !points and !give can be for everyone or followers; !addpoints, !removepoints and !setpoints are for mods and you. */
export const POINTS_COMMAND_WHO = ["everyone", "followers"] as const;
export type PointsCommandWho = (typeof POINTS_COMMAND_WHO)[number];

export const pointsCommandSchema = z.strictObject({
  word: pointsWordSchema,
  /** Only !points and !give use it; the others are for mods and the streamer. */
  who: z.enum(POINTS_COMMAND_WHO),
  on: z.boolean(),
});
export type PointsCommandSettings = z.output<typeof pointsCommandSchema>;
export const pointsCommandsShape = z.strictObject({
  points: pointsCommandSchema,
  give: pointsCommandSchema,
  add: pointsCommandSchema,
  remove: pointsCommandSchema,
  set: pointsCommandSchema,
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface PointsCommands extends z.output<typeof pointsCommandsShape> {}
export const pointsCommandsSchema: z.ZodType<PointsCommands, PointsCommands> = pointsCommandsShape;

/** The first currency's command words; another currency's are made from its id ("gems", "givegems"). */
export function pointsCommandWords(first: boolean, id: string): Record<PointsCommand, string> {
  if (first) return { points: "points", give: "give", add: "addpoints", remove: "removepoints", set: "setpoints" };
  const base = id.replace(/_/g, "").slice(0, 30) || "points";
  return { points: base, give: `give${base}`, add: `add${base}`, remove: `remove${base}`, set: `set${base}` };
}

/** A currency's commands as a new copy has them: the first currency's on, another's off until switched on. */
export function startingPointsCommands(first: boolean, id: string): PointsCommands {
  const words = pointsCommandWords(first, id);
  const one = (c: PointsCommand): PointsCommandSettings => ({ word: words[c], who: "everyone", on: first });
  return { points: one("points"), give: one("give"), add: one("add"), remove: one("remove"), set: one("set") };
}

// ---------------------------------------------------------------- what the commands say (S-50 "Change what they say")

export const POINTS_LINES = ["points", "noPoints", "gave", "giveShort", "giveHow", "noOne", "notAsked", "added", "removed", "set", "changeHow"] as const;
export type PointsLine = (typeof POINTS_LINES)[number];

/** S-50 "What chat sees", and the lines it doesn't draw. */
export const POINTS_READY_LINES: Readonly<Record<PointsLine, string>> = {
  points: "{user} has {balance} {currency}, {place} of {count}.",
  noPoints: "{user} has no {currency} yet. They come with watching while I'm live.",
  gave: "{user} gave {target} {points} {currency}.",
  giveShort: "{user}, you have {balance} {currency}, not enough to give {points}.",
  giveHow: "{user}, type {command} @name and an amount.",
  // !give and the mods' commands ask Twitch who a name is (PTS5-5): one Twitch has nobody by, or one it can't be asked about.
  noOne: "{user}, there's nobody on Twitch called {target}.",
  notAsked: "{user}, Twitch couldn't be asked who {target} is just now. Try again in a minute.",
  added: "{user} gave {target} {points} {currency}.",
  removed: "{user} took {points} {currency} from {target}.",
  set: "{user} set {target}'s {currency} to {points}.",
  changeHow: "{user}, type {command} @name and an amount.",
};

/** The words each line can use, with what they mean. */
export const POINTS_LINE_WORDS: Readonly<Record<PointsLine, readonly string[]>> = {
  points: ["user", "balance", "currency", "place", "count"],
  noPoints: ["user", "currency"],
  gave: ["user", "target", "points", "currency", "balance"],
  giveShort: ["user", "balance", "currency", "points"],
  giveHow: ["user", "command"],
  noOne: ["user", "target"],
  notAsked: ["user", "target"],
  added: ["user", "target", "points", "currency", "balance"],
  removed: ["user", "target", "points", "currency", "balance"],
  set: ["user", "target", "points", "currency"],
  changeHow: ["user", "command"],
};

export const POINTS_LINE_LABELS: Readonly<Record<PointsLine, string>> = {
  points: "Someone checks their points",
  noPoints: "Someone with none yet checks",
  gave: "Someone gives some away",
  giveShort: "They haven't got enough to give",
  giveHow: "!give typed without a name or amount",
  noOne: "Twitch has nobody by that name",
  notAsked: "Twitch can't be asked who that is",
  added: "A mod adds some",
  removed: "A mod takes some",
  set: "A mod sets someone's points",
  changeHow: "A mod's command without a name or amount",
};

const line = z.string().max(POINTS_LIMITS.line, `A line can be up to ${POINTS_LIMITS.line} characters.`);
/** Only the lines the streamer changed; the rest are ready-made. "" says nothing. */
export const pointsLinesSchema = z.partialRecord(z.enum(POINTS_LINES), line);
export type PointsLines = z.output<typeof pointsLinesSchema>;

// ---------------------------------------------------------------- one currency

export const pointsCurrencyShape = z.strictObject({
  id: currencyIdSchema,
  name: currencyNameSchema,
  earn: pointsEarnSchema,
  commands: pointsCommandsSchema,
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface PointsCurrency extends z.output<typeof pointsCurrencyShape> {}
export const pointsCurrencySchema: z.ZodType<PointsCurrency, PointsCurrency> = pointsCurrencyShape;

/** "Nobody earns" (S-50): the streamer, and these accounts by their login. */
export const pointsNobodySchema = z.strictObject({
  you: z.boolean(),
  logins: z.array(z.string().regex(/^[a-z0-9_]{1,25}$/, "Write a Twitch name: letters, digits or _.")).max(POINTS_LIMITS.nobodyEarns),
});
export type PointsNobody = z.output<typeof pointsNobodySchema>;
export const POINTS_STARTING_NOBODY: PointsNobody = { you: true, logins: ["nightbot", "streamelements"] };

// ---------------------------------------------------------------- the state (points.state)

export const pointsStateShape = z.strictObject({
  /** S-50's switch. Off: nobody earns, games and prices don't run, and the commands say nothing. Balances are kept. */
  on: z.boolean(),
  currencies: z.array(pointsCurrencySchema).min(1).max(POINTS_LIMITS.currencies),
  nobodyEarns: pointsNobodySchema,
  lines: pointsLinesSchema,
  /** "1,482 viewers · 2,914,330 Coins in all", per currency id. */
  totals: z.record(currencyIdSchema, z.strictObject({ viewers: z.number().int().nonnegative(), points: z.number().int().nonnegative() })),
  /** "Reset on 21 Dec. Undo" until the next reset. */
  lastReset: z.strictObject({ currency: currencyIdSchema, at: z.number().int().nonnegative(), viewers: z.number().int().nonnegative() }).nullable(),
  /** S-50's banner: what the last import from Firebot brought, while it hasn't been taken out again. */
  imported: z
    .strictObject({
      at: z.number().int().nonnegative(),
      currency: z.string().max(40),
      viewers: z.number().int().nonnegative(),
      watch: z.strictObject({ amount: z.number().int().nonnegative(), everyMinutes: z.number().int().positive() }),
    })
    .nullable(),
  /** Live now: earning and games run. */
  live: z.boolean(),
  /** A Twitch channel is signed in: without one, nothing is earned. */
  channel: z.boolean(),
  /**
   * Whose balances these are (each channel has its own): the signed-in channel's, the channel signed in to last
   * (nobody is signed in), or ones no channel has taken yet (kept before balances were per channel, or a new copy).
   */
  balancesOf: z.enum(["signed-in", "last", "none"]),
  /** "Sub" and "for every £1": the donation currency, such as "GBP". */
  money: z.string().max(3),
  /** Goes up with every change to anybody's balance, so a window knows to ask again. */
  version: z.number().int().nonnegative(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface PointsState extends z.output<typeof pointsStateShape> {}
export const pointsStateSchema: z.ZodType<PointsState, PointsState> = pointsStateShape;

export const POINTS_ORDERS = ["most", "fewest", "name", "last"] as const;
export type PointsOrder = (typeof POINTS_ORDERS)[number];

export const pointsListParamsShape = z.object({
  currency: currencyIdSchema,
  find: z.string().max(POINTS_LIMITS.find),
  order: z.enum(POINTS_ORDERS),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface PointsListParams extends z.output<typeof pointsListParamsShape> {}
export const pointsListParamsSchema: z.ZodType<PointsListParams, PointsListParams> = pointsListParamsShape;

export const pointsRowSchema = z.strictObject({
  /** 1 is the most; ties keep whoever got there first. */
  place: z.number().int().min(1),
  userId: pointsUserIdSchema,
  login: z.string().max(64),
  name: z.string().max(100),
  balance: points,
  /** Earned and spent this stream; null when they weren't here this stream (S-50 "None"). */
  thisStream: z.number().int().nullable(),
  /** When they were last here (earned or chatted), or null. */
  lastHere: z.number().int().nonnegative().nullable(),
});
export type PointsRow = z.output<typeof pointsRowSchema>;

export const pointsListShape = z.strictObject({
  rows: z.array(pointsRowSchema).max(POINTS_LIMITS.shown),
  found: z.number().int().nonnegative(),
  /** Everyone with a balance in this currency. */
  of: z.number().int().nonnegative(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface PointsList extends z.output<typeof pointsListShape> {}
export const pointsListSchema: z.ZodType<PointsList, PointsList> = pointsListShape;

/** D-09: one viewer's balances, each currency in order. */
export const pointsViewerParamsShape = z.object({ userId: pointsUserIdSchema });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface PointsViewerParams extends z.output<typeof pointsViewerParamsShape> {}
export const pointsViewerParamsSchema: z.ZodType<PointsViewerParams, PointsViewerParams> = pointsViewerParamsShape;
export const pointsViewerShape = z.strictObject({
  /** Points are off: the card shows no balance at all. */
  on: z.boolean(),
  balances: z
    .array(
      z.strictObject({
        currency: currencyIdSchema,
        name: currencyNameSchema,
        balance: points,
        /** Null with nothing yet. */
        place: z.number().int().min(1).nullable(),
        of: z.number().int().nonnegative(),
        thisStream: z.number().int().nullable(),
      }),
    )
    .max(POINTS_LIMITS.currencies),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface PointsViewer extends z.output<typeof pointsViewerShape> {}
export const pointsViewerSchema: z.ZodType<PointsViewer, PointsViewer> = pointsViewerShape;

export const POINTS_CHANGES = ["add", "remove", "set"] as const;
export type PointsChangeHow = (typeof POINTS_CHANGES)[number];

/** S-50 Change and D-09's Add and Remove: by hand, listed in Activity as the streamer's. */
export const pointsChangeParamsShape = z.object({
  currency: currencyIdSchema,
  who: z.object({ id: pointsUserIdSchema, login: z.string().max(64), name: z.string().max(100) }),
  how: z.enum(POINTS_CHANGES),
  amount: points,
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface PointsChangeParams extends z.output<typeof pointsChangeParamsShape> {}
export const pointsChangeParamsSchema: z.ZodType<PointsChangeParams, PointsChangeParams> = pointsChangeParamsShape;

export const pointsSaveParamsShape = z.object({
  on: z.boolean().optional(),
  nobodyEarns: pointsNobodySchema.optional(),
  lines: pointsLinesSchema.optional(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface PointsSaveParams extends z.output<typeof pointsSaveParamsShape> {}
export const pointsSaveParamsSchema: z.ZodType<PointsSaveParams, PointsSaveParams> = pointsSaveParamsShape;
/** The whole currency: its name, earning and commands. */
export const pointsSaveCurrencyParamsShape = z.object({ currency: pointsCurrencySchema });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface PointsSaveCurrencyParams extends z.output<typeof pointsSaveCurrencyParamsShape> {}
export const pointsSaveCurrencyParamsSchema: z.ZodType<PointsSaveCurrencyParams, PointsSaveCurrencyParams> = pointsSaveCurrencyParamsShape;
export const pointsAddCurrencyParamsShape = z.object({ name: z.string().max(60) });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface PointsAddCurrencyParams extends z.output<typeof pointsAddCurrencyParamsShape> {}
export const pointsAddCurrencyParamsSchema: z.ZodType<PointsAddCurrencyParams, PointsAddCurrencyParams> = pointsAddCurrencyParamsShape;
export const pointsCurrencyParamsShape = z.object({ currency: currencyIdSchema });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface PointsCurrencyParams extends z.output<typeof pointsCurrencyParamsShape> {}
export const pointsCurrencyParamsSchema: z.ZodType<PointsCurrencyParams, PointsCurrencyParams> = pointsCurrencyParamsShape;

export const pointsResultShape = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), state: pointsStateSchema, message: z.string().max(300).optional() }),
  z.strictObject({ ok: z.literal(false), state: pointsStateSchema, reason: z.string().max(300) }),
]);
export type PointsResult = { ok: true; state: PointsState; message?: string } | { ok: false; state: PointsState; reason: string };
export const pointsResultSchema: z.ZodType<PointsResult, PointsResult> = pointsResultShape;

// ---------------------------------------------------------------- games (S-51)

/** Decision 68 adds the Coins raffle, a fourth game. */
export const GAMES = ["slots", "heist", "duel", "raffle"] as const;
export type GameName = (typeof GAMES)[number];

/** The commands viewers type. `!join` enters whichever giveaway or Coins raffle is running; mods start a raffle with `!raffle`. */
export const GAME_WORDS = { slots: "slots", heist: "heist", duel: "duel", accept: "accept", raffle: "raffle", join: "join" } as const;

export const SLOTS_LINES = ["jackpot", "three", "two", "lost", "short", "limits", "tooSoon"] as const;
export const HEIST_LINES = ["start", "join", "goIn", "result", "allAway", "allCaught", "short", "limits", "tooSoon"] as const;
export const DUEL_LINES = ["challenge", "won", "noAnswer", "short", "targetShort", "limits", "tooSoon"] as const;
export type SlotsLine = (typeof SLOTS_LINES)[number];
export type HeistLine = (typeof HEIST_LINES)[number];
export type DuelLine = (typeof DUEL_LINES)[number];
/** Decision 68, S-51 "Raffle": the Coins raffle's lines. */
export const RAFFLE_LINES = ["start", "winners", "nobody", "tooSoon", "giveawayOpen"] as const;
export type RaffleLine = (typeof RAFFLE_LINES)[number];
export const RAFFLE_SETS = ["raffle", "chest"] as const;
export type RaffleSet = (typeof RAFFLE_SETS)[number];
export const RAFFLE_SET_NAMES: Readonly<Record<RaffleSet, string>> = { raffle: "A raffle", chest: "A treasure chest" };

export const HEIST_SETS = ["bank", "dungeon", "bakery"] as const;
export type HeistSet = (typeof HEIST_SETS)[number];
export const HEIST_SET_NAMES: Readonly<Record<HeistSet, string>> = { bank: "A bank heist", dungeon: "A dungeon raid", bakery: "A bakery robbery" };

/** Ready-made heist lines, by set. */
export const HEIST_READY_LINES: Readonly<Record<HeistSet, Readonly<Record<HeistLine, string>>>> = {
  bank: {
    start: "{user} is planning a heist on the bank! Type !heist and an amount to join. {seconds} seconds to get a crew together.",
    join: "{user} is in, with {points} {currency}.",
    goIn: "The crew of {crew} heads for the vault...",
    result: "{winners} got away with {won} {currency}! Off in the getaway van. Caught by the guards: {caught}.",
    allAway: "A clean job! The whole crew got away with {won} {currency}.",
    allCaught: "The alarm went off. The whole crew was caught and lost what they put in.",
    short: "{user}, you have {balance} {currency}.",
    limits: "{user}, bets are from {min} to {max} {currency}.",
    tooSoon: "The bank is still on alert. Next heist in {wait}.",
  },
  dungeon: {
    start: "{user} is gathering a party for the dungeon! Type !heist and an amount to join. {seconds} seconds to pack your torches.",
    join: "{user} joins the party, with {points} {currency}.",
    goIn: "The party of {crew} lights the torches and goes down the stairs...",
    result: "{winners} came back up with {won} {currency} in treasure! Lost in the dark: {caught}.",
    allAway: "Not a scratch! The whole party came back with {won} {currency} in treasure.",
    allCaught: "The dragon woke up. Nobody came back, and everything they took in is gone.",
    short: "{user}, you have {balance} {currency}.",
    limits: "{user}, bets are from {min} to {max} {currency}.",
    tooSoon: "The dungeon is still being cleared out. Next party in {wait}.",
  },
  bakery: {
    start: "{user} has a plan to rob the bakery! Type !heist and an amount to join. {seconds} seconds before the ovens open.",
    join: "{user} is in, with {points} {currency}.",
    goIn: "The crew of {crew} creeps in through the back door...",
    result: "{winners} got away with {won} {currency} worth of cake! Caught with flour on their hands: {caught}.",
    allAway: "Not a crumb left behind! The whole crew got away with {won} {currency} worth of cake.",
    allCaught: "The baker was waiting with a rolling pin. The whole crew was caught and lost what they put in.",
    short: "{user}, you have {balance} {currency}.",
    limits: "{user}, bets are from {min} to {max} {currency}.",
    tooSoon: "The baker is still counting the buns. Next heist in {wait}.",
  },
};

export const SLOTS_READY_LINES: Readonly<Record<SlotsLine, string>> = {
  jackpot: "[ {reels} ] JACKPOT! {user} wins {won} {currency}.",
  three: "[ {reels} ] Three the same! {user} wins {won} {currency}.",
  two: "[ {reels} ] Two the same. {user} gets {won} {currency}.",
  lost: "[ {reels} ] No luck this time, {user}.",
  short: "{user}, you have {balance} {currency}.",
  limits: "{user}, bets are from {min} to {max} {currency}.",
  tooSoon: "{user}, the reels are still spinning. Try again in {wait}.",
};

export const DUEL_READY_LINES: Readonly<Record<DuelLine, string>> = {
  challenge: "{user} challenges {target} to a duel for {points} {currency}! {target}, type !accept within {seconds} seconds.",
  won: "{winner} wins the duel against {loser} and takes {won} {currency}!",
  noAnswer: "{target} didn't answer {user}'s challenge. Nothing was taken.",
  short: "{user}, you have {balance} {currency}.",
  targetShort: "{target} hasn't got {points} {currency} to duel with.",
  limits: "{user}, bets are from {min} to {max} {currency}.",
  tooSoon: "{user}, you can duel again in {wait}.",
};

/** Ready-made raffle lines, by set (S-51 "What it says in chat"). {word} is how to join, such as !join. */
export const RAFFLE_READY_LINES: Readonly<Record<RaffleSet, Readonly<Record<RaffleLine, string>>>> = {
  raffle: {
    start: "A raffle for {pot} {currency}! Type {word} in the next {seconds} seconds to join. Free to enter.",
    winners: "{winners} won {each} {currency} each!",
    nobody: "Nobody joined the raffle. Maybe next time!",
    tooSoon: "The next raffle can start in {wait}.",
    giveawayOpen: "A giveaway is open. The raffle can wait until it's done.",
  },
  chest: {
    start: "A treasure chest with {pot} {currency} has washed up! Type {word} in the next {seconds} seconds to grab a share. Free to enter.",
    winners: "{winners} opened the chest and took {each} {currency} each!",
    nobody: "Nobody came for the chest. It floated away.",
    tooSoon: "The next chest washes up in {wait}.",
    giveawayOpen: "A giveaway is open. The chest can wait until it's done.",
  },
};
export const RAFFLE_LINE_WORDS: Readonly<Record<RaffleLine, readonly string[]>> = {
  start: ["user", "pot", "currency", "word", "seconds"],
  winners: ["winners", "each", "currency", "pot", "joined"],
  nobody: ["pot", "currency"],
  tooSoon: ["user", "wait"],
  giveawayOpen: ["user"],
};
export const RAFFLE_LINE_LABELS: Readonly<Record<RaffleLine, string>> = {
  start: "It starts",
  winners: "The winners",
  nobody: "Nobody joined",
  tooSoon: "Too soon",
  giveawayOpen: "A giveaway is open",
};

export const SLOTS_LINE_WORDS: Readonly<Record<SlotsLine, readonly string[]>> = {
  jackpot: ["user", "reels", "won", "points", "currency"],
  three: ["user", "reels", "won", "points", "currency"],
  two: ["user", "reels", "won", "points", "currency"],
  lost: ["user", "reels", "points", "currency"],
  short: ["user", "balance", "currency", "points"],
  limits: ["user", "min", "max", "currency"],
  tooSoon: ["user", "wait"],
};
export const HEIST_LINE_WORDS: Readonly<Record<HeistLine, readonly string[]>> = {
  start: ["user", "points", "currency", "seconds"],
  join: ["user", "points", "currency"],
  goIn: ["crew"],
  result: ["winners", "caught", "won", "currency", "crew"],
  allAway: ["winners", "won", "currency", "crew"],
  allCaught: ["caught", "crew", "currency"],
  short: ["user", "balance", "currency", "points"],
  limits: ["user", "min", "max", "currency"],
  tooSoon: ["user", "wait"],
};
export const DUEL_LINE_WORDS: Readonly<Record<DuelLine, readonly string[]>> = {
  challenge: ["user", "target", "points", "currency", "seconds"],
  won: ["winner", "loser", "won", "points", "currency"],
  noAnswer: ["user", "target"],
  short: ["user", "balance", "currency", "points"],
  targetShort: ["user", "target", "points", "currency"],
  limits: ["user", "min", "max", "currency"],
  tooSoon: ["user", "wait"],
};

/** What each word means, for the buttons that insert them. */
export const GAME_WORD_HELP: Readonly<Record<string, string>> = {
  user: "Who typed it",
  points: "What they put in",
  currency: "Your currency's name",
  seconds: "Seconds to join or accept",
  crew: "How many were in the crew",
  winners: "Who got away, and what each took",
  caught: "Who was caught",
  won: "Everything taken home",
  balance: "What they have",
  min: "The smallest bet",
  max: "The largest bet",
  wait: "How long until the next one",
  reels: "What the reels show",
  target: "Who they named",
  winner: "Who won",
  loser: "Who lost",
  place: "Their place, such as 1st",
  count: "How many viewers have some",
  command: "The command's name",
  pot: "The Coins in the pot",
  each: "What each winner gets",
  joined: "How many joined",
  word: "How to join, such as !join",
};

export const HEIST_LINE_LABELS: Readonly<Record<HeistLine, string>> = {
  start: "Someone starts it",
  join: "Someone joins",
  goIn: "The crew goes in",
  result: "Who got away",
  allAway: "Everyone got away",
  allCaught: "Everyone was caught",
  short: "Not enough points",
  limits: "Outside the limits",
  tooSoon: "Too soon",
};
export const SLOTS_LINE_LABELS: Readonly<Record<SlotsLine, string>> = {
  jackpot: "The jackpot",
  three: "Three the same",
  two: "Two the same",
  lost: "Nothing won",
  short: "Not enough points",
  limits: "Outside the limits",
  tooSoon: "Too soon",
};
export const DUEL_LINE_LABELS: Readonly<Record<DuelLine, string>> = {
  challenge: "Someone challenges",
  won: "Someone wins",
  noAnswer: "Nobody accepted",
  short: "Not enough points",
  targetShort: "The other hasn't enough",
  limits: "Outside the limits",
  tooSoon: "Too soon",
};

const bets = z.strictObject({ min: whole(1, POINTS_LIMITS.points, "Smallest bet"), max: whole(1, POINTS_LIMITS.points, "Largest bet") });
const oneIn = (what: string) => whole(1, 1_000_000, what);
const times = (what: string) => whole(1, 1000, what);
const outOf10 = (what: string) => whole(0, 10, what);

export const slotsSettingsShape = z.strictObject({
  on: z.boolean(),
  currency: currencyIdSchema,
  bets,
  /** Once in this many seconds for each viewer. */
  waitSeconds: whole(0, 3600, "Seconds between spins"),
  /** "1 in N" and "pays N times" (what they get back, the bet included). */
  jackpot: z.strictObject({ oneIn: oneIn("Jackpot chance"), pays: times("Jackpot pays") }),
  three: z.strictObject({ oneIn: oneIn("Three the same chance"), pays: times("Three the same pays") }),
  two: z.strictObject({ oneIn: oneIn("Two the same chance"), pays: times("Two the same pays") }),
  lines: z.partialRecord(z.enum(SLOTS_LINES), line),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface SlotsSettings extends z.output<typeof slotsSettingsShape> {}
export const slotsSettingsSchema: z.ZodType<SlotsSettings, SlotsSettings> = slotsSettingsShape;

export const HEIST_WHO = ["everyone", "followers", "subscribers"] as const;
export type HeistWho = (typeof HEIST_WHO)[number];

export const heistSettingsShape = z.strictObject({
  on: z.boolean(),
  currency: currencyIdSchema,
  bets,
  gatherSeconds: whole(10, 600, "Seconds to gather"),
  waitMinutes: whole(0, 240, "Minutes between heists"),
  who: z.enum(HEIST_WHO),
  /** "Get away N in 10", for crews of 1 to 4, 5 to 9 and 10 or more. */
  chances: z.strictObject({ small: outOf10("Crew of 1 to 4"), medium: outOf10("Crew of 5 to 9"), large: outOf10("Crew of 10 or more") }),
  /** Those who get away take home this many times what they put in. */
  pays: times("Times what they put in"),
  set: z.enum(HEIST_SETS),
  lines: z.partialRecord(z.enum(HEIST_LINES), line),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface HeistSettings extends z.output<typeof heistSettingsShape> {}
export const heistSettingsSchema: z.ZodType<HeistSettings, HeistSettings> = heistSettingsShape;

export const duelSettingsShape = z.strictObject({
  on: z.boolean(),
  currency: currencyIdSchema,
  bets,
  /** Once in this many seconds for each viewer. */
  waitSeconds: whole(0, 3600, "Seconds between duels"),
  acceptSeconds: whole(10, 600, "Seconds to accept"),
  lines: z.partialRecord(z.enum(DUEL_LINES), line),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface DuelSettings extends z.output<typeof duelSettingsShape> {}
export const duelSettingsSchema: z.ZodType<DuelSettings, DuelSettings> = duelSettingsShape;

/** S-51 "Raffle": who can start one from chat with !raffle. The streamer always can, and from the dashboard. */
export const RAFFLE_WHO = ["mods", "you"] as const;
export type RaffleWho = (typeof RAFFLE_WHO)[number];

/**
 * Decision 68: the Coins raffle. A pot of new Coins (taken from nobody) split evenly, rounded down, between winners drawn
 * from everyone who joins with !join while it is open; free to enter, once each. "1 in N of those who join win, at
 * least `winners.min`, at most `winners.max`". Said in chat only. Never while a giveaway is open.
 */
export const raffleSettingsShape = z.strictObject({
  on: z.boolean(),
  currency: currencyIdSchema,
  /** The pot when !raffle or the button gives none. */
  pot: whole(1, POINTS_LIMITS.points, "The pot"),
  /** The largest pot !raffle can ask for. */
  maxPot: whole(1, POINTS_LIMITS.points, "Largest pot"),
  /** Open for, in seconds. */
  seconds: whole(5, 600, "Open for"),
  waitMinutes: whole(0, 240, "Minutes between raffles"),
  who: z.enum(RAFFLE_WHO),
  winners: z.strictObject({ oneIn: whole(1, 1000, "Winners: 1 in"), min: whole(1, 100, "At least"), max: whole(1, 100, "At most") }),
  set: z.enum(RAFFLE_SETS),
  lines: z.partialRecord(z.enum(RAFFLE_LINES), line),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface RaffleSettings extends z.output<typeof raffleSettingsShape> {}
export const raffleSettingsSchema: z.ZodType<RaffleSettings, RaffleSettings> = raffleSettingsShape;

/** How many win a raffle that `joined` joined: 1 in `oneIn`, at least `min`, at most `max`, never more than joined. */
export function raffleWinnersFor(w: RaffleSettings["winners"], joined: number): number {
  if (joined <= 0) return 0;
  return Math.min(joined, Math.max(w.min, Math.min(w.max, Math.floor(joined / w.oneIn))));
}

export const gamesSettingsShape = z.strictObject({
  slots: slotsSettingsSchema,
  heist: heistSettingsSchema,
  duel: duelSettingsSchema,
  raffle: raffleSettingsSchema,
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GamesSettings extends z.output<typeof gamesSettingsShape> {}
export const gamesSettingsSchema: z.ZodType<GamesSettings, GamesSettings> = gamesSettingsShape;

/** A new copy (decision record 60): all three off, the drawn limits and chances. */
export const GAMES_STARTING_SETTINGS: GamesSettings = {
  slots: {
    on: false,
    currency: "coins",
    bets: { min: 10, max: 1000 },
    waitSeconds: 30,
    jackpot: { oneIn: 100, pays: 20 },
    three: { oneIn: 20, pays: 5 },
    two: { oneIn: 4, pays: 2 },
    lines: {},
  },
  heist: {
    on: false,
    currency: "coins",
    bets: { min: 10, max: 5000 },
    gatherSeconds: 60,
    waitMinutes: 10,
    who: "everyone",
    chances: { small: 4, medium: 5, large: 6 },
    pays: 2,
    set: "bank",
    lines: {},
  },
  duel: { on: false, currency: "coins", bets: { min: 10, max: 5000 }, waitSeconds: 120, acceptSeconds: 60, lines: {} },
  // Decision 68: off; a pot of 1,000 (largest 10,000), open 30 seconds, 1 in 4 win (1 to 10), 5 minutes between, mods start it.
  raffle: {
    on: false,
    currency: "coins",
    pot: 1000,
    maxPot: 10_000,
    seconds: 30,
    waitMinutes: 5,
    who: "mods",
    winners: { oneIn: 4, min: 1, max: 10 },
    set: "raffle",
    lines: {},
  },
};

/** Over many spins, what players get back of every 100 they bet (S-51 "about 95 of every 100"). */
export function slotsReturnPer100(s: Pick<SlotsSettings, "jackpot" | "three" | "two">): number {
  return Math.round((s.jackpot.pays / s.jackpot.oneIn + s.three.pays / s.three.oneIn + s.two.pays / s.two.oneIn) * 100);
}

/** Why the slots' chances can't be used together, or null: the three can't add up to more than every spin. */
export function slotsChancesProblem(s: Pick<SlotsSettings, "jackpot" | "three" | "two">): string | null {
  return 1 / s.jackpot.oneIn + 1 / s.three.oneIn + 1 / s.two.oneIn > 1 ? "These chances add up to more than every spin. Make one of them less likely." : null;
}

/** "In a crew of 6, about 3 get away" (S-51). */
export function heistChanceFor(chances: HeistSettings["chances"], crew: number): number {
  return (crew >= 10 ? chances.large : crew >= 5 ? chances.medium : chances.small) / 10;
}

/** The heist running now, for S-51 and the dashboard. */
export const heistNowSchema = z
  .strictObject({
    phase: z.enum(["gathering", "result"]),
    crew: z.number().int().nonnegative(),
    endsAt: z.number().int().nonnegative(),
  })
  .nullable();

export const gamesStateShape = z.strictObject({
  settings: gamesSettingsSchema,
  /** Viewer points are on: games can run (and do, while live). */
  pointsOn: z.boolean(),
  live: z.boolean(),
  /** A rehearsal runs (D-47): a raffle can start in it, with pretend viewers, though the stream isn't live. */
  rehearsing: z.boolean(),
  heist: heistNowSchema,
  /** When the next heist can start (the wait between heists), or null. */
  nextHeistAt: z.number().int().nonnegative().nullable(),
  /** Duels waiting for !accept. */
  duels: z.number().int().nonnegative(),
  /**
   * Decision 68: the Coins raffle running now (open until `endsAt`), or null. `by`: "you", a mod's name, "a rule".
   * `pretend`: a rehearsal's, with pretend viewers and no Coins moved; every place that shows it says so.
   */
  raffle: z
    .strictObject({
      pot: z.number().int().positive(),
      endsAt: z.number().int().nonnegative(),
      joined: z.number().int().nonnegative(),
      by: z.string().max(64),
      pretend: z.boolean(),
    })
    .nullable(),
  /** When the next raffle can start (the wait between raffles), or null. */
  nextRaffleAt: z.number().int().nonnegative().nullable(),
  /** A giveaway is open: a raffle can't start, as both use !join. */
  giveawayOpen: z.boolean(),
  /** S-10 "Only for": the Big heist alert plays when the crew takes home at least this much. Kept on the alert (Alerts.bigHeistOnlyFor), shown in S-51. */
  bigHeist: z.number().int().nonnegative(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GamesState extends z.output<typeof gamesStateShape> {}
export const gamesStateSchema: z.ZodType<GamesState, GamesState> = gamesStateShape;

export const gamesSaveParamsShape = z.object({ settings: gamesSettingsSchema });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GamesSaveParams extends z.output<typeof gamesSaveParamsShape> {}
export const gamesSaveParamsSchema: z.ZodType<GamesSaveParams, GamesSaveParams> = gamesSaveParamsShape;
/** S-51 and the dashboard's Run menu (and decks, hotkeys, rules): start a Coins raffle now; null is the raffle's own pot or time. */
export const gamesRaffleParamsShape = z.object({
  pot: z.number().int().min(1).max(POINTS_LIMITS.points).nullable(),
  seconds: z.number().int().min(5).max(600).nullable(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GamesRaffleParams extends z.output<typeof gamesRaffleParamsShape> {}
export const gamesRaffleParamsSchema: z.ZodType<GamesRaffleParams, GamesRaffleParams> = gamesRaffleParamsShape;

export const gamesResultShape = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), state: gamesStateSchema, message: z.string().max(300).optional() }),
  z.strictObject({ ok: z.literal(false), state: gamesStateSchema, reason: z.string().max(300) }),
]);
export type GamesResult = { ok: true; state: GamesState; message?: string } | { ok: false; state: GamesState; reason: string };
export const gamesResultSchema: z.ZodType<GamesResult, GamesResult> = gamesResultShape;

// ---------------------------------------------------------------- a command's price (S-13 "Costs points")

/** The line said when they can't afford it: {user} {price} {currency} {balance}. "" says nothing. */
export const COMMAND_PRICE_WORDS = ["user", "price", "currency", "balance"] as const;
export const commandPriceSchema = z.strictObject({
  on: z.boolean(),
  amount: whole(1, POINTS_LIMITS.points, "The price"),
  currency: currencyIdSchema,
  short: line,
});
export type CommandPrice = z.output<typeof commandPriceSchema>;
/** The line a price starts with, for a command named `name`. */
export const commandPriceShortLine = (name: string): string => `{user}, !${name} costs {price} {currency}. You have {balance}.`;

/** Fills {word}s in a line. A word in braces that isn't one of `values` is left as it is (S-51). */
export function fillPointsLine(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(/\{([a-z]+)\}/g, (whole, name: string) => (Object.hasOwn(values, name) ? (values[name] ?? "") : whole));
}

/** The line saying who won a raffle. Somebody who won alone has it all: no "each" after the amount, in a line of the streamer's own too. */
export const raffleWonLine = (line: string, winners: number): string => (winners === 1 ? line.replace(/(\{each\}(?: \{currency\})?) each\b/g, "$1") : line);

/** "1st", "2nd", "3rd", "11th". */
export function placeWords(place: number): string {
  const ten = place % 100;
  if (ten >= 11 && ten <= 13) return `${place.toLocaleString("en-GB")}th`;
  const end = place % 10 === 1 ? "st" : place % 10 === 2 ? "nd" : place % 10 === 3 ? "rd" : "th";
  return `${place.toLocaleString("en-GB")}${end}`;
}

/** The rule action that takes a command's price (S-13 "Costs points"): params as CommandPrice. */
export const POINTS_TAKE_ACTION = "points.take";
