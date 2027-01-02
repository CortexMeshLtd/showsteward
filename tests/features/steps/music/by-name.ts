/** The music's settings and buttons, by the words on them (run/by-name.ts), and where else its words come from. */
import { copyFile, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { MusicTrackKey } from "../../../../packages/protocol/src/index.js";
import { aSwitch, button, setting } from "../../run/by-name.js";
import { alsoInstalled } from "../../run/installed.js";
import { alsoTold, alsoWarned } from "../../run/telling.js";
import type { Client, World } from "../../run/world.js";
import { kept, number, settings } from "../shared/money-and-music.js";

alsoTold(async (world) => [(await world.music.state()).problem]);
alsoWarned(async (world) => {
  const { problem } = await (await world.client()).request("music.getRouting", {});
  return [(await world.music.state()).problem, problem];
});

/** The one everybody installs: with the songs that come with it. */
export function withStarterMusic(world: World, dir = STARTER): void {
  if (world.isRunning) throw new Error("ShowSteward has started already: say this first");
  world.options.starterMusicDir = dir;
}
/** Only these of it, for a story that speaks of no others: all 60 take 6 seconds to read. */
export async function withStarterSongs(world: World, songs: string[]): Promise<void> {
  const dir = path.join(await world.dir(), "starter-music");
  await mkdir(dir);
  for (const song of songs) {
    const file = (await readdir(STARTER)).find((name) => name.replace(/^\d+-|\.opus$/g, "") === song.toLowerCase().replaceAll(" ", "-"));
    if (!file) throw new Error(`"${song}" isn't in the starter music`);
    await copyFile(path.join(STARTER, file), path.join(dir, file));
  }
  withStarterMusic(world, dir);
}
const STARTER = fileURLToPath(new URL("../../../../packages/core/built-in-assets/starter-music", import.meta.url));

setting("Start playing when the stream starts", {
  get: async (world) => ((await settings(await world.client())).startWithStream ? "on" : "off"),
  set: async (world, to) => {
    // It starts with nobody pressing Play: OBS is there for it.
    if (to === "on") await world.music.ready();
    return (await world.client()).request("music.setSettings", { startWithStream: to === "on" });
  },
});
kept("Start in a random order", "startShuffled");
kept("Pause when the stream ends", "pauseWhenStreamEnds");
kept("Loudness levelling", "levelling");

setting("Crossfade", {
  get: async (world) => {
    const { crossfadeSec } = await settings(await world.client());
    return crossfadeSec === 0 ? "off" : `${crossfadeSec} s`;
  },
  set: async (world, to) => (await world.client()).request("music.setSettings", { crossfadeSec: to === "off" ? 0 : number(to) }),
});
setting("Fade", {
  get: async (world) => `${(await settings(await world.client())).duckFadeSec} s`,
  set: async (world, to) => (await world.client()).request("music.setSettings", { duckFadeSec: number(to) }),
});
const CARRY_ON = "Carry on where I left off";
setting("Default playlist", {
  get: async (world) => {
    const client = await world.client();
    const { startPlaylist } = await settings(client);
    return startPlaylist === null
      ? CARRY_ON
      : ((await client.request("music.getPlaylists", {})).playlists.find(({ id }) => id === startPlaylist)?.name ?? "one that is gone");
  },
  set: async (world, to) =>
    (await world.client()).request("music.setSettings", { startPlaylist: to === CARRY_ON ? null : await world.music.playlistCalled(to) }),
});
for (const [words, output] of [
  ["Stream", "stream"],
  ["Listen", "listen"],
] as const)
  setting(words, {
    get: async (world) => String(Math.round((await world.music.state())[`${output}Volume`] * 100)),
    set: async (world, to) => (await world.client()).request("music.setVolume", { output, fraction: number(to) / 100 }),
  });
setting("Repeat", {
  get: async (world) => ({ off: "off", all: "all", one: "this track" })[(await world.music.state()).repeat],
  set: async (world, to) => (await world.client()).request("music.setMode", { repeat: to === "this track" ? "one" : to === "all" ? "all" : "off" }),
});
aSwitch(
  "Shuffle",
  async (client) => (await client.request("music.get", {})).shuffle,
  (client, shuffle) => client.request("music.setMode", { shuffle }),
);
aSwitch(
  "Send music to stream",
  async (client) => (await client.request("music.get", {})).sendToStream,
  (client, sendToStream) => client.request("music.setMode", { sendToStream }),
);
setting("Starter music", {
  // Most stories go without its 60 songs, as nothing says "library" more slowly. A copy that comes with none has it off, for whoever listens.
  get: async (world) => ((await (await world.client()).request("musicLibrary.sources", {})).starter?.on ? "on" : "off"),
  set: async (world, to) => {
    if (to === "on" && !world.isRunning) withStarterMusic(world);
    const client = await world.client();
    const { starter } = await client.request("musicLibrary.sources", {});
    if (starter) return client.request("musicLibrary.setStarter", { on: to === "on" });
    if (to === "on") throw new Error('This ShowSteward comes with no starter music: say that "Starter music" is on before anything else');
    return null;
  },
});

for (const [words, action] of [
  ["Play", "play"],
  ["Pause", "pause"],
  ["Next", "next"],
  ["Previous", "previous"],
] as const)
  button(words, async (world) => {
    await world.music.ready();
    return (await world.client()).request("music.control", { action });
  });
button("Exclude", async (world) => {
  const { track } = await world.music.state();
  if (!track) throw new Error("Nothing is playing, so there is no Exclude to press");
  return exclude(world, { provider: track.provider, id: track.id });
});
/** With the "Undo" its message has. */
export async function exclude(world: World, track: MusicTrackKey): Promise<unknown> {
  world.undo = (client) => client.request("music.exclude", { track, on: false });
  return (await world.client()).request("music.exclude", { track, on: true });
}
/** A key of a deck's, held and let go of. */
for (const [how, down] of [
  ["held", true],
  ["let go of", false],
] as const)
  button(`Hold to lower music, ${how}`, async (world) => (await world.client()).request("remote.run", { action: "music.lower", down }));
button("Clear queue", async (world) => (await world.client()).request("music.queueClear", {}));

// ------------------------------------------------------------ in the menu of a song
const onSong = (words: string, choose: (client: Client, song: MusicTrackKey, world: World) => Promise<unknown>): void =>
  button(`${words} on …`, async (world, on = "") => choose(await world.client(), await world.music.key(on), world));
onSong("Play now", (client, song) => client.request("music.play", { selection: { kind: "tracks", tracks: [song] } }));
onSong("Play next", (client, song) => client.request("music.queueAdd", { selection: { kind: "tracks", tracks: [song] }, next: true }));
onSong("Add to queue", (client, song) => client.request("music.queueAdd", { selection: { kind: "tracks", tracks: [song] } }));
onSong("Exclude", (_client, track, world) => exclude(world, track));
onSong("Put back", (client, track) => client.request("music.exclude", { track, on: false }));
onSong("Add to favourites", (client, track) => client.request("musicLibrary.setFavourite", { tracks: [track], on: true }));
onSong("Remove from favourites", (client, track) => client.request("musicLibrary.setFavourite", { tracks: [track], on: false }));

alsoInstalled((world) => withStarterMusic(world));
