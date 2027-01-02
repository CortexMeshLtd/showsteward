/** When I stream: my schedule on Twitch, as it is there and as ShowSteward has it, and what I change on it. */
import { expect } from "vitest";
import {
  addDays,
  dayWords,
  instantOf,
  longDate,
  mondayOf,
  nextWeekly,
  wallTime,
  weekdayName,
  weekdayOf,
  type ScheduleForm,
  type ScheduleResult,
  type ScheduleStream,
} from "../../../../packages/protocol/src/index.js";
import { formOf, readLength } from "../../../../apps/desktop/src/renderer/schedule/schedule-format.js";
import { button } from "../../run/by-name.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { haveShow, pickShow, showCalled } from "../shared/my-show.js";
import { offers } from "../shared/told.js";

const Core = at("core");
type Row = Record<string, string>;
const ZONE = "Europe/London";
const DAY = 24 * 3_600_000;
const MINUTE = 60_000;
const DAYS = [0, 1, 2, 3, 4, 5, 6].map(weekdayName);

// ------------------------------------------------------------ what a table says

const CATEGORIES: Record<string, { id: string; name: string }> = { Minecraft: { id: "27471", name: "Minecraft" } };
const categoryOf = (name: string | undefined): { id: string; name: string } | null => {
  if (!name) return null;
  const found = CATEGORIES[name];
  if (!found) throw new Error(`Twitch's schedule has no category "${name}" here. It has: ${Object.keys(CATEGORIES).join(" · ")}`);
  return found;
};
const lengthOf = (said: string): number => {
  const minutes = readLength(said);
  if (minutes === null) throw new Error(`"${said}" is no length of a stream`);
  return minutes;
};
interface Said {
  startsAt: number;
  weekly: boolean;
}
/** Every start a row speaks of: "Friday, Saturday" are two streams, "every day until then" one for each day. */
function startsIn(world: World, { day = "", starts = "", "how often": often = "every week" }: Row, all: Row[]): Said[] {
  const now = world.time.now();
  const today = wallTime(now, ZONE).date;
  const weekly = often === "every week";
  const [, name, weeks] = /^the (\w+) (\d+) weeks off$/.exec(day) ?? [];
  if (name) {
    const next = nextWeekly(DAYS.indexOf(name), starts, ZONE, now);
    return [{ startsAt: instantOf(addDays(wallTime(next, ZONE).date, 7 * Number(weeks)), starts, ZONE), weekly }];
  }
  if (day === "every day until then") {
    const last = all.find((row) => row.day?.endsWith("weeks off"));
    if (last) world.schedule.until = startsIn(world, last, all)[0]!.startsAt;
    const days: Said[] = [];
    for (let date = today; instantOf(date, starts, ZONE) < world.schedule.until; date = addDays(date, 1))
      if (instantOf(date, starts, ZONE) > now) days.push({ startsAt: instantOf(date, starts, ZONE), weekly });
    return days;
  }
  return day.split(", ").map((one) => {
    const weekday = DAYS.indexOf(one);
    if (weekday < 0) throw new Error(`"${one}" is no day of a schedule`);
    return { startsAt: nextWeekly(weekday, starts, ZONE, now), weekly };
  });
}
/** The start of the week that is cancelled, by "this week" or its date. */
const cancelledIn = ({ cancelled = "" }: Row, startsAt: number): number[] => {
  if (cancelled === "") return [];
  for (let i = 0; i < 10; i++)
    if (cancelled === "this week" || longDate(wallTime(startsAt + i * 7 * DAY, ZONE).date) === cancelled) return [startsAt + i * 7 * DAY];
  throw new Error(`"${cancelled}" is no week of it`);
};

