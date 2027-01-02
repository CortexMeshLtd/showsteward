/** The Twitch schedule with the real sign-in and Helix client against the fake Twitch. */
import { describe, expect, it } from "vitest";
import {
  drawnProps,
  instantOf,
  addDays,
  mondayOf,
  nextWeekly,
  wallTime,
  type ScheduleForm,
  type ScheduleResult,
  type ScheduleSettings,
  type ScheduleStream,
  type StreamCategory,
} from "@showsteward/protocol";
import { createHelixClient } from "../helix/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeSchedule, createTwitchHarness, type FakeUser, type ScheduleFault } from "../twitch-fake/index.js";
import { scheduleArea } from "./area.js";
import { createTwitchSchedule } from "./schedule.js";

const streamer: FakeUser = { id: "1001", login: "comedymonkey", displayName: "comedymonkey", broadcasterType: "affiliate" };
const other: FakeUser = { id: "3003", login: "rookwood", displayName: "Rookwood" };
const MINECRAFT: StreamCategory = { id: "27471", name: "Minecraft" };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const at = (iso: string): number => Date.parse(iso);
const LONDON = "Europe/London";
/** The fake time starts on Thursday 17 December 2026 at 12:00. */
const FRIDAY = at("2026-12-18T19:00Z");

const form = (over: Partial<ScheduleForm> = {}): ScheduleForm => ({
  title: "Survival with the Guild",
  category: MINECRAFT,
  weekly: true,
  weekday: 4,
  date: "2026-12-18",
  time: "19:00",
  minutes: 180,
  show: null,
  ...over,
});
const formOf = (s: ScheduleStream, over: Partial<ScheduleForm> = {}): ScheduleForm => {
  const { date, time, weekday } = wallTime(s.startsAt, LONDON);
  return {
    title: s.title,
    category: s.category,
    weekly: s.weekly,
    weekday,
    date,
    time,
    minutes: ((s.endsAt ?? 0) - s.startsAt) / 60_000,
    show: s.show,
    ...over,
  };
};

/** `v1`: what the settings file held before its shape changed. */
async function setup(options: { v1?: unknown } = {}) {
  const t = await createTwitchHarness();
  const fake = createFakeSchedule(t.twitch, t.time.clock);
  const common = { root: "/data/settings", clock: t.time.clock, logger: silentLogger, fs: createMemoryFileSystem() };
  if (options.v1) {
    const area = { ...scheduleArea, version: 1, parse: (data: unknown) => data as ScheduleSettings, migrations: [] };
    const before = createSettings({ ...common, areas: [area] });
    await before.open();
    await before.set(area, options.v1 as ScheduleSettings);
    await before.flush();
  }
  const settings = createSettings({ ...common, areas: [scheduleArea] });
  await settings.open();
  await t.signIn(streamer, ["schedule", "stream-info"]);
  const is = {
    live: false as boolean | null,
    startedAt: null as number | null,
    channel: { title: "Just chatting before bed", category: MINECRAFT } as { title: string; category: StreamCategory | null },
    shows: ["sh-normal", "sh-charity"],
    picked: [] as string[],
  };
  const make = () =>
    createTwitchSchedule({
      helix: createHelixClient({ tokens: t.auth, http: t.twitch, clock: t.time.clock, logger: silentLogger, schedule: t.time.schedule }),
      broadcasterId: () => {
        const { status, account } = t.auth.state().broadcaster;
        return status === "signed-in" ? (account?.userId ?? null) : null;
      },
      hasFeature: (feature) => t.auth.hasFeature("broadcaster", feature),
      broadcasterType: () => t.auth.state().broadcaster.broadcasterType ?? null,
      settings,
      live: () => is.live,
      lastStream: () => is.startedAt,
      channel: () => is.channel,
      streamInfo: { refresh: () => Promise.resolve(), save: () => Promise.resolve() },
      shows: { ids: () => is.shows, pickDue: (id) => void is.picked.push(id) },
      zone: () => LONDON,
      clock: t.time.clock,
      logger: silentLogger,
      schedule: t.time.schedule,
    });
  let schedule = make();
  let stop = schedule.start();
  await t.time.settle();
  const did = async (result: Promise<ScheduleResult>): Promise<ScheduleResult> => {
    let answer: ScheduleResult | undefined;
    void result.then((r) => (answer = r));
    for (let i = 0; i < 60 && !answer; i++) await t.time.advance(1_000);
    if (!answer) throw new Error("no answer");
    return answer;
  };
  const next = (): ScheduleStream => {
    const s = schedule.state().next;
    if (!s) throw new Error("nothing next");
    return s;
  };
  return {
    ...t,
    fake,
    settings,
    is,
    get schedule() {
      return schedule;
    },
    stop: () => stop(),
    make,
    did,
    next,
    /** The stream with this title in a week, as the page shows it. */
    async shown(monday: string, title: string): Promise<ScheduleStream> {
      const found = (await schedule.week(monday)).streams.find((s) => s.title === title);
      if (!found) throw new Error(`no ${title} in the week of ${monday}`);
      return found;
    },
    goTo: (iso: string) => t.time.advance(at(iso) - t.time.clock.now().getTime()),
    /** ShowSteward is closed until then. */
    async reopen(iso: string): Promise<void> {
      stop();
      // Nor is the sign-in looked at while it is closed: over a year that is thousands of times.
      t.auth.stop();
      await t.time.advance(at(iso) - t.time.clock.now().getTime());
      await t.auth.start();
      schedule = make();
      stop = schedule.start();
      await t.time.settle();
    },
    kinds: () => fake.sent.map((s) => s.what),
  };
}

