/**
 * The chat module as windows see it (the chat panel): the `chat.getState`, `chat.getLog` and
 * `chat.send` and `chat.retryBot` methods and the `chat.state` and `chat.log` topics.
 *
 * - The chat log model (../chat) keeps who wrote each line and its text, but not how Twitch draws
 *   it. The chat reader puts that on `chat.message` events as `display` (name colour, /me, emotes,
 *   mentions, the message replied to), so the feed remembers it by message id and adds it to the
 *   lines it sends.
 * - Log changes are sent a moment later (a microtask), so the drawing details of a message have
 *   arrived whichever of the chat module and the feed the bus tells first. Changes made together
 *   go out as one message.
 * - A message typed in ShowSteward always goes from the streamer's own account (decision record
 *   27). Sending never fails as a call: the result says why, in plain words.
 * - One IPC message is at most 1 MiB, so the whole-log message keeps the newest lines that fit.
 */
import {
  chatMessageDisplaySchema,
  type AppMethodHandlers,
  type ChatMessageDisplay,
  type ChatPanelEntry,
  type ChatPanelLog,
  type ChatPanelLogChange,
  type ChatStateMessage,
} from "@showsteward/protocol";
import type { Chat, ChatLogEntry } from "../chat/index.js";
import type { EventBus } from "../engine/index.js";
import type { Logger } from "../ports/index.js";

/** Drawing details remembered, by message id. More than the log keeps, so none is missing. */
export const MAX_REMEMBERED_DISPLAYS = 1000;
/** The most bytes of lines in one message: half the IPC limit, leaving room for the envelope. */
export const CHAT_PANEL_MAX_BYTES = 512 * 1024;

export interface ChatPanelFeedDeps {
  chat: Pick<Chat, "state" | "subscribe" | "log">;
  bus: Pick<EventBus, "subscribe">;
  logger?: Pick<Logger, "warn">;
  /** Byte budget for one message of lines. Tests use a small one. */
  maxBytes?: number;
  /** When log changes go out. Default: a microtask. */
  defer?: (run: () => void) => void;
  /**
   * D-05 "first message": whether this chat message was the viewer's first in the channel (the rule engine's judge,
   * engine.firstTimeChat). Asked when the line is first sent, after the bus has told everyone of it; the answer is kept.
   */
  firstTime?: (messageId: string) => boolean;
}

export interface ChatPanelPublishers {
  state: (state: ChatStateMessage) => void;
  log: (change: ChatPanelLogChange) => void;
}

export interface ChatPanelFeed {
  /** For `chat.getState` and the `chat.state` topic's first message. */
  state(): ChatStateMessage;
  /** For `chat.getLog`. */
  log(): ChatPanelLog;
  /** One line by any of its Twitch message ids, with its drawing details. Null when the log no longer has it, or a chat filter caught it. */
  find(messageId: string): ChatPanelEntry | null;
  /** The `chat.log` topic's first message: the newest lines, `replace: true`. */
  logSnapshot(): ChatPanelLogChange;
  /**
   * How Twitch draws a message that does not come through the bus: one from another channel in
   * shared chat (D-35), or one a chat filter caught (D-40). Call before the line is added to the log.
   */
  rememberDisplay(messageId: string, display: ChatMessageDisplay): void;
  /**
   * Starts remembering drawing details and sending changes. Call before the chat module starts,
   * so the first messages already have their details. Returns a function that stops it.
   */
  start(publish: ChatPanelPublishers): () => void;
}

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** Keeps the newest entries whose JSON fits in `maxBytes`. Oldest first, as given. */
export function newestThatFit<T>(entries: readonly T[], maxBytes: number): T[] {
  let used = 0;
  let from = entries.length;
  while (from > 0) {
    const size = Buffer.byteLength(JSON.stringify(entries[from - 1]), "utf8") + 1;
    if (used + size > maxBytes) break;
    used += size;
    from--;
  }
  return entries.slice(from);
}

