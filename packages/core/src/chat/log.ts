/**
 * The chat log model for windows: a bounded list of recent chat messages, built from bus events,
 * with ShowSteward's own messages marked and the messages typed in ShowSteward's chat box shown
 * as pending, sent or failed. Data only; the chat window draws it.
 *
 * Deletions: no deletion events exist on the bus yet. If the chat reader adds them under the
 * names in CHAT_DELETION_EVENTS they are applied; until then the log simply never sees any.
 */
import {
  CHAT_FILTER_LIMITS,
  type ChatCaught,
  type ChatLineEventKind,
  type ChatHeld,
  type SharedChannel,
  type StreamEvent,
  type ViewerRole,
} from "@showsteward/protocol";
import { tidyChatText } from "./text.js";

export const DEFAULT_CHAT_LOG_LIMIT = 200;
/**
 * Most held lines kept waiting for an answer (D-29). A held line is not pushed out by newer chat,
 * since Twitch holds it until someone answers; past this many, the oldest waiting one goes.
 */
export const MAX_HELD_WAITING = 100;

/**
 * Bus events the log applies when they exist. Payloads it understands:
 * - `chat.message.deleted`: `{ messageId }` (a moderator removed one message)
 * - `chat.user.cleared`: `{ userId }` or `{ user: { id } }` (a viewer's messages removed: timeout or ban)
 * - `chat.cleared`: `{}` (the whole chat cleared)
 */
export const CHAT_DELETION_EVENTS = {
  messageDeleted: "chat.message.deleted",
  userCleared: "chat.user.cleared",
  cleared: "chat.cleared",
} as const;

/**
 * D-05: what happened in chat that is not a message, as the same bus events the alerts hear. Subs, resubs and gifts
 * come from channel.subscribe, channel.subscription.message and channel.subscription.gift (not from Twitch's chat
 * notices for them, which would give each sub twice, as for the alerts); the shared moments from
 * channel.chat.notification (twitch-events/map.ts). A gifted sub (`twitch.sub` with isGift) is left out: the gift's
 * own line names it. Cheers are chat messages already.
 */
export const CHAT_LINE_EVENT_TYPES = [
  "twitch.follow",
  "twitch.sub",
  "twitch.resub",
  "twitch.gift.single",
  "twitch.gift.batch",
  "twitch.raid",
  "twitch.watch_streak",
  "twitch.sub.upgraded",
  "twitch.pay_it_forward",
  "twitch.bits_badge",
] as const;

/** One event line: who did it (null for an anonymous gifter), what happened, and what they wrote with it. */
export interface ChatEventLine {
  user: ChatLogUser | null;
  kind: ChatLineEventKind;
  words: string;
  text: string;
}

const nameOf = (u: ChatLogUser | null, otherwise: string): string => (u ? u.displayName || u.login : otherwise);
const count = (n: number, one: string, many: string): string => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const tierOf = (v: unknown): number => (v === 2 || v === 3 ? v : 1);

