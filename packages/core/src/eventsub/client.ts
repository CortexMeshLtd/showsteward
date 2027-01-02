/**
 * The EventSub WebSocket client: one connection for the streamer's channel, following
 * https://dev.twitch.tv/docs/eventsub/handling-websocket-events/.
 *
 * - Connect, read the welcome, and create the declared subscriptions through Helix (Twitch closes
 *   a connection with no subscription after 10 seconds).
 * - A watchdog uses the keepalive time from the welcome; silence means reconnect.
 * - Twitch's reconnect message: open the new URL, wait for its welcome, only then close the old
 *   connection. Subscriptions carry over; events from both are de-duplicated by message id.
 * - A dropped connection: reconnect with backoff, then create the subscriptions again (Twitch
 *   disables a closed connection's subscriptions and does not replay missed events).
 * - Messages seen before, or older than 10 minutes, are dropped, as Twitch advises. Age is measured
 *   against Twitch's clock: the PC's difference from it is taken from the welcome and keepalive
 *   messages, so a wrong PC clock drops nothing, and health says when it is far out.
 * - Only a missing permission is remembered until the sign-in changes. Anything else Twitch turns
 *   down (a limit, an odd 400 or 403) or takes away is asked for again, with growing waits; with
 *   nothing else to listen for, the connection is dropped and opened again the same way.
 * - Revocations are recorded with the reason in plain words, and asked for again once soon after.
 * - A registry: modules declare what they need; the client subscribes to what is declared and
 *   permitted, reports the rest with the missing feature, and re-evaluates when sign-in changes.
 *
 * Notifications go out raw (type, version, event payload, message id, time). Turning them into
 * engine events is task 2.3.
 */
import {
  MAX_TWITCH_EVENT_KINDS,
  type TwitchAuthState,
  type TwitchConnectionState,
  type TwitchConnectionStatus,
  type TwitchFeature,
  type TwitchSkippedEventKind,
} from "@showsteward/protocol";
import type { HealthStatus } from "../diagnostics/index.js";
import { FEATURE_NAMES, TwitchApiError, type HelixClient } from "../helix/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule, type WebSocketConnect, type WebSocketLink } from "../ports/index.js";
import type { TwitchAuth, TwitchTokenProvider } from "../twitch-auth/index.js";
import { isTwitchEventSubUrl, parseMessage, revocationReason, type EventSubMessage } from "./messages.js";
import type { SubscriptionDeclaration } from "./subscriptions.js";

/** Twitch's EventSub WebSocket server. */
export const EVENTSUB_URL = "wss://eventsub.wss.twitch.tv/ws";
/** Asked for in the URL (Twitch allows 10 to 600; V1 used 30). */
export const KEEPALIVE_SECONDS = 30;
/** Added to the keepalive time before the connection counts as silent, for network delay. */
export const KEEPALIVE_GRACE_MS = 5_000;
/** A new connection that sends no welcome in this time is given up. */
export const WELCOME_TIMEOUT_MS = 15_000;
/** Waits before each reconnect after a drop; the last repeats. */
export const RECONNECT_DELAYS_MS: readonly number[] = [1_000, 2_000, 5_000, 10_000, 30_000, 60_000];
/** Consecutive failed connections after which health says "failed" rather than "degraded". */
export const FAILED_AFTER = 5;
/** Twitch: drop a message whose timestamp is older than 10 minutes. */
export const MAX_MESSAGE_AGE_MS = 10 * 60_000;
/** Twitch's limits per user token: 300 enabled subscriptions per connection, total cost 10. */
const MAX_PER_CONNECTION = MAX_TWITCH_EVENT_KINDS;
const DEFAULT_MAX_TOTAL_COST = 10;
/** Message ids remembered for de-duplication. */
const SEEN_LIMIT = 2_000;
/** Subscriptions are created a few at a time, well inside the 10 seconds Twitch allows. */
const CREATE_BATCH = 5;
/** After a temporary failure to subscribe: soon when nothing is subscribed (Twitch's 10 seconds), else later. */
const RESUBSCRIBE_SOON_MS = 3_000;
const RESUBSCRIBE_LATER_MS = 30_000;
/** Waits before asking again for kinds Twitch turned down for anything but permission; the last repeats. */
export const REFUSAL_RETRY_MS: readonly number[] = [30_000, 60_000, 2 * 60_000, 5 * 60_000, 10 * 60_000];
/** A kind taken away again within this time waits its turn instead of being asked for at once. */
const REVOKED_AGAIN_MS = 10 * 60_000;
/** A PC clock further from Twitch's than this is said in health. */
export const CLOCK_WARN_MS = 2 * 60_000;
/** This many events in a row that all look too old mean the PC's clock was changed, not that Twitch sent old ones. */
const CLOCK_MOVED_AFTER = 3;
/** "Last event" in the published state is refreshed at most this often. */
const EVENT_STATE_EVERY_MS = 5_000;

