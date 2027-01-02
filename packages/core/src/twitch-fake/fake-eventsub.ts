/**
 * Test helper: a fake Twitch EventSub WebSocket server behind the WebSocketConnect port, plus its
 * Helix subscription endpoints on a FakeTwitch. Message shapes follow
 * https://dev.twitch.tv/docs/eventsub/handling-websocket-events/ and the rules follow
 * https://dev.twitch.tv/docs/api/reference/eventsub (202, 400 for a gone session, 403 for a
 * missing scope, 409 for a duplicate, 429 for a limit).
 */
import type { HttpResponse, WebSocketConnect, WebSocketEvents } from "../ports/index.js";
import type { FakeTime, FakeTwitch } from "./fake-twitch.js";

export const FAKE_EVENTSUB_URL = "wss://eventsub.wss.twitch.tv/ws";

/** The fields a condition holds: these and no others, in the order of the alphabet. */
const CHANNEL = ["broadcaster_user_id"];
const MODERATOR = ["broadcaster_user_id,moderator_user_id"];
const CHATTER = ["broadcaster_user_id,user_id"];
/** A raid's: whose raids out, or whose raids in, never both. */
const EITHER_END = ["from_broadcaster_user_id", "to_broadcaster_user_id"];

const SHIELD = ["moderator:read:shield_mode", "moderator:manage:shield_mode"];
const SHOUTOUTS = ["moderator:read:shoutouts", "moderator:manage:shoutouts"];
const POLLS = ["channel:read:polls", "channel:manage:polls"];
const PREDICTIONS = ["channel:read:predictions", "channel:manage:predictions"];

interface Rule {
  version: string;
  /** Each set of fields Twitch takes. */
  condition: string[];
  /** Any one is enough; empty: none needed. */
  scopes: string[];
  /** The condition field that must be the token's user. */
  user: string | null;
  cost: number;
}

/**
 * What Twitch asks of each type, written out here and never taken from the app's own list. From the project's reading of
 * Twitch's EventSub reference (docs/v2/archive/research/01-twitch.md), but for what is marked. A custom reward's
 * `reward_id`, which Twitch lets be left out, isn't here, as the app never sends it.
 */
