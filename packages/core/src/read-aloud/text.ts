/**
 * What is read, and how it is said (decision record 40; S-31 "Before anything is read").
 *
 * 1. cleanUp: the clean-up S-31 sets once for every step. Links are left out, repeated emotes and
 *    letters are shortened, blocked words are never read (../words), and a long message is
 *    cut at the last whole word before the limit. This is the text the streamer sees in "Read as:".
 * 2. prepareSpeech: what the speech engine is given. Numbers, dates, times and amounts are spelled
 *    out, and names such as pixel_pete or PixelPete are read as two words, because Pocket TTS skips
 *    anything it cannot say. Splitting and spelling out can make a blocked word that was not there
 *    before, so blocked words are taken out of this text too, last of all.
 * 3. pieces: the prepared text in short pieces (sentences, long ones split at commas), because Pocket
 *    occasionally skips words in long stretches (spike 0.11).
 */
import { plainText, withoutBlockedWords, type WordList } from "../words/index.js";
import { spellNumbers } from "./numbers.js";

export interface CleanUpOptions {
  leaveOutLinks: boolean;
  shortenRepeats: boolean;
  /** Characters; the text is cut at the last whole word before it. */
  cutAt: number;
  /** Words never read: the chat filter's and the family-friendly list's. Whole words, however they are written. */
  blockedWords: readonly string[] | WordList;
  /** A cheer's message: its cheermotes ("Cheer500", "Kappa100") are never read. */
  cheer?: boolean;
}

/** Top-level domains a bare address ("clips.example.com") is recognised by when it has no path. */
const TLDS = "com|net|org|tv|gg|io|co|uk|me|app|dev|ly|be|link|live|stream|shop|store|xyz|info|biz|us|ca|de|fr|nl|eu|au|ru|jp|ai|fm|to|site|online|club|fun";
const SCHEME_LINK = /\b(?:https?|ftp):\/\/\S+/gi;
const WWW_LINK = /\bwww\.\S+/gi;
const BARE_LINK = new RegExp(`\\b(?:[a-z0-9-]+\\.)+(?:[a-z]{2,24}\\/\\S*|(?:${TLDS})\\b\\/?)`, "gi");
const CHEERMOTE = /(^|\s)[A-Za-z]+\d+(?=\s|$)/g;

/** "nooooo" -> "noo"; the same emote or word more than three times in a row -> three times; "LULLULLULLUL" -> "LULLULLUL". */
export function shortenRepeats(text: string): string {
  return (
    text
      // A letter held longer is read twice.
      .replace(/(\p{L})\1{2,}/gu, (run: string, letter: string, at: number, all: string) =>
        // "www." is an address, not a held letter.
        run.length === 3 && /w/i.test(letter) && all[at + 3] === "." ? run : `${letter}${letter}`,
      )
      // The same thing glued to itself four or more times.
      .replace(/(\S{2,}?)\1{3,}/gu, "$1$1$1")
      // The same emote or word more than three times in a row.
      .replace(/(^|\s)(\S+)((?:\s+\2(?=\s|$)){3,})/gu, (_m, lead: string, word: string) => `${lead}${word} ${word} ${word}`)
  );
}

/** Cuts at the last whole word before `max` characters. */
export function cutAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  const kept = space > 0 ? cut.slice(0, space) : text.slice(0, max);
  return kept.replace(/[\s,;:–-]+$/u, "");
}

/** One space between words, none before punctuation; "" when nothing is worth saying (only punctuation or symbols). */
function tidy(text: string): string {
  const tidied = text
    .replace(/\s+/g, " ")
    .replace(/\s+([,.!?;:])/g, "$1")
    .trim();
  return /[\p{L}\p{N}]/u.test(tidied) ? tidied : "";
}

/** S-31's clean-up: the text as the streamer sees it in "Read as:". "" when nothing is left. */
export function cleanUp(input: string, options: CleanUpOptions): string {
  const unblocked = (t: string): string => withoutBlockedWords(t, options.blockedWords);
  // Some signs are eighteen letters when made plain, so a short message can become a very long one.
  let text = plainText(input)
    .slice(0, Math.max(input.length, 2 * options.cutAt))
    .replace(/\p{Cc}/gu, " ");
  if (options.cheer) text = text.replace(CHEERMOTE, "$1");
  if (options.leaveOutLinks) text = text.replace(SCHEME_LINK, " ").replace(WWW_LINK, " ").replace(BARE_LINK, " ");
  // Before shortening, while a held letter (daaaarn) can still be told from a double one, and after the cut.
  text = unblocked(text);
  if (options.shortenRepeats) text = shortenRepeats(text);
  text = tidy(unblocked(cutAtWord(tidy(text), options.cutAt)));
  // "69" is said "sixty nine": when the voice's own words have a blocked one, what is left of them is shown and said.
  const spoken = prepareSpeech(text);
  const allowed = unblocked(spoken);
  return allowed === spoken ? text : tidy(unblocked(cutAtWord(tidy(allowed), options.cutAt)));
}

/** Names read as words: pixel_pete, PixelPete and pete2000 become "pixel pete", "Pixel Pete", "pete two thousand". */
export function splitNames(text: string): string {
  return text
    .replace(/_+/g, " ")
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2")
    .replace(/(\p{L})(\d)/gu, "$1 $2")
    .replace(/(\d)(\p{L})/gu, "$1 $2");
}

/** What the engine is given: numbers spelled out, names split, and no blocked word in the result. */
export function prepareSpeech(text: string, blockedWords: readonly string[] | WordList = []): string {
  const spoken = spellNumbers(splitNames(spellNumbers(plainText(text))))
    .replace(/\s+/g, " ")
    .trim();
  const none = ("words" in blockedWords ? blockedWords.words : blockedWords).length === 0;
  return none ? spoken : tidy(withoutBlockedWords(spoken, blockedWords));
}

/** Short pieces: sentences, and long sentences split at commas, about `max` characters each. */
export function pieces(text: string, max = 80): string[] {
  const out: string[] = [];
  for (const sentence of text.match(/[^.!?]+[.!?]*/g) ?? [text]) {
    const t = sentence.trim();
    if (!t || !/[\p{L}\p{N}]/u.test(t)) continue;
    if (t.length <= max) {
      out.push(t);
      continue;
    }
    let current = "";
    for (const part of t.split(/(?<=[,;:])\s+/)) {
      if (current && `${current} ${part}`.length > max) {
        out.push(current);
        current = part;
      } else current = current ? `${current} ${part}` : part;
    }
    if (current) out.push(current);
  }
  return out;
}

/** About how many seconds Pocket takes to say a piece: at most 18 letters a second at normal speed. */
export function expectedSeconds(piece: string, speed: number): number {
  return piece.replace(/[^\p{L}\p{N}]/gu, "").length / 18 / Math.max(0.25, speed);
}