/** What ShowSteward has of two weeks, as its page shows them. */
async function known(world: World): Promise<ScheduleStream[]> {
  const client = await world.client();
  const monday = mondayOf(wallTime(world.time.now(), ZONE).date);
  const weeks = [monday, addDays(monday, 7)].map((one) => world.time.during(client.request("schedule.week", { monday: one }), 50));
  return (await Promise.all(weeks)).flatMap(({ streams }) => streams);
}
const nextCalled = async (world: World, title: string): Promise<ScheduleStream> => {
  const all = (await known(world)).filter((one) => one.title === title);
  const found = all.find(({ startsAt, cancelled }) => startsAt > world.time.now() && !cancelled) ?? all.at(-1);
  if (found) return found;
  // Further off than the weeks its page opens with.
  const there = world.schedule.streams().find((one) => one.title === title);
  if (!there) throw new Error(`Nothing on my schedule is called "${title}"`);
  const monday = mondayOf(wallTime(there.next, ZONE).date);
  const { streams } = await world.time.during((await world.client()).request("schedule.week", { monday }), 50);
  return streams.find((one) => one.title === title)!;
};

// ------------------------------------------------------------ how it is

const readsIt = async (world: World): Promise<void> => {
  const client = await world.client();
  expect(await world.time.during(client.request("schedule.refresh", {}), 50)).toMatchObject({ ok: true });
  await world.time.settle();
};
/** Put there on Twitch's own site before the story, and read by ShowSteward. The running order is chosen in ShowSteward. */
async function put(world: World, rows: Row[]): Promise<void> {
  for (const row of rows)
    for (const { startsAt, weekly } of startsIn(world, row, rows))
      world.schedule.it.put({
        startsAt,
        weekly,
        title: row.title ?? "",
        minutes: row.length ? lengthOf(row.length) : 180,
        category: categoryOf(row.category),
        cancelled: cancelledIn(row, startsAt),
      });
  await readsIt(world);
  for (const row of rows) {
    const name = row["running order"];
    if (!name) continue;
    const show = await haveShow(world, name);
    const days = (row.day ?? "").split(", ");
    for (const was of await known(world)) {
      if (was.title !== row.title || was.show === show.id || !days.includes(weekdayName(wallTime(was.startsAt, ZONE).weekday))) continue;
      await world.puts((client) => client.request("schedule.change", { was, form: { ...formOf(was, "", ZONE), show: show.id }, move: false }));
    }
  }
}
Given("my schedule on Twitch is:", (world: World, { rows }: Under) => put(world, rows));
Given("{string} is on my schedule on {string}", (world: World, title: string, when: string) => {
  const [day = "", starts = ""] = when.split(" ");
  return put(world, [{ title, day, starts }]);
});
Given("nothing is on my schedule", async (world: World) => {
  expect(world.schedule.it.streams).toEqual([]);
  await readsIt(world);
});

