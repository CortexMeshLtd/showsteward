/**
 * The outgoing queue: one lane per account, so a burst of command replies goes out at a pace
 * Twitch accepts instead of getting the account limited.
 *
 * Twitch's chat limits (https://dev.twitch.tv/docs/chat/#rate-limits, checked 2026-12-17), per
 * sending account:
 * - an account that is not the broadcaster, a moderator or a VIP: 20 messages per 30 seconds,
 *   and 1 message per second per channel. Going over makes Twitch ignore its messages for an hour.
 * - the broadcaster, a moderator or a VIP: 100 messages per 30 seconds (and the hour-long block
 *   does not apply in that channel).
 * - verified bots: 7,500 per 30 seconds (not something ShowSteward can be).
 * The Send Chat Message API's own Helix rate-limit bucket is separate and much larger; the Helix
 * client handles that one.
 *
 * ShowSteward cannot tell whether the bot account is a moderator or VIP in the channel, so the bot
 * lane keeps under the ordinary account's limits. Both lanes leave a margin for messages the same
 * account sends from elsewhere (the streamer typing on Twitch, another tool on the bot).
 */
import type { TwitchSlot } from "@showsteward/protocol";
import type { Schedule } from "../ports/index.js";

export interface RateLimit {
  /** At most this many messages ... */
  max: number;
  /** ... in any window this long. */
  windowMs: number;
  /** And at least this long between two messages. */
  gapMs: number;
}

export const SEND_LIMITS: Readonly<Record<TwitchSlot, RateLimit>> = {
  broadcaster: { max: 80, windowMs: 30_000, gapMs: 0 },
  bot: { max: 18, windowMs: 30_000, gapMs: 1_100 },
};

/** Messages that may wait in one lane. More than this is a runaway rule, not a burst. */
export const MAX_WAITING = 20;

export class QueueFullError extends Error {
  constructor() {
    super("Too many chat messages are waiting to be sent, so ShowSteward skipped this one.");
    this.name = "QueueFullError";
  }
}

export class SendCancelledError extends Error {
  constructor(reason = "The message was not sent because it was cancelled.") {
    super(reason);
    this.name = "SendCancelledError";
  }
}

export interface Lane {
  /**
   * Runs `job` after every job submitted before it. `pace()` waits until one more message may go
   * and counts it; call it before each message. Rejects with QueueFullError when too many are
   * waiting, and SendCancelledError when `signal` fires or the lane closes first.
   */
  submit<T>(job: (pace: () => Promise<void>) => Promise<T>, signal?: AbortSignal): Promise<T>;
  /** Jobs waiting plus the one running. */
  size(): number;
  /** Cancels everything waiting; later submits are refused. */
  close(reason: string): void;
}

export function createLane(limit: RateLimit, schedule: Schedule, now: () => number): Lane {
  const sentAt: number[] = [];
  const sleepers = new Set<() => void>();
  let chain: Promise<void> = Promise.resolve();
  let queued = 0;
  let closedReason: string | null = null;

  const cancelled = (): SendCancelledError => new SendCancelledError(closedReason ?? undefined);

  /** Resolves after `ms`, or early when the signal fires or the lane closes. */
  function sleep(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const wake = (): void => {
        cancelTimer();
        sleepers.delete(wake);
        signal?.removeEventListener("abort", wake);
        resolve();
      };
      const cancelTimer = schedule(wake, ms);
      sleepers.add(wake);
      signal?.addEventListener("abort", wake, { once: true });
    });
  }

  async function pace(signal?: AbortSignal): Promise<void> {
    for (;;) {
      if (closedReason !== null || signal?.aborted) throw cancelled();
      const t = now();
      while (sentAt.length > 0 && sentAt[0]! <= t - limit.windowMs) sentAt.shift();
      let wait = sentAt.length >= limit.max ? sentAt[0]! + limit.windowMs - t : 0;
      const last = sentAt.at(-1);
      if (last !== undefined) wait = Math.max(wait, last + limit.gapMs - t);
      if (wait <= 0) {
        sentAt.push(t);
        return;
      }
      await sleep(wait, signal);
    }
  }

  return {
    submit(job, signal) {
      if (closedReason !== null) return Promise.reject(cancelled());
      if (queued >= MAX_WAITING) return Promise.reject(new QueueFullError());
      queued++;
      const run = chain.then(async () => {
        try {
          if (closedReason !== null || signal?.aborted) throw cancelled();
          return await job(() => pace(signal));
        } finally {
          queued--;
        }
      });
      chain = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
    size: () => queued,
    close(reason) {
      closedReason = reason;
      for (const wake of [...sleepers]) wake();
    },
  };
}
