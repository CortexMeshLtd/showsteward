/** The Recaps page in the Studio, and the dashboard's word that one is ready. The recaps were kept before the story began. */
import { expect } from "vitest";
import { recapDay, recapShortDay } from "../../../../apps/desktop/src/renderer/recaps/recaps-format.js";
import { recapSchema, type Recap } from "../../../../packages/protocol/src/index.js";
import { ME } from "../../run/people.js";
import { recapTilesOn, recapsListed, sectionsOn, thanksOn } from "../../run/recaps-page.js";
import type { Screen } from "../../run/screen.js";
import { at, justBefore, shape, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { becomes } from "../shared/stream.js";

const { Given, When, Then } = at("screen");
const here = (world: World): Screen => world.windows.front();
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

// ------------------------------------------------------------ recaps of streams before the story

const THANKS: Recap["thank"] = [
  { kind: "gift", name: "Kettle_Kat", words: "5 gift subs" },
  { kind: "donation", name: "Rookwood", words: "£10.00" },
  { kind: "raid", name: "OtherStreamer", words: "raid with 23" },
  { kind: "bits", name: "CosyBuilder", words: "500 bits" },
  { kind: "donation", name: "SubSam", words: "£5.00" },
  { kind: "bits", name: "VipVera", words: "300 bits" },
  { kind: "donation", name: "BlockByBlockBea", words: "£3.00" },
  { kind: "bits", name: "mossy_owl", words: "100 bits" },
];
let made = 0;
/** A stream of two hours or so with something of everything in it, but for what `is` says of it. */
const recapOf = (startedAt: number, is: Partial<Recap> = {}): Recap => {
  const endedAt = is.endedAt ?? startedAt + 130 * MINUTE;
  return recapSchema.parse({
    id: `rc-story${String(++made).padStart(4, "0")}`,
    channel: ME.id,
    startedAt,
    endedAt,
    minutes: Math.round((endedAt - startedAt) / MINUTE),
    title: "Building the nether hub",
    category: "Minecraft",
    viewers: { most: 128, average: 96 },
    followers: 14,
    subs: 9,
    gifted: 5,
    money: [{ currency: "GBP", value: 18 }],
    bits: 900,
    moments: [
      { kind: "wild", at: startedAt + 41 * MINUTE, quotes: ["THE CHICKEN"], times: 6 },
      { kind: "marker", at: startedAt + 62 * MINUTE, note: "Good clip" },
    ],
    thank: THANKS.slice(0, 2),
    thankMore: 0,
    parts: [
      { name: "Starting soon", plannedMinutes: null, doneMinutes: 10 },
      { name: "Gameplay", plannedMinutes: 90, doneMinutes: 95 },
    ],
    segments: [{ startedAt, endedAt, video: "2300000001" }],
    noPastStreams: false,
    pastStreamGone: false,
    postedAt: null,
    ...is,
  } satisfies Recap);
};
const have = (world: World, recaps: Recap[]): Promise<void> =>
  world.keepInstead("recaps", (kept) => ({ ...kept, recaps: [...recaps].sort((a, b) => b.startedAt - a.startedAt), ready: null }));
const yesterday = (world: World): number => world.time.now() - DAY - 3 * 60 * MINUTE;

Given("I have {int} recap(s)", async (world: World, count: number) => {
  if (count > 0)
    await have(
      world,
      Array.from({ length: count }, (_, i) => recapOf(yesterday(world) - i * DAY)),
    );
  expect((await (await world.client()).request("recaps.get", {})).recaps).toHaveLength(count);
});
/** "Friday 18 December", at this time: the last there was, or the next there is. */
const timeOf = (world: World, day: string, clock: string): number => {
  const [, date = ""] = /^[A-Z][a-z]+day (\d+ [A-Z][a-z]+)$/.exec(day) ?? [];
  const it = new Date(`${date} ${new Date(world.time.now()).getFullYear()} ${clock}`);
  if (!date || Number.isNaN(it.getTime())) throw new Error(`"${day}" is no day of a recap`);
  if (it.toLocaleDateString("en-GB", { weekday: "long" }) !== day.split(" ")[0]) throw new Error(`${date} isn't a ${day.split(" ")[0]}`);
  return it.getTime();
};
/** The story is about the day after the last of them. */
Given("I have these recaps:", async (world: World, { rows }: Under) => {
  const all = rows.map((row) => {
    const [from = "", to = ""] = (row["on air"] ?? "19:00 to 21:10").split(" to ");
    return recapOf(timeOf(world, row.day!, from), {
      endedAt: timeOf(world, row.day!, to),
      ...(row.title ? { title: row.title } : {}),
      ...(row.category ? { category: row.category } : {}),
      ...(row["people to thank"] ? { thank: THANKS.slice(0, Number(row["people to thank"])) } : {}),
    });
  });
  const last = new Date(Math.max(...all.map(({ endedAt }) => endedAt)));
  if (last.getTime() > world.time.now()) await becomes(world, `${last.toLocaleDateString("en-GB", { day: "numeric", month: "long" })} 23:30`);
  await have(world, all);
});
/** With more in it than fits a small page, and long names. */
Given("I have a recap of a long stream", (world: World) => {
  const startedAt = world.time.now() - 2 * DAY;
  return have(world, [
    recapOf(startedAt, {
      endedAt: startedAt + 11 * 60 * MINUTE,
      title: "Building the nether hub with chat until the very last block is in its place, come and help",
      thank: THANKS,
      thankMore: 37,
      viewers: { most: 12_804, average: 9_617 },
      money: [{ currency: "GBP", value: 1_234.5 }],
      bits: 128_400,
      moments: Array.from({ length: 12 }, (_, i) => ({
        kind: "wild" as const,
        at: startedAt + (i + 1) * 45 * MINUTE,
        quotes: ["THE CHICKEN IS BACK AGAIN", "no way that just happened"],
        times: 6 + i,
      })),
      parts: Array.from({ length: 8 }, (_, i) => ({ name: `Community game with chat, round ${i + 1}`, plannedMinutes: 60, doneMinutes: 71 })),
    }),
  ]);
});
shape("ages", /\d+(?:, \d+)* and \d+ days/, (said) => said.match(/\d+/g)!.map(Number));
Given("I have recaps that are {ages} old", (world: World, ages: number[]) =>
  have(
    world,
    ages.map((days) => recapOf(world.time.now() - days * DAY - 60 * MINUTE)),
  ),
);
const WITH: Record<string, Partial<Recap>> = {
  "no moments": { moments: [] },
  "two moments Twitch never made a past stream of": { noPastStreams: true },
  "two moments whose past stream was deleted": { pastStreamGone: true },
};
for (const [words, is] of Object.entries(WITH))
  Given(`I have a recap with ${words}`, (world: World) => {
    const startedAt = yesterday(world);
    const { endedAt } = recapOf(startedAt);
    const segments = [{ startedAt, endedAt, video: is.noPastStreams ? null : "2300000001", ...(is.pastStreamGone ? { gone: true } : {}) }];
    return have(world, [recapOf(startedAt, { ...is, segments })]);
  });

// ------------------------------------------------------------ what the page has of them

const kept = async (world: World) => (await (await world.client()).request("recaps.get", {})).recaps;
Then("each has its length and new followers", async (world: World) => {
  const all = await recapsListed(here(world));
  expect(all.length).toBeGreaterThan(0);
  for (const { day, line } of all) expect(line, day).toMatch(/^(\d+ h( \d+ min)?|\d+ min) · 14 followers$/);
});
Then("it has the most viewers with the average, new followers, subs with gifts, and donations with bits", async (world: World) => {
  expect(await recapTilesOn(here(world))).toEqual([
    { label: "Viewers, most at once", value: "128", small: "96 on average" },
    { label: "New followers", value: "14", small: "" },
    { label: "Subs", value: "9", small: "5 were gifts" },
    { label: "Donations", value: "£18.00", small: "and 900 bits" },
  ]);
});
Then("under them are Moments, To thank and Your show", async (world: World) => {
  expect(await sectionsOn(here(world))).toEqual(["Moments", "To thank", "Your show"]);
});
Then("all {int} people to thank are there", async (world: World, count: number) => {
  expect(await thanksOn(here(world))).toEqual(THANKS.slice(0, count).map(({ name, words }) => `${name} · ${words}`));
});
Then("I can paste its day, length, numbers, moments, who to thank and my show, a line each", async (world: World) => {
  expect((await here(world).copied()).split("\n")).toEqual([
    "Wednesday 16 December, 19:00 to 21:10 · Building the nether hub · Minecraft",
    "On air for 2 h 10 min",
    "",
    "Viewers, most at once: 128 (96 on average)",
    "New followers: 14",
    "Subs: 9 (5 were gifts)",
    "Donations: £18.00 (and 900 bits)",
    "",
    "Moments",
    expect.stringMatching(/^0:41:00 Chat went wild: .*THE CHICKEN/),
    expect.stringMatching(/^1:02:00 .*Good clip/),
    "",
    "To thank",
    "Kettle_Kat · 5 gift subs",
    "Rookwood · £10.00",
    "",
    "Your show",
    expect.stringMatching(/^Starting soon: .*10 min/),
    expect.stringMatching(/^Gameplay: .*1 h 35 min/),
  ]);
});
/** It is under "Recap settings", which closes again after most things I do. */
justBefore(/"Keep recaps for"/, async (world) => {
  if (!world.windows.at("studio") || (await here(world).page.locator("dialog:modal").count()) > 0) return;
  if (!(await here(world).isOpen("Recap settings"))) await here(world).press("Recap settings");
});
const MENU = "More for this recap";
When("I choose {string} in its menu, which has nothing else", async (world: World, choice: string) => {
  await here(world).press(MENU);
  expect([...(await here(world).menu()).keys()]).toEqual([choice]);
  await here(world).press(choice);
});
/** On the page, as a person does. */
When("I delete the recap that is {int} days old", async (world: World, days: number) => {
  const now = world.time.now();
  const it = (await kept(world)).find(({ startedAt }) => Math.floor((now - startedAt) / DAY) === days);
  if (!it) throw new Error(`I have no recap that is ${days} days old`);
  await here(world).open(recapShortDay(it.startedAt, now));
  await here(world).press(MENU);
  await here(world).press("Delete this recap");
  await here(world).answer("Delete");
  await world.moment();
  expect((await kept(world)).some(({ id }) => id === it.id)).toBe(false);
});

Given("Discord is set up", (world: World) => world.discord.isConnected());
When("I set up Discord", async (world: World) => {
  await world.discord.isConnected();
  await world.moment();
});
Given("Discord isn't set up", async (world: World) => expect((await (await world.client()).request("recaps.get", {})).discord).toBe(false));

/** By its name, which is what the page is headed with. */
Then("the newest recap is open", async (world: World) => {
  const [newest] = await kept(world);
  await here(world).isAt(recapDay(newest!.startedAt, world.time.now()));
});
Then("I am not told anything", async (world: World) => {
  await world.moment();
  const { page } = here(world);
  const said = await page.locator(".toast, .notice, [role=alert]").filter({ visible: true }).allInnerTexts();
  expect(said.map((one) => one.trim()).filter(Boolean)).toEqual([]);
});
/** Nowhere else on the way. */
Then("the key {string} goes through, in this order:", async (world: World, key: string, { rows }: Under) => {
  const names = rows.map((row) => Object.values(row)[0]!);
  if (key === "Tab") return here(world).tabsThrough(names);
  // A menu that has just opened has it on its first already; the arrows go on from where it is.
  for (const [i, name] of names.entries()) {
    if (i > 0 || !(await here(world).isKeyboardOn(name))) await here(world).key(key);
    if (!(await here(world).isKeyboardOn(name))) throw new Error(`"${key}" doesn't go to "${name}", but to: ${await here(world).focus()}`);
  }
});