const RULES: Record<string, Rule> = {
  "channel.follow": { version: "2", condition: MODERATOR, scopes: ["moderator:read:followers"], user: "moderator_user_id", cost: 0 },
  "channel.subscribe": { version: "1", condition: CHANNEL, scopes: ["channel:read:subscriptions"], user: "broadcaster_user_id", cost: 0 },
  "channel.subscription.gift": { version: "1", condition: CHANNEL, scopes: ["channel:read:subscriptions"], user: "broadcaster_user_id", cost: 0 },
  "channel.subscription.message": { version: "1", condition: CHANNEL, scopes: ["channel:read:subscriptions"], user: "broadcaster_user_id", cost: 0 },
  "channel.cheer": { version: "1", condition: CHANNEL, scopes: ["bits:read"], user: "broadcaster_user_id", cost: 0 },
  "channel.bits.use": { version: "1", condition: CHANNEL, scopes: ["bits:read"], user: "broadcaster_user_id", cost: 0 },
  "channel.hype_train.begin": { version: "2", condition: CHANNEL, scopes: ["channel:read:hype_train"], user: "broadcaster_user_id", cost: 0 },
  "channel.hype_train.progress": { version: "2", condition: CHANNEL, scopes: ["channel:read:hype_train"], user: "broadcaster_user_id", cost: 0 },
  "channel.hype_train.end": { version: "2", condition: CHANNEL, scopes: ["channel:read:hype_train"], user: "broadcaster_user_id", cost: 0 },
  "channel.channel_points_custom_reward_redemption.add": {
    version: "1",
    condition: CHANNEL,
    scopes: ["channel:read:redemptions", "channel:manage:redemptions"],
    user: "broadcaster_user_id",
    cost: 0,
  },
  "channel.channel_points_custom_reward_redemption.update": {
    version: "1",
    condition: CHANNEL,
    scopes: ["channel:read:redemptions", "channel:manage:redemptions"],
    user: "broadcaster_user_id",
    cost: 0,
  },
  "channel.channel_points_automatic_reward_redemption.add": {
    version: "2",
    condition: CHANNEL,
    scopes: ["channel:read:redemptions", "channel:manage:redemptions"],
    user: "broadcaster_user_id",
    cost: 0,
  },
  "channel.ad_break.begin": { version: "1", condition: CHANNEL, scopes: ["channel:read:ads"], user: "broadcaster_user_id", cost: 0 },
  "channel.ban": { version: "1", condition: CHANNEL, scopes: ["channel:moderate"], user: "broadcaster_user_id", cost: 0 },
  // Decision record 38.
  "channel.shoutout.receive": {
    version: "1",
    condition: MODERATOR,
    scopes: ["moderator:read:shoutouts", "moderator:manage:shoutouts"],
    user: "moderator_user_id",
    cost: 0,
  },
  // Not checked against the reference: version 1 is what the app asks for (eventsub/subscriptions.ts) and what the reading above has, marked unverified.
  "channel.goal.begin": { version: "1", condition: CHANNEL, scopes: ["channel:read:goals"], user: "broadcaster_user_id", cost: 0 },
  "channel.goal.progress": { version: "1", condition: CHANNEL, scopes: ["channel:read:goals"], user: "broadcaster_user_id", cost: 0 },
  "channel.goal.end": { version: "1", condition: CHANNEL, scopes: ["channel:read:goals"], user: "broadcaster_user_id", cost: 0 },
  // Decision record 51.
  "channel.charity_campaign.donate": { version: "1", condition: CHANNEL, scopes: ["channel:read:charity"], user: "broadcaster_user_id", cost: 0 },
  "channel.charity_campaign.start": { version: "1", condition: CHANNEL, scopes: ["channel:read:charity"], user: "broadcaster_user_id", cost: 0 },
  "channel.charity_campaign.progress": { version: "1", condition: CHANNEL, scopes: ["channel:read:charity"], user: "broadcaster_user_id", cost: 0 },
  "channel.charity_campaign.stop": { version: "1", condition: CHANNEL, scopes: ["channel:read:charity"], user: "broadcaster_user_id", cost: 0 },
  "channel.update": { version: "2", condition: CHANNEL, scopes: [], user: null, cost: 1 },
  // "No authorization required": counted as cost 1 here, the cautious reading of Twitch's cost rules.
  "stream.online": { version: "1", condition: CHANNEL, scopes: [], user: "broadcaster_user_id", cost: 0 },
  "stream.offline": { version: "1", condition: CHANNEL, scopes: [], user: "broadcaster_user_id", cost: 0 },
  "channel.raid": { version: "1", condition: EITHER_END, scopes: [], user: null, cost: 1 },
  "channel.chat.message": { version: "1", condition: CHATTER, scopes: ["user:read:chat"], user: "user_id", cost: 0 },
  // Not checked against the reference: the reading above gives no version for these four, so 1 is the app's.
  "channel.chat.notification": { version: "1", condition: CHATTER, scopes: ["user:read:chat"], user: "user_id", cost: 0 },
  "channel.chat.message_delete": { version: "1", condition: CHATTER, scopes: ["user:read:chat"], user: "user_id", cost: 0 },
  "channel.chat.clear": { version: "1", condition: CHATTER, scopes: ["user:read:chat"], user: "user_id", cost: 0 },
  "channel.chat.clear_user_messages": { version: "1", condition: CHATTER, scopes: ["user:read:chat"], user: "user_id", cost: 0 },
  // From what the app's own notes say of the reference: moderation.ts, automod.ts, shield-mode.ts, raid-welcome, shared-chat.ts, polls.ts and modview.
  "channel.chat_settings.update": { version: "1", condition: CHATTER, scopes: ["user:read:chat"], user: "user_id", cost: 0 },
  "automod.message.hold": { version: "2", condition: MODERATOR, scopes: ["moderator:manage:automod"], user: "moderator_user_id", cost: 0 },
  "automod.message.update": { version: "2", condition: MODERATOR, scopes: ["moderator:manage:automod"], user: "moderator_user_id", cost: 0 },
  "channel.shield_mode.begin": { version: "1", condition: MODERATOR, scopes: SHIELD, user: "moderator_user_id", cost: 0 },
  "channel.shield_mode.end": { version: "1", condition: MODERATOR, scopes: SHIELD, user: "moderator_user_id", cost: 0 },
  "channel.shoutout.create": { version: "1", condition: MODERATOR, scopes: SHOUTOUTS, user: "moderator_user_id", cost: 0 },
  "channel.shared_chat.begin": { version: "1", condition: CHANNEL, scopes: [], user: "broadcaster_user_id", cost: 0 },
  "channel.shared_chat.update": { version: "1", condition: CHANNEL, scopes: [], user: "broadcaster_user_id", cost: 0 },
  "channel.shared_chat.end": { version: "1", condition: CHANNEL, scopes: [], user: "broadcaster_user_id", cost: 0 },
  "channel.poll.begin": { version: "1", condition: CHANNEL, scopes: POLLS, user: "broadcaster_user_id", cost: 0 },
  "channel.poll.progress": { version: "1", condition: CHANNEL, scopes: POLLS, user: "broadcaster_user_id", cost: 0 },
  "channel.poll.end": { version: "1", condition: CHANNEL, scopes: POLLS, user: "broadcaster_user_id", cost: 0 },
  "channel.prediction.begin": { version: "1", condition: CHANNEL, scopes: PREDICTIONS, user: "broadcaster_user_id", cost: 0 },
  "channel.prediction.progress": { version: "1", condition: CHANNEL, scopes: PREDICTIONS, user: "broadcaster_user_id", cost: 0 },
  "channel.prediction.lock": { version: "1", condition: CHANNEL, scopes: PREDICTIONS, user: "broadcaster_user_id", cost: 0 },
  "channel.prediction.end": { version: "1", condition: CHANNEL, scopes: PREDICTIONS, user: "broadcaster_user_id", cost: 0 },
  "channel.moderator.add": { version: "1", condition: CHANNEL, scopes: ["moderation:read"], user: "broadcaster_user_id", cost: 0 },
  "channel.moderator.remove": { version: "1", condition: CHANNEL, scopes: ["moderation:read"], user: "broadcaster_user_id", cost: 0 },
};
const MAX_TOTAL_COST = 10;
const MAX_PER_CONNECTION = 300;

