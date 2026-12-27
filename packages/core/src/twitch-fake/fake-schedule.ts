/**
 * Test support only: Twitch's schedule endpoints on the fake Twitch, with the rules in
 * https://dev.twitch.tv/docs/api/reference/schedule: a weekly stream comes as one occurrence a week, years
 * ahead, each with an id of its own; a change to one changes them all; is_canceled cancels the next one
 * whichever id is sent; only Affiliates and Partners add a one-off; 400 for an overlap, a title AutoMod
 * refuses, a time gone by or too many; 404 with nothing on it; pages of 25 at most.
 *
 * It works days, weeks and overlaps out by itself, so a fault in the app's own sums shows.
 */
import type { Clock, HttpRequest, HttpResponse } from "../ports/index.js";
import type { FakeTokenOwner, FakeTwitch } from "./fake-twitch.js";

export interface FakeStream {
  key: string;
  weekly: boolean;
  zone: string;
  /** A one-off's start; a weekly one's first. */
  startsAt: number;
  minutes: number;
  title: string;
  category: { id: string; name: string } | null;
  /** The starts that were cancelled. */
  cancelled: number[];
}

/**
 * What happens to the next request of a kind: lost before Twitch did it, or after, or lost and done this much
 * later, or refused with a message.
 */
export type ScheduleFault = "before" | "after" | { lateMs: number } | { status: number; message: string };

export interface FakeSchedule {
  /** Affiliate or Partner. */
  affiliate: boolean;
  readonly streams: FakeStream[];
  vacation: { start_time: string; end_time: string } | null;
  /** Titles with this word are refused, as AutoMod does. */
  badWord: string | null;
  /** How long a change takes to show in what is read. */
  showsLateMs: number;
  /** How far Twitch's clock is ahead of this computer's. */
  aheadMs: number;
  /** Each change sent: "POST", "PATCH", "DELETE" or "SETTINGS", with what it carried. */
  readonly sent: { what: string; query: Record<string, string>; body: Record<string, unknown> }[];
  /** The next requests of a kind ("GET", "POST", ...) go wrong, in this order. */
  fail(what: string, ...faults: (ScheduleFault | undefined)[]): void;
  /** Says how each request goes, in place of `fail`, while it is set. */
  decide: ((what: string) => ScheduleFault | undefined) | null;
  /** Puts a stream on it as Twitch's own site would. */
  put(stream: Partial<FakeStream> & { startsAt: number }): FakeStream;
}

const json = (status: number, body: unknown): HttpResponse => ({
  status,
  headers: { "content-type": "application/json" },
  body: body === null ? "" : JSON.stringify(body),
});
const refuse = (status: number, message: string): HttpResponse => json(status, { error: "Error", status, message });
const iso = (ms: number): string => new Date(ms).toISOString().replace(".000Z", "Z");
const CATEGORIES: Readonly<Record<string, string>> = { "27471": "Minecraft", "509658": "Just Chatting" };
const WEEK = 7 * 24 * 3_600_000;
/** How many weeks of a weekly stream there are. */
const WEEKS = 104;
/** Two weekly streams are laid side by side for this long to see whether they overlap. */
const COMPARED = 5 * WEEK;

const formats = new Map<string, Intl.DateTimeFormat>();
/** What a clock in the zone shows, as a number to count with. */
function shown(ms: number, zone: string): number {
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, dateStyle: "short", timeStyle: "medium" });
    formats.set(zone, format);
  }
  return Date.parse(`${format.format(ms).replace(" ", "T")}Z`);
}
/** The same time by the zone's clock some weeks on. One the clocks skip comes an hour later. */
function weeksOn(startsAt: number, zone: string, weeks: number): number {
  const at = startsAt + weeks * WEEK;
  const off = shown(startsAt, zone) + weeks * WEEK - shown(at, zone);
  return shown(at + off, zone) === shown(at, zone) + off ? at + off : at;
}
const allStarts = new Map<string, readonly number[]>();
/** Every start of a stream, in order. */
function startsOf(s: FakeStream): readonly number[] {
  if (!s.weekly) return [s.startsAt];
  const key = `${s.startsAt} ${s.zone}`;
  let starts = allStarts.get(key);
  if (!starts) {
    starts = Array.from({ length: WEEKS }, (_, week) => weeksOn(s.startsAt, s.zone, week));
    allStarts.set(key, starts);
  }
  return starts;
}