describe("reading the schedule", () => {
  it("finds the next stream however far away, and gives each week what begins in it", async () => {
    const h = await setup();
    h.fake.put({ startsAt: at("2027-06-06T20:00Z"), weekly: false, title: "Far away" });
    h.fake.put({ startsAt: at("2026-12-20T23:30Z"), title: "Just before midnight", minutes: 60 });
    await h.did(h.schedule.refresh());
    expect((await h.schedule.week("2026-12-14")).streams.map((s) => s.title)).toEqual(["Just before midnight"]);
    // In summer the same stream is at 23:30 by the clock here, which Twitch calls 22:30.
    expect((await h.schedule.week("2027-05-31")).streams.map((s) => [s.title, new Date(s.startsAt).toISOString()])).toEqual([
      ["Far away", "2027-06-06T20:00:00.000Z"],
      ["Just before midnight", "2027-06-06T22:30:00.000Z"],
    ]);
  });
});

it("forgets one channel's schedule at once when another signs in", async () => {
  const h = await setup();
  h.fake.put({ startsAt: FRIDAY });
  await h.did(h.schedule.refresh());
  await h.signIn(other, ["schedule"], undefined, true);
  h.schedule.changed();
  expect(h.schedule.state()).toMatchObject({ status: "reading", next: null });
});

describe("adding a stream", () => {
  it("fills in {next_stream} in text on the overlay", async () => {
    const h = await setup();
    h.fake.put({ startsAt: FRIDAY, title: "Friday night" });
    await h.did(h.schedule.refresh());
    const label = { id: "t", type: "text-label", x: 0, y: 0, width: 100, height: 100, visible: true, locked: false, props: { text: "Back {next_stream}" } };
    const player = { layout: { canvas: { width: 1920, height: 1080 }, widgets: [label] } } as unknown as Parameters<typeof h.schedule.withNextStream>[0];
    expect(h.schedule.withNextStream(player).layout.widgets.map(drawnProps)).toEqual([{ text: "Back Friday 18 December at 19:00 UK time" }]);
  });

  it("puts each refusal beside its box", async () => {
    const h = await setup();
    h.fake.badWord = "rude";
    expect(await h.did(h.schedule.add(form({ weekday: 0, title: "a rude one" })))).toMatchObject({ ok: false, field: "title" });
    expect(await h.did(h.schedule.add(form({ weekday: 0, title: "x".repeat(141) })))).toMatchObject({ ok: false, field: "title" });
    expect(await h.did(h.schedule.add(form({ weekly: false, date: "2026-12-16" })))).toMatchObject({ ok: false, field: "start" });
  });

  it("says who may add a one-off", async () => {
    const h = await setup();
    h.fake.affiliate = false;
    expect(await h.did(h.schedule.add(form({ weekly: false, date: "2026-12-19" })))).toMatchObject({
      ok: false,
      reason: "Twitch lets only Affiliates and Partners add a one-off stream.",
    });
  });
});

