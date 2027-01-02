/**
 * Sending chat messages to the streamer's channel (roadmap tasks 2.4 and 2.4a, decision record 27).
 *
 * - Each message has a kind. `typed` (the streamer typing in ShowSteward's chat box) always goes
 *   from the streamer's own account. `automatic` (command replies, timed messages, rule actions)
 *   goes from the bot account when one is connected and able to send, otherwise from the
 *   streamer's account. A rule can ask for the streamer's account (`as: "streamer"`, for a message
 *   it then pins); that message is still automatic, because viewers' words can be in it.
 * - If the bot cannot send (its sign-in ended, a missing permission, banned or timed out, a chat
 *   mode it is not exempt from) the message goes from the streamer's account instead, once, and
 *   the bot is set aside for a while with a plain notice for the UI. Moderation never comes here.
 *   The notice lasts as long as the bot is set aside, no longer: it goes when that time is up, when
 *   the streamer asks to try the bot again, when Twitch says the bot became a moderator or VIP, and
 *   when the chat mode it names is switched off.
 * - Long messages are split on word boundaries (text.ts). Each account has its own paced queue
 *   (queue.ts) so a burst of replies stays within Twitch's chat limits.
 * - The ids of sent automatic messages are remembered so they can be recognised when they come
 *   back from chat (`isOwnMessage`), which stops a command reply from running another rule. Typed
 *   messages are the streamer's own words: a command typed here runs as it would from Twitch.
 * - No part of an automatic message may start with / or . (Twitch would run it as a chat command), and none starts with
 *   a "!" that other bots would read, unless the streamer typed that command themselves (`typed`; text.ts).
 * - A chat log model for windows is kept from bus events (log.ts).
 */
