/** What has played before the story begins: all of it is really played, at its time. */
import { expect } from "vitest";
import { Given, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { becomes } from "../shared/stream.js";
import { putOn } from "../shared/music.js";
import { deleted, haveSongs } from "./songs.js";

Given("what has played this stream is:", async (world: World, { rows }: Under) => {
  const inOrder = [...rows].reverse();
  const own = rows.filter(({ from = "" }) => !world.sites.isSite(from));
  const never = async (song: string, on: boolean): Promise<void> => {
    await (await world.client()).request("music.exclude", { track: await world.music.key(song), on });
    await world.time.settle();
  };
  await haveSongs(
    world,
    own.map(({ song = "", artist = "", from = "" }) => ({ song, artist, from, length: "10:00" })),
  );
  // My library would play the others between these. Each may play from its own time, until that of the next.
  for (const { song = "" } of own) await never(song, true);
  let playing: string | null = null;
  for (const [i, { time = "", song = "", artist = "", from = "", note }] of inOrder.entries()) {
    // The one that was passed over, and the one that played instead, have the same time.
    if (time !== inOrder[i - 1]?.time) await becomes(world, time);
    if (note) {
      // The queue comes to one whose file has gone. One I excluded isn't said to be passed over.
      await never(song, false);
      await (await world.client()).request("music.queueAdd", { selection: { kind: "tracks", tracks: [await world.music.key(song)] }, next: true });
      await deleted(world, song);
    }
    if (playing) await never(playing, true);
    playing = null;
    if (note) continue;
    if (world.sites.isSite(from)) await world.sites.playsSong(from, song, artist);
    else {
      await never(song, false);
      await putOn(world, song);
      playing = song;
    }
  }
  for (const { song = "" } of own) await never(song, false);
  const { played } = await (await world.client()).request("music.getQueue", {});
  const had = played.map(({ at, track, skippedWhy }) => [new Date(at).toTimeString().slice(0, 5), track.title, track.artist, skippedWhy !== null]);
  expect(had, "what has played").toEqual(rows.map(({ time, song, artist, note }) => [time, song, artist, Boolean(note)]));
});