describe("changing a stream", () => {
  async function friday() {
    const h = await setup();
    await h.did(h.schedule.add(form({ show: "sh-normal" })));
    h.fake.sent.length = 0;
    return h;
  }

  it("changes the running order without asking Twitch for anything", async () => {
    const h = await friday();
    expect(await h.did(h.schedule.change(h.next(), formOf(h.next(), { show: "sh-charity" }), false))).toMatchObject({ ok: true });
    expect(h.fake.sent).toEqual([]);
    expect(h.next().show).toBe("sh-charity");
    h.is.shows = ["sh-normal"];
    expect(h.next().show).toBeNull();
  });

  it("changes and deletes a weekly stream that was opened on a week gone by through its next one", async () => {
    const h = await friday();
    const was = h.next();
    await h.time.advance(5 * 24 * 60 * 60_000);
    expect(h.next().id).not.toBe(was.id);
    expect(await h.did(h.schedule.change(was, formOf(was, { title: "New title" }), false))).toMatchObject({ ok: true, note: null });
    expect(await h.did(h.schedule.remove(was))).toMatchObject({ ok: true, state: { any: false } });
    expect(h.kinds()).toEqual(["PATCH", "DELETE"]);
  });

  it("can't turn a weekly stream into a one-off, or take its category away", async () => {
    const h = await friday();
    expect(await h.did(h.schedule.change(h.next(), formOf(h.next(), { weekly: false }), false))).toMatchObject({ ok: false });
    expect(await h.did(h.schedule.change(h.next(), formOf(h.next(), { category: null }), false))).toMatchObject({ ok: false, field: "category" });
  });

  it("moves a one-off in one go", async () => {
    const h = await setup();
    await h.did(h.schedule.add(form({ weekly: false, show: "sh-charity" })));
    expect(await h.did(h.schedule.change(h.next(), formOf(h.next(), { date: "2026-12-19" }), false))).toMatchObject({ ok: true });
    expect(h.fake.sent.at(-1)).toMatchObject({ what: "PATCH", body: { start_time: "2026-12-19T19:00:00Z", timezone: LONDON } });
    expect(h.next()).toMatchObject({ startsAt: FRIDAY + DAY, show: "sh-charity" });
  });
});

describe("cancelling and deleting", () => {
  it("does nothing more when the same press comes again", async () => {
    const h = await setup();
    h.fake.put({ startsAt: FRIDAY, title: "Friday night" });
    await h.did(h.schedule.refresh());
    const first = h.next();
    expect(await h.did(h.schedule.cancel(first.id, first.startsAt))).toMatchObject({ ok: true, state: { next: { startsAt: FRIDAY + 7 * DAY } } });
    expect(await h.did(h.schedule.cancel(first.id, first.startsAt))).toMatchObject({ ok: true });
    expect(h.kinds()).toEqual(["PATCH"]);
  });
});

describe("the stream that is due", () => {
  const TODAY = at("2026-12-17T15:00Z");
  async function due() {
    const h = await setup();
    await h.did(h.schedule.add(form({ weekday: 3, time: "15:00", show: "sh-charity" })));
    return h;
  }

  it("is over once the streamer has been live for it, also when they end early", async () => {
    const h = await due();
    await h.time.advance(2 * HOUR + 50 * 60_000);
    h.is.live = true;
    h.is.startedAt = TODAY - 10 * 60_000;
    h.schedule.changed();
    expect(h.schedule.state()).toMatchObject({ due: null, next: { startsAt: TODAY + 7 * DAY } });
    h.is.live = false;
    await h.time.advance(30 * 60_000);
    expect(h.schedule.state()).toMatchObject({ due: null, next: { startsAt: TODAY + 7 * DAY } });
  });

  it("is never due while nobody knows whether the channel is live", async () => {
    const h = await due();
    h.is.live = null;
    await h.time.advance(2 * HOUR);
    expect(h.schedule.state().due).toBeNull();
    expect(h.is.picked).toEqual([]);
  });
});

const REFUSED = { status: 400, message: "Something Twitch doesn't explain" };
const reasonOf = (answer: ScheduleResult): string => (answer.ok ? "" : answer.reason);

/** A stream every day, so that a page ends three and a half weeks ahead. */
async function daily() {
  const h = await setup();
  for (let d = 0; d < 7; d++) h.fake.put({ startsAt: FRIDAY + d * DAY, title: `Daily ${d}`, minutes: 120 });
  await h.did(h.schedule.refresh());
  return h;
}

