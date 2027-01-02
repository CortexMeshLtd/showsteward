/** Songs by their names: what plays, what is up next, and one that ends. More of it is in steps/music. */
import { expect } from "vitest";
import type { MusicTrackKey } from "../../../../packages/protocol/src/index.js";
import { PEOPLE } from "../../run/people.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { isPlaying, pick, putOn } from "./music.js";
import { msOf } from "./words.js";

const Core = at("core");
const Page = at("screen");

Given("{string} is playing", putOn);
Then("{string} is playing", isPlaying);

Core.When("I play {string}", async (world: World, song: string) => {
  await world.music.ready();
  const selection = await pick(world, song);
  if (world.next.endsWith("before it is heard")) world.music.loadsSlowly(song);
  await world.does((client) => client.request("music.play", { selection }));
});
Page.When("I play {string}", async (world: World, song: string) => {
  await world.music.add(song);
  const page = world.windows.isOpen() ? world.windows.front() : null;
  if (await page?.offers(`Play ${song}`)) return page!.press(`Play ${song}`);
  // Another window, or a page that doesn't show it.
  await (await world.client()).request("music.play", { selection: await pick(world, song) });
  await world.moment();
});
/** The song that is on goes on to its end, and what comes of that has happened. */
export async function toItsEnd(world: World, song: string, left = 0): Promise<void> {
  const { track, durationSec, positionSec, status } = await world.music.state();
  if (track?.title !== song || status !== "playing") throw new Error(`"${song}" isn't playing. ${status}: ${track?.title ?? "nothing"}`);
  await world.time.advance((durationSec - positionSec - left) * 1_000);
}
When("{string} ends", async (world: World, song: string) => {
  await toItsEnd(world, song);
  // Told a moment later than it was heard, at the most.
  await world.time.sees(
    async () => {
      const { track, status, positionSec } = await world.music.state();
      expect(track?.title !== song || status !== "playing" || positionSec < 1).toBe(true);
    },
    50,
    2_000,
  );
});

// ------------------------------------------------------------ up next

type HaveSongs = (world: World, rows: Record<string, string>[]) => Promise<void>;
/** Songs with more said of them than their names: where each is from. */
let have: HaveSongs = async (world, rows) => {
  for (const heading of Object.keys(rows[0] ?? {})) if (!["song", "by", "from"].includes(heading)) throw new Error(`"up next are:" knows no "${heading}" here`);
  const servers = new Set((await world.plex.fake()).servers.map(({ name }) => name));
  const isOnPlex = ({ from = "" }: { from?: string | undefined }): boolean => servers.has(from);
  const songs = rows.map(({ song = "", by, from }) => ({ title: song, from, ...(by ? { artist: by } : {}) }));
  await world.plex.have(songs.filter(isOnPlex).map(({ title, artist, from }) => ({ title, artist, server: from })));
  await world.music.have(
    songs.filter((song) => !isOnPlex(song)).map(({ title, artist, from }) => ({ title, folder: from, ...(artist ? { tags: { artist } } : {}) })),
  );
};
/** The music part knows more of them (steps/music/songs.ts). */
export const songsAreHad = (all: HaveSongs): void => void (have = all);

/** Puts a song in the queue as if this viewer had asked for it: a rule of mine that their message starts. */
async function askedFor(world: World, song: string, name: string): Promise<void> {
  const client = await world.client();
  const who = PEOPLE[name];
  if (!who) throw new Error(`Nobody is called ${name}`);
  const { rule } = await client.request("rules.save", {
    rule: {
      name: `Asked for ${song}`,
      kind: "custom",
      enabled: true,
      triggers: [{ event: "chat.command", command: { name: "songplease" } }],
      conditions: [],
      actions: {
        type: "sequence",
        stopOnError: false,
        steps: [{ type: "action", action: "music.play", params: { track: await world.music.key(song), when: "last" } }],
      },
    },
  });
  const before = await world.music.upNext();
  await world.says(who, "!songplease");
  await world.time.sees(async () => expect(await world.music.upNext()).toEqual([...before, song]));
  await client.request("rules.remove", { id: rule.id });
}
export async function queueIs(world: World, songs: { song: string; by?: string }[]): Promise<void> {
  await world.music.ready();
  const client = await world.client();
  await world.music.add(...songs.map(({ song }) => song));
  await client.request("music.queueClear", {});
  if (songs.some(({ by }) => by)) {
    for (const { song, by } of songs) {
      if (by) await askedFor(world, song, by);
      else await client.request("music.queueAdd", { selection: await pick(world, song) });
    }
  } else if (songs.length > 0) {
    // In one go, as hundreds one by one take ten seconds.
    const tracks: MusicTrackKey[] = [];
    for (const { song } of songs) tracks.push(await world.music.key(song));
    await client.request("music.queueAdd", { selection: { kind: "tracks", tracks } });
  }
  await world.time.settle();
  expect(await world.music.upNext()).toEqual(songs.map(({ song }) => song));
}
Given("up next are:", (world: World, under: Under) => world.plex.beforeItWent(() => upNextAre(world, under)));
async function upNextAre(world: World, under: Under): Promise<void> {
  const rows = under.rows.map(({ "takes to load": slow, ...row }) => {
    if (slow) world.music.loadsSlowly(row.song!, msOf(slow === "for ever" ? "1 week" : slow));
    return row;
  });
  if (Object.keys(rows[0] ?? {}).some((heading) => !["song", "asked for by"].includes(heading)))
    await have(
      world,
      rows.map(({ "asked for by": _, ...row }) => row),
    );
  await queueIs(
    world,
    rows.map((row) => ({ song: row.song!, by: row["asked for by"] })),
  );
}
Then("up next are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  expect((await world.music.upNext()).map((song) => ({ song }))).toEqual(rows.map(({ song }) => ({ song })));
  if (!rows[0] || !("asked for by" in rows[0])) return;
  // The queue doesn't say who asked. It is said when the song plays, and that is what matters of it.
  // Until then only what ShowSteward keeps has it, which is also what a restart brings back.
  await world.time.sees(async () => {
    const kept = (await world.kept("music-session")) as { queue: { track: { metadata: { title: string } }; requestedBy?: string }[] };
    expect(kept.queue.map(({ track, requestedBy }) => ({ song: track.metadata.title, "asked for by": requestedBy ?? "" }))).toEqual(rows);
  });
});
/** "Song 1", "Song 2" and so on. */
export const songsOf = (name: string, count: number): string[] => Array.from({ length: count }, (_, i) => `${name} ${i + 1}`);
Given("{int} songs are up next", async (world: World, count: number) => {
  await queueIs(
    world,
    songsOf("Song", count).map((song) => ({ song })),
  );
});
Then("{int} songs are up next", async (world: World, count: number) => expect(await world.music.upNext()).toHaveLength(count));

// ------------------------------------------------------------ having it

Given("I have the song {string}", async (world: World, song: string) => void (await world.music.add(song)));
Given("I have a playlist {string} with {int} songs", async (world: World, name: string, count: number) => {
  await world.music.add(...songsOf(name, count));
  await world.music.playlist(name, songsOf(name, count));
});
Given("{string} is a favourite", async (world: World, name: string) => {
  await (await world.client()).request("musicLibrary.setFavourite", { tracks: [await world.music.key(name)], on: true });
});
