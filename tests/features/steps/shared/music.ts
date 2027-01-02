/** My music, for a story about something else: it is on, and somebody hears it. */
import { expect } from "vitest";
import { heardNow } from "../../run/hearing.js";
import { at, Given, Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";

export const pick = async (world: World, ...songs: string[]) => ({
  kind: "tracks" as const,
  tracks: await Promise.all(songs.map((song) => world.music.key(song))),
});
const somebodyHears = async (world: World, song: string): Promise<void> => {
  const all = [...(await heardNow(world, "viewers")), ...(await heardNow(world, "I"))];
  expect(all.map(({ name }) => name)).toContain(song);
};

/** Plays it now, and leaves what is up next as it is. */
export async function putOn(world: World, song: string): Promise<void> {
  await world.music.ready();
  if (world.sites.isSite(song)) {
    await world.sites.play(song);
    return world.time.sees(() => somebodyHears(world, song), 100, 20_000);
  }
  await world.music.add(song);
  const client = await world.client();
  const { status, track } = await world.music.state();
  if (track?.title !== song || status !== "playing") {
    const wasPlaying = status === "playing" || status === "loading";
    await client.request("music.queueAdd", { selection: await pick(world, song), next: true });
    await client.request("music.control", { action: wasPlaying ? "next" : "play" });
    // Paused in the middle of another, Play goes on with that one.
    if ((await world.music.state()).track?.title !== song) await client.request("music.control", { action: "next" });
    // Passed over in the queue ("Do not stream" while live, or excluded), and played all the same when it is asked for.
    if ((await world.music.state()).track?.title !== song) await client.request("music.play", { selection: await pick(world, song) });
  }
  await world.time.sees(() => somebodyHears(world, song), 100, 20_000);
}
export const A_SONG = "A song of mine";
/** It is playing now, and heard. */
export async function isPlaying(world: World, song: string): Promise<void> {
  await world.time.settle();
  if (world.sites.isTryingOut(song)) return;
  if (world.sites.isSite(song)) return somebodyHears(world, song);
  const { status, track } = await world.music.state();
  expect({ status, song: track?.title }).toEqual({ status: "playing", song });
  await somebodyHears(world, song);
}

Given("music is playing", (world: World) => putOn(world, A_SONG));
/** It is in OBS then, whatever scenes the story has put there. */
export const viewersHear = async (world: World, song: string): Promise<void> => {
  const { music, obs } = world;
  if (obs.spokenOf && obs.it.running && !music.isInObs && !world.sites.isSite(song)) await music.inEveryScene();
  await putOn(world, song);
};
Then("music is playing", async (world: World) => {
  await world.time.settle();
  await isPlaying(world, (await world.music.state()).track?.title ?? "anything");
});
Given("the music is paused", async (world: World) => {
  if ((await world.music.state()).status === "idle") await putOn(world, A_SONG);
  await (await world.client()).request("music.control", { action: "pause" });
  await world.time.settle();
});
Then("the music is paused", async (world: World) => {
  await world.time.settle();
  const { status, playingFrom } = await world.music.state();
  // While a site has the sound, what is said of it is said of the site.
  if (playingFrom !== "web") expect(status).toBe("paused");
  expect(world.music.viewersHear().song).toBeNull();
});

Given("I have the playlist {string}", (world: World, name: string) => world.music.playlist(name, []));
at("core").When("I rename the playlist {string} to {string}", async (world: World, name: string, to: string) => {
  const id = await world.music.playlistCalled(name);
  await world.does((client) => client.request("music.playlistRename", { id, name: to }));
});
