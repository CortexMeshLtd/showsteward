/**
 * The words of S-52, the quote book (decision record 63), kept apart from the page so they can be tested.
 */
import { QUOTE_MONTHS, quoteDate, type QuotesOrder, type QuotesState, type QuoteView } from "@showsteward/protocol";
import { dayMonthWords } from "../language.js";

/** The order list, as drawn. */
export const ORDER_LABELS: Readonly<Record<QuotesOrder, string>> = {
  newest: "Newest first",
  oldest: "Oldest first",
  number: "By number",
  by: "Who said it, A to Z",
};

/** S-52 "Click to insert", each chip's help, as drawn. */
export const VARIABLE_HELP: Readonly<Record<string, string>> = {
  number: "The quote's number",
  words: "The quote's words",
  by: "Who said it",
  game: "The game or category it was said in",
  date: "The day it was added, as 21 Dec 2026",
  user: "Who typed the command",
  input: "What they typed after !quote",
};

const plural = (n: number, one: string, many: string): string => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

/** "209 quotes, numbered 1 to 212"; "1 quote, number 7"; "" with none. */
export function countLine(state: Pick<QuotesState, "count" | "lowest" | "highest">): string {
  if (state.count === 0 || state.lowest === null || state.highest === null) return "";
  if (state.count === 1) return `1 quote, number ${state.lowest}`;
  return `${plural(state.count, "quote", "quotes")}, numbered ${state.lowest} to ${state.highest}`;
}

/** "13, 15 and 208". */
function andList(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** "13, 15 and 208 were deleted, so those numbers are gaps."; "" with no gaps. */
export function gapsLine(state: Pick<QuotesState, "gaps" | "gapCount">): string {
  if (state.gapCount === 0 || state.gaps.length === 0) return "";
  if (state.gapCount === 1) return `${state.gaps[0]} was deleted, so that number is a gap.`;
  const named = state.gaps.map(String);
  const more = state.gapCount - named.length;
  const list = more > 0 ? `${named.join(", ")} and ${more.toLocaleString("en-GB")} more` : andList(named);
  return `${list} were deleted, so those numbers are gaps.`;
}

/** Under the table: "Showing 5 of 209." then the gaps. */
export function shownLine(shown: number, of: number, state: Pick<QuotesState, "gaps" | "gapCount">): string {
  return [`Showing ${shown.toLocaleString("en-GB")} of ${of.toLocaleString("en-GB")}.`, gapsLine(state)].filter(Boolean).join(" ");
}

/** The question before closing the gaps, with its example of a quote that moves. */
export function closeGapsBody(state: Pick<QuotesState, "count" | "highest" | "gaps" | "gapCount">): string {
  const highest = state.highest ?? state.count;
  const first = state.gaps[0] ?? 1;
  let moves = first + 1;
  while (state.gaps.includes(moves)) moves++;
  const deleted = state.gapCount === 1 ? "1 quote was deleted" : `${state.gapCount.toLocaleString("en-GB")} quotes were deleted`;
  const use = state.count === 1 ? "1 quote uses" : `${state.count.toLocaleString("en-GB")} quotes use`;
  return `${deleted}, so ${use} the numbers 1 to ${highest}. Closing the gaps numbers them 1 to ${state.count} in the same order: quote ${moves} becomes ${first}, and so on. Numbers people remember from chat will then find other quotes.`;
}

/**
 * The header's "Close the gaps" (QUOTE5-1). Off while a quote is open to change: the open row goes by its number, and
 * renumbering would put what is typed there over another quote.
 */
export function closeGapsButton(state: Pick<QuotesState, "gapCount">, editing: number | null): { label: string; disabled: boolean; why: string | null } {
  if (state.gapCount === 0) return { label: "No gaps to close", disabled: true, why: null };
  if (editing !== null) return { label: "Close the gaps", disabled: true, why: `Finish changing quote ${editing} first.` };
  return { label: "Close the gaps", disabled: false, why: null };
}

/** Under 1,100 px, under who said it: "Minecraft · added by PixelWarden". */
export function subLine(q: Pick<QuoteView, "game" | "addedBy">): string {
  return [q.game, q.addedBy && `added by ${q.addedBy}`].filter(Boolean).join(" · ");
}

/** The quote's words as the table shows them, in quotation marks unless they already are. */
export function quotedWords(text: string): string {
  return /^["“].*["”]$/s.test(text) ? text : `"${text}"`;
}

/**
 * A date typed as the page shows them ("14 Dec 2026", also "14 December 2026" or "14/12/2026") as milliseconds,
 * at midday on this computer's calendar; null for an empty box; undefined when it can't be read.
 */
export function readDate(text: string): number | null | undefined {
  const t = text.trim();
  if (!t) return null;
  let day: number;
  let month: number;
  let year: number;
  const words = /^(\d{1,2})\s+([A-Za-z]{3,})\.?,?\s+(\d{4})$/.exec(t);
  const numbers = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (words) {
    day = Number(words[1]);
    month = QUOTE_MONTHS.findIndex((m) => words[2]!.toLowerCase().startsWith(m.toLowerCase()));
    year = Number(words[3]);
  } else if (numbers) {
    day = Number(numbers[1]);
    month = Number(numbers[2]) - 1;
    year = Number(numbers[3]);
  } else return undefined;
  if (month < 0 || month > 11 || year < 1970 || year > 9999) return undefined;
  const at = new Date(year, month, day, 12);
  if (at.getDate() !== day || at.getMonth() !== month) return undefined;
  return at.getTime();
}

/** What a date box gives: its time, keeping `kept` (the time already there, or now) when the day is the same. */
export function dateFromBox(text: string, kept: number | null): number | null | undefined {
  if (kept !== null && text.trim() === quoteDate(kept)) return kept;
  return readDate(text);
}

export const DATE_PROBLEM = "Write the date as 21 Dec 2026, or leave it empty.";

const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** S-52's banner after an import that brought quotes across, while it is still in. */
export function importedBanner(imported: NonNullable<QuotesState["imported"]>, next: number, source: string): { title: string; text: string } {
  const d = new Date(imported.at);
  const count = plural(imported.count, "quote", "quotes");
  return {
    title: `${count} brought across from ${source} on ${dayMonthWords(d.getDate(), LONG_MONTHS[d.getMonth()] ?? "")}`,
    text: imported.kept
      ? `They keep their numbers, so !quote 17 still finds the same quote. New ones carry on from ${next}.`
      : `New ones carry on from ${next}.`,
  };
}

/** ", or anyone with Friend or Artist" after who can add, for "Or anyone with"; "" with no roles. */
export function rolesTail(names: readonly string[]): string {
  if (names.length === 0) return "";
  const listed = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} or ${names.at(-1)!}`;
  return `, or anyone with ${listed}`;
}

/**
 * The note over a book that isn't the signed-in channel's (lesson 41): each channel has its own. Null while a
 * channel is signed in. `what` is "quotes" (S-52) or "balances" (S-50).
 */
export function channelNote(whose: "signed-in" | "last" | "none", what: "quotes" | "balances"): { title: string; text: string } | null {
  if (whose !== "last" && whose !== "none") return null;
  const own = what === "quotes" ? "quote book" : "balances";
  return {
    title: "You're not signed in to Twitch",
    text:
      whose === "last"
        ? `These are the ${what} of the channel you signed in to last. Each channel you sign in to has its own ${own}.`
        : `These ${what} go with the first channel you sign in to. Each channel has its own${what === "quotes" ? " quote book" : ""}.`,
  };
}
