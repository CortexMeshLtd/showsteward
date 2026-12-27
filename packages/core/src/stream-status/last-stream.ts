/**
 * The last stream ShowSteward knew of, kept so that "is this a new stream?" is decided once, here,
 * and comes out the same after a restart. Everything that starts afresh with each stream (counters,
 * first chatters, the event list, Top of the stream) goes by the answer, on `stream.started`.
 */
import { STREAM_TOP_LIMITS } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

export interface LastStream {
  /** The channel's Twitch user ID. */
  readonly channel: string;
  /** When Twitch says it went live. */
  readonly startedAt: number;
  /** When it first went live: earlier than `startedAt` once it came back after a drop. With `channel` it names the stream. */
  readonly since: number;
  /** When ShowSteward heard it end; null while it runs, and when it ended with ShowSteward closed. */
  readonly endedAt: number | null;
  /** When ShowSteward last knew it was live. */
  readonly seenAt: number;
  /** The stream's title when last known: the one it ended with, once it has ended. */
  readonly title: string | null;
  /** The title the stream before it ended with. */
  readonly titleBefore: string | null;
}

/** Start times closer than this are the same start: Twitch's notification and its stream list can differ a little. */
export const SAME_START_MS = 60_000;

/** Whether a stream that began at `startedAt` is a new one: not the last one again, nor that one back within 10 minutes. */
export function isNewStream(last: LastStream | null, channel: string, startedAt: number): boolean {
  if (!last || last.channel !== channel) return true;
  if (Math.abs(startedAt - last.startedAt) < SAME_START_MS) return false;
  return startedAt - (last.endedAt ?? last.seenAt) > STREAM_TOP_LIMITS.sameStreamMs;
}

/**
 * The title the last stream ended with, for "The title is the same as last time" (D-41). While a stream runs, and for
 * the 10 minutes it can come back in, the last time is the stream before it.
 */
export function titleLastTime(last: LastStream | null, channel: string | null, now: number): string | null {
  if (!last || last.channel !== channel) return null;
  return now - (last.endedAt ?? last.seenAt) > STREAM_TOP_LIMITS.sameStreamMs ? last.title : last.titleBefore;
}

const text = (v: unknown): string | null => (typeof v === "string" && v !== "" && v.length <= 500 ? v : null);
const time = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

/** `last` is null until the first stream. */
export const streamStatusArea = defineArea<{ readonly last: LastStream | null }>({
  name: "stream-status",
  version: 1,
  defaults: { last: null },
  parse(data) {
    const last = typeof data === "object" && data !== null ? (data as { last?: unknown }).last : null;
    if (typeof last !== "object" || last === null) return { last: null };
    const { channel, startedAt, since, endedAt, seenAt, title, titleBefore } = last as Record<string, unknown>;
    if (typeof channel !== "string" || channel === "" || channel.length > 64 || !time(startedAt) || !time(seenAt)) return { last: null };
    return {
      last: {
        channel,
        startedAt,
        since: time(since) ? since : startedAt,
        endedAt: time(endedAt) ? endedAt : null,
        seenAt,
        title: text(title),
        titleBefore: text(titleBefore),
      },
    };
  },
});
