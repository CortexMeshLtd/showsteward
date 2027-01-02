/**
 * Shared chat (mock-up D-35, decision record 40). While the streamer streams together with other
 * channels in Twitch's shared chat, messages from the other channels show in the chat panel with
 * that channel's name and picture, and in the overlay's chat box while "Show other channels" is
 * on. A grey line says when shared chat starts, changes and ends, and one grey line stands for
 * each sub, gift or raid in another channel's chat ("No alert plays for it here").
 *
 * Messages from other channels never reach the event bus (the Twitch mapper leaves them out), so
 * they never start a command, a rule, an alert, viewer points, a counter or a viewer record. This
 * module reads them straight from EventSub, for the chat panel and the overlay only.
 *
 * Twitch's side, checked 2026-12-18:
 * - EventSub channel.shared_chat.begin, .update and .end (version 1, condition
 *   broadcaster_user_id): the session's participants (broadcaster_user_id, _login, _name each) and
 *   its host.
 * - channel.chat.message carries source_broadcaster_user_id, _login, _name and source_message_id
 *   when a message came from another channel in the session (and source_badges, the viewer's
 *   badges there). channel.chat.notification has the same fields, with shared_chat_* notice types.
 * - Get Shared Chat Session (GET /helix/shared_chat/session?broadcaster_id=...) lists the session
 *   running now with its participants' ids (broadcaster_id). It is asked each time listening starts,
 *   as Twitch does not send again what began, changed or ended while the connection was away.
 * - Get Users (GET /helix/users?id=...) gives each channel's profile_image_url, on Twitch's picture
 *   server. The picture is fetched once and kept while the Core runs, and handed to windows as a
 *   data: URL (their CSP loads nothing from the internet); the overlay page, which may load
 *   pictures from Twitch's picture server, gets the address.
 *
 * "Show other channels" is kept in its own settings area (area.ts), so it is as the streamer left it after a restart.
 */
import type { ChatLinePayload, ChatSharedState, SharedChannel, ViewerRole } from "@showsteward/protocol";
import { MAX_SHARED_CHANNELS } from "@showsteward/protocol";
import type { ChatLogUser, OtherChannelMessage } from "../chat/index.js";
import { onListening, type EventSub, type SubscriptionDeclaration, type TwitchNotification } from "../eventsub/index.js";
import type { HelixClient } from "../helix/index.js";
import { toChatLine } from "../overlay/index.js";
import type { Clock, Logger } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import type { TwitchAuth } from "../twitch-auth/index.js";
import { sharedChatArea } from "./area.js";
import { readOtherChannelLine, type ChatMessageDisplay } from "../twitch-events/index.js";

const channelCondition = (id: string): Record<string, string> => ({ broadcaster_user_id: id });

/** Twitch's shared chat session starting, changing and ending. Twitch requires no permission for these. */
export const SHARED_CHAT_SUBSCRIPTIONS: readonly SubscriptionDeclaration[] = [
  { type: "channel.shared_chat.begin", version: "1", condition: channelCondition, feature: null },
  { type: "channel.shared_chat.update", version: "1", condition: channelCondition, feature: null },
  { type: "channel.shared_chat.end", version: "1", condition: channelCondition, feature: null },
];

/** Only pictures on Twitch's own picture server are fetched or sent to the overlay. */
export const TWITCH_PICTURE = /^https:\/\/static-cdn\.jtvnw\.net\/[A-Za-z0-9\-._~/%]+$/;
/** Lines from other channels the overlay may still show, remembered so the switch can take them off. */
const MAX_OVERLAY_IDS = 200;
/** After shared chat ends, messages from the other channels may still arrive: for this long they do not start it again. */
export const LATE_LINES_MS = 10_000;
/** Channels whose picture address is kept. */
const MAX_KNOWN = 100;