describe("a stream further ahead than one read goes", () => {
  const far = form({ weekly: false, date: "2027-01-30", time: "10:00", title: "Charity day", minutes: 120, show: "sh-charity" });
  const WEEK_OF = "2027-01-25";

  it("is added, changed, cancelled and deleted like any other", async () => {
    const h = await daily();
    expect(await h.did(h.schedule.add(far))).toMatchObject({ ok: true, note: null });
    h.fake.fail("POST", "after");
    expect(await h.did(h.schedule.add({ ...far, date: "2027-02-06" }))).toMatchObject({ ok: true, note: null });
    const added = await h.shown(WEEK_OF, "Charity day");
    expect(await h.did(h.schedule.change(added, formOf(added, { title: "Charity weekend" }), false))).toMatchObject({ ok: true, note: null });
    const renamed = await h.shown(WEEK_OF, "Charity weekend");
    expect(renamed).toMatchObject({ show: "sh-charity", canCancel: true });
    expect(await h.did(h.schedule.cancel(renamed.id, renamed.startsAt))).toMatchObject({ ok: true, note: null });
    expect(await h.shown(WEEK_OF, "Charity weekend")).toMatchObject({ cancelled: true });
    expect(await h.did(h.schedule.remove(renamed))).toMatchObject({ ok: true, note: null });
    expect((await h.schedule.week(WEEK_OF)).streams.filter((s) => !s.weekly)).toEqual([]);
  });

  it("is not said to be gone while Twitch still has it", async () => {
    const h = await daily();
    await h.did(h.schedule.add(far));
    h.fake.fail("DELETE", "before");
    expect(await h.did(h.schedule.remove(await h.shown(WEEK_OF, "Charity day")))).toMatchObject({ ok: false });
    const weekly = await h.shown(WEEK_OF, "Daily 0");
    h.fake.fail("DELETE", { status: 500, message: "x" });
    expect(await h.did(h.schedule.remove(weekly))).toMatchObject({ ok: false });
    h.fake.fail("DELETE", "after");
    expect(await h.did(h.schedule.remove(weekly))).toMatchObject({ ok: true });
    expect(h.fake.streams.map((s) => s.title)).not.toContain("Daily 0");
  });

  it("keeps its running order until its day", async () => {
    const h = await daily();
    await h.did(h.schedule.add({ ...far, date: "2027-03-20" }));
    await h.reopen("2027-02-17T12:00Z");
    expect(await h.shown("2027-03-15", "Charity day")).toMatchObject({ show: "sh-charity" });
    await h.reopen("2027-03-20T09:30Z");
    expect(h.is.picked).toEqual(["sh-charity"]);
  });
});

describe("another stream at the same time", () => {
  async function two() {
    const h = await setup();
    h.fake.put({ startsAt: FRIDAY - HOUR, title: "Warm-up", minutes: 60 });
    h.fake.put({ startsAt: FRIDAY, title: "Main show" });
    await h.did(h.schedule.refresh());
    return { h, main: await h.shown("2026-12-14", "Main show") };
  }

  it("refuses to move a weekly stream onto it before anything is taken off, also when it is new or cancelled this week", async () => {
    const { h, main } = await two();
    const onto = { ok: false, field: "start", reason: 'This overlaps "Warm-up" on Fridays at 18:00. Choose another time.' };
    expect(await h.did(h.schedule.change(main, formOf(main, { time: "18:00" }), true))).toMatchObject(onto);
    const warm = await h.shown("2026-12-14", "Warm-up");
    await h.did(h.schedule.cancel(warm.id, warm.startsAt));
    expect(await h.did(h.schedule.change(main, formOf(main, { time: "18:00" }), true))).toMatchObject(onto);
    h.fake.put({ startsAt: FRIDAY + 3 * HOUR, title: "Just added on Twitch", minutes: 60 });
    expect(await h.did(h.schedule.change(main, formOf(main, { time: "19:30" }), true))).toMatchObject({ ok: false, field: "start" });
    expect(h.kinds()).toEqual(["PATCH"]);
    expect(h.fake.streams).toHaveLength(3);
  });

  it("is never taken for the one that was added", async () => {
    const { h } = await two();
    h.fake.fail("POST", "before", "before");
    const isNot = { ok: false, reason: expect.stringContaining("isn't on your schedule") as string };
    expect(await h.did(h.schedule.add(form({ title: "Brand new" })))).toMatchObject(isNot);
    // Nor one that was put there on Twitch's site since the last read.
    h.fake.put({ startsAt: FRIDAY + 3 * DAY, title: "Monday" });
    expect(await h.did(h.schedule.add(form({ title: "Brand new", weekday: 0 })))).toMatchObject(isNot);
  });
});

