/** The music methods and topics windows use, over the real player and a library kept in memory. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { musicPlaylistsSchema, musicQueueSchema, musicSettingsSchema, musicStateSchema, type MusicStateView, type StreamEvent } from "@showsteward/protocol";
import { createActionRegistry, type ActionContext } from "../engine/index.js";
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
import { createMusicActions, createMusicPlayback, moveDuckSetting, type MusicPlayback } from "./index.js";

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

async function setup(files: Record<string, Uint8Array> = {}) {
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
    fileOf: (id) => (id === "b" ? null : `D:\\Music\\Cosy\\${id}.mp3`),
    writeFile: (file, text) =>
      file.includes("locked") ? Promise.reject(new Error("EPERM")) : Promise.resolve(void (files[file] = new TextEncoder().encode(text))),
    live: () => live,
    publish: (topic, payload) => void sent.push({ topic, payload }),
    readFile: (file) => (files[file] ? Promise.resolve(files[file]) : Promise.reject(new Error("ENOENT"))),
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
  return { settings, library, folder, music, local, playback, live, sent, settle, call: playback.handlers, pass: (ms: number) => void (now += ms), clock };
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

  it("plays one track leaving the queue alone, an album in place of it, and answers refusals in words", async () => {
    await t.call["music.queueAdd"]({ selection: these("b"), next: false });
    expect(await t.call["music.play"]({ selection: these("a") })).toEqual({ ok: true, message: null });
    expect(t.playback.state()).toMatchObject({
      status: "playing",
      track: { title: "Track a", label: "stream", available: true },
      queueCount: 1,
      hasMusic: true,
    });

    const album = t.library.rows([key("a")])[0]!.albumId!;
    expect(await t.call["music.play"]({ selection: { kind: "album", id: album }, startAt: key("b") })).toMatchObject({ ok: true });
    const queue = musicQueueSchema.parse(t.playback.queue());
    expect(queue).toMatchObject({ from: "Evening Light", afterwards: "When the queue runs out, music carries on from your library." });
    expect(t.playback.state().track?.id).toBe("b");
    expect(queue.items.map((i) => i.track.id)).toEqual(["c", "a"]);

    expect(await t.call["music.play"]({ selection: these("gone") })).toEqual({
      ok: false,
      message: "That track can't be played. It is no longer in your library.",
    });
    expect(await t.call["music.play"]({ selection: { kind: "favourites" } })).toEqual({ ok: false, message: "There is no music in that yet." });
    t.folder.setUnavailable(["c"], "The drive isn't plugged in.");
    expect(await t.call["music.play"]({ selection: these("c") })).toEqual({ ok: false, message: '"Track c" was skipped. The drive isn\'t plugged in.' });
    expect(t.playback.queue().items[0]?.track).toMatchObject({ available: false, why: "The drive isn't plugged in." });
  });

  it("says so when Do not stream music is played by hand while live, and marks what the queue passes over", async () => {
    t.library.setLabel(FOLDER, "listen-only", "Cosy");
    t.live.obsStarted();
    expect(await t.call["music.play"]({ selection: these("a") })).toEqual({ ok: true, message: '"Track a" is labelled "Do not stream", so only you hear it.' });
    await t.call["music.queueAdd"]({ selection: these("b"), next: false });
    expect(t.playback.queue().items).toMatchObject([{ skipped: true, track: { id: "b", label: "listen-only" } }]);
    expect(t.playback.state().onStream).toBe(false);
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

  it("keeps every music setting, changes only what is sent, and refuses what can't be", async () => {
    const before = musicSettingsSchema.parse(t.call["music.getSettings"]({}));
    const told: number[] = [];
    const stop = t.playback.onSettingsChange((s) => void told.push(s.card.seconds));
    const after = await t.call["music.setSettings"]({ crossfadeSec: 3, card: { seconds: 12 } });
    t.music.setVolumeFraction("stream", 0.3); // not one of the settings
    await expect(t.call["music.setSettings"]({ crossfadeSec: 99, card: { seconds: 20 } })).rejects.toThrow("That music setting can't be used.");
    expect(t.call["music.getSettings"]({})).toEqual(after);
    stop();
    expect(told).toEqual([12]);
    expect(after).toEqual({ ...before, crossfadeSec: 3, card: { ...before.card, seconds: 12 } });
    await t.settle();
    expect(t.sent.find((s) => s.topic === "music.settings")?.payload).toEqual(after);
    expect(t.settings.get(musicArea)).toMatchObject({ crossfadeSec: 3, card: { seconds: 12 } });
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
  it("counts what is in them, guards changes to a list that has moved on, and follows the start playlist", async () => {
    const t = await setup();
    const { id, added } = await t.call["music.playlistCreate"]({ name: "Cosy building", selection: these("a", "b", "c") });
    expect(added).toBe(3);
    t.library.setLabel(FOLDER, "listen-only");
    t.folder.remove(["c"]);
    await t.call["music.setSettings"]({ startWithStream: true, startPlaylist: id });
    await t.settle();
    const last = musicPlaylistsSchema.parse(t.sent.filter((s) => s.topic === "music.playlists").at(-1)?.payload);
    expect(last.playlists).toMatchObject([
      { name: "Cosy building", count: 3, notForStream: 2, unavailable: 1, from: [{ provider: "local", count: 3 }], startsWithStream: true },
    ]);
    const page = await t.call["music.getPlaylist"]({ id, offset: 1, limit: 2 });
    expect(page.tracks).toMatchObject([
      { index: 1, track: { id: "b" } },
      { index: 2, track: { id: "c", available: false, why: "It is no longer in your library." } },
    ]);
    expect(t.playback.playlistsWith(key("c"))).toBe(1);

    await t.call["music.playlistMove"]({ id, from: 0, to: 2, track: key("a") });
    await expect(t.call["music.playlistRemove"]({ id, items: [{ index: 0, track: key("a") }] })).rejects.toThrow(
      "That playlist has changed since you opened it.",
    );
    await t.call["music.playlistRemove"]({
      id,
      items: [
        { index: 0, track: key("b") },
        { index: 1, track: key("c") },
      ],
    });
    expect((await t.call["music.getPlaylist"]({ id, offset: 0, limit: 100 })).tracks.map((x) => x.track.id)).toEqual(["a"]);
    await expect(t.call["music.playlistRename"]({ id: "gone", name: "X" })).rejects.toThrow("That playlist no longer exists.");
    await t.call["music.playlistDelete"]({ id });
    expect(t.playback.settings().startPlaylist).toBeNull();
  });

  it("puts back a deleted playlist as it was: its id, place and tracks, and starting the stream", async () => {
    const t = await setup();
    const made = [];
    for (const name of ["First", "Mine", "Last"]) made.push((await t.call["music.playlistCreate"]({ name, selection: these("a", "b", "c") })).id);
    const id = made[1]!;
    await t.call["music.setSettings"]({ startWithStream: true, startPlaylist: id });
    t.folder.remove(["b"]); // a track that is not found now is kept too
    await t.call["music.playlistDelete"]({ id });
    await t.call["music.playlistRestore"]({ id });
    expect(t.music.state().playlists.map((p) => p.id)).toEqual(made);
    expect(t.music.state().playlists[1]).toMatchObject({ name: "Mine", tracks: [{ track: { id: "a" } }, { track: { id: "b" } }, { track: { id: "c" } }] });
    expect(t.playback.settings().startPlaylist).toBe(id);
    await expect(t.call["music.playlistRestore"]({ id })).rejects.toThrow("too long ago");

    // Another chosen for the stream meanwhile stays.
    await t.call["music.playlistDelete"]({ id });
    await t.call["music.setSettings"]({ startPlaylist: made[0]! });
    await t.call["music.playlistRestore"]({ id });
    expect(t.playback.settings().startPlaylist).toBe(made[0]);
  });

  it("puts back a track taken out of the queue, where it was and with who asked for it", async () => {
    const t = await setup();
    t.music.addToQueue(t.library.select(these("a")));
    t.music.addToQueue(t.library.select(these("b")), { requestedBy: "Rookwood" });
    t.music.addToQueue(t.library.select(these("c")));
    const gone = t.playback.queue().items[1]!.key;
    await t.call["music.queueRemove"]({ key: gone });
    expect(t.playback.queue().items.map((i) => i.track.id)).toEqual(["a", "c"]);
    await t.call["music.queueRestore"]({ key: gone });
    expect(t.music.state().queue.map((i) => [i.track.id, i.requestedBy])).toEqual([
      ["a", null],
      ["b", "Rookwood"],
      ["c", null],
    ]);
    await expect(t.call["music.queueRestore"]({ key: gone })).rejects.toThrow("too long ago");
  });

  it("goes to a place in the track the streamer had in hand, never in the one after it", async () => {
    const t = await setup();
    await t.call["music.play"]({ selection: these("a") });
    await t.call["music.seek"]({ positionSec: 90, track: key("b") });
    expect(t.playback.state().positionSec).toBeLessThan(1);
    await t.call["music.seek"]({ positionSec: 90, track: key("a") });
    expect(t.playback.state().positionSec).toBe(90);
    await t.call["music.seek"]({ positionSec: 30 });
    expect(t.playback.state().positionSec).toBe(30);
  });

  it("imports an M3U: by path, then by a file name only one file has, and counts the rest", async () => {
    const dir = process.platform === "win32" ? "D:\\Lists" : "/lists";
    const file = `${dir}/cosy.m3u8`;
    const own = process.platform === "win32" ? "D:\\Music\\Cosy\\a.mp3" : "D:\\Music/Cosy/a.mp3";
    const text = `\uFEFF#EXTM3U\r\n#PLAYLIST:Cosy nights\r\n#EXTINF:180,x\r\n${own}\r\n..\\elsewhere/B.MP3\r\nhttps://example.com/x.mp3\r\nnowhere.mp3\r\n`;
    const t = await setup({
      [file]: new TextEncoder().encode(text),
      [`${dir}/none.m3u`]: new TextEncoder().encode("zzz.mp3\nyyy.mp3"),
      [`${dir}/empty.m3u`]: new Uint8Array(),
    });
    const done = await t.call["music.playlistImport"]({ path: file });
    expect(done).toMatchObject({ name: "Cosy nights", notFound: 2, added: 2 });
    expect((await t.call["music.getPlaylist"]({ id: done.id, offset: 0, limit: 10 })).tracks.map((x) => x.track.id)).toEqual(["a", "b"]);
    await expect(t.call["music.playlistImport"]({ path: `${dir}/none.m3u` })).rejects.toThrow(
      "None of the 2 files in that playlist are in your library. Add their folder first",
    );
    await expect(t.call["music.playlistImport"]({ path: `${dir}/empty.m3u` })).rejects.toThrow("There are no tracks in that file.");
    await expect(t.call["music.playlistImport"]({ path: `${dir}/song.txt` })).rejects.toThrow("Choose an M3U or M3U8");
    await expect(t.call["music.playlistImport"]({ path: `${dir}/away.m3u` })).rejects.toThrow("could not be read");
  });

  it("exports an M3U that imports again, leaving out what has no file here", async () => {
    const files: Record<string, Uint8Array> = {};
    const t = await setup(files);
    const { id } = await t.call["music.playlistCreate"]({ name: "Cosy ü", selection: these("a", "b", "c") });
    const file = process.platform === "win32" ? "D:\\Lists\\Cosy.m3u" : "/lists/Cosy.m3u";
    expect(await t.call["music.playlistExport"]({ id, path: file })).toEqual({ written: 2, left: 1 });
    const text = new TextDecoder().decode(files[file]);
    expect(text.split("\r\n").slice(0, 3)).toEqual(["#EXTM3U", "#EXTENC:UTF-8", "#PLAYLIST:Cosy ü"]);
    expect(text).toMatch(/#EXTINF:180,.+\r\nD:\\Music\\Cosy\\a\.mp3\r\n/);
    if (process.platform === "win32") expect(await t.call["music.playlistImport"]({ path: file })).toMatchObject({ name: "Cosy ü", added: 2 });
    await expect(t.call["music.playlistExport"]({ id, path: "/locked.m3u" })).rejects.toThrow("could not be saved there");
    await expect(t.call["music.playlistExport"]({ id, path: "/x.exe" })).rejects.toThrow("Save it as an M3U");
    const only = await t.call["music.playlistCreate"]({ name: "No files", selection: these("b") });
    await expect(t.call["music.playlistExport"]({ id: only.id, path: file })).rejects.toThrow("none of the tracks in this playlist");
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
  it.each(["its folder goes", "they are passed over as failures"])("no longer says so once they are out of the library: %s", async (how) => {
    const t = await setup();
    await t.call["music.control"]({ action: "play" });
    const ids = ["a", "b", "c"];
    if (how === "its folder goes") t.folder.setUnavailable("all", "Its folder can't be reached.");
    else t.local.failResolve("*", "It would not open.");
    await t.call["music.control"]({ action: "next" });
    await until(() => expect(t.playback.state().problem).toBeTruthy());
    expect(t.music.health().state).toBe("degraded");
    t.local.failResolve("*", null);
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
  it("excludes the track that is named, says whether that changed anything, and puts it back", async () => {
    const t = await setup();
    const exclude = (id: string, on = true) => t.call["music.exclude"]({ track: key(id), on });
    await t.call["music.play"]({ selection: these("a", "b", "c") });
    expect(await exclude("a")).toEqual({ changed: true });
    // The second of two quick presses still names the first track.
    expect(await exclude("a")).toEqual({ changed: false });
    await t.settle();
    expect(t.playback.state()).toMatchObject({ status: "playing", track: { id: "b", excluded: false } });
    await exclude("c");
    expect(t.playback.queue().items).toMatchObject([{ track: { id: "c", excluded: true }, skipped: false }]);
    expect(await exclude("a", false)).toEqual({ changed: true });
    expect(t.playback.state().track?.id).toBe("b");
    await expect(exclude("gone")).rejects.toThrow("no longer in your library");
    // Played by hand with repeat one on: it does not say it repeats.
    await t.call["music.setMode"]({ repeat: "one" });
    await t.call["music.play"]({ selection: these("c") });
    expect(t.playback.state().track).toMatchObject({ id: "c", excluded: true });
    expect(t.playback.queue().afterwards).not.toContain("repeats");
  });

  it("a press that can't say which track it saw is refused when the track has only just changed, and by the web player", async () => {
    const t = await setup();
    const excludeCurrent = () => t.playback.excludeCurrent();
    const ids = () => ["a", "b", "c"].filter((id) => t.library.excluded(key(id)));
    expect(excludeCurrent()).toEqual({ why: "Nothing is playing, so there is nothing to exclude." });
    await t.call["music.play"]({ selection: these("a", "b", "c") });
    expect(excludeCurrent()).toMatchObject({ why: expect.stringContaining("only just changed") as string });
    t.pass(60_000);
    expect(excludeCurrent()).toMatchObject({ track: { id: "a" } });
    expect(excludeCurrent()).toMatchObject({ why: expect.stringContaining("only just changed") as string });
    await t.settle();
    expect(excludeCurrent()).toMatchObject({ why: expect.stringContaining("only just changed") as string });
    expect([ids(), t.playback.state().track?.id]).toEqual([["a"], "b"]);
    t.pass(60_000);
    t.music.takeOver({ id: "web", control: () => undefined, state: () => ({ playing: true, title: null, artist: null, name: "Site", label: "stream" }) });
    expect(excludeCurrent()).toMatchObject({ why: expect.stringContaining("web player") as string });
    expect(ids()).toEqual(["a"]);
  });

  it("changes a track that is another one now in what has played and what Undo puts back (FIXB3-2)", async () => {
    const t = await setup();
    const { id } = t.music.createPlaylist("Best", t.library.select(these("a", "b")));
    await t.call["music.queueAdd"]({ selection: these("a"), next: false });
    const [item] = t.playback.queue().items;
    await t.call["music.queueRemove"]({ key: item!.key });
    await t.call["music.playlistDelete"]({ id });
    await t.call["music.play"]({ selection: these("a", "b") });
    await t.call["music.control"]({ action: "next" });
    t.playback.replaceTracks(new Map([["a", "c"]]));
    await t.call["music.playlistRestore"]({ id });
    await t.call["music.queueRestore"]({ key: item!.key });
    expect(t.music.state().playlists[0]!.tracks.map((x) => x.track.id)).toEqual(["c", "b"]);
    expect(t.playback.queue().items[0]!.track.id).toBe("c");
    expect(t.playback.queue().played.map((x) => x.track.id)).toEqual(["c"]);
  });
});

describe("music in rules (S-17), and the setting that moved from Queues", () => {
  const context = (over: Partial<ActionContext> = {}): ActionContext & { notes: string[] } => {
    const notes: string[] = [];
    const event = {
      type: "twitch.reward.redeemed",
      source: "twitch",
      payload: { user: { id: "1", login: "rookwood", displayName: "Rookwood" } },
    } as unknown as StreamEvent;
    return {
      event,
      runId: "run-1",
      test: false,
      runSignal: new AbortController().signal,
      note: (n: string) => void notes.push(n),
      notes,
      ...over,
    } as unknown as ActionContext & { notes: string[] };
  };

  it("lowers and raises the music, and a test run only says what it would do", async () => {
    const t = await setup();
    const { control } = createMusicActions({ music: t.music, library: t.library, playback: t.playback });
    t.music.setVolumeFraction("stream", 0.45);
    const test = context({ test: true });
    await control.run(control.parse({ do: "lower", percent: 20, seconds: 0 }), test);
    expect(test.notes).toEqual(["Test run: would lower the music to 20%."]);
    expect(t.music.state().ducked).toBe(false);

    const stop = new AbortController();
    const real = context({ runSignal: stop.signal });
    await control.run(control.parse({ do: "lower", percent: 20, seconds: 0 }), real);
    expect(t.music.state().ducked).toBe(true);
    await control.run(control.parse({ do: "raise", seconds: 0 }), real);
    expect(real.notes).toEqual(["Music lowered to 20%", "Music raised back to 45%"]);
    expect(t.music.state().ducked).toBe(false);

    // Two rules at once (MUS2-9): one that ends, or is stopped, leaves the other's lowering as it is.
    const level = (): number => Math.round((page.last("volume")?.volume ?? 1) * 100);
    const page = createFakePlaybackClient("obs", "stream");
    t.music.attachClient(page);
    const b = context({ runId: "run-2", runSignal: stop.signal });
    const c = context({ runId: "run-3" });
    await control.run(control.parse({ do: "lower", percent: 10, seconds: 0 }), b);
    await control.run(control.parse({ do: "lower", percent: 5, seconds: 0 }), c);
    const a = context();
    await control.run(control.parse({ do: "lower", percent: 20, seconds: 0 }), a);
    await control.run(control.parse({ do: "raise", seconds: 0 }), a);
    expect(a.notes.at(-1)).toBe("Music stays lowered until another rule has finished with it");
    stop.abort();
    expect([level(), t.music.isLowered()]).toEqual([5, true]);
    await control.run(control.parse({ do: "raise", seconds: 0 }), context({ runId: "run-4" }));
    expect(level()).toBe(45);
    expect(() => control.parse({ do: "lower", percent: 200 })).toThrow("percent must be a whole number");
    expect(() => control.parse({ do: "explode" })).toThrow("do must be");
  });

  it("excludes the track playing and skips, and a test run only says so", async () => {
    const t = await setup();
    const { control } = createMusicActions({ music: t.music, library: t.library, playback: t.playback });
    const step = control.parse({ do: "exclude" });
    await expect(Promise.resolve(control.run(step, context()))).rejects.toThrow("Nothing is playing");
    await t.call["music.play"]({ selection: these("a", "b") });
    t.pass(60_000);
    const test = context({ test: true });
    await control.run(step, test);
    expect([test.notes, t.library.excluded(key("a"))]).toEqual([["Test run: would exclude the track playing and skip to the next."], false]);
    const real = context();
    await control.run(step, real);
    await t.settle();
    expect([real.notes, t.playback.state().track?.id]).toEqual([['"Track a" is excluded'], "b"]);
  });

  it("plays what a viewer asked for with their name on it, and never what viewers must not hear", async () => {
    const t = await setup();
    const { play } = createMusicActions({ music: t.music, library: t.library, playback: t.playback });
    createActionRegistry().register(play);
    const { id } = t.music.createPlaylist("Chill", t.library.all("local"));
    const ctx = context();
    await play.run(play.parse({ track: key("b") }), ctx);
    expect(t.playback.state()).toMatchObject({ track: { id: "b" }, requestedBy: "Rookwood" });
    await play.run(play.parse({ playlist: id, when: "last" }), ctx);
    expect(ctx.notes).toEqual(['Playing "Track b", for Rookwood', 'Added "Chill" at the end of the queue, for Rookwood']);
    expect(t.playback.state().queueCount).toBe(3);

    t.library.setLabel(FOLDER, "listen-only");
    t.live.obsStarted();
    await expect(Promise.resolve(play.run(play.parse({ track: key("a") }), ctx))).rejects.toThrow("can't be asked for while you're live");
    expect(play.problem?.(play.parse({ playlist: "gone" }))).toBe("That playlist no longer exists. Choose another one.");
    expect(play.problem?.(play.parse({ playlist: id }))).toBeNull();
  });

  it("moves Lower the music while an alert plays into the music settings once", async () => {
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