export function createChatPanelFeed(deps: ChatPanelFeedDeps): ChatPanelFeed {
  const { chat } = deps;
  const maxBytes = deps.maxBytes ?? CHAT_PANEL_MAX_BYTES;
  const defer = deps.defer ?? queueMicrotask;
  const displays = new Map<string, ChatMessageDisplay>();
  /** D-05: lines found to be a viewer's first message, by message id; kept as long as the drawing details are. */
  const firsts = new Set<string>();
  /** Message ids already asked about, so a line keeps the answer it was first sent with. */
  const asked = new Set<string>();

  function firstTime(entry: ChatLogEntry): boolean {
    const id = entry.messageIds[0];
    // Only a viewer's message read from chat: not ShowSteward's own, a typed one, another channel's, a notice or an event line.
    if (!id || !deps.firstTime || entry.typedInApp || entry.fromShowSteward || entry.source || entry.notice || entry.event || entry.caught) return false;
    if (!asked.has(id)) {
      asked.add(id);
      let first = false;
      try {
        first = deps.firstTime(id);
      } catch (err) {
        deps.logger?.warn("could not tell whether a chat message was a first one", { error: err instanceof Error ? err.message : String(err) });
      }
      if (first) firsts.add(id);
      while (asked.size > MAX_REMEMBERED_DISPLAYS) {
        const oldest = asked.values().next().value!;
        asked.delete(oldest);
        firsts.delete(oldest);
      }
    }
    return firsts.has(id);
  }

  function remember(messageId: string, display: ChatMessageDisplay): void {
    displays.delete(messageId);
    displays.set(messageId, display);
    while (displays.size > MAX_REMEMBERED_DISPLAYS) displays.delete(displays.keys().next().value!);
  }

  function toPanel(entry: ChatLogEntry): ChatPanelEntry {
    // D-40: what a caught message said is forgotten after a day, and Twitch's pieces of it with it.
    if (entry.caught && entry.text === "") {
      for (const m of entry.messageIds) displays.delete(m);
      return { ...entry, display: null };
    }
    const id = entry.messageIds.find((m) => displays.has(m));
    let display = id === undefined ? null : displays.get(id)!;
    // A long typed message went in parts: the colour holds for all of them, the emotes only for one.
    if (display && entry.messageIds.length > 1) display = { ...display, fragments: [], reply: null };
    return firstTime(entry) ? { ...entry, display, firstTime: true } : { ...entry, display };
  }

  const entries = (): ChatPanelEntry[] => newestThatFit(chat.log.state().entries.map(toPanel), maxBytes);

  return {
    state: () => chat.state(),
    log: () => ({ entries: entries(), limit: chat.log.state().limit }),
    logSnapshot: () => ({ replace: true, entries: entries() }),
    rememberDisplay(messageId, display) {
      const parsed = chatMessageDisplaySchema.safeParse(display);
      if (parsed.success) remember(messageId, parsed.data);
    },
    find(messageId) {
      const entry = chat.log.state().entries.find((e) => e.messageIds.includes(messageId));
      // A caught message is gone: it is never pinned or shown on stream.
      return entry && !entry.caught ? toPanel(entry) : null;
    },

    start(publish) {
      let pending = new Map<string, ChatLogEntry>();
      let stopped = false;
      /** The log was emptied (another channel signed in): the next message replaces what windows show. */
      let replace = false;
      let waiting = false;

      const flush = (): void => {
        const changed = [...pending.values()];
        const whole = replace;
        pending = new Map();
        replace = false;
        waiting = false;
        if (stopped || (changed.length === 0 && !whole)) return;
        try {
          publish.log({ replace: whole, entries: newestThatFit(changed.map(toPanel), maxBytes) });
        } catch (err) {
          deps.logger?.warn("the chat panel could not be told about new chat lines", { error: err instanceof Error ? err.message : String(err) });
        }
      };

      const unsubscribers = [
        deps.bus.subscribe(
          (event) => {
            const p = record(event.payload);
            const messageId = typeof p?.messageId === "string" ? p.messageId : null;
            const parsed = chatMessageDisplaySchema.safeParse(p?.display);
            if (messageId && parsed.success) remember(messageId, parsed.data);
          },
          { types: ["chat.message"] },
        ),
        chat.log.subscribe((change) => {
          if (change.replace) {
            pending.clear();
            replace = true;
          }
          // Later changes to the same line replace earlier ones; the line keeps its first place.
          for (const entry of change.entries) pending.set(entry.key, entry);
          if (waiting) return;
          waiting = true;
          defer(flush);
        }),
        chat.subscribe((state) => publish.state(state)),
      ];

      return () => {
        stopped = true;
        for (const unsubscribe of unsubscribers.splice(0)) unsubscribe();
      };
    },
  };
}

/** The chat panel's methods. A typed message always goes from the streamer's own account. */
export function createChatHandlers(
  chat: Pick<Chat, "send" | "retryBot">,
  feed: Pick<ChatPanelFeed, "state" | "log">,
): Pick<AppMethodHandlers, "chat.getState" | "chat.getLog" | "chat.send" | "chat.retryBot"> {
  return {
    "chat.getState": () => feed.state(),
    "chat.getLog": () => feed.log(),
    "chat.send": ({ text, replyTo }) => chat.send({ text, kind: "typed", replyTo: replyTo ?? null }),
    // The notice that the bot account could not send: try the bot for the next automatic message.
    "chat.retryBot": () => chat.retryBot(),
  };
}
