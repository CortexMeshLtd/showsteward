/**
 * Moderating chat from the chat panel (screens D-06 to D-10): delete a message, clear chat,
 * timeout, ban, unban, warn, shoutout, VIP, moderator, announcements and the chat modes; the
 * chatters list; and a viewer's details. Everything goes through Twitch's Helix API with the
 * channel account's sign-in (the streamer is the moderator), never the bot's.
 *
 * Endpoints, scopes and limits are Twitch's (checked 2026-12-18):
 * - https://dev.twitch.tv/docs/api/reference/moderation: Delete Chat Messages (a message from the
 *   last 6 hours, not the broadcaster's or another moderator's; no message_id clears chat), Ban
 *   User (duration 1 to 1,209,600 seconds makes a timeout; reason at most 500 characters), Unban
 *   User (also ends a timeout), Warn Chat User (reason required), Add/Remove Channel Moderator
 *   (10 in 10 seconds), Get Moderators, Get Banned Users. All with moderator:manage:*: the
 *   "moderation" feature; the moderators ones with channel:manage:moderators: the "vips" feature.
 * - https://dev.twitch.tv/docs/api/reference/channels: Add/Remove Channel VIP (10 in 10 seconds;
 *   409 when there are no VIP places left; 422 for a moderator or an existing VIP), Get VIPs
 *   (channel:manage:vips: the "vips" feature),
 *   Get Channel Followers (moderator:read:followers: the "alerts" feature).
 * - https://dev.twitch.tv/docs/api/reference/chat: Send Chat Announcement ("One announcement may
 *   be sent every 2 seconds"), Send a Shoutout (moderator:manage:shoutouts: "shoutouts"), Get and
 *   Update Chat Settings (slow 3 to 120 seconds, followers 0 to 129,600 minutes), Get Chatters
 *   (moderator:read:chatters: "chatters"; up to 1,000 a page; "a delay between when users join and
 *   leave a chat and when the list is updated").
 * - https://dev.twitch.tv/docs/api/reference/subscriptions: Get Broadcaster Subscriptions with
 *   user_id (channel:read:subscriptions: "alerts").
 * - https://dev.twitch.tv/docs/api/reference/users: Get Users (created_at, description).
 * - https://dev.twitch.tv/docs/eventsub/reference/chat#channel-chat-settings-update: version 1,
 *   condition broadcaster_user_id and user_id, user:read:chat ("chat-read"); each notification
 *   carries every mode's current value.
 *
 * Nothing here throws to a window: every result says plainly what happened or why not.
 */
import type {
  ChatChattersResult,
  ChatModerateParams,
  ChatModerateResult,
  ChatModes,
  ChatSettingsState,
  ChatUserDetails,
  ChatUserResult,
  ChatUserTarget,
  Chatter,
  TwitchFeature,
} from "@showsteward/protocol";
import { MAX_CHATTERS_LISTED } from "@showsteward/protocol";
import type { EventSub, SubscriptionDeclaration, TwitchNotification } from "../eventsub/index.js";
import { TwitchApiError, UNSURE_MESSAGE, type HelixClient, type HelixRequest } from "../helix/index.js";
import { steadyNow, type Clock, type Logger } from "../ports/index.js";
import type { TwitchAuth } from "../twitch-auth/index.js";
import { shoutoutProblem } from "../twitch-actions/index.js";

/** Followed for the slow-mode chip and the chat modes menu. Needs user:read:chat, which reading chat already has. */
export const CHAT_SETTINGS_SUBSCRIPTION: SubscriptionDeclaration = {
  type: "channel.chat_settings.update",
  version: "1",
  condition: (id) => ({ broadcaster_user_id: id, user_id: id }),
  feature: "chat-read",
};

/** Pages of Get Chatters asked for at most (1,000 each). */
const CHATTER_PAGE = 1000;
const MAX_CHATTER_PAGES = Math.ceil(MAX_CHATTERS_LISTED / CHATTER_PAGE);
/** Counts made within this long of each other share a read. Under the minute that is the least between two payments of points. */
export const COUNT_TOGETHER_MS = 45_000;
/** One page of Helix Get Chatters. */
type ChattersPage = {
  data?: { user_id?: unknown; user_login?: unknown; user_name?: unknown }[];
  pagination?: { cursor?: string };
  total?: unknown;
};

