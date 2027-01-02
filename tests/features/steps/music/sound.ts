/** The sound itself, measured in each hundredth of a second of what the real music page plays (@real-sound, run/sound-page.ts). */
import { expect } from "vitest";
import type { Ears } from "../../run/music-world.js";
import type { Slice } from "../../run/sound-in-page.mjs";
import { Given, Then, When, word, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

type Listener = "viewers" | "me";
word<Listener>("player", { OBS: "viewers", "ShowSteward's own player": "me" });
/** Whom a story listens with, once it says so. */
const listening = new WeakMap<World, Listener>();
Given("I listen to {player}", async (world: World, who: Listener) => {
  await world.music.ready();
  listening.set(world, who);
});
const ears = (world: World): Ears => world.music[listening.get(world) ?? "viewers"];
const slicesOf = (world: World, whose = ears(world)): readonly Slice[] => world.sounds.of(whose).slices;

/** How loud a song was in each hundredth of a second, 1 being as its file is. */
const loudness = (slices: readonly Slice[], song: string): number[] => slices.map(({ sounds }) => sounds.find(({ title }) => title === song)?.loud ?? 0);
/** A fade of half a second moves by a fiftieth at a time. More than twice that is heard as a click. */
const A_CLICK = 0.045;
const jumps = (loud: readonly number[]): string[] =>
  loud.flatMap((now, i) => (i > 0 && Math.abs(now - loud[i - 1]!) > A_CLICK ? [`from ${loud[i - 1]!.toFixed(2)} to ${now.toFixed(2)}`] : []));
const SLICE_SEC = 0.01;

// ------------------------------------------------------------ one song into the next

Then("{string} fades into {string} over {int} seconds", async (world: World, from: string, to: string, seconds: number) => {
  await world.time.advance(seconds * 1_000 + 500);
  const slices = slicesOf(world);
  // Beside each other, whatever the volume is.
  const full = Math.max(...loudness(slices, from));
  const [old, next] = [from, to].map((song) => loudness(slices, song).map((loud) => loud / full)) as [number[], number[]];
  const both = slices.flatMap((_, i) => (old[i]! > 0 && next[i]! > 0 ? [i] : []));
  const [first, last] = [both[0] ?? 0, both.at(-1) ?? 0];
  // It begins a moment after the page is told, a third of a second later in ShowSteward's own player, and is over when the first one is.
  const fadesFor = both.length * SLICE_SEC;
  expect({ from, to, fadesFor, right: fadesFor > seconds - 0.7 && fadesFor < seconds + 0.1 }).toEqual({ from, to, fadesFor, right: true });
  const during = { [from]: old.slice(first, last + 1), [to]: next.slice(first, last + 1) };
  for (const [song, loud] of Object.entries(during)) expect({ song, jumps: jumps(loud) }).toEqual({ song, jumps: [] });
  // As much as the one goes down the other comes up.
  const together = during[from]!.map((loud, i) => loud + during[to]![i]!);
  expect(Math.min(...together)).toBeGreaterThan(0.95);
  expect(Math.max(...together)).toBeLessThan(1.02);
  expect({ [from]: old.at(-1), [to]: next.at(-1) }).toEqual({ [from]: 0, [to]: expect.closeTo(1, 2) as number });
});
Then("{string} begins as {string} ends, never both at once", async (world: World, next: string, before: string) => {
  await world.time.advance(1_000);
  const slices = slicesOf(world);
  const [old, now] = [loudness(slices, before), loudness(slices, next)];
  // The hundredth of a second in which the one gives way to the other has some of each.
  expect(slices.filter((_, i) => old[i]! > 0 && now[i]! > 0).length).toBeLessThanOrEqual(1);
  const began = now.findIndex((loud) => loud > 0);
  expect(Math.abs(began - old.findLastIndex((loud) => loud > 0))).toBeLessThanOrEqual(1);
  // To its very end, and from its very beginning.
  expect(Math.min(...old.slice(began - 50, began - 2), ...now.slice(began + 2)) / Math.max(...old)).toBeGreaterThan(0.98);
});
Then("there was no silence, and the sound never distorted", (world: World) => {
  const all = slicesOf(world);
  const slices = all.slice(all.findIndex(({ sounds }) => sounds.length > 0) + 1);
  expect(Math.max(...slices.map(({ silentMs }) => silentMs))).toBeLessThan(1);
  // Above this the page bends what comes out, so that it is never over the top (music/graph.ts, the ceiling).
  expect(Math.max(...slices.map(({ peak }) => peak))).toBeLessThan(0.9);
});
Then("Windows shows no player for ShowSteward", async (world: World) => expect(await world.sounds.of(world.music.me).seenByWindows()).toBe(false));

Then("ShowSteward is told that {string} didn't load", async (world: World, song: string) => {
  await world.time.settle();
  const page = world.sounds.of(world.music.viewers);
  const { command } = page.told.findLast((one) => one.command.type === "load" && one.command.track.title === song) ?? {};
  expect(page.reports).toContainEqual({ type: "error", seq: command && "seq" in command ? command.seq : null, detail: "took too long to load" });
});

// ------------------------------------------------------------ how loud

/** In LUFS, as loudness is measured. A record of today's, and one of an orchestra. */
const LOUDNESS: Record<string, number> = { loud: -8, quiet: -24 };
/** What songs are brought down to, and what a tag counts from (ReplayGain). */
const [MY_OTHER_SONGS, TAGS_COUNT_FROM] = [-16, -18];
/** How high the tone of a song with this loudness goes: on both sides, at the pitch of the first song, 0 LUFS is all the way up. */
const levelAt = (lufs: number): number => 10 ** (lufs / 20);
Given("I have the song {string}, with:", async (world: World, song: string, { rows }: Under) => {
  const said = new Map(rows.map(({ what, is }) => [what, is]));
  const lufs = LOUDNESS[said.get("Loudness") ?? ""];
  if (lufs === undefined) throw new Error(`Say how loud "${said.get("Loudness")}" is`);
  await world.music.have([
    { title: song, level: levelAt(lufs), ...(said.get("Loudness tag") === "yes" ? { tags: { replayGain: `${TAGS_COUNT_FROM - lufs}.00 dB` } } : {}) },
  ]);
  loudnesses.set(world, lufs);
});
const loudnesses = new WeakMap<World, number>();
Then("viewers hear {string} at {string}", async (world: World, song: string, level: string) => {
  await world.time.sees(() => expect(loudness(slicesOf(world), song).at(-1)).toBeGreaterThan(0), 100, 5_000);
  const file = loudnesses.get(world)!;
  const wanted = { "the level of my other songs": MY_OTHER_SONGS, "the level of its file": file }[level];
  if (wanted === undefined) throw new Error(`Say what "${level}" is`);
  const { streamVolume } = await world.music.state();
  const heard = file + 20 * Math.log10(loudness(slicesOf(world), song).at(-1)! / streamVolume);
  // Nobody hears a difference of less than a decibel.
  expect({ heard, off: Math.abs(heard - wanted) < 1 ? 0 : heard - wanted }).toEqual({ heard, off: 0 });
});
Then("{string} was never louder than its file", async (world: World, song: string) => {
  const loudest = Math.max(...loudness(slicesOf(world), song)) / (await world.music.state()).streamVolume;
  expect(loudest).toBeGreaterThan(0);
  expect(loudest).toBeLessThan(1.005);
});
/** The shortest fade there is takes 30 thousandths of a second: a third in each hundredth. What is cut off goes all at once. */
const CUT_OFF = 0.45;
Then("there was no click", (world: World) => {
  for (const whose of [world.music.viewers, world.music.me]) {
    const slices = slicesOf(world, whose);
    for (const song of new Set(slices.flatMap(({ sounds }) => sounds.map(({ title }) => title)))) {
      const all = loudness(slices, song);
      // From its first note, which is as sudden as the song has it.
      const loud = all.slice(all.findIndex((now) => now > 0) + 1);
      const most = Math.max(...loud);
      expect(Math.max(...loud.slice(1).map((now, i) => Math.abs(now - loud[i]!) / most))).toBeLessThan(CUT_OFF);
    }
  }
});
Then("its volume never jumped", async (world: World) => {
  await world.time.settle();
  const loud = loudness(slicesOf(world), (await world.music.state()).track!.title);
  // Its own first moment, which comes in faster than any fade, is not a change of volume.
  const began = loud.findIndex((now, i) => now > 0 && Math.abs(now - loud[i + 1]!) < 0.001);
  expect(jumps(loud.slice(began))).toEqual([]);
});

// ------------------------------------------------------------ fading out, and going on

/** Its last moment, once it has faded: how long that took, and where in the song it began. */
function lastFade(slices: readonly Slice[], song: string): { from: number; to: number; seconds: number } {
  const loud = loudness(slices, song);
  const to = loud.findLastIndex((now) => now > 0);
  if (to < 0) throw new Error(`"${song}" hasn't been heard`);
  const full = Math.max(...loud.slice(Math.max(0, to - 100), to + 1));
  const from = loud.findLastIndex((now) => now > full * 0.99);
  expect({ song, now: loud.at(-1), jumps: jumps(loud.slice(from)) }).toEqual({ song, now: 0, jumps: [] });
  return { from, to, seconds: (to - from) * SLICE_SEC };
}
/** Not cut off, and within half a second. */
async function fadesOut(world: World, song: string): Promise<void> {
  await world.time.advance(600);
  for (const whose of [world.music.viewers, world.music.me]) {
    if (!whose.page()) continue;
    const { seconds } = lastFade(slicesOf(world, whose), song);
    expect(seconds).toBeGreaterThan(0.2);
    expect(seconds).toBeLessThan(0.5);
  }
}
Then("{string} fades out", fadesOut);
Then("{string} fades out quickly", fadesOut);
Then("{string} fades out at once", fadesOut);
/** After a pause, for viewers and for me. */
export async function carriesOnMeasured(world: World, song: string): Promise<void> {
  await world.time.advance(1_500);
  for (const [whose, near] of [
    [world.music.viewers, 0.15],
    // Its own player is a third of a second behind what it is told.
    [world.music.me, 0.5],
  ] as const) {
    const slices = slicesOf(world, whose);
    const place = (i: number): number => slices[i]!.sounds.find(({ title }) => title === song)!.place;
    const again = loudness(slices, song).findLastIndex((now, i, all) => now > 0 && all[i - 1] === 0);
    const { from } = lastFade(slices.slice(0, again), song);
    // Read once it is as loud as it was, and taken back from there.
    const later = 100;
    expect(Math.abs(place(again + later) - later * SLICE_SEC - place(from))).toBeLessThan(near);
  }
}

// ------------------------------------------------------------ ShowSteward goes away

When("OBS loses touch with ShowSteward for {time}", async (world: World, ms: number) => {
  const { told } = world.sounds.of(world.music.viewers);
  const before = told.length;
  world.sounds.outOfTouch = true;
  world.sounds.cut();
  await world.time.advance(ms);
  world.sounds.outOfTouch = false;
  // It tries again by itself.
  await world.time.sees(() => expect(told.length).toBeGreaterThan(before), 250, 20_000);
});
Then("it is never heard twice at once", (world: World) => {
  const slices = slicesOf(world);
  expect(slices.filter(({ sounds }) => sounds.some(({ players, loud }) => players > 1 || loud > 1.005))).toEqual([]);
});
