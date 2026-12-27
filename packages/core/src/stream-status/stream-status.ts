/**
 * Stream status: whether the signed-in channel is live.
 *
 * - When it starts, when the channel account signs in, and whenever the live event connection
 *   comes back, it asks Helix once (`GET /streams?user_id=`), so a ShowSteward started mid-stream
 *   knows. EventSub's `stream.online` and `stream.offline` keep it current from then on.
 * - A failed check changes nothing, is logged once, and is tried again with backoff.
 * - A check that contradicts what ShowSteward already knew is asked once more before it counts,
 *   because Twitch's stream list can trail a stream starting or ending by a little. Within five
 *   minutes of a stream.online or stream.offline notification it is asked again instead of
 *   overturning that fresher news.
 * - Each real change calls `setLive` (the engine's) and publishes `stream.started` or
 *   `stream.ended` on the bus once. `stream.started` says whether it is a new stream or the last
 *   one back after a drop (./last-stream.ts, saved, so a restart gives the same answer).
 * - A stream found already running after start or sign-in is announced only when it is a new one,
 *   as `late`: what starts afresh with each stream does so then, but it is not the stream starting,
 *   so rules and messages "when the stream starts" stay quiet.
 * - Signing out returns the state to unknown.
 */
import type { TwitchConnectionState, TwitchConnectionStatus } from "@showsteward/protocol";
import type { HealthStatus } from "../diagnostics/index.js";
import type { EventBus } from "../engine/index.js";
import type { EventSub, SubscriptionDeclaration, TwitchNotification } from "../eventsub/index.js";
import { TwitchApiError, type HelixClient, type HelixPage } from "../helix/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import type { TwitchAuth } from "../twitch-auth/index.js";
import { isNewStream, SAME_START_MS, titleLastTime, type LastStream } from "./last-stream.js";

/** Bus events from here carry this source. */
export const STREAM_STATUS_SOURCE = "twitch";
/** Waits before each new check after a failed one; the last repeats. */
export const CHECK_RETRY_DELAYS_MS: readonly number[] = [5_000, 15_000, 30_000, 60_000, 120_000, 300_000];
/** A check that contradicts the known state is asked again after this long before it counts. */
export const CONFIRM_AFTER_MS = 60_000;
/**
 * For this long after a stream.online or stream.offline notification, a check that contradicts it
 * is asked again rather than believed: the notification is fresher than Twitch's stream list.
 */
export const TRUST_NOTIFICATION_MS = 5 * 60_000;
/** How often a running stream is noted as still running. */
export const STILL_LIVE_EVERY_MS = 60_000;

/**
 * What this module needs from Twitch's event service. Twitch requires no permission for either
 * (docs/v2/archive/research/01-twitch.md, event catalogue and section 9).
 */
export const STREAM_STATUS_SUBSCRIPTIONS: readonly SubscriptionDeclaration[] = [
  { type: "stream.online", version: "1", condition: (id) => ({ broadcaster_user_id: id }), feature: null },
  { type: "stream.offline", version: "1", condition: (id) => ({ broadcaster_user_id: id }), feature: null },
];

/** Why the state is unknown. */
export type StreamUnknownReason =
  /** start() has not been called, or stop() has. */
  | "stopped"
  /** No channel account is signed in. */
  | "signed-out"
  /** Asking Twitch. */
  | "checking"
  /** Asking Twitch failed; it is asked again by itself. */
  | "check-failed";

export type StreamStatusState =
  | { state: "unknown"; reason: StreamUnknownReason }
  | { state: "offline" }
  /** `startedAt`: when Twitch says the stream went live, milliseconds since the Unix epoch. */
  | { state: "live"; startedAt: number };

export interface StreamStatusDeps {
  auth: Pick<TwitchAuth, "state" | "subscribe">;
  eventSub: Pick<EventSub, "declare" | "onNotification" | "state" | "subscribe">;
  helix: Pick<HelixClient, "request">;
  bus: Pick<EventBus, "publish">;
  /** The engine's: true live, false offline, null unknown. Called on each change. */
  setLive: (live: boolean | null) => void;
  /** Where the last stream is kept between runs (`streamStatusArea`). Default: only while running. */
  memory?: { load(): LastStream | null; save(last: LastStream): void };
  /** The channel's title as last seen, or null. Kept with the last stream. */
  title?: () => string | null;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
}

