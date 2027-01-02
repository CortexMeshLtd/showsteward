/** Playing, the queue, and what viewers and I hear of it. */
import { expect } from "vitest";
import { MUSIC_LABEL_WORDS, type MusicQueue } from "../../../../packages/protocol/src/index.js";
import { heardNow, type Listener } from "../../run/hearing.js";
import { placeOf, secondsOf } from "../../run/song-file.js";
import { at, Given, shape, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { press } from "../../run/by-name.js";
import { hears } from "../shared/hearing.js";
import { isPlaying, pick, putOn } from "../shared/music.js";
import { songsAreHad, toItsEnd } from "../shared/playing.js";
import { haveSongs, inThePlaylist, songsOf } from "./songs.js";

const Core = at("core");
const Page = at("screen");

/** "1:20", in seconds. */
shape("place", /\d+:\d\d(?::\d\d)?/, secondsOf);

// ------------------------------------------------------------ playing

Given("{string} is playing with nothing after it", async (world: World, song: string) => {
  await putOn(world, song);
  // Cleared only when there is something: what has played goes round no more after that.
  if ((await world.music.upNext()).length > 0) await (await world.client()).request("music.queueClear", {});
  await world.time.settle();
});
Given("I have played {string}", putOn);
/** For good, with "Stop" on a deck or a key: there is no such button on a page. */
When("the music stops", (world: World) => world.does((client) => client.request("music.control", { action: "stop" })));
Then("another song from my library is playing", async (world: World) => {
  const song = (await world.music.state()).track!.title;
  await isPlaying(world, song);
  expect(await world.music.track(song)).toBeDefined();
  expect(world.music.songsHeard().at(-2)).not.toBe(song);
});

When("I play the playlist {string}", async (world: World, name: string) => {
  await world.music.ready();
  await world.does(async (client) => client.request("music.play", { selection: { kind: "playlist", id: await world.music.playlistCalled(name) } }));
});
Core.When("I press {string} before it is heard", async (world: World, name: string) => {
  // Its file is still on its way to the page.
  expect(world.music.viewersHear().song).toBeNull();
  await press(world, name);
  await world.time.advance(world.music.slowly);
});

When("{string} has {int} second(s) left", (world: World, song: string, left: number) => toItsEnd(world, song, left));
When("{int} songs have played", async (world: World, count: number) => {
  for (let i = 0; i < count; i++) await toItsEnd(world, (await world.music.state()).track!.title);
});
Given("{int} songs have played", async (world: World, count: number) => {
  for (const song of songsOf("Played before", count)) await putOn(world, song);
});

// ------------------------------------------------------------ the place in it

Given("{string} is at {place}", async (world: World, song: string, seconds: number) => {
  await putOn(world, song);
  await (await world.client()).request("music.seek", { positionSec: seconds });
  await world.time.settle();
});
When("{string} gets to {place}", async (world: World, song: string, seconds: number) => {
  const { track, positionSec } = await world.music.state();
  if (track?.title !== song || positionSec > seconds) throw new Error(`"${track?.title ?? "Nothing"}" is at ${positionSec}`);
  await world.time.advance((seconds - positionSec) * 1_000);
});
const isAt = (late: number) => async (world: World, song: string, seconds: number) => {
  await world.time.settle();
  const { track, positionSec } = await world.music.state();
  expect(track?.title).toBe(song);
  const places = [
    positionSec,
    ...[...(await heardNow(world, "viewers")), ...(await heardNow(world, "I"))].filter(({ name }) => name === song).map(({ position }) => position ?? 0),
  ];
  for (const place of places) {
    expect(place).toBeGreaterThan(seconds - 0.3);
    expect(place).toBeLessThan(seconds + late);
  }
};
Core.Then("{string} is at {place}", isAt(1));
// Everything done on a page takes half a second.
Page.Then("{string} is at {place}", isAt(5));
Core.When("I move the position to {place}", (world: World, seconds: number) => world.does((client) => client.request("music.seek", { positionSec: seconds })));

// ------------------------------------------------------------ what is heard

Then("{listener} can hear {string} from {place}", (world: World, who: Listener, name: string, seconds: number) =>
  hears(world, who, name, ({ position }) => position !== undefined && position >= seconds - 0.3 && position < seconds + 3),
);
Then("viewers haven't heard {string}", async (world: World, song: string) => {
  await world.time.settle();
  expect(world.music.songsHeard()).not.toContain(song);
});
Then("{listener} can hear {string} without a break", async (world: World, who: Listener, song: string) => {
  await hears(world, who, song);
  if (world.sites.isSite(song)) return expect(world.sites.heardWithoutBreak(who, song)).toBe(true);
  const { heard } = who === "I" ? world.music.me : world.music.viewers;
  const since = heard.slice(heard.findIndex((one) => one.song === song));
  expect(since.filter((one) => one.song !== song || one.loud === 0)).toEqual([]);
});
const together = async (world: World, song: string): Promise<void> => {
  await hears(world, "viewers", song);
  await hears(world, "I", song);
  const [stream, me] = [world.music.viewersHear(), world.music.me.hears()];
  // ShowSteward's own player keeps a third of a second in hand, so that a busy computer is never heard.
  expect(Math.abs(stream.position - me.position)).toBeLessThan(0.5);
};
Given("viewers and I hear {string} at the same place", async (world: World, song: string) => {
  await putOn(world, song);
  await together(world, song);
});
Then("viewers and I hear {string} at the same place", together);

/** A test alert, which has a sound. */
When("an alert lowers the music", async (world: World) => {
  await world.overlay.ready();
  const { played, message } = await (await world.client()).request("alerts.test", { kind: "follow" });
  if (played.length === 0) throw new Error(message ?? "No alert plays");
  await world.time.sees(async () => expect((await world.music.state()).ducked).toBe(true), 100, 2_000);
});
When("the alert ends", (world: World) => world.time.sees(async () => expect((await world.music.state()).ducked).toBe(false), 500, 30_000));

// ------------------------------------------------------------ up next

songsAreHad(haveSongs);
Then("up next are/is the same {int} songs, in the same order", async (world: World, count: number) => {
  await world.time.settle();
  expect(await world.music.upNext()).toEqual(songsOf("Song", count));
});
Given("nothing is up next", async (world: World) => void (await (await world.client()).request("music.queueClear", {})));
Then("nothing is up next", async (world: World) => {
  await world.time.settle();
  expect(await world.music.upNext()).toEqual([]);
});

const placeInQueue = async (world: World, song: string): Promise<{ key: string; index: number }> => {
  const { items } = await (await world.client()).request("music.getQueue", {});
  const index = items.findIndex(({ track }) => track.title === song);
  if (index < 0) throw new Error(`"${song}" isn't up next. Up next are: ${items.map(({ track }) => track.title).join(" · ") || "nothing"}`);
  return { key: items[index]!.key, index };
};
Core.When("I take {string} out of the queue", async (world: World, song: string) => {
  const { key } = await placeInQueue(world, song);
  await world.does((client) => client.request("music.queueRemove", { keys: [key] }));
  world.undo = (client) => client.request("music.queueRestore", { keys: [key] });
});
Core.When("I move {string} above {string}", async (world: World, song: string, other: string) => {
  const from = await placeInQueue(world, song);
  const to = await placeInQueue(world, other);
  await world.does((client) => client.request("music.queueMove", { key: from.key, toIndex: from.index < to.index ? to.index - 1 : to.index }));
});
Core.When("I choose {string} for these songs:", async (world: World, choice: string, { rows }: Under) => {
  if (!["Play next", "Add to queue"].includes(choice)) throw new Error(`Say what "${choice}" does for several songs`);
  const selection = await pick(world, ...rows.map(({ song = "" }) => song));
  await world.does((client) => client.request("music.queueAdd", { selection, next: choice === "Play next" }));
});
Given("the music stops when the queue runs out", (world: World) =>
  // No page sets this any more. Whoever chose it in an earlier version still has it.
  world.keepInstead("music", (kept) => ({ ...kept, afterQueue: "stop" })),
);

// ------------------------------------------------------------ what has played

const history = async (world: World): Promise<MusicQueue["played"]> => {
  await world.time.settle();
  return (await (await world.client()).request("music.getQueue", {})).played;
};
Then("what has played this stream is:", async (world: World, { rows }: Under) => {
  const played = await history(world);
  expect(
    played.map(({ at, track, requestedBy, skippedWhy }) => {
      const time = new Date(at).toTimeString().slice(0, 5);
      const all: Record<string, string> = {
        time,
        label: MUSIC_LABEL_WORDS[track.label],
        song: track.title,
        artist: track.artist ?? "",
        "asked for by": requestedBy ?? "",
        note: skippedWhy ?? "",
      };
      return Object.fromEntries(Object.keys(rows[0]!).map((heading) => [heading, all[heading] ?? `no code says "${heading}" yet`]));
    }),
  ).toEqual(rows);
});
Then("nothing has played this stream", async (world: World) => expect(await history(world)).toEqual([]));
Then("what has played says that {string} was skipped, and why", async (world: World, song: string) => {
  const found = (await history(world)).find(({ track }) => track.title === song);
  if (!found?.skippedWhy) throw new Error(`What has played says of "${song}": ${found ? "that it played" : "nothing"}`);
});

// ------------------------------------------------------------ on a page

const PLACE = "Place in the track";
Page.When("I hold the position at {place}", (world: World, seconds: number) => world.windows.front().holdSlider(PLACE, placeOf(seconds)));
Page.When("I let go of the position", (world: World) => world.windows.front().hold(PLACE, false));
Page.When("I move the position to {place}", async (world: World, seconds: number) => {
  // By its knob: with the arrow keys it is a press for each second.
  const page = world.windows.front();
  await page.holdSlider(PLACE, placeOf(seconds));
  await page.hold(PLACE, false);
});
Page.When("I tick the songs {int} to {int}", (world: World, first: number, last: number) => world.windows.front().tickRows(first, last));

// ------------------------------------------------------------ a whole playlist

Given("the file of every song in it is damaged", async (world: World) => {
  const { playlists } = await (await world.client()).request("music.getPlaylists", {});
  for (const { title } of await inThePlaylist(world, playlists.at(-1)!.name)) world.music.damage(title);
});
Then("ShowSteward has tried each song in it {int} time(s)", async (world: World, times: number) => {
  // One after the other, each a moment later.
  await world.time.advance(10_000);
  const { playlists } = await (await world.client()).request("music.getPlaylists", {});
  const tried = world.music.viewers.page()!.told.flatMap(({ command }) => (command.type === "load" ? [command.track.title] : []));
  const each = (await inThePlaylist(world, playlists.at(-1)!.name)).map(({ title }) => ({ title, tried: tried.filter((one) => one === title).length }));
  expect(each).toEqual(each.map(({ title }) => ({ title, tried: times })));
});
Then("each song has played {int} times", (world: World, times: number) => {
  const heard = world.music.songsHeard();
  // The one that is on now has begun once more.
  const over = heard.slice(0, -1);
  const songs = [...new Set(over)];
  expect(songs.map((song) => ({ song, times: over.filter((one) => one === song).length }))).toEqual(songs.map((song) => ({ song, times })));
});
Then("no song played twice in a row", (world: World) => {
  const starts = world.music.viewers.page()!.told.flatMap(({ command }) => (command.type === "load" ? [command.track.title] : []));
  expect(starts.filter((song, i) => song === starts[i + 1])).toEqual([]);
});
Then("what is left of the queue is in the order of {string}", async (world: World, name: string) => {
  await world.time.settle();
  const order = (await inThePlaylist(world, name)).map(({ title }) => title);
  const left = await world.music.upNext();
  expect(left.length).toBeGreaterThan(1);
  expect(left).toEqual(order.filter((song) => left.includes(song)));
});