const NOT_SIGNED_IN = "Connect Twitch first: there is no channel signed in.";

export interface ModerationDeps {
  helix: Pick<HelixClient, "request">;
  /** D-06 on test and rehearsal lines: what is acted out instead of sent to Twitch (the chat module's lines). Without it, nothing is. */
  pretend?: Parameters<typeof pretendModeration>[1];
  auth: Pick<TwitchAuth, "state" | "subscribe">;
  eventSub: Pick<EventSub, "declare" | "onNotification" | "state" | "subscribe">;
  clock: Clock;
  logger: Logger;
}

export interface Moderation {
  /** Declares the chat settings event, follows sign-in and the event connection. Calling it again does nothing. */
  start(): void;
  stop(): void;
  /** `background`: ShowSteward's own doing, which leaves room in Twitch's allowance for what a person presses. */
  moderate(params: ChatModerateParams, options?: { background?: boolean }): Promise<ChatModerateResult>;
  /** The chat modes as last known. Asks Twitch again when they are not known. */
  settings(): ChatSettingsState;
  subscribeSettings(listener: (state: ChatSettingsState) => void): () => void;
  chatters(): Promise<ChatChattersResult>;
  /**
   * Who is in chat for the counts made every few minutes, watch time and viewer points: asked at about the same moment,
   * they are given one read of the list, so the two count the same people (PERF-06). What a person asks for is `chatters`.
   */
  chattersToCount(): Promise<ChatChattersResult>;
  user(target: ChatUserTarget): Promise<ChatUserResult>;
}

interface HelixUser {
  id?: unknown;
  login?: unknown;
  display_name?: unknown;
  description?: unknown;
  created_at?: unknown;
  broadcaster_type?: unknown;
}

interface Person {
  id: string;
  name: string;
}

/** Twitch's chat settings, from Helix (slow_mode_wait_time) or EventSub (slow_mode_wait_time_seconds). */
export function modesFrom(raw: Record<string, unknown>): ChatModes | null {
  const bool = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);
  const int = (...values: unknown[]): number | null => {
    for (const v of values) if (typeof v === "number" && Number.isInteger(v)) return v;
    return null;
  };
  const slow = bool(raw.slow_mode);
  const followers = bool(raw.follower_mode);
  const subscribers = bool(raw.subscriber_mode);
  const emotes = bool(raw.emote_mode);
  const unique = bool(raw.unique_chat_mode);
  if (slow === null || followers === null || subscribers === null || emotes === null || unique === null) return null;
  const wait = int(raw.slow_mode_wait_time, raw.slow_mode_wait_time_seconds);
  const minutes = int(raw.follower_mode_duration, raw.follower_mode_duration_minutes);
  return {
    slowSeconds: slow ? Math.min(120, Math.max(3, wait ?? 30)) : null,
    followersMinutes: followers ? Math.min(129_600, Math.max(0, minutes ?? 0)) : null,
    subscribersOnly: subscribers,
    emotesOnly: emotes,
    uniqueChat: unique,
  };
}

/** "10 seconds", "1 minute", "2 weeks": a duration in seconds in plain words. */
export function durationWords(seconds: number): string {
  const units: [number, string][] = [
    [7 * 86_400, "week"],
    [86_400, "day"],
    [3_600, "hour"],
    [60, "minute"],
    [1, "second"],
  ];
  for (const [size, name] of units) {
    if (seconds >= size && seconds % size === 0) {
      const n = seconds / size;
      return `${n} ${name}${n === 1 ? "" : "s"}`;
    }
  }
  const [size, name] = units.find(([size]) => seconds >= size) ?? [1, "second"];
  const n = Math.round(seconds / size);
  return `about ${n} ${name}${n === 1 ? "" : "s"}`;
}

