/**
 * The chat lines the page has had lately, for a chat box that arrives with a change of layout
 * (decision record 47: chat is the same in every layout): it starts with the lines that would still
 * be on show, not empty. Lines a moderator takes off leave here too, whether or not a chat box is on.
 * Only in the page's memory.
 */
import type { StreamEvent } from "@showsteward/protocol";
import { parseChatClearUser, parseChatDelete, parseChatLine, WIDGET_EVENTS, type ChatLine } from "./feed-events.js";

/** As many as a chat box can show. */
const KEPT = 50;

export interface RecentChatLine {
  readonly line: ChatLine;
  /** When it arrived, ms on the page's clock. */
  readonly at: number;
}

export interface ChatHistory {
  note(event: StreamEvent): void;
  /** Oldest first. */
  lines(): readonly RecentChatLine[];
}

export function createChatHistory(now: () => number): ChatHistory {
  let lines: RecentChatLine[] = [];
  return {
    note({ type, payload }) {
      if (type === WIDGET_EVENTS.chatMessage) {
        const line = parseChatLine(payload);
        if (line.ok && !lines.some((l) => l.line.id === line.value.id)) lines = [...lines, { line: line.value, at: now() }].slice(-KEPT);
      } else if (type === WIDGET_EVENTS.chatChange) {
        const line = parseChatLine(payload);
        if (line.ok) lines = lines.map((l) => (l.line.id === line.value.id ? { ...l, line: line.value } : l));
      } else if (type === WIDGET_EVENTS.chatDelete) {
        const id = parseChatDelete(payload);
        if (id.ok) lines = lines.filter((l) => l.line.id !== id.value);
      } else if (type === WIDGET_EVENTS.chatClearUser) {
        const userId = parseChatClearUser(payload);
        if (userId.ok) lines = lines.filter((l) => l.line.userId !== userId.value);
      } else if (type === WIDGET_EVENTS.chatClear) lines = [];
    },
    lines: () => lines,
  };
}
