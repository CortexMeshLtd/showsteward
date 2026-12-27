/**
 * What one connection, one channel, one mod or one install may use of the relay. The Cloudflare free plan allows
 * 100,000 requests and 100,000 rows written a day for everybody together (an incoming WebSocket message is a
 * twentieth of a request), so nobody may be able to use a large part of either alone. README.md, "Limits", has what
 * each number is and how it was worked out.
 *
 * - A `Bucket` counts the messages of one connection. It lives in the connection's attachment, so it is still right
 *   after the object has been asleep, and costs no rows.
 * - `Today` counts what an object stored since midnight (UTC). It is one stored value of the object, holds nothing but
 *   the day and the counts, and is deleted when the day is over.
 */
const DAY_MS = 24 * 60 * 60 * 1000;

export interface Bucket {
  /** Messages left, and when that was worked out. */
  left: number;
  at: number;
}

/** One message out of the bucket, which fills by `perSecond` up to `most`. Null: empty, so the connection is closed. */
export function spend(bucket: Bucket, now: number, perSecond: number, most: number): Bucket | null {
  const left = Math.min(most, bucket.left + (Math.max(0, now - bucket.at) / 1000) * perSecond);
  return left < 1 ? null : { left: left - 1, at: now };
}

/** A mod's page sends when a person presses something or stops typing: watching a screen sends nothing. */
export const PAGE_BUCKET = { start: 120, perSecond: 1, most: 300 } as const;

/**
 * ShowSteward sends each page what is new once a second at most (sessions.ts: chat in one frame, and the one to three
 * views on its screen that changed), and at start and at close a copy for each device. So the bucket fills faster with
 * more pages in, and starts fuller with more devices known.
 */
export const APP_BUCKET = { start: 600, perDevice: 5, perSecond: 2, perPagePerSecond: 6, mostPerSecond: 120 } as const;

export interface Today {
  /** Days since 1970, UTC. */
  day: number;
  counts: Record<string, number>;
}

export const dayOf = (at: number): number => Math.floor(at / DAY_MS);
/** When a day's counts can go. */
export const endOfDay = (day: number): number => (day + 1) * DAY_MS;

/** How many of `what` there have been today. */
export const countOf = (kept: Today | undefined, now: number, what: string): number => (kept?.day === dayOf(now) ? (kept.counts[what] ?? 0) : 0);

/** The counts with `by` more of `what`, or null when that would be more than `most` in the day. */
export function counted(kept: Today | undefined, now: number, what: string, most: number, by = 1): Today | null {
  const count = countOf(kept, now, what) + by;
  if (count > most) return null;
  const day = dayOf(now);
  return { day, counts: { ...(kept?.day === day ? kept.counts : {}), [what]: count } };
}