/** What a change of chat modes did, for the toast. */
export function modesDone(change: Partial<ChatModes>): string {
  const parts: string[] = [];
  if (change.slowSeconds !== undefined) parts.push(change.slowSeconds === null ? "Slow mode off" : `Slow mode on: ${durationWords(change.slowSeconds)}`);
  if (change.followersMinutes !== undefined)
    parts.push(
      change.followersMinutes === null
        ? "Followers-only off"
        : change.followersMinutes === 0
          ? "Followers-only on"
          : `Followers-only on: followed for ${durationWords(change.followersMinutes * 60)}`,
    );
  if (change.subscribersOnly !== undefined) parts.push(`Subscribers-only ${change.subscribersOnly ? "on" : "off"}`);
  if (change.emotesOnly !== undefined) parts.push(`Emote-only ${change.emotesOnly ? "on" : "off"}`);
  if (change.uniqueChat !== undefined) parts.push(`Unique chat ${change.uniqueChat ? "on" : "off"}`);
  return parts.length === 0 ? "Chat modes unchanged" : parts.join(". ");
}

/** What an action on a viewer did, for the toast: "Timed out mossy_owl for 10 minutes". Shared by real and acted-out ones. */
export function moderationDone(params: ChatModerateParams, name: string): string {
  switch (params.action) {
    case "delete":
      return "Message deleted";
    case "clear":
      return "Chat cleared";
    case "timeout":
      return `Timed out ${name} for ${durationWords(params.seconds)}`;
    case "ban":
      return `Banned ${name}`;
    case "untimeout":
      return `Ended ${name}'s timeout`;
    case "unban":
      return `Unbanned ${name}`;
    case "warn":
      return `Warned ${name}`;
    case "shoutout":
      return `Shouted out ${name}`;
    case "vip":
      return params.on ? `${name} is now a VIP` : `${name} is no longer a VIP`;
    case "mod":
      return params.on ? `${name} is now a moderator` : `${name} is no longer a moderator`;
    case "announce":
      return "Announcement sent";
    case "modes":
      return modesDone(params.modes);
  }
}

/** Without the chat log: a pretend viewer is still never sent to Twitch, and a delete goes to Twitch as ever. */
const NO_PRETEND_LINES: Parameters<typeof pretendModeration>[1] = { pretendEntry: () => null, removePretend: () => 0 };

/** Twitch user ids are numbers. Test runs' and rehearsals' made-up viewers ("test-viewer-1", "rehearsal-3") are not. */
export const isPretendViewerId = (id: string): boolean => !/^\d+$/.test(id);

/**
 * D-06 on a test or rehearsal line (D-21, D-47): the action is acted out on ShowSteward's own lines and nothing is
 * sent to Twitch. A delete is pretend when the message is a pretend line; an action on a viewer when the viewer's id is
 * one no Twitch account has. Null for everything else, which goes to Twitch. The guard sits here, before any request.
 */
export function pretendModeration(
  params: ChatModerateParams,
  lines: {
    pretendEntry(messageId: string): { user: { displayName: string; login: string } | null } | null;
    removePretend(target: { messageId: string } | { userId: string }): number;
  },
): ChatModerateResult | null {
  let name = "";
  if (params.action === "delete") {
    const entry = lines.pretendEntry(params.messageId);
    if (!entry) return null;
    lines.removePretend({ messageId: params.messageId });
  } else if ("user" in params && "id" in params.user && isPretendViewerId(params.user.id)) {
    name = params.user.name || params.user.id;
    if (params.action === "timeout" || params.action === "ban") lines.removePretend({ userId: params.user.id });
  } else return null;
  return { ok: true, done: `${moderationDone(params, name)} (test)`, pretend: true };
}

/** The Helix body for a change of chat modes. A duration goes only with its mode switched on, as Twitch requires. */
export function settingsBody(change: Partial<ChatModes>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (change.slowSeconds !== undefined) {
    body.slow_mode = change.slowSeconds !== null;
    if (change.slowSeconds !== null) body.slow_mode_wait_time = change.slowSeconds;
  }
  if (change.followersMinutes !== undefined) {
    body.follower_mode = change.followersMinutes !== null;
    if (change.followersMinutes !== null) body.follower_mode_duration = change.followersMinutes;
  }
  if (change.subscribersOnly !== undefined) body.subscriber_mode = change.subscribersOnly;
  if (change.emotesOnly !== undefined) body.emote_mode = change.emotesOnly;
  if (change.uniqueChat !== undefined) body.unique_chat_mode = change.uniqueChat;
  return body;
}

const has = (detail: string, ...words: string[]): boolean => words.some((w) => detail.includes(w));