export function createFakeSchedule(twitch: FakeTwitch, clock: Clock): FakeSchedule {
  let serial = 0;
  const faults = new Map<string, (ScheduleFault | undefined)[]>();
  const streams: FakeStream[] = [];
  /** Changes whose request was lost and which Twitch does later. */
  let coming: { at: number; run: () => void }[] = [];
  /** What was on it before each change that doesn't show yet, the oldest first. */
  let before: { until: number; streams: FakeStream[]; vacation: FakeSchedule["vacation"] }[] = [];
  const here = (): number => clock.now().getTime();
  function catchUp(): void {
    const due = coming.filter((c) => c.at <= here());
    coming = coming.filter((c) => c.at > here());
    for (const c of due) c.run();
  }
  const fake: FakeSchedule = {
    affiliate: true,
    get streams() {
      catchUp();
      return streams;
    },
    vacation: null,
    badWord: null,
    showsLateMs: 0,
    aheadMs: 0,
    sent: [],
    fail: (what, ...list) => void faults.set(what, [...(faults.get(what) ?? []), ...list]),
    decide: null,
    put(stream) {
      const made: FakeStream = { key: `s${++serial}`, weekly: true, zone: "Europe/London", minutes: 180, title: "", category: null, cancelled: [], ...stream };
      streams.push(made);
      return made;
    },
  };
  /** The time by Twitch's clock. */
  const now = (): number => here() + fake.aheadMs;

  const idOf = (s: FakeStream, at: number): string => `${s.key}:${new Date(at).toISOString().slice(0, 10)}`;
  const byId = (id: string | null): FakeStream | undefined => streams.find((s) => id !== null && id.split(":")[0] === s.key);
  const segment = (s: FakeStream, at: number): Record<string, unknown> => ({
    id: idOf(s, at),
    start_time: iso(at),
    end_time: iso(at + s.minutes * 60_000),
    title: s.title,
    canceled_until: s.cancelled.includes(at) ? iso(at + s.minutes * 60_000) : null,
    category: s.category,
    is_recurring: s.weekly,
  });

  function route(key: string, what: string, run: (url: URL, body: Record<string, unknown>) => HttpResponse): void {
    twitch.route(key, (req: HttpRequest, url: URL, owner: FakeTokenOwner) => {
      const fault = fake.decide ? fake.decide(what) : faults.get(what)?.shift();
      catchUp();
      if (fault === "before") throw new Error("the connection was lost");
      if (what !== "GET" && !owner.scopes.includes("channel:manage:schedule")) return refuse(401, "Missing scope: channel:manage:schedule");
      if (what !== "GET" && url.searchParams.get("broadcaster_id") !== owner.user.id) return refuse(401, "The ID in broadcaster_id must match the user ID.");
      const body = (typeof req.body === "string" && req.body ? JSON.parse(req.body) : {}) as Record<string, unknown>;
      if (what !== "GET") fake.sent.push({ what, query: Object.fromEntries(url.searchParams), body });
      const act = (): HttpResponse => {
        if (what !== "GET" && fake.showsLateMs > 0)
          before.push({ until: here() + fake.showsLateMs, streams: structuredClone(streams), vacation: structuredClone(fake.vacation) });
        return run(url, body);
      };
      if (typeof fault === "object" && "lateMs" in fault) {
        coming.push({ at: here() + fault.lateMs, run: act });
        throw new Error("the connection was lost");
      }
      const answer = typeof fault === "object" ? refuse(fault.status, fault.message) : act();
      if (fault === "after") throw new Error("the answer was lost");
      return { ...answer, headers: { ...answer.headers, date: new Date(now()).toUTCString() } };
    });
  }

  /** Whether two streams are ever on at once, from when each really starts. */
  function overlap(a: FakeStream, b: FakeStream): boolean {
    const until = a.weekly && b.weekly ? now() + COMPARED : Number.MAX_SAFE_INTEGER;
    const starts = (s: FakeStream): number[] => startsOf(s).filter((at) => at >= now() - WEEK && at < until);
    const others = starts(b);
    return starts(a).some((x) => others.some((y) => x < y + b.minutes * 60_000 && y < x + a.minutes * 60_000));
  }

  /** Checks a body and writes it onto `s`. */
  function apply(s: FakeStream, body: Record<string, unknown>): HttpResponse | null {
    if (body.title !== undefined) {
      if (typeof body.title !== "string" || [...body.title].length > 140) return refuse(400, "The title field may contain a maximum of 140 characters.");
      if (fake.badWord && body.title.includes(fake.badWord)) return refuse(400, "The title was rejected by AutoMod.");
      s.title = body.title;
    }
    if (body.category_id !== undefined) {
      const name = CATEGORIES[body.category_id as string];
      if (!name) return refuse(400, "The ID in the category_id field is not valid.");
      s.category = { id: body.category_id as string, name };
    }
    if (body.duration !== undefined) {
      const minutes = Number(body.duration);
      if (!(minutes >= 30 && minutes <= 1_380)) return refuse(400, "The value in the duration field is not valid.");
      s.minutes = minutes;
    }
    if (body.start_time !== undefined) {
      const at = Date.parse(body.start_time as string);
      if (!Number.isFinite(at) || at < now()) return refuse(400, "The start_time field may not specify a date and time in the past.");
      s.zone = String(body.timezone);
      // A weekly one begins on the next day that fits, whichever week was asked for.
      let week = s.weekly ? -Math.ceil((at - now()) / WEEK) : 0;
      while (weeksOn(at, s.zone, week) < now()) week++;
      s.startsAt = weeksOn(at, s.zone, week);
    }
    return streams.some((o) => o.key !== s.key && overlap(o, s)) ? refuse(400, "The segment overlaps with an existing segment.") : null;
  }

  route("GET /helix/schedule", "GET", (url) => {
    const from = Math.max(Date.parse(url.searchParams.get("start_time") ?? "") || now(), 0);
    const first = Number(url.searchParams.get("first") ?? 20);
    if (first > 25) return refuse(400, "The value in the first field is not valid.");
    const skip = Number(url.searchParams.get("after") ?? 0);
    before = before.filter((b) => b.until > here());
    const shows = before[0] ?? { streams, vacation: fake.vacation };
    const all = shows.streams
      .flatMap((s) =>
        startsOf(s)
          .filter((at) => at >= from)
          .map((at) => ({ at, s })),
      )
      .sort((a, b) => a.at - b.at);
    if (all.length === 0) return refuse(404, "No segments were found.");
    const more = skip + first < all.length;
    return json(200, {
      data: {
        segments: all.slice(skip, skip + first).map(({ at, s }) => segment(s, at)),
        broadcaster_id: url.searchParams.get("broadcaster_id"),
        vacation: shows.vacation,
      },
      pagination: more ? { cursor: String(skip + first) } : {},
    });
  });

  route("POST /helix/schedule/segment", "POST", (_url, body) => {
    const weekly = body.is_recurring === true;
    if (!weekly && !fake.affiliate) return refuse(403, "Only partners and affiliates may add non-recurring broadcast segments.");
    if (streams.length >= 365) return refuse(400, "The maximum number of segments has been reached.");
    const s: FakeStream = { key: `s${++serial}`, weekly, zone: "UTC", startsAt: 0, minutes: 240, title: "", category: null, cancelled: [] };
    const refused = apply(s, body);
    if (refused) return refused;
    streams.push(s);
    return json(200, { data: { segments: [segment(s, s.startsAt)] } });
  });

  route("PATCH /helix/schedule/segment", "PATCH", (url, body) => {
    const s = byId(url.searchParams.get("id"));
    if (!s) return refuse(404, "The segment was not found.");
    if (body.start_time !== undefined && (s.weekly || !fake.affiliate)) return refuse(400, "The start time of this segment can't be changed.");
    if (body.is_canceled === true) {
      const next = startsOf(s).find((at) => at > now());
      if (next !== undefined) s.cancelled.push(next);
    }
    const changed = { ...s };
    const refused = apply(changed, body);
    if (refused) return refused;
    Object.assign(s, changed);
    return json(200, { data: { segments: [segment(s, s.startsAt)] } });
  });

  route("DELETE /helix/schedule/segment", "DELETE", (url) => {
    const s = byId(url.searchParams.get("id"));
    if (!s) return refuse(404, "The segment was not found.");
    streams.splice(streams.indexOf(s), 1);
    return json(204, null);
  });

  route("PATCH /helix/schedule/settings", "SETTINGS", (url) => {
    const q = url.searchParams;
    if (q.get("is_vacation_enabled") !== "true") {
      fake.vacation = null;
      return json(204, null);
    }
    const [start_time, end_time] = [q.get("vacation_start_time"), q.get("vacation_end_time")];
    if (!start_time || !end_time || !q.get("timezone")) return refuse(400, "The vacation fields are required.");
    if (Date.parse(end_time) <= Date.parse(start_time)) return refuse(400, "The vacation end time must come after its start.");
    fake.vacation = { start_time, end_time };
    return json(204, null);
  });

  return fake;
}
