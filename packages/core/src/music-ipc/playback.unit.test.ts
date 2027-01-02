/** The music methods and topics windows use, over the real player and a library kept in memory. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { musicStateSchema, type MusicStateView } from "@showsteward/protocol";
import {
  createMemoryLibrary,
  createMusic,
  createMusicLive,
  musicArea,
  musicHistoryArea,
  musicSessionArea,
  type PlaylistSource,
  type TrackRef,
} from "../music/index.js";
import { createFakePlaybackClient, createFakeProvider } from "../music/testing.js";
import type { LibraryTrack } from "../music-library/index.js";
import { silentLogger } from "../ports/index.js";
import { until } from "../ports/testing.js";
import { schedulerArea } from "../scheduler/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createMusicPlayback, moveDuckSetting, type MusicPlayback } from "./index.js";

const FOLDER = "local/stream";
const track = (id: string, more: Partial<LibraryTrack> = {}): LibraryTrack => ({
  id,
  folder: "Cosy",
  file: `${id}.mp3`,
  title: `Track ${id}`,
  artist: "Hold Music Heroes",
  albumArtist: null,
  album: "Evening Light",
  year: null,
  disc: null,
  number: null,
  durationMs: 180_000,
  format: "MP3",
  artwork: null,
  addedAt: 0,
  ...more,
});
const PLEX_LIST = "plex/server/9";
const key = (id: string, provider: "local" | "plex" = "local") => ({ provider, id });
const these = (...ids: string[]) => ({ kind: "tracks" as const, tracks: ids.map((id) => key(id)) });

async function setup() {
  let now = Date.UTC(2026, 11, 19, 20);
  const clock = { now: () => new Date(now) };
  const settings = createSettings({
    root: "/s",
    clock,
    logger: silentLogger,
    areas: [musicArea, musicSessionArea, musicHistoryArea, schedulerArea],
    fs: createMemoryFileSystem(),
  });
  await settings.open();
  const library = createMemoryLibrary();
  const folder = library.source({ id: FOLDER, provider: "local", name: "D:\\Music" });
  folder.upsert(["a", "b", "c"].map((id) => track(id)));
  const local = createFakeProvider({ id: "local", displayName: "Music folders" });
  const plex = createFakeProvider({ id: "plex", displayName: "Plex" });
  const music = createMusic({
    settings,
    providers: [local, plex],
    clock,
    logger: silentLogger,
    label: (t) => playback.label(t),
    whyNot: (t) => playback.whyNot(t),
    excluded: (t) => playback.excluded(t),
    library: () => [...library.all("local"), ...library.all("plex")],
    standing: () => library.standing(),
  });
  const sent: { topic: string; payload: unknown }[] = [];
  const playback: MusicPlayback = createMusicPlayback({
    music,
    library,
    findFiles: (paths) => library.findFiles(paths),
    fileOf: () => null,
    writeFile: () => Promise.resolve(),
    live: () => live,
    publish: (topic, payload) => void sent.push({ topic, payload }),
    readFile: () => Promise.reject(new Error("ENOENT")),
    clock,
    logger: silentLogger,
    schedule: (run) => {
      const turn = setImmediate(run);
      return () => clearImmediate(turn);
    },
  });
  const live = createMusicLive({ settings, music, playPlaylist: (id, o) => playback.playPlaylist(id, o), clock, logger: silentLogger });
  music.start();
  playback.start();
  live.start();
  music.setShuffle(false);
  const settle = async () => {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  await settle();
  sent.length = 0;
  return { settings, library, folder, music, local, playback, live, sent, settle, call: playback.handlers, pass: (ms: number) => void (now += ms) };
}
type Setup = Awaited<ReturnType<typeof setup>>;

describe("music methods: playing and the state", () => {
  let t: Setup;
  beforeEach(async () => void (t = await setup()));

  it("says whether there is music without listing the library, asking once for each change (PERF-05)", () => {
    const listed = vi.spyOn(t.library, "all");
    const asked = vi.spyOn(t.library, "any");
    expect(t.playback.state().hasMusic).toBe(true);
    t.folder.remove(["a", "b", "c"]);
    expect(t.playback.state().hasMusic).toBe(false);
    asked.mockClear();
    expect(t.playback.state().hasMusic).toBe(false);
    expect(asked).not.toHaveBeenCalled();
    t.folder.upsert([track("d")]);
    expect(t.playback.state().hasMusic).toBe(true);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(listed).not.toHaveBeenCalled();
  });

  it("looks at a large library once, not a track at a time, for one that may play while live (MUS2-10)", async () => {
    t.folder.upsert(Array.from({ length: 3_000 }, (_, i) => track(`t${i}`)));
    t.folder.upsert([track("z", { folder: "Mine" })]);
    t.library.setLabel(FOLDER, "listen-only");
    t.library.setLabel(FOLDER, "stream", "Mine");
    t.live.obsStarted();
    const asked = vi.spyOn(t.library, "rows");
    const looks = vi.spyOn(t.library, "standing");
    await t.call["music.control"]({ action: "play" });
    expect(t.playback.state().track?.id).toBe("z");
    await t.call["music.control"]({ action: "next" });
    expect(t.playback.state().track?.id).toBe("z");
    expect(looks).toHaveBeenCalledTimes(2);
    expect(asked.mock.calls.length).toBeLessThan(200);
  });

  it("publishes the state when it changes, not as time passes, and says viewers hear it only with a stream player", async () => {
    const states = () => t.sent.filter((s) => s.topic === "music.state").map((s) => s.payload as MusicStateView);
    const obs = createFakePlaybackClient("obs", "stream");
    const connection = t.music.attachClient(obs);
    await t.call["music.play"]({ selection: these("a") });
    await t.settle();
    expect(musicStateSchema.parse(states().at(-1))).toMatchObject({ status: "playing", onStream: true });
    const before = states().length;
    const seq = obs.last("load")!.seq;
    for (let s = 1; s <= 5; s++) {
      t.pass(1000);
      connection.report({ type: "position", seq, positionSec: s });
      await t.settle();
    }
    expect(states()).toHaveLength(before);
    connection.report({ type: "position", seq, positionSec: 60 }); // it jumped
    await t.settle();
    expect(states()).toHaveLength(before + 1);

    await t.call["music.setMode"]({ sendToStream: false });
    await t.settle();
    expect(states().at(-1)).toMatchObject({ onStream: false, sendToStream: false });
    connection.detach();
    await t.settle();
    expect(t.playback.state().onStream).toBe(false);
  });

  it("keeps nothing of a change with a setting that can't be used", async () => {
    const before = t.call["music.getSettings"]({});
    await expect(t.call["music.setSettings"]({ crossfadeSec: 99, card: { seconds: 20 } })).rejects.toThrow("That music setting can't be used.");
    expect(t.call["music.getSettings"]({})).toEqual(before);
  });

  it("drops the now-playing card's own theme, from before it followed the overlay's, however it comes in", async () => {
    // A settings file, a backup and a set-up file are read by the area; an assistant and an old window send it.
    const read = musicArea.parse({
      ...t.settings.get(musicArea),
      card: { theme: "cosy", artwork: false, artist: true, always: false, seconds: 20, requestText: "" },
    });
    expect(read.card).toEqual({ artwork: false, artist: true, always: false, seconds: 20, requestText: "" });
    const after = await t.call["music.setSettings"]({ card: { theme: "neon", seconds: 15 } } as never);
    expect(after.card).toMatchObject({ seconds: 15 });
    expect([after.card, t.settings.get(musicArea).card].map((card) => "theme" in card)).toEqual([false, false]);
  });
});

describe("music methods: playlists", () => {
  it("puts queue tracks back between their neighbours, when others have played or been taken out and put back since", async () => {
    const t = await setup();
    const ids = ["q0", "q1", "q2", "q3", "q4", "q5"];
    t.folder.upsert(ids.map((id) => track(id)));
    t.music.addToQueue(t.library.select(these(...ids)));
    const now = () => t.playback.queue().items.map((i) => i.track.id);
    const keys = t.playback.queue().items.map((i) => i.key);
    // One after the other, and the first one's Undo first.
    await t.call["music.queueRemove"]({ keys: [keys[2]!] });
    await t.call["music.queueRemove"]({ keys: [keys[1]!] });
    await t.call["music.queueRestore"]({ keys: [keys[2]!] });
    await t.call["music.queueRestore"]({ keys: [keys[1]!] });
    expect(now()).toEqual(ids);
    // Two have gone off the front since.
    await t.call["music.queueRemove"]({ keys: [keys[4]!] });
    await t.call["music.control"]({ action: "play" });
    await t.call["music.control"]({ action: "next" });
    await t.call["music.queueRestore"]({ keys: [keys[4]!] });
    expect(now()).toEqual(["q2", "q3", "q4", "q5"]);
  });

  it("numbers a playlist's tracks from its start, whichever part of it is read", async () => {
    const t = await setup();
    const { id } = await t.call["music.playlistCreate"]({ name: "Cosy building", selection: these("a", "b", "c") });
    const { tracks } = await t.call["music.getPlaylist"]({ id, offset: 1, limit: 2 });
    expect(tracks.map((row) => [row.index, row.track.id])).toEqual([
      [1, "b"],
      [2, "c"],
    ]);
  });

  it("puts deleted playlists back between their neighbours, whichever is put back first", async () => {
    const t = await setup();
    const made: string[] = [];
    for (const name of ["First", "Second", "Third", "Last"]) made.push((await t.call["music.playlistCreate"]({ name })).id);
    const now = () => t.music.state().playlists.map((p) => p.id);
    await t.call["music.playlistDelete"]({ id: made[1]! });
    await t.call["music.playlistDelete"]({ id: made[0]! });
    await t.call["music.playlistRestore"]({ id: made[1]! });
    await t.call["music.playlistRestore"]({ id: made[0]! });
    expect(now()).toEqual(made);
  });

  it("puts the others back when one of those ticked had begun to play before it could be taken out", async () => {
    const t = await setup();
    t.music.addToQueue(t.library.select(these("a", "b", "c")));
    const keys = t.playback.queue().items.map((i) => i.key);
    await t.call["music.control"]({ action: "play" });
    await t.call["music.queueRemove"]({ keys });
    expect(t.playback.queue().items).toEqual([]);
    await t.call["music.queueRestore"]({ keys });
    expect([t.playback.state().track?.id, t.playback.queue().items.map((i) => i.track.id)]).toEqual(["a", ["b", "c"]]);
  });

  it("says in its state what saving the queue saves, whatever has the sound, and saves just that", async () => {
    const t = await setup();
    t.folder.upsert([track("d")]);
    const saves = async () => {
      const said = t.playback.state().saves;
      const { added } = await t.call["music.queueSave"]({ name: "Thursday stream" });
      const { playlists } = t.music.state();
      expect(added).toBe((said.current ? 1 : 0) + t.playback.state().queueCount + said.again);
      return [said, playlists.at(-1)!.tracks.map((x) => x.track.id)];
    };
    expect(t.playback.state().saves).toEqual({ current: null, again: 0 });
    await t.call["music.queueAdd"]({ selection: these("a", "b", "c", "d"), next: false });
    expect(await saves()).toEqual([{ current: null, again: 0 }, ["a", "b", "c", "d"]]);
    await t.call["music.control"]({ action: "play" });
    expect(await saves()).toEqual([{ current: { title: "Track a", playing: true }, again: 0 }, ["a", "b", "c", "d"]]);
    await t.call["music.control"]({ action: "pause" });
    expect(t.playback.state().saves.current).toEqual({ title: "Track a", playing: true });
    // Stopped, it is still the one Play begins with.
    await t.call["music.control"]({ action: "stop" });
    expect(await saves()).toEqual([{ current: { title: "Track a", playing: false }, again: 0 }, ["a", "b", "c", "d"]]);
    // A website has the sound: the track that waits for it is the queue's, not the website's.
    t.music.takeOver({ id: "web", control: () => undefined, state: () => ({ playing: true, title: "Tides", artist: null, name: "Site", label: "stream" }) });
    expect(await saves()).toEqual([{ current: { title: "Track a", playing: false }, again: 0 }, ["a", "b", "c", "d"]]);
    t.music.giveBack();
    // With Repeat all, the ones that come round again are saved too.
    t.music.setRepeat("all");
    await t.call["music.control"]({ action: "play" });
    await t.call["music.control"]({ action: "next" });
    await t.call["music.control"]({ action: "next" });
    expect(await saves()).toEqual([{ current: { title: "Track c", playing: true }, again: 2 }, ["c", "d", "a", "b"]]);
  });

  it("lists Plex's playlists beside its own, plays them round, and sends changes to Plex", async () => {
    const t = await setup();
    const server = t.library.source({ id: "plex/music", provider: "plex", name: "Music" });
    server.upsert(Array.from({ length: 250 }, (_, i) => track(`p${i}`)));
    let held = t.library.all("plex");
    let changed = (): void => undefined;
    const asked: string[] = [];
    const playlist = () => ({ id: PLEX_LIST, name: "On Plex", count: held.length, durationMs: 1000, fixed: false });
    const source: PlaylistSource = {
      provider: "plex",
      has: (id) => id.startsWith("plex/"),
      list: () => [playlist()],
      page: (_id, offset, limit) => {
        asked.push(`${offset}`);
        // One entry Plex could not describe: left out, and the places of the others stay.
        const tracks = held.map((track, index) => ({ index, track })).slice(offset, offset + limit);
        return Promise.resolve({ playlist: playlist(), tracks: tracks.filter((t) => t.index !== 3) });
      },
      rename: (_id, name) => Promise.resolve(void asked.push(name)),
      delete: () => Promise.reject(new Error("Plex can't be reached. Try again when it is back.")),
      add: (_id, list) => ((held = [...held, ...(list as TrackRef[])]), Promise.resolve(list.length)),
      remove: () => Promise.resolve(),
      move: () => Promise.resolve(),
      onChange: (l) => ((changed = l), () => undefined),
    };
    t.playback.addPlaylistSource(source);
    changed();
    await t.settle();
    expect(t.playback.playlists().playlists).toMatchObject([{ id: PLEX_LIST, provider: "plex", count: 250, from: [{ provider: "plex", count: 250 }] }]);
    expect(await t.call["music.play"]({ selection: { kind: "playlist", id: PLEX_LIST } })).toEqual({ ok: true, message: null });
    expect(asked).toEqual(["0", "200"]);
    expect((await t.call["music.getPlaylist"]({ id: PLEX_LIST, offset: 0, limit: 5 })).tracks.map((x) => x.index)).toEqual([0, 1, 2, 4]);
    expect(t.playback.state()).toMatchObject({ track: { id: "p0" }, queueCount: 248, repeat: "all", playlist: { id: PLEX_LIST, name: "On Plex" } });
    expect(t.playback.queue().afterwards).toBe("When the queue runs out, On Plex starts again.");

    await expect(t.call["music.playlistAdd"]({ id: PLEX_LIST, selection: these("a") })).rejects.toThrow("can only hold music from Plex");
    expect(await t.call["music.playlistAdd"]({ id: PLEX_LIST, selection: { kind: "tracks", tracks: [key("p1", "plex"), key("a")] } })).toEqual({ added: 1 });
    await expect(t.call["music.playlistDelete"]({ id: PLEX_LIST })).rejects.toThrow("Plex can't be reached.");
    // Read to its end, it can say how many are not for the stream.
    t.library.setSourceLabel("plex/music", "listen-only");
    await t.call["music.getPlaylist"]({ id: PLEX_LIST, offset: 0, limit: 5 });
    await t.settle();
    expect(t.playback.playlists().playlists[0]).toMatchObject({ count: 251, notForStream: 250 });
  });

  it("never sends a Plex library labelled Do not stream to the stream, while another Plex library goes", async () => {
    const t = await setup();
    t.library.source({ id: "plex/server/1", provider: "plex", name: "Albums" }).upsert([track("album")]);
    t.library.source({ id: "plex/server/2", provider: "plex", name: "Stream music" }).upsert([track("ok")]);
    t.library.setSourceLabel("plex/server/1", "listen-only");
    const stream = createFakePlaybackClient("obs", "stream");
    const listen = createFakePlaybackClient("here", "listen");
    t.music.attachClient(stream);
    t.music.attachClient(listen);
    const loaded = (client: typeof stream): string[] => client.commands.flatMap((c) => (c.type === "load" ? [c.track.title] : []));
    const both = { kind: "tracks" as const, tracks: [key("album", "plex"), key("ok", "plex")] };

    // Off air it plays for the streamer only.
    await t.call["music.play"]({ selection: both });
    await t.settle();
    expect(loaded(listen)).toEqual(["Track album"]);
    expect(loaded(stream)).toEqual([]);
    expect(t.playback.state()).toMatchObject({ track: { id: "album", label: "listen-only" }, onStream: false });
    // Its library left out while it plays: still not for the stream.
    t.library.removeSource("plex/server/1");
    await t.settle();
    expect(loaded(stream)).toEqual([]);
    expect(t.playback.state()).toMatchObject({ track: { id: "album", label: "listen-only", available: false }, onStream: false });

    // Live, the queue passes over it and the other library's track goes out.
    t.library.source({ id: "plex/server/1", provider: "plex", name: "Albums" }).upsert([track("album")]);
    t.live.obsStarted();
    await t.call["music.play"]({ selection: both });
    await t.settle();
    expect(loaded(stream)).toEqual(["Track ok"]);
    expect(t.playback.state()).toMatchObject({ track: { id: "ok", label: "stream" }, onStream: true });
  });
});

describe("music that stopped because its tracks had gone (FIXB3-6)", () => {
  it("no longer says so once they are out of the library", async () => {
    const t = await setup();
    await t.call["music.control"]({ action: "play" });
    const ids = ["a", "b", "c"];
    t.folder.setUnavailable("all", "Its folder can't be reached.");
    await t.call["music.control"]({ action: "next" });
    await until(() => expect(t.playback.state().problem).toBeTruthy());
    expect(t.music.health().state).toBe("degraded");
    const other = t.library.source({ id: "local/other", provider: "local", name: "E:\\Songs" });
    t.folder.remove(ids);
    other.upsert([track("new")]);
    expect(t.playback.state()).toMatchObject({ status: "stopped", problem: null });
    expect(t.music.health().state).toBe("ok");
    await t.call["music.control"]({ action: "next" });
    expect(t.playback.state()).toMatchObject({ status: "playing", track: { id: "new" } });
  });

  it("clears the message when something else can play, and still carries on when they are back", async () => {
    const t = await setup();
    await t.call["music.control"]({ action: "play" });
    t.folder.setUnavailable("all", "Its folder can't be reached.");
    await t.call["music.control"]({ action: "next" });
    expect(t.playback.state().problem).toContain("Its folder can't be reached.");
    t.library.source({ id: "local/other", provider: "local", name: "E:\\Songs" }).upsert([track("new")]);
    expect(t.playback.state()).toMatchObject({ status: "stopped", problem: null });
    t.folder.setUnavailable("all", null);
    await t.settle();
    expect(t.playback.state().status).toBe("playing");
  });
});

describe("excluding a track (S-M18)", () => {
  it("changes a track that is another one now in what has played and what Undo puts back (FIXB3-2)", async () => {
    const t = await setup();
    const { id } = t.music.createPlaylist("Best", t.library.select(these("a", "b")));
    await t.call["music.queueAdd"]({ selection: these("a"), next: false });
    const [item] = t.playback.queue().items;
    await t.call["music.queueRemove"]({ keys: [item!.key] });
    await t.call["music.playlistDelete"]({ id });
    await t.call["music.play"]({ selection: these("a", "b") });
    await t.call["music.control"]({ action: "next" });
    t.playback.replaceTracks(new Map([["a", "c"]]));
    await t.call["music.playlistRestore"]({ id });
    await t.call["music.queueRestore"]({ keys: [item!.key] });
    expect(t.music.state().playlists[0]!.tracks.map((x) => x.track.id)).toEqual(["c", "b"]);
    expect(t.playback.queue().items[0]!.track.id).toBe("c");
    expect(t.playback.queue().played.map((x) => x.track.id)).toEqual(["c"]);
  });
});

describe("music in rules (S-17), and the setting that moved from Queues", () => {
  it("moves Lower music during alerts into the music settings once", async () => {
    const t = await setup();
    await t.settings.set(schedulerArea, { ...t.settings.get(schedulerArea), duckMusicForAlerts: false });
    const stop = moveDuckSetting({ settings: t.settings, music: t.music, logger: silentLogger });
    expect(t.music.state().settings.duck).toBe(false);
    expect(t.settings.get(schedulerArea).duckMusicForAlerts).toBeUndefined();
    t.music.setPreferences({ duck: true });
    await t.settings.set(schedulerArea, { ...t.settings.get(schedulerArea), alertGapMs: 1000 });
    expect(t.music.state().settings.duck).toBe(true);
    // An old profile brings its own choice back.
    await t.settings.set(schedulerArea, { ...t.settings.get(schedulerArea), duckMusicForAlerts: false });
    expect(t.music.state().settings.duck).toBe(false);
    stop();
  });
});