/**
 * Plain words for why Twitch refused a moderation action. `who` is the viewer's name, when the
 * action has one. The statuses and their meanings are the reference pages' (see the top).
 */
export function moderationProblem(err: unknown, params: ChatModerateParams, who: string): { reason: string; feature: TwitchFeature | null } {
  const plain = (reason: string): { reason: string; feature: null } => ({ reason, feature: null });
  if (!(err instanceof TwitchApiError)) return plain(err instanceof Error && err.message ? err.message : UNSURE_MESSAGE);
  switch (err.code) {
    case "not-signed-in":
      return plain(err.message || NOT_SIGNED_IN);
    case "missing-permission": {
      const feature = err.feature ?? featureFor(params);
      const what = feature === "shoutouts" ? "send shout-outs" : feature === "vips" ? "add and remove VIPs and moderators" : "moderate your chat";
      return { reason: `ShowSteward does not have Twitch's permission to ${what} yet. Choose Allow on Twitch, then try again.`, feature };
    }
    case "rate-limited":
      return plain(err.message);
    case "twitch-unavailable":
      return plain(err.unsure ? UNSURE_MESSAGE : "Twitch could not be reached, so nothing was changed. Try again.");
    case "request-failed":
      break;
  }
  if (params.action === "shoutout") return plain(shoutoutProblem(err, who));
  const detail = (err.detail ?? "").toLowerCase();
  const status = err.status;
  if (status === 403) return plain("Twitch says your account may not do that in your channel.");
  if (has(detail, "moderation standards", "failed review", "fails moderation")) return plain("Twitch did not accept those words. Try different ones.");
  switch (params.action) {
    case "delete":
      if (status === 404) return plain("That message has gone, or is more than 6 hours old: Twitch only deletes messages from the last 6 hours.");
      if (has(detail, "broadcaster")) return plain("Twitch does not let you delete your own messages this way.");
      if (has(detail, "moderator")) return plain("Twitch does not let you delete another moderator's message.");
      break;
    case "timeout":
    case "ban":
      if (status === 409) return plain(`Someone else is changing ${who}'s ban at this moment. Try again.`);
      if (status === 429) return plain("Twitch allows only so many bans and timeouts a minute. Try again in a minute.");
      if (has(detail, "already banned")) return plain(`${who} is already banned.`);
      if (has(detail, "may not be banned")) return plain(`Twitch does not allow ${who} to be banned.`);
      if (has(detail, "timeout", "time out")) return plain(`Twitch does not allow ${who} to be timed out.`);
      break;
    case "untimeout":
    case "unban":
      if (status === 409) return plain(`Someone else is changing ${who}'s ban at this moment. Try again.`);
      if (has(detail, "not banned")) return plain(params.action === "unban" ? `${who} is not banned.` : `${who} is not timed out.`);
      break;
    case "warn":
      if (status === 409) return plain(`${who} is being warned or is reading a warning at this moment. Try again shortly.`);
      if (has(detail, "may not be warned")) return plain(`Twitch does not allow ${who} to be warned.`);
      break;
    case "vip":
      if (status === 429) return plain("Twitch allows 10 VIP changes in 10 seconds. Try again in a moment.");
      if (status === 409) return plain("Your channel has no VIP places left. Remove a VIP first.");
      if (status === 422) {
        if (!params.on) return plain(`${who} is not a VIP.`);
        return plain(has(detail, "moderator") ? `${who} is a moderator. Remove them as a moderator first.` : `${who} is already a VIP.`);
      }
      if (has(detail, "banned")) return plain(`${who} is banned from your channel.`);
      break;
    case "mod":
      if (status === 429) return plain("Twitch allows 10 moderator changes in 10 seconds. Try again in a moment.");
      if (status === 422)
        return plain(has(detail, "vip") ? `${who} is a VIP. Remove their VIP first.` : "Your channel has as many moderators as Twitch allows.");
      if (has(detail, "already")) return plain(`${who} is already a moderator.`);
      if (has(detail, "not a moderator")) return plain(`${who} is not a moderator.`);
      if (has(detail, "banned")) return plain(`${who} is banned from your channel.`);
      if (has(detail, "block")) return plain(`Twitch will not do that: one of you has blocked the other.`);
      break;
    case "announce":
      if (status === 429) return plain("Twitch allows one announcement every 2 seconds. Try again in a moment.");
      break;
    case "modes":
      break;
    case "clear":
      break;
  }
  if (status === 404) return plain(`Twitch could not find ${who || "that"}.`);
  return plain(err.detail ? `Twitch would not do that: ${err.detail}` : "Twitch would not do that.");
}