export interface StreamStatus {
  /** Declares the two event kinds, follows sign-in and the event connection, and asks Twitch. Never throws. Calling it again does nothing. */
  start(): void;
  /** Cancels every timer and check, withdraws the declarations, and returns to unknown. */
  stop(): void;
  state(): StreamStatusState;
  /** Called after every change of state(). Returns an unsubscribe function. */
  subscribe(listener: (state: StreamStatusState) => void): () => void;
  /** The last stream of the signed-in channel, the one running included; null when none is known. */
  last(): LastStream | null;
  /** The title the channel's last stream ended with (./last-stream.ts). */
  titleLastTime(): string | null;
  health(): HealthStatus;
}

interface StreamRow {
  user_id?: unknown;
  started_at?: unknown;
}

type Known = Exclude<StreamStatusState, { state: "unknown" }>;

const NOT_KNOWN = "ShowSteward does not know yet whether your stream is live";

/** Twitch's RFC 3339 time as milliseconds since the Unix epoch, or null. */
function parseTime(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && ms >= 0 ? Math.trunc(ms) : null;
}

function failureWords(err: unknown): string {
  if (err instanceof TwitchApiError) {
    if (err.code === "twitch-unavailable") return "Twitch could not be reached";
    if (err.code === "rate-limited") return "Twitch asked ShowSteward to slow down";
  }
  return "Twitch did not give a usable answer";
}

