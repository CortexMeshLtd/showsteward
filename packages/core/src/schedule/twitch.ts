/**
 * Twitch's schedule endpoints, each in one place. Checked 2026-12-20:
 * https://dev.twitch.tv/docs/api/reference/schedule and https://dev.twitch.tv/docs/api/schedule.
 *
 * - Get: no permission. 404 when there is no schedule, or nothing on it. Weekly streams come one week at
 *   a time, years ahead, so only the weeks needed are read.
 * - Create, Update and Delete Segment, and Update Settings: channel:manage:schedule.
 * - None of them is sent twice by itself: Twitch may have done it before its answer was lost.
 */
import { SCHEDULE_LIMITS, type StreamCategory } from "@showsteward/protocol";
import { TwitchApiError, type HelixClient } from "../helix/index.js";

/** One stream as Twitch has it. */
export interface Segment {
  readonly id: string;
  readonly startsAt: number;
  readonly endsAt: number | null;
  readonly title: string;
  readonly category: StreamCategory | null;
  readonly weekly: boolean;
  readonly cancelled: boolean;
}

export interface Holiday {
  readonly startsAt: number;
  readonly endsAt: number;
}

export interface Read {
  readonly segments: Segment[];
  readonly holiday: Holiday | null;
  /** Twitch answered that there is nothing on it, which says nothing about a holiday. */
  readonly empty: boolean;
  /** The time by Twitch's clock; null when it didn't say. */
  readonly sentAt: number | null;
  /** Nothing comes after the last one. */
  readonly whole: boolean;
}

/** What a stream is made or changed with. Left out: stays as it is. */
export interface SegmentFields {
  startsAt?: number;
  minutes?: number;
  title?: string;
  /** "" for none, only when making one. */
  categoryId?: string;
  cancelled?: true;
}

const PAGE = 25;
const PATH = "schedule/segment";
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const moment = (v: unknown): number | null => {
  const ms = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
};
const rfc3339 = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

function segmentOf(raw: unknown): Segment | null {
  if (!isObj(raw)) return null;
  const startsAt = moment(raw.start_time);
  if (typeof raw.id !== "string" || raw.id === "" || raw.id.length > 300 || startsAt === null) return null;
  const { category } = raw;
  return {
    id: raw.id,
    startsAt,
    endsAt: moment(raw.end_time),
    title: typeof raw.title === "string" ? raw.title.slice(0, SCHEDULE_LIMITS.title * 2) : "",
    category:
      isObj(category) && typeof category.id === "string" && category.id !== "" && typeof category.name === "string"
        ? { id: category.id.slice(0, 64), name: category.name.slice(0, 200) }
        : null,
    weekly: raw.is_recurring === true,
    cancelled: raw.canceled_until !== null && raw.canceled_until !== undefined,
  };
}

export function createScheduleApi(helix: Pick<HelixClient, "request">) {
  const change = async (method: "POST" | "PATCH" | "DELETE", path: string, query: Record<string, string>, body?: Obj): Promise<unknown> =>
    (await helix.request("broadcaster", { method, path, query, feature: "schedule", ...(body ? { body } : {}) })).body;

  const bodyOf = (fields: SegmentFields, zone: string): Obj => ({
    ...(fields.startsAt === undefined ? {} : { start_time: rfc3339(fields.startsAt), timezone: zone }),
    // Twitch takes the length as text.
    ...(fields.minutes === undefined ? {} : { duration: String(fields.minutes) }),
    ...(fields.title === undefined ? {} : { title: fields.title }),
    ...(fields.categoryId === undefined ? {} : { category_id: fields.categoryId }),
    ...(fields.cancelled ? { is_canceled: true } : {}),
  });

  return {
    /** From `from` on, a page at a time, until `enough` says so. `maxPages`: never more requests than this. */
    async read(channel: string, from: number, enough: (read: Pick<Read, "segments" | "holiday">) => boolean, maxPages: number): Promise<Read> {
      const segments: Segment[] = [];
      let holiday: Holiday | null = null;
      let sentAt: number | null = null;
      let after: string | undefined;
      for (let page = 0; page < maxPages; page++) {
        let body: unknown;
        try {
          const answer = await helix.request("broadcaster", {
            path: "schedule",
            query: { broadcaster_id: channel, start_time: rfc3339(from), first: PAGE, after },
            background: true,
          });
          body = answer.body;
          sentAt = answer.sentAt ?? null;
        } catch (err) {
          if (page === 0 && err instanceof TwitchApiError && err.status === 404) return { segments: [], holiday: null, empty: true, sentAt, whole: true };
          throw err;
        }
        const data = isObj(body) && isObj(body.data) ? body.data : {};
        if (page === 0 && isObj(data.vacation)) {
          const startsAt = moment(data.vacation.start_time);
          const endsAt = moment(data.vacation.end_time);
          if (startsAt !== null && endsAt !== null) holiday = { startsAt, endsAt };
        }
        segments.push(...(Array.isArray(data.segments) ? data.segments.map(segmentOf).filter((s) => s !== null) : []));
        const paging = isObj(body) && isObj(body.pagination) ? body.pagination.cursor : undefined;
        after = typeof paging === "string" && paging !== "" ? paging : undefined;
        if (!after) return { segments, holiday, empty: false, sentAt, whole: true };
        if (enough({ segments, holiday })) break;
      }
      return { segments, holiday, empty: false, sentAt, whole: false };
    },

    /** The stream as Twitch made it, a weekly one's first; null when the answer doesn't have it. */
    async add(channel: string, fields: Required<Omit<SegmentFields, "cancelled">> & { weekly: boolean }, zone: string): Promise<Segment | null> {
      const { weekly, categoryId, ...rest } = fields;
      const body = await change(
        "POST",
        PATH,
        { broadcaster_id: channel },
        {
          ...bodyOf({ ...rest, ...(categoryId === "" ? {} : { categoryId }) }, zone),
          is_recurring: weekly,
        },
      );
      const data = isObj(body) && isObj(body.data) ? body.data : {};
      return Array.isArray(data.segments) ? segmentOf(data.segments[0]) : null;
    },

    async change(channel: string, id: string, fields: SegmentFields, zone: string): Promise<void> {
      await change("PATCH", PATH, { broadcaster_id: channel, id }, bodyOf(fields, zone));
    },

    async remove(channel: string, id: string): Promise<void> {
      await change("DELETE", PATH, { broadcaster_id: channel, id });
    },

    /**
     * Update Channel Stream Schedule. Twitch's reference puts these in the address and its guide in the
     * body; they go in the address, as the reference says. To be tried on a real channel: if a holiday
     * is refused there, this is the one place to change.
     */
    async setHoliday(channel: string, holiday: Holiday | null, zone: string): Promise<void> {
      await change("PATCH", "schedule/settings", {
        broadcaster_id: channel,
        is_vacation_enabled: String(holiday !== null),
        ...(holiday ? { vacation_start_time: rfc3339(holiday.startsAt), vacation_end_time: rfc3339(holiday.endsAt), timezone: zone } : {}),
      });
    },
  };
}
export type ScheduleApi = ReturnType<typeof createScheduleApi>;