/** The line an event makes in the chat panel, or null for one that makes none. Words are ShowSteward's, in British English. */
export function chatEventLine(event: Pick<StreamEvent, "type" | "payload">): ChatEventLine | null {
  const p = record(event.payload);
  if (!p) return null;
  const user = userOf(p.user);
  const said = clipText(text(p.message) ?? "");
  const tier = tierOf(p.tier);
  const line = (kind: ChatLineEventKind, words: string, who: ChatLogUser | null = user, says = ""): ChatEventLine | null =>
    who || kind === "gift" ? { user: who, kind, words, text: says } : null;
  switch (event.type) {
    case "twitch.follow":
      return line("follow", "followed");
    case "twitch.sub":
      if (p.isGift === true) return null;
      return line("sub", tier === 1 ? "subscribed" : `subscribed at Tier ${tier}`);
    case "twitch.resub": {
      const months = typeof p.months === "number" ? p.months : 1;
      const streak = typeof p.streakMonths === "number" && p.streakMonths > 1 ? `, ${p.streakMonths} in a row` : "";
      return line("resub", `subscribed for ${count(months, "month", "months")}${streak}${tier === 1 ? "" : ` at Tier ${tier}`}`, user, said);
    }
    case "twitch.gift.single": {
      const to = userOf(p.recipient);
      const what = tier === 1 ? "a sub" : `a Tier ${tier} sub`;
      return line("gift", user ? `gifted ${what} to ${nameOf(to, "someone")}` : `An anonymous gifter gifted ${what} to ${nameOf(to, "someone")}`);
    }
    case "twitch.gift.batch": {
      const n = typeof p.count === "number" ? p.count : 1;
      const what =
        n === 1 ? (tier === 1 ? "a sub" : `a Tier ${tier} sub`) : tier === 1 ? `${count(n, "sub", "subs")}` : `${n.toLocaleString("en-GB")} Tier ${tier} subs`;
      return line("gift", user ? `gifted ${what} to the community` : `An anonymous gifter gifted ${what} to the community`);
    }
    case "twitch.raid": {
      const viewers = typeof p.viewers === "number" ? p.viewers : 0;
      return line("raid", viewers > 0 ? `raided with ${count(viewers, "viewer", "viewers")}` : "raided");
    }
    case "twitch.watch_streak": {
      const streak = typeof p.streak === "number" ? p.streak : 1;
      return line("streak", `has watched ${count(streak, "stream", "streams")} in a row`, user, said);
    }
    case "twitch.sub.upgraded": {
      const gifter = userOf(p.gifter);
      if (p.kind === "prime") return line("upgrade", `upgraded from Prime to a Tier ${tier} sub`);
      return line("upgrade", gifter ? `is continuing the gift sub they got from ${nameOf(gifter, "")}` : "is continuing the gift sub they got");
    }
    case "twitch.pay_it_forward": {
      const from = nameOf(userOf(p.gifter), "an anonymous gifter");
      const to = userOf(p.recipient);
      return line("pay-forward", `paid forward the gift sub from ${from}, with a sub for ${to ? nameOf(to, "") : "the community"}`);
    }
    case "twitch.bits_badge": {
      const badge = typeof p.badge === "number" ? p.badge : 0;
      return line("bits-badge", `earned the ${badge.toLocaleString("en-GB")} bits badge`, user, said);
    }
    default:
      return null;
  }
}

const clipText = (value: string): string => (value.length > 500 ? value.slice(0, 500) : value);

export interface ChatLogUser {
  id: string;
  login: string;
  displayName: string;
  roles: ViewerRole[];
}

/**
 * - `pending`: typed in ShowSteward, waiting to go or being sent.
 * - `sent`: Twitch accepted it; not yet seen back in chat.
 * - `failed`: not sent; `failure` says why.
 * - `delivered`: in chat (every message read from chat is delivered).
 */
export type ChatLogStatus = "pending" | "sent" | "failed" | "delivered";

export interface ChatLogEntry {
  /** Stable for the life of the entry, also when a typed message later gets Twitch's id. */
  key: string;
  /** Twitch's message ids (a long typed message split in parts has several). Empty until Twitch gives one. */
  messageIds: string[];
  /** Who wrote it; for a typed message, the streamer's account. Null only when not known. */
  user: ChatLogUser | null;
  text: string;
  /** Milliseconds since the Unix epoch. */
  at: number;
  /** Sent by ShowSteward, from either account. */
  fromShowSteward: boolean;
  /** Typed in ShowSteward's chat box (these have pending and failed states). */
  typedInApp: boolean;
  status: ChatLogStatus;
  /** Plain words when status is "failed". */
  failure: string | null;
  /** Removed by a moderator. Kept in the list so the window can show that it was removed. */
  deleted: boolean;
  /** From a test run, not the real chat. */
  test: boolean;
  /** Held back by AutoMod (D-29). Absent on every ordinary line. */
  held?: ChatHeld;
  /** From another channel in Twitch's shared chat (D-35). Absent on the streamer's own chat. */
  source?: SharedChannel;
  /** A grey line of ShowSteward's own (D-34, D-35), with no viewer. Absent on every chat message. */
  notice?: string;
  /** Taken out by a chat filter (D-40): never in the streamer's chat as far as anything else is concerned. Absent on every other line. */
  caught?: ChatCaught;
  /** Who let this viewer post a link (D-40). Absent otherwise. */
  linkAllowedBy?: string;
  /** Made during a rehearsal (D-47): never in Twitch's chat. Absent otherwise. */
  rehearsal?: true;
  /** D-05: a line for something that happened in chat that is not a message (a follow, a sub, a gift). Absent on every message. */
  event?: { kind: ChatLineEventKind; words: string };
}