const HOW_OFTEN = (weekly: boolean): string => (weekly ? "every week" : "once");
Then("my schedule on Twitch is:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const there = world.schedule.streams();
  const said = (row: Row, { next, weekly, title, minutes, category, cancelled }: (typeof there)[number]): Row => {
    const { date, time } = wallTime(next, ZONE);
    const all: Row = {
      title,
      category: category?.name ?? "",
      day: weekly ? weekdayName(weekdayOf(date)) : longDate(date),
      starts: time,
      length: String(minutes),
      "how often": HOW_OFTEN(weekly),
      cancelled: cancelled.map((one) => longDate(wallTime(one, ZONE).date)).join(", "),
    };
    return Object.fromEntries(Object.keys(row).flatMap((key) => (key in all ? [[key, all[key]!]] : [])));
  };
  const wanted = rows
    .flatMap((row) => startsIn(world, row, rows).map((one) => ({ ...one, row })))
    .sort((a, b) => a.startsAt - b.startsAt)
    .map(({ row: { "running order": _show, ...row }, startsAt, weekly }) => ({
      ...row,
      day: weekly ? weekdayName(wallTime(startsAt, ZONE).weekday) : longDate(wallTime(startsAt, ZONE).date),
      ...(row.length ? { length: String(lengthOf(row.length)) } : {}),
      ...(row["how often"] ? { "how often": HOW_OFTEN(weekly) } : {}),
    }));
  expect(there.map((one, i) => said(wanted[i] ?? wanted[0] ?? {}, one))).toEqual(wanted);

  // What ShowSteward goes by, without being asked to read it again: the next one, and what goes with it.
  const { next } = await (await world.client()).request("schedule.get", {});
  const first = there.filter(({ next: startsAt, cancelled }) => startsAt > world.time.now() && !cancelled.includes(startsAt))[0];
  if (first && first.cancelled.length === 0) expect({ next: next?.title, at: next?.startsAt }).toEqual({ next: first.title, at: first.next });
  for (const { title = "", "running order": name } of rows) {
    if (!name) continue;
    const { show } = await showCalled(world, name);
    expect({ title, show: (await nextCalled(world, title)).show }).toEqual({ title, show: show.id });
  }
});
Then("nothing is on my schedule", async (world: World) => {
  await world.time.settle();
  expect(world.schedule.it.streams.map(({ title }) => title)).toEqual([]);
  expect(await (await world.client()).request("schedule.get", {})).toMatchObject({ any: false, next: null });
});
/** As ShowSteward has it: "Friday 19:00 and Saturday 19:00" are both there. */
Then("{string} is on my schedule on {string}", async (world: World, title: string, when: string) => {
  await world.time.settle();
  const its = (await known(world)).filter((one) => one.title === title && !one.cancelled && one.startsAt > world.time.now());
  const days = its.map(({ startsAt }) => `${weekdayName(wallTime(startsAt, ZONE).weekday)} ${wallTime(startsAt, ZONE).time}`);
  expect([...new Set(days)].sort()).toEqual(when.split(" and ").sort());
});
Then("{string} was never taken off my schedule", (world: World, title: string) => {
  expect(world.schedule.it.streams.map((one) => one.title)).toContain(title);
  expect(world.schedule.it.sent.filter(({ what }) => what === "DELETE")).toEqual([]);
});
const nextWords = async (world: World): Promise<string | null> => {
  await world.time.settle();
  const { next } = await (await world.client()).request("schedule.get", {});
  if (!next) return null;
  const { date, time } = wallTime(next.startsAt, ZONE);
  return `${longDate(date)} at ${time}`;
};
Then("my next stream is on {string}", async (world: World, when: string) => expect(await nextWords(world)).toBe(when));
Then("there is no next stream", async (world: World) => expect(await nextWords(world)).toBeNull());
Then("my schedule was last read at {string}", async (world: World, time: string) => {
  await world.time.settle();
  const { readAt } = await (await world.client()).request("schedule.get", {});
  expect(readAt && wallTime(readAt, ZONE).time).toBe(time);
});

// ------------------------------------------------------------ what I change on it

