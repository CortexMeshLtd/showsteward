/** What the music does as a stream starts, ends, drops and comes back. */
import { expect } from "vitest";
import type { World } from "../../run/world.js";
import { carriesOnMeasured } from "./sound.js";
import { Given, Then, type Under } from "../../run/steps.js";
import { haveSongs, songsOf } from "./songs.js";

const MINUTE = 60_000;
const MY_OWN = "My own song";
const FIRST_IN_PLAYLIST = "First in the playlist";
const SECOND_IN_PLAYLIST = "Second in the playlist";

/** Plays a song of the streamer's, and viewers hear it. */
async function putMusicOn(world: World): Promise<void> {
  await world.music.ready();
  const tracks = await world.music.add(MY_OWN, "Another song");
  const client = await world.client();
  expect(await client.request("music.play", { selection: { kind: "tracks", tracks }, shuffle: false })).toMatchObject({ ok: true });
  await world.time.sees(() => expect(world.music.viewersHear().song).toBe(MY_OWN));
}
async function liveWithMusic(world: World): Promise<void> {
  await putMusicOn(world);
  await world.goLive();
}

Given("I chose a playlist to start with my stream", async (world: World) => {
  await world.music.ready();
  const startPlaylist = await world.music.playlist("Cosy building", [FIRST_IN_PLAYLIST, SECOND_IN_PLAYLIST]);
  await (await world.client()).request("music.setSettings", { startWithStream: true, startPlaylist, startShuffled: false });
});
Given("I chose the playlist {string} to start with my stream, in its own order:", async (world: World, name: string, { rows }: Under) => {
  await world.music.ready();
  await haveSongs(world, rows);
  const startPlaylist = await world.music.playlist(
    name,
    rows.map(({ song = "" }) => song),
  );
  await (await world.client()).request("music.setSettings", { startWithStream: true, startPlaylist, startShuffled: false });
});
Given("OBS is streaming", async (world: World) => {
  await world.music.ready();
  await world.obs.does((obs) => obs.setStreaming(true));
});
Given("my stream ended during its second song", async (world: World) => {
  await world.goLive();
  await world.time.sees(() => expect(world.music.viewersHear().song).toBe(FIRST_IN_PLAYLIST));
  // Half a minute into the one after it.
  await world.time.advance(((await world.music.state()).durationSec + 30) * 1_000);
  expect(world.music.viewersHear().song).toBe(SECOND_IN_PLAYLIST);
  await world.goOffline();
});
Given("viewers can already hear music I put on", putMusicOn);
Given("I am live and music is playing", liveWithMusic);
Given("my stream dropped while music was playing", async (world: World) => {
  await liveWithMusic(world);
  await world.goOffline();
  await world.time.advance(MINUTE);
  expect(world.music.viewersHear().song).toBeNull();
});
Given("I paused the music after my stream dropped", async (world: World) => {
  await liveWithMusic(world);
  await world.goOffline();
  // Still fading: the one moment in which a stream that drops and a streamer who pauses could be taken for each other.
  await world.time.advance(1_000);
  await (await world.client()).request("music.control", { action: "pause" });
});

Then("the playlist starts playing", async (world: World) => {
  await world.time.sees(() => expect(world.music.viewersHear()).toMatchObject({ song: FIRST_IN_PLAYLIST, loud: expect.closeTo(0.5, 1) as number }));
  expect((await world.music.state()).playlist?.name).toBe("Cosy building");
});
Then("the music I put on carries on", async (world: World) => {
  await world.time.settle();
  expect(world.music.viewersHear().song).toBe(MY_OWN);
  // Not from its beginning again, nor after another.
  expect(world.music.viewers.page()?.told.filter(({ command }) => command.type === "load")).toHaveLength(1);
});
Then("the music fades out over {int} seconds", async (world: World, seconds: number) => {
  const { heard } = world.music.viewers;
  const ended = world.time.now();
  const loud = (await world.music.state()).streamVolume;
  expect(world.music.viewersHear()).toMatchObject({ song: MY_OWN, volume: loud });
  await world.time.advance(seconds * 1_000);
  const levels = world.music.viewers.heard.slice(heard.length).map(({ at, volume }) => ({ after: at - ended, volume }));
  // Down a little at a time, and silent when the time is up: neither at once nor late.
  expect(levels.length).toBeGreaterThan(5);
  levels.reduce((before, now) => {
    expect(now.volume).toBeLessThanOrEqual(before);
    return now.volume;
  }, loud);
  const silent = levels.find(({ volume }) => volume === 0)?.after;
  expect(silent).toBeGreaterThan(seconds * 1_000 - 200);
  expect(silent).toBeLessThanOrEqual(seconds * 1_000);
});
Then("the music stays paused", async (world: World) => {
  // Longer than anything takes to start.
  await world.time.advance(MINUTE);
  // After a restart it is "stopped", which is the same to me: Play carries on with it.
  expect(["paused", "stopped"]).toContain((await world.music.state()).status);
  expect(world.music.viewersHear().song).toBeNull();
});
Then("the same track carries on", async (world: World) => {
  await world.time.sees(() => expect(world.music.viewersHear().song).toBe(MY_OWN));
  expect((await world.music.state()).track?.title).toBe(MY_OWN);
});

for (const [words, song] of [
  ["first", FIRST_IN_PLAYLIST],
  ["second", SECOND_IN_PLAYLIST],
] as const)
  Then(`viewers can hear its ${words} song`, (world: World) => world.time.sees(() => expect(world.music.viewersHear().song).toBe(song), 100, 5_000));
Then("the {int} songs play mixed up, each of them once", async (world: World, count: number) => {
  await world.time.sees(() => expect(world.music.viewersHear().song).not.toBeNull());
  const { track, durationSec } = await world.music.state();
  const songs = songsOf(track!.title.replace(/ \d+$/, ""), count);
  await world.time.advance(count * durationSec * 1_000 - 1_000);
  const heard = world.music.songsHeard();
  expect([...heard].sort()).toEqual([...songs].sort());
  expect(heard).not.toEqual(songs);
});
Then("{string} carries on from the same place, with nothing missed or heard twice", async (world: World, song: string) => {
  if (world.music.realSound) return carriesOnMeasured(world, song);
  await world.time.sees(() => expect(world.music.viewersHear().song).toBe(song), 100, 5_000);
  const { heard } = world.music.viewers;
  const last = heard.findLastIndex((one) => one.song === null);
  const before = heard.findLastIndex((one, i) => i < last && one.song === song);
  const [was, stopped, again] = [heard[before]!, heard[before + 1]!, heard[last + 1]!];
  expect(Math.abs(was.position + (stopped.at - was.at) / 1_000 - again.position)).toBeLessThan(0.3);
});
