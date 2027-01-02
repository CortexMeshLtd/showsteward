/** The Schedule page and what goes with it in the other windows: what stands on my schedule before I look, and what the page has of it. */
import { expect } from "vitest";
import { addDays, instantOf, longDate, wallTime } from "../../../../packages/protocol/src/index.js";
import type { Screen } from "../../run/screen.js";
import { canBeAsked } from "../../run/asked.js";
import { weekCalled, type StreamSeen } from "../../run/schedule-page.js";
import { at, Given, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { becomes } from "../shared/stream.js";
import { haveWidget } from "../shared/widgets.js";

const Page = at("screen");
const ZONE = "Europe/London";
const here = (world: World): Screen => world.windows.front();
const MINECRAFT = { id: "27471", name: "Minecraft" };

const reads = async (world: World): Promise<void> => {
  const client = await world.client();
  expect(await world.time.during(client.request("schedule.refresh", {}), 50)).toMatchObject({ ok: true });
  await world.time.settle();
};
/** "Sunday 24 January", or without its day of the week: the next there is. */
const dayOf = (world: World, said: string): string => {
  const today = wallTime(world.time.now(), ZONE).date;
  for (let i = 0; i < 330; i++) {
    const day = addDays(today, i);
    if (longDate(day) === said || longDate(day).endsWith(` ${said}`)) return day;
  }
  throw new Error(`"${said}" is no day to come`);
};
/** One stream and no other, at 19:00 where the story says no time. */
Given("my next stream is on {string}", async (world: World, when: string) => {
  if (when !== "no day at all") {
    const [day = "", time = "19:00"] = when.split(" at ");
    world.schedule.it.put({
      startsAt: instantOf(dayOf(world, day), time, ZONE),
      weekly: false,
      title: "Building the nether hub",
      minutes: 180,
      category: MINECRAFT,
      cancelled: [],
    });
  }
  await reads(world);
});
const away = async (world: World, from: string, until: string): Promise<void> => {
  const at = (day: string, time: string): string => new Date(instantOf(day, time, ZONE)).toISOString();
  world.schedule.it.vacation = { start_time: at(from, "00:00"), end_time: at(until, "23:59") };
  await reads(world);
};
Given("my holiday is until {string}", (world: World, until: string) => away(world, wallTime(world.time.now(), ZONE).date, dayOf(world, until)));
Given("Twitch shows I am away from {string} to {string}", (world: World, from: string, to: string) => away(world, dayOf(world, from), dayOf(world, to)));
/** Read then, and not since: it is later now, and still before it would be read again by itself. */
Given("my schedule was last read at {string}", async (world: World, time: string) => {
  await becomes(world, time);
  await reads(world);
  await world.time.advance(60_000);
});
/** The widget is on it: a story of it has it there. */
When("I open my overlay", async (world: World) => {
  await haveWidget(world, "Next stream");
  await world.overlay.ready();
});

// ------------------------------------------------------------ what the page has

const cardOf = async (world: World, name: string) => {
  const { page } = here(world);
  const card = page
    .locator(".card, section, [role=alert], [role=status]")
    .filter({ has: page.getByRole("heading", { name, exact: true }) })
    .filter({ visible: true });
  const note = page.locator(".sch-notice").filter({ hasText: name }).filter({ visible: true });
  const it = (await card.count()) > 0 ? card.last() : note.last();
  if ((await it.count()) === 0) throw new Error(`The page has no part called "${name}"`);
  return it;
};
Page.Then("{string} says:", async (world: World, name: string, { rows }: Under) => {
  const card = await cardOf(world, name);
  for (const { words = "" } of rows) await here(world).says(words, card);
});
Page.Then("{string} has the buttons:", async (world: World, name: string, { rows }: Under) => {
  const there = (await (await cardOf(world, name)).getByRole("button").allInnerTexts()).map((words) => words.trim());
  expect(there).toEqual(rows.map(({ button }) => button));
});
Page.Then('"Day" is the date of that Saturday', async (world: World) => {
  const today = wallTime(world.time.now(), ZONE).date;
  const saturday = [0, 1, 2, 3, 4, 5, 6].map((days) => addDays(today, days)).find((day) => longDate(day).startsWith("Saturday "))!;
  expect(await here(world).valueOf("Day")).toBe(saturday);
});
Page.Then("the page shows the schedule of {string}", async (world: World, name: string) => {
  expect(await world.onTwitch.signedInAs()).toBe(name);
  const { page } = here(world);
  // A week of it, or that nothing is on it; and no word of a sign-in it waits for.
  expect(await page.locator(".sch-week").or(page.getByText("No streams on your schedule")).filter({ visible: true }).count()).toBeGreaterThan(0);
  await here(world).saysNot("Connect Twitch");
});
/** All that is in it, by the name the page has for the week. */
Page.Then("the week {string} has:", async (world: World, name: string, { rows }: Under) => {
  const all = await weekCalled(here(world), name);
  const columns = Object.keys(rows[0]!) as (keyof StreamSeen)[];
  expect(all.map((one) => Object.fromEntries(columns.map((column) => [column, one[column]])))).toEqual(rows);
});
/** "2026-12-28", as "28 December". */
const dayAndMonth = (day: string): string => longDate(day).split(" ").slice(1).join(" ");
const inHours = (minutes: number): string => {
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  return [hours > 0 ? `${hours} hour${hours === 1 ? "" : "s"}` : "", rest > 0 ? `${rest} minutes` : ""].filter(Boolean).join(" ");
};
canBeAsked("Cancel a stream", "schedule.cancel");
canBeAsked("Delete a stream", "schedule.remove");
canBeAsked<{ on: boolean; from: string; until: string }>("Set my holiday", "schedule.setHoliday", {
  is: ({ on }) => on,
  with: ({ from, until }) => ({ "First day away": dayAndMonth(from), "Last day away": dayAndMonth(until) }),
});
const known = [
  ["Add a stream", "schedule.add"],
  ["Change a stream", "schedule.change"],
] as const;
for (const [words, method] of known)
  canBeAsked<{ form: { title: string; time: string; minutes: number }; move?: boolean }>(words, method, {
    with: ({ form }) => ({ Title: form.title, Starts: form.time, "How long": inHours(form.minutes) }),
  });