/** A message from another channel in Twitch's shared chat (D-35), for the log (the shared chat module adds it). */
export interface OtherChannelMessage {
  messageId: string;
  user: ChatLogUser | null;
  text: string;
  at: number;
  source: SharedChannel;
}

/** A message AutoMod held, for the log (the automod module adds it). */
export interface HeldMessage {
  messageId: string;
  user: ChatLogUser | null;
  text: string;
  at: number;
  held: ChatHeld;
}

/** A message a chat filter caught, for the log (the chat filters add it). */
export interface CaughtMessage {
  user: ChatLogUser;
  text: string;
  caught: ChatCaught;
}

export interface ChatLogState {
  /** Oldest first. */
  entries: ChatLogEntry[];
  limit: number;
}

/** Entries added or changed, oldest first. A window keeps its own list keyed by `key`, bounded by `limit`. */
export interface ChatLogChange {
  entries: ChatLogEntry[];
  /** The whole list was replaced: `entries` is all there is now. */
  replace?: true;
}

export interface ChatLog {
  state(): ChatLogState;
  subscribe(listener: (change: ChatLogChange) => void): () => void;
}

/** What the chat module drives; not for windows. */
export interface ChatLogControl extends ChatLog {
  /** Applies one bus event (chat.message or a deletion event). Others are ignored. `rehearsal`: made while rehearsing (D-47). */
  receive(event: StreamEvent, test: boolean, rehearsal?: boolean): void;
  /** A message typed in ShowSteward, before it is sent. `parts` is how it will be split. */
  addTyped(key: string, text: string, parts: readonly string[], user: ChatLogUser | null, at: number): void;
  typedSent(key: string, messageIds: readonly string[]): void;
  typedFailed(key: string, reason: string, messageIds: readonly string[]): void;
  /** A test run's chat message: shown marked as a test, never sent. */
  addTest(key: string, text: string, user: ChatLogUser | null, at: number): void;
  /** What ShowSteward would have said while rehearsing (D-47): shown, never sent. */
  addRehearsal(key: string, text: string, user: ChatLogUser | null, at: number): void;
  /** A message typed while rehearsing (D-47): it stays on this PC, under these made-up ids. */
  typedRehearsal(key: string, messageIds: readonly string[]): void;
  /** A message AutoMod held (D-29). A repeat for a message already in the log changes nothing. */
  addHeld(message: HeldMessage): void;
  /** Changes a held line's state; false when the log has no held line with that id. */
  updateHeld(messageId: string, change: Partial<ChatHeld>): boolean;
  /** Another channel signed in: nothing of the last one's chat stays. */
  clear(): void;
  /** A held line, or null. */
  heldEntry(messageId: string): ChatLogEntry | null;
  /** A message from another channel in shared chat (D-35). A repeat for a message already in the log changes nothing. */
  addOther(message: OtherChannelMessage): void;
  /** One of ShowSteward's own grey lines (D-34, D-35): "Shared chat started…". */
  addNotice(key: string, text: string, at: number): void;
  /** A message a chat filter caught (D-40). A repeat for a message already in the log changes nothing. */
  addCaught(message: CaughtMessage): void;
  updateCaught(caught: ChatCaught): void;
  /** A message about to arrive has a link in it that somebody allowed. */
  linkAllowed(messageId: string, by: string): void;
  /** What caught messages older than this said is forgotten; the line stays. */
  forgetCaught(before: number): void;
  /** AutoMod held this message and a person let it through (D-29). */
  allowedByHand(messageId: string, userId: string, text: string): boolean;
  /** A test or rehearsal line (D-21, D-47) with this message id, or null: moderating it is acted out here only. */
  pretendEntry(messageId: string): ChatLogEntry | null;
  /**
   * Acts out on test and rehearsal lines what a moderator did (D-06 on a pretend line): one message removed, or every
   * pretend line of one viewer (a timeout or ban). Real lines are never touched. Returns how many lines it marked.
   */
  removePretend(target: { messageId: string } | { userId: string }): number;
}

