/**
 * AutoMod's held messages (mock-up D-29, decision record 38): a message Twitch's AutoMod holds back
 * appears in the chat panel where it would have been, dimmed, with Allow and Deny. Only the
 * streamer sees it there (and their mods, in their own apps); it never reaches the overlay, which
 * only gets chat.message events.
 *
 * Twitch's side, checked 2026-12-18:
 * - EventSub automod.message.hold, version 2 (https://dev.twitch.tv/docs/eventsub/eventsub-subscription-types#automodmessagehold-v2):
 *   condition broadcaster_user_id and moderator_user_id, scope moderator:manage:automod. `reason`
 *   is "automod" (with `automod.category`) or "blocked_term" (with `blocked_term.terms_found`, each
 *   with its boundary in the message and the channel that owns the term).
 * - EventSub automod.message.update, version 2: the same, plus the moderator who answered and
 *   `status`. Only Approved and Denied are acted on here.
 * - Manage Held AutoMod Messages, POST /helix/moderation/automod/message
 *   (https://dev.twitch.tv/docs/api/reference/moderation#manage-held-automod-messages): body
 *   {user_id (the moderator), msg_id, action "ALLOW" | "DENY"}, 204 when done. A 400 or 404 means
 *   the message is no longer held.
 * - Twitch does not document how long it holds a message, and sends nothing when one expires, so
 *   a held line stays until someone answers (the chat log keeps it however much chat follows). It
 *   says the message ran out only when Twitch refuses an answer as too late.
 *
 * Answers from other moderators (on Twitch or in their own app) arrive as automod.message.update;
 * the line follows whichever answer came first.
 */
import { automodCategoryWords, type AutomodAnswerParams, type AutomodAnswerResult, type ChatHeld, type ChatHeldReason } from "@showsteward/protocol";
import type { Chat, ChatLogUser } from "../chat/index.js";
import type { EventSub, SubscriptionDeclaration, TwitchNotification } from "../eventsub/index.js";
import { TwitchApiError, type HelixClient } from "../helix/index.js";
import type { Clock, Logger } from "../ports/index.js";
import type { TwitchAuth } from "../twitch-auth/index.js";

const moderatorCondition = (id: string): Record<string, string> => ({ broadcaster_user_id: id, moderator_user_id: id });

/** The two AutoMod events, both needing the "automod" feature (moderator:manage:automod). */
export const AUTOMOD_SUBSCRIPTIONS: readonly SubscriptionDeclaration[] = [
  { type: "automod.message.hold", version: "2", condition: moderatorCondition, feature: "automod" },
  { type: "automod.message.update", version: "2", condition: moderatorCondition, feature: "automod" },
];

const NOT_SIGNED_IN = "Connect Twitch first: there is no channel signed in.";

export interface AutomodDeps {
  helix: Pick<HelixClient, "request">;
  auth: Pick<TwitchAuth, "state">;
  eventSub: Pick<EventSub, "declare" | "onNotification">;
  chat: Pick<Chat, "held">;
  clock: Clock;
  logger: Logger;
}

export interface Automod {
  /** Declares the two events and follows them. Calling it again does nothing. */
  start(): void;
  stop(): void;
  /** Allow or Deny one held message. Never throws: the result says what happened. */
  answer(params: AutomodAnswerParams): Promise<AutomodAnswerResult>;
}

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Why it was held, from a hold or update event (version 2). */
export function heldReasonOf(event: Obj, channelId: string | null): ChatHeldReason {
  const text = isObj(event.message) ? str(event.message.text) : "";
  if (event.reason === "blocked_term") {
    const found = isObj(event.blocked_term) && Array.isArray(event.blocked_term.terms_found) ? event.blocked_term.terms_found : [];
    const first = found.find(isObj);
    const boundary = first && isObj(first.boundary) ? first.boundary : null;
    const start = typeof boundary?.start_pos === "number" ? boundary.start_pos : -1;
    const end = typeof boundary?.end_pos === "number" ? boundary.end_pos : -1;
    // Twitch's positions count characters from 0, both ends included.
    const chars = Array.from(text);
    const term =
      start >= 0 && end >= start && end < chars.length
        ? chars
            .slice(start, end + 1)
            .join("")
            .trim()
            .slice(0, 500) || null
        : null;
    const ownerId = first ? str(first.owner_broadcaster_user_id) : "";
    const own = ownerId === "" || ownerId === channelId;
    const owner = own ? null : (str(first?.owner_broadcaster_user_name) || str(first?.owner_broadcaster_user_login)).slice(0, 64) || null;
    return { kind: "blocked-term", term, own, owner };
  }
  const category = isObj(event.automod) ? str(event.automod.category) : "";
  return { kind: "automod", category: automodCategoryWords(category).slice(0, 80) };
}

/** The viewer who wrote a held message. Their roles are not in the event: a held message is never from a mod. */
function senderOf(event: Obj): ChatLogUser | null {
  const id = str(event.user_id);
  if (!id) return null;
  const login = str(event.user_login).slice(0, 64);
  return { id: id.slice(0, 64), login, displayName: (str(event.user_name) || login).slice(0, 64), roles: [] };
}

