/**
 * The quote book (S-52, Studio › Stream › Quotes; decision record 63).
 *
 * The quotes are the `quotes` area (../settings-import/stores.ts), where the importer also puts Firebot's, with
 * Firebot's numbers. Each quote keeps its number for good: a new one takes the number after the highest, and
 * deleting one leaves a gap. Close the gaps (asked first, on the page) is the only thing that renumbers.
 *
 * In chat, for "quote" and its other names, while the page's switch is on:
 *
 *   !quote                    a quote picked at random                         (who can bring quotes up)
 *   !quote 17                 quote 17, or "There's no quote #17."
 *   !quote castle             a quote with "castle" in its words or who said it, at random if several
 *   !quote last               the newest quote (the highest number)
 *   !quote add [@name] words  adds the next number: said by @name, or by the streamer without one, with
 *                             the category now and today's date                (who can add: VIPs, mods and you)
 *
 * Someone who may not use a form gets no reply. Bringing quotes up waits "Wait between quotes" after the last
 * answer, for everyone; adding never waits. A reply longer than Twitch's 500 characters is cut with "…".
 * Changing and deleting happen on the page only. A quote goes to chat only, never on stream.
 *
 * While one of the streamer's own commands or rules answers to the same word, the quote book stands aside for it.
 * Test events do nothing. A pretend viewer's !quote add (a rehearsal, D-47) is answered as if added and keeps
 * nothing; real chat during a rehearsal is real. Adding and deleting are listed in Activity with who did it.
 *
 * Each channel has its own book (lesson 41): what is read and changed is always the signed-in channel's, and
 * signing in to another channel puts this one's aside (../settings/channel-books.ts). With nobody signed in, the
 * page shows the book of the channel signed in to last; a book from before books were per channel goes with the
 * first channel signed in.
 */
import {
  QUOTE_STARTING_REPLIES,
  quoteDate,
  QUOTES_LIMITS,
  quoteSettingsSchema,
  type QuoteLevel,
  type QuoteSettings,
  type QuotesEditParams,
  type QuotesList,
  type QuotesListParams,
  type QuotesResult,
  type QuotesState,
  type StreamEvent,
} from "@showsteward/protocol";
import { CHAT_COMMAND_REFUSAL, looksLikeChatCommand } from "../chat/index.js";
import { wordTakenMessage, type CommandWordKind, type CommandWords } from "../commands/index.js";
import { counterRoleAllows } from "../counters/index.js";
import { payloadOf, personOf, renderTemplate, type DeliveryMeta, type EventBus, type EventPerson, type FollowerCheck } from "../engine/index.js";
import { steadyNow, type Clock, type Logger } from "../ports/index.js";
import { whoseBook, type Settings } from "../settings/index.js";
import { quotesArea, quotesForChannel, settingsImportArea, type ImportRecord, type Quote, type QuotesSettings } from "../settings-import/index.js";
import { quoteSettingsArea, quoteWord } from "./area.js";

/** The word that can't be changed: "The name !quote itself can't be changed." */
export const QUOTE_WORD = "quote";
/** Everything else with a word viewers type, besides the streamer's own commands and rules. */
const NOT_COMMANDS: readonly CommandWordKind[] = ["counter", "wheel", "builtin", "points", "game"];
/** Twitch's longest chat message. */
const CHAT_MAX = 500;

/** What a viewer asked for after !quote. */
export type QuoteRequest =
  | { kind: "random" }
  | { kind: "number"; number: number }
  | { kind: "last" }
  | { kind: "find"; words: string }
  | { kind: "add"; by: string | null; text: string };