const IDLE_NEEDS_PERMISSION = "Every kind of live event ShowSteward listens for needs a Twitch permission first.";
const IDLE_NOTHING_WANTED = "Nothing in ShowSteward needs live events from Twitch right now.";
const LIMIT_REASON = "Twitch's limit on live event subscriptions has been reached.";
const TOO_MANY_CONNECTIONS = "Twitch says your account has too many live event connections open.";
const NOT_ACCEPTED = "Twitch did not accept this kind of event just now.";
const REFUSED_PERMISSION = "Twitch says this needs a permission ShowSteward does not have yet.";

/** One Twitch notification as it arrived. Raw: no normalising (task 2.3 does that). */
export interface TwitchNotification {
  /** Twitch's message id; unique per notification, the same when Twitch sends it again. */
  messageId: string;
  subscriptionId: string;
  /** Subscription type, e.g. "channel.follow". */
  type: string;
  version: string;
  /** When Twitch sent it, milliseconds since the Unix epoch. */
  timestamp: number;
  /** Twitch's `payload.event`, unchanged. */
  event: Readonly<Record<string, unknown>>;
}

/** The parts of twitch-auth the client uses. */
export type EventSubAuth = TwitchTokenProvider & Pick<TwitchAuth, "state" | "subscribe">;

export interface EventSubDeps {
  auth: EventSubAuth;
  helix: HelixClient;
  connect: WebSocketConnect;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  /** Default EVENTSUB_URL. */
  url?: string;
}

export interface EventSub {
  /** Follows the sign-in from now on: runs while the channel account is signed in. */
  start(): void;
  /** Closes the connection and stops following the sign-in. */
  stop(): void;
  /** Declares a subscription some module needs. Returns a function that withdraws it. */
  declare(declaration: SubscriptionDeclaration): () => void;
  /** Every new notification, once. Returns an unsubscribe function. */
  onNotification(listener: (notification: TwitchNotification) => void): () => void;
  state(): TwitchConnectionState;
  /** Called after every change of state(). Returns an unsubscribe function. */
  subscribe(listener: (state: TwitchConnectionState) => void): () => void;
  /** Not signed in is fine; reconnecting, kinds Twitch turned down and a wrong PC clock are degraded; repeated failure is failed. */
  health(): HealthStatus;
  /** How far this PC's clock is ahead of Twitch's, in milliseconds; negative when behind. What Twitch calls a time is this much later here. */
  clockAhead(): number;
  /** X-01 "Try now": while waiting to reconnect, or to ask again for a kind Twitch turned down, tries at once (the wait after a failure keeps growing as before). Otherwise does nothing. */
  retryNow(): void;
}

interface Conn {
  link: WebSocketLink | null;
  /** Set by the welcome message. */
  sessionId: string | null;
  /** Opened from Twitch's reconnect URL: its subscriptions carry over. */
  resumed: boolean;
  retired: boolean;
  keepaliveMs: number;
  cancelWatchdog: (() => void) | null;
}

interface Wanted {
  key: string;
  type: string;
  version: string;
  condition: Record<string, string>;
  feature: TwitchFeature | null;
  /** Any one of these is enough; undefined: the whole feature is needed. */
  scopes: readonly string[] | undefined;
}

interface Active {
  id: string | null;
  type: string;
  version: string;
  feature: TwitchFeature | null;
}

interface Refusal {
  feature: TwitchFeature | null;
  reason: string;
  /** A missing permission: kept until the sign-in changes. Anything else is asked for again. */
  lasting: boolean;
}

type CreateOutcome = "ok" | "refused" | "transient" | "signed-out";

interface CreateBody {
  data?: { id?: unknown }[];
  total_cost?: unknown;
  max_total_cost?: unknown;
}

const keyOf = (type: string, version: string, condition: Record<string, string>): string =>
  `${type}|${version}|${JSON.stringify(Object.fromEntries(Object.entries(condition).sort(([a], [b]) => a.localeCompare(b))))}`;

