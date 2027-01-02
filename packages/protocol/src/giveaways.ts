/**
 * Giveaways (decision 68; mock-ups S-62, S-63, D-55 to D-57, O-32, O-33, S-O30, MV-19, D-09-won): the shapes behind the
 * `giveaways.*` methods, the `giveaways.state` topic, the Giveaway card's prop, the rule triggers and the history.
 * This file is the written agreement every part builds on (lesson 239): the Core module (packages/core/src/giveaways),
 * the Studio pages, the dashboard panel, the overlay card, the mod view, decks and hotkeys, rules and assistants.
 *
 * What a giveaway is:
 * - A saved giveaway (`GiveawaySetup`, up to 50) is run again and again. Running one opens entries at once and says the
 *   opening line. One giveaway or Coins raffle runs at a time (`!join` enters whichever is running).
 * - Every viewer who can enter has the same chance: one entry each, however they come in (a chat command, a channel
 *   point reward ShowSteward makes, a word anywhere in a message). Who can enter depends only on free things
 *   (following, follow age, account age, watch time this stream, mods, VIPs, the streamer's roles, past winners).
 *   Never, by rule: entries or tickets for Bits, money, tips, subs or gift subs. There is no setting for any of them.
 * - An optional flat Coins price, one entry each: taken when the entry counts, given back if the giveaway is cancelled.
 * - "Pick someone in chat now" is a giveaway with no entering: Twitch's list of who is in chat, with the same free checks.
 * - The draw is made in the Core with `node:crypto`'s `randomInt`, never in the overlay page. The overlay only shows the
 *   result it is given. Nothing is drawn again by itself: the streamer (or a Trusted mod) presses Accept or Draw again.
 * - Entries, Coins prices and redemptions are kept on disk until the giveaway ends (settings area "giveaway-now"), so
 *   one left open when ShowSteward closes is open again at the next start, and the time it had left starts again.
 * - History (settings area "giveaway-history"): each giveaway's prize, date, how many entered and the winners; who
 *   entered is kept for the last 20. Stored locally on the streamer's computer; we have no access to it. Never in a
 *   set-up file or a support bundle.
 * - Rehearsal and Try it use pretend entrants: nothing is said in chat, no Coins move and Twitch is not asked.
 */
import { z } from "zod";
import { ANNOUNCEMENT_COLOURS } from "./moderation.js";
import { currencyIdSchema } from "./points.js";
import { viewerRefSchema } from "./viewer-ref.js";

// ---------------------------------------------------------------- limits and words

export const GIVEAWAY_LIMITS = {
  /** Saved giveaways (S-62 "Up to 50 giveaways"). */
  saved: 50,
  /** The name only the streamer sees. */
  name: 60,
  /** The prize as viewers see it, in chat and on stream (S-63 "22 of 60"). */
  prize: 60,
  /** "How the winner gets it", said after Accept. */
  how: 300,
  /** A chat command word, without the "!". */
  word: 50,
  /** A channel point reward's title (Twitch's limit). */
  rewardTitle: 45,
  /** Twitch's channel point costs. */
  rewardCost: { min: 1, max: 1_000_000 },
  /** A line said in chat (Twitch cuts longer messages). */
  line: 400,
  /** Close by itself after, and remind every: minutes. */
  closeMinutes: { min: 1, max: 240 },
  remindMinutes: { min: 1, max: 60 },
  /** "Add 5 minutes" (D-55 More). */
  addMinutes: 5,
  /** Winners in one giveaway. */
  winners: { min: 1, max: 20 },
  /** The claim timer: seconds. 60 when switched on. */
  claimSeconds: { min: 10, max: 600 },
  /** Following for at least, Twitch account at least: days. */
  days: { min: 1, max: 3650 },
  /** Watched at least this stream: minutes. */
  watchMinutes: { min: 1, max: 600 },
  /** The most people in one giveaway. More are refused with "full" (and a redemption refunded). */
  entrants: 20_000,
  /** D-55's list: the last who tried, newest first, those not let in included. */
  recent: 50,
  /** A search in D-55 or MV-19 gives at most this many. */
  found: 50,
  /** Giveaways in History. Older ones go. */
  history: 200,
  /** The list of who entered is kept for the last this many giveaways (S-62). */
  entrantsKept: 20,
  /** A winner's chat since the draw (D-56): the last this many lines. */
  chatSince: 20,
  /** "Names on the wheel" is offered for 50 or fewer (O-33): the Wheel's own most choices. */
  wheelNames: 50,
  /** The shuffle at the draw on the card (O-32): about 5 seconds, from at most this many names. */
  shuffleNames: 30,
  /** Logins added to "Who never enters" beyond the fixed ones (S-62). */
  neverEnter: 50,
  /** Roles in "Only…". */
  roles: 50,
} as const;

/** O-32 and D-55 "Drawing (about 5 seconds)": the card shuffles names for this long before the winner shows. */
export const GIVEAWAY_DRAW_MS = 5_000;
/** O-32: the card goes this long after the winner is accepted (S-O30 "Keep the winner up for": 5, 15 or 30 seconds). */
export const GIVEAWAY_WINNER_SECONDS = [5, 15, 30] as const;
/** O-32 "Last call": the card says so in the last this many seconds of the timer. */
export const GIVEAWAY_LAST_CALL_MS = 10_000;

/** The ready-made command word. `!join` enters whichever giveaway or Coins raffle is running. */
export const GIVEAWAY_JOIN_WORD = "join";
/** Mods' and the streamer's chat command: `!giveaway open [name]`, `!giveaway close`, `!giveaway draw`. */
export const GIVEAWAY_MOD_WORD = "giveaway";

/**
 * Always left out of every giveaway and of "Pick someone in chat now" (S-62 "Who never enters"): the streamer, the
 * bot account ShowSteward uses, and these logins ("known viewer-list bots"). The streamer can add more.
 */
export const GIVEAWAY_KNOWN_BOTS = [
  "nightbot",
  "streamelements",
  "streamlabs",
  "moobot",
  "fossabot",
  "wizebot",
  "soundalerts",
  "commanderroot",
  "streamholics",
  "sery_bot",
  "kofistreambot",
  "pokemoncommunitygame",
] as const;

const whole = (min: number, max: number, what: string) =>
  z
    .number()
    .int(`${what}: write a whole number.`)
    .min(min, `${what}: write a number from ${min.toLocaleString("en-GB")} to ${max.toLocaleString("en-GB")}.`)
    .max(max, `${what}: write a number from ${min.toLocaleString("en-GB")} to ${max.toLocaleString("en-GB")}.`);
const at = z.number().int().nonnegative();