export interface ChatLogDeps {
  limit?: number;
  /** The chat module's own-message check, for chat.message events the mapper did not mark. */
  isOwnMessage?: (messageId: string, sender: { userId: string; text: string }) => boolean;
  onListenerError?: (err: unknown) => void;
}

interface Stored extends ChatLogEntry {
  /** For typed messages: the tidied parts, to recognise them when they come back from chat. */
  parts: string[];
  /** An allowed held line that has already been matched to its message in chat. */
  echoed?: boolean;
}

/** Waiting for an answer: kept however much chat follows, and never marked removed with the rest of a viewer's lines. */
const waiting = (e: ChatLogEntry): boolean => e.held !== undefined && e.held.state === "held";
/** A line from a test run (D-21) or a rehearsal's pretend audience (D-47): never in Twitch's chat. */
const pretendLine = (e: ChatLogEntry): boolean => (e.test || e.rehearsal === true) && !e.typedInApp && !e.fromShowSteward && e.notice === undefined;
/** Taken out by a chat filter (D-40). */
const takenOut = (e: ChatLogEntry): boolean => e.caught !== undefined;
/** A line that is in chat for everyone: every ordinary line, and a held one once it was allowed. ShowSteward's own grey lines are not. */
const inChat = (e: ChatLogEntry): boolean =>
  e.notice === undefined && e.event === undefined && e.caught === undefined && (e.held === undefined || e.held.state === "allowed");

const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

function userOf(value: unknown): ChatLogUser | null {
  const u = record(value);
  const id = text(u?.id);
  if (!u || !id) return null;
  const login = text(u.login) ?? "";
  return {
    id,
    login,
    displayName: text(u.displayName) ?? login,
    roles: Array.isArray(u.roles) ? (u.roles.filter((r) => typeof r === "string") as ViewerRole[]) : [],
  };
}

