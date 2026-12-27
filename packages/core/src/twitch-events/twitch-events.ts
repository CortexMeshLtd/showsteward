/**
 * Twitch events (task 2.3): reads EventSub notifications, maps them to ShowSteward events, and
 * publishes them on the engine's bus with source "twitch". The bus checks every payload against
 * the event catalogue; what fails is counted and logged by type and reason, never by contents.
 * Nothing here throws into the EventSub client, and nothing goes anywhere but the bus.
 */
import type { EventPayloads } from "@showsteward/protocol";
import type { HealthStatus } from "../diagnostics/index.js";
import type { EventBus } from "../engine/index.js";
import type { EventSub, TwitchNotification } from "../eventsub/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import { createGiftMatcher } from "./gifts.js";
import type { ChannelMemory } from "./channel-memory.js";
import { createHypeTrainLevels } from "./hype-train.js";
import { mapTwitchEvent, type MappedEvent } from "./map.js";

/** Bus events from here carry this source. */
export const TWITCH_EVENT_SOURCE = "twitch";
/** Failures within this time make health "degraded". */
export const FAILURE_WINDOW_MS = 5 * 60_000;
const MAX_FAILURE_TIMES = 50;

export interface TwitchEventsDeps {
  eventSub: Pick<EventSub, "onNotification">;
  bus: Pick<EventBus, "publish">;
  clock: Clock;
  logger: Logger;
  /** Timers for gift matching. Default: real timers. */
  schedule?: Schedule;
  /** The signed-in channel's Twitch user id, to tell incoming raids from outgoing ones. Without it every raid counts as incoming. */
  channelUserId?: () => string | null;
  /** Says whether a chat message was sent by ShowSteward itself (the chat module knows), so its own replies never run commands. */
  isOwnMessage?: (messageId: string, sender: { userId: string; text: string }) => boolean;
  /** The chat filters (decision record 54): true when one caught the message, which then is no event and reaches nothing else. */
  filterChat?: (message: EventPayloads["chat.message"], at: number) => boolean;
  /** The title and category last seen, so a title or category change says what it was before (decision record 38). */
  channelMemory?: ChannelMemory;
}

/** Why a notification became no event. */
export type DropReason = "unsupported" | "malformed" | "invalid";

export interface TwitchEventsStats {
  /** Notifications read. */
  received: number;
  /** Events the bus accepted. */
  published: number;
  /** Notifications that are on purpose not events (chat notices covered elsewhere, Power-ups, ...). */
  ignored: number;
  /** unsupported: a type or version this module does not read; malformed: a required field missing; invalid: refused by the catalogue. */
  dropped: Record<DropReason, number>;
  /** The latest malformed or invalid one: the Twitch type, the reason (never the contents), when. */
  lastFailure: { type: string; reason: string; at: number } | null;
  /** Gifts and recipients waiting for their partner. */
  pendingGifts: number;
}

export interface TwitchEvents {
  /** Starts reading notifications. Calling it again does nothing. */
  start(): void;
  /** Stops reading and forgets gifts still waiting for their partner and Hype Train levels. */
  stop(): void;
  stats(): TwitchEventsStats;
  /** Degraded while stopped, or when events were skipped as unreadable in the last five minutes. */
  health(): HealthStatus;
}

