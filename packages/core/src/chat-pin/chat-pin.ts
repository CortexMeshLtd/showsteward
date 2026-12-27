/**
 * Pin a chat message (mock-up D-30, decision record 38): pins a message at the top of the
 * streamer's Twitch chat for everyone, until it is unpinned or the stream ends. From the message
 * menu, and from the "Pin a chat message" rule action.
 *
 * Twitch's side (checked 2026-12-18): Pin Chat Message, PUT /helix/chat/pins?broadcaster_id&
 * moderator_id&message_id, scope moderator:manage:chat_messages (the "moderation" feature). Left
 * without duration_seconds, as here, the pin lasts until it is unpinned or the stream ends. Unpin
 * is DELETE on the same path. A channel has one moderator-pinned message at a time, and Twitch
 * answers 409 when a message is already pinned.
 *
 * Twitch sends no EventSub event when a message is pinned or unpinned, so ShowSteward only knows
 * about the pin it made itself: it keeps that here, in memory. A pin made or removed on Twitch's
 * own site, or by another moderator, is not seen. The bar goes when the stream ends (Twitch
 * removes the pin then), when the pinned message is deleted, and when the app closes.
 *
 * Pinning another replaces the pin (D-30 "pinning another replaces it"): ShowSteward unpins its
 * own pinned message first, then pins the new one.
 */
import type { ChatPanelEntry, ChatPinResult, ChatPinState, ChatPinned, StreamEvent, TwitchFeature } from "@showsteward/protocol";
import type { Chat, ChatLogUser } from "../chat/index.js";
import { CHAT_DELETION_EVENTS, triggerMessageId } from "../chat/index.js";
import type { ChatPanelFeed } from "../chat-ipc/index.js";
import type { ActionDefinition, EventBus } from "../engine/index.js";
import { TwitchApiError, type HelixClient } from "../helix/index.js";
import type { Clock, Logger } from "../ports/index.js";
import type { TwitchAuth } from "../twitch-auth/index.js";

const NOT_SIGNED_IN = "Connect Twitch first: there is no channel signed in.";
/** The longest message a rule may send to pin. Twitch's own limit is 500 characters. */
export const MAX_PIN_TEXT_LENGTH = 500;

export interface ChatPinsDeps {
  helix: Pick<HelixClient, "request">;
  auth: Pick<TwitchAuth, "state" | "subscribe">;
  chatPanel: Pick<ChatPanelFeed, "find">;
  chat: Pick<Chat, "send" | "preview">;
  bus: Pick<EventBus, "subscribe">;
  clock: Clock;
  logger: Logger;
}

/** Who pinned it, for the bar ("Pinned by you", or by a rule). */
export interface PinBy {
  by: "you" | "rule";
  rule: string | null;
  /** For a message the chat panel does not have yet (a rule's trigger): who wrote it and its text. */
  fallback?: { user: ChatLogUser | null; text: string } | null;
}

export interface ChatPins {
  /** Follows deletions and the channel signed in, so a deleted message or another channel's leaves the bar. */
  start(): () => void;
  pin(messageId: string, by?: PinBy): Promise<ChatPinResult>;
  /** Unpins the message ShowSteward pinned. */
  unpin(): Promise<ChatPinResult>;
  state(): ChatPinState;
  subscribe(listener: (state: ChatPinState) => void): () => void;
  /** The stream ended: Twitch removes the pin, so the bar goes too. */
  streamEnded(): void;
  /** The "Pin a chat message" rule action. */
  readonly action: ActionDefinition<ChatPinActionParams>;
}

export interface ChatPinActionParams {
  /** Pin the message that started the rule, or send a new one from the streamer's account and pin that. */
  message: "trigger" | "new";
  /** A template, for "new". */
  text: string;
}

/** Plain words for a pin or unpin Twitch refused. */
export function pinProblem(err: unknown, unpin: boolean): { reason: string; feature: TwitchFeature | null } {
  const plain = (reason: string): { reason: string; feature: null } => ({ reason, feature: null });
  if (!(err instanceof TwitchApiError)) return plain("Twitch did not answer.");
  switch (err.code) {
    case "not-signed-in":
      return plain(NOT_SIGNED_IN);
    case "missing-permission":
      return {
        reason: "ShowSteward does not have Twitch's permission to moderate your chat yet. Choose Allow on Twitch, then try again.",
        feature: "moderation",
      };
    case "rate-limited":
      return plain("Twitch asked ShowSteward to slow down. Try again in a moment.");
    case "twitch-unavailable":
      return plain("Twitch could not be reached. Try again.");
    case "request-failed":
      break;
  }
  if (!unpin && err.status === 409) return plain("A message is already pinned in your chat. Unpin it on Twitch first, then try again.");
  if (err.status === 404) return plain(unpin ? "It is no longer pinned." : "The message was deleted before Twitch could pin it.");
  if (err.status === 403) return plain("Twitch says your account may not do that in your channel.");
  if (!unpin && err.status === 400) return plain("Twitch would not pin that message. It may have been deleted, or be too old.");
  return plain("Twitch would not do that.");
}