function closeReason(code: number): string {
  switch (code) {
    case 4000:
      return "Twitch's event service had a problem.";
    case 4003:
      return "Twitch closed the connection because nothing was subscribed in time.";
    case 4004:
      return "The move to a new Twitch connection took too long.";
    case 4007:
      return "Twitch's link to a new connection did not work.";
    default:
      return "The connection to Twitch dropped.";
  }
}

const seconds = (ms: number): string => (ms < 2_000 ? "a second" : `${Math.round(ms / 1000)} seconds`);

/** "3 minutes", "1 hour", "2 days": how far out the PC's clock is. */
function roughly(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  const [n, unit] = minutes < 60 ? [minutes, "minute"] : minutes < 48 * 60 ? [Math.round(minutes / 60), "hour"] : [Math.round(minutes / 1440), "day"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

export function createEventSub(deps: EventSubDeps): EventSub {
  const { auth, helix, clock } = deps;
  const log = deps.logger.child("eventsub");
  const schedule = deps.schedule ?? systemSchedule;
  const baseUrl = `${deps.url ?? EVENTSUB_URL}?keepalive_timeout_seconds=${KEEPALIVE_SECONDS}`;
  const now = (): number => clock.now().getTime();

  const declarations = new Map<number, SubscriptionDeclaration>();
  let declarationSerial = 0;
  const notificationListeners = new Set<(notification: TwitchNotification) => void>();
  const stateListeners = new Set<(state: TwitchConnectionState) => void>();

  let started = false;
  let unsubscribeAuth: (() => void) | null = null;
  /** The signed-in channel's user ID; null when not signed in. */
  let user: string | null = null;
  let grantedKey = "";

  let phase: TwitchConnectionStatus = "off";
  let since = now();
  let reason: string | null = null;
  let lastEventAt: number | null = null;

  let primary: Conn | null = null;
  /** The connection opened for Twitch's reconnect message, until its welcome. */
  let successor: Conn | null = null;
  let failures = 0;
  /** Tries that have failed since the last connection that worked: that one dropping is no failed try, though it counts in `failures`. */
  let failedTries = 0;
  let cancelReconnect: (() => void) | null = null;
  /** When the scheduled reconnect is due (X-01's countdown). */
  let reconnectAt: number | null = null;
  let cancelResubscribe: (() => void) | null = null;
  let resubscribeAt = 0;
  /** Asks again for what Twitch turned down for anything but permission. */
  let cancelRefusalRetry: (() => void) | null = null;
  let refusalTries = 0;
  /** When each kind was last taken away by Twitch. */
  const revokedAt = new Map<string, number>();
  /** How far the PC's clock is ahead of Twitch's, in milliseconds; negative when behind. */
  let clockAhead = 0;
  let clockWarned = false;
  /** Events in a row that looked too old, and the smallest difference among them. */
  let tooOld = { count: 0, difference: Infinity };
  let cancelStateSoon: (() => void) | null = null;
  /** Bumped when the subscriptions' session changes, so late answers for an old one are dropped. */
  let sessionGen = 0;

  const active = new Map<string, Active>();
  const pending = new Set<string>();
  const refused = new Map<string, Refusal>();
  let totalCost = 0;
  let maxTotalCost = DEFAULT_MAX_TOTAL_COST;
  const seen = new Map<string, number>();

  let reconciling = false;
  let reconcileAgain = false;

  // ------------------------------------------------------------ registry and state

  function wanted(): Wanted[] {
    if (user === null) return [];
    const byKey = new Map<string, Wanted>();
    for (const d of declarations.values()) {
      let condition: Record<string, string>;
      try {
        condition = d.condition(user);
      } catch (err) {
        log.error("a subscription declaration could not build its condition", { type: d.type, error: err });
        continue;
      }
      const key = keyOf(d.type, d.version, condition);
      if (!byKey.has(key)) byKey.set(key, { key, type: d.type, version: d.version, condition, feature: d.feature, scopes: d.scopes });
    }
    return [...byKey.values()];
  }

  /**
   * A kind with its own scopes needs one of them, so one new scope in a feature does not stop the
   * kinds that already worked; it is reported with its feature until a sign-in adds the scope.
   */
  const permitted = (w: Wanted): boolean =>
    w.feature === null || (w.scopes && w.scopes.length > 0 ? auth.hasAnyScope("broadcaster", w.scopes) : auth.hasFeature("broadcaster", w.feature));

  function plan(): { candidates: Wanted[]; skipped: TwitchSkippedEventKind[] } {
    const candidates: Wanted[] = [];
    const skipped: TwitchSkippedEventKind[] = [];
    for (const w of wanted()) {
      const refusal = refused.get(w.key);
      if (refusal) skipped.push({ type: w.type, version: w.version, feature: refusal.feature, reason: refusal.reason });
      else if (w.feature && !permitted(w))
        skipped.push({ type: w.type, version: w.version, feature: w.feature, reason: `Needs permission for ${FEATURE_NAMES[w.feature]}.` });
      else candidates.push(w);
    }
    return { candidates, skipped };
  }

  const idleReason = (): string => (wanted().length === 0 ? IDLE_NOTHING_WANTED : IDLE_NEEDS_PERMISSION);

  function state(): TwitchConnectionState {
    return {
      state: phase,
      since,
      reason,
      active: [...active.values()].slice(0, MAX_TWITCH_EVENT_KINDS).map(({ type, version }) => ({ type, version })),
      skipped: phase === "off" ? [] : plan().skipped.slice(0, MAX_TWITCH_EVENT_KINDS),
      lastEventAt,
      nextAttemptAt: phase === "reconnecting" && cancelReconnect ? reconnectAt : null,
      attempts: failedTries,
    };
  }

  let lastPublished = "";
  function emit(): void {
    cancelStateSoon?.();
    cancelStateSoon = null;
    if (stateListeners.size === 0) return;
    const current = state();
    const text = JSON.stringify(current);
    if (text === lastPublished) return;
    lastPublished = text;
    for (const listener of [...stateListeners]) {
      try {
        listener(current);
      } catch (err) {
        log.error("a live event state listener failed", { error: err });
      }
    }
  }

  function setPhase(next: TwitchConnectionStatus, why: string | null): void {
    if (next !== phase) since = now();
    phase = next;
    reason = why;
    emit();
  }

  // ------------------------------------------------------------ connections

  function arm(conn: Conn, ms: number): void {
    conn.cancelWatchdog?.();
    conn.cancelWatchdog = schedule(() => {
      conn.cancelWatchdog = null;
      onSilence(conn);
    }, ms);
  }

  function retire(conn: Conn): void {
    if (conn.retired) return;
    conn.retired = true;
    conn.cancelWatchdog?.();
    conn.cancelWatchdog = null;
    conn.link?.close(1000);
  }

  function open(url: string, resumed: boolean): Conn {
    const conn: Conn = {
      link: null,
      sessionId: null,
      resumed,
      retired: false,
      keepaliveMs: KEEPALIVE_SECONDS * 1000 + KEEPALIVE_GRACE_MS,
      cancelWatchdog: null,
    };
    arm(conn, WELCOME_TIMEOUT_MS);
    conn.link = deps.connect(url, {
      onOpen: () => undefined,
      onMessage: (text) => onMessage(conn, text),
      onClose: (code) => onClose(conn, code),
    });
    if (conn.retired) conn.link.close(1000); // closed while connecting
    return conn;
  }

  /** What Twitch turned down or took away for anything but permission. */
  const turnedDown = (): Refusal[] => [...refused.values()].filter((r) => !r.lasting);

  /** Those may be asked for again. */
  function forgetTurnedDown(): void {
    cancelRefusalRetry?.();
    cancelRefusalRetry = null;
    for (const [key, refusal] of refused) if (!refusal.lasting) refused.delete(key);
  }

  /** Forget the subscriptions: they belonged to a session that is gone. */
  function newSession(): void {
    sessionGen++;
    active.clear();
    pending.clear();
    totalCost = 0;
    forgetTurnedDown();
    cancelResubscribe?.();
    cancelResubscribe = null;
  }

  function connectIfNeeded(): void {
    if (!started || user === null || primary || cancelReconnect) return;
    if (plan().candidates.length === 0) {
      setPhase("idle", idleReason());
      return;
    }
    primary = open(baseUrl, false);
    if (failures === 0) setPhase("connecting", null);
    else emit();
  }

  /** A connection that works, or none wanted: nothing has failed. */
  function worked(): void {
    failures = 0;
    failedTries = 0;
  }

  function lost(why: string): void {
    primary = null;
    if (successor) {
      // The old connection went before the new one said hello; the new one carries the subscriptions.
      primary = successor;
      successor = null;
      return;
    }
    newSession();
    failures++;
    if (phase !== "connected") failedTries++;
    const delay = RECONNECT_DELAYS_MS[Math.min(failures, RECONNECT_DELAYS_MS.length) - 1]!;
    reconnectAt = now() + delay;
    cancelReconnect = schedule(() => {
      cancelReconnect = null;
      reconnectAt = null;
      connectIfNeeded();
    }, delay);
    setPhase("reconnecting", `${why} Trying again in ${seconds(delay)}.`);
  }

  function teardown(): void {
    cancelReconnect?.();
    cancelReconnect = null;
    reconnectAt = null;
    for (const conn of [primary, successor]) if (conn) retire(conn);
    primary = null;
    successor = null;
    worked();
    refusalTries = 0;
    revokedAt.clear();
    newSession();
  }

  function onSilence(conn: Conn): void {
    if (conn.retired) return;
    if (conn === successor) {
      log.warn("the new Twitch event connection sent nothing; keeping the old one");
      retire(conn);
      successor = null;
      return;
    }
    if (conn !== primary) return;
    log.warn("no message from Twitch's event service in time; reconnecting", { ms: conn.sessionId ? conn.keepaliveMs : WELCOME_TIMEOUT_MS });
    retire(conn);
    lost("Twitch went quiet.");
  }

  function onClose(conn: Conn, code: number): void {
    if (conn.retired) return;
    conn.retired = true;
    conn.cancelWatchdog?.();
    conn.cancelWatchdog = null;
    if (conn === successor) {
      log.warn("the new Twitch event connection closed before it was ready", { code });
      successor = null;
      return;
    }
    if (conn !== primary) return;
    log.info("Twitch event connection closed", { code });
    lost(closeReason(code));
  }

  function onMessage(conn: Conn, text: string): void {
    if (conn.retired) return;
    arm(conn, conn.sessionId ? conn.keepaliveMs : WELCOME_TIMEOUT_MS);
    const message = parseMessage(text);
    if (!message) {
      log.debug("ignored a message from Twitch's event service that did not match its documented shape");
      return;
    }
    // These two are sent as they are made, so they say what Twitch's clock shows now.
    if (message.timestamp !== null && (message.kind === "welcome" || message.kind === "keepalive")) setClock(now() - message.timestamp);
    switch (message.kind) {
      case "welcome":
        return welcomed(conn, message.sessionId, message.keepaliveSeconds);
      case "keepalive":
        return;
      case "reconnect":
        if (conn !== primary || successor) return;
        if (!isTwitchEventSubUrl(message.reconnectUrl)) {
          log.warn("ignored a reconnect link that is not Twitch's event service");
          return;
        }
        log.info("Twitch asked ShowSteward to move to a new event connection");
        successor = open(message.reconnectUrl, true);
        return;
      case "notification":
        return deliver(message);
      case "revocation":
        return revoked(message);
    }
  }

  function welcomed(conn: Conn, sessionId: string, keepaliveSeconds: number | null): void {
    if (conn.sessionId) return;
    conn.sessionId = sessionId;
    conn.keepaliveMs = (keepaliveSeconds ?? KEEPALIVE_SECONDS) * 1000 + KEEPALIVE_GRACE_MS;
    arm(conn, conn.keepaliveMs);
    if (conn === successor) {
      // Only now, with the new connection ready, is the old one closed. Its subscriptions moved across.
      const old = primary;
      primary = conn;
      successor = null;
      if (old) retire(old);
      log.info("moved to the new Twitch event connection");
      emit();
      return;
    }
    if (conn !== primary) return;
    if (conn.resumed) {
      worked();
      setPhase("connected", null);
      return;
    }
    log.info("Twitch event connection open; subscribing");
    newSession();
    requestReconcile();
  }

  // ------------------------------------------------------------ messages

  function setClock(ahead: number): void {
    clockAhead = ahead;
    tooOld = { count: 0, difference: Infinity };
    const far = Math.abs(ahead) >= CLOCK_WARN_MS;
    if (far && !clockWarned) log.warn("this computer's clock is not the same as Twitch's", { aheadMs: ahead });
    clockWarned = far;
  }

  /** De-duplicates by message id and drops messages older than Twitch's 10 minutes, by Twitch's clock. */
  function accept(message: EventSubMessage): boolean {
    if (seen.has(message.id)) {
      log.debug("dropped a repeated Twitch message");
      return false;
    }
    const difference = message.timestamp === null ? null : now() - message.timestamp;
    if (difference !== null && difference - clockAhead > MAX_MESSAGE_AGE_MS) {
      tooOld = { count: tooOld.count + 1, difference: Math.min(tooOld.difference, difference) };
      if (tooOld.count < CLOCK_MOVED_AFTER) {
        log.warn("dropped a Twitch message older than 10 minutes");
        return false;
      }
      // On a busy channel no keepalive comes to correct the clock, so the events themselves do.
      setClock(tooOld.difference);
    }
    tooOld = { count: 0, difference: Infinity };
    seen.set(message.id, now());
    if (seen.size > SEEN_LIMIT) seen.delete(seen.keys().next().value!);
    return true;
  }

  function deliver(message: Extract<EventSubMessage, { kind: "notification" }>): void {
    if (!accept(message)) return;
    lastEventAt = now();
    const notification: TwitchNotification = {
      messageId: message.id,
      subscriptionId: message.subscription.id,
      type: message.subscription.type,
      version: message.subscription.version,
      timestamp: message.timestamp ?? lastEventAt,
      event: message.event,
    };
    for (const listener of [...notificationListeners]) {
      try {
        listener(notification);
      } catch (err) {
        log.error("a live event listener failed", { type: notification.type, error: err });
      }
    }
    cancelStateSoon ??= schedule(() => {
      cancelStateSoon = null;
      emit();
    }, EVENT_STATE_EVERY_MS);
  }

  function revoked(message: Extract<EventSubMessage, { kind: "revocation" }>): void {
    if (!accept(message)) return;
    const { id, type, version, status } = message.subscription;
    const found = [...active].find(([, a]) => a.id === id) ?? [...active].find(([, a]) => a.type === type && a.version === version);
    log.warn("Twitch revoked a live event subscription", { type, version, status });
    if (!found) return;
    const [key, sub] = found;
    active.delete(key);
    refused.set(key, { feature: status === "authorization_revoked" ? sub.feature : null, reason: revocationReason(status), lasting: false });
    // Twitch can end what an older token made when a permission is added, so it is asked for again
    // soon; a permission that has really gone answers that with a lasting refusal.
    const again = revokedAt.get(key);
    revokedAt.set(key, now());
    if (again === undefined || now() - again > REVOKED_AGAIN_MS) scheduleRefusalRetry(RESUBSCRIBE_SOON_MS);
    else if (!cancelRefusalRetry) scheduleRefusalRetry();
    emit();
  }

  // ------------------------------------------------------------ subscriptions

  function requestReconcile(): void {
    if (reconciling) {
      reconcileAgain = true;
      return;
    }
    reconciling = true;
    void (async () => {
      try {
        do {
          reconcileAgain = false;
          await reconcile();
        } while (reconcileAgain);
      } catch (err) {
        log.error("live event subscriptions could not be updated", { error: err });
      } finally {
        reconciling = false;
      }
    })();
  }

  /** Asks again for what Twitch turned down: after `ms`, or after the next of the growing waits. */
  function scheduleRefusalRetry(ms?: number): void {
    cancelRefusalRetry?.();
    const wait = ms ?? REFUSAL_RETRY_MS[Math.min(refusalTries++, REFUSAL_RETRY_MS.length - 1)]!;
    cancelRefusalRetry = schedule(() => {
      forgetTurnedDown();
      requestReconcile();
    }, wait);
  }

  function scheduleResubscribe(ms: number): void {
    const at = now() + ms;
    if (cancelResubscribe && resubscribeAt <= at) return;
    cancelResubscribe?.();
    resubscribeAt = at;
    cancelResubscribe = schedule(() => {
      cancelResubscribe = null;
      requestReconcile();
    }, ms);
  }

  async function reconcile(): Promise<void> {
    const sessionId = primary?.sessionId;
    if (!primary || !sessionId || user === null) return;
    const gen = sessionGen;
    const { candidates } = plan();
    const keep = new Set(candidates.map((c) => c.key));

    // Withdrawn, or no longer permitted: delete on Twitch (best effort).
    for (const [key, sub] of [...active]) {
      if (keep.has(key)) continue;
      active.delete(key);
      if (sub.id) {
        helix
          // Safe to repeat: deleting an already deleted subscription changes nothing.
          .request("broadcaster", { method: "DELETE", path: "eventsub/subscriptions", query: { id: sub.id }, retryServerError: true })
          .catch((err: unknown) => log.debug("could not delete a live event subscription", { type: sub.type, error: err }));
      }
    }

    const toCreate = candidates.filter((c) => !active.has(c.key) && !pending.has(c.key));
    let transient = false;
    let signedOut = false;
    for (let i = 0; i < toCreate.length; i += CREATE_BATCH) {
      const outcomes = await Promise.all(toCreate.slice(i, i + CREATE_BATCH).map((w) => create(w, sessionId, gen)));
      if (gen !== sessionGen) return;
      // The sign-in listener takes it from here; should it hear nothing, this is tried again later.
      if (outcomes.includes("signed-out")) {
        signedOut = true;
        break;
      }
      if (outcomes.includes("transient")) transient = true;
    }
    if (gen !== sessionGen) return;
    if (toCreate.length > 0) log.info("live event subscriptions updated", { active: active.size, skipped: plan().skipped.length });

    const down = turnedDown();
    if (active.size > 0) {
      worked();
      if (down.length > 0) {
        if (!cancelRefusalRetry) scheduleRefusalRetry();
      } else if (![...revokedAt.values()].some((at) => now() - at <= REVOKED_AGAIN_MS)) refusalTries = 0;
      setPhase("connected", null);
    }
    if (signedOut) scheduleResubscribe(RESUBSCRIBE_LATER_MS);
    else if (transient) scheduleResubscribe(active.size === 0 ? RESUBSCRIBE_SOON_MS : RESUBSCRIBE_LATER_MS);
    else if (active.size === 0 && plan().candidates.length === 0) {
      // Nothing left that ShowSteward may listen for: close rather than let Twitch close an unused connection.
      const conn = primary;
      if (conn) retire(conn);
      if (down[0]) {
        // Twitch turned down everything left, but not for good: start over after a wait.
        if (successor) retire(successor);
        successor = null;
        lost(down[0].reason);
        return;
      }
      primary = null;
      newSession();
      setPhase("idle", idleReason());
      return;
    }
    emit();
  }

  async function create(w: Wanted, sessionId: string, gen: number): Promise<CreateOutcome> {
    const refuse = (feature: TwitchFeature | null, why: string, lasting = false): CreateOutcome => {
      if (gen === sessionGen) refused.set(w.key, { feature, reason: why, lasting });
      return "refused";
    };
    // Twitch's limits: 300 subscriptions per connection, total cost 10 (a type that needs no permission may cost 1).
    if (active.size >= MAX_PER_CONNECTION || totalCost + (w.feature === null ? 1 : 0) > maxTotalCost) return refuse(null, LIMIT_REASON);
    pending.add(w.key);
    try {
      const { body } = await helix.request<CreateBody | null>("broadcaster", {
        method: "POST",
        path: "eventsub/subscriptions",
        body: { type: w.type, version: w.version, condition: w.condition, transport: { method: "websocket", session_id: sessionId } },
        // A kind with its own scopes was checked against them in plan(); the whole feature is not needed.
        feature: w.scopes && w.scopes.length > 0 ? undefined : (w.feature ?? undefined),
        // Safe to repeat: if the first try did subscribe, Twitch answers the repeat with 409, counted as done below.
        retryServerError: true,
      });
      if (gen !== sessionGen) return "ok";
      const id = body?.data?.[0]?.id;
      active.set(w.key, { id: typeof id === "string" ? id : null, type: w.type, version: w.version, feature: w.feature });
      if (typeof body?.total_cost === "number") totalCost = body.total_cost;
      if (typeof body?.max_total_cost === "number" && body.max_total_cost > 0) maxTotalCost = body.max_total_cost;
      return "ok";
    } catch (err) {
      if (gen !== sessionGen) return "ok";
      if (!(err instanceof TwitchApiError)) {
        log.error("subscribing to a live event failed", { type: w.type, error: err });
        return "transient";
      }
      switch (err.code) {
        case "not-signed-in":
          return "signed-out";
        case "missing-permission":
          return refuse(w.feature, w.feature ? `Needs permission for ${FEATURE_NAMES[w.feature]}.` : REFUSED_PERMISSION, true);
        case "rate-limited":
        case "twitch-unavailable":
          return "transient";
        case "request-failed":
          // 409: already subscribed on this connection (V1 also counted this as success).
          if (err.status === 409) {
            active.set(w.key, { id: null, type: w.type, version: w.version, feature: w.feature });
            return "ok";
          }
          // "subscription missing proper authorization". Any other 403 is not about permission.
          if (err.status === 403 && w.feature && /authori[sz]ation|scope/i.test(err.detail ?? "")) return refuse(w.feature, REFUSED_PERMISSION, true);
          if (err.status === 429) return refuse(null, /websocket transports/i.test(err.detail ?? "") ? TOO_MANY_CONNECTIONS : LIMIT_REASON);
          // A 400 about the session is a race with a closing connection, not a refusal.
          if (err.status === 400 && /session|transport/i.test(err.detail ?? "")) return "transient";
          log.warn("Twitch refused a live event subscription", { type: w.type, version: w.version, status: err.status, detail: err.detail });
          return refuse(null, NOT_ACCEPTED);
      }
    } finally {
      pending.delete(w.key);
    }
  }

  // ------------------------------------------------------------ sign-in

  function onAuth(current: TwitchAuthState): void {
    if (!started) return;
    const b = current.broadcaster;
    const next = current.available && b.status === "signed-in" && b.account ? b.account.userId : null;
    const granted = b.granted.join(",");
    if (next !== user) {
      teardown();
      user = next;
      refused.clear();
      grantedKey = granted;
      if (user === null) {
        log.info("live events off: the channel account is not signed in");
        setPhase("off", null);
      } else connectIfNeeded();
      return;
    }
    if (user === null) return;
    if (granted !== grantedKey) {
      // Permissions changed (added, usually): try again what was refused, and subscribe to what is now allowed.
      grantedKey = granted;
      refused.clear();
      log.info("Twitch permissions changed; checking live event subscriptions");
    }
    if (primary?.sessionId) requestReconcile();
    else connectIfNeeded();
    emit();
  }

  // ------------------------------------------------------------ the public surface

  return {
    start() {
      if (started) return;
      started = true;
      unsubscribeAuth = auth.subscribe(onAuth);
      onAuth(auth.state());
    },

    stop() {
      if (!started) return;
      started = false;
      unsubscribeAuth?.();
      unsubscribeAuth = null;
      cancelStateSoon?.();
      cancelStateSoon = null;
      teardown();
      user = null;
      setPhase("off", null);
    },

    declare(declaration) {
      const id = ++declarationSerial;
      declarations.set(id, declaration);
      if (primary?.sessionId) requestReconcile();
      else connectIfNeeded();
      emit();
      return () => {
        if (!declarations.delete(id)) return;
        if (primary?.sessionId) requestReconcile();
        emit();
      };
    },

    onNotification(listener) {
      notificationListeners.add(listener);
      return () => notificationListeners.delete(listener);
    },

    state,

    subscribe(listener) {
      stateListeners.add(listener);
      return () => stateListeners.delete(listener);
    },

    retryNow() {
      if (!cancelReconnect) {
        // Connected, with a kind Twitch turned down: ask for it again now.
        if (!primary?.sessionId || turnedDown().length === 0) return;
        log.info("asking Twitch again for the live events it turned down, as asked");
        forgetTurnedDown();
        requestReconcile();
        return;
      }
      cancelReconnect();
      cancelReconnect = null;
      reconnectAt = null;
      log.info("trying Twitch's live events again now, as asked");
      connectIfNeeded();
      emit();
    },

    clockAhead: () => clockAhead,

    health() {
      switch (phase) {
        case "off":
          return { state: "off", off: "not-set-up", reason: "Live events start when your Twitch channel is connected." };
        case "idle":
          return { state: "ok", reason: reason ?? idleReason() };
        case "connecting":
          return { state: "ok", reason: "Connecting to Twitch for live events." };
        case "connected": {
          const kinds = (n: number): string => `${n} ${n === 1 ? "kind" : "kinds"}`;
          const receiving = `Receiving live events from Twitch (${kinds(active.size)}).`;
          const down = turnedDown();
          if (down[0]) {
            return { state: "degraded", reason: `${receiving} ${kinds(down.length)} can't be received: ${down[0].reason} ShowSteward keeps asking.` };
          }
          if (Math.abs(clockAhead) >= CLOCK_WARN_MS) {
            return {
              state: "degraded",
              reason: `This computer's clock is about ${roughly(Math.abs(clockAhead))} ${clockAhead > 0 ? "fast" : "slow"}. Events still arrive, but times and countdowns will be wrong. Turn on setting the time automatically in its date and time settings.`,
            };
          }
          const waiting = plan().skipped.length;
          const note = waiting > 0 ? ` ${waiting} more ${waiting === 1 ? "kind is" : "kinds are"} waiting for a permission.` : "";
          return { state: "ok", reason: `${receiving}${note}` };
        }
        case "reconnecting":
          return failures >= FAILED_AFTER
            ? {
                state: "failed",
                reason:
                  `ShowSteward has not been able to reach Twitch's live events for a while, so alerts and chat are paused. It keeps trying. ${reason ?? ""}`.trim(),
              }
            : { state: "degraded", reason: `Reconnecting to Twitch's live events. ${reason ?? ""}`.trim() };
      }
    },
  };
}