/** A quote's words, tidied: one space between words, and without a pair of quotation marks around them all (the replies add their own). */
export function quoteText(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  const inner = /^["“]([\s\S]*)["”]$/.exec(t)?.[1]?.trim();
  return inner && !/["“”]/.test(inner) ? inner : t;
}

/**
 * Reads what follows the command. "add" takes the rest as the words; an @name straight after it is who said it
 * (the @ is dropped). Null for an add with no words: ignored.
 */
export function readQuoteRequest(argsText: string): QuoteRequest | null {
  const text = argsText.trim();
  if (text === "") return { kind: "random" };
  const add = /^add(?:\s+([\s\S]*))?$/i.exec(text);
  if (add) {
    let rest = (add[1] ?? "").trim();
    let by: string | null = null;
    const named = /^@([A-Za-z0-9_]{1,25})[,:]?(?:\s+([\s\S]*))?$/.exec(rest);
    if (named) {
      by = named[1]!;
      rest = (named[2] ?? "").trim();
    }
    rest = quoteText(rest).slice(0, QUOTES_LIMITS.text).trim();
    return rest ? { kind: "add", by, text: rest } : null;
  }
  if (/^last$/i.test(text)) return { kind: "last" };
  const number = /^#?(\d{1,8})$/.exec(text);
  if (number) return { kind: "number", number: Number(number[1]) };
  return { kind: "find", words: text.replace(/\s+/g, " ").slice(0, QUOTES_LIMITS.find) };
}

/** The quotes with `words` in their words or who said it, ignoring capitals and an @ before a name. */
export function quotesMatching(quotes: readonly Quote[], words: string): Quote[] {
  const find = words.trim().replace(/^@/, "").toLowerCase();
  if (!find) return [...quotes];
  return quotes.filter((q) => q.text.toLowerCase().includes(find) || q.by.toLowerCase().includes(find));
}

/** Cut to Twitch's 500 characters, with "…". */
export const toChatLength = (text: string): string => (text.length > CHAT_MAX ? `${text.slice(0, CHAT_MAX - 1).trimEnd()}…` : text);

/** A quote's variables: {number}, {words}, {by}, {game} and {date}. */
export const quoteVariables = (q: Quote): Record<string, string> => ({ number: String(q.id), words: q.text, by: q.by, game: q.game, date: quoteDate(q.at) });

/**
 * "Showing a quote" filled in. With the drawn words, a quote with no game, date or name leaves that part out
 * (", playing , " reads as broken); words of the streamer's own are filled in as written.
 */
export function showText(template: string, q: Quote, more: Record<string, string>): string {
  if (template === QUOTE_STARTING_REPLIES.show) {
    template = `#{number}: "{words}"${q.by ? " said {by}" : ""}${q.game ? ", playing {game}" : ""}${q.at !== null ? ", {date}" : ""}`;
  }
  return renderTemplate(template, { ...more, ...quoteVariables(q) }).trim();
}

/** Every quote as a CSV file a spreadsheet opens: number, words, who said it, game, date, added by. */
export function quotesCsv(quotes: readonly Quote[]): string {
  // A cell starting with = + - @ would be worked out as a formula by a spreadsheet: viewers' words never are.
  const cell = (value: string): string => {
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const rows = [["Number", "Words", "Who said it", "Game", "Date", "Added by"].join(",")];
  for (const q of [...quotes].sort((a, b) => a.id - b.id)) rows.push([String(q.id), q.text, q.by, q.game, quoteDate(q.at), q.addedBy].map(cell).join(","));
  // The mark at the start tells a spreadsheet the file is UTF-8.
  return `\uFEFF${rows.join("\r\n")}\r\n`;
}

/**
 * S-52's banner, from the last import: it brought quotes into the book shown (`book`: its channel, and the channel
 * that took the book from before books were per channel), and is still in.
 */
export function importedQuotes(last: ImportRecord | null, book?: Pick<QuotesSettings, "channel" | "fromBefore">): QuotesState["imported"] {
  if (!last || last.undone || last.undo.quotesBefore === null) return null;
  // An import from before books were per channel went into the book the first channel took.
  if (book && book.channel !== null && (last.channel ?? book.fromBefore ?? book.channel) !== book.channel) return null;
  const line = last.lines.find((l) => l.kind === "quotes");
  if (!line) return null;
  const count = Number(line.title.replace(/[^\d]/g, ""));
  return { source: last.source, at: last.at, count: Number.isFinite(count) ? count : 0, kept: line.detail === "With their numbers" };
}

/** The numbers missing between 1 and the highest: the first few, and how many in all. */
export function quoteGaps(quotes: readonly Pick<Quote, "id">[]): { gaps: number[]; gapCount: number } {
  const ids = quotes.map((q) => q.id).sort((a, b) => a - b);
  const highest = ids.at(-1) ?? 0;
  const gaps: number[] = [];
  let expect = 1;
  for (const id of ids) {
    for (let n = expect; n < id && gaps.length < QUOTES_LIMITS.gapsNamed; n++) gaps.push(n);
    expect = id + 1;
  }
  return { gaps, gapCount: highest - ids.length };
}

export interface QuotesDeps {
  settings: Settings;
  bus: Pick<EventBus, "subscribe">;
  /**
   * Sends a reply as an automatic message, as a reply to `replyTo`. `rehearsal`: a pretend viewer asked (D-47), so it
   * never reaches Twitch. `typed`: the streamer's own line, not filled in.
   */
  reply(text: string, replyTo: string | null, rehearsal: boolean, typed: string): Promise<void>;
  /** The stream's category now ({game} as chat replies have it); "" when not known. */
  game(): string;
  /** The signed-in channel: who said a quote added without an @name, and who added one on the page. */
  streamer(): { id: string; login: string; displayName: string } | null;
  /** Who answers to a word: the quote book stands aside for the streamer's own commands, and its other names must be free. */
  words?: Pick<CommandWords, "owner" | "taken">;
  followerCheck?: FollowerCheck;
  /** Calls the listener whenever the signed-in channel may have changed (Twitch's sign-in state). Returns an unsubscribe function. */
  watchChannel?(listener: () => void): () => void;
  /** The streamer's own roles somebody in the signed-in channel has, by id, for "Or anyone with" (decision record 63). */
  rolesOf?(userId: string): readonly string[];
  /** Whether a chat filter that is on would catch this text from a viewer: such a quote is not added from chat. */
  caught?(text: string): boolean;
  /** Activity's line, with who did it. */
  note?(line: { words: (string | [string])[]; person?: { id: string; login: string; name: string } }): void;
  /** Writes a file the window process chose (Save as CSV). */
  writeFile(path: string, text: string): Promise<void>;
  /** Picks a random quote; Math.random by default. */
  random?: () => number;
  clock: Clock;
  logger: Logger;
}

export interface Quotes {
  state(): QuotesState;
  list(params: QuotesListParams): QuotesList;
  /** `addedBy`: a mod on the mod view (decision record 64), who writes their own Activity line; the streamer otherwise. */
  add(params: { text: string; by: string; game: string; at: number | null; asNew?: string | undefined }, addedBy?: string): Promise<QuotesResult>;
  edit(params: QuotesEditParams): Promise<QuotesResult>;
  /** `quiet`: no Activity line here (a mod on the mod view writes their own). */
  remove(id: number, options?: { quiet?: boolean }): Promise<QuotesResult>;
  /** Puts a deleted quote back with its own number, when the number is still free (Undo of a mod's delete, decision record 64). */
  restore(quote: Quote): Promise<QuotesResult>;
  closeGaps(): Promise<QuotesResult>;
  saveSettings(settings: QuoteSettings): Promise<QuotesResult>;
  saveCsv(path: string): Promise<{ count: number }>;
  /** Whether "Or anyone with" under Who can add quotes picks the role (S-46's question before deleting it). */
  usesRole(roleId: string): boolean;
  /** Takes a deleted role out of "Or anyone with" (decision record 63). */
  dropRole(roleId: string): Promise<void>;
  /** "!quote", while it answers: for a rehearsal's pretend audience. */
  commands(): string[];
  /** Called after every change. Returns an unsubscribe function. */
  subscribe(listener: (state: QuotesState) => void): () => void;
  /** Starts listening to chat and to the quotes. Returns a function that stops. */
  start(): () => void;
}

const sorters: Record<QuotesListParams["order"], (a: Quote, b: Quote) => number> = {
  newest: (a, b) => (b.at ?? -1) - (a.at ?? -1) || b.id - a.id,
  oldest: (a, b) => (a.at ?? Infinity) - (b.at ?? Infinity) || a.id - b.id,
  number: (a, b) => a.id - b.id,
  by: (a, b) => a.by.localeCompare(b.by, "en-GB", { sensitivity: "base" }) || a.id - b.id,
};

export function createQuotes(deps: QuotesDeps): Quotes {
  const log = deps.logger.child("quotes");
  const steady = steadyNow(deps.clock);
  const random = deps.random ?? Math.random;
  const listeners = new Set<(state: QuotesState) => void>();
  let version = 0;
  /** When a quote was last brought up in chat, for "Wait between quotes". */
  let shownAt: number | null = null;

  /** The signed-in channel's Twitch user id, or null. */
  const channelNow = (): string | null => deps.streamer()?.id ?? null;
  /** The area with the signed-in channel's book where readers look, worked out without waiting for the swap to be saved. */
  const kept = (): QuotesSettings => quotesForChannel(deps.settings.get(quotesArea), channelNow());
  const quotes = (): Quote[] => kept().quotes;
  /** Changes the signed-in channel's book, in one save with putting another channel's aside. */
  const changeBook = (fn: (book: Quote[]) => Quote[]): Promise<void> =>
    deps.settings.update(quotesArea, (current) => {
      const mine = quotesForChannel(current, channelNow());
      return { ...mine, quotes: fn(mine.quotes) };
    });
  const settings = (): QuoteSettings => deps.settings.get(quoteSettingsArea);

  function state(): QuotesState {
    const all = quotes();
    const ids = all.map((q) => q.id);
    const highest = ids.length > 0 ? Math.max(...ids) : null;
    return {
      settings: settings(),
      count: all.length,
      lowest: ids.length > 0 ? Math.min(...ids) : null,
      highest,
      next: (highest ?? 0) + 1,
      ...quoteGaps(all),
      imported: importedQuotes(deps.settings.get(settingsImportArea).last, kept()),
      channel: whoseBook(channelNow(), kept().channel),
      game: deps.game().slice(0, QUOTES_LIMITS.game),
      version,
    };
  }
  const notify = (): void => {
    const now = state();
    for (const listener of [...listeners]) listener(now);
  };
  const ok = (id: number | null): QuotesResult => ({ ok: true, state: state(), id });
  const no = (reason: string): QuotesResult => ({ ok: false, state: state(), reason: reason.slice(0, 300) });
  const streamerName = (): string => deps.streamer()?.displayName ?? "";

  /** The last quote a form tried to add. Such a one is only in the book until ShowSteward closes, so it isn't kept. */
  let tried: { asNew: string; quote: Quote } | null = null;
  const isSame = (a: Quote, b: Quote): boolean =>
    a.id === b.id && a.text === b.text && a.by === b.by && a.game === b.game && a.at === b.at && a.addedBy === b.addedBy;

  /** Adds one with the next number; null when the book is full. Kept in memory at once, so two adds never share a number. */
  async function addQuote(q: Omit<Quote, "id">, asNew?: string): Promise<Quote | null> {
    let added: Quote | null = null;
    await changeBook((book) => {
      // Tried before, and in the book without the disk: that one is changed, unless it has been deleted, changed or renumbered since.
      const before = asNew !== undefined && tried?.asNew === asNew ? tried.quote : null;
      if (before && book.some((x) => isSame(x, before))) {
        const again = { ...q, id: before.id };
        added = again;
        tried = { asNew: asNew!, quote: again };
        return book.map((x) => (isSame(x, before) ? again : x));
      }
      if (book.length >= QUOTES_LIMITS.quotes) return book;
      const id = Math.max(0, ...book.map((x) => x.id)) + 1;
      if (id > QUOTES_LIMITS.number) return book;
      added = { ...q, id };
      if (asNew !== undefined) tried = { asNew, quote: added };
      return [...book, added];
    });
    return added;
  }

  // ---------- chat ----------

  /**
   * Whether `word` starts the quote book now: switched on, one of its words, and nothing that comes before it has the
   * word. A counter, wheel or game on "quotes" (the alias it starts with) answers alone (QUOTE5-4), as games do.
   */
  function answersTo(word: string): boolean {
    const s = settings();
    if (!s.on || (word !== QUOTE_WORD && !s.aliases.includes(word))) return false;
    const owner = deps.words?.owner(word);
    if (owner && owner.kind !== "quote") {
      log.debug("something else answers to a quote word, so the quote book stood aside", { word, kind: owner.kind });
      return false;
    }
    return true;
  }

  const allows = (lvl: QuoteLevel, person: EventPerson): Promise<boolean> => counterRoleAllows(lvl, person, deps.followerCheck);
  /** Who can add: the level, or one of the roles under "Or anyone with" (they widen it, never narrow it). */
  const mayAdd = async (s: QuoteSettings, person: EventPerson): Promise<boolean> => {
    if (s.addRoles.length > 0) {
      const has = deps.rolesOf?.(person.id) ?? [];
      if (s.addRoles.some((r) => has.includes(r))) return true;
    }
    return allows(s.addBy, person);
  };

  async function onCommand(event: StreamEvent, meta: DeliveryMeta): Promise<void> {
    const p = payloadOf(event);
    if (typeof p.command !== "string" || !answersTo(p.command.toLowerCase())) return;
    const person = personOf(event);
    if (!person) return;
    const args = typeof p.argsText === "string" ? p.argsText : "";
    const request = readQuoteRequest(args);
    if (!request) return;
    const messageId = typeof p.messageId === "string" ? p.messageId : null;
    const pretend = meta.rehearsal === true;
    const s = settings();
    const say = async (typed: string, text: string): Promise<void> => {
      const out = toChatLength(text.trim());
      if (out) await deps.reply(out, messageId, pretend, typed);
    };
    const user = person.displayName;

    if (request.kind === "add") {
      if (!(await mayAdd(s, person))) {
        log.debug("a viewer who may not add quotes tried to");
        return;
      }
      // A quote is said again later from ShowSteward's account, which the filters leave alone: what they would catch
      // from a viewer is not kept (QUOTE5-3).
      if (deps.caught?.(request.text) === true) {
        log.info("a quote from chat was not added: a chat filter would catch it");
        if (!pretend)
          deps.note?.({
            words: [[user], "'s quote was not added: a chat filter would catch it", " · in chat"],
            person: { id: person.id, login: person.login, name: user },
          });
        return;
      }
      const quote: Omit<Quote, "id"> = {
        text: request.text,
        by: (request.by ?? streamerName()).slice(0, QUOTES_LIMITS.name),
        addedBy: user.slice(0, QUOTES_LIMITS.name),
        game: deps.game().slice(0, QUOTES_LIMITS.game),
        at: deps.clock.now().getTime(),
      };
      // A pretend viewer's quote is answered as it would be, and kept nowhere (D-47).
      const added = pretend ? { ...quote, id: state().next } : await addQuote(quote);
      if (!added) {
        log.warn("the quote book is full, so a quote from chat was not added");
        return;
      }
      if (!pretend) {
        log.info("quote added from chat", { quote: added.id, by: person.login });
        deps.note?.({ words: [[user], ` added quote ${added.id}`, " · in chat"], person: { id: person.id, login: person.login, name: user } });
      }
      const template = settings().replies.added;
      if (template.trim()) await say(template, renderTemplate(template, { user, input: args.trim(), ...quoteVariables(added) }));
      return;
    }

    if (!(await allows(s.askBy, person))) return;
    // Read again: the follower check may have taken a moment.
    const wait = settings().waitSeconds * 1000;
    if (wait > 0 && shownAt !== null && steady() - shownAt < wait) {
      log.debug("a quote was asked for within the wait, so there was no reply");
      return;
    }
    shownAt = steady();
    const replies = settings().replies;
    const all = quotes();
    const vars = { user, input: args.trim() };
    if (all.length === 0) {
      await say(replies.empty, renderTemplate(replies.empty, vars));
      return;
    }
    let found: Quote | undefined;
    if (request.kind === "number") {
      found = all.find((q) => q.id === request.number);
      if (!found) {
        await say(replies.noNumber, renderTemplate(replies.noNumber, { ...vars, number: String(request.number) }));
        return;
      }
    } else if (request.kind === "last") {
      found = all.reduce((a, b) => (b.id > a.id ? b : a));
    } else {
      const pool = request.kind === "find" ? quotesMatching(all, request.words) : all;
      if (pool.length === 0) {
        await say(replies.notFound, renderTemplate(replies.notFound, { ...vars, input: request.kind === "find" ? request.words : vars.input }));
        return;
      }
      found = pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
    }
    if (found) await say(replies.show, showText(replies.show, found, vars));
  }

  // ---------- the page ----------

  const tidy = (text: string): string => text.replace(/\s+/g, " ").trim();

  const service: Quotes = {
    state,

    list({ find, order, limit }) {
      const words = find.trim().toLowerCase();
      const matching = words
        ? quotes().filter((q) => q.text.toLowerCase().includes(words) || q.by.toLowerCase().includes(words) || q.game.toLowerCase().includes(words))
        : [...quotes()];
      matching.sort(sorters[order]);
      return { quotes: matching.slice(0, limit), found: matching.length };
    },

    async add({ text, by, game, at, asNew }, addedBy) {
      const words = quoteText(text);
      if (!words) return no("A quote needs its words.");
      if (quotes().length >= QUOTES_LIMITS.quotes) return no(`The quote book is full: it holds up to ${QUOTES_LIMITS.quotes.toLocaleString("en-GB")} quotes.`);
      const added = await addQuote(
        { text: words, by: tidy(by), addedBy: (addedBy ?? streamerName()).slice(0, QUOTES_LIMITS.name), game: tidy(game), at },
        asNew,
      );
      if (!added) return no(`The quote book is full: it holds up to ${QUOTES_LIMITS.quotes.toLocaleString("en-GB")} quotes.`);
      log.info("quote added on the page", { quote: added.id, by: addedBy === undefined ? "you" : "a mod" });
      if (addedBy === undefined) deps.note?.({ words: [`You added quote ${added.id}`] });
      return ok(added.id);
    },

    async edit(params) {
      if (params.text !== undefined && !quoteText(params.text)) return no("A quote needs its words.");
      let found = false;
      await changeBook((book) =>
        book.map((q) => {
          if (q.id !== params.id) return q;
          found = true;
          return {
            ...q,
            ...(params.text !== undefined ? { text: quoteText(params.text) } : {}),
            ...(params.by !== undefined ? { by: tidy(params.by) } : {}),
            ...(params.game !== undefined ? { game: tidy(params.game) } : {}),
            ...(params.at !== undefined ? { at: params.at } : {}),
          };
        }),
      );
      if (!found) return no(`Quote ${params.id} isn't in the book any more. It may have been deleted in another window.`);
      log.info("quote changed", { quote: params.id });
      return ok(params.id);
    },

    async remove(id, options) {
      if (!quotes().some((q) => q.id === id)) return no(`Quote ${id} isn't in the book any more.`);
      await changeBook((book) => book.filter((q) => q.id !== id));
      log.info("quote deleted", { quote: id });
      if (options?.quiet !== true) deps.note?.({ words: [`You deleted quote ${id}`] });
      return ok(null);
    },

    async restore(quote) {
      if (quotes().some((q) => q.id === quote.id)) return no(`Quote ${quote.id} has been used again since, so it can't be put back with its number.`);
      if (quotes().length >= QUOTES_LIMITS.quotes) return no(`The quote book is full: it holds up to ${QUOTES_LIMITS.quotes.toLocaleString("en-GB")} quotes.`);
      await changeBook((book) => [...book, quote].sort((a, b) => a.id - b.id));
      log.info("quote put back", { quote: quote.id });
      return ok(quote.id);
    },

    async closeGaps() {
      if (quoteGaps(quotes()).gapCount === 0) return no("There are no gaps to close.");
      await changeBook((book) => [...book].sort((a, b) => a.id - b.id).map((q, i) => ({ ...q, id: i + 1 })));
      log.info("quote numbers closed up", { count: quotes().length });
      return ok(null);
    },

    async saveSettings(given) {
      const parsed = quoteSettingsSchema.safeParse(given);
      if (!parsed.success) return no(parsed.error.issues[0]?.message ?? "Those settings can't be used.");
      const next = parsed.data;
      const before = settings();
      const aliases: string[] = [];
      for (const raw of next.aliases) {
        const word = quoteWord(raw);
        if (!word) return no(`"${raw.slice(0, 30)}" can't be a command: use letters, digits and _ only.`);
        if (word !== QUOTE_WORD && !aliases.includes(word)) aliases.push(word);
      }
      for (const [key, text] of Object.entries(next.replies)) {
        if (looksLikeChatCommand(text)) return no(CHAT_COMMAND_REFUSAL);
        if (key === "show" && !text.trim()) return no("Showing a quote needs some words.");
      }
      if (next.on) {
        // Only words it did not answer to before; anything else about it can always be changed.
        const fresh = [QUOTE_WORD, ...aliases].filter((w) => !before.on || (w !== QUOTE_WORD && !before.aliases.includes(w)));
        // The streamer's own commands may keep "quote" (the quote book stands aside for them), but not its other names.
        const taken =
          deps.words?.taken(
            fresh.filter((w) => w !== QUOTE_WORD),
            { kinds: [...NOT_COMMANDS, "command", "rule"] },
          ) ?? (fresh.includes(QUOTE_WORD) ? deps.words?.taken([QUOTE_WORD], { kinds: NOT_COMMANDS }) : null);
        if (taken) return no(wordTakenMessage(taken));
      }
      // A role deleted in the meantime is not kept.
      await deps.settings.set(quoteSettingsArea, { ...next, aliases, addRoles: [...new Set(next.addRoles)] });
      log.info("quote book settings changed");
      return ok(null);
    },

    async saveCsv(path) {
      const all = quotes();
      await deps.writeFile(path, quotesCsv(all));
      log.info("quotes saved as a CSV file", { count: all.length });
      return { count: all.length };
    },

    usesRole: (roleId) => settings().addRoles.includes(roleId),

    async dropRole(roleId) {
      if (!settings().addRoles.includes(roleId)) return;
      await deps.settings.update(quoteSettingsArea, (s) => ({ ...s, addRoles: s.addRoles.filter((r) => r !== roleId) }));
      log.info("a deleted role was taken out of who can add quotes");
    },

    commands() {
      return settings().on && answersTo(QUOTE_WORD) ? [`!${QUOTE_WORD}`] : [];
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    start() {
      const changed = (): void => {
        version++;
        notify();
      };
      const stops = [
        deps.settings.subscribe(quotesArea, changed),
        deps.settings.subscribe(quoteSettingsArea, notify),
        // The banner: an import (or taking one out) changes the record after the quotes.
        deps.settings.subscribe(settingsImportArea, notify),
        // Another channel signed in: its book is put where every reader looks, and the page shows it at once.
        (() => {
          let told = channelNow();
          const settle = (): void => {
            const channel = channelNow();
            if (channel === null || deps.settings.get(quotesArea).channel === channel) return;
            void changeBook((book) => book).catch((err: unknown) =>
              log.warn("could not put another channel's quote book aside", { error: err instanceof Error ? err.message : String(err) }),
            );
          };
          settle();
          return (
            deps.watchChannel?.(() => {
              const channel = channelNow();
              settle();
              if (channel === told) return;
              told = channel;
              changed();
            }) ?? (() => undefined)
          );
        })(),
        deps.bus.subscribe(
          (event: StreamEvent, meta: DeliveryMeta) => {
            if (meta.test) return;
            return onCommand(event, meta).catch((err: unknown) => {
              log.warn("a quote command did not work", { error: err instanceof Error ? err.message : String(err) });
            });
          },
          { types: ["chat.command"] },
        ),
      ];
      return () => stops.forEach((stop) => stop());
    },
  };
  return service;
}
