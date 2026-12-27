/**
 * Chat message text: tidying and splitting to Twitch's length limit.
 *
 * Twitch's Send Chat Message reference: "The message is limited to a maximum of 500 characters"
 * and longer ones are refused with 422. V1 cut every message at 500 characters without saying so.
 * ShowSteward splits a long message on word boundaries into at most MAX_MESSAGE_PARTS messages
 * and refuses anything longer with a plain reason, so nothing is ever cut off silently.
 *
 * Length is counted in UTF-16 code units (JavaScript's `length`). That is never less than the
 * number of characters a person sees, so a part is never over Twitch's limit whichever way
 * Twitch counts; a long run of emoji splits a little earlier than it strictly needs to.
 */
import { oneLine } from "@showsteward/protocol";

/** Twitch's limit for one chat message. */
export const MAX_MESSAGE_LENGTH = 500;
/** A long message becomes at most this many chat messages. */
export const MAX_MESSAGE_PARTS = 3;
/** Below this, a part is cut mid-word rather than leaving a very short line before a long word. */
const MIN_WORD_CUT = Math.floor(MAX_MESSAGE_LENGTH / 2);

/** One line of chat: control characters and line breaks become spaces, runs of spaces become one, trimmed. */
export function tidyChatText(text: string): string {
  return oneLine(text).replace(/\s+/g, " ").trim();
}

/**
 * What a message could start with that nobody sees: spaces, zero-width ones, the Hangul fillers (U+3164 and the like),
 * the blank Braille pattern and the null notehead, which are letters or signs by their kind but are drawn as nothing.
 */
const BLANK = "[\\s\\p{Cf}\\p{Default_Ignorable_Code_Point}\\u2800\\u{1D159}]";
const LEADING_BLANKS = new RegExp(`^${BLANK}+`, "u");

/**
 * True when Twitch would read the text as a chat command ("/ban someone", ".timeout"). ShowSteward
 * never sends such text by itself (each part of a long message counts), so no automatic message
 * can ever run a command in the streamer's chat.
 */
export function looksLikeChatCommand(text: string): boolean {
  return /^[/.]/.test(tidyChatText(text).replace(LEADING_BLANKS, ""));
}

/** "!" and its wide and small forms, which some bots read as the same, with whatever invisible comes before it. */
const COMMAND_SIGN = new RegExp(`^(${BLANK}*)[!\\uFE57\\uFF01]`, "u");
/** A letter (U+01C3) drawn just like "!". No bot reads it as one, and nothing that tidies text turns it back. */
const LOOKS_LIKE_IT = "\u01C3";

/**
 * A line that starts with "!" is a command to the other bots in the channel, and ShowSteward's lines go from the
 * streamer's own account or a moderator's. So a start that a viewer's words made ("{message}") keeps its look and is a
 * command no more. A sign put before it would show, and an invisible one can be taken off again.
 */
export const withoutCommandSign = (text: string): string => text.replace(COMMAND_SIGN, `$1${LOOKS_LIKE_IT}`);

const firstWord = (text: string): string => /^\S*/.exec(tidyChatText(text).replace(LEADING_BLANKS, ""))?.[0] ?? "";

/**
 * Whether a message starts with a command the streamer typed ("!so {user}"): `typed` is the line as they wrote it and
 * `text` the same filled in. A first word with a detail in it ("!{message}") is not theirs: a viewer finishes it.
 */
export function startsWithOwnCommand(typed: string, text: string): boolean {
  const word = firstWord(typed);
  return word.startsWith("!") && !/\{[A-Za-z0-9_]{1,32}\}/.test(word) && word === firstWord(text);
}

export const CHAT_COMMAND_REFUSAL = "ShowSteward does not send messages that start with / or . because Twitch would treat them as chat commands.";

export type SplitResult = { ok: true; parts: string[] } | { ok: false; reason: string };

const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;

/** Tidies and splits a message into parts of at most MAX_MESSAGE_LENGTH, or says plainly why it cannot be sent. */
export function splitChatText(text: string): SplitResult {
  let rest = tidyChatText(text);
  if (!rest) return { ok: false, reason: "The message is empty." };
  const parts: string[] = [];
  while (rest.length > MAX_MESSAGE_LENGTH) {
    let cut = rest.lastIndexOf(" ", MAX_MESSAGE_LENGTH);
    if (cut < MIN_WORD_CUT) {
      // One very long word: cut it, without splitting an emoji or other two-unit character.
      cut = MAX_MESSAGE_LENGTH;
      if (isHighSurrogate(rest.charCodeAt(cut - 1))) cut--;
    }
    parts.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
    if (parts.length >= MAX_MESSAGE_PARTS && rest) {
      return {
        ok: false,
        reason: `The message is too long for Twitch chat. It would take more than ${MAX_MESSAGE_PARTS} messages; keep it under about ${MAX_MESSAGE_PARTS * MAX_MESSAGE_LENGTH} characters.`,
      };
    }
  }
  if (rest) parts.push(rest);
  return { ok: true, parts };
}