export function createStreamStatus(deps: StreamStatusDeps): StreamStatus {
  const { auth, eventSub, helix, bus } = deps;
  const log = deps.logger.child("stream-status");
  const schedule = deps.schedule ?? systemSchedule;
  const now = (): number => deps.clock.now().getTime();

  const listeners = new Set<(state: StreamStatusState) => void>();
  let started = false;
  const cleanups: (() => void)[] = [];
  /** The signed-in channel's user ID; null when not signed in. */
  let user: string | null = null;
  let connection: TwitchConnectionStatus = "off";
  let current: StreamStatusState = { state: "unknown", reason: "stopped" };
  let live: boolean | null = null;
  /** Bumped by anything that makes an answer in flight out of date. */
  let generation = 0;
  let failures = 0;
  let lastFailure = "";
  let cancelTimer: (() => void) | null = null;
  /** When the last stream.online or stream.offline notification arrived; null when none has for this account. */
  let notifiedAt: number | null = null;
  let remembered: LastStream | null = null;
  let cancelStillLive: (() => void) | null = null;

  function cancelPending(): void {
    generation++;
    cancelTimer?.();
    cancelTimer = null;
  }

  function emit(): void {
    const state = { ...current };
    for (const listener of [...listeners]) {
      try {
        listener(state);
      } catch (err) {
        log.error("a stream status listener failed", { error: err });
      }
    }
  }

  function setState(next: StreamStatusState): void {
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    current = next;
    const nextLive = next.state === "unknown" ? null : next.state === "live";
    if (nextLive !== live) {
      live = nextLive;
      try {
        deps.setLive(nextLive);
      } catch (err) {
        log.error("could not tell the rule engine whether the stream is live", { error: err });
      }
    }
    emit();
  }

  function unknown(reason: StreamUnknownReason): void {
    stopNoting();
    setState({ state: "unknown", reason });
  }

  function remember(last: LastStream): void {
    remembered = last;
    try {
      deps.memory?.save(last);
    } catch (err) {
      log.warn("could not save when the stream was last live", { error: err });
    }
  }

  const titleNow = (): string | null => deps.title?.()?.slice(0, 500) || null;

  /** The stream is live at this moment: noted, and again every minute while that stays certain. */
  function noteStillLive(): void {
    stopNoting();
    if (current.state !== "live" || !remembered) return;
    const at = now();
    remember({ ...remembered, seenAt: at, title: titleNow() ?? remembered.title });
    cancelStillLive = schedule(() => {
      cancelStillLive = null;
      // After the PC slept, or with no connection to Twitch, whether it still runs has to be asked.
      const onTime = now() - at < 3 * STILL_LIVE_EVERY_MS;
      if (onTime && connection === "connected") noteStillLive();
      else if (cancelTimer === null) check();
    }, STILL_LIVE_EVERY_MS);
  }

  function stopNoting(): void {
    cancelStillLive?.();
    cancelStillLive = null;
  }

  function publish(type: "stream.started" | "stream.ended", payload: Record<string, unknown>, timestamp: number | undefined): void {
    const result = bus.publish({ type, source: STREAM_STATUS_SOURCE, payload, timestamp });
    if (!result.ok) log.warn("could not publish the stream change", { reason: result.error });
  }

  /**
   * What Twitch says now: `told` by a notification as it happened, or found by asking. Each stream's
   * start is published once, and so is its end.
   */
  function apply(next: Known, told: boolean, timestamp?: number): void {
    const previous = current;
    if (next.state === "offline") {
      if (previous.state === "offline") return;
      stopNoting();
      setState(next);
      const announced = told || previous.state === "live";
      log.info("the stream is offline", { announced });
      if (!announced) return;
      if (remembered && remembered.channel === user && remembered.endedAt === null)
        remember({ ...remembered, endedAt: timestamp ?? now(), title: titleNow() ?? remembered.title });
      publish("stream.ended", {}, timestamp);
      return;
    }
    // Live before and now: the same stream, unless Twitch says this one started later (its end was missed).
    if (previous.state === "live" && next.startedAt - previous.startedAt <= SAME_START_MS) return noteStillLive();
    const channel = user ?? "";
    const newStream = isNewStream(remembered, channel, next.startedAt);
    const before = remembered?.channel === channel ? remembered : null;
    const since = newStream || !before ? next.startedAt : before.since;
    const titleBefore = (newStream ? before?.title : before?.titleBefore) ?? null;
    remember({
      channel,
      startedAt: next.startedAt,
      since,
      endedAt: null,
      seenAt: now(),
      title: titleNow() ?? (newStream ? null : (before?.title ?? null)),
      titleBefore,
    });
    setState(next);
    noteStillLive();
    const late = !told && previous.state !== "offline";
    log.info("the stream is live", { announced: newStream || !late, newStream, late });
    if (newStream || !late) publish("stream.started", { startedAt: next.startedAt, newStream, late }, timestamp);
  }

  // ------------------------------------------------------------ asking Helix

  async function ask(channel: string): Promise<Known> {
    const { body } = await helix.request<HelixPage<StreamRow> | null>("broadcaster", { path: "streams", query: { user_id: channel } });
    if (!body || !Array.isArray(body.data)) throw new Error("Twitch's stream list was not in the documented shape");
    const row = body.data.find((r) => r.user_id === channel);
    if (!row) return { state: "offline" };
    return { state: "live", startedAt: parseTime(row.started_at) ?? (current.state === "live" ? current.startedAt : now()) };
  }

  /** `confirming`: this is the second ask after a contradiction. */
  function check(confirming = false): void {
    const channel = user;
    if (!started || channel === null) return;
    cancelPending();
    const gen = generation;
    if (current.state === "unknown" && current.reason !== "check-failed") unknown("checking");
    void ask(channel).then(
      (answer) => {
        if (gen !== generation) return;
        if (failures > 0) log.info("asked Twitch again and got an answer", { failures });
        failures = 0;
        if (current.state === "unknown") return apply(answer, false);
        if (answer.state === current.state) return apply(answer, false);
        // Twitch's list can trail a change: ask once more before believing it, and keep asking
        // while a notification saying otherwise is recent.
        const notificationFresh = notifiedAt !== null && now() - notifiedAt < TRUST_NOTIFICATION_MS;
        if (!confirming || notificationFresh) {
          cancelTimer = schedule(() => {
            cancelTimer = null;
            check(true);
          }, CONFIRM_AFTER_MS);
          return;
        }
        apply(answer, false);
      },
      (err: unknown) => {
        if (gen !== generation) return;
        if (err instanceof TwitchApiError && err.code === "not-signed-in") return; // the sign-in listener takes it from here
        failures++;
        lastFailure = failureWords(err);
        const base = CHECK_RETRY_DELAYS_MS[Math.min(failures, CHECK_RETRY_DELAYS_MS.length) - 1]!;
        const delay = Math.max(base, err instanceof TwitchApiError ? (err.retryAfterMs ?? 0) : 0);
        if (failures === 1) log.warn("could not ask Twitch whether the stream is live; trying again", { error: err, delayMs: delay });
        else log.debug("asking Twitch whether the stream is live failed again", { failures, delayMs: delay });
        if (current.state === "unknown") unknown("check-failed");
        cancelTimer = schedule(() => {
          cancelTimer = null;
          check(confirming);
        }, delay);
      },
    );
  }

  // ------------------------------------------------------------ listeners

  function onAuth(): void {
    if (!started) return;
    const state = auth.state();
    const b = state.broadcaster;
    const next = state.available && b.status === "signed-in" && b.account ? b.account.userId : null;
    if (next === user) return;
    user = next;
    cancelPending();
    failures = 0;
    notifiedAt = null;
    if (user === null) {
      log.info("stream status unknown: the channel account is not signed in");
      unknown("signed-out");
      return;
    }
    unknown("checking");
    check();
  }

  function onConnection(state: TwitchConnectionState): void {
    const previous = connection;
    connection = state.state;
    // Back after a gap (or connected for the first time): events may have been missed meanwhile.
    if (connection === "connected" && previous !== "connected") check();
  }

  function onNotification(n: TwitchNotification): void {
    if (!started || user === null || n.version !== "1") return;
    if (n.type !== "stream.online" && n.type !== "stream.offline") return;
    const broadcaster = n.event.broadcaster_user_id;
    if (typeof broadcaster === "string" && broadcaster !== user) {
      log.debug("ignored a stream change for another channel");
      return;
    }
    // Fresher than any answer in flight, and settles what a retry or a second ask was for.
    cancelPending();
    failures = 0;
    notifiedAt = now();
    const timestamp = Number.isFinite(n.timestamp) && n.timestamp >= 0 ? Math.trunc(n.timestamp) : undefined;
    if (n.type === "stream.online") apply({ state: "live", startedAt: parseTime(n.event.started_at) ?? timestamp ?? now() }, true, timestamp);
    else apply({ state: "offline" }, true, timestamp);
  }

  // ------------------------------------------------------------ the public surface

  return {
    start() {
      if (started) return;
      started = true;
      user = null;
      remembered = deps.memory?.load() ?? null;
      try {
        for (const declaration of STREAM_STATUS_SUBSCRIPTIONS) cleanups.push(eventSub.declare(declaration));
        cleanups.push(eventSub.onNotification(onNotification));
        connection = eventSub.state().state;
        cleanups.push(eventSub.subscribe(onConnection));
        cleanups.push(auth.subscribe(onAuth));
        unknown("signed-out");
        onAuth();
      } catch (err) {
        log.error("stream status could not start following Twitch", { error: err });
      }
    },

    stop() {
      if (!started) return;
      started = false;
      cancelPending();
      for (const cleanup of cleanups.splice(0)) cleanup();
      user = null;
      failures = 0;
      unknown("stopped");
    },

    state: () => ({ ...current }),

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    last: () => (remembered && remembered.channel === user ? { ...remembered } : null),
    titleLastTime: () => titleLastTime(remembered, user, now()),

    health() {
      switch (current.state) {
        case "live":
          return { state: "ok", reason: "Your stream is live." };
        case "offline":
          return { state: "ok", reason: "Your stream is offline." };
        case "unknown":
          switch (current.reason) {
            case "stopped":
              return { state: "degraded", reason: `${NOT_KNOWN}, because the live check is not running.` };
            case "signed-out":
              return { state: "off", off: "not-set-up", reason: `${NOT_KNOWN}, because your Twitch channel is not connected.` };
            case "checking":
              return { state: "ok", reason: `${NOT_KNOWN}. It is asking Twitch now.` };
            case "check-failed":
              return { state: "degraded", reason: `${NOT_KNOWN}, because ${lastFailure}. It keeps trying by itself.` };
          }
      }
    },
  };
}
