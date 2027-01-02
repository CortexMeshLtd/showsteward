/**
 * The quote book (S-52, Studio › Stream › Quotes; decision record 63). One numbered list of things said on
 * stream, with who said them, the game and the date.
 *
 * - Each quote keeps its number for good. A new one takes the number after the highest; deleting one leaves a
 *   gap. "Close the gaps" is the only thing that renumbers, and the page asks first. Quotes brought across from
 *   Firebot keep Firebot's numbers.
 * - Chat has !quote (random), !quote 17, !quote <word> (in the words or who said it), !quote last and
 *   !quote add [@name] <words>. Changing and deleting happen on the page only. A quote goes to chat only.
 * - The quotes hold viewers' names: they travel in a set-up file only with "Quotes and viewer points", and never
 *   in a support bundle. The settings here (who can, the wait, the words) hold none.
 */
import { z } from "zod";
import { BUILTIN_USE_LEVELS } from "./stream-info.js";

export const QUOTES_LIMITS = {
  /** The most quotes kept. */
  quotes: 20_000,
  /** The longest quote: "Up to 500 characters". */
  text: 500,
  /** Who said it, and who added it. */
  name: 100,
  /** The game or category. */
  game: 200,
  /** The highest number a quote can have. */
  number: 10_000_000,
  /** The longest search. */
  find: 100,
  /** Other names for !quote. */
  aliases: 10,
  /** The longest reply. */
  reply: 500,
  /** The longest wait between quotes: a day. */
  waitSeconds: 24 * 60 * 60,
  /** Gaps named in the state ("13, 15 and 208 were deleted"); `gapCount` has them all. */
  gapsNamed: 20,
  /** Roles under "Or anyone with" (REGULARS_LIMITS.roles). */
  roles: 50,
} as const;

/** Who can add, and who can bring quotes up: each choice includes the ones to its right; the streamer always can. */
export const QUOTE_LEVELS = BUILTIN_USE_LEVELS;
export type QuoteLevel = (typeof QUOTE_LEVELS)[number];