export function createTwitchEvents(deps: TwitchEventsDeps): TwitchEvents {
  const log = deps.logger.child("twitch-events");
  const now = (): number => deps.clock.now().getTime();
  const stats: Omit<TwitchEventsStats, "pendingGifts"> = {
    received: 0,
    published: 0,
    ignored: 0,
    dropped: { unsupported: 0, malformed: 0, invalid: 0 },
    lastFailure: null,
  };
  const failureTimes: number[] = [];
  const unsupportedLogged = new Set<string>();
  let unsubscribe: (() => void) | null = null;

  function failed(reason: "malformed" | "invalid", type: string, why: string): void {
    stats.dropped[reason]++;
    const at = now();
    stats.lastFailure = { type: type.slice(0, 100), reason: why.slice(0, 300), at };
    failureTimes.push(at);
    if (failureTimes.length > MAX_FAILURE_TIMES) failureTimes.shift();
    log.warn(reason === "malformed" ? "a Twitch event was missing a field and was skipped" : "a Twitch event failed its check and was skipped", {
      type: type.slice(0, 100),
      reason: why.slice(0, 300),
    });
  }

  function publish(event: MappedEvent, eventSubType: string, timestamp?: number): void {
    let payload: unknown = event.payload;
    if (event.type === "chat.message" && deps.isOwnMessage) {
      const message = event.payload as { messageId: string; text: string; user: { id: string } };
      if (deps.isOwnMessage(message.messageId, { userId: message.user.id, text: message.text })) payload = { ...message, fromShowSteward: true };
    }
    if (event.type === "chat.message" && deps.filterChat?.(payload as EventPayloads["chat.message"], timestamp ?? now())) {
      stats.ignored++;
      return;
    }
    const result = deps.bus.publish({ type: event.type, source: TWITCH_EVENT_SOURCE, payload, timestamp });
    if (result.ok) stats.published++;
    else failed("invalid", eventSubType, result.error);
  }

  const gifts = createGiftMatcher({
    schedule: deps.schedule ?? systemSchedule,
    emit: (event) => publish(event, event.type === "twitch.gift.single" ? "channel.subscribe" : "channel.subscription.gift"),
  });

  const hypeTrains = createHypeTrainLevels();

  let channel: string | null = null;
  /** Another channel signed in: gifts and trains of the last one are not finished with this one's events. */
  function follow(next: string | null): string | null {
    if (next !== null && next !== channel) {
      if (channel !== null) {
        gifts.clear();
        hypeTrains.clear();
      }
      channel = next;
    }
    return next;
  }

  function onNotification(notification: TwitchNotification): void {
    stats.received++;
    const { type, version } = notification;
    try {
      const result = mapTwitchEvent(type, version, notification.event, { channelUserId: follow(deps.channelUserId?.() ?? null) });
      switch (result.status) {
        case "unsupported": {
          stats.dropped.unsupported++;
          const key = `${type}@${version}`.slice(0, 120);
          if (!unsupportedLogged.has(key) && unsupportedLogged.size < 100) {
            unsupportedLogged.add(key);
            log.debug("a Twitch event type this module does not read", { type: type.slice(0, 100), version: version.slice(0, 16) });
          }
          return;
        }
        case "ignored":
          stats.ignored++;
          return;
        case "malformed":
          failed("malformed", type, result.reason);
          return;
        case "mapped": {
          const timestamp = Number.isFinite(notification.timestamp) && notification.timestamp >= 0 ? Math.trunc(notification.timestamp) : undefined;
          for (const output of result.outputs) {
            if (output.kind === "event") {
              if (output.event.type === "twitch.channel.updated" && deps.channelMemory) {
                const filled = deps.channelMemory.step(output.event.payload, now());
                // A language or content label change: the title and category stayed as they were.
                if (!filled) {
                  stats.ignored++;
                  continue;
                }
                publish({ type: "twitch.channel.updated", payload: filled }, type, timestamp);
                continue;
              }
              publish(hypeTrains.withRecord(output.event), type, timestamp);
              const levelUp = hypeTrains.levelUp(output.event);
              if (levelUp) publish(levelUp, type, timestamp);
            } else if (output.kind === "gift") gifts.gift(output);
            else if (output.kind === "gifted-sub") gifts.giftedSub(output);
            else gifts.notice(output);
          }
        }
      }
    } catch (err) {
      // A mapper bug must not stop the next event. The error's kind only: its message could quote the payload.
      failed("malformed", type, `could not be read (${err instanceof Error ? err.name.slice(0, 40) : "error"})`);
    }
  }

  return {
    start() {
      if (unsubscribe) return;
      unsubscribe = deps.eventSub.onNotification(onNotification);
    },

    stop() {
      unsubscribe?.();
      unsubscribe = null;
      gifts.clear();
      hypeTrains.clear();
    },

    stats: () => ({ ...stats, dropped: { ...stats.dropped }, lastFailure: stats.lastFailure && { ...stats.lastFailure }, pendingGifts: gifts.pending() }),

    health() {
      if (!unsubscribe) return { state: "degraded", reason: "Twitch events are not being read, so Twitch alerts and chat rules will not run." };
      const recent = failureTimes.filter((at) => at >= now() - FAILURE_WINDOW_MS).length;
      if (recent > 0 && stats.lastFailure) {
        const count = recent === 1 ? "A Twitch event" : `${recent} Twitch events`;
        return {
          state: "degraded",
          reason: `${count} could not be read in the last five minutes and ${recent === 1 ? "was" : "were"} skipped. The latest: ${stats.lastFailure.type}, ${stats.lastFailure.reason}`,
        };
      }
      return { state: "ok" };
    },
  };
}