describe("moving a weekly stream whose next one is cancelled", () => {
  async function cancelled(more: () => void = () => undefined) {
    const h = await setup();
    more();
    h.fake.put({ startsAt: FRIDAY, title: "Main show" });
    await h.did(h.schedule.refresh());
    const first = h.next();
    await h.did(h.schedule.cancel(first.id, first.startsAt));
    h.fake.sent.length = 0;
    return { h, off: await h.shown("2026-12-14", "Main show") };
  }
  const move = async ({ h, off }: Awaited<ReturnType<typeof cancelled>>, over: Partial<ScheduleForm>) => h.did(h.schedule.change(off, formOf(off, over), true));

  it("leaves one in another week alone", async () => {
    const c = await cancelled();
    expect(await move(c, { weekday: 2 })).toMatchObject({ ok: true, note: null });
    expect(c.h.kinds()).toEqual(["POST", "DELETE"]);
    expect(c.h.next()).toMatchObject({ startsAt: at("2026-12-23T19:00Z") });
  });

  it("says so too when that week's isn't the next one, as Twitch cancels no other", async () => {
    const h = await setup();
    h.fake.put({ startsAt: at("2026-12-21T19:00Z"), title: "Main show" });
    await h.did(h.schedule.refresh());
    const first = h.next();
    await h.did(h.schedule.cancel(first.id, first.startsAt));
    const off = await h.shown("2026-12-21", "Main show");
    expect(await h.did(h.schedule.change(off, formOf(off, { weekday: 6 }), true))).toMatchObject({
      ok: true,
      note: "You had cancelled that week, and Sunday 27 December is on. Twitch can cancel it once it is the next one.",
    });
  });

  it("puts it back cancelled after a restart, when asked", async () => {
    const c = await cancelled();
    c.h.fake.fail("POST", REFUSED, REFUSED, REFUSED, REFUSED);
    expect(await move(c, { time: "20:00" })).toMatchObject({ ok: false, state: { lost: { time: "19:00" } } });
    c.h.stop();
    const again = c.h.make();
    again.start();
    await c.h.time.settle();
    expect(await c.h.did(again.putBack(true))).toMatchObject({ ok: true, note: "Friday 18 December stays cancelled.", state: { lost: null } });
    expect(again.state().next?.startsAt).toBe(FRIDAY + 7 * DAY);
  });
});