/** A saved giveaway's id: "gv-" and 6 to 20 letters or digits. */
export const giveawayIdSchema = z.string().regex(/^gv-[a-z0-9]{6,20}$/, "not a giveaway id");
/** One run of a giveaway (each run is a row in History): "gr-" and 6 to 20 letters or digits. */
export const giveawayRunIdSchema = z.string().regex(/^gr-[a-z0-9]{6,20}$/, "not a giveaway run id");
/** A chat command's word, lower case, without the "!". */
export const giveawayWordSchema = z.string().regex(/^[a-z0-9_]{1,50}$/, "Use letters, digits or _, with no spaces.");
/** A word anywhere in a message: one word, letters and digits, any capitals (matched as a whole word, any case). */
export const giveawayAnywhereWordSchema = z.string().regex(/^[\p{L}\p{N}_]{1,30}$/u, "Use one word: letters or digits, with no spaces.");

// ---------------------------------------------------------------- the lines (S-63 "In chat")

export const GIVEAWAY_LINES = ["opening", "reminder", "closed", "winner", "accepted", "cancelled", "youreIn", "notThisTime"] as const;
export type GiveawayLine = (typeof GIVEAWAY_LINES)[number];

export const GIVEAWAY_LINE_SETS = ["friendly", "plain"] as const;
export type GiveawayLineSet = (typeof GIVEAWAY_LINE_SETS)[number];
export const GIVEAWAY_LINE_SET_NAMES: Readonly<Record<GiveawayLineSet, string>> = { friendly: "Friendly", plain: "Short and plain" };

/**
 * Twitch's Terms of Service 8.d: the streamer says it is their promotion. It is in both ready-made opening lines and
 * the streamer can rewrite it. It is the only legal wording in the feature (decision 68, answer 8).
 */
export const TWITCH_PROMOTION_LINE = "This is a promotion by {channel}. Twitch does not sponsor or endorse this promotion and is not responsible for it.";

/** The two sets to start from (S-63 "Start from"). Only the lines the streamer changed are kept. */
export const GIVEAWAY_READY_LINES: Readonly<Record<GiveawayLineSet, Readonly<Record<GiveawayLine, string>>>> = {
  friendly: {
    opening: `Giveaway: {prize}! Type {word} to enter. Closes in {minutes} minutes. ${TWITCH_PROMOTION_LINE}`,
    reminder: "{count} have entered for {prize}. Type {word} to join them: {minutes} minutes left.",
    closed: "Entries are closed for {prize}. {count} entered. Drawing soon!",
    winner: "{winner} wins {prize}! @{winner}, type anything in chat in the next {seconds} seconds.",
    accepted: "Congratulations {winner}! {how}",
    cancelled: "The giveaway for {prize} is cancelled. Anything spent to enter has been given back.",
    youreIn: "@{user} you're in!",
    notThisTime: "@{user} this one is for {who}.",
  },
  plain: {
    opening: `Giveaway: {prize}. Type {word} to enter. ${TWITCH_PROMOTION_LINE}`,
    reminder: "{count} entered for {prize}. Type {word} to enter.",
    closed: "Entries closed for {prize}: {count} entered.",
    winner: "{winner} wins {prize}.",
    accepted: "{winner} won {prize}. {how}",
    cancelled: "The giveaway for {prize} is cancelled. Entry costs are given back.",
    youreIn: "@{user} you're in.",
    notThisTime: "@{user} this one is for {who}.",
  },
};

/** S-63's labels for each line. */
export const GIVEAWAY_LINE_LABELS: Readonly<Record<GiveawayLine, string>> = {
  opening: "Opening",
  reminder: "Reminder",
  closed: "Entries closed",
  winner: "The winner",
  accepted: "Accepted",
  cancelled: "Cancelled",
  youreIn: "You're in",
  notThisTime: "Not this time",
};

/** The words each line can use (S-63 "Insert words"). A word in braces that isn't one of them is left as it is. */
export const GIVEAWAY_LINE_WORDS: Readonly<Record<GiveawayLine, readonly string[]>> = {
  opening: ["prize", "word", "minutes", "channel", "price", "currency"],
  reminder: ["prize", "word", "minutes", "count", "channel", "price", "currency"],
  closed: ["prize", "count", "channel"],
  winner: ["prize", "winner", "seconds", "count", "channel"],
  accepted: ["prize", "winner", "how", "channel"],
  cancelled: ["prize", "channel"],
  youreIn: ["user", "prize", "count"],
  notThisTime: ["user", "prize", "who"],
};

/** What each word means, for the buttons that insert them. */
export const GIVEAWAY_WORD_HELP: Readonly<Record<string, string>> = {
  prize: "The prize",
  word: "How to enter, such as !join",
  minutes: "Minutes until entries close",
  seconds: "Seconds the winner has to answer",
  count: "How many have entered",
  winner: "Who won",
  channel: "Your channel's name",
  price: "What entering costs",
  currency: "Your currency's name",
  how: "How the winner gets it",
  user: "Who tried to enter",
  who: "Who can enter, such as followers",
};

const line = z.string().max(GIVEAWAY_LIMITS.line, `A line can be up to ${GIVEAWAY_LIMITS.line} characters.`);
/** Only the lines the streamer changed; the rest come from the set. "" says nothing. */
export const giveawayLinesSchema = z.partialRecord(z.enum(GIVEAWAY_LINES), line);
export type GiveawayLines = z.output<typeof giveawayLinesSchema>;

/** A line as it will be said: the streamer's own, else the set's. */
export function giveawayLine(lines: GiveawayLines, set: GiveawayLineSet, key: GiveawayLine): string {
  return lines[key] ?? GIVEAWAY_READY_LINES[set][key];
}

/** What comes straight after a number in a line, as it reads when the number is 1. */
const JUST_ONE: readonly (readonly [of: string, many: RegExp, one: string])[] = [
  ["minutes", /\{minutes\} minutes\b/g, "{minutes} minute"],
  ["seconds", /\{seconds\} seconds\b/g, "{seconds} second"],
  ["count", /\{count\} people have\b/g, "{count} person has"],
  ["count", /\{count\} people\b/g, "{count} person"],
  ["count", /\{count\} viewers have\b/g, "{count} viewer has"],
  ["count", /\{count\} viewers\b/g, "{count} viewer"],
  ["count", /\{count\} have\b/g, "{count} has"],
];

/**
 * Fills {word}s in a line. A word in braces that isn't one of `values` is left as it is. A number of one reads as one,
 * in the ready-made lines and the streamer's own: "1 minute left", "1 has entered".
 */
export function fillGiveawayLine(text: string, values: Readonly<Record<string, string>>): string {
  const line = JUST_ONE.reduce((said, [of, many, one]) => (values[of] === "1" ? said.replace(many, one) : said), text);
  return line.replace(/\{([a-z]+)\}/g, (whole, name: string) => (Object.hasOwn(values, name) ? (values[name] ?? "") : whole));
}