/** One quote. `at`: when it was added, milliseconds since the Unix epoch; null when not known. */
const quoteShape = z.object({
  id: z.number().int().min(1).max(QUOTES_LIMITS.number),
  text: z.string().min(1).max(QUOTES_LIMITS.text),
  by: z.string().max(QUOTES_LIMITS.name),
  addedBy: z.string().max(QUOTES_LIMITS.name),
  game: z.string().max(QUOTES_LIMITS.game),
  at: z.number().int().nonnegative().nullable(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface QuoteView extends z.output<typeof quoteShape> {}
export const quoteSchema: z.ZodType<QuoteView, QuoteView> = quoteShape;

/** S-52 "What it says": one line for each answer. */
export const QUOTE_REPLIES = ["show", "added", "noNumber", "notFound", "empty"] as const;
export type QuoteReply = (typeof QUOTE_REPLIES)[number];

/** As drawn in S-52. */
export const QUOTE_STARTING_REPLIES: Readonly<Record<QuoteReply, string>> = {
  show: '#{number}: "{words}" said {by}, playing {game}, {date}',
  added: 'Quote #{number} added: "{words}" said {by}',
  noNumber: "There's no quote #{number}.",
  notFound: 'No quote has "{input}" in it.',
  empty: "There are no quotes yet.",
};

/** S-52 "Click to insert", in its order. */
export const QUOTE_VARIABLES = ["number", "words", "by", "game", "date", "user", "input"] as const;

const word = z.string().regex(/^[a-z0-9_]{1,50}$/, "Use letters, digits and _ only.");

const quoteSettingsShape = z.strictObject({
  /** The page's switch: the quote commands answer in chat. */
  on: z.boolean(),
  /** "Who can add quotes". */
  addBy: z.enum(QUOTE_LEVELS),
  /**
   * "Or anyone with" under Who can add quotes (decision record 63): the streamer's own roles, by id, that may add as
   * well. They widen who can add, never narrow it. A role deleted in Viewers is taken out by the Core.
   */
  addRoles: z.array(z.string().regex(/^[a-z0-9-]{1,40}$/, "That isn't one of your roles.")).max(QUOTES_LIMITS.roles),
  /** "Who can bring quotes up": !quote, !quote 17, !quote castle and !quote last. */
  askBy: z.enum(QUOTE_LEVELS),
  /** "Wait between quotes", for everyone. Adding never waits. */
  waitSeconds: z
    .number()
    .int("Write a whole number of seconds.")
    .min(0, "Write a whole number of seconds, up to a day.")
    .max(QUOTES_LIMITS.waitSeconds, "Write a whole number of seconds, up to a day."),
  /** "Also works as": other names for !quote, lower case, without "!". */
  aliases: z.array(word).max(QUOTES_LIMITS.aliases, `!quote can have up to ${QUOTES_LIMITS.aliases} other names.`),
  replies: z.strictObject(
    Object.fromEntries(QUOTE_REPLIES.map((k) => [k, z.string().max(QUOTES_LIMITS.reply, `A reply can be up to ${QUOTES_LIMITS.reply} characters.`)])) as Record<
      QuoteReply,
      z.ZodString
    >,
  ),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface QuoteSettings extends z.output<typeof quoteSettingsShape> {}
export const quoteSettingsSchema: z.ZodType<QuoteSettings, QuoteSettings> = quoteSettingsShape;

/** A new copy: on, Mods, VIPs and you can add, everyone can bring them up, 10 seconds, also !quotes (S-52). */
export const QUOTE_STARTING_SETTINGS: QuoteSettings = {
  on: true,
  addBy: "vips",
  addRoles: [],
  askBy: "everyone",
  waitSeconds: 10,
  aliases: ["quotes"],
  replies: { ...QUOTE_STARTING_REPLIES },
};

/** The `quotes.state` topic, after every change; the current state arrives first on subscribe. */
const quotesStateShape = z.object({
  settings: quoteSettingsSchema,
  /** How many quotes there are. */
  count: z.number().int().nonnegative(),
  /** The lowest and highest numbers; null with no quotes. */
  lowest: z.number().int().positive().nullable(),
  highest: z.number().int().positive().nullable(),
  /** The number the next quote takes. */
  next: z.number().int().positive(),
  /** The first numbers missing between 1 and the highest, and how many there are in all. */
  gaps: z.array(z.number().int().positive()).max(QUOTES_LIMITS.gapsNamed),
  gapCount: z.number().int().nonnegative(),
  /** S-52's banner: the last import brought quotes across, and it is still in. `kept`: they kept their numbers. */
  imported: z
    .object({
      source: z.enum(["firebot", "v1"]),
      at: z.number().int().nonnegative(),
      count: z.number().int().nonnegative(),
      kept: z.boolean(),
    })
    .nullable(),
  /** What you're playing now (the Twitch category), which "Add a quote" starts with; "" when not known. Read when asked, not sent as it changes. */
  game: z.string().max(QUOTES_LIMITS.game),
  /**
   * Whose quote book this is (lesson 41: each channel has its own): the signed-in channel's ("signed-in"); with
   * nobody signed in, the channel signed in to last ("last"), or none yet ("none"), whose book goes with the first
   * channel signed in.
   */
  channel: z.enum(["signed-in", "last", "none"]),
  /** Goes up with every change to a quote, so a window knows to ask for the list again. */
  version: z.number().int().nonnegative(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface QuotesState extends z.output<typeof quotesStateShape> {}
export const quotesStateSchema: z.ZodType<QuotesState, QuotesState> = quotesStateShape;

export const QUOTES_ORDERS = ["newest", "oldest", "number", "by"] as const;
export type QuotesOrder = (typeof QUOTES_ORDERS)[number];

const quotesListParamsShape = z.object({
  /** Words, a name or a game; "" for every quote. */
  find: z.string().max(QUOTES_LIMITS.find),
  order: z.enum(QUOTES_ORDERS),
  /** How many to send: the page asks for 50 more at a time. */
  limit: z.number().int().min(1).max(QUOTES_LIMITS.quotes),
});
// Params are written out as a type (not an interface), so a request's params stay a plain record; named, so the contract stays short (TS7056).
export type QuotesListParams = { find: string; order: QuotesOrder; limit: number };
export const quotesListParamsSchema: z.ZodType<QuotesListParams, QuotesListParams> = quotesListParamsShape;

const quotesListShape = z.object({
  quotes: z.array(quoteSchema).max(QUOTES_LIMITS.quotes),
  /** How many match, of which the first `limit` are in `quotes`. */
  found: z.number().int().nonnegative(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface QuotesList extends z.output<typeof quotesListShape> {}
export const quotesListSchema: z.ZodType<QuotesList, QuotesList> = quotesListShape;

const words = z.string().max(QUOTES_LIMITS.text, `A quote can be up to ${QUOTES_LIMITS.text} characters.`);
const name = z.string().max(QUOTES_LIMITS.name, `A name can be up to ${QUOTES_LIMITS.name} characters.`);
const game = z.string().max(QUOTES_LIMITS.game, `A game can be up to ${QUOTES_LIMITS.game} characters.`);
const when = z.number().int().nonnegative().nullable();

const quotesAddParamsShape = z.object({ text: words, by: name, game, at: when, asNew: z.string().min(1).max(64).optional() });
/**
 * S-52 "Add a quote": it takes the next number. `asNew`: made once by the form, and sent each time it tries: a quote a
 * full disk wouldn't take is in the book all the same, so the next try changes that one (as asNewSchema, rules.ts).
 */
export type QuotesAddParams = { text: string; by: string; game: string; at: number | null; asNew?: string | undefined };
export const quotesAddParamsSchema: z.ZodType<QuotesAddParams, QuotesAddParams> = quotesAddParamsShape;
const quotesEditParamsShape = z.object({
  id: z.number().int().min(1).max(QUOTES_LIMITS.number),
  text: words.optional(),
  by: name.optional(),
  game: game.optional(),
  at: when.optional(),
});
/** S-52, a quote changed in its row: only what was changed is sent. The number stays. */
export type QuotesEditParams = { id: number; text?: string | undefined; by?: string | undefined; game?: string | undefined; at?: number | null | undefined };
export const quotesEditParamsSchema: z.ZodType<QuotesEditParams, QuotesEditParams> = quotesEditParamsShape;
export type QuotesRemoveParams = { id: number };
export const quotesRemoveParamsSchema: z.ZodType<QuotesRemoveParams, QuotesRemoveParams> = z.object({ id: z.number().int().min(1).max(QUOTES_LIMITS.number) });
export type QuotesSaveSettingsParams = { settings: QuoteSettings };
export const quotesSaveSettingsParamsSchema: z.ZodType<QuotesSaveSettingsParams, QuotesSaveSettingsParams> = z.object({ settings: quoteSettingsSchema });

/** `id`: the quote added or changed; null for the others. */
export type QuotesResult = { ok: true; state: QuotesState; id: number | null } | { ok: false; state: QuotesState; reason: string };
export const quotesResultSchema: z.ZodType<QuotesResult, QuotesResult> = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), state: quotesStateSchema, id: z.number().int().positive().nullable() }),
  z.object({ ok: z.literal(false), state: quotesStateSchema, reason: z.string().max(300) }),
]);

/** S-52 Save as CSV: the window process chose the file; how many quotes went in. */
export interface QuotesCsvResult {
  count: number;
}
export const quotesCsvResultSchema: z.ZodType<QuotesCsvResult, QuotesCsvResult> = z.object({ count: z.number().int().nonnegative() });

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** "21 Dec 2026", on this computer's calendar: the page's Date column, {date} in chat and the CSV file. "" when not known. */
export function quoteDate(at: number | null): string {
  if (at === null) return "";
  const d = new Date(at);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** The months as quoteDate writes them, for reading a typed date back. */
export const QUOTE_MONTHS: readonly string[] = MONTHS;