/** Plain words for an answer Twitch refused. `late` when the message is no longer held. */
export function answerProblem(err: unknown, action: "allow" | "deny"): { reason: string; late: boolean; feature: "automod" | null } {
  const verb = action === "allow" ? "allow" : "deny";
  if (!(err instanceof TwitchApiError)) return { reason: `Couldn't ${verb} it: Twitch did not answer.`, late: false, feature: null };
  switch (err.code) {
    case "not-signed-in":
      return { reason: NOT_SIGNED_IN, late: false, feature: null };
    case "missing-permission":
      return {
        reason: `Couldn't ${verb} it: ShowSteward does not have Twitch's permission to manage held messages yet. Choose Allow on Twitch, then try again.`,
        late: false,
        feature: "automod",
      };
    case "rate-limited":
      return { reason: `Couldn't ${verb} it: Twitch asked ShowSteward to slow down. Try again in a moment.`, late: false, feature: null };
    case "twitch-unavailable":
      return { reason: `Couldn't ${verb} it: Twitch could not be reached. Try again.`, late: false, feature: null };
    case "request-failed":
      break;
  }
  if (err.status === 400 || err.status === 404) return { reason: `Couldn't ${verb} it: Twitch had already dropped it.`, late: true, feature: null };
  if (err.status === 403) return { reason: `Couldn't ${verb} it: Twitch says your account may not do that in this channel.`, late: false, feature: null };
  return { reason: `Couldn't ${verb} it: Twitch would not do that.`, late: false, feature: null };
}

export function createAutomod(deps: AutomodDeps): Automod {
  const { helix, chat } = deps;
  const log = deps.logger.child("automod");
  const cleanups: (() => void)[] = [];
  let started = false;

  function channel(): { id: string; name: string } | null {
    const s = deps.auth.state();
    const b = s.broadcaster;
    return s.available && b.status === "signed-in" && b.account ? { id: b.account.userId, name: b.account.displayName || b.account.login } : null;
  }

  function onHold(event: Obj): void {
    const messageId = str(event.message_id);
    if (!messageId) return;
    const me = channel();
    const text = isObj(event.message) ? str(event.message.text) : "";
    const heldAt = Date.parse(str(event.held_at));
    const held: ChatHeld = {
      state: "held",
      reason: heldReasonOf(event, me?.id ?? null),
      by: null,
      byYou: false,
      answering: null,
      tried: null,
      failure: null,
    };
    chat.held.addHeld({
      messageId: messageId.slice(0, 64),
      user: senderOf(event),
      text: text.slice(0, 1500),
      at: Number.isFinite(heldAt) ? heldAt : deps.clock.now().getTime(),
      held,
    });
  }

  function onUpdate(event: Obj): void {
    const messageId = str(event.message_id);
    const status = str(event.status).toLowerCase();
    if (!messageId || (status !== "approved" && status !== "denied")) return;
    const me = channel();
    const byYou = me !== null && str(event.moderator_user_id) === me.id;
    const by = (str(event.moderator_user_name) || str(event.moderator_user_login)).slice(0, 64) || null;
    const change: Partial<ChatHeld> = { state: status === "approved" ? "allowed" : "denied", by, byYou, answering: null, failure: null };
    // A hold ShowSteward missed (it started after it, say) still gets its line, then the answer.
    if (!chat.held.heldEntry(messageId)) onHold(event);
    chat.held.updateHeld(messageId, change);
  }

  function onNotification(n: TwitchNotification): void {
    if (n.version !== "2") return;
    const me = channel();
    if (me && typeof n.event.broadcaster_user_id === "string" && n.event.broadcaster_user_id !== me.id) return;
    try {
      if (n.type === "automod.message.hold") onHold(n.event);
      else if (n.type === "automod.message.update") onUpdate(n.event);
    } catch (err) {
      log.warn("an AutoMod event could not be shown", { type: n.type, error: err instanceof Error ? err.message : String(err) });
    }
  }

  return {
    start() {
      if (started) return;
      started = true;
      for (const declaration of AUTOMOD_SUBSCRIPTIONS) cleanups.push(deps.eventSub.declare(declaration));
      cleanups.push(deps.eventSub.onNotification(onNotification));
    },

    stop() {
      started = false;
      for (const cleanup of cleanups.splice(0)) cleanup();
    },

    async answer({ messageId, action }) {
      const me = channel();
      if (!me) return { ok: false, reason: NOT_SIGNED_IN, feature: null };
      const entry = chat.held.heldEntry(messageId);
      // Held in a channel signed in before this one, or pushed out of the panel by newer held lines.
      if (!entry?.held) return { ok: false, reason: "That message is no longer in the chat panel.", feature: null };
      const who = entry.user?.displayName || entry.user?.login || "the viewer";
      if (entry.held.state !== "held") {
        const state = entry.held.state;
        const already = state === "allowed" ? "allowed" : state === "denied" ? "denied" : "no longer held";
        return { ok: false, reason: `That message was already ${already}.`, feature: null };
      }
      chat.held.updateHeld(messageId, { answering: action, failure: null });
      try {
        await helix.request("broadcaster", {
          method: "POST",
          path: "moderation/automod/message",
          body: { user_id: me.id, msg_id: messageId, action: action === "allow" ? "ALLOW" : "DENY" },
          feature: "automod",
        });
      } catch (err) {
        const problem = answerProblem(err, action);
        if (problem.late) chat.held.updateHeld(messageId, { state: "expired", tried: action, answering: null, failure: null });
        else chat.held.updateHeld(messageId, { answering: null, failure: problem.reason });
        if (!problem.late && problem.feature === null) log.warn("an AutoMod answer was refused", { action, error: err });
        const reason = problem.late
          ? `Twitch had already let ${who}'s message go, so it couldn't be ${action === "allow" ? "allowed" : "denied"}.`
          : problem.reason;
        return { ok: false, reason, feature: problem.feature };
      }
      // Twitch also sends automod.message.update for this answer; the line changes now, without waiting for it.
      chat.held.updateHeld(messageId, { state: action === "allow" ? "allowed" : "denied", by: me.name, byYou: true, answering: null, failure: null });
      log.info("answered a held message", { action });
      return { ok: true, done: action === "allow" ? "Allowed. It is in chat now." : "Denied. Nobody else saw it." };
    },
  };
}
