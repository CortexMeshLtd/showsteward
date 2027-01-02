/** The songs I never want to hear again, and since when. */
import { expect } from "vitest";
import { Given, Then, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const exclude = async (world: World, song: string): Promise<void> => {
  const track = await world.music.key(song);
  await (await world.client()).request("music.exclude", { track, on: true });
};
const until = async (world: World, days: number, hours: number, minutes: number): Promise<void> => {
  const then = new Date(world.time.now());
  then.setDate(then.getDate() + days);
  then.setHours(hours, minutes, 0, 0);
  if (then.getTime() < world.time.now()) throw new Error("That was before the story began");
  // Nothing has to happen on the way: second by second, it takes most of a scenario's time.
  await world.time.leap(then.getTime() - world.time.now());
};
Given("my excluded songs are:", async (world: World, { rows }: Under) => {
  const since = (said: string) => rows.filter((row) => row.since === said).map(({ song = "" }) => song);
  await world.music.add(...rows.map(({ song = "" }) => song));
  const yesterday = since("yesterday");
  for (const song of yesterday) await exclude(world, song);
  if (yesterday.length > 0) {
    // A night with ShowSteward closed, as nothing has to happen in it.
    await world.closeShowSteward();
    await until(world, 1, 19, 0);
    await world.startShowSteward();
  }
  for (const { song = "", since: said = "" } of rows.filter((row) => row.since !== "yesterday")) {
    const at = /^today at (\d+):(\d+)$/.exec(said);
    if (!at) throw new Error(`No song can be excluded since "${said}" yet`);
    await until(world, 0, Number(at[1]), Number(at[2]));
    await exclude(world, song);
  }
  await world.time.settle();
});
Then("my excluded songs are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const { tracks } = await (await world.client()).request("musicLibrary.excluded", {});
  expect(tracks.map(({ track }) => ({ song: track.title }))).toEqual(rows);
});