/** `done`: what its page says when it is, with whatever ShowSteward has to add beside it. */
async function sends(world: World, done: string, ask: () => Promise<ScheduleResult>): Promise<void> {
  let told: string[] = [];
  await world.does(async () => {
    const answer = await ask();
    if (!answer.ok) return answer;
    told = [done, answer.note ?? ""].filter(Boolean);
  });
  world.answered.push(...told);
}
Core.When("I add to my schedule:", async (world: World, { rows }: Under) => {
  // What happens to it on the way is said after it.
  if (world.next === "Twitch does it, but its answer never arrives") world.schedule.it.fail("POST", "after");
  for (const row of rows) {
    const [{ startsAt, weekly } = { startsAt: 0, weekly: true }] = startsIn(world, row, rows);
    const { date, weekday, time } = wallTime(startsAt, ZONE);
    const show = row["running order"] ? (await haveShow(world, row["running order"])).id : null;
    const form: ScheduleForm = {
      title: row.title ?? "",
      category: categoryOf(row.category),
      weekly,
      weekday,
      date,
      time,
      minutes: row.length ? lengthOf(row.length) : 180,
      show,
    };
    await sends(world, "Added to Twitch", async () => (await world.client()).request("schedule.add", { form }));
  }
});
const CHANGES: Record<string, (form: ScheduleForm, is: string) => ScheduleForm> = {
  Title: (form, title) => ({ ...form, title }),
  Starts: (form, time) => ({ ...form, time }),
  Day: (form, day) => ({ ...form, weekday: DAYS.indexOf(day) }),
  "How long": (form, is) => ({ ...form, minutes: lengthOf(is) }),
};
/** A weekly one that moves is asked about first: "Move it". */
async function change(world: World, title: string, rows: Row[]): Promise<void> {
  const was = await nextCalled(world, title);
  const form = rows.reduce(
    (now, { what = "", is = "" }) => {
      const set = CHANGES[what];
      if (!set) throw new Error(`Say what "${what}" of a stream is, in steps/show/schedule.ts`);
      return set(now, is);
    },
    formOf(was, "", ZONE),
  );
  const client = await world.client();
  await sends(world, "Changed on Twitch", async () => {
    const answer = await client.request("schedule.change", { was, form, move: false });
    return !answer.ok && answer.asksToMove ? client.request("schedule.change", { was, form, move: true }) : answer;
  });
}
Core.When("I change {string} on my schedule to have:", (world: World, title: string, { rows }: Under) => change(world, title, rows));
Core.When("I cancel the next {string}", async (world: World, title: string) => {
  const [, late] = /^Twitch only gets it at "(\d\d:\d\d)"$/.exec(world.next) ?? [];
  if (late) {
    const now = world.time.now();
    const held = instantOf(wallTime(now, ZONE).date, late, ZONE) - now;
    // Held up on its way: by then Twitch's clock has gone on, and what is next there is another.
    world.schedule.it.decide = (what) => {
      if (what === "PATCH") world.schedule.it.aheadMs = held;
      return undefined;
    };
  }
  const { id, startsAt } = await nextCalled(world, title);
  await sends(world, "", async () => (await world.client()).request("schedule.cancel", { id, startsAt }));
});
const remove = async (world: World, title: string): Promise<void> => {
  const was = await nextCalled(world, title);
  await sends(world, "", async () => (await world.client()).request("schedule.remove", { was }));
};
Core.When("I delete {string} from my schedule", remove);
When("I delete everything from my schedule", async (world: World) => {
  for (const { title } of world.schedule.streams()) await remove(world, title);
});
Core.Then("I {can} cancel the {string} of {string}", async (world: World, can: boolean, title: string, which: string) => {
  const today = wallTime(world.time.now(), ZONE).date;
  const day = which === "today" ? today : addDays(today, 7);
  const its = (await known(world)).find(({ startsAt, title: name }) => name === title && wallTime(startsAt, ZONE).date === day);
  if (!its) throw new Error(`There is no "${title}" ${dayWords(day, today)}`);
  // Its card has the button only while it can.
  expect({ button: its.canCancel }).toEqual({ button: can });
  const answer = await world.time.during((await world.client()).request("schedule.cancel", { id: its.id, startsAt: its.startsAt }), 50);
  expect(answer.ok).toBe(can);
  expect(world.schedule.it.streams.find((one) => one.title === title)!.cancelled).toEqual(can ? [its.startsAt] : []);
});
Core.When("I open the Schedule page", async (world: World) => {
  // What the page asks for as it opens.
  await world.does((client) => client.request("schedule.refresh", {}));
});

// ------------------------------------------------------------ what Twitch does with it

When("Twitch does it, but its answer never arrives", (world: World) => {
  // "I add to my schedule" has seen to it.
  expect(world.schedule.it.sent.length).toBeGreaterThan(0);
});
When("Twitch only gets it at {string}", (world: World) => {
  // "I cancel" has seen to it.
  expect(world.schedule.it.sent.map(({ what }) => what)).toContain("PATCH");
});
const NO = { status: 400, message: "Not this time." };
const REFUSES: Record<string, (world: World) => void> = {
  "take the new title": (world) => void (world.schedule.it.badWord = "bad word"),
  "take the old one off": (world) => void (world.schedule.it.decide = (what) => (what === "DELETE" ? NO : undefined)),
  "cancel the raid": (world) =>
    world.twitch.route("DELETE /helix/raids", () => ({
      status: 500,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: 500, error: "Internal Server Error", message: "" }),
    })),
  "cancel a week": (world) => void (world.schedule.it.decide = (what) => (what === "PATCH" ? NO : undefined)),
};
When("Twitch refuses to {string}", (world: World, what: string) => {
  const refuses = REFUSES[what];
  if (!refuses) throw new Error(`Say what Twitch refuses with "${what}". There are: ${Object.keys(REFUSES).join(" · ")}`);
  refuses(world);
});
When("Twitch loses {string} while I move it", async (world: World, title: string) => {
  const { startsAt } = await nextCalled(world, title);
  const { time } = wallTime(startsAt + 60 * MINUTE, ZONE);
  // It takes the old one off, and then neither the new one nor the old one back, however often it is asked.
  world.schedule.it.decide = (what) => (what === "POST" ? NO : undefined);
  await change(world, title, [{ what: "Starts", is: time }]);
  world.schedule.it.decide = null;
});
When("I rename {string} to {string} on Twitch's own site", (world: World, title: string, to: string) => {
  const its = world.schedule.it.streams.find((one) => one.title === title);
  if (!its) throw new Error(`Nothing on my schedule is called "${title}"`);
  its.title = to;
});
When("my schedule has never been read", async (world: World) => {
  await world.closeShowSteward();
  world.schedule.it.decide = (what) => (what === "GET" ? "before" : undefined);
  await world.startShowSteward();
  expect(await (await world.client()).request("schedule.get", {})).toMatchObject({ status: "failed" });
});