describe("a move that nobody can be sure of", () => {
  async function friday(show: string | null = "sh-normal") {
    const h = await setup();
    await h.did(h.schedule.add(form({ show })));
    h.fake.sent.length = 0;
    return h;
  }
  const move = (h: Awaited<ReturnType<typeof friday>>, over: Partial<ScheduleForm> = { time: "20:00" }) =>
    h.did(h.schedule.change(h.next(), formOf(h.next(), over), true));

  it("gives the stream the running order it was to have, once a read shows where it is", async () => {
    const h = await friday();
    h.fake.fail("POST", "after");
    h.fake.fail("GET", undefined, "before", "before");
    const answer = await move(h, { time: "20:00", show: "sh-charity" });
    expect(answer).toMatchObject({ ok: false, state: { lost: null } });
    expect(reasonOf(answer)).not.toContain("is not on your schedule");
    expect(reasonOf(answer)).toContain("can't tell");
    await h.did(h.schedule.refresh());
    expect(h.next()).toMatchObject({ startsAt: FRIDAY + HOUR, show: "sh-charity" });
    expect(h.settings.get(scheduleArea).moving).toEqual([]);
  });

  it("keeps the note when Twitch doesn't answer the delete, and offers the stream back when it goes after all", async () => {
    const h = await friday();
    h.fake.fail("DELETE", { lateMs: 60_000 });
    const answer = await move(h);
    expect(answer).toMatchObject({ ok: false, state: { lost: null } });
    expect(reasonOf(answer)).toContain("Twitch did not answer");
    await h.time.advance(10 * 60_000);
    expect(h.fake.streams).toEqual([]);
    expect(h.schedule.state().lost).toMatchObject({ title: "Survival with the Guild", time: "19:00" });
    expect(await h.did(h.schedule.putBack(true))).toMatchObject({ ok: true, state: { lost: null, next: { startsAt: FRIDAY, show: "sh-normal" } } });
  });

  it("lets the note go when a read some minutes later still shows the old one", async () => {
    const h = await friday();
    h.fake.fail("DELETE", "before");
    await move(h);
    await h.did(h.schedule.refresh());
    expect(h.settings.get(scheduleArea).moving).toHaveLength(1);
    await h.time.advance(12 * 60_000);
    expect(h.settings.get(scheduleArea).moving).toEqual([]);
    expect(h.schedule.state()).toMatchObject({ lost: null, next: { startsAt: FRIDAY, show: "sh-normal" } });
  });

  it("doesn't take an old copy of the schedule for the stream being back", async () => {
    const h = await friday();
    h.fake.showsLateMs = 30_000;
    h.fake.fail("POST", REFUSED, REFUSED, REFUSED, REFUSED);
    expect(await move(h)).toMatchObject({ ok: false, state: { lost: { time: "19:00" } } });
    await h.did(h.schedule.refresh());
    await h.time.advance(10 * 60_000);
    expect(h.schedule.state().lost).toMatchObject({ time: "19:00" });
  });

  it("says when Twitch took a change that doesn't show yet", async () => {
    const h = await friday();
    h.fake.showsLateMs = 30_000;
    expect(await move(h)).toMatchObject({ ok: true, note: expect.stringContaining("doesn't show it yet") as string });
    await h.time.advance(30_000);
    await h.did(h.schedule.refresh());
    expect(h.next()).toMatchObject({ startsAt: FRIDAY + HOUR, show: "sh-normal" });
  });

  it("doesn't take off a second stream while the first is on the schedule neither way", async () => {
    const h = await friday();
    h.fake.put({ startsAt: at("2026-12-21T19:00Z"), title: "Monday" });
    h.fake.fail("POST", REFUSED, REFUSED, REFUSED, REFUSED);
    await move(h);
    h.fake.sent.length = 0;
    expect(reasonOf(await move(h))).toContain('First put "Survival with the Guild" back');
    expect(h.kinds()).toEqual([]);
    expect(h.schedule.state().lost).toMatchObject({ title: "Survival with the Guild" });
  });

  it("keeps each channel's note while another one is signed in", async () => {
    const h = await friday();
    h.fake.fail("POST", REFUSED, REFUSED, REFUSED, REFUSED);
    await move(h);
    await h.signIn(other, ["schedule"], undefined, true);
    h.schedule.changed();
    await h.time.settle();
    expect(h.schedule.state().lost).toBeNull();
    await h.did(h.schedule.add(form({ title: "Theirs" })));
    h.fake.fail("POST", REFUSED, REFUSED, REFUSED, REFUSED);
    await move(h);
    expect(h.schedule.state().lost).toMatchObject({ title: "Theirs" });
    await h.signIn(streamer, ["schedule"], undefined, true);
    h.schedule.changed();
    await h.time.settle();
    expect(h.schedule.state().lost).toMatchObject({ title: "Survival with the Guild" });
  });

  it("keeps a note from before the change of shape", async () => {
    const old = {
      links: [
        {
          channel: "1001",
          show: "sh-normal",
          weekly: true,
          weekday: 4,
          date: "2026-12-18",
          time: "19:00",
          title: "Main show",
          ids: ["a"],
          seenAt: FRIDAY - DAY,
        },
      ],
      picked: { channel: "1001", startsAt: 5, show: "sh-normal" },
      moving: {
        channel: "1001",
        weekday: 4,
        time: "19:00",
        title: "Main show",
        category: MINECRAFT,
        minutes: 180,
        show: "sh-normal",
        to: { weekday: 4, time: "20:00" },
      },
    };
    const none = await setup({ v1: { ...old, moving: null } });
    expect(none.settings.get(scheduleArea)).toMatchObject({ picked: old.picked, moving: [], holidays: [] });
    expect(none.settings.get(scheduleArea).links).toHaveLength(1);
    const h = await setup({ v1: old });
    expect(h.settings.get(scheduleArea).moving).toMatchObject([old.moving]);
    h.fake.put({ startsAt: FRIDAY + 2 * DAY, title: "Another" });
    await h.did(h.schedule.refresh());
    expect(h.schedule.state().lost).toEqual({ title: "Main show", weekday: 4, time: "19:00" });
  });
});