/** The permission an action needs, named so the window can offer "Allow on Twitch". */
export function featureFor(params: Pick<ChatModerateParams, "action">): TwitchFeature {
  if (params.action === "shoutout") return "shoutouts";
  // S-03's own row, "VIPs and moderators".
  return params.action === "vip" || params.action === "mod" ? "vips" : "moderation";
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const timeOf = (v: unknown): number | null => {
  const ms = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(ms) ? ms : null;
};

export function createModeration(deps: ModerationDeps): Moderation {
  const { helix, auth, eventSub } = deps;
  const log = deps.logger.child("moderation");
  const listeners = new Set<(state: ChatSettingsState) => void>();
  const cleanups: (() => void)[] = [];
  let started = false;
  let channel: string | null = null;
  let state: ChatSettingsState = { modes: null, reason: "Connect Twitch to see your chat modes." };
  let asking: Promise<void> | null = null;
  let generation = 0;

  function signedIn(): string | null {
    const s = auth.state();
    const b = s.broadcaster;
    return s.available && b.status === "signed-in" && b.account ? b.account.userId : null;
  }

  function setState(next: ChatSettingsState): void {
    if (JSON.stringify(next) === JSON.stringify(state)) return;
    state = next;
    for (const listener of [...listeners]) {
      try {
        listener({ ...state });
      } catch (err) {
        log.error("a chat settings listener failed", { error: err });
      }
    }
  }

  function askSettings(): void {
    const id = channel;
    if (!started || id === null || asking) return;
    const gen = generation;
    if (state.modes === null) setState({ modes: null, reason: "Asking Twitch which chat modes are on…" });
    asking = helix
      .request<{ data?: Record<string, unknown>[] } | null>("broadcaster", { path: "chat/settings", query: { broadcaster_id: id } })
      .then(
        ({ body }) => {
          if (gen !== generation) return;
          const modes = body?.data?.[0] ? modesFrom(body.data[0]) : null;
          if (modes) setState({ modes, reason: null });
          else if (state.modes === null) setState({ modes: null, reason: "Twitch did not say which chat modes are on." });
        },
        (err: unknown) => {
          if (gen !== generation) return;
          log.warn("could not ask Twitch for the chat modes", { error: err });
          if (state.modes === null)
            setState({ modes: null, reason: "Twitch did not say which chat modes are on. ShowSteward asks again when you open Chat modes." });
        },
      )
      .finally(() => {
        asking = null;
      });
  }

  function onAuth(): void {
    const next = signedIn();
    if (next === channel) return;
    channel = next;
    generation++;
    asking = null;
    if (next === null) setState({ modes: null, reason: "Connect Twitch to see your chat modes." });
    else {
      setState({ modes: null, reason: "Asking Twitch which chat modes are on…" });
      askSettings();
    }
  }

  function onNotification(n: TwitchNotification): void {
    if (n.type !== CHAT_SETTINGS_SUBSCRIPTION.type || n.version !== "1" || channel === null) return;
    if (typeof n.event.broadcaster_user_id === "string" && n.event.broadcaster_user_id !== channel) return;
    const modes = modesFrom(n.event);
    if (modes) setState({ modes, reason: null });
  }

  // ---------- people ----------

  async function lookUp(query: { id: string } | { login: string }): Promise<HelixUser | null> {
    const { body } = await helix.request<{ data?: HelixUser[] } | null>("broadcaster", { path: "users", query });
    const user = body?.data?.[0];
    return user && typeof user.id === "string" ? user : null;
  }

  async function person(target: ChatUserTarget): Promise<Person> {
    if ("id" in target) return { id: target.id, name: target.name || target.id };
    const login = target.login.replace(/^@/, "").toLowerCase();
    const user = await lookUp({ login });
    if (!user) throw new Error(`There is no Twitch account called ${login}.`);
    return { id: str(user.id), name: str(user.display_name) || login };
  }

  // ---------- actions ----------

  async function act(params: ChatModerateParams, me: string, who: Person | null, background: boolean): Promise<string> {
    const send = (request: HelixRequest): Promise<unknown> =>
      helix.request("broadcaster", { feature: featureFor(params), ...request, ...(background ? { background } : {}) });
    const mod = { broadcaster_id: me, moderator_id: me };
    const name = who?.name ?? "";
    const id = who?.id ?? "";
    switch (params.action) {
      case "delete":
        await send({ method: "DELETE", path: "moderation/chat", query: { ...mod, message_id: params.messageId } });
        return moderationDone(params, name);
      case "clear":
        await send({ method: "DELETE", path: "moderation/chat", query: mod });
        return moderationDone(params, name);
      case "timeout": {
        const data: Record<string, unknown> = { user_id: id, duration: params.seconds };
        if (params.reason?.trim()) data.reason = params.reason.trim();
        await send({ method: "POST", path: "moderation/bans", query: mod, body: { data } });
        return moderationDone(params, name);
      }
      case "ban": {
        const data: Record<string, unknown> = { user_id: id };
        if (params.reason?.trim()) data.reason = params.reason.trim();
        await send({ method: "POST", path: "moderation/bans", query: mod, body: { data } });
        return moderationDone(params, name);
      }
      case "untimeout": {
        // X-07's Undo, and End timeout: Twitch's Unban User also lifts a ban, so first check it is still a timeout (lesson 98).
        const { body } = await helix.request<{ data?: { expires_at?: unknown }[] } | null>("broadcaster", {
          path: "moderation/banned",
          query: { broadcaster_id: me, user_id: id },
          feature: "moderation",
        });
        if (!Array.isArray(body?.data)) throw new Error(`Twitch did not say whether ${name} is still timed out, so nothing was changed. Try again.`);
        const row = body.data[0];
        if (!row) throw new Error(`${name} is not timed out any more.`);
        if (timeOf(row.expires_at) === null) throw new Error(`${name} has been banned since, so the ban stays. Use Unban on their card to lift it.`);
        await send({ method: "DELETE", path: "moderation/bans", query: { ...mod, user_id: id } });
        return moderationDone(params, name);
      }
      case "unban":
        await send({ method: "DELETE", path: "moderation/bans", query: { ...mod, user_id: id } });
        return moderationDone(params, name);
      case "warn":
        await send({ method: "POST", path: "moderation/warnings", query: mod, body: { data: { user_id: id, reason: params.reason.trim() } } });
        return moderationDone(params, name);
      case "shoutout":
        await send({ method: "POST", path: "chat/shoutouts", query: { from_broadcaster_id: me, to_broadcaster_id: id, moderator_id: me } });
        return moderationDone(params, name);
      case "vip":
        await send({ method: params.on ? "POST" : "DELETE", path: "channels/vips", query: { broadcaster_id: me, user_id: id } });
        return moderationDone(params, name);
      case "mod":
        await send({ method: params.on ? "POST" : "DELETE", path: "moderation/moderators", query: { broadcaster_id: me, user_id: id } });
        return moderationDone(params, name);
      case "announce": {
        const body: Record<string, unknown> = { message: params.message.trim() };
        if (params.colour) body.color = params.colour;
        await send({ method: "POST", path: "chat/announcements", query: mod, body });
        return moderationDone(params, name);
      }
      case "modes": {
        const response = (await send({ method: "PATCH", path: "chat/settings", query: mod, body: settingsBody(params.modes) })) as {
          body?: { data?: Record<string, unknown>[] } | null;
        };
        const modes = response?.body?.data?.[0] ? modesFrom(response.body.data[0]) : null;
        if (modes) setState({ modes, reason: null });
        return modesDone(params.modes);
      }
    }
  }

  async function chatters(): Promise<ChatChattersResult> {
    const me = signedIn();
    if (!me) return { ok: false, reason: NOT_SIGNED_IN, feature: null };
    const chatters: Chatter[] = [];
    // Read page by page, the list can move while it is read, so one viewer may be on two pages: listed once (VIEW5-2),
    // or watch time and viewer points would count them twice.
    const listed = new Set<string>();
    let total = 0;
    // Twitch counts the streamer among the chatters; ShowSteward lists and counts only the others.
    let selfSeen = false;
    let after: string | undefined;
    try {
      for (let page = 0; page < MAX_CHATTER_PAGES; page++) {
        const { body }: { body: ChattersPage | null } = await helix.request<ChattersPage | null>("broadcaster", {
          path: "chat/chatters",
          query: { broadcaster_id: me, moderator_id: me, first: CHATTER_PAGE, after },
          feature: "chatters",
        });
        if (typeof body?.total === "number") total = body.total;
        for (const row of body?.data ?? []) {
          if (typeof row.user_id !== "string") continue;
          if (row.user_id === me) {
            selfSeen = true;
            continue;
          }
          if (listed.has(row.user_id)) continue;
          listed.add(row.user_id);
          chatters.push({ id: row.user_id, login: str(row.user_login).slice(0, 64), displayName: (str(row.user_name) || str(row.user_login)).slice(0, 64) });
        }
        after = body?.pagination?.cursor || undefined;
        if (!after || chatters.length >= MAX_CHATTERS_LISTED) break;
      }
    } catch (err) {
      if (err instanceof TwitchApiError && err.code === "missing-permission")
        return {
          ok: false,
          reason: "ShowSteward does not have Twitch's permission to see who is in your chat yet. Choose Allow on Twitch.",
          feature: "chatters",
        };
      log.warn("could not ask Twitch who is in chat", { error: err });
      return { ok: false, reason: err instanceof TwitchApiError ? err.message : "Twitch did not answer.", feature: null };
    }
    return {
      ok: true,
      total: Math.max(total - (selfSeen ? 1 : 0), chatters.length),
      chatters: chatters.slice(0, MAX_CHATTERS_LISTED),
      at: deps.clock.now().getTime(),
    };
  }

  const steady = steadyNow(deps.clock);
  /** The last read for the counts, and when its answer came (null: not yet). */
  let counted: { readonly channel: string | null; at: number | null; readonly list: Promise<ChatChattersResult> } | null = null;

  return {
    start() {
      if (started) return;
      started = true;
      try {
        cleanups.push(eventSub.declare(CHAT_SETTINGS_SUBSCRIPTION));
        cleanups.push(eventSub.onNotification(onNotification));
        let connection = eventSub.state().state;
        cleanups.push(
          eventSub.subscribe((s) => {
            // Back after a gap: a change may have been missed meanwhile.
            if (s.state === "connected" && connection !== "connected") askSettings();
            connection = s.state;
          }),
        );
        cleanups.push(auth.subscribe(onAuth));
        onAuth();
      } catch (err) {
        log.error("moderation could not start following Twitch", { error: err });
      }
    },

    stop() {
      started = false;
      generation++;
      for (const cleanup of cleanups.splice(0)) cleanup();
      channel = null;
      asking = null;
    },

    async moderate(params, { background = false } = {}) {
      // A test or rehearsal line: acted out here, signed in or not, and nothing reaches Twitch.
      const acted = pretendModeration(params, deps.pretend ?? NO_PRETEND_LINES);
      if (acted) {
        log.info("moderation acted out on a pretend line", { action: params.action });
        return acted;
      }
      const me = signedIn();
      if (!me) return { ok: false, reason: NOT_SIGNED_IN, feature: null };
      let who: Person | null = null;
      try {
        if ("user" in params) {
          who = await person(params.user);
          if (who.id === me) return { ok: false, reason: "You cannot do that to your own account.", feature: null };
        }
        const done = await act(params, me, who, background);
        log.info("moderation action done", { action: params.action });
        return { ok: true, done };
      } catch (err) {
        if (!(err instanceof TwitchApiError) || err.code !== "missing-permission")
          log.warn("a moderation action was refused", { action: params.action, error: err });
        return { ok: false, ...moderationProblem(err, params, who?.name ?? ("user" in params && "login" in params.user ? params.user.login : "")) };
      }
    },

    settings() {
      if (state.modes === null) askSettings();
      return { ...state };
    },

    subscribeSettings(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    chatters,

    chattersToCount() {
      const me = signedIn();
      const t = steady();
      if (!counted || counted.channel !== me || (counted.at !== null && t - counted.at >= COUNT_TOGETHER_MS)) {
        const mine: NonNullable<typeof counted> = { channel: me, at: null, list: chatters() };
        counted = mine;
        // Its age is from the answer: one still on its way is shared however long it takes.
        void mine.list.then(() => (mine.at = steady()));
      }
      return counted.list;
    },

    async user(target) {
      // A test run's or rehearsal's made-up viewer has no Twitch account to ask about.
      if ("id" in target && isPretendViewerId(target.id))
        return { ok: false, reason: "A pretend viewer from a test or a rehearsal has no Twitch account.", feature: null };
      const me = signedIn();
      if (!me) return { ok: false, reason: NOT_SIGNED_IN, feature: null };
      let base: HelixUser | null;
      try {
        base = await lookUp("id" in target ? { id: target.id } : { login: target.login.replace(/^@/, "").toLowerCase() });
      } catch (err) {
        return { ok: false, reason: err instanceof TwitchApiError ? err.message : "Twitch did not answer.", feature: null };
      }
      if (!base) return { ok: false, reason: "Twitch has no account by that name. It may have been closed or suspended.", feature: null };
      const id = str(base.id);
      // Each question may fail on its own (a missing permission): that part is then unknown.
      const ask = async <T>(request: HelixRequest): Promise<T[] | null> => {
        try {
          const { body } = await helix.request<{ data?: T[] } | null>("broadcaster", request);
          return Array.isArray(body?.data) ? body.data : null;
        } catch (err) {
          log.debug("a question about a viewer went unanswered", { path: request.path, error: err instanceof Error ? err.message : String(err) });
          return null;
        }
      };
      const own = id === me;
      const [follows, subs, mods, vips, bans] = await Promise.all([
        own
          ? Promise.resolve(null)
          : ask<{ followed_at?: unknown }>({ path: "channels/followers", query: { broadcaster_id: me, user_id: id }, feature: "alerts" }),
        own
          ? Promise.resolve(null)
          : ask<{ tier?: unknown; is_gift?: unknown }>({ path: "subscriptions", query: { broadcaster_id: me, user_id: id }, feature: "alerts" }),
        own ? Promise.resolve(null) : ask<unknown>({ path: "moderation/moderators", query: { broadcaster_id: me, user_id: id }, feature: "vips" }),
        own ? Promise.resolve(null) : ask<unknown>({ path: "channels/vips", query: { broadcaster_id: me, user_id: id }, feature: "vips" }),
        own
          ? Promise.resolve(null)
          : ask<{ expires_at?: unknown; reason?: unknown }>({ path: "moderation/banned", query: { broadcaster_id: me, user_id: id }, feature: "moderation" }),
      ]);
      const followedAt = timeOf(follows?.[0]?.followed_at);
      const tier = str(subs?.[0]?.tier);
      const ban = bans?.[0];
      const until = timeOf(ban?.expires_at);
      const user: ChatUserDetails = {
        id,
        login: str(base.login).slice(0, 64),
        displayName: (str(base.display_name) || str(base.login)).slice(0, 64),
        description: str(base.description).slice(0, 1000),
        createdAt: timeOf(base.created_at),
        broadcasterType: str(base.broadcaster_type).slice(0, 32),
        follow: follows === null ? { state: "unknown" } : followedAt !== null ? { state: "following", since: followedAt } : { state: "not-following" },
        subscription:
          subs === null
            ? { state: "unknown" }
            : tier === "1000" || tier === "2000" || tier === "3000"
              ? { state: "subscribed", tier, gift: subs[0]?.is_gift === true }
              : { state: "not-subscribed" },
        role: own ? "broadcaster" : mods === null || vips === null ? null : mods.length > 0 ? "moderator" : vips.length > 0 ? "vip" : "viewer",
        ban:
          bans === null
            ? { state: "unknown" }
            : !ban
              ? { state: "not-banned" }
              : until !== null
                ? { state: "timed-out", until, reason: str(ban.reason).slice(0, 500) }
                : { state: "banned", reason: str(ban.reason).slice(0, 500) },
      };
      if (own) {
        user.follow = { state: "unknown" };
        user.subscription = { state: "unknown" };
        user.ban = { state: "not-banned" };
      }
      return { ok: true, user };
    },
  };
}