interface Session {
  id: string;
  userId: string | null;
  keepaliveSeconds: number;
  status: "connected" | "reconnecting" | "closed";
}

interface Socket {
  serial: number;
  url: string;
  events: WebSocketEvents;
  open: boolean;
  session: Session;
  closeCode: number | null;
  closedBy: "client" | "server" | null;
  cancelKeepalive: (() => void) | null;
}

export interface FakeSubscription {
  id: string;
  type: string;
  version: string;
  condition: Record<string, string>;
  sessionId: string;
  userId: string;
  cost: number;
}

/** What a test can see of one connection. */
export interface FakeSocketView {
  serial: number;
  url: string;
  open: boolean;
  sessionId: string;
  closeCode: number | null;
  closedBy: "client" | "server" | null;
}

export interface FakeEventSub {
  readonly connect: WebSocketConnect;
  /** New connections fail at once, as with no network. */
  offline: boolean;
  /** Stops sending keepalive messages. */
  silent: boolean;
  /** Delay before a new connection's welcome message (default 0). */
  welcomeDelayMs: number;
  /** How far the PC's clock is ahead of Twitch's (default 0): Twitch's own times are that much earlier. */
  pcAheadMs: number;
  /** When set, Twitch answers a new subscription with this error instead (null: as usual). */
  refuse: ((type: string) => { status: number; message: string } | null) | null;
  /** Every connection ever opened, oldest first. */
  sockets(): FakeSocketView[];
  openSockets(): FakeSocketView[];
  /** Enabled subscriptions. */
  subscriptions(): FakeSubscription[];
  /** Sends a notification for the enabled subscription of this type (a raid's: at the event's end). Returns the message id. */
  notify(type: string, event: Record<string, unknown>, options?: { messageId?: string; timestamp?: number }): string;
  /** Sends an earlier notification again, as Twitch's at-least-once delivery may. */
  redeliver(messageId: string): void;
  /** Sends `session_reconnect` on every connected socket. */
  sendReconnect(): void;
  /** Every open connection drops without a close frame (1006). */
  drop(): void;
  /** Revokes the enabled subscription of this type and tells the client why. */
  revoke(type: string, status: "user_removed" | "authorization_revoked" | "version_removed"): void;
}

