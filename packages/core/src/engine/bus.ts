/**
 * The event bus: typed publish and subscribe inside the Core (task 5.1).
 *
 * - Validation at the edge: the envelope is checked against the protocol's event schema and the
 *   payload against the catalogue, so subscribers only ever see good events. A refused event is
 *   reported to the publisher with a plain reason and never delivered.
 * - Each delivered event is a frozen copy: one subscriber cannot change what the next one sees.
 * - A subscriber that throws, or returns a promise that rejects, is logged and counted; the
 *   others still get the event.
 * - Events published from inside a subscriber are queued and delivered after the current one, so
 *   every subscriber sees events in the same order.
 * - The most recent events are kept in a bounded buffer for the activity view and test replays.
 */
import { randomUUID } from "node:crypto";
import { checkSize, fail, ok, parseWith, streamEventSchema, type Result, type StreamEvent } from "@showsteward/protocol";
import type { Clock, Logger } from "../ports/index.js";
import type { EventCatalogue } from "./events.js";

/** Largest payload the bus accepts, as JSON. Events are small facts, not files. */
export const MAX_EVENT_PAYLOAD_BYTES = 64 * 1024;
export const DEFAULT_RECENT_EVENTS = 200;

export interface PublishInput {
  type: string;
  /** Where it came from: "twitch", "kofi", "timer", "manual", ... */
  source: string;
  payload: unknown;
  /** Generated when absent. */
  id?: string;
  /** Milliseconds since the Unix epoch; the clock's time when absent. */
  timestamp?: number;
}

export interface PublishOptions {
  /** A test run (task 5.5): rules still match, but actions are told to cause no outside effects. */
  test?: boolean;
  /**
   * Holds back what it would set off (decision record 51), while every list and total still hears it:
   * - "alerts": no alert plays; the streamer's own rules run. A donation under the smallest amount.
   * - "everything": no rule runs. A donation made while ShowSteward was closed.
   * - "later": rules that show an alert wait until `Engine.handleAlerts`; the others run. A donation that came late.
   */
  quiet?: Quiet;
  /** Made by rehearsal's pretend audience (D-47, decision record 58): it plays and runs, but nothing keeps it. */
  rehearsal?: boolean;
  /**
   * What set it off, as the rule engine's chain: ids of the rules (or of ShowSteward's own movers, such as the running
   * order's "running-order") that led to it, outermost first. A rule it starts can't start any of them again, and the
   * running order won't move for it (decision record 55). Absent: nothing of ours.
   */
  chain?: readonly string[];
}

export type Quiet = "alerts" | "everything" | "later";

export interface DeliveryMeta {
  readonly test: boolean;
  readonly quiet?: Quiet;
  readonly rehearsal?: boolean;
  /** See PublishOptions.chain. */
  readonly chain?: readonly string[];
}

export type BusListener = (event: StreamEvent, meta: DeliveryMeta) => void | Promise<void>;

export interface SubscribeFilter {
  /** Only these event types. All types when absent. */
  types?: readonly string[];
}

export interface RecentEvent {
  readonly event: StreamEvent;
  readonly test: boolean;
  readonly quiet?: Quiet;
  readonly rehearsal?: boolean;
  readonly chain?: readonly string[];
}

export interface BusStats {
  published: number;
  rejected: number;
  listenerFailures: number;
  /** The last refusal's reason, for health and diagnostics. */
  lastRejection: string | null;
}

export interface EventBus {
  /** Validates, then delivers to every matching subscriber. Returns the event as delivered, or why it was refused. */
  publish(input: PublishInput, options?: PublishOptions): Result<StreamEvent>;
  subscribe(listener: BusListener, filter?: SubscribeFilter): () => void;
  /** The most recent delivered events, oldest first. */
  recent(limit?: number): RecentEvent[];
  stats(): BusStats;
}

export interface EventBusDeps {
  clock: Clock;
  logger: Logger;
  /** Payload schemas by type. Without one, any JSON object payload is accepted (tests, early wiring). */
  catalogue?: EventCatalogue;
  /** How many recent events to keep. */
  recentLimit?: number;
  newId?: () => string;
}