/**
 * What a sentence about something that isn't there becomes: with no timer, "Closes in {minutes} minutes." goes, and
 * "Type {word} to join them: {minutes} minutes left." keeps what comes before its colon; with no claim timer the
 * winner's "type anything in the next {seconds} seconds" goes. Only {minutes}, {seconds}, {how} and {price}.
 */
function withoutEmpty(text: string, values: Readonly<Record<string, string>>): string {
  const empty = ["minutes", "seconds", "how", "price"].filter((k) => values[k] === "").map((k) => `{${k}}`);
  if (empty.length === 0) return text;
  return text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => {
      const at = Math.min(...empty.map((e) => sentence.indexOf(e)).filter((i) => i >= 0));
      if (!Number.isFinite(at)) return sentence;
      const colon = sentence.lastIndexOf(": ", at);
      return colon > 0 ? `${sentence.slice(0, colon)}${/[.!?]$/.test(sentence) ? sentence.slice(-1) : "."}` : "";
    })
    .join(" ");
}

/** A line as it will be said, filled in and cut to Twitch's length; "" says nothing. */
export function giveawayChatLine(lines: GiveawayLines, set: GiveawayLineSet, key: GiveawayLine, values: Readonly<Record<string, string>>): string {
  return fillGiveawayLine(withoutEmpty(giveawayLine(lines, set, key), values), values)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}

// ---------------------------------------------------------------- a saved giveaway (S-63)

/** S-63 "Who": anyone in chat, followers, or "Only…" people with any of the chosen roles. */
export const GIVEAWAY_WHO = ["anyone", "followers", "only"] as const;
export type GiveawayWho = (typeof GIVEAWAY_WHO)[number];

/** S-63 "How many": drawn one at a time (Draw another after each Accept), or all at once (Accept all). */
export const GIVEAWAY_DRAW_MODES = ["oneByOne", "allAtOnce"] as const;
export type GiveawayDrawMode = (typeof GIVEAWAY_DRAW_MODES)[number];

/** S-63 "At the draw": the card's shuffle, or the names on the Wheel (50 or fewer, and a Wheel in the layout on air). */
export const GIVEAWAY_DRAW_LOOKS = ["card", "wheel"] as const;

export const giveawayRewardSchema = z.strictObject({
  on: z.boolean(),
  title: z.string().trim().min(1, "Give the reward a name.").max(GIVEAWAY_LIMITS.rewardTitle),
  cost: whole(GIVEAWAY_LIMITS.rewardCost.min, GIVEAWAY_LIMITS.rewardCost.max, "Reward cost"),
  /** Twitch's id for the reward ShowSteward made; null until it is made. Kept by the Core: what a window sends is ignored. */
  id: z.string().max(64).nullable(),
});

export const giveawayEnterSchema = z.strictObject({
  /** A chat command, typed at the start of a message: `!join` to start with. */
  command: z.strictObject({ on: z.boolean(), word: giveawayWordSchema }),
  /** A channel point reward ShowSteward makes on Twitch, paused while this giveaway isn't open. Off to start with. */
  reward: giveawayRewardSchema,
  /** A word anywhere in a message, any capitals, as a whole word. Off to start with. */
  anywhere: z.strictObject({ on: z.boolean(), word: giveawayAnywhereWordSchema }),
});

export const giveawayWhoSchema = z.strictObject({
  who: z.enum(GIVEAWAY_WHO),
  /** "Following for at least N days", with Followers: null is off. Twitch says when each follower followed. */
  followDays: whole(GIVEAWAY_LIMITS.days.min, GIVEAWAY_LIMITS.days.max, "Following for at least").nullable(),
  /** "Only…": people with any of these. Mods, VIPs and the streamer's own roles (S-46, by role id). */
  only: z.strictObject({
    mods: z.boolean(),
    vips: z.boolean(),
    roles: z.array(z.string().min(1).max(64)).max(GIVEAWAY_LIMITS.roles),
  }),
  /** "Twitch account at least N days old": null is off. */
  accountDays: whole(GIVEAWAY_LIMITS.days.min, GIVEAWAY_LIMITS.days.max, "Twitch account at least").nullable(),
  /** "Watched at least N minutes this stream", from ShowSteward's own watch time: null is off. */
  watchMinutes: whole(GIVEAWAY_LIMITS.watchMinutes.min, GIVEAWAY_LIMITS.watchMinutes.max, "Watched at least").nullable(),
  /** "Leave out past winners of this giveaway": anyone who won an earlier run of this saved giveaway. */
  leaveOutPastWinners: z.boolean(),
});
export type GiveawayWhoSettings = z.output<typeof giveawayWhoSchema>;