export function createFakeEventSub(twitch: FakeTwitch, time: FakeTime): FakeEventSub {
  const sockets: Socket[] = [];
  const sessions = new Map<string, Session>();
  let subs: FakeSubscription[] = [];
  const sent = new Map<string, { text: string; subscriptionId: string }>();
  let serial = 0;
  const now = (): number => time.clock.now().getTime();
  const iso = (ms = now() - fake.pcAheadMs): string => new Date(ms).toISOString().replace("Z", "000Z"); // Twitch sends nanoseconds
  const nextId = (prefix: string): string => `${prefix}-${++serial}`;

  const socketOf = (session: Session): Socket | undefined => sockets.find((s) => s.open && s.session === session);

  function send(socket: Socket, text: string): void {
    if (!socket.open) return;
    socket.events.onMessage(text);
    armKeepalive(socket);
  }

  function armKeepalive(socket: Socket): void {
    socket.cancelKeepalive?.();
    socket.cancelKeepalive = time.schedule(() => {
      socket.cancelKeepalive = null;
      if (!socket.open) return;
      if (fake.silent) return armKeepalive(socket);
      send(socket, JSON.stringify({ metadata: { message_id: nextId("ka"), message_type: "session_keepalive", message_timestamp: iso() }, payload: {} }));
    }, socket.session.keepaliveSeconds * 1000);
  }

  function close(socket: Socket, code: number, by: "client" | "server", reason = ""): void {
    if (!socket.open) return;
    socket.open = false;
    socket.closeCode = code;
    socket.closedBy = by;
    socket.cancelKeepalive?.();
    // Subscriptions still on a closed session are disabled (ones handed over by a reconnect have moved).
    socket.session.status = "closed";
    subs = subs.filter((s) => s.sessionId !== socket.session.id);
    queueMicrotask(() => socket.events.onClose(code, reason));
  }

  function welcome(socket: Socket, moveFrom: Session | null): void {
    if (!socket.open) return;
    if (moveFrom) {
      for (const sub of subs) if (sub.sessionId === moveFrom.id) sub.sessionId = socket.session.id;
      socket.session.userId = moveFrom.userId;
    }
    send(
      socket,
      JSON.stringify({
        metadata: { message_id: nextId("welcome"), message_type: "session_welcome", message_timestamp: iso() },
        payload: {
          session: {
            id: socket.session.id,
            status: "connected",
            connected_at: iso(),
            keepalive_timeout_seconds: socket.session.keepaliveSeconds,
            reconnect_url: null,
          },
        },
      }),
    );
  }

  const connect: WebSocketConnect = (url, events) => {
    const parsed = new URL(url);
    const resumeOf = parsed.searchParams.get("reconnect");
    const old = resumeOf ? sessions.get(resumeOf) : undefined;
    const asked = Number(parsed.searchParams.get("keepalive_timeout_seconds") ?? 10);
    const session: Session = {
      id: nextId("session"),
      userId: null,
      keepaliveSeconds: old?.keepaliveSeconds ?? Math.min(600, Math.max(10, Math.round(asked))),
      status: "connected",
    };
    sessions.set(session.id, session);
    const socket: Socket = { serial: ++serial, url, events, open: true, session, closeCode: null, closedBy: null, cancelKeepalive: null };
    sockets.push(socket);
    queueMicrotask(() => {
      if (fake.offline || parsed.origin.replace("wss:", "https:") !== new URL(FAKE_EVENTSUB_URL.replace("wss:", "https:")).origin) {
        socket.open = false;
        socket.closeCode = 1006;
        socket.closedBy = "server";
        events.onClose(1006, "");
        return;
      }
      events.onOpen();
      if (fake.welcomeDelayMs > 0) time.schedule(() => welcome(socket, old ?? null), fake.welcomeDelayMs);
      else welcome(socket, old ?? null);
    });
    return { close: (code = 1000, reason = "") => close(socket, code, "client", reason) };
  };

  // ------------------------------------------------------------ Helix: eventsub/subscriptions

  const json = (status: number, body: unknown): HttpResponse => ({ status, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const error = (status: number, message: string): HttpResponse => json(status, { error: "Error", status, message });
  const view = (s: FakeSubscription): Record<string, unknown> => ({
    id: s.id,
    status: "enabled",
    type: s.type,
    version: s.version,
    condition: s.condition,
    created_at: iso(),
    transport: { method: "websocket", session_id: s.sessionId, connected_at: iso() },
    cost: s.cost,
  });
  const totals = (userId: string): { total: number; total_cost: number; max_total_cost: number } => {
    const mine = subs.filter((s) => s.userId === userId);
    return { total: mine.length, total_cost: mine.reduce((sum, s) => sum + s.cost, 0), max_total_cost: MAX_TOTAL_COST };
  };

  twitch.route("POST /helix/eventsub/subscriptions", (req, _url, owner) => {
    const body = JSON.parse(req.body ?? "{}") as {
      type?: string;
      version?: string;
      condition?: Record<string, string>;
      transport?: { method?: string; session_id?: string };
    };
    const refusal = fake.refuse?.(body.type ?? "");
    // As Twitch answers: points left, so it is not the request limit that ran out.
    if (refusal) return { ...error(refusal.status, refusal.message), headers: { "content-type": "application/json", "ratelimit-remaining": "700" } };
    const session = sessions.get(body.transport?.session_id ?? "");
    if (body.transport?.method !== "websocket" || !session || session.status !== "connected" || !socketOf(session)) {
      return error(400, "websocket transport session does not exist or has already disconnected");
    }
    if (session.userId !== null && session.userId !== owner.user.id) return error(400, "websocket transport session belongs to another user");
    const rule = RULES[body.type ?? ""];
    if (!rule || body.version !== rule.version) return error(400, "invalid subscription type or version");
    if (!body.condition || !rule.condition.includes(Object.keys(body.condition).sort().join()) || Object.values(body.condition).includes(""))
      return error(400, "invalid condition");
    if (rule.scopes.length > 0 && !rule.scopes.some((scope) => owner.scopes.includes(scope))) return error(403, "subscription missing proper authorization");
    if (rule.user && body.condition[rule.user] !== owner.user.id) return error(403, "subscription missing proper authorization");
    const condition = JSON.stringify(body.condition);
    const duplicate = subs.find((s) => s.sessionId === session.id && s.type === body.type && JSON.stringify(s.condition) === condition);
    if (duplicate) return error(409, `subscription already exists: ${duplicate.id}`);
    if (subs.filter((s) => s.sessionId === session.id).length >= MAX_PER_CONNECTION) return error(429, "websocket transport subscription limit exceeded");
    if (totals(owner.user.id).total_cost + rule.cost > MAX_TOTAL_COST) return error(429, "total cost exceeded");
    session.userId = owner.user.id;
    const sub: FakeSubscription = {
      id: nextId("sub"),
      type: body.type!,
      version: rule.version,
      condition: body.condition,
      sessionId: session.id,
      userId: owner.user.id,
      cost: rule.cost,
    };
    subs.push(sub);
    return json(202, { data: [view(sub)], ...totals(owner.user.id) });
  });

  twitch.route("DELETE /helix/eventsub/subscriptions", (_req, url, owner) => {
    const id = url.searchParams.get("id");
    if (!id) return error(400, "missing id");
    const sub = subs.find((s) => s.id === id && s.userId === owner.user.id);
    if (!sub) return error(404, "subscription not found");
    subs = subs.filter((s) => s !== sub);
    return { status: 204, headers: {}, body: "" };
  });

  twitch.route("GET /helix/eventsub/subscriptions", (_req, url, owner) => {
    const mine = subs.filter((s) => s.userId === owner.user.id);
    const first = Number(url.searchParams.get("first") ?? 100);
    const start = Number(url.searchParams.get("after") ?? 0);
    const page = mine.slice(start, start + first);
    const next = start + first < mine.length ? String(start + first) : undefined;
    return json(200, { data: page.map(view), ...totals(owner.user.id), pagination: next ? { cursor: next } : {} });
  });

  // ------------------------------------------------------------ test controls

  const toView = (s: Socket): FakeSocketView => ({
    serial: s.serial,
    url: s.url,
    open: s.open,
    sessionId: s.session.id,
    closeCode: s.closeCode,
    closedBy: s.closedBy,
  });

  /** The subscription Twitch sends an event for. A raid's says which end it listens to; an event with neither end goes to the first. */
  const listening = (type: string, event: Record<string, unknown>): FakeSubscription | undefined =>
    subs.find((s) => s.type === type && (type !== "channel.raid" || Object.entries(s.condition).every(([field, id]) => (event[field] ?? id) === id)));

  const fake: FakeEventSub = {
    connect,
    offline: false,
    silent: false,
    welcomeDelayMs: 0,
    pcAheadMs: 0,
    refuse: null,
    sockets: () => sockets.map(toView),
    openSockets: () => sockets.filter((s) => s.open).map(toView),
    subscriptions: () => subs.map((s) => ({ ...s })),

    notify(type, event, options = {}) {
      const sub = listening(type, event);
      if (!sub) throw new Error(`no enabled ${type} subscription`);
      const messageId = options.messageId ?? nextId("msg");
      const text = JSON.stringify({
        metadata: {
          message_id: messageId,
          message_type: "notification",
          message_timestamp: iso(options.timestamp),
          subscription_type: sub.type,
          subscription_version: sub.version,
        },
        payload: { subscription: view(sub), event },
      });
      sent.set(messageId, { text, subscriptionId: sub.id });
      const socket = socketOf(sessions.get(sub.sessionId)!);
      if (socket) send(socket, text);
      return messageId;
    },

    redeliver(messageId) {
      const earlier = sent.get(messageId);
      const sub = earlier && subs.find((s) => s.id === earlier.subscriptionId);
      if (!earlier || !sub) throw new Error(`cannot redeliver ${messageId}`);
      const socket = socketOf(sessions.get(sub.sessionId)!);
      if (socket) send(socket, earlier.text);
    },

    sendReconnect() {
      for (const socket of sockets.filter((s) => s.open && s.session.status === "connected")) {
        socket.session.status = "reconnecting";
        send(
          socket,
          JSON.stringify({
            metadata: { message_id: nextId("reconnect"), message_type: "session_reconnect", message_timestamp: iso() },
            payload: {
              session: {
                id: socket.session.id,
                status: "reconnecting",
                keepalive_timeout_seconds: null,
                reconnect_url: `${FAKE_EVENTSUB_URL}?reconnect=${socket.session.id}`,
                connected_at: iso(),
              },
            },
          }),
        );
      }
    },

    drop() {
      for (const socket of sockets.filter((s) => s.open)) close(socket, 1006, "server");
    },

    revoke(type, status) {
      const sub = subs.find((s) => s.type === type);
      if (!sub) throw new Error(`no enabled ${type} subscription`);
      subs = subs.filter((s) => s !== sub);
      const socket = socketOf(sessions.get(sub.sessionId)!);
      if (!socket) return;
      send(
        socket,
        JSON.stringify({
          metadata: {
            message_id: nextId("revoke"),
            message_type: "revocation",
            message_timestamp: iso(),
            subscription_type: sub.type,
            subscription_version: sub.version,
          },
          payload: { subscription: { ...view(sub), status } },
        }),
      );
    },
  };
  return fake;
}
