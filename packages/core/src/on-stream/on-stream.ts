/**
 * "Cover swear words" (O-23, decision record 54): everything for the overlay page goes through here on
 * its way out. A swear word is four stars, and a name with one in it is "A viewer". The dashboard and
 * Activity keep what was written, and so does the Core: this only changes what is sent. (What ShowSteward
 * says in Twitch chat by itself is covered where it is sent: `coverAutomatic` in ../chat.)
 *
 * - The overlay's state: `state` (widgets.ts), each time it is published.
 * - Chat lines: `event`. The last ones are kept, in memory only, so that switching it changes those
 *   on screen too: `changedLines` says which, for the page to change where they stand.
 * - A rule run's words (alerts, animations, name tags, OBS text, Read aloud): `words` (run-words.ts).
 * - Off, everything comes back as the very thing it was given.
 *
 * A name "Hidden names" hides is told by the page from the name it is sent. Covered it would not be,
 * so such a line is not sent at all.
 */
import { OVERLAY_WIDGET_EVENTS, type PlayerState, type StreamEvent } from "@showsteward/protocol";
import type { StreamCover } from "../chat-filters/index.js";
import { createRunWords, type RunWords } from "./run-words.js";
import { coverLine, coverState } from "./widgets.js";

/** As many lines as the page keeps. */
const KEPT_LINES = 50;

export interface OnStreamDeps {
  cover: StreamCover;
  /** The names the chat box on stream leaves out, in small letters. */
  hiddenNames: () => readonly string[];
}

export interface OnStream {
  state(state: PlayerState): PlayerState;
  /** An event for the page, or null when it is not to be sent. */
  event(event: StreamEvent): StreamEvent | null;
  /** The chat lines sent that look different now, as `overlay.chat.change` payloads. */
  changedLines(): unknown[];
  readonly words: RunWords;
}

interface Line {
  id: string;
  userId: string;
  name: string;
}
interface Kept {
  written: Line;
  /** As it was last sent, as text. */
  sent: string;
}

const isLine = (v: unknown): v is Line => {
  const line = v as Partial<Line> | null;
  return typeof line === "object" && line !== null && typeof line.id === "string" && typeof line.userId === "string" && typeof line.name === "string";
};

export function createOnStream({ cover, hiddenNames }: OnStreamDeps): OnStream {
  let lines: Kept[] = [];

  /** The line to send; null when the chat box would have hidden it by its name and no longer can. */
  function shown(line: Line): Line | null {
    if (!cover.on()) return line;
    const covered = coverLine(line, cover);
    return covered.name !== line.name && hiddenNames().includes(line.name.trim().toLowerCase()) ? null : covered;
  }

  return {
    state: (state) => coverState(state, cover),

    event(event) {
      const { type, payload } = event;
      if (type === OVERLAY_WIDGET_EVENTS.chatMessage && isLine(payload)) {
        const line = shown(payload);
        if (!line) return null;
        if (!lines.some((l) => l.written.id === payload.id)) lines = [...lines, { written: payload, sent: JSON.stringify(line) }].slice(-KEPT_LINES);
        return line === payload ? event : { ...event, payload: line };
      }
      if (type === OVERLAY_WIDGET_EVENTS.chatDelete) lines = lines.filter((l) => l.written.id !== (payload as { id?: unknown }).id);
      else if (type === OVERLAY_WIDGET_EVENTS.chatClearUser) lines = lines.filter((l) => l.written.userId !== (payload as { userId?: unknown }).userId);
      else if (type === OVERLAY_WIDGET_EVENTS.chatClear) lines = [];
      return event;
    },

    changedLines: () =>
      lines.flatMap((kept) => {
        const line = shown(kept.written);
        const sent = JSON.stringify(line);
        if (!line || sent === kept.sent) return [];
        kept.sent = sent;
        return [line];
      }),

    words: createRunWords(cover),
  };
}