describe("clocks", () => {
  it("moves a weekly stream opened in a week after the clocks change", async () => {
    const h = await setup();
    h.fake.put({ startsAt: FRIDAY, title: "Main show" });
    await h.did(h.schedule.refresh());
    const summer = await h.shown("2027-04-05", "Main show");
    expect(await h.did(h.schedule.change(summer, formOf(summer, { time: "21:00" }), true))).toMatchObject({ ok: true, note: null });
    expect(h.kinds()).toEqual(["DELETE", "POST"]);
    expect(h.next().startsAt).toBe(at("2026-12-18T21:00Z"));
  });

  // Phoenix never changes its clocks; New York does, on other weeks than here.
  it.each(["America/Phoenix", "America/New_York"])("keeps the running order of a stream made in %s when only one zone's clocks change", async (zone) => {
    const h = await setup();
    const FIRST = at("2026-12-19T02:00Z");
    h.fake.put({ startsAt: FIRST, zone, title: "Evening" });
    for (let d = 1; d < 6; d++) h.fake.put({ startsAt: FRIDAY + d * DAY, title: "Evening", minutes: 120 });
    await h.did(h.schedule.refresh());
    await h.did(h.schedule.change(h.next(), formOf(h.next(), { show: "sh-normal" }), false));
    const there = wallTime(FIRST, zone);
    // Opened every other week, over both clock changes here.
    for (let days = 9; days < 350; days += 14) {
      await h.reopen(new Date(FIRST + days * DAY).toISOString());
      const startsAt = instantOf(addDays(there.date, days + 5), there.time, zone);
      const { streams } = await h.schedule.week(mondayOf(wallTime(startsAt, LONDON).date));
      expect(streams.filter((s) => s.show !== null).map((s) => s.startsAt)).toEqual([startsAt]);
    }
  });

  it("cancels by Twitch's clock", async () => {
    const h = await setup();
    h.fake.put({ startsAt: FRIDAY, title: "Main show" });
    h.fake.aheadMs = 2 * 60_000;
    await h.goTo("2026-12-18T18:59Z");
    await h.did(h.schedule.refresh());
    const first = h.next();
    expect(first).toMatchObject({ startsAt: FRIDAY, canCancel: false });
    expect(await h.did(h.schedule.cancel(first.id, first.startsAt))).toMatchObject({ ok: false });
    expect(h.kinds()).toEqual([]);
  });
});

describe("a holiday with nothing on the schedule", () => {
  it("is shown, and switches itself off the day after", async () => {
    const h = await setup();
    expect(await h.did(h.schedule.setHoliday({ from: "2026-12-17", until: "2026-12-18" }))).toMatchObject({
      ok: true,
      note: null,
      state: { any: false, holiday: { until: "2026-12-18", now: true } },
    });
    expect(h.schedule.forChat()).toEqual({ kind: "none", holidayUntil: "2026-12-18" });
    h.stop();
    const again = h.make();
    again.start();
    await h.time.settle();
    expect(again.state().holiday).toMatchObject({ until: "2026-12-18" });
    await h.time.advance(2 * DAY);
    expect(h.fake.vacation).toBeNull();
    expect(again.state().holiday).toBeNull();
    expect(h.settings.get(scheduleArea).holidays).toEqual([]);
  });

  it("is ended by hand, and stays after the last stream is deleted", async () => {
    const h = await setup();
    h.fake.put({ startsAt: FRIDAY });
    await h.did(h.schedule.setHoliday({ from: "2026-12-17", until: "2026-12-24" }));
    await h.did(h.schedule.remove(await h.shown("2026-12-21", "")));
    expect(h.schedule.state()).toMatchObject({ any: false, holiday: { until: "2026-12-24" } });
    h.fake.fail("SETTINGS", "before");
    expect(await h.did(h.schedule.setHoliday(null))).toMatchObject({ ok: false, state: { holiday: { until: "2026-12-24" } } });
    expect(await h.did(h.schedule.setHoliday(null))).toMatchObject({ ok: true, note: null, state: { holiday: null } });
    expect(h.fake.vacation).toBeNull();
  });

  it("is forgotten once Twitch shows it was ended there", async () => {
    const h = await setup();
    const s = h.fake.put({ startsAt: FRIDAY });
    await h.did(h.schedule.setHoliday({ from: "2026-12-17", until: "2026-12-24" }));
    h.fake.vacation = null;
    await h.time.advance(31 * 60_000);
    h.fake.streams.splice(h.fake.streams.indexOf(s), 1);
    await h.did(h.schedule.refresh());
    expect(h.schedule.state()).toMatchObject({ any: false, holiday: null });
  });

  it("says so when Twitch won't take the days", async () => {
    const h = await setup();
    h.fake.fail("SETTINGS", { status: 400, message: "The vacation_start_time field is not valid." });
    expect(await h.did(h.schedule.setHoliday({ from: "2026-12-18", until: "2026-12-19" }))).toMatchObject({
      ok: false,
      field: "holiday",
      reason: "Twitch would not take those days. Choose others.",
    });
  });
});