interface Subscription {
  listener: BusListener;
  types: ReadonlySet<string> | null;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** A plain JSON copy (drops functions and `__proto__` keys), or a reason it is not JSON. */
function jsonCopy(value: unknown): Result<unknown> {
  let text: string | undefined;
  try {
    text = JSON.stringify(value);
  } catch {
    return fail("payload is not plain data");
  }
  if (text === undefined) return fail("payload is missing");
  const size = checkSize(text, MAX_EVENT_PAYLOAD_BYTES);
  if (!size.ok) return fail(`payload is too large (limit ${MAX_EVENT_PAYLOAD_BYTES / 1024} KB)`);
  return ok(JSON.parse(text, (key, v: unknown) => (key === "__proto__" ? undefined : v)) as unknown);
}

export function createEventBus(deps: EventBusDeps): EventBus {
  const log = deps.logger.child("events");
  const recentLimit = Math.max(0, deps.recentLimit ?? DEFAULT_RECENT_EVENTS);
  const newId = deps.newId ?? randomUUID;
  const subscriptions = new Set<Subscription>();
  const recent: RecentEvent[] = [];
  const queue: RecentEvent[] = [];
  let draining = false;
  const stats: BusStats = { published: 0, rejected: 0, listenerFailures: 0, lastRejection: null };

  const reject = (type: unknown, reason: string): Result<StreamEvent> => {
    stats.rejected++;
    stats.lastRejection = reason;
    log.warn("event refused", { type: typeof type === "string" ? type.slice(0, 64) : typeof type, reason });
    return fail(reason);
  };

  const listenerFailed = (event: StreamEvent, err: unknown): void => {
    stats.listenerFailures++;
    log.error("an event subscriber failed", { type: event.type, id: event.id, error: err instanceof Error ? err.message : String(err) });
  };

  function deliver(item: RecentEvent): void {
    const { event, test, quiet, rehearsal, chain } = item;
    const meta: DeliveryMeta = Object.freeze({ test, ...(quiet ? { quiet } : {}), ...(rehearsal ? { rehearsal } : {}), ...(chain ? { chain } : {}) });
    for (const sub of [...subscriptions]) {
      if (!subscriptions.has(sub)) continue; // removed by an earlier subscriber during this delivery
      if (sub.types && !sub.types.has(event.type)) continue;
      try {
        const result = sub.listener(event, meta);
        if (result instanceof Promise) result.catch((err: unknown) => listenerFailed(event, err));
      } catch (err) {
        listenerFailed(event, err);
      }
    }
  }

  function drain(): void {
    if (draining) return;
    draining = true;
    try {
      for (let item = queue.shift(); item; item = queue.shift()) deliver(item);
    } finally {
      draining = false;
    }
  }

  return {
    publish(input, options = {}) {
      const payload = jsonCopy(input.payload);
      if (!payload.ok) return reject(input.type, payload.error);
      const envelope = parseWith(
        streamEventSchema,
        { id: input.id ?? newId(), type: input.type, timestamp: input.timestamp ?? deps.clock.now().getTime(), source: input.source, payload: payload.value },
        "event",
      );
      if (!envelope.ok) return reject(input.type, envelope.error);
      let checked: unknown = envelope.value.payload;
      if (deps.catalogue) {
        const result = deps.catalogue.check(envelope.value.type, checked);
        if (!result.ok) return reject(input.type, result.error);
        checked = result.value;
      } else if (typeof checked !== "object" || checked === null || Array.isArray(checked)) {
        return reject(input.type, "payload must be an object");
      }
      const event = deepFreeze({ ...envelope.value, payload: checked });
      const item: RecentEvent = Object.freeze({
        event,
        test: options.test === true,
        ...(options.quiet ? { quiet: options.quiet } : {}),
        ...(options.rehearsal ? { rehearsal: true } : {}),
        ...(options.chain && options.chain.length > 0 ? { chain: Object.freeze([...options.chain]) } : {}),
      });
      stats.published++;
      if (recentLimit > 0) {
        recent.push(item);
        if (recent.length > recentLimit) recent.splice(0, recent.length - recentLimit);
      }
      queue.push(item);
      drain();
      return ok(event);
    },

    subscribe(listener, filter) {
      const sub: Subscription = { listener, types: filter?.types ? new Set(filter.types) : null };
      subscriptions.add(sub);
      return () => void subscriptions.delete(sub);
    },

    recent(limit = recentLimit) {
      return limit <= 0 ? [] : recent.slice(-limit);
    },

    stats: () => ({ ...stats }),
  };
}