export function createChatLog(deps: ChatLogDeps = {}): ChatLogControl {
  const limit = Math.max(1, deps.limit ?? DEFAULT_CHAT_LOG_LIMIT);
  const entries: Stored[] = [];
  const byKey = new Map<string, Stored>();
  const byMessageId = new Map<string, Stored>();
  const listeners = new Set<(change: ChatLogChange) => void>();
  /** Links allowed, by message id, until the message is here. */
  const allowedLinks = new Map<string, string>();

  const view = (e: Stored): ChatLogEntry => {
    const { parts: _parts, echoed: _echoed, ...rest } = e;
    return {
      ...rest,
      messageIds: [...e.messageIds],
      user: e.user ? { ...e.user, roles: [...e.user.roles] } : null,
      ...(e.held ? { held: { ...e.held, reason: { ...e.held.reason } } } : {}),
      ...(e.source ? { source: { ...e.source } } : {}),
      ...(e.caught ? { caught: { ...e.caught } } : {}),
      ...(e.event ? { event: { ...e.event } } : {}),
    };
  };

  function emit(changed: Stored[]): void {
    const live = changed.filter((e) => byKey.has(e.key));
    if (live.length > 0) tell({ entries: live.map(view) });
  }

  function tell(change: ChatLogChange): void {
    for (const listener of [...listeners]) {
      try {
        listener(change);
      } catch (err) {
        deps.onListenerError?.(err);
      }
    }
  }

  function add(entry: Stored): void {
    entries.push(entry);
    byKey.set(entry.key, entry);
    for (const id of entry.messageIds) byMessageId.set(id, entry);
    let trimmed = false;
    // Held lines waiting for an answer stay (D-29: "the line stays until someone answers"), up to MAX_HELD_WAITING.
    let held = entries.filter(waiting).length;
    // What the chat filters took out never pushes chat itself out (D-40): it is counted apart, and goes with the chat around it.
    let taken = entries.filter(takenOut).length;
    for (let i = 0; entries.length - taken > limit && i < entries.length;) {
      const e = entries[i]!;
      if (takenOut(e) || (waiting(e) && held <= MAX_HELD_WAITING)) {
        i++;
        continue;
      }
      if (waiting(e)) held--;
      entries.splice(i, 1);
      drop(e);
      trimmed = true;
    }
    while (held > MAX_HELD_WAITING) {
      const at = entries.findIndex(waiting);
      if (at < 0) break;
      drop(entries.splice(at, 1)[0]!);
      held--;
    }
    while (taken > CHAT_FILTER_LIMITS.maxCaught || (trimmed && entries[0] && takenOut(entries[0]))) {
      drop(entries.splice(entries.findIndex(takenOut), 1)[0]!);
      taken--;
    }
  }

  function drop(old: Stored): void {
    byKey.delete(old.key);
    for (const id of old.messageIds) if (byMessageId.get(id) === old) byMessageId.delete(id);
  }

  function addIds(entry: Stored, ids: readonly string[]): void {
    for (const id of ids) {
      if (!entry.messageIds.includes(id)) entry.messageIds.push(id);
      byMessageId.set(id, entry);
    }
  }

  /** A held line this message in chat is, when it came back under an id of its own. */
  const allowedHeld = (userId: string, tidied: string): Stored | undefined =>
    entries.find((e) => e.held?.state === "allowed" && !e.echoed && e.user?.id === userId && tidyChatText(e.text) === tidied);

  function onMessage(event: StreamEvent, test: boolean, rehearsal: boolean): void {
    const p = record(event.payload);
    const messageId = text(p?.messageId);
    const user = userOf(p?.user);
    const body = text(p?.text);
    if (!p || !messageId || body === null) return;

    const known = byMessageId.get(messageId);
    if (known) {
      // A held message in chat: someone allowed it (the answer itself may still be on its way).
      if (known.held && known.held.state !== "allowed") known.held = { ...known.held, state: "allowed", answering: null, failure: null };
      if (known.held) known.echoed = true;
      // One of ours (or a repeat delivery): now seen in chat.
      if (known.status !== "failed") known.status = "delivered";
      if (user) known.user = user;
      known.fromShowSteward ||= p.fromShowSteward === true;
      return emit([known]);
    }
    const tidied = tidyChatText(body);
    // A typed message whose echo arrived before Twitch's answer to the send.
    // Only entries still missing some of their ids, so a later message with the same words is not swallowed.
    const typed = entries.find(
      (e) =>
        e.typedInApp &&
        e.status !== "failed" &&
        e.messageIds.length < e.parts.length &&
        (!e.user || !user || e.user.id === user.id) &&
        e.parts.includes(tidied),
    );
    if (typed) {
      addIds(typed, [messageId]);
      typed.status = "delivered";
      if (user) typed.user = user;
      return emit([typed]);
    }
    // An allowed held message that came back to chat under an id of its own: the same line, not a second one.
    const allowed = user ? allowedHeld(user.id, tidied) : undefined;
    if (allowed) {
      addIds(allowed, [messageId]);
      allowed.echoed = true;
      return emit([allowed]);
    }
    const own = p.fromShowSteward === true || (user !== null && deps.isOwnMessage?.(messageId, { userId: user.id, text: body }) === true);
    const entry: Stored = {
      key: `m:${messageId}`,
      messageIds: [messageId],
      user,
      text: body,
      at: event.timestamp,
      fromShowSteward: own,
      typedInApp: false,
      status: "delivered",
      failure: null,
      deleted: false,
      test,
      ...(rehearsal ? { rehearsal: true as const } : {}),
      ...(allowedLinks.has(messageId) ? { linkAllowedBy: allowedLinks.get(messageId)! } : {}),
      parts: [],
    };
    allowedLinks.delete(messageId);
    add(entry);
    emit([entry]);
  }

  /** D-05: a follow, sub, gift or raid as a line of its own, marked as a test or a rehearsal's as the event is. */
  function onEvent(event: StreamEvent, test: boolean, rehearsal: boolean): void {
    const line = chatEventLine(event);
    const key = `e:${event.id}`;
    if (!line || byKey.has(key)) return;
    const entry: Stored = {
      key,
      messageIds: [],
      user: line.user,
      text: line.text,
      at: event.timestamp,
      fromShowSteward: false,
      typedInApp: false,
      status: "delivered",
      failure: null,
      deleted: false,
      test,
      ...(rehearsal ? { rehearsal: true as const } : {}),
      event: { kind: line.kind, words: line.words },
      parts: [],
    };
    add(entry);
    emit([entry]);
  }

  function markDeleted(match: (e: Stored) => boolean): void {
    const changed = entries.filter((e) => !e.deleted && match(e));
    for (const e of changed) e.deleted = true;
    emit(changed);
  }

  return {
    state: () => ({ entries: entries.map(view), limit }),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    receive(event, test, rehearsal = false) {
      const p = record(event.payload) ?? {};
      switch (event.type) {
        case "chat.message":
          return onMessage(event, test, rehearsal);
        case CHAT_DELETION_EVENTS.messageDeleted: {
          const id = text(p.messageId);
          if (id) markDeleted((e) => e.messageIds.includes(id));
          return;
        }
        case CHAT_DELETION_EVENTS.userCleared: {
          const id = text(p.userId) ?? userOf(p.user)?.id ?? null;
          if (id) markDeleted((e) => e.user?.id === id && e.status === "delivered" && inChat(e));
          return;
        }
        case CHAT_DELETION_EVENTS.cleared:
          return markDeleted((e) => e.status === "delivered" && e.test === test && inChat(e));
        default:
          return onEvent(event, test, rehearsal);
      }
    },
    addTyped(key, body, parts, user, at) {
      const entry: Stored = {
        key,
        messageIds: [],
        user,
        text: body,
        at,
        fromShowSteward: true,
        typedInApp: true,
        status: "pending",
        failure: null,
        deleted: false,
        test: false,
        parts: [...parts],
      };
      add(entry);
      emit([entry]);
    },
    addTest(key, body, user, at) {
      const entry: Stored = {
        key,
        messageIds: [],
        user,
        text: body,
        at,
        fromShowSteward: true,
        typedInApp: false,
        status: "delivered",
        failure: null,
        deleted: false,
        test: true,
        parts: [],
      };
      add(entry);
      emit([entry]);
    },
    addRehearsal(key, body, user, at) {
      const entry: Stored = {
        key,
        messageIds: [],
        user,
        text: body,
        at,
        fromShowSteward: true,
        typedInApp: false,
        status: "delivered",
        failure: null,
        deleted: false,
        test: false,
        rehearsal: true,
        parts: [],
      };
      add(entry);
      emit([entry]);
    },
    typedRehearsal(key, messageIds) {
      const entry = byKey.get(key);
      if (!entry) return;
      addIds(entry, messageIds);
      entry.status = "delivered";
      entry.rehearsal = true;
      emit([entry]);
    },
    addHeld(message) {
      if (byMessageId.has(message.messageId)) return;
      const entry: Stored = {
        key: `m:${message.messageId}`,
        messageIds: [message.messageId],
        user: message.user,
        text: message.text,
        at: message.at,
        fromShowSteward: false,
        typedInApp: false,
        status: "delivered",
        failure: null,
        deleted: false,
        test: false,
        held: { ...message.held },
        parts: [],
      };
      add(entry);
      emit([entry]);
    },
    updateHeld(messageId, change) {
      const entry = byMessageId.get(messageId);
      if (!entry?.held) return false;
      entry.held = { ...entry.held, ...change };
      emit([entry]);
      return true;
    },
    addOther(message) {
      if (byMessageId.has(message.messageId)) return;
      const entry: Stored = {
        key: `m:${message.messageId}`,
        messageIds: [message.messageId],
        user: message.user,
        text: message.text,
        at: message.at,
        fromShowSteward: false,
        typedInApp: false,
        status: "delivered",
        failure: null,
        deleted: false,
        test: false,
        source: { ...message.source },
        parts: [],
      };
      add(entry);
      emit([entry]);
    },
    addNotice(key, text, at) {
      if (byKey.has(key)) return;
      const entry: Stored = {
        key,
        messageIds: [],
        user: null,
        text,
        at,
        fromShowSteward: false,
        typedInApp: false,
        status: "delivered",
        failure: null,
        deleted: false,
        test: false,
        notice: text,
        parts: [],
      };
      add(entry);
      emit([entry]);
    },
    addCaught({ user, text, caught }) {
      if (byMessageId.has(caught.messageId)) return;
      const entry: Stored = {
        key: `m:${caught.messageId}`,
        messageIds: [caught.messageId],
        user,
        text,
        at: caught.at,
        fromShowSteward: false,
        typedInApp: false,
        status: "delivered",
        failure: null,
        deleted: false,
        test: false,
        caught: { ...caught },
        parts: [],
      };
      add(entry);
      emit([entry]);
    },
    updateCaught(caught) {
      const entry = byMessageId.get(caught.messageId);
      if (!entry?.caught) return;
      entry.caught = { ...caught };
      emit([entry]);
    },
    linkAllowed(messageId, by) {
      allowedLinks.set(messageId, by);
      // One that never arrived is not kept for ever.
      if (allowedLinks.size > 50) allowedLinks.delete(allowedLinks.keys().next().value!);
    },
    forgetCaught(before) {
      const old = entries.filter((e) => e.caught !== undefined && e.text !== "" && e.at < before);
      for (const e of old) e.text = "";
      emit(old);
    },
    pretendEntry(messageId) {
      const entry = byMessageId.get(messageId);
      return entry && pretendLine(entry) ? view(entry) : null;
    },
    removePretend(target) {
      const before = entries.filter((e) => e.deleted).length;
      markDeleted(
        (e) => pretendLine(e) && ("messageId" in target ? e.messageIds.includes(target.messageId) : e.user?.id === target.userId && e.event === undefined),
      );
      return entries.filter((e) => e.deleted).length - before;
    },
    allowedByHand: (messageId, userId, text) => byMessageId.get(messageId)?.held !== undefined || allowedHeld(userId, tidyChatText(text)) !== undefined,
    clear() {
      allowedLinks.clear();
      if (entries.length === 0) return;
      entries.length = 0;
      byKey.clear();
      byMessageId.clear();
      tell({ entries: [], replace: true });
    },
    heldEntry(messageId) {
      const entry = byMessageId.get(messageId);
      return entry?.held ? view(entry) : null;
    },
    typedSent(key, ids) {
      const entry = byKey.get(key);
      if (!entry) return;
      addIds(entry, ids);
      if (entry.status === "pending") entry.status = "sent";
      emit([entry]);
    },
    typedFailed(key, reason, ids) {
      const entry = byKey.get(key);
      if (!entry) return;
      addIds(entry, ids);
      entry.status = "failed";
      entry.failure = reason;
      emit([entry]);
    },
  };
}