describe("a move, whatever fails on the way", () => {
  const WAYS: Record<string, readonly ScheduleFault[]> = {
    GET: ["before"],
    POST: ["before", "after", REFUSED],
    PATCH: ["before", "after", REFUSED],
    DELETE: ["before", "after", REFUSED, { lateMs: 20_000 }],
  };
  const name = (f: ScheduleFault | undefined): string => (f === undefined ? "ok" : typeof f === "string" ? f : "lateMs" in f ? "late" : "refused");

  // Never more than `most` go wrong in one move: both adds refused twice is four.
  it.each([
    ["onto its own old time", "20:00", 0, 4],
    ["with a Twitch that shows each change 10 seconds later", "20:00", 10_000, 4],
    ["to another time, so the new one comes first", "22:30", 0, 3],
  ])(
    "never loses the stream without saying so and offering it back, and keeps what went with it: %s",
    async (_, time, showsLateMs, most) => {
      const h = await setup();
      const wrong: string[] = [];
      let runs = 0;
      /** Which way each request of the move goes, from 0 for right. Every path is taken once. */
      let path: number[] = [];
      do {
        runs++;
        const nextFriday = (): number => nextWeekly(4, "19:00", LONDON, h.time.clock.now().getTime());
        if (nextFriday() - h.time.clock.now().getTime() < HOUR) await h.time.advance(2 * HOUR);
        const friday = nextFriday();
        const monday = mondayOf(wallTime(friday, LONDON).date);
        const other = { startsAt: friday - 5 * HOUR, title: "Main show" };
        h.fake.streams.length = 0;
        h.fake.put(other);
        h.fake.put({ startsAt: friday, title: "Main show", cancelled: [friday] });
        await h.settings.update(scheduleArea, (s) => ({ ...s, links: [], moving: [] }));
        await h.did(h.schedule.refresh());
        const opened = (await h.schedule.week(monday)).streams.find((s) => s.startsAt === friday)!;
        await h.did(h.schedule.change(opened, formOf(opened, { show: "sh-charity" }), false));

        h.fake.showsLateMs = showsLateMs;
        const ways: number[] = [];
        const went: string[] = [];
        h.fake.decide = (what) => {
          const failed = path.slice(0, ways.length).filter((way) => way > 0).length;
          const way = (path[ways.length] ??= 0);
          ways.push(failed < most ? WAYS[what]!.length + 1 : 1);
          const fault = way === 0 ? undefined : WAYS[what]![way - 1];
          went.push(`${what} ${name(fault)}`);
          return fault;
        };
        const was = { ...opened, show: "sh-charity" };
        const answer = await h.did(h.schedule.change(was, formOf(was, { time }), true));
        h.fake.decide = null;
        h.fake.showsLateMs = 0;

        const said = answer.ok ? (answer.note ?? "") : answer.reason;
        const check = (what: string, right: boolean): void => {
          if (!right) wrong.push(`${what}: ${went.join(", ")}: ${answer.ok} ${said}`);
        };
        const mine = () => h.fake.streams.filter((s) => s.startsAt !== other.startsAt);
        const isOld = mine().some((s) => s.startsAt === friday);
        const isNew = mine().some((s) => s.startsAt !== friday);
        check("says moved", !answer.ok || (isNew && !isOld));
        check("says nothing moved", !/nothing has moved|Nothing was added/.test(said) || !isNew);
        check("says it is back", !said.includes("is back on") || isOld);
        check("says it is off", !said.includes("is not on your schedule now") || (!isOld && !isNew));
        check("offers one that is there", showsLateMs > 0 || answer.state.lost === null || (!isOld && !isNew));
        check("says cancelled", !said.includes("stays cancelled") || mine()[0]!.cancelled.length > 0);

        await h.did(h.schedule.refresh());
        await h.time.advance(6 * 60_000);
        await h.did(h.schedule.refresh());
        check("lost without a word", mine().length > 0 || h.schedule.state().lost !== null);
        check("offered though it is there", mine().length === 0 || h.schedule.state().lost === null);
        const saidTwice = time === "22:30" && /is there too|press Read again and look|Press Read again before/.test(said);
        check("there twice", mine().length < 2 || saidTwice);
        check(
          "the other one was touched",
          h.fake.streams.some((s) => s.startsAt === other.startsAt && s.cancelled.length === 0),
        );
        if (mine().length === 0) await h.did(h.schedule.putBack(true));
        const shown = (await h.schedule.week(monday)).streams.filter((s) => s.startsAt !== other.startsAt).at(-1);
        check("running order dropped", shown?.show === "sh-charity");
        check("week on again without a word", shown?.cancelled === true || /on again|may be on|had cancelled/.test(said));
        check("note left", h.settings.get(scheduleArea).moving.length === 0);

        path = path.slice(0, ways.length);
        while (path.length > 0 && path.at(-1)! + 1 >= ways[path.length - 1]!) path.pop();
        if (path.length > 0) path[path.length - 1]!++;
      } while (path.length > 0);
      expect([wrong.length, wrong.slice(0, 20)]).toEqual([0, []]);
      expect(runs).toBeGreaterThan(50);
    },
    120_000,
  );
});