export interface SharedChatDeps {
  helix: Pick<HelixClient, "request">;
  auth: Pick<TwitchAuth, "state" | "subscribe">;
  eventSub: Pick<EventSub, "declare" | "onNotification" | "state" | "subscribe">;
  /** The chat log: lines from other channels and the grey lines (the chat module's `lines`). */
  lines: { addOther(message: OtherChannelMessage): void; addNotice(key: string, text: string, at: number): void };
  /** How Twitch draws a line, for the chat panel (the panel feed's `rememberDisplay`). */
  rememberDisplay: (messageId: string, display: ChatMessageDisplay) => void;
  /** The overlay's chat box. Without it nothing goes to the overlay. */
  overlay?: { show(line: ChatLinePayload): void; remove(ids: readonly string[]): void };
  /** Fetches a picture on Twitch's picture server as a data: URL; null when it could not. Without it there are no pictures. */
  fetchPicture?: (url: string) => Promise<string | null>;
  /** Where "Show other channels" is kept (sharedChatArea), so it outlasts a restart. Without it, it is on at each start. */
  settings?: Pick<Settings, "get" | "set">;
  clock: Clock;
  logger: Logger;
}

export interface SharedChat {
  /** Declares the three events and follows them and chat. Calling it again does nothing. */
  start(): void;
  stop(): void;
  state(): ChatSharedState;
  subscribe(listener: (state: ChatSharedState) => void): () => void;
  /** "Show other channels", kept for the next start. Off takes their lines off the overlay's chat box too. Throws when it couldn't be kept. */
  setShowOthers(show: boolean): Promise<ChatSharedState>;
  /** A channel's Twitch picture as a data: URL, fetched once; null when it is not known. Never throws. */
  picture(id: string): Promise<string | null>;
}

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** "a, b and c". */
export function namesWords(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** The other channels of a begin or update event, without this channel, in Twitch's order. */
export function participantsOf(event: Obj, ownId: string | null): SharedChannel[] {
  const list = Array.isArray(event.participants) ? event.participants : [];
  const out: SharedChannel[] = [];
  for (const item of list) {
    if (!isObj(item)) continue;
    const id = str(item.broadcaster_user_id);
    if (!id || id === ownId || out.some((c) => c.id === id)) continue;
    const name = str(item.broadcaster_user_name).trim();
    const login = str(item.broadcaster_user_login).trim().toLowerCase() || name.toLowerCase() || id;
    out.push({ id: id.slice(0, 64), login: login.slice(0, 64), name: (name || login).slice(0, 64) });
    if (out.length >= MAX_SHARED_CHANNELS) break;
  }
  return out;
}

/**
 * The grey line for a sub, gift or raid in another channel's chat (a shared_chat_* notice), or
 * null for a notice that gets none. "In Kettle_Kat's chat: brickbybrick subscribed. No alert plays for it here."
 */
export function sharedNoticeWords(event: Obj): string | null {
  const kind = str(event.notice_type);
  if (!kind.startsWith("shared_chat_")) return null;
  const channel = (str(event.source_broadcaster_user_name) || str(event.source_broadcaster_user_login)).trim();
  if (!channel) return null;
  const who = event.chatter_is_anonymous === true ? "Someone" : (str(event.chatter_user_name) || str(event.chatter_user_login)).trim() || "Someone";
  const gift = isObj(event.shared_chat_community_sub_gift) ? event.shared_chat_community_sub_gift : null;
  const total = typeof gift?.total === "number" && Number.isInteger(gift.total) && gift.total > 0 ? gift.total : null;
  const what: Readonly<Record<string, string>> = {
    shared_chat_sub: "subscribed",
    shared_chat_resub: "subscribed again",
    shared_chat_sub_gift: "gifted a sub",
    shared_chat_community_sub_gift: total === null ? "gifted subs" : total === 1 ? "gifted a sub" : `gifted ${total} subs`,
    shared_chat_gift_paid_upgrade: "kept their gifted sub going",
    shared_chat_prime_paid_upgrade: "moved their Prime sub to a paid one",
    shared_chat_pay_it_forward: "paid a gifted sub forward",
    shared_chat_raid: "raided them",
  };
  const did = Object.hasOwn(what, kind) ? what[kind] : undefined;
  return did ? `In ${channel}'s chat: ${who} ${did}. No alert plays for it here.` : null;
}

const ROLES: readonly ViewerRole[] = ["broadcaster", "moderator", "vip", "subscriber"];

export function createSharedChat(deps: SharedChatDeps): SharedChat {
  const { helix, auth, eventSub, lines } = deps;
  const log = deps.logger.child("shared-chat");
  const listeners = new Set<(state: ChatSharedState) => void>();
  const cleanups: (() => void)[] = [];
  const now = (): number => deps.clock.now().getTime();
  let current: ChatSharedState = { active: false, channels: [], showOthers: true };
  let started = false;
  let channel: string | null = null;
  let noticeCount = 0;
  /** Picture addresses by channel id (from Get Users), and pictures fetched (data: URLs). */
  const addresses = new Map<string, string | null>();
  const pictures = new Map<string, Promise<string | null>>();
  /** Channels' names from Get Users, for a session read rather than heard about. */
  const names = new Map<string, { login: string; name: string }>();
  let overlayIds: string[] = [];
  /** When shared chat last ended; null while it runs. */
  let endedAt: number | null = null;
  /** Goes up with every event of the session, so an answer asked for before one is not put over it. */
  let sessionEvents = 0;

  function ownId(): string | null {
    const s = auth.state();
    const b = s.broadcaster;
    return s.available && b.status === "signed-in" && b.account ? b.account.userId : null;
  }

  function setState(next: ChatSharedState): void {
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    current = next;
    for (const listener of [...listeners]) {
      try {
        listener(copy());
      } catch (err) {
        log.error("a shared chat listener failed", { error: err });
      }
    }
  }
  const copy = (): ChatSharedState => ({ ...current, channels: current.channels.map((c) => ({ ...c })) });

  function notice(text: string, at: number): void {
    try {
      lines.addNotice(`n:shared:${at}:${++noticeCount}`, text, at);
    } catch (err) {
      log.warn("the chat panel could not be told about shared chat", { error: err });
    }
  }

  function remember(id: string, address: string | null): void {
    addresses.delete(id);
    addresses.set(id, address !== null && TWITCH_PICTURE.test(address) ? address : null);
    while (addresses.size > MAX_KNOWN) addresses.delete(addresses.keys().next().value!);
  }

  /** Asks Get Users for the picture addresses of channels not asked about yet. */
  async function lookUp(ids: readonly string[]): Promise<void> {
    const wanted = [...new Set(ids)].filter((id) => !addresses.has(id)).slice(0, MAX_KNOWN);
    if (wanted.length === 0 || ownId() === null) return;
    try {
      const { body } = await helix.request<{ data?: { id?: unknown; login?: unknown; display_name?: unknown; profile_image_url?: unknown }[] } | null>(
        "broadcaster",
        { path: "users", query: { id: wanted } },
      );
      for (const row of body?.data ?? []) {
        if (typeof row.id !== "string") continue;
        remember(row.id, str(row.profile_image_url) || null);
        const login = str(row.login).slice(0, 64);
        if (login) names.set(row.id, { login, name: (str(row.display_name).trim() || login).slice(0, 64) });
        while (names.size > MAX_KNOWN) names.delete(names.keys().next().value!);
      }
      // A channel Twitch did not list has no picture to show; it is not asked about again.
      for (const id of wanted) if (!addresses.has(id)) remember(id, null);
    } catch (err) {
      log.info("could not ask Twitch for the other channels' pictures", { error: err });
    }
  }

  function end(at: number): void {
    endedAt = now();
    if (current.active) notice("Shared chat ended. Chat is just yours again.", at);
    setState({ ...current, active: false, channels: [] });
  }

  /** Reads the session running now: it may have begun, changed or ended while nothing was listening. */
  async function readSession(): Promise<void> {
    const me = ownId();
    if (!me) return;
    const asked = sessionEvents;
    const stale = (): boolean => !started || ownId() !== me || asked !== sessionEvents;
    try {
      const { body } = await helix.request<{ data?: { participants?: unknown }[] } | null>("broadcaster", {
        path: "shared_chat/session",
        query: { broadcaster_id: me },
      });
      if (stale()) return;
      const session = body?.data?.[0];
      if (!session) {
        if (current.active) end(now());
        return;
      }
      const ids = (Array.isArray(session.participants) ? session.participants : [])
        .map((p) => (isObj(p) ? str(p.broadcaster_id).slice(0, 64) : ""))
        .filter((id) => id !== "" && id !== me)
        .slice(0, MAX_SHARED_CHANNELS);
      await lookUp(ids);
      if (stale()) return;
      endedAt = null;
      const channels = ids.flatMap((id): SharedChannel[] => {
        const known = names.get(id) ?? current.channels.find((c) => c.id === id);
        return known ? [{ id, login: known.login, name: known.name }] : [];
      });
      setState({ ...current, active: true, channels });
    } catch (err) {
      log.info("could not ask Twitch whether shared chat is on", { error: err });
    }
  }

  function startSession(channels: SharedChannel[], words: string | null, at: number): void {
    endedAt = null;
    setState({ ...current, active: true, channels });
    if (words) notice(words, at);
    void lookUp(channels.map((c) => c.id));
  }

  function onSession(n: TwitchNotification, me: string): void {
    const e = n.event;
    const at = Number.isFinite(n.timestamp) && n.timestamp > 0 ? Math.trunc(n.timestamp) : now();
    sessionEvents++;
    if (n.type === "channel.shared_chat.end") {
      end(at);
      return;
    }
    const channels = participantsOf(e, me);
    const who = namesWords(channels.map((c) => c.name));
    if (n.type === "channel.shared_chat.begin") {
      const host = str(e.host_broadcaster_user_id);
      let words = who ? `Shared chat started. ${who} joined you.` : "Shared chat started.";
      if (host !== "" && host !== me) {
        // The host is named once: the list has them too.
        const hostName = (str(e.host_broadcaster_user_name) || str(e.host_broadcaster_user_login)).trim() || channels.find((c) => c.id === host)?.name;
        const others = namesWords(channels.filter((c) => c.id !== host).map((c) => c.name));
        words = `Shared chat started. You joined ${hostName ? `${hostName}'s` : "a"} shared chat${others ? ` with ${others}` : ""}.`;
      }
      startSession(channels, words, at);
    } else {
      startSession(channels, who ? `Shared chat changed. Now with ${who}.` : "Shared chat changed.", at);
    }
  }

  function userOf(payload: { user: { id: string; login: string; displayName: string; roles?: readonly string[] } }): ChatLogUser {
    const roles = (payload.user.roles ?? []).filter((r): r is ViewerRole => (ROLES as readonly string[]).includes(r));
    return { id: payload.user.id, login: payload.user.login, displayName: payload.user.displayName, roles };
  }

  function onOtherLine(event: Obj, at: number): void {
    const line = readOtherChannelLine(event);
    if (!line) return;
    const { source, payload } = line;
    // One that was on its way when shared chat ended.
    if (!current.active && endedAt !== null && now() - endedAt < LATE_LINES_MS) return;
    // Shared chat began before ShowSteward was listening: the session shows from its first message.
    if (!current.channels.some((c) => c.id === source.id)) {
      const channels = [...current.channels, source].slice(0, MAX_SHARED_CHANNELS);
      setState({ ...current, active: true, channels });
      void lookUp([source.id]);
    }
    if (payload.display) deps.rememberDisplay(payload.messageId, payload.display);
    lines.addOther({ messageId: payload.messageId, user: userOf(payload), text: payload.text, at, source });
    if (!deps.overlay || !current.showOthers) return;
    const overlayLine = toChatLine(payload);
    if (!overlayLine) return;
    const address = addresses.get(source.id) ?? null;
    deps.overlay.show({ ...overlayLine, source: { name: source.name, ...(address ? { picture: address } : {}) } });
    overlayIds.push(overlayLine.id);
    if (overlayIds.length > MAX_OVERLAY_IDS) overlayIds = overlayIds.slice(-MAX_OVERLAY_IDS);
  }

  function onNotification(n: TwitchNotification): void {
    const me = ownId();
    const e = n.event;
    if (!me || n.version !== "1" || !isObj(e) || str(e.broadcaster_user_id) !== me) return;
    try {
      const at = Number.isFinite(n.timestamp) && n.timestamp > 0 ? Math.trunc(n.timestamp) : now();
      if (n.type.startsWith("channel.shared_chat.")) onSession(n, me);
      else if (n.type === "channel.chat.message") onOtherLine(e, at);
      else if (n.type === "channel.chat.notification") {
        const source = str(e.source_broadcaster_user_id);
        if (!source || source === me) return;
        if (str(e.notice_type) === "shared_chat_announcement") return onOtherLine(e, at);
        const words = sharedNoticeWords(e);
        if (words) notice(words, at);
      }
    } catch (err) {
      log.warn("a shared chat event could not be shown", { type: n.type, error: err instanceof Error ? err.message : String(err) });
    }
  }

  function onAuth(): void {
    const next = ownId();
    if (next === channel) return;
    channel = next;
    endedAt = null;
    sessionEvents++;
    overlayIds = [];
    setState({ ...current, active: false, channels: [] });
  }

  return {
    start() {
      if (started) return;
      started = true;
      if (deps.settings) {
        try {
          const kept = deps.settings.get(sharedChatArea).showOthers;
          if (kept !== current.showOthers) setState({ ...current, showOthers: kept });
        } catch (err) {
          log.warn('the kept "Show other channels" could not be read', { error: err });
        }
      }
      try {
        for (const declaration of SHARED_CHAT_SUBSCRIPTIONS) cleanups.push(eventSub.declare(declaration));
        cleanups.push(eventSub.onNotification(onNotification));
        cleanups.push(auth.subscribe(onAuth));
        onAuth();
        cleanups.push(
          onListening(
            eventSub,
            SHARED_CHAT_SUBSCRIPTIONS.map((d) => d.type),
            () => void readSession(),
          ),
        );
      } catch (err) {
        log.error("shared chat could not start following Twitch", { error: err });
      }
    },

    stop() {
      started = false;
      for (const cleanup of cleanups.splice(0)) cleanup();
    },

    state: copy,

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    async setShowOthers(show) {
      // Kept first, so the panel never shows a choice that would be gone after a restart.
      await deps.settings?.set(sharedChatArea, { showOthers: show });
      if (!show && overlayIds.length > 0) {
        try {
          deps.overlay?.remove(overlayIds);
        } catch (err) {
          log.warn("the overlay's chat box could not be told", { error: err });
        }
        overlayIds = [];
      }
      setState({ ...current, showOthers: show });
      return copy();
    },

    async picture(id) {
      const known = pictures.get(id);
      if (known) return known;
      if (!deps.fetchPicture) return null;
      const fetchPicture = deps.fetchPicture;
      const loading = (async (): Promise<string | null> => {
        await lookUp([id]);
        const address = addresses.get(id) ?? null;
        if (!address) return null;
        try {
          return await fetchPicture(address);
        } catch (err) {
          log.info("a channel's picture could not be fetched", { error: err });
          return null;
        }
      })();
      pictures.set(id, loading);
      while (pictures.size > MAX_KNOWN) pictures.delete(pictures.keys().next().value!);
      const result = await loading;
      // Try again next time when it did not work (Twitch unreachable, say).
      if (result === null) pictures.delete(id);
      return result;
    },
  };
}
