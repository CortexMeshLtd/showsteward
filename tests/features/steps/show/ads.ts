/** The ads Twitch has planned, snoozing one, and the scene for while they play. */
import { expect } from "vitest";
import { at, Given, When as At, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { When, Then } = at("core");
const MINUTE = 60_000;

/** "in 10 minutes" and "in 12:40", from now. */
const inMs = (is: string): number => {
  const [, minutes, seconds = "0"] = /^in (\d+)(?: minutes?|:(\d\d))$/.exec(is) ?? [];
  if (!minutes) throw new Error(`"${is}" is no time from now: "in 10 minutes" or "in 12:40"`);
  return Number(minutes) * MINUTE + Number(seconds) * 1_000;
};
/** "at 20:15", today: in December my clock says what the world's does. */
const atTime = (world: World, is: string): number => {
  const [, hours, minutes] = /^at (\d\d):(\d\d)$/.exec(is) ?? [];
  if (!hours) throw new Error(`"${is}" is no time today: "at 20:15"`);
  return new Date(world.time.now()).setUTCHours(Number(hours), Number(minutes), 0, 0);
};
/** Twitch lets me run another as long as this after one that I ran. */
const BETWEEN = 8 * MINUTE;
const says: Record<string, (ads: World["stats"]["state"]["ads"], is: string, world: World) => unknown> = {
  // ShowSteward asks for them once a minute: by then it is this far away.
  "Next ad": (ads, is, { time }) => (ads.nextAdAt = is === "none" || is.startsWith("running ") ? 0 : Math.floor((time.now() + MINUTE + inMs(is)) / 1_000)),
  "Snoozes left": (ads, is) => (ads.snoozeCount = Number(is)),
  "Next snooze": (ads, is, world) => (ads.snoozeRefreshAt = atTime(world, is) / 1_000),
  Length: (ads, is) => {
    const [, minutes = "0", seconds = "0"] = /^(\d+) min(?: (\d+))?$/.exec(is) ?? [];
    ads.duration = Number(minutes) * 60 + Number(seconds);
    if (ads.duration === 0) throw new Error(`"${is}" is no length: "1 min 30"`);
  },
  "Pre-roll free": (ads, is) => (ads.prerollFreeTime = Number(/^(\d+) min$/.exec(is)![1]) * 60),
};
const startsOne = async (world: World, seconds: number): Promise<unknown> => world.time.during((await world.client()).request("ads.start", { seconds }));
Given("my ads on Twitch are:", async (world: World, { rows }: Under) => {
  const { ads } = world.stats.state;
  const given = new Map(rows.map(({ what = "", is = "" }) => [what, is]));
  // That is so for as long as this after I ran one myself. With one that is on now, it is that one.
  const mayRun = given.get("Next ad I can run") ?? "now";
  given.delete("Next ad I can run");
  const [, minutes, seconds] = /^running (\d+):(\d\d)$/.exec(given.get("Next ad") ?? "") ?? [];
  const running = Number(minutes ?? 0) * 60 + Number(seconds ?? 0);
  if (mayRun !== "now") {
    await world.time.leap(atTime(world, mayRun) - BETWEEN - world.time.now());
    await startsOne(world, running || 30);
  }
  for (const [what, is] of given) {
    if (!says[what]) throw new Error(`Say what "${what}" of my ads is, in steps/show/ads.ts`);
    says[what](ads, is, world);
  }
  if (running === 0) await world.time.advance(MINUTE);
  else if (mayRun === "now") throw new Error("Say when I can run the next: one that runs is one of mine here");
});
/** ShowSteward hears of it as it asks, once a minute. */
At("my next ad is {duration} away", async (world: World, away: number) => {
  const nextAdAt = Math.ceil((world.time.now() + MINUTE + away) / 1_000);
  world.stats.state.ads.nextAdAt = nextAdAt;
  // The page counts in whole seconds, each up to a second after it has begun.
  await world.time.advance(nextAdAt * 1_000 - away - world.time.now() + 999);
});
interface Planned {
  nextAdAt: number | null;
  snoozeCount: number;
  /** Only ShowSteward says it: Twitch does as an ad begins, and never again. */
  runAgainAt?: number | null;
}
const READS: Record<string, (ads: Planned, now: number) => string> = {
  // To the nearest minute: some of one goes by in a story.
  "Next ad": ({ nextAdAt }, now) => (nextAdAt === null ? "none" : `in ${Math.round((nextAdAt - now) / MINUTE)} minutes`),
  "Snoozes left": ({ snoozeCount }) => String(snoozeCount),
  "Next ad I can run": ({ runAgainAt }, now) => (runAgainAt ? `in ${Math.round((runAgainAt - now) / MINUTE)} minutes` : "now"),
};
/** As Twitch has it, and so as ShowSteward shows it for as long as it shows any: none once my stream is over. */
Then("my ads on Twitch are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const { ads: shown } = await (await world.client()).request("streamStats.get", {});
  const { nextAdAt, snoozeCount } = world.stats.state.ads;
  for (const ads of [{ nextAdAt: nextAdAt * 1_000, snoozeCount, runAgainAt: shown?.runAgainAt }, ...(shown ? [shown] : [])])
    expect(
      rows.map(({ what = "" }) => {
        const read = READS[what];
        if (!read) throw new Error(`Say what "${what}" of my ads is, in steps/show/ads.ts`);
        return { what, is: read(ads, world.time.now()) };
      }),
    ).toEqual(rows);
});
When("I run an ad of {int} seconds", (world: World, seconds: number) => world.does((client) => client.request("ads.start", { seconds })));
When("I snooze the next ad", (world: World) => world.does((client) => client.request("ads.snooze", {})));

Given("while ads play, OBS goes to the scene {string}", async (world: World, scene: string) => {
  await world.obs.hasScene(scene);
  const client = await world.client();
  const { settings } = await client.request("warnings.get", {});
  await client.request("warnings.saveSettings", { settings: { ...settings, ads: { ...settings.ads, switchScene: true, scene } } });
});
at("screen").Then("it counts down to the next ad as the top bar does", async (world: World) => {
  const { page } = world.windows.front();
  const time = async (of: string): Promise<string | undefined> => /in\s+(\d+:\d\d)/.exec(await page.locator(of).filter({ visible: true }).innerText())?.[1];
  const [bar, menu] = [await time("#ads-button"), await time(".ads-pop")];
  expect(bar).toBeDefined();
  expect(menu).toBe(bar);
});
Then("no ad break is on", async (world: World) => {
  await world.time.settle();
  const client = await world.client();
  const { playing, stuck } = (await client.request("warnings.get", {})).ads;
  expect({ playing, stuck, ends: (await client.request("streamStats.get", {})).ads?.breakEndsAt ?? null }).toEqual({ playing: null, stuck: null, ends: null });
});
