/** The Studio's Home: my last stream and its recap, and my next one. */
import { expect } from "vitest";
import { addDays, instantOf, longDate, wallTime, type Recap, type RecapsKept } from "../../../../packages/protocol/src/index.js";
import { readLength } from "../../../../apps/desktop/src/renderer/schedule/schedule-format.js";
import { recapRoute } from "../../../../apps/desktop/src/renderer/recaps/recaps-format.js";
import { at, Given, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { changeShow, haveShow, partOf, pickShow } from "./my-show.js";

const Core = at("core");
const ZONE = "Europe/London";
const MINUTE = 60_000;
const facts = (rows: Under["rows"]): Record<string, string> => Object.fromEntries(rows.map(({ what = "", is = "" }) => [what, is]));
const only = (said: Record<string, string>, may: string[]): void => {
  const strange = Object.keys(said).filter((what) => !may.includes(what));
  if (strange.length > 0) throw new Error(`Say what ${strange.join(", ")} is, in steps/shared/home.ts`);
};
/** "Friday 18 December 2026", with a time after it or this one. */
const timeOf = (said: string, usual = "19:00"): number => {
  const [, date = said, clock = usual] = /^(.*?\d{4})(?: (\d\d:\d\d))?$/.exec(said) ?? [];
  const ms = Date.parse(`${date} 12:00 UTC`);
  if (Number.isNaN(ms)) throw new Error(`"${said}" is no day`);
  return instantOf(new Date(ms).toISOString().slice(0, 10), clock, ZONE);
};

// ------------------------------------------------------------ my last stream

const LAST = "rc-laststream";
const counted = (said: string | undefined): number | null => (said === undefined || said === "not known" ? null : Number(said));
Given("my last stream was:", async (world: World, { rows }: Under) => {
  const said = facts(rows);
  only(said, ["Started", "Length", "New followers", "Subs", "Raids", "Alerts played", "Commands used"]);
  const startedAt = timeOf(said.Started!);
  const minutes = readLength(said.Length ?? "2 h")!;
  const endedAt = startedAt + minutes * MINUTE;
  const recap: Recap = {
    id: LAST,
    channel: world.onTwitch.me.name,
    startedAt,
    endedAt,
    minutes,
    title: "Building the nether hub",
    category: "Minecraft",
    viewers: { most: null, average: null },
    followers: Number(said["New followers"] ?? 0),
    subs: Number(said.Subs ?? 0),
    gifted: 0,
    money: [],
    bits: 0,
    moments: Array.from({ length: Number(said.Raids ?? 0) }, (_, i) => ({
      kind: "raid",
      at: startedAt + (i + 1) * MINUTE,
      name: `raider${i + 1}`,
      viewers: 5,
      welcomed: false,
    })),
    thank: [],
    thankMore: 0,
    parts: [],
    segments: [{ startedAt, endedAt, video: null }],
    noPastStreams: true,
    pastStreamGone: false,
    postedAt: null,
    alerts: counted(said["Alerts played"]),
    commands: counted(said["Commands used"]),
  };
  await world.keepInstead("recaps", () => ({ recaps: [recap], ready: null }));
});
Given("its recap is ready", (world: World) => world.keepInstead("recaps", (kept) => ({ ...kept, ready: LAST }) satisfies Partial<RecapsKept>));
Core.When("I put its recap away", (world: World) => world.does((client) => client.request("recaps.seen", { id: LAST })));
const recaps = async (world: World) => (await world.client()).request("recaps.get", {});
Core.Then("no recap is ready", async (world: World) => expect((await recaps(world)).ready).toBeNull());
/** "Friday 18 December". */
const dayOf = (ms: number): string => longDate(wallTime(ms, ZONE).date);
Core.Then("my recaps are:", async (world: World, { rows }: Under) =>
  expect((await recaps(world)).recaps.map(({ startedAt }) => ({ stream: dayOf(startedAt) }))).toEqual(rows),
);

// ------------------------------------------------------------ my next stream

/** Put there on Twitch's own site, and read by ShowSteward. */
const isRead = async (world: World): Promise<void> => {
  expect(await world.time.during((await world.client()).request("schedule.refresh", {}), 50)).toMatchObject({ ok: true });
  await world.time.settle();
};
Given("my next stream on Twitch is:", async (world: World, { rows }: Under) => {
  const said = facts(rows);
  only(said, ["Starts", "Title", "Category", "Running order"]);
  if (said.Category && said.Category !== "Minecraft") throw new Error(`Twitch's schedule has no category "${said.Category}" here`);
  world.schedule.it.put({
    startsAt: timeOf(said.Starts!),
    weekly: false,
    title: said.Title ?? "",
    minutes: 180,
    category: said.Category ? { id: "27471", name: said.Category } : null,
  });
  const [, name, parts] = /^(.+), with (\d+) parts$/.exec(said["Running order"] ?? "") ?? [];
  if (name) {
    await haveShow(world, name);
    const six = await Promise.all(Array.from({ length: Number(parts) }, (_, i) => partOf(world, { part: `Part ${i + 1}` })));
    await changeShow(world, (show) => ({ ...show, parts: six }), name);
    await pickShow(world, name);
  }
  await isRead(world);
});
Given("my Twitch schedule has {string}", async (world: World, what: string) => {
  const [, starts, clock] = /^a stream on (.+?) at (\d\d:\d\d)$/.exec(what) ?? [];
  const [, until] = /^a holiday until (.+)$/.exec(what) ?? [];
  const now = wallTime(world.time.now(), ZONE).date;
  /** This year's, when it isn't said. */
  const dated = (day: string): string => (/\d{4}$/.test(day) ? day : `${day} ${now.slice(0, 4)}`);
  if (starts) world.schedule.it.put({ startsAt: timeOf(dated(starts), clock), weekly: false, title: "Building the nether hub", minutes: 180, category: null });
  else if (until) {
    const last = wallTime(timeOf(dated(until)), ZONE).date;
    world.schedule.it.vacation = {
      start_time: new Date(instantOf(addDays(now, -1), "00:00", ZONE)).toISOString(),
      end_time: new Date(instantOf(last, "23:59", ZONE)).toISOString(),
    };
    // Twitch says nothing of a holiday while the schedule is empty.
    world.schedule.it.put({
      startsAt: instantOf(addDays(now, 1), "19:00", ZONE),
      weekly: true,
      title: "Building the nether hub",
      minutes: 180,
      category: null,
    });
  } else if (what !== "nothing") throw new Error(`Say what "${what}" on my schedule is, in steps/shared/home.ts`);
  await isRead(world);
});

// ------------------------------------------------------------ the recap's own page

const Page = at("screen");
Page.When("I open/opened the recap of {string} from the Home page", async (world: World, _day: string) => {
  await world.windows.goTo("Home");
  await world.windows.front().press("Open it");
});
/** From the message there that it is ready. */
Page.When("I open the recap of {string} from the dashboard", async (world: World, _day: string) => (await world.windows.show("dashboard")).press("Open it"));
Page.Then("the recap of {string} opens", async (world: World, day: string) => {
  const studio = world.windows.at("studio")!;
  expect(new URL(studio.page.url()).hash).toBe(recapRoute(LAST));
  await studio.says(day);
});