export const giveawaySetupShape = z.strictObject({
  id: giveawayIdSchema,
  /** Only the streamer sees it ("Elden Ring key"). */
  name: z.string().trim().min(1, "Give it a name.").max(GIVEAWAY_LIMITS.name),
  /** Shown in chat and on stream ("Elden Ring key (Steam)"). */
  prize: z.string().trim().min(1, "Write the prize.").max(GIVEAWAY_LIMITS.prize),
  /** "How the winner gets it": said in chat after Accept, as {how}. "" says nothing. ShowSteward never collects details. */
  how: z.string().max(GIVEAWAY_LIMITS.how),
  enter: giveawayEnterSchema,
  /** "Entering costs Coins": the same flat price for everyone, one entry each. Null is free. */
  price: z.strictObject({ amount: whole(1, 1_000_000_000_000, "The price"), currency: currencyIdSchema }).nullable(),
  who: giveawayWhoSchema,
  /** "Tell people in chat when they're in, or why not". Off: entries are quiet. */
  replies: z.boolean(),
  timer: z.strictObject({
    /** "Close entries by itself after": null is off (closed by hand only). 5 for a new giveaway. */
    closeMinutes: whole(GIVEAWAY_LIMITS.closeMinutes.min, GIVEAWAY_LIMITS.closeMinutes.max, "Close entries after").nullable(),
    /** "Remind chat every": null is off. */
    remindMinutes: whole(GIVEAWAY_LIMITS.remindMinutes.min, GIVEAWAY_LIMITS.remindMinutes.max, "Remind chat every").nullable(),
  }),
  winners: z.strictObject({
    count: whole(GIVEAWAY_LIMITS.winners.min, GIVEAWAY_LIMITS.winners.max, "Winners"),
    mode: z.enum(GIVEAWAY_DRAW_MODES),
    /** "Must still be in chat at the draw": Twitch's list of who is in chat. If Twitch can't say, nobody is left out. */
    inChat: z.boolean(),
    /** The claim timer in seconds; null is off. */
    claimSeconds: whole(GIVEAWAY_LIMITS.claimSeconds.min, GIVEAWAY_LIMITS.claimSeconds.max, "Claim timer").nullable(),
  }),
  lineSet: z.enum(GIVEAWAY_LINE_SETS),
  lines: giveawayLinesSchema,
  /** "Send the opening and winner lines as an announcement", in Twitch's coloured box; null is a plain message. */
  announce: z.enum(ANNOUNCEMENT_COLOURS).nullable(),
  /** "Pin a message while it's open", taken off when entries close. */
  pin: z.boolean(),
  /** S-63 "At the draw". */
  drawLook: z.enum(GIVEAWAY_DRAW_LOOKS),
  /** When it was last run (S-62 "Last run 15 Dec"); null for never. Kept by the Core. */
  lastRun: at.nullable(),
  /** Goes up with each change; a save from an older one is refused with `changedElsewhere` (a mod changed it). */
  version: z.number().int().nonnegative(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GiveawaySetup extends z.output<typeof giveawaySetupShape> {}
export const giveawaySetupSchema: z.ZodType<GiveawaySetup, GiveawaySetup> = giveawaySetupShape;

/** A new giveaway (decision 68's defaults): `!join`, free, anyone in chat, past winners left out, quiet entries,
 * closes after 5 minutes, no reminders, 1 winner, must still be in chat, no claim timer, Friendly lines, the card. */
export function newGiveaway(id: string, name = "New giveaway", prize = ""): GiveawaySetup {
  return {
    id,
    name,
    prize,
    how: "",
    enter: {
      command: { on: true, word: GIVEAWAY_JOIN_WORD },
      reward: { on: false, title: "Enter the giveaway", cost: 1000, id: null },
      anywhere: { on: false, word: "giveaway" },
    },
    price: null,
    who: { who: "anyone", followDays: null, only: { mods: false, vips: false, roles: [] }, accountDays: null, watchMinutes: null, leaveOutPastWinners: true },
    replies: false,
    timer: { closeMinutes: 5, remindMinutes: null },
    winners: { count: 1, mode: "oneByOne", inChat: true, claimSeconds: null },
    lineSet: "friendly",
    lines: {},
    announce: null,
    pin: false,
    drawLook: "card",
    lastRun: null,
    version: 0,
  };
}

/** The claim timer's seconds when it is switched on in S-63. */
export const GIVEAWAY_CLAIM_START = 60;

/** S-62 Settings: what applies to every giveaway. */
export const giveawaySettingsShape = z.strictObject({
  /** "Mods can run giveaways from chat": `!giveaway open`, `!giveaway close`, `!giveaway draw`, for Twitch mods and you. */
  modCommands: z.boolean(),
  /** "Who never enters", beyond you, your bot account and GIVEAWAY_KNOWN_BOTS: logins the streamer added. */
  neverEnter: z.array(z.string().regex(/^[a-z0-9_]{1,25}$/, "Write a Twitch name: letters, digits or _.")).max(GIVEAWAY_LIMITS.neverEnter),
  /** "Let viewers from the other channels enter" while chat is shared. Off: only this channel's viewers. */
  sharedChat: z.boolean(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GiveawaySettings extends z.output<typeof giveawaySettingsShape> {}
export const giveawaySettingsSchema: z.ZodType<GiveawaySettings, GiveawaySettings> = giveawaySettingsShape;
export const GIVEAWAY_STARTING_SETTINGS: GiveawaySettings = { modCommands: true, neverEnter: [], sharedChat: false };

// ---------------------------------------------------------------- the one running now (D-55 to D-57, MV-19)

/** How somebody came in. "chat": Pick someone in chat now. "pretend": Try it and rehearsal. */
export const GIVEAWAY_VIA = ["command", "reward", "word", "chat", "pretend"] as const;
export type GiveawayVia = (typeof GIVEAWAY_VIA)[number];

/**
 * Why somebody wasn't let in, as D-55's list says it ("not let in: follows 2 days"). Kinds the Core can give; the
 * words come with each row (`why`), so a screen shows the Core's reason (lesson 51).
 */
export const GIVEAWAY_REFUSALS = [
  "already",
  "notFollowing",
  "followAge",
  "accountAge",
  "watchTime",
  "notInRoles",
  "pastWinner",
  "cantPay",
  "neverEnters",
  "otherChannel",
  "closed",
  "full",
] as const;
export type GiveawayRefusal = (typeof GIVEAWAY_REFUSALS)[number];

const person = z.strictObject({ id: z.string().min(1).max(64), login: z.string().max(64), name: z.string().max(64) });
export type GiveawayPerson = z.output<typeof person>;
export const giveawayPersonSchema = person;

/** One row of D-55's list: somebody who tried, newest first. */
export const giveawayEntryRowSchema = z.strictObject({
  user: person,
  via: z.enum(GIVEAWAY_VIA),
  at,
  /** Null: they're in. Otherwise why not, kind and words ("follows 2 days"). Only the streamer and mods see these. */
  refused: z.strictObject({ kind: z.enum(GIVEAWAY_REFUSALS), why: z.string().max(120) }).nullable(),
});
export type GiveawayEntryRow = z.output<typeof giveawayEntryRowSchema>;

/** A winner's state. "answered": said something in chat since the draw. "timedOut": the claim timer ran out. */
export const GIVEAWAY_WINNER_STATES = ["waiting", "answered", "timedOut", "accepted", "redrawn"] as const;

/** Why somebody was drawn again: they didn't answer in time, or were passed over. Missing in what was kept before it was written. */
export const GIVEAWAY_PASSED_WHY = ["noAnswer", "passedOver"] as const;
const passedWhy = z.enum(GIVEAWAY_PASSED_WHY).optional();

export const giveawayWinnerSchema = z.strictObject({
  /** 1 for the first winner drawn, counting the places, not the tries ("2 of 3 drawn"). */
  place: z.number().int().min(1).max(GIVEAWAY_LIMITS.winners.max),
  user: person,
  state: z.enum(GIVEAWAY_WINNER_STATES),
  /** With "redrawn" only. */
  why: passedWhy,
  drawnAt: at,
  /** How many were in the draw that picked them ("1 of 209 in the draw"). */
  inDraw: z.number().int().nonnegative(),
  /** The claim timer's end; null with no claim timer. */
  claimUntil: at.nullable(),
  /** When they first said something after the draw; null until they do. */
  answeredAt: at.nullable(),
  /** Their chat since the draw, oldest first (D-56 "Their chat since the draw"). */
  chatSince: z.array(z.strictObject({ at, text: z.string().max(500) })).max(GIVEAWAY_LIMITS.chatSince),
  /** What Twitch said when they were drawn: null when it couldn't say. */
  facts: z.strictObject({
    inChat: z.boolean().nullable(),
    /** When they followed; null for not following, absent when Twitch couldn't say. */
    followedAt: at.nullable().optional(),
    accountCreatedAt: at.nullable().optional(),
  }),
});
export type GiveawayWinner = z.output<typeof giveawayWinnerSchema>;

/**
 * Where the running giveaway is:
 * - "open": entries open, until `endsAt` when the timer is on.
 * - "closed": entries closed, waiting for Draw a winner (or Open again).
 * - "drawing": the winner is chosen and the card or the wheel is showing it until `drawingUntil`; screens don't show the name yet.
 * - "winner": a winner is drawn and waits for Accept or Draw again (with several winners: the latest; see `winners`).
 * - "done": every winner accepted, or "End with N". The card goes after S-O30's "How long the winner stays".
 */
export const GIVEAWAY_PHASES = ["open", "closed", "drawing", "winner", "done"] as const;
export type GiveawayPhase = (typeof GIVEAWAY_PHASES)[number];

export const giveawayNowShape = z.strictObject({
  run: giveawayRunIdSchema,
  /** The saved giveaway it is a run of; null for Pick someone in chat now. */
  giveaway: giveawayIdSchema.nullable(),
  /** The saved giveaway's name, or "Picked from chat". */
  name: z.string().max(GIVEAWAY_LIMITS.name),
  /** As viewers see it; "" for Pick someone in chat now with no prize typed. */
  prize: z.string().max(GIVEAWAY_LIMITS.prize),
  phase: z.enum(GIVEAWAY_PHASES),
  /** "pick": Pick someone in chat now (no entering). */
  kind: z.enum(["entries", "pick"]),
  openedAt: at,
  /** Entries close by themselves then; null with no timer, or while closed. */
  endsAt: at.nullable(),
  /** The ways in, as the panel's chips show them. */
  ways: z.strictObject({
    command: z
      .string()
      .max(GIVEAWAY_LIMITS.word + 1)
      .nullable(),
    reward: z.strictObject({ title: z.string().max(GIVEAWAY_LIMITS.rewardTitle), cost: z.number().int().nonnegative() }).nullable(),
    word: z.string().max(30).nullable(),
  }),
  price: z.strictObject({ amount: z.number().int().positive(), currency: z.string().max(30) }).nullable(),
  /** "Followers of 7 days or more", "Anyone in chat". */
  whoWords: z.string().max(200),
  /** How many are in. */
  count: z.number().int().nonnegative(),
  /** How many came in during the last minute ("12 in the last minute"). */
  lastMinute: z.number().int().nonnegative(),
  /** D-55's list: the last who tried, newest first, including those not let in and why. */
  recent: z.array(giveawayEntryRowSchema).max(GIVEAWAY_LIMITS.recent),
  /** Once closed: how many of them Twitch lists in chat now; null when Twitch can't say ("nobody is left out"). */
  stillInChat: z.number().int().nonnegative().nullable(),
  /** Winners must still be in chat (the giveaway's setting as it opened): D-57 "Twitch can't say who is in chat" asks it. */
  inChatAsked: z.boolean(),
  /** Winners wanted, and how they are drawn. */
  winnersWanted: z.number().int().min(1).max(GIVEAWAY_LIMITS.winners.max),
  mode: z.enum(GIVEAWAY_DRAW_MODES),
  claimSeconds: z.number().int().positive().nullable(),
  winners: z.array(giveawayWinnerSchema).max(GIVEAWAY_LIMITS.winners.max * 10),
  /** While drawing: when the card or wheel shows the winner. */
  drawingUntil: at.nullable(),
  /**
   * "Names on the wheel": null when it can be used (50 or fewer, and the layout on air has a Wheel); otherwise why the
   * card is used instead, in words ("more than 50 entered", "the layout on air has no Wheel").
   */
  wheelNo: z.string().max(200).nullable(),
  /** Who ran it: "you", a mod's name, "a rule", "a deck button", "an assistant". */
  by: z.string().max(64),
  /** Try it or rehearsal: pretend entrants, nothing said in chat, no Coins move, Twitch is not asked. */
  pretend: z.boolean(),
  /** Open again after a restart: entries were kept, and the time it had left started again (D-57). */
  restored: z.boolean(),
  /** "End with 2": several winners, ended before all were drawn. */
  endedEarly: z.boolean(),
  /**
   * What Cancel would give back now, for its question (D-55): the Coins prices kept (how many Coins, from how many
   * people) and the redemptions waiting in Twitch's queue. All 0 for a pretend giveaway and once it has ended.
   */
  giveBack: z.strictObject({
    coins: z.number().int().nonnegative(),
    people: z.number().int().nonnegative(),
    rewards: z.number().int().nonnegative(),
  }),
  /**
   * Cancelled (D-57 "Everything given back"): the Coins prices given back (how many Coins, to how many people), the
   * redemptions refunded on Twitch, and the names of those Twitch refused to refund. Absent when not cancelled.
   */
  cancelled: z
    .strictObject({
      coins: z.number().int().nonnegative(),
      people: z.number().int().nonnegative(),
      rewards: z.number().int().nonnegative(),
      refused: z.array(z.string().max(64)).max(GIVEAWAY_LIMITS.found),
    })
    .optional(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GiveawayNow extends z.output<typeof giveawayNowShape> {}
export const giveawayNowSchema: z.ZodType<GiveawayNow, GiveawayNow> = giveawayNowShape;

/**
 * The Cancel question's words (D-55), naming how much the yes gives back (lesson 99): "Nobody wins. 1,200 Coins go back
 * to 12 people, the 31 channel point redemptions are refunded on Twitch, and the line "Cancelled" is said in chat."
 * One function for the dashboard and the mod view (MV-19), so the two can't say different things.
 */
export function giveawayCancelWords(now: Pick<GiveawayNow, "name" | "pretend" | "price" | "giveBack">): { title: string; body: string } {
  const n = (value: number): string => value.toLocaleString("en-GB");
  const back: string[] = [];
  const { coins, people, rewards } = now.giveBack;
  if (!now.pretend && coins > 0) back.push(`${n(coins)} ${now.price?.currency ?? "Coins"} go back to ${people === 1 ? "1 person" : `${n(people)} people`}`);
  if (!now.pretend && rewards > 0)
    back.push(rewards === 1 ? "1 channel point redemption is refunded on Twitch" : `the ${n(rewards)} channel point redemptions are refunded on Twitch`);
  const parts = [...back, now.pretend ? "nothing is said in chat" : 'the line "Cancelled" is said in chat'];
  const sentence = parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]!}`;
  return { title: `Cancel ${now.name}?`, body: `Nobody wins. ${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.` };
}

// ---------------------------------------------------------------- history (S-62)

/** One giveaway in History, newest first. */
export const giveawayHistoryRowSchema = z.strictObject({
  run: giveawayRunIdSchema,
  giveaway: giveawayIdSchema.nullable(),
  /** "Picked from chat" for Pick someone in chat now with no prize. */
  prize: z.string().max(GIVEAWAY_LIMITS.prize),
  at,
  /** How many entered (or were in chat, for Pick someone in chat now). */
  entered: z.number().int().nonnegative(),
  kind: z.enum(["entries", "pick"]),
  /** Accepted winners, in the order drawn. */
  winners: z.array(person).max(GIVEAWAY_LIMITS.winners.max),
  /** "drawn again after DeeDeeBricks didn't answer": those drawn and passed over. */
  redrawn: z.array(person.extend({ why: passedWhy })).max(GIVEAWAY_LIMITS.winners.max * 10),
  outcome: z.enum(["done", "cancelled", "open"]),
  /**
   * Cancelled: how many prices and rewards were given back, and the redemptions Twitch refused to refund. `currency` is
   * what the price's was called then; none when no price was, or in a row from before it was kept.
   */
  givenBack: z
    .strictObject({
      coins: z.number().int().nonnegative(),
      currency: z.string().max(30).optional(),
      rewards: z.number().int().nonnegative(),
      refused: z.number().int().nonnegative(),
    })
    .nullable(),
  /** "You", "PixelWarden (mod view)", "Rookwood (!giveaway)", "a rule". */
  by: z.string().max(80),
  /** Who entered is kept for the last 20 giveaways only. */
  entrantsKept: z.boolean(),
  pretend: z.boolean(),
});
export type GiveawayHistoryRow = z.output<typeof giveawayHistoryRowSchema>;

/** "Who entered" for one giveaway in History. */
export const giveawayEntrantsShape = z.strictObject({
  run: giveawayRunIdSchema,
  prize: z.string().max(GIVEAWAY_LIMITS.prize),
  /** Null when the list wasn't kept (older than the last 20). */
  entrants: z
    .array(z.strictObject({ user: person, via: z.enum(GIVEAWAY_VIA), at, won: z.boolean() }))
    .max(GIVEAWAY_LIMITS.entrants)
    .nullable(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GiveawayEntrants extends z.output<typeof giveawayEntrantsShape> {}
export const giveawayEntrantsSchema: z.ZodType<GiveawayEntrants, GiveawayEntrants> = giveawayEntrantsShape;

/** D-09-won and S-46: one viewer's giveaways. Newest win first. */
export const giveawayViewerShape = z.strictObject({
  entered: z.number().int().nonnegative(),
  won: z.array(z.strictObject({ prize: z.string().max(GIVEAWAY_LIMITS.prize), at })).max(GIVEAWAY_LIMITS.history),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GiveawayViewer extends z.output<typeof giveawayViewerShape> {}
export const giveawayViewerSchema: z.ZodType<GiveawayViewer, GiveawayViewer> = giveawayViewerShape;

// ---------------------------------------------------------------- the state (giveaways.state)

export const giveawaysStateShape = z.strictObject({
  /** The saved giveaways, in S-62's order: last run first, never-run last. */
  saved: z.array(giveawaySetupSchema).max(GIVEAWAY_LIMITS.saved),
  settings: giveawaySettingsSchema,
  /** The giveaway running now (or done and still on the panel), or null. */
  now: giveawayNowSchema.nullable(),
  /** A Coins raffle is running: Run is greyed (D-55 "Run is greyed while another giveaway or a Coins raffle runs"). */
  raffleRunning: z.boolean(),
  /** History's newest, without who entered (giveaways.history gives all; giveaways.entrants one list). */
  history: z.array(giveawayHistoryRowSchema).max(20),
  historyCount: z.number().int().nonnegative(),
  /** What S-63 greys, with the reasons it gives. */
  facts: z.strictObject({
    live: z.boolean(),
    /** A Twitch channel is signed in. */
    channel: z.boolean(),
    /** The channel can have channel point rewards (Affiliate or Partner); null while not known. */
    rewards: z.boolean().nullable(),
    pointsOn: z.boolean(),
    /** The streamer's own login (for "{channel}" and "You"), and the bot account ShowSteward speaks as, if any. */
    login: z.string().max(25).nullable(),
    bot: z.string().max(25).nullable(),
    /** The currencies a price can use. */
    currencies: z.array(z.strictObject({ id: currencyIdSchema, name: z.string().max(30) })).max(10),
    /** Layouts with a Giveaway card (S-63 "In 2 of your layouts"). */
    cardLayouts: z.number().int().nonnegative(),
    /** Rehearsal or Try it is running: what runs is pretend. */
    pretend: z.boolean(),
  }),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GiveawaysState extends z.output<typeof giveawaysStateShape> {}
export const giveawaysStateSchema: z.ZodType<GiveawaysState, GiveawaysState> = giveawaysStateShape;

/**
 * What every giveaways.* method answers. `message` is the Core's own words for a toast ("Elden Ring key is open").
 * `changedElsewhere`: a save from an older version (a mod changed it): the screen reads it again.
 */
export const giveawaysResultShape = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), state: giveawaysStateSchema, message: z.string().max(300), id: giveawayIdSchema.nullable() }),
  z.strictObject({ ok: z.literal(false), state: giveawaysStateSchema, reason: z.string().max(300), changedElsewhere: z.boolean() }),
]);
export type GiveawaysResult =
  { ok: true; state: GiveawaysState; message: string; id: string | null } | { ok: false; state: GiveawaysState; reason: string; changedElsewhere: boolean };
export const giveawaysResultSchema: z.ZodType<GiveawaysResult, GiveawaysResult> = giveawaysResultShape;

// ---------------------------------------------------------------- method params

/** Save a giveaway. `giveaway.id` that isn't saved yet makes a new one. `base`: the version it was changed from. */
export const giveawaySaveParamsShape = z.object({ giveaway: giveawaySetupSchema, base: z.number().int().nonnegative().nullable() });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GiveawaySaveParams extends z.output<typeof giveawaySaveParamsShape> {}
export const giveawaySaveParamsSchema: z.ZodType<GiveawaySaveParams, GiveawaySaveParams> = giveawaySaveParamsShape;

export const giveawayIdParamsShape = z.object({ id: giveawayIdSchema });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GiveawayIdParams extends z.output<typeof giveawayIdParamsShape> {}
export const giveawayIdParamsSchema: z.ZodType<GiveawayIdParams, GiveawayIdParams> = giveawayIdParamsShape;

export const giveawaySettingsParamsShape = z.object({ settings: giveawaySettingsSchema });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GiveawaySettingsParams extends z.output<typeof giveawaySettingsParamsShape> {}
export const giveawaySettingsParamsSchema: z.ZodType<GiveawaySettingsParams, GiveawaySettingsParams> = giveawaySettingsParamsShape;

/** Pick someone in chat now: an optional prize; `draw` draws at once (a deck button, a hotkey). */
export const giveawayPickParamsShape = z.object({
  prize: z.string().trim().max(GIVEAWAY_LIMITS.prize),
  draw: z.boolean(),
  /** D-57's checks that narrow who can be picked ("Followers only", "Watched at least 10 minutes"); left out: anyone in chat. */
  who: giveawayWhoSchema.optional(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GiveawayPickParams extends z.output<typeof giveawayPickParamsShape> {}
export const giveawayPickParamsSchema: z.ZodType<GiveawayPickParams, GiveawayPickParams> = giveawayPickParamsShape;

/** Draw a winner (closes entries first when open). `look`: the card or the names on the wheel; null is the giveaway's own. */
export const giveawayDrawParamsShape = z.object({ look: z.enum(GIVEAWAY_DRAW_LOOKS).nullable() });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GiveawayDrawParams extends z.output<typeof giveawayDrawParamsShape> {}
export const giveawayDrawParamsSchema: z.ZodType<GiveawayDrawParams, GiveawayDrawParams> = giveawayDrawParamsShape;

/** Accept or Draw again for one winner by `place`; null is the latest (or, for Accept, all waiting: "Accept all 3"). */
export const giveawayPlaceParamsShape = z.object({ place: z.number().int().min(1).max(GIVEAWAY_LIMITS.winners.max).nullable() });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GiveawayPlaceParams extends z.output<typeof giveawayPlaceParamsShape> {}
export const giveawayPlaceParamsSchema: z.ZodType<GiveawayPlaceParams, GiveawayPlaceParams> = giveawayPlaceParamsShape;

/** Search the running giveaway's entrants (D-55, MV-19). */
export const giveawayFindParamsShape = z.object({ find: z.string().max(100) });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GiveawayFindParams extends z.output<typeof giveawayFindParamsShape> {}
export const giveawayFindParamsSchema: z.ZodType<GiveawayFindParams, GiveawayFindParams> = giveawayFindParamsShape;
export const giveawayFoundSchema = z.array(giveawayEntryRowSchema).max(GIVEAWAY_LIMITS.found);
export type GiveawayFound = z.output<typeof giveawayFoundSchema>;

export const giveawayRunParamsShape = z.object({ run: giveawayRunIdSchema });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GiveawayRunParams extends z.output<typeof giveawayRunParamsShape> {}
export const giveawayRunParamsSchema: z.ZodType<GiveawayRunParams, GiveawayRunParams> = giveawayRunParamsShape;

export const giveawayHistorySchema = z.array(giveawayHistoryRowSchema).max(GIVEAWAY_LIMITS.history);
export type GiveawayHistory = z.output<typeof giveawayHistorySchema>;

export const giveawayViewerParamsShape = z.object({ userId: z.string().min(1).max(64) });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GiveawayViewerParams extends z.output<typeof giveawayViewerParamsShape> {}
export const giveawayViewerParamsSchema: z.ZodType<GiveawayViewerParams, GiveawayViewerParams> = giveawayViewerParamsShape;

/** "Export entrants and winners": one CSV file, written to the path the window process chose. */
export const giveawayCsvResultSchema = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), rows: z.number().int().nonnegative(), message: z.string().max(300) }),
  z.strictObject({ ok: z.literal(false), reason: z.string().max(300) }),
]);
export type GiveawayCsvResult = z.output<typeof giveawayCsvResultSchema>;

/** The CSV's header row (S-62 "Export entrants and winners"). */
export const GIVEAWAY_CSV_COLUMNS = ["Date", "Prize", "Twitch name", "Twitch user id", "How they entered", "Won"] as const;

// ---------------------------------------------------------------- on stream (O-32, O-33, S-O30)

/** The widget's type in a layout, and the prop the Core fills on it. */
export const GIVEAWAY_CARD_WIDGET = "giveaway-card";
export const GIVEAWAY_CARD_PROP = "giveaway";

/**
 * What the Core puts in the Giveaway card's `giveaway` prop: null when no giveaway is running or showing its winner
 * (the card is not on the overlay then). Names go through family friendly before they are put here.
 * - "open": `endsAt` null with no timer (no bar). The page says "Last call" in the last GIVEAWAY_LAST_CALL_MS.
 * - "closed": entries closed, waiting for the draw.
 * - "drawing": the card shuffles `shuffle` for GIVEAWAY_DRAW_MS, from `startedAt`, and lands on `winner`. With the
 *   names on the wheel, the card steps aside (`onWheel`) and shows the winner after.
 * - "winner": the winner, with the claim countdown to `claimUntil` when the claim timer is on.
 * - "accepted": the winner accepted; shown until `showUntil`.
 */
export const giveawayOnStreamSchema = z
  .discriminatedUnion("phase", [
    z.strictObject({
      phase: z.literal("open"),
      id: z.string().min(1).max(40),
      prize: z.string().max(GIVEAWAY_LIMITS.prize),
      openedAt: at,
      endsAt: at.nullable(),
      count: z.number().int().nonnegative(),
      /** The last few in, newest first, with when ("just now", "4 s"). */
      last: z.array(z.strictObject({ name: z.string().max(64), at })).max(10),
      /** How to enter, in parts the page sets in type: the command (`!join`), the reward's title, the word. */
      enter: z.strictObject({ command: z.string().max(51).nullable(), reward: z.string().max(45).nullable(), word: z.string().max(30).nullable() }),
      /** "Followers only", "Anyone in chat". */
      who: z.string().max(80),
      test: z.boolean(),
    }),
    z.strictObject({
      phase: z.literal("closed"),
      id: z.string().min(1).max(40),
      prize: z.string().max(GIVEAWAY_LIMITS.prize),
      count: z.number().int().nonnegative(),
      test: z.boolean(),
    }),
    z.strictObject({
      phase: z.literal("drawing"),
      id: z.string().min(1).max(40),
      prize: z.string().max(GIVEAWAY_LIMITS.prize),
      count: z.number().int().nonnegative(),
      /** Names to shuffle, the winner among them. */
      shuffle: z.array(z.string().max(64)).max(GIVEAWAY_LIMITS.shuffleNames),
      winner: z.string().max(64),
      startedAt: at,
      /** The names spin on the Wheel instead: the card steps aside until it lands. */
      onWheel: z.boolean(),
      test: z.boolean(),
    }),
    z.strictObject({
      phase: z.literal("winner"),
      id: z.string().min(1).max(40),
      prize: z.string().max(GIVEAWAY_LIMITS.prize),
      winner: z.string().max(64),
      claimUntil: at.nullable(),
      /** Several winners: "2 of 3". */
      place: z.number().int().min(1),
      of: z.number().int().min(1),
      test: z.boolean(),
    }),
    z.strictObject({
      phase: z.literal("accepted"),
      id: z.string().min(1).max(40),
      prize: z.string().max(GIVEAWAY_LIMITS.prize),
      winner: z.string().max(64),
      place: z.number().int().min(1),
      of: z.number().int().min(1),
      showUntil: at,
      test: z.boolean(),
    }),
  ])
  .nullable();
export type GiveawayOnStream = z.output<typeof giveawayOnStreamSchema>;

/** S-O30's settings, in the widget's props (each optional there: a missing one is its default). */
export const GIVEAWAY_CARD_LIMITS = { title: 40 } as const;
export const GIVEAWAY_CARD_NAMES = [0, 3, 5] as const;
export const GIVEAWAY_CARD_DEFAULTS = {
  title: "Giveaway",
  /** "Who just entered": how many of the last names show; 0 shows none. */
  names: 3 as (typeof GIVEAWAY_CARD_NAMES)[number],
  /** "Who can enter" line ("Followers only"). */
  showWho: true,
  /** The claim countdown under the winner. */
  showClaim: true,
  /** "How long the winner stays" after Accept, in seconds. */
  winnerSeconds: 15 as (typeof GIVEAWAY_WINNER_SECONDS)[number],
} as const;
export const giveawayCardSettingsSchema = z.strictObject({
  title: z.string().max(GIVEAWAY_CARD_LIMITS.title),
  names: z.literal(GIVEAWAY_CARD_NAMES),
  showWho: z.boolean(),
  showClaim: z.boolean(),
  winnerSeconds: z.literal(GIVEAWAY_WINNER_SECONDS),
});
export type GiveawayCardSettings = z.output<typeof giveawayCardSettingsSchema>;

/** The card's settings from its props, each missing one its default; null when one there can't be used. */
export function giveawayCardSettings(props: Readonly<Record<string, unknown>>): GiveawayCardSettings | null {
  const picked = Object.fromEntries(
    Object.keys(GIVEAWAY_CARD_DEFAULTS).map((k) => [k, props[k] ?? GIVEAWAY_CARD_DEFAULTS[k as keyof typeof GIVEAWAY_CARD_DEFAULTS]]),
  );
  const parsed = giveawayCardSettingsSchema.safeParse(picked);
  return parsed.success ? parsed.data : null;
}

/** A sample for the card's preview (S-O30) and the layout editor: an open giveaway, as drawn in O-32. */
export function sampleGiveawayOpen(now: number): NonNullable<GiveawayOnStream> {
  return {
    phase: "open",
    id: "sample-giveaway",
    prize: "Elden Ring key (Steam)",
    openedAt: now - 108_000,
    endsAt: now + 192_000,
    count: 214,
    last: [
      { name: "Peat_and_Moss", at: now },
      { name: "DeeDeeBricks", at: now - 4_000 },
      { name: "new_neighbour", at: now - 9_000 },
    ],
    enter: { command: "!join", reward: "Enter the giveaway", word: null },
    who: "Followers only",
    test: true,
  };
}

// ---------------------------------------------------------------- rule triggers (S-17) and actions

/** The events rules start on. Their names follow `eventTypeSchema`: no hyphens. */
export const GIVEAWAY_EVENTS = {
  opened: "giveaway.opened",
  entered: "giveaway.entered",
  closed: "giveaway.closed",
  drawn: "giveaway.drawn",
  accepted: "giveaway.accepted",
  cancelled: "giveaway.cancelled",
} as const;

const giveawayRef = z.object({ id: giveawayIdSchema.nullable(), name: z.string().max(GIVEAWAY_LIMITS.name), prize: z.string().max(GIVEAWAY_LIMITS.prize) });
/** Who did it, when a mod did (D-50 "Rookwood drew…"); left out otherwise. */
const modRef = z.object({ login: z.string().max(25), name: z.string().max(64) }).optional();

export const giveawayOpenedPayloadSchema = z.object({ giveaway: giveawayRef, mod: modRef });
export const giveawayEnteredPayloadSchema = z.object({
  giveaway: giveawayRef,
  user: viewerRefSchema,
  via: z.enum(GIVEAWAY_VIA),
  count: z.number().int().nonnegative(),
});
export const giveawayClosedPayloadSchema = z.object({ giveaway: giveawayRef, count: z.number().int().nonnegative(), mod: modRef });
export const giveawayDrawnPayloadSchema = z.object({
  giveaway: giveawayRef,
  user: viewerRefSchema,
  place: z.number().int().min(1),
  inDraw: z.number().int().nonnegative(),
  mod: modRef,
});
export const giveawayAcceptedPayloadSchema = z.object({ giveaway: giveawayRef, user: viewerRefSchema, place: z.number().int().min(1), mod: modRef });
export const giveawayCancelledPayloadSchema = z.object({ giveaway: giveawayRef, count: z.number().int().nonnegative(), mod: modRef });
export type GiveawayOpenedPayload = z.output<typeof giveawayOpenedPayloadSchema>;
export type GiveawayEnteredPayload = z.output<typeof giveawayEnteredPayloadSchema>;
export type GiveawayClosedPayload = z.output<typeof giveawayClosedPayloadSchema>;
export type GiveawayDrawnPayload = z.output<typeof giveawayDrawnPayloadSchema>;
export type GiveawayAcceptedPayload = z.output<typeof giveawayAcceptedPayloadSchema>;
export type GiveawayCancelledPayload = z.output<typeof giveawayCancelledPayloadSchema>;

const SAMPLE_GIVEAWAY = { id: "gv-sample1", name: "Elden Ring key", prize: "Elden Ring key (Steam)" };
const SAMPLE_VIEWER = { id: "1234", login: "sampleviewer", displayName: "SampleViewer" };
export const GIVEAWAY_EVENT_SAMPLES = {
  opened: { giveaway: SAMPLE_GIVEAWAY } satisfies GiveawayOpenedPayload,
  entered: { giveaway: SAMPLE_GIVEAWAY, user: SAMPLE_VIEWER, via: "command", count: 12 } satisfies GiveawayEnteredPayload,
  closed: { giveaway: SAMPLE_GIVEAWAY, count: 214 } satisfies GiveawayClosedPayload,
  drawn: { giveaway: SAMPLE_GIVEAWAY, user: SAMPLE_VIEWER, place: 1, inDraw: 209 } satisfies GiveawayDrawnPayload,
  accepted: { giveaway: SAMPLE_GIVEAWAY, user: SAMPLE_VIEWER, place: 1 } satisfies GiveawayAcceptedPayload,
  cancelled: { giveaway: SAMPLE_GIVEAWAY, count: 31 } satisfies GiveawayCancelledPayload,
};

/** Rule actions (S-17): run a saved giveaway, close entries, draw a winner; start a Coins raffle. */
export const GIVEAWAY_ACTIONS = {
  run: "giveaway.run",
  close: "giveaway.close",
  draw: "giveaway.draw",
  raffle: "raffle.start",
} as const;
/** "raffle.start" params: the pot and seconds, each left out for the raffle's own. */
export const raffleStartParamsSchema = z.object({
  pot: z.number().int().min(1).max(1_000_000_000_000).optional(),
  seconds: z.number().int().min(5).max(600).optional(),
});
export type RaffleStartParams = z.output<typeof raffleStartParamsSchema>;