const lostOne = async (world: World) => (await (await world.client()).request("schedule.get", {})).lost;
for (const [words, back] of [
  ["Put it back", true],
  ["Leave it off", false],
] as const)
  button(words, async (world) => {
    expect(await lostOne(world)).not.toBeNull();
    return (await world.client()).request("schedule.putBack", { back });
  });
offers("Put it back", async (world) => (await lostOne(world)) !== null);

// ------------------------------------------------------------ a holiday

/** "18 December": the next one there is, or that has just been. */
const dateOf = (world: World, said: string): string => {
  const today = wallTime(world.time.now(), ZONE).date;
  for (let i = -30; i < 330; i++) {
    const day = addDays(today, i);
    if (longDate(day) === said || longDate(day).endsWith(` ${said}`)) return day;
  }
  throw new Error(`"${said}" is no day`);
};
Core.When("I set my holiday from {string} to {string}", (world: World, from: string, until: string) =>
  sends(world, "", async () => (await world.client()).request("schedule.setHoliday", { on: true, from: dateOf(world, from), until: dateOf(world, until) })),
);
button("I'm back", async (world) => (await world.client()).request("schedule.setHoliday", { on: false }));
Then("Twitch shows I am away from {string} to {string}", async (world: World, from: string, to: string) => {
  await world.time.settle();
  const { vacation } = world.schedule.it;
  const day = (said: string): string => dateOf(world, said.replace(/^the (start|end) of /, ""));
  const about = (ms: number): string => `${longDate(wallTime(ms, ZONE).date)} ${wallTime(ms, ZONE).time}`;
  // To the minute; the end of a day is its last.
  expect(vacation && { from: about(Date.parse(vacation.start_time)), to: about(Date.parse(vacation.end_time)) }).toEqual({
    from: about(from === "now" ? world.time.now() : instantOf(day(from), "00:00", ZONE)),
    to: about(instantOf(day(to), "23:59", ZONE)),
  });
});
Then("Twitch doesn't show I am away", async (world: World) => {
  await world.time.settle();
  expect(world.schedule.it.vacation).toBeNull();
});
When("I make my holiday a day longer on Twitch's own site", (world: World) => {
  const { vacation } = world.schedule.it;
  vacation!.end_time = new Date(Date.parse(vacation!.end_time) + DAY).toISOString();
});

// ------------------------------------------------------------ tonight's

Given("the running order {string} is picked", async (world: World, name: string) => {
  await haveShow(world, name);
  await pickShow(world, name);
});
When("I pick the running order {string}", pickShow);
Then("the running order {string} is picked", async (world: World, name: string) => {
  await world.time.settle();
  const { shows, picked } = await (await world.client()).request("shows.get", {});
  expect(shows.find(({ show }) => show.id === picked)?.show.name).toBe(name);
});
const dueNow = async (world: World) => (await (await world.client()).request("schedule.get", {})).due;
offers("Use tonight's", async (world) => (await dueNow(world))?.offer != null);
button("Use tonight's", async (world) => {
  const due = await dueNow(world);
  if (!due?.offer) throw new Error("There is nothing to offer");
  return (await world.client()).request("schedule.useDue", { startsAt: due.stream.startsAt });
});