function fallbackEntry(messageId: string, fallback: NonNullable<PinBy["fallback"]>, at: number): ChatPanelEntry {
  return {
    key: `m:${messageId}`,
    messageIds: [messageId],
    user: fallback.user,
    text: fallback.text.slice(0, 1500),
    at,
    fromShowSteward: false,
    typedInApp: false,
    status: "delivered",
    failure: null,
    deleted: false,
    test: false,
    display: null,
  };
}

/** Who wrote a chat event's message, for a pin the chat panel does not have yet. */
function senderOf(event: StreamEvent): NonNullable<PinBy["fallback"]> | null {
  const p = event.payload as { user?: Partial<ChatLogUser>; text?: unknown } | null;
  const u = p?.user;
  if (typeof p?.text !== "string") return null;
  const user =
    u && typeof u.id === "string" && typeof u.login === "string"
      ? { id: u.id, login: u.login, displayName: typeof u.displayName === "string" ? u.displayName : u.login, roles: Array.isArray(u.roles) ? u.roles : [] }
      : null;
  return { user, text: p.text };
}

export function createChatPins(deps: ChatPinsDeps): ChatPins {
  const { helix, chatPanel } = deps;
  const log = deps.logger.child("chat-pin");
  const listeners = new Set<(state: ChatPinState) => void>();
  let pinned: ChatPinned | null = null;
  /** The channel it is pinned in. */
  let pinnedIn: string | null = null;
  // One pin or unpin at a time, so two quick presses cannot leave the bar wrong.
  let queue: Promise<unknown> = Promise.resolve();

  function signedIn(): string | null {
    const s = deps.auth.state();
    const b = s.broadcaster;
    return s.available && b.status === "signed-in" && b.account ? b.account.userId : null;
  }

  const state = (): ChatPinState => ({ pinned });

  function set(next: ChatPinned | null): void {
    pinned = next;
    for (const listener of [...listeners]) {
      try {
        listener(state());
      } catch (err) {
        log.error("a pinned message listener failed", { error: err });
      }
    }
  }

  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };

  const pinsRequest = (method: "PUT" | "DELETE", me: string, messageId: string) =>
    helix.request("broadcaster", { method, path: "chat/pins", query: { broadcaster_id: me, moderator_id: me, message_id: messageId }, feature: "moderation" });

  async function doPin(messageId: string, by: PinBy): Promise<ChatPinResult> {
    const me = signedIn();
    if (!me) return { ok: false, reason: NOT_SIGNED_IN, feature: null };
    const found = chatPanel.find(messageId);
    const entry = found ?? (by.fallback ? fallbackEntry(messageId, by.fallback, deps.clock.now().getTime()) : null);
    if (!entry) return { ok: false, reason: "That message is no longer in the chat panel.", feature: null };
    if (entry.deleted) return { ok: false, reason: "The message was deleted before Twitch could pin it.", feature: null };
    if (entry.test) return { ok: false, reason: "That is a test line, not a real chat message.", feature: null };
    if (entry.held && entry.held.state !== "allowed") return { ok: false, reason: "AutoMod is holding that message, so it is not in chat.", feature: null };
    if (pinned && pinned.entry.messageIds.includes(messageId)) return { ok: true, done: "That message is already pinned." };
    // Twitch keeps one pinned message: take ShowSteward's own pin down first.
    if (pinned) {
      try {
        await pinsRequest("DELETE", me, pinned.entry.messageIds[0]!);
      } catch (err) {
        // Already gone on Twitch (unpinned there, or the stream ended): carry on and pin.
        if (!(err instanceof TwitchApiError && err.code === "request-failed" && err.status === 404)) return { ok: false, ...pinProblem(err, true) };
      }
      set(null);
    }
    try {
      await pinsRequest("PUT", me, messageId);
    } catch (err) {
      const problem = pinProblem(err, false);
      if (problem.feature === null) log.info("a pin was refused", { status: err instanceof TwitchApiError ? err.status : null });
      return { ok: false, ...problem };
    }
    if (signedIn() !== me) return { ok: true, done: "Pinned in the channel you were signed in to" };
    pinnedIn = me;
    set({ entry, pinnedAt: deps.clock.now().getTime(), by: by.by, rule: by.rule ? by.rule.slice(0, 120) : null });
    log.info("pinned a chat message", { by: by.by });
    return { ok: true, done: "Pinned in chat for everyone" };
  }

  async function doUnpin(): Promise<ChatPinResult> {
    const me = signedIn();
    if (!me) return { ok: false, reason: NOT_SIGNED_IN, feature: null };
    if (!pinned) return { ok: true, done: "Nothing is pinned." };
    try {
      await pinsRequest("DELETE", me, pinned.entry.messageIds[0]!);
    } catch (err) {
      if (err instanceof TwitchApiError && err.code === "request-failed" && err.status === 404) {
        set(null);
        return { ok: true, done: "It was no longer pinned." };
      }
      return { ok: false, ...pinProblem(err, true) };
    }
    set(null);
    return { ok: true, done: "Unpinned" };
  }

  const action: ActionDefinition<ChatPinActionParams> = {
    name: "chat.pin",
    label: "Pin a chat message",
    outsideEffects: true,
    parse(params) {
      const message = params.message ?? "trigger";
      if (message !== "trigger" && message !== "new") throw new Error('message must be "trigger" or "new"');
      const text = params.text ?? "";
      if (typeof text !== "string" || text.length > MAX_PIN_TEXT_LENGTH) throw new Error(`text must be at most ${MAX_PIN_TEXT_LENGTH} characters`);
      if (message === "new" && text.trim() === "") throw new Error("Write the message to send and pin");
      return { message, text };
    },
    async run(params, context) {
      if (params.message === "trigger") {
        const id = triggerMessageId(context.event);
        if (!id) throw new Error("Only a chat message or command can start a rule that pins the message that started it.");
        if (context.test) {
          context.note("Test run: would pin the message that started the rule");
          return;
        }
        const result = await serial(() => doPin(id, { by: "rule", rule: context.rule.name, fallback: senderOf(context.event) }));
        if (!result.ok) throw new Error(result.reason);
        context.note("Pinned the message that started it");
        return;
      }
      const text = context.render(params.text).slice(0, MAX_PIN_TEXT_LENGTH);
      // As it goes to Twitch: with "Cover swear words" on, not quite what was written.
      const preview = deps.chat.preview(text, "automatic", params.text);
      const goes = preview.ok ? preview.parts.join(" ") : text;
      if (context.test) {
        context.note(`Test run: would send and pin "${goes.slice(0, 200)}"`);
        return;
      }
      // From the streamer's own account (S-17: "A new message is sent from your account, then pinned"),
      // but automatic: the rule wrote it, and a viewer's words can be in it.
      const sent = await deps.chat.send({ text, kind: "automatic", typed: params.text, as: "streamer", signal: context.signal });
      if (!sent.ok) throw new Error(sent.reason);
      const id = sent.messageIds[0];
      if (!id) throw new Error("Twitch did not say which message it posted, so it could not be pinned.");
      const result = await serial(() => doPin(id, { by: "rule", rule: context.rule.name, fallback: { user: null, text: goes } }));
      if (!result.ok) throw new Error(result.reason);
      context.note(`Sent and pinned: "${goes.slice(0, 200)}"`);
    },
  };

  return {
    start() {
      const unsubscribe = deps.bus.subscribe(
        (event) => {
          if (!pinned) return;
          const p = event.payload as { messageId?: unknown; userId?: unknown; user?: { id?: unknown } } | null;
          const gone =
            event.type === CHAT_DELETION_EVENTS.cleared ||
            (event.type === CHAT_DELETION_EVENTS.messageDeleted && typeof p?.messageId === "string" && pinned.entry.messageIds.includes(p.messageId)) ||
            (event.type === CHAT_DELETION_EVENTS.userCleared && pinned.entry.user !== null && (p?.userId ?? p?.user?.id) === pinned.entry.user.id);
          if (gone) set(null);
        },
        { types: [CHAT_DELETION_EVENTS.messageDeleted, CHAT_DELETION_EVENTS.userCleared, CHAT_DELETION_EVENTS.cleared] },
      );
      const unfollow = deps.auth.subscribe(() => {
        const me = signedIn();
        if (pinned && me !== null && me !== pinnedIn) set(null);
      });
      return () => {
        unsubscribe();
        unfollow();
      };
    },
    pin: (messageId, by = { by: "you", rule: null }) => serial(() => doPin(messageId, by)),
    unpin: () => serial(doUnpin),
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    streamEnded() {
      if (pinned) set(null);
    },
    action,
  };
}