import type { ChatModes, TwitchAccount, TwitchFeature, TwitchSlot } from "@showsteward/protocol";
import type { HealthStatus } from "../diagnostics/index.js";
import type { EventBus } from "../engine/index.js";
import { TwitchApiError, type HelixClient } from "../helix/index.js";
import { steadyNow, systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import type { TwitchAuth } from "../twitch-auth/index.js";
import { CHAT_DELETION_EVENTS, CHAT_LINE_EVENT_TYPES, createChatLog, type ChatLog, type ChatLogControl, type ChatLogUser } from "./log.js";
import { createLane, QueueFullError, SEND_LIMITS, SendCancelledError, type Lane } from "./queue.js";
import { CHAT_COMMAND_REFUSAL, looksLikeChatCommand, splitChatText, startsWithOwnCommand, tidyChatText, withoutCommandSign, type SplitResult } from "./text.js";
import { MessageDroppedError, postChatMessage } from "./twitch.js";

/** `typed`: the streamer typed it in ShowSteward. `automatic`: ShowSteward sends it by itself. */
export type ChatMessageKind = "automatic" | "typed";

export interface ChatSendRequest {
  text: string;
  kind: ChatMessageKind;
  /**
   * For an automatic message: the line as the streamer typed it, before the details were filled in. Only a line that
   * itself starts with a command ("!so {user}") sends one; left out, a "!" at the start is never a command as sent.
   */
  typed?: string;
  /**
   * `streamer`: an automatic message that goes from the streamer's own account, never the bot. It
   * stays automatic in every other way: it can be no chat command, and it starts no command or rule.
   */
  as?: "streamer";
  /** Twitch's id of the chat message to reply to. A reply Twitch will not accept (the message was deleted) goes as a plain message. */
  replyTo?: string | null;
  /** Withdraws the message if it is still waiting in the queue. */
  signal?: AbortSignal;
  /**
   * Rehearsal (D-47): true for what a rehearsal set going (a pretend viewer's command, a rule it started),
   * which never goes to Twitch, also once the rehearsal has ended; false for something real. Left out, it is
   * judged by whether a rehearsal runs now. Something real still goes nowhere while one runs (helix/client.ts).
   */
  rehearsal?: boolean;
}

export type ChatSendFailure =
  /** Nothing to send from: not connected, signed out, missing permission, or chat is stopped. */
  | "not-ready"
  /** The text cannot be sent: empty or too long. */
  | "invalid"
  /** Twitch answered but did not post it; `dropCode` says why. */
  | "dropped"
  /** Twitch refused the request (not allowed in that chat, a bad field). */
  | "refused"
  /** Too many messages are waiting. */
  | "busy"
  /** Withdrawn, or ShowSteward is closing. */
  | "cancelled"
  /** Twitch could not be reached. */
  | "unavailable";

export type ChatSendResult =
  | {
      ok: true;
      /** The account the message (its last part) went from. */
      from: TwitchSlot;
      /** One per part, in order. */
      messageIds: string[];
      /** The bot could not send, so the streamer's account sent it instead. */
      fellBack: boolean;
    }
  | {
      ok: false;
      code: ChatSendFailure;
      /** Plain words for a person. */
      reason: string;
      /** The account that last tried, if any. */
      from: TwitchSlot | null;
      /** Twitch's drop code for "dropped", e.g. "slow_mode". */
      dropCode: string | null;
      /** Parts that were posted before the failure. */
      messageIds: string[];
      /** Twitch's permission it needs and doesn't have. */
      feature?: TwitchFeature;
    };

/** What would be sent, without sending (test runs). */
export type ChatPreview = { ok: true; parts: string[]; from: TwitchSlot | null } | { ok: false; reason: string };

export interface ChatState {
  /** Messages typed in ShowSteward can be sent: the channel account is signed in with permission to send. */
  canSendTyped: boolean;
  /** Who automatic messages come from now; null when none can be sent. */
  automaticFrom: TwitchSlot | null;
  /** Why nothing can be sent, in plain words; null when something can. */
  reason: string | null;
  /** Something about the bot account the streamer should know, such as messages falling back to their own account. */
  notice: string | null;
  /** The notice is about the bot being set aside for a while after it could not send, so trying it again can help. */
  canRetryBot: boolean;
  /** Messages waiting in the queue or being sent. */
  waiting: number;
}

export interface ChatDeps {
  auth: Pick<TwitchAuth, "state" | "subscribe" | "hasFeature">;
  helix: Pick<HelixClient, "request">;
  /** `publish`: what the streamer types while rehearsing comes back as a chat message, as it would from Twitch. */
  bus: Pick<EventBus, "subscribe" | "publish">;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  /** "Cover swear words" (S-34, O-23) on a message ShowSteward sends by itself. What the streamer types never goes through it. */
  coverAutomatic?: (text: string) => string;
  /** How many messages the chat log keeps. */
  logLimit?: number;
  /** Rehearsal (D-47): while it runs, messages are shown in the log as not sent, and listed. Nothing goes to Twitch. */
  rehearsal?: { active(): boolean; notSent(what: string): void };
}

export interface Chat {
  /** Starts the chat log and follows sign-in changes. */
  start(): void;
  /** Withdraws waiting messages and stops following events. */
  stop(): void;
  /** Sends a message. Never throws: the result says what happened in plain words. */
  send(request: ChatSendRequest): Promise<ChatSendResult>;
  /** How a message would be split and which account would send it now. Sends nothing. */
  preview(text: string, kind: ChatMessageKind, typed?: string): ChatPreview;
  /**
   * Shows a test run's chat message in the chat log, marked as a test, as the account that would
   * have sent it. Nothing goes to Twitch (task 5.5; S-17 "posts the chat line to Activity only").
   */
  showTest(parts: readonly string[], from: TwitchSlot | null): void;
  /**
   * True for an automatic message ShowSteward sent, by Twitch's message id (a typed one is the
   * streamer's own words, so a command in it runs). For the chat reader, which sets
   * `fromShowSteward` on chat.message events. Pass the sender too: Twitch can deliver the chat
   * event before it answers the send, and a send still in flight is matched on account and text.
   */
  isOwnMessage(messageId: string, sender?: { userId: string; text: string }): boolean;
  state(): ChatState;
  subscribe(listener: (state: ChatState) => void): () => void;
  readonly log: ChatLog;
  /** AutoMod's held lines in the log (D-29): the automod module adds them and follows each answer. */
  readonly held: Pick<ChatLogControl, "addHeld" | "updateHeld" | "heldEntry">;
  /** Shared chat's lines from other channels (D-35) and ShowSteward's own grey lines (D-34, D-35): the shield and shared chat modules add them. */
  readonly lines: Pick<ChatLogControl, "addOther" | "addNotice" | "pretendEntry" | "removePretend">;
  /** Messages a chat filter caught (D-40), and links somebody allowed: the chat filters add them. */
  readonly caught: Pick<ChatLogControl, "addCaught" | "updateCaught" | "linkAllowed" | "forgetCaught" | "allowedByHand">;
  /**
   * "Try the bot again" on the notice: the bot is no longer set aside, so the next automatic message goes from it.
   * If it fails again, the notice comes back with what Twitch said this time.
   */
  retryBot(): ChatState;
  /**
   * Twitch says this account became a moderator in the channel (channel.moderator.add, heard while the mod view is
   * on). When it is the bot that was set aside, it is tried again at once.
   */
  moderatorAdded(userId: string): void;
  /** The chat modes as last known (null: not known). A bot set aside because of a mode that is now off is tried again. */
  modesChanged(modes: ChatModes | null): void;
  /** For the health registry. A bot that cannot send is degraded; nothing here is a failure. */
  health(): HealthStatus;
}

/** How long the bot is set aside after it could not send, before it is tried again. */
export const BOT_RETRY_MS = 10 * 60_000;
/** How long sent message ids are remembered. Chat events arrive within seconds; this is generous. */
export const OWN_MESSAGE_TTL_MS = 10 * 60_000;
/** How long an automatic message Twitch gave no answer to is still looked for in chat. */
const UNANSWERED_MS = 60_000;
/** Most sent message ids remembered at once. */
export const MAX_OWN_MESSAGES = 1_000;

const NOT_CONNECTED = "Connect your Twitch account to send chat messages.";
const NO_PERMISSION = "ShowSteward does not have Twitch's permission to send chat messages yet. Connect Twitch again and allow it.";
const NOT_RUNNING = "Chat is not running.";
const CLOSING = "The message was not sent because ShowSteward is closing.";
/** The message may be in chat all the same. */
export const MAYBE_POSTED = "Twitch did not answer, so ShowSteward cannot tell whether the message was posted. Check chat before sending it again.";
const CHAT_COMMAND_PART_REFUSAL =
  "ShowSteward did not send this message because it is long enough to go in parts, and one part would start with / or ., which Twitch would treat as a chat command.";
export const BOT_FALLBACK_NOTICE = "Your bot account could not send, so messages are coming from your own account.";
/** The chat modes a moderator or VIP is exempt from, by Twitch's drop code, and whether each is still on. */
const MOD_HELPS: Readonly<Record<string, (modes: ChatModes) => boolean>> = {
  slow_mode: (m) => m.slowSeconds !== null,
  followers_only_mode: (m) => m.followersMinutes !== null,
  subs_only_mode: (m) => m.subscribersOnly,
  emote_only_mode: (m) => m.emotesOnly,
  unique_mode: (m) => m.uniqueChat,
};
/** Whether a moderator or VIP would be exempt from what stopped the bot; null when it was not a chat mode. */
const modeCheck = (drop: string | null): ((modes: ChatModes) => boolean) | null => (drop !== null && Object.hasOwn(MOD_HELPS, drop) ? MOD_HELPS[drop]! : null);

const SLOT_WORDS: Record<TwitchSlot, string> = { broadcaster: "your account", bot: "your bot account" };

interface BotProblem {
  userId: string;
  /** Not tried again before this time. */
  until: number;
  /** Second sentence of the notice. */
  why: string;
  /** Twitch's drop code when it did not post the message (e.g. "followers_only_mode"); null for any other failure. */
  drop: string | null;
}

/** A failure the bot has that the streamer's own account may not: worth sending from it instead. */
function botCanFallBack(err: unknown): boolean {
  if (err instanceof MessageDroppedError) return err.drop.accountProblem;
  if (!(err instanceof TwitchApiError)) return false;
  if (err.code === "not-signed-in" || err.code === "missing-permission" || err.code === "rate-limited") return true;
  // Its sign-in could not be renewed just now: nothing was sent. Once sent, sending again could post it twice.
  if (err.code === "twitch-unavailable") return !err.unsure;
  return err.code === "request-failed" && (err.status === 401 || err.status === 403);
}

/** Why an automatic message cannot go because a part would run a Twitch chat command; null when none would. */
function chatCommandRefusal(parts: readonly string[]): string | null {
  if (looksLikeChatCommand(parts[0] ?? "")) return CHAT_COMMAND_REFUSAL;
  return parts.some(looksLikeChatCommand) ? CHAT_COMMAND_PART_REFUSAL : null;
}

function botProblemWords(err: unknown): string {
  if (err instanceof MessageDroppedError) {
    const tip = modeCheck(err.drop.code) ? " Making the bot account a moderator or VIP in your channel usually avoids this." : "";
    return `Twitch did not post its message because ${err.drop.words}.${tip}`;
  }
  if (err instanceof TwitchApiError) {
    if (err.code === "not-signed-in") return "Its Twitch sign-in has ended. Connect the bot account again to fix this.";
    if (err.code === "missing-permission") return "It does not have Twitch's permission to send chat messages. Connect the bot account again and allow it.";
    if (err.code === "rate-limited") return "Twitch asked it to slow down.";
    if (err.code === "twitch-unavailable") return "Its Twitch sign-in could not be renewed just now.";
    if (err.status === 403) return "Twitch did not allow it to send messages in your chat.";
  }
  return "Twitch did not accept its message.";
}

export function createChat(deps: ChatDeps): Chat {
  const { auth, helix, clock } = deps;
  const log = deps.logger.child("chat");
  const schedule = deps.schedule ?? systemSchedule;
  const now = (): number => clock.now().getTime();
  /** The text as it goes to Twitch. */
  const wording = (text: string, kind: ChatMessageKind): string => (kind === "automatic" ? (deps.coverAutomatic?.(text) ?? text) : text);
  /** The same, split into the messages it takes. A later part never starts a command, whoever wrote it. */
  function partsOf({ text, kind, typed = "" }: Pick<ChatSendRequest, "text" | "kind" | "typed">): SplitResult {
    const split = splitChatText(wording(text, kind));
    if (!split.ok || kind === "typed") return split;
    const own = startsWithOwnCommand(typed, text);
    return { ok: true, parts: split.parts.map((part, i) => (i === 0 && own ? part : withoutCommandSign(part))) };
  }
  const listeners = new Set<(state: ChatState) => void>();
  /** Ids of automatic messages: ShowSteward's own. */
  const own = new Map<string, number>();
  /** Ids of typed messages: the streamer's own words, kept only so the chat log can mark them. */
  const typedIds = new Map<string, number>();
  /** Being sent now; `until` once Twitch gave no answer, as the message may still turn up in chat. */
  const inFlight: { userId: string; text: string; kind: ChatMessageKind; reply: boolean; until: number | null }[] = [];
  let lanes: Record<TwitchSlot, Lane> | null = null;
  let unsubscribers: (() => void)[] = [];
  let botProblem: BotProblem | null = null;
  /** Stops waiting for the end of the time the bot is set aside. */
  let cancelBotWait: (() => void) | null = null;
  let lastBot = "";
  let lastState = "";
  let serial = 0;

  // ------------------------------------------------------------ own messages

  function prune(): void {
    const t = now();
    for (let i = inFlight.length - 1; i >= 0; i--) if ((inFlight[i]!.until ?? t) < t) inFlight.splice(i, 1);
    for (const ids of [own, typedIds]) {
      for (const [id, until] of ids) {
        if (until > t && ids.size <= MAX_OWN_MESSAGES) break;
        ids.delete(id);
      }
    }
  }

  function remember(id: string, kind: ChatMessageKind): void {
    const ids = kind === "automatic" ? own : typedIds;
    ids.delete(id);
    ids.set(id, now() + OWN_MESSAGE_TTL_MS);
    prune();
  }

  /** True for a message of one of these kinds that ShowSteward sent: by id, or by account and text while it is in flight. */
  function sentAs(kinds: readonly ChatMessageKind[], messageId: string, sender?: { userId: string; text: string }): boolean {
    prune();
    if ((kinds.includes("automatic") && own.has(messageId)) || (kinds.includes("typed") && typedIds.has(messageId))) return true;
    if (sender) {
      const text = tidyChatText(sender.text);
      // A reply can come back with "@name" in front of its text.
      const unnamed = text.replace(/^@\S+ /, "");
      const flight = inFlight.find((f) => kinds.includes(f.kind) && f.userId === sender.userId && (f.text === text || (f.reply && f.text === unnamed)));
      if (flight) {
        remember(messageId, flight.kind);
        if (flight.until !== null) inFlight.splice(inFlight.indexOf(flight), 1);
        return true;
      }
    }
    return false;
  }

  /** Automatic messages only: a command the streamer types in ShowSteward runs as it would from Twitch. */
  const isOwnMessage = (messageId: string, sender?: { userId: string; text: string }): boolean => sentAs(["automatic"], messageId, sender);

  const chatLog = createChatLog({
    limit: deps.logLimit,
    isOwnMessage: (messageId, sender) => sentAs(["automatic", "typed"], messageId, sender),
    onListenerError: (err) => log.warn("a chat log subscriber failed", { error: err instanceof Error ? err.message : String(err) }),
  });

  // ------------------------------------------------------------ accounts

  /** The channel messages go to: the streamer's account, also while its session needs renewing. */
  function channel(): TwitchAccount | null {
    const s = auth.state().broadcaster;
    return s.status === "signed-in" || s.status === "needs-sign-in" ? s.account : null;
  }

  function broadcasterReady(): boolean {
    return auth.state().broadcaster.status === "signed-in" && auth.hasFeature("broadcaster", "chat-send");
  }

  /** The bot account, when it is signed in with permission to send. */
  function botAccount(): TwitchAccount | null {
    const s = auth.state().bot;
    return s.status === "signed-in" && s.account && auth.hasFeature("bot", "chat-send") ? s.account : null;
  }

  /** The bot account, when it should be used for automatic messages now. */
  function usableBot(): TwitchAccount | null {
    const bot = botAccount();
    if (!bot) return null;
    return botProblem && botProblem.userId === bot.userId && botProblem.until > now() ? null : bot;
  }

  /** The notice, and whether it is about the bot being set aside (which trying it again can end). */
  function notice(): { text: string; retry: boolean } | null {
    const bot = auth.state().bot;
    if (bot.status === "needs-sign-in")
      return { text: `${BOT_FALLBACK_NOTICE} Its Twitch sign-in has ended. Connect the bot account again to fix this.`, retry: false };
    if (bot.status === "signed-in" && !auth.hasFeature("bot", "chat-send")) {
      return {
        text: `${BOT_FALLBACK_NOTICE} It does not have Twitch's permission to send chat messages. Connect the bot account again and allow it.`,
        retry: false,
      };
    }
    // Only while the bot is set aside: once that time is up it is used again, and the notice would no longer be true.
    if (botProblem && botProblem.until > now() && bot.account?.userId === botProblem.userId)
      return { text: `${BOT_FALLBACK_NOTICE} ${botProblem.why}`, retry: true };
    return null;
  }

  function state(): ChatState {
    const canSendTyped = broadcasterReady();
    const automaticFrom: TwitchSlot | null = usableBot() ? "bot" : canSendTyped ? "broadcaster" : null;
    let reason: string | null = null;
    if (automaticFrom === null) reason = lanes === null ? NOT_RUNNING : auth.state().broadcaster.status !== "signed-in" ? NOT_CONNECTED : NO_PERMISSION;
    const waiting = lanes ? lanes.broadcaster.size() + lanes.bot.size() : 0;
    const said = notice();
    return {
      canSendTyped: canSendTyped && lanes !== null,
      automaticFrom: lanes ? automaticFrom : null,
      reason,
      notice: said?.text ?? null,
      canRetryBot: said?.retry === true,
      waiting,
    };
  }

  function publish(): void {
    const next = state();
    const key = JSON.stringify(next);
    if (key === lastState) return;
    lastState = key;
    for (const listener of [...listeners]) {
      try {
        listener(next);
      } catch (err) {
        log.warn("a chat state subscriber failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  /** The only writer of botProblem. While chat runs, the end of the time is waited for, so the state is published then. */
  function setBotProblem(next: BotProblem | null): void {
    cancelBotWait?.();
    cancelBotWait = null;
    botProblem = next;
    if (!next || !lanes) return;
    cancelBotWait = schedule(
      () => {
        cancelBotWait = null;
        if (botProblem === next) botProblem = null;
        publish();
      },
      Math.max(0, next.until - now()),
    );
  }

  /** The bot is tried again for the next automatic message. */
  function clearBotProblem(because: string): void {
    if (!botProblem) return;
    log.info("the bot account will be tried again", { because });
    setBotProblem(null);
    publish();
  }

  let logChannel: string | null = null;
  /** A fresh sign-in of the bot, or signing it out, clears an old problem. Another channel's chat is not this one's. */
  function followAuth(): void {
    const here = channel()?.userId ?? null;
    if (here !== null && here !== logChannel) {
      if (logChannel !== null) chatLog.clear();
      logChannel = here;
    }
    const bot = auth.state().bot;
    const key = `${bot.status}:${bot.account?.userId ?? ""}`;
    if (key !== lastBot) {
      const wasSignedIn = lastBot.startsWith("signed-in:");
      if (bot.status === "signed-out" || (bot.status === "signed-in" && !wasSignedIn)) setBotProblem(null);
      lastBot = key;
    }
    publish();
  }

  // ------------------------------------------------------------ sending

  interface Progress {
    kind: ChatMessageKind;
    parts: string[];
    next: number;
    ids: string[];
    replyTo: string | null;
  }

  async function post(
    slot: TwitchSlot,
    sender: TwitchAccount,
    broadcasterId: string,
    text: string,
    replyTo: string | null,
    kind: ChatMessageKind,
  ): Promise<string> {
    const flight: (typeof inFlight)[number] = { userId: sender.userId, text, kind, reply: replyTo !== null, until: null };
    inFlight.push(flight);
    try {
      try {
        return (await postChatMessage(helix, slot, { broadcasterId, senderId: sender.userId, text, replyTo })).messageId;
      } catch (err) {
        // Twitch answers 400 when the message being replied to is gone: send it as a plain message.
        if (!replyTo || !(err instanceof TwitchApiError) || err.code !== "request-failed" || err.status !== 400) throw err;
        log.info("the reply was not accepted, so it was sent as a plain message", { slot });
        return (await postChatMessage(helix, slot, { broadcasterId, senderId: sender.userId, text })).messageId;
      }
    } catch (err) {
      if (kind === "automatic" && err instanceof TwitchApiError && err.unsure) flight.until = now() + UNANSWERED_MS;
      throw err;
    } finally {
      if (flight.until === null) inFlight.splice(inFlight.indexOf(flight), 1);
    }
  }

  /** Sends the remaining parts from `slot`, in its lane. Throws on the first part that fails. */
  function sendParts(slot: TwitchSlot, broadcasterId: string, progress: Progress, signal?: AbortSignal): Promise<void> {
    if (!lanes) return Promise.reject(new SendCancelledError(CLOSING));
    return lanes[slot].submit(async (pace) => {
      while (progress.next < progress.parts.length) {
        await pace();
        const sender = slot === "bot" ? botAccount() : auth.state().broadcaster.status === "signed-in" ? auth.state().broadcaster.account : null;
        if (!sender) throw new TwitchApiError("not-signed-in", NOT_CONNECTED, { slot });
        const replyTo = progress.next === 0 ? progress.replyTo : null;
        const id = await post(slot, sender, broadcasterId, progress.parts[progress.next]!, replyTo, progress.kind);
        remember(id, progress.kind);
        progress.ids.push(id);
        progress.next++;
      }
    }, signal);
  }

  function failure(err: unknown, from: TwitchSlot | null, ids: string[]): ChatSendResult {
    const base = { ok: false as const, from, dropCode: null, messageIds: ids };
    if (err instanceof MessageDroppedError) {
      log.info("Twitch dropped a chat message", { slot: from, code: err.drop.code, detail: err.detail });
      return { ...base, code: "dropped", reason: err.message, dropCode: err.drop.code };
    }
    if (err instanceof QueueFullError) return { ...base, code: "busy", reason: err.message };
    if (err instanceof SendCancelledError) return { ...base, code: "cancelled", reason: err.message };
    if (err instanceof TwitchApiError) {
      log.warn("a chat message was not sent", { slot: err.slot, code: err.code, status: err.status, detail: err.detail });
      switch (err.code) {
        case "not-signed-in":
          return { ...base, code: "not-ready", reason: err.message };
        case "missing-permission":
          return { ...base, code: "not-ready", reason: err.message, ...(err.feature ? { feature: err.feature } : {}) };
        case "twitch-unavailable":
          return { ...base, code: "unavailable", reason: err.unsure ? MAYBE_POSTED : err.message };
        case "rate-limited":
          return { ...base, code: "busy", reason: err.message };
        default:
          if (err.status === 422) return { ...base, code: "invalid", reason: "The message is too long for Twitch chat." };
          if (err.status === 403) return { ...base, code: "refused", reason: `Twitch did not allow ${SLOT_WORDS[err.slot]} to send messages in this chat.` };
          return { ...base, code: "refused", reason: "Twitch did not accept the message." };
      }
    }
    log.error("sending a chat message failed unexpectedly", { error: err instanceof Error ? err.message : String(err) });
    return { ...base, code: "unavailable", reason: "ShowSteward could not send the message. Try again." };
  }

  async function deliver(parts: string[], broadcasterId: string, request: ChatSendRequest): Promise<ChatSendResult> {
    const { kind, signal } = request;
    const progress: Progress = { kind, parts, next: 0, ids: [], replyTo: request.replyTo ?? null };
    const first: TwitchSlot = kind === "automatic" && request.as !== "streamer" && usableBot() ? "bot" : "broadcaster";
    const sending = sendParts(first, broadcasterId, progress, signal);
    publish();
    try {
      await sending;
      if (first === "bot" && botProblem) setBotProblem(null);
      return { ok: true, from: first, messageIds: progress.ids, fellBack: false };
    } catch (err) {
      if (first !== "bot" || !botCanFallBack(err)) return failure(err, first, progress.ids);
      const bot = botAccount();
      const why = botProblemWords(err);
      log.warn("the bot account could not send, so the streamer's account is sending instead", {
        code: err instanceof TwitchApiError ? err.code : err instanceof MessageDroppedError ? err.drop.code : "unknown",
      });
      setBotProblem({
        userId: bot?.userId ?? auth.state().bot.account?.userId ?? "",
        until: now() + BOT_RETRY_MS,
        why,
        drop: err instanceof MessageDroppedError ? err.drop.code : null,
      });
      publish();
      if (!broadcasterReady()) return failure(new TwitchApiError("not-signed-in", NOT_CONNECTED, { slot: "broadcaster" }), "broadcaster", progress.ids);
      try {
        await sendParts("broadcaster", broadcasterId, progress, signal);
        return { ok: true, from: "broadcaster", messageIds: progress.ids, fellBack: true };
      } catch (again) {
        return failure(again, "broadcaster", progress.ids);
      }
    } finally {
      publish();
    }
  }

  const userOf = (account: TwitchAccount | null): ChatLogUser | null =>
    account ? { id: account.userId, login: account.login, displayName: account.displayName, roles: ["broadcaster"] } : null;

  /**
   * D-47: while rehearsing, the message goes nowhere. It is in the log, marked, and listed. What the
   * streamer types comes back as a chat message, so a command typed runs as it would from Twitch.
   */
  function rehearse(parts: string[], request: ChatSendRequest): ChatSendResult {
    const typed = request.kind === "typed";
    const from: TwitchSlot = !typed && request.as !== "streamer" && usableBot() ? "bot" : "broadcaster";
    const ids = parts.map(() => `rehearsal-${++serial}`);
    const at = now();
    deps.rehearsal?.notSent(`a chat message: "${parts.join(" ").slice(0, 200)}"`);
    if (!typed) {
      const account = from === "bot" ? botAccount() : channel();
      const user = account ? { ...userOf(account)!, roles: from === "bot" ? [] : (["broadcaster"] as ChatLogUser["roles"]) } : null;
      for (const part of parts) chatLog.addRehearsal(`rehearsal:${++serial}`, part, user, at);
      return { ok: true, from, messageIds: ids, fellBack: false };
    }
    const me = channel();
    const user = me
      ? { id: me.userId, login: me.login, displayName: me.displayName, roles: ["broadcaster" as const] }
      : { id: "rehearsal-you", login: "you", displayName: "You", roles: ["broadcaster" as const] };
    // After the log has the line under these ids (finish), so the message joins it rather than being a second one.
    queueMicrotask(() => {
      parts.forEach((text, i) => {
        const result = deps.bus.publish(
          { type: "chat.message", source: "rehearsal", payload: { messageId: ids[i]!, user, text, fromShowSteward: false } },
          { rehearsal: true },
        );
        if (!result.ok) log.warn("a message typed while rehearsing was not passed on", { reason: result.error });
      });
    });
    return { ok: true, from, messageIds: ids, fellBack: false };
  }

  return {
    start() {
      if (lanes) return;
      // Not the time of day: with the PC's clock put back an hour, nothing would be sent for an hour.
      const steady = steadyNow(clock);
      lanes = { broadcaster: createLane(SEND_LIMITS.broadcaster, schedule, steady), bot: createLane(SEND_LIMITS.bot, schedule, steady) };
      // Started again while the bot is set aside: wait for the end of that time again.
      if (botProblem) setBotProblem(botProblem.until > now() ? botProblem : null);
      unsubscribers = [
        deps.bus.subscribe((event, meta) => chatLog.receive(event, meta.test, meta.rehearsal === true), {
          types: ["chat.message", ...Object.values(CHAT_DELETION_EVENTS), ...CHAT_LINE_EVENT_TYPES],
        }),
        // The bot's own message read from chat with a moderator's or VIP's badge (sent from another program, or a late one).
        deps.bus.subscribe(
          (event, meta) => {
            if (meta.test || meta.rehearsal === true || !botProblem) return;
            const user = (event.payload as { user?: { id?: unknown; roles?: unknown } }).user;
            const roles: unknown[] = Array.isArray(user?.roles) ? user.roles : [];
            if (user?.id === botProblem.userId && (roles.includes("moderator") || roles.includes("vip"))) {
              clearBotProblem("its chat message shows it is a moderator or VIP");
            }
          },
          { types: ["chat.message"] },
        ),
        auth.subscribe(followAuth),
      ];
      followAuth();
    },

    stop() {
      for (const unsubscribe of unsubscribers.splice(0)) unsubscribe();
      if (lanes) for (const lane of Object.values(lanes)) lane.close(CLOSING);
      lanes = null;
      cancelBotWait?.();
      cancelBotWait = null;
      publish();
    },

    async send(request) {
      const typed = request.kind === "typed";
      const key = typed ? `local:${++serial}` : null;
      const finish = (result: ChatSendResult, rehearsed = false): ChatSendResult => {
        if (key) {
          if (rehearsed) chatLog.typedRehearsal(key, result.messageIds);
          else if (result.ok) chatLog.typedSent(key, result.messageIds);
          else chatLog.typedFailed(key, result.reason, result.messageIds);
        }
        return result;
      };
      const split = partsOf(request);
      if (key) chatLog.addTyped(key, tidyChatText(request.text), split.ok ? split.parts : [], userOf(channel()), now());
      if (!split.ok) return finish({ ok: false, code: "invalid", reason: split.reason, from: null, dropCode: null, messageIds: [] });
      const refusal = typed ? null : chatCommandRefusal(split.parts);
      if (refusal) return finish({ ok: false, code: "invalid", reason: refusal, from: null, dropCode: null, messageIds: [] });
      // Before the checks for a connection: a rehearsal needs none. What the streamer types is judged now.
      const pretend = (typed ? undefined : request.rehearsal) ?? deps.rehearsal?.active() === true;
      if (pretend) return finish(rehearse(split.parts, request), true);
      if (!lanes) return finish({ ok: false, code: "not-ready", reason: NOT_RUNNING, from: null, dropCode: null, messageIds: [] });
      const target = channel();
      if (!target) return finish({ ok: false, code: "not-ready", reason: NOT_CONNECTED, from: null, dropCode: null, messageIds: [] });
      return finish(await deliver(split.parts, target.userId, request));
    },

    preview(text, kind, typedAs) {
      const split = partsOf({ text, kind, ...(typedAs === undefined ? {} : { typed: typedAs }) });
      if (!split.ok) return split;
      const refusal = kind === "automatic" ? chatCommandRefusal(split.parts) : null;
      if (refusal) return { ok: false, reason: refusal };
      const from: TwitchSlot | null = kind === "automatic" && usableBot() ? "bot" : broadcasterReady() ? "broadcaster" : null;
      return { ok: true, parts: split.parts, from };
    },

    showTest(parts, from) {
      const account = from === "bot" ? botAccount() : channel();
      const user: ChatLogUser | null = account
        ? { id: account.userId, login: account.login, displayName: account.displayName, roles: from === "bot" ? [] : ["broadcaster"] }
        : null;
      for (const part of parts) chatLog.addTest(`test:${++serial}`, part, user, now());
    },

    isOwnMessage,
    state,
    retryBot() {
      clearBotProblem("the streamer asked");
      return state();
    },
    moderatorAdded(userId) {
      if (botProblem?.userId === userId) clearBotProblem("Twitch says it is now a moderator");
    },
    modesChanged(modes) {
      const stillOn = modeCheck(botProblem?.drop ?? null);
      if (modes && stillOn && !stillOn(modes)) clearBotProblem("the chat mode that stopped it is off");
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    log: { state: () => chatLog.state(), subscribe: (listener) => chatLog.subscribe(listener) },
    held: {
      addHeld: (message) => chatLog.addHeld(message),
      updateHeld: (messageId, change) => chatLog.updateHeld(messageId, change),
      heldEntry: (messageId) => chatLog.heldEntry(messageId),
    },
    caught: {
      addCaught: (message) => chatLog.addCaught(message),
      updateCaught: (caught) => chatLog.updateCaught(caught),
      linkAllowed: (messageId, by) => chatLog.linkAllowed(messageId, by),
      forgetCaught: (before) => chatLog.forgetCaught(before),
      allowedByHand: (messageId, userId, text) => chatLog.allowedByHand(messageId, userId, text),
    },
    lines: {
      addOther: (message) => chatLog.addOther(message),
      addNotice: (key, text, at) => chatLog.addNotice(key, text, at),
      pretendEntry: (messageId) => chatLog.pretendEntry(messageId),
      removePretend: (target) => chatLog.removePretend(target),
    },

    health() {
      if (!lanes) return { state: "off", off: "switched-off", reason: "Chat sending is off." };
      const s = state();
      if (channel() === null) return { state: "off", off: "not-set-up", reason: "Not connected to Twitch, so ShowSteward cannot send chat messages." };
      if (s.notice) return { state: "degraded", reason: s.notice };
      if (!s.canSendTyped) return { state: "degraded", reason: s.reason ?? NO_PERMISSION };
      const bot = s.automaticFrom === "bot" ? botAccount() : null;
      return {
        state: "ok",
        reason: bot ? `Automatic chat messages are sent from your bot account, ${bot.displayName}.` : "Automatic chat messages are sent from your own account.",
      };
    },
  };
}
