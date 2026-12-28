/**
 * Player core: parity with V1 (src/music.js) for queue, repeat, shuffle, playlists and
 * failure back-off. Each test names the rows it covers.
 *
 * | Row | V1 behaviour                                                                                   | ShowSteward                                                                                     |
 * |-----|-------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------|
 * | Q1  | Add appends; "play next" puts tracks at the front; the queue holds up to 500                     | Same                                                                                            |
 * | Q2  | Move by position; a move out of range does nothing                                               | Same, naming the entry by key (stable while the queue changes) and the target position          |
 * | Q3  | Remove one; clear empties the queue and forgets the playlist being played                       | Same                                                                                            |
 * | T1  | Play with nothing current starts the queue (or the library); with nothing at all, a plain error  | Same                                                                                            |
 * | T2  | Pause, then play, carries on with the same track from where it was                               | Same                                                                                            |
 * | T3  | Next skips, even with repeat one                                                                 | Same                                                                                            |
 * | T4  | Previous after 4 s (or with no history) restarts the track; otherwise goes back, putting the     | Same                                                                                            |
 * |     | current track at the front of the queue                                                         |                                                                                                 |
 * | R1  | Repeat one: the track plays again from the start without being resolved again                    | Same                                                                                            |
 * | R2  | Repeat all: queue tracks come round again                                                        | Changed: played tracks wait for the next time round (a fair pass) instead of being put back at  |
 * |     |                                                                                                 | a random place, where one could play again before others had played once                        |
 * | E1  | Queue runs out: "folder" carries on through the library; "radio" asks for similar tracks (not    | "folder" is now "library" (any provider's library); "radio" is gone, as it needed Epidemic      |
 * |     | the last 60, at most 10); "stop" stops; with nothing left the music stops, last track on show    | Sound's connection (decision record 50), and a saved "radio" becomes "library"                  |
 * | S1  | Shuffle plays the library in shuffled passes; a new pass never starts with the track just played;| Same; turning shuffle off puts the queue back in its arranged order (V1 left it shuffled)       |
 * |     | turning shuffle on shuffles the queue                                                           |                                                                                                 |
 * | P1  | Playlists: create (default "Playlist N", names up to 80 characters), add skipping duplicates,   | Same                                                                                            |
 * |     | remove, move, rename (empty refused, the playing label follows), delete (playing label cleared) |                                                                                                 |
 * | P2  | Play a playlist: replaces the queue, turns repeat all on, can start at a chosen track; queue a   | Same; with shuffle on, a chosen start track still plays first                                   |
 * |     | playlist appends it; save the queue as a playlist                                               |                                                                                                 |
 * | P3  | A playlist track whose file is missing stays, marked, and is left out when the playlist plays   | Same, for any track whose source is not connected                                               |
 * | F1  | A track that will not load is skipped with a reason                                              | Same; a track picked by hand that will not load leaves the playing track alone                   |
 * | F2  | A play error on an expiring address is resolved again once, then the track is skipped            | Same, carrying on from the same position (V1 restarted the track)                               |
 * | F3  | Failures in a row stop the music at max(3, min(10, tracks)); a track ending resets the count     | One limit for load and play failures (V1 stopped load failures at 5); waits between tries:      |
 * |     |                                                                                                 | none, 1 s, 2 s, 4 s ... so a dead source never spins through the queue                          |
 * | PS1 | Restart: queue (playing queue track at its head), playlists and settings kept; nothing playing  | Changed: the current track and its position are kept too. Still starts paused, as V1            |
 *
 * Client rows (resync, late reports, leader, labels, volumes, ducking) are in clients.unit.test.ts.
 * What music does while live, crossfade and the web player are in live.unit.test.ts.
 */
import { describe, expect, it, vi } from "vitest";
import { createMemoryFileSystem } from "../settings/index.js";
import { musicArea, musicSessionArea } from "./area.js";
import { createFakeProvider, fakeTrack } from "./fakes.js";
import { createHarness, type Harness, type HarnessOptions, type Player } from "./harness.js";
import { MusicError, REASONS as MUSIC_REASONS } from "./player.js";
import { nextPass, seededRandom, shuffled } from "./shuffle.js";

const tracks = (...ids: string[]) => ids.map((id) => fakeTrack(id));
const inOrder = { shuffle: false, afterQueue: "stop" } as const;

describe("music: the buttons while a track is loading", () => {
  it("Pause brings the track up paused, Play undoes that, and Stop keeps it from starting at all", async () => {
    const provider = createFakeProvider();
    const real = provider.resolve.bind(provider);
    let arrive: () => void = () => undefined;
    provider.resolve = async (track) => {
      await new Promise<void>((resolve) => (arrive = resolve));
      return real(track);
    };
    const h = await createHarness({ music: inOrder, provider });
    const load = async (press: () => unknown) => {
      h.music.clearQueue();
      h.music.addToQueue(tracks("a"));
      const started = h.music.play();
      await h.time.settle();
      void press();
      arrive();
      await started;
      await h.time.settle();
      return h.music.state().nowPlaying;
    };
    expect(await load(() => h.music.pause())).toMatchObject({ status: "paused", track: { id: "a" } });
    h.music.stop();
    const both = () => {
      h.music.pause();
      void h.music.play();
    };
    expect(await load(both)).toMatchObject({ status: "playing" });
    h.music.stop();
    expect((await load(() => h.music.stop())).status).toBe("stopped");
    expect(h.queueIds()).toContain("a"); // not lost
  });
});

describe("music: queue and transport (Q1-Q3, T1-T4)", () => {
  it("adds, plays next, moves, removes and clears like V1", async () => {
    const h = await createHarness({ music: inOrder });
    h.music.addToQueue(tracks("a", "b"));
    h.music.addToQueue(tracks("x"), { next: true });
    expect(h.queueIds()).toEqual(["x", "a", "b"]);

    const [x] = h.music.state().queue;
    h.music.moveInQueue(x!.key, 2);
    expect(h.queueIds()).toEqual(["a", "b", "x"]);
    h.music.moveInQueue(x!.key, 9); // out of range: nothing happens
    expect(h.queueIds()).toEqual(["a", "b", "x"]);

    h.music.removeFromQueue(h.music.state().queue[1]!.key);
    expect(h.queueIds()).toEqual(["a", "x"]);
    h.music.addToQueue(Array.from({ length: 600 }, (_, i) => fakeTrack(`bulk${i}`)));
    expect(h.music.state().queue).toHaveLength(500);
    h.music.clearQueue();
    expect(h.queueIds()).toEqual([]);
    expect(h.events.filter((e) => e.type === "queue-changed").length).toBeGreaterThanOrEqual(6);
  });

  it("plays, pauses, resumes, skips and goes back like V1", async () => {
    const h = await createHarness({ music: inOrder });
    await expect(h.music.play()).rejects.toMatchObject({ code: "nothing-to-play", message: MUSIC_REASONS.nothingToPlay });

    const listen = h.attach("listen", "listen");
    h.music.addToQueue(tracks("a", "b", "c"));
    await h.music.play();
    expect(h.nowId()).toBe("a");
    expect(listen.client.last("load")).toMatchObject({ playing: true, positionSec: 0 });

    await h.time.advance(30_000);
    h.music.pause();
    expect(listen.client.last("pause")?.positionSec).toBe(30);
    await h.time.advance(60_000); // paused time does not count
    await h.music.play();
    expect(listen.client.last("play")).toMatchObject({ seq: listen.seq(), positionSec: 30 });
    expect(h.provider.resolved).toEqual(["a"]); // resumed, not reloaded

    await h.music.next();
    expect(h.nowId()).toBe("b");
    // Previous within 4 s goes back, and b returns to the front of the queue.
    await h.time.advance(2_000);
    await h.music.previous();
    expect(h.nowId()).toBe("a");
    expect(h.queueIds()).toEqual(["b", "c"]);
    // Previous after 4 s restarts the track instead.
    await h.time.advance(10_000);
    await h.music.previous();
    expect(h.nowId()).toBe("a");
    expect(listen.client.last("play")?.positionSec).toBe(0);
    expect(h.music.state().nowPlaying).toMatchObject({ status: "playing", positionSec: 0 });

    // Next skips even with repeat one.
    h.music.setRepeat("one");
    await h.music.next();
    expect(h.nowId()).toBe("b");
  });
});

describe("music: repeat, queue end and shuffle (R1, R2, E1, S1)", () => {
  it("repeat one replays without resolving again; repeat all brings the queue round again", async () => {
    const h = await createHarness({ music: { ...inOrder, repeat: "one" } });
    const listen = h.attach("listen", "listen");
    h.music.addToQueue(tracks("a", "b"));
    await h.music.play();
    await h.time.advance(5_000);
    await h.finish(listen);
    expect(h.nowId()).toBe("a");
    expect(listen.client.last("play")?.positionSec).toBe(0);
    expect(h.provider.resolved).toEqual(["a"]);

    h.music.setRepeat("all");
    const heard: string[] = [h.nowId()!];
    for (let i = 0; i < 4; i++) {
      await h.finish(listen);
      heard.push(h.nowId()!);
    }
    expect(heard).toEqual(["a", "b", "a", "b", "a"]);
  });

  it("when the queue runs out: carries on through the library, or stops", async () => {
    const h = await createHarness({ music: { shuffle: false, afterQueue: "library" } });
    h.provider.setLibrary(tracks("l1", "l2"));
    const listen = h.attach("listen", "listen");
    h.music.addToQueue(tracks("q"));
    await h.music.play();
    await h.finish(listen);
    expect(h.nowId()).toBe("l1");
    await h.finish(listen);
    await h.finish(listen);
    expect(h.nowId()).toBe("l1"); // round the library again

    // A value from an older copy, or another program, is refused: "radio" is not offered (decision record 50).
    expect(() => h.music.setAfterQueue("radio" as never)).toThrow("Unknown setting for when the queue runs out.");

    h.music.setAfterQueue("stop");
    await h.finish(listen);
    expect(h.music.state().nowPlaying).toMatchObject({ status: "stopped", track: { id: "l1" } });
    expect(listen.client.last("idle")?.reason).toBe("stopped");
    expect(h.events).toContainEqual({ type: "stopped", reason: null });
  });

  it("shuffles fairly: every track once per pass, no repeat across passes, arranged order restored", async () => {
    // The algorithm itself: a seeded Fisher-Yates permutation; a new pass moves the last track off the front.
    const ids = Array.from({ length: 8 }, (_, i) => `t${i}`);
    const random = seededRandom(1);
    expect(shuffled(ids, random).sort()).toEqual([...ids].sort());
    expect(
      nextPass(
        ["a", "b"],
        () => 0,
        (x) => x === "b",
      ),
    ).toEqual(["a", "b"]); // shuffled to [b, a], b just played

    const h = await createHarness({ music: { shuffle: true, repeat: "all", afterQueue: "stop" }, seed: 3 });
    const listen = h.attach("listen", "listen");
    h.music.setShuffle(false);
    h.music.addToQueue(tracks(...ids));
    h.music.setShuffle(true);
    expect(h.queueIds()).not.toEqual(ids);
    h.music.setShuffle(false);
    expect(h.queueIds()).toEqual(ids); // stable: back to the arranged order
    h.music.setShuffle(true);
    const firstPass = h.queueIds();

    await h.music.play();
    const heard = [h.nowId()!];
    for (let i = 1; i < 24; i++) {
      await h.finish(listen);
      heard.push(h.nowId()!);
    }
    expect(heard.slice(0, 8)).toEqual(firstPass);
    for (let pass = 0; pass < 3; pass++) expect(heard.slice(pass * 8, pass * 8 + 8).sort()).toEqual([...ids].sort());
    for (let i = 1; i < heard.length; i++) expect(heard[i]).not.toBe(heard[i - 1]);
  });
});

describe("music: carrying on through the library (MUS2-1)", () => {
  const library = { shuffle: true, afterQueue: "library" } as const;
  /** Plays `n` tracks to their ends and says what they were. */
  async function hear(h: Harness, player: Player, n: number): Promise<string[]> {
    const heard: string[] = [];
    for (let i = 0; i < n; i++) {
      heard.push(h.nowId()!);
      await h.finish(player);
    }
    return heard;
  }

  it("plays music added after Play said there was none, and mixes music added later into what is left", async () => {
    const h = await createHarness({ music: library });
    const listen = h.attach("listen", "listen");
    await expect(h.music.play()).rejects.toThrow("Nothing to play yet");
    h.provider.setLibrary(tracks("a", "b", "c", "d"));
    h.music.libraryChanged();
    await h.music.play();
    const first = await hear(h, listen, 2);
    h.provider.setLibrary(tracks("a", "b", "c", "d", "e", "f", "g", "h"));
    h.music.libraryChanged();
    const rest = await hear(h, listen, 6);
    expect([...first, ...rest].sort()).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"]); // each once, the new ones too

    // The next time round, with some taken out again half way.
    const half = await hear(h, listen, 4);
    const gone = ["a", "b"];
    h.provider.setLibrary(tracks("c", "d", "e", "f", "g", "h"));
    h.music.libraryChanged();
    const [playing, ...others] = await hear(h, listen, 8 - 4 - gone.filter((id) => !half.includes(id)).length);
    const round = [...half, playing!, ...others].filter((id) => !gone.includes(id) || half.includes(id));
    expect(new Set(round).size).toBe(round.length);
  });

  it("keeps its order when only a label changes, and turns to the library's own order when shuffle goes off", async () => {
    const h = await createHarness({ music: library });
    const listen = h.attach("listen", "listen");
    const ids = Array.from({ length: 12 }, (_, i) => `t${String(i).padStart(2, "0")}`);
    h.provider.setLibrary(tracks(...ids));
    await h.music.play();
    const heard: string[] = [];
    for (let i = 0; i < 12; i++) {
      heard.push(...(await hear(h, listen, 1)));
      h.music.libraryChanged();
    }
    expect(heard.sort()).toEqual(ids); // no song twice before all have played

    h.music.setShuffle(false);
    const at = ids.indexOf(h.nowId()!);
    const after = await hear(h, listen, 12);
    expect(after).toEqual([...ids.slice(at), ...ids.slice(0, at)]);
    h.music.setShuffle(true);
    const mixed = await hear(h, listen, 12);
    expect(mixed).not.toEqual([...ids.slice(at), ...ids.slice(0, at)]);
    expect(mixed.sort()).toEqual(ids);
  });

  it("carries on from a track picked by hand, passing nothing over with shuffle on", async () => {
    const h = await createHarness({ music: { ...library, shuffle: false } });
    const listen = h.attach("listen", "listen");
    h.provider.setLibrary(tracks("a", "b", "c", "d", "e"));
    await h.music.playNow(fakeTrack("c")); // before anything else has played
    expect(await hear(h, listen, 3)).toEqual(["c", "d", "e"]);
    h.music.libraryChanged();
    await h.music.playNow(fakeTrack("d"));
    expect(await hear(h, listen, 2)).toEqual(["d", "e"]);

    const mixed = await createHarness({ music: library });
    const player = mixed.attach("listen", "listen");
    mixed.provider.setLibrary(tracks("a", "b", "c", "d", "e", "f"));
    await mixed.music.play();
    const first = await hear(mixed, player, 1);
    const picked = ["a", "b", "c", "d", "e", "f"].find((id) => id !== first[0] && id !== mixed.nowId())!;
    const second = mixed.nowId()!;
    await mixed.music.playNow(fakeTrack(picked));
    expect([...first, second, ...(await hear(mixed, player, 4))].sort()).toEqual(["a", "b", "c", "d", "e", "f"]);
  });
});

describe("music: tracks that go away and come back (MUS2-4)", () => {
  const ids = ["l1", "l2", "l3"];
  async function carryingOn(music: HarnessOptions["music"] = {}) {
    const h = await createHarness({ music: { shuffle: false, afterQueue: "library", ...music } });
    const listen = h.attach("listen", "listen");
    h.provider.setLibrary(tracks(...ids));
    await h.music.play();
    const all = async (away: boolean): Promise<void> => {
      for (const id of ids) h.provider.setUnavailable(id, away);
      h.music.libraryChanged();
      await h.time.settle();
    };
    return { h, listen, all, status: () => h.music.state().nowPlaying.status };
  }

  it("says why the music stopped, and carries on when they are back", async () => {
    const { h, listen, all, status } = await carryingOn();
    await all(true);
    listen.report("error");
    await h.time.settle();
    expect(status()).toBe("stopped");
    expect(h.music.state().problem).toBe("Nothing in your library can play right now. It is no longer available.");
    expect(h.music.health().state).toBe("degraded");
    h.music.libraryChanged();
    await h.time.settle();
    expect(status()).toBe("stopped");
    await all(false);
    expect(h.music.state()).toMatchObject({ nowPlaying: { status: "playing", track: { id: "l2" } }, problem: null });
    expect(h.music.health().state).toBe("ok");
  });

  it("does not carry on when the streamer pressed something meanwhile, or only other music came", async () => {
    for (const press of ["pause", "stop"] as const) {
      const { h, listen, all, status } = await carryingOn();
      await all(true);
      await h.finish(listen);
      h.provider.setLibrary(tracks(...ids, "new"));
      h.music.libraryChanged();
      await h.time.settle();
      expect(status()).toBe("stopped");
      h.music[press]();
      await all(false);
      expect(h.music.state()).toMatchObject({ nowPlaying: { status: "stopped" }, problem: null });
    }
    // Viewers must not hear what came back.
    const { h, listen, all, status } = await carryingOn();
    h.music.setLive(true);
    await all(true);
    await h.finish(listen);
    for (const id of ids) h.label(id, "listen-only");
    await all(false);
    expect(h.music.state().problem).toBe(MUSIC_REASONS.onlyNotForStream);
    h.music.setLive(false);
    await h.time.settle();
    expect([status(), h.music.state().problem]).toEqual(["stopped", null]);
  });

  it("does not come back by itself, silent, once the stream's end has faded it out (FIXB3-5)", async () => {
    const { h, listen, all, status } = await carryingOn();
    h.music.fadeOutAndPause(3);
    await h.time.advance(1_000);
    await all(true);
    await h.finish(listen);
    await all(false);
    await h.time.advance(5_000);
    expect(status()).toBe("stopped");
    await h.music.play();
    expect([status(), listen.client.last("load")?.volume]).toEqual(["playing", h.music.state().settings.listenVolume]);
  });

  it("carries on with the queue, after several failures in a row too, and leaves the web player the sound", async () => {
    const queued = await carryingOn({ afterQueue: "stop" });
    queued.h.music.stop();
    await queued.h.music.playTracks(tracks("l1", "l2"));
    await queued.all(true);
    await queued.h.finish(queued.listen);
    expect(queued.h.music.state().problem).toBe("Nothing left in the queue can play right now. It is no longer available.");
    await queued.all(false);
    expect(queued.h.nowId()).toBe("l2");
    expect(queued.status()).toBe("playing");

    // The source fails before it says it has gone.
    const failing = await carryingOn();
    failing.h.provider.failResolve("*", "Plex did not answer.");
    await failing.h.finish(failing.listen);
    await failing.h.time.advance(60_000);
    expect(failing.h.music.state().problem).toBe(MUSIC_REASONS.stoppedAfterFailures);
    failing.h.music.libraryChanged();
    await failing.h.time.settle();
    expect(failing.status()).toBe("stopped");
    await failing.all(true);
    failing.h.provider.failResolve("*", null);
    await failing.all(false);
    expect(failing.status()).toBe("playing");

    const { h, listen, all, status } = await carryingOn();
    await all(true);
    await h.finish(listen);
    h.music.takeOver({ id: "web", control: () => undefined, state: () => ({ playing: true, title: null, artist: null, name: "Site", label: "stream" }) });
    await all(false);
    expect(h.music.state().playingFrom).toBe("web");
    h.music.giveBack();
    await h.time.settle();
    expect(status()).toBe("playing");
  });
});

describe("music: volumes", () => {
  it("are heard at once and saved when the slider rests, so the playlists are not written at every step (MUS2-14)", async () => {
    const h = await createHarness({ music: inOrder });
    const obs = h.attach("obs", "stream");
    const saves = vi.spyOn(h.settings, "set");
    const changes: string[] = [];
    h.music.subscribe((_, change) => changes.push(change));
    for (let i = 1; i <= 50; i++) {
      h.music.setVolumeFraction("stream", i / 100);
      await h.time.advance(20);
    }
    h.music.setVolumeFraction("listen", 0.9);
    expect(obs.client.last("volume")?.volume).toBe(0.5);
    expect(h.music.state().settings).toMatchObject({ streamVolume: 0.5, listenVolume: 0.9 });
    expect(new Set(changes)).toEqual(new Set(["now"]));
    expect(saves).not.toHaveBeenCalled();
    await h.time.advance(500);
    expect(saves).toHaveBeenCalledTimes(1);
    expect(h.settings.get(musicArea)).toMatchObject({ streamVolume: 0.5, listenVolume: 0.9 });

    // Kept when something else is saved first, and when ShowSteward closes; not when the settings are replaced.
    h.music.setVolumeFraction("stream", 0.3);
    h.music.setRepeat("all");
    expect(h.settings.get(musicArea)).toMatchObject({ streamVolume: 0.3, repeat: "all" });
    h.music.setVolumeFraction("stream", 0.2);
    await h.settings.set(musicArea, { ...h.settings.get(musicArea), streamVolume: 0.8 });
    await h.time.advance(500);
    expect(h.music.state().settings.streamVolume).toBe(0.8);
    h.music.setVolumeFraction("stream", 0.1);
    const again = await h.restart();
    expect(again.music.state().settings.streamVolume).toBe(0.1);
  });
});

describe("music: playlists (P1-P3)", () => {
  it("creates, edits, renames and deletes playlists like V1", async () => {
    const h = await createHarness({ music: inOrder });
    const first = h.music.createPlaylist("  ", tracks("a", "b", "a"));
    expect(first.added).toBe(2);
    const { id } = h.music.createPlaylist("x".repeat(200));
    const names = () => h.music.state().playlists.map((p) => p.name);
    expect(names()).toEqual(["Playlist 1", "x".repeat(80)]);

    expect(h.music.addToPlaylist(id, tracks("c", "d", "c"))).toBe(2);
    expect(h.music.addToPlaylist(id, tracks("c"))).toBe(0);
    h.music.movePlaylistTrack(id, 0, 1);
    h.music.removeFromPlaylist(id, 9); // out of range: nothing happens
    const ids = () => h.music.state().playlists[1]!.tracks.map((t) => t.track.id);
    expect(ids()).toEqual(["d", "c"]);
    h.music.removeFromPlaylist(id, 0);
    expect(ids()).toEqual(["c"]);

    expect(() => h.music.renamePlaylist(id, " ")).toThrow("Give the playlist a name.");
    expect(() => h.music.renamePlaylist("gone", "New")).toThrow(MusicError);
    await h.music.playPlaylist(first.id);
    h.music.renamePlaylist(first.id, "Chill");
    expect(h.music.state().playlist).toEqual({ id: first.id, name: "Chill" });
    h.music.deletePlaylist(first.id);
    expect(h.music.state().playlist).toBeNull();
    expect(names()).toEqual(["x".repeat(80)]);
  });

  it("plays, queues and saves playlists, leaving out tracks that are not available", async () => {
    const h = await createHarness({ music: inOrder });
    const otherSource = fakeTrack("p", { provider: "plex" }); // no such provider connected
    const { id } = h.music.createPlaylist("Set", [...tracks("a", "b", "c"), otherSource]);
    h.provider.setUnavailable("b", true);
    expect(h.music.state().playlists[0]!.tracks.map((t) => t.available)).toEqual([true, false, true, false]);

    await h.music.playPlaylist(id, { startIndex: 2 });
    expect(h.nowId()).toBe("c");
    expect(h.queueIds()).toEqual(["a"]);
    expect(h.music.state().settings.repeat).toBe("all");
    expect(h.music.state().playlist?.name).toBe("Set");

    h.music.queuePlaylist(id);
    expect(h.queueIds()).toEqual(["a", "a", "c"]);
    const saved = h.music.saveQueueAsPlaylist("From queue");
    expect(
      h.music
        .state()
        .playlists.find((p) => p.id === saved.id)!
        .tracks.map((t) => t.track.id),
    ).toEqual(["c", "a"]);

    h.music.clearQueue();
    expect(h.music.state().playlist).toBeNull();
    h.provider.setUnavailable("a", true);
    h.provider.setUnavailable("c", true);
    await expect(h.music.playPlaylist(id)).rejects.toMatchObject({ code: "empty-playlist" });
  });
});

describe("music: failure back-off (F1-F3)", () => {
  it("skips a track that will not load with a plain reason, and leaves a playing track alone", async () => {
    const h = await createHarness({ music: inOrder });
    h.attach("listen", "listen");
    h.provider.failResolve("bad", "The file could not be opened.");
    h.music.addToQueue(tracks("bad", "good"));
    await h.music.play();
    expect(h.nowId()).toBe("good");
    expect(h.events).toContainEqual({ type: "track-failed", track: fakeTrack("bad"), reason: '"Track bad" was skipped. The file could not be opened.' });

    await h.music.playNow(fakeTrack("bad"));
    expect(h.music.state().nowPlaying).toMatchObject({ status: "playing", track: { id: "good" } });
  });

  it("resolves an expired address again once, at the same position, then skips", async () => {
    const h = await createHarness({ music: inOrder, expiresInMs: 60 * 60 * 1000 });
    const listen = h.attach("listen", "listen");
    h.music.addToQueue(tracks("a", "b"));
    await h.music.play();
    await h.time.advance(40_000);
    listen.report("error");
    await h.time.settle();
    expect(h.provider.resolved).toEqual(["a", "a"]);
    expect(listen.client.last("load")).toMatchObject({ positionSec: 40, playing: true });

    listen.report("error"); // the fresh address fails too: skip
    await h.time.settle();
    expect(h.nowId()).toBe("b");
    expect(h.events.filter((e) => e.type === "track-failed")).toHaveLength(1);
  });

  it("backs off between failures and stops instead of spinning through the queue", async () => {
    const h = await createHarness({ music: { ...inOrder, repeat: "all" } });
    h.attach("listen", "listen");
    h.provider.failResolve("*", "The music source is offline.");
    h.music.addToQueue(tracks("a", "b", "c", "d", "e"));
    await h.music.play();
    // The first failure moves straight on; the second waits a second.
    expect(h.provider.resolved).toEqual(["a", "b"]);
    expect(h.music.state().nowPlaying.status).toBe("loading");
    await h.time.advance(999);
    expect(h.provider.resolved).toHaveLength(2);
    await h.time.advance(1);
    expect(h.provider.resolved).toHaveLength(3);
    // Pressing play during a wait tries the next track at once, counting afresh.
    await h.music.play();
    expect(h.provider.resolved).toEqual(["a", "b", "c", "d", "e"]);
    await h.time.advance(1_000 + 2_000 + 4_000 + 60_000);
    // Five tracks to try: stops after five failures in a row, though repeat all would go round for ever.
    expect(h.provider.resolved).toEqual(["a", "b", "c", "d", "e", "a", "b", "c"]);
    expect(h.music.state()).toMatchObject({ nowPlaying: { status: "idle" }, problem: MUSIC_REASONS.stoppedAfterFailures });
    expect(h.music.health().state).toBe("degraded");

    // Play clears it and tries again; a track ending resets the count.
    h.provider.failResolve("*", null);
    await h.music.play();
    expect(h.music.state()).toMatchObject({ nowPlaying: { status: "playing" }, problem: null });
  });
});

describe("music: persistence (PS1)", () => {
  it("keeps the queue, playlists, settings, current track and position over a restart, paused", async () => {
    const h = await createHarness({ music: { ...inOrder, repeat: "all" } });
    const listen = h.attach("listen", "listen");
    h.music.addToQueue(tracks("a", "b", "c"));
    h.music.createPlaylist("Keep", tracks("x"));
    h.music.setVolumeFraction("listen", 0.2);
    await h.music.play();
    await h.finish(listen); // a is played this time round
    await h.time.advance(42_000);

    const after = await h.restart();
    const s = after.music.state();
    expect(s.nowPlaying).toMatchObject({ status: "stopped", track: { id: "b" }, positionSec: 42 });
    expect(after.queueIds()).toEqual(["c"]);
    expect(s.played.map((p) => p.track.id)).toEqual(["a"]);
    expect(s.playlists.map((p) => p.name)).toEqual(["Keep"]);
    expect(s.settings).toMatchObject({ listenVolume: 0.2, repeat: "all", shuffle: false });

    const listenAgain = after.attach("listen", "listen");
    expect(listenAgain.client.last("idle")?.reason).toBe("stopped"); // nothing plays until asked
    await after.music.play();
    expect(listenAgain.client.last("load")).toMatchObject({ positionSec: 42, playing: true, volume: 0.2 });
    // Saved files never hold a playable address.
    expect([...after.fs.files.values()].join("\n")).not.toContain("fake://");
  });
});

describe("music: between two tracks (FIXB3-3)", () => {
  it.each(["pause", "stop", "take over", "fade"] as const)("%s silences what is still heard while the next one loads", async (how) => {
    const provider = createFakeProvider();
    const real = provider.resolve.bind(provider);
    const h = await createHarness({ music: inOrder, provider });
    const page = h.attach("obs", "stream");
    h.music.addToQueue(tracks("a", "b"));
    await h.music.play();
    let arrive: () => void = () => undefined;
    provider.resolve = async (track) => {
      await new Promise<void>((resolve) => (arrive = resolve));
      return real(track);
    };
    void h.music.next();
    await h.time.settle();
    page.client.clear();
    if (how === "take over")
      h.music.takeOver({ id: "web", control: () => undefined, state: () => ({ playing: true, title: null, artist: null, name: "Site", label: "stream" }) });
    else if (how === "fade") h.music.fadeOutAndPause(1);
    else h.music[how]();
    await h.time.advance(1_500);
    expect(page.client.last("idle")).toMatchObject({ reason: how === "stop" ? "stopped" : "loading" });
    arrive();
    await h.time.settle();
    if (how !== "take over") expect(h.music.state().nowPlaying.status).not.toBe("playing");
    expect(page.client.last("load")?.playing ?? false).toBe(false);
  });
});

describe("music: excluded tracks (S-M18)", () => {
  const status = (h: Harness) => h.music.state().nowPlaying.status;

  it("are passed over in the queue, the library, every time round and before a crossfade, live or not", async () => {
    const h = await createHarness({ music: { ...inOrder, repeat: "all" } });
    const listen = h.attach("listen", "listen");
    await h.exclude(["b", "l1"]);
    h.music.addToQueue(tracks("a", "b", "c"));
    await h.music.play();
    const heard = [h.nowId()];
    for (let i = 0; i < 3; i += 1) {
      await h.finish(listen);
      heard.push(h.nowId());
    }
    expect(heard).toEqual(["a", "c", "a", "c"]);
    expect(h.music.state().queue.map((q) => [q.track.id, q.available, q.skipped])).toContainEqual(["b", true, false]);
    expect(h.events.filter((e) => e.type === "track-passed")).toEqual([]);

    h.music.setRepeat("off");
    h.music.clearQueue();
    h.provider.setLibrary(tracks("l1", "l2"));
    h.music.libraryChanged();
    h.music.setLive(true);
    h.music.setAfterQueue("library");
    await h.finish(listen);
    expect(h.nowId()).toBe("l2");

    // Nothing to fade into: the track ends on its own.
    const alone = await createHarness({ music: { ...inOrder, crossfadeSec: 5, repeat: "all" } });
    const page = alone.attach("listen", "listen");
    await alone.exclude("b");
    await alone.music.playNow(fakeTrack("a"));
    alone.music.addToQueue(tracks("b"));
    page.client.clear();
    await alone.time.advance(179_000);
    expect([alone.nowId(), status(alone)]).toEqual(["a", "playing"]);
    expect(page.client.last("load")).toBeUndefined();
  });

  it("goes on only from the track that was named, playing or paused as it was, and Undo does not come back to it", async () => {
    const h = await createHarness({ music: inOrder });
    h.attach("listen", "listen");
    h.music.addToQueue(tracks("a", "b", "c", "d"));
    await h.music.play();
    // Twice at once, for the same track.
    void h.exclude("a");
    await h.exclude("a");
    expect([h.nowId(), status(h), h.queueIds()]).toEqual(["b", "playing", ["c", "d"]]);
    await h.exclude("a", false);
    expect(h.nowId()).toBe("b");
    // One that is not playing.
    await h.exclude("c");
    expect(h.nowId()).toBe("b");
    h.music.pause();
    await h.exclude("b");
    expect([h.nowId(), status(h)]).toEqual(["d", "paused"]);
    h.music.stop();
    await h.exclude("d");
    expect([h.nowId(), status(h)]).toEqual(["d", "stopped"]);
    await h.music.play();
    expect(h.music.state()).toMatchObject({ nowPlaying: { status: "stopped" }, problem: MUSIC_REASONS.onlyExcluded });
  });

  it("is passed over too when it was excluded while it was on its way", async () => {
    const provider = createFakeProvider();
    const real = provider.resolve.bind(provider);
    const h = await createHarness({ music: inOrder, provider });
    const listen = h.attach("listen", "listen");
    h.music.addToQueue(tracks("a", "b", "c"));
    await h.music.play();
    let arrive: () => void = () => undefined;
    const slow = async (track: ReturnType<typeof fakeTrack>) => {
      await new Promise<void>((resolve) => (arrive = resolve));
      return real(track);
    };
    provider.resolve = slow;
    const next = h.music.next();
    await h.time.settle();
    await h.exclude("b");
    provider.resolve = real;
    arrive();
    await next;
    expect([h.nowId(), status(h)]).toEqual(["c", "playing"]);

    // Another was picked and is on its way: the excluded one is silent at once, and the pick plays.
    provider.resolve = slow;
    const picked = h.music.playNow(fakeTrack("z"));
    await h.time.settle();
    listen.client.clear();
    await h.exclude("c");
    expect(listen.client.last("idle")?.reason).toBe("loading");
    arrive();
    await picked;
    expect([h.nowId(), status(h)]).toEqual(["z", "playing"]);
  });

  it("plays once when picked by hand, and repeat one and Previous do not bring it back", async () => {
    const h = await createHarness({ music: { ...inOrder, repeat: "one" } });
    const listen = h.attach("listen", "listen");
    await h.exclude(["x", "y"]);
    h.music.addToQueue(tracks("a", "b"));
    expect(await h.music.playNow(fakeTrack("x"))).toBeNull();
    expect(h.nowId()).toBe("x");
    h.music.pause();
    await h.music.play();
    expect([h.nowId(), status(h)]).toEqual(["x", "playing"]);
    await h.finish(listen);
    expect(h.nowId()).toBe("a");
    await h.finish(listen);
    expect(h.nowId()).toBe("a");
    h.music.setRepeat("off");
    await h.music.previous();
    expect(h.nowId()).toBe("a");
    // Chosen on an album: it plays, and the others that are excluded do not.
    await h.music.playTracks(tracks("a", "x", "y", "b"), { startIndex: 1 });
    expect(h.nowId()).toBe("x");
    await h.finish(listen);
    expect(h.nowId()).toBe("b");
  });

  it("refuses music that is all excluded, in plain words, and leaves what plays alone", async () => {
    const h = await createHarness({ music: inOrder });
    await h.exclude(["x", "y"]);
    h.label("q", "listen-only");
    await h.music.playNow(fakeTrack("a"));
    await expect(h.music.playTracks(tracks("x", "y"))).rejects.toThrow(MUSIC_REASONS.allExcluded);
    const { id } = h.music.createPlaylist("Old", tracks("x", "y"));
    await expect(h.music.playPlaylist(id)).rejects.toThrow(MUSIC_REASONS.allExcluded);
    await expect(h.music.playNow(fakeTrack("x"), { auto: true })).rejects.toThrow('"Track x" is excluded, so it can\'t be asked for.');
    expect(() => h.music.addToQueue(tracks("x", "y"), { requestedBy: "Rook" })).toThrow("All of that music is excluded");
    expect([h.nowId(), h.music.state().settings.repeat]).toEqual(["a", "off"]);
    // With some that only the streamer may hear: those play, as a whole selection of them does.
    h.music.setLive(true);
    await h.music.playTracks(tracks("x", "q"));
    expect(h.nowId()).toBe("q");
  });

  it("says why the music stopped, whatever it is, until something can play again", async () => {
    const h = await createHarness({ music: { ...inOrder, afterQueue: "library" } });
    const problem = () => h.music.state().problem;
    h.attach("listen", "listen");
    h.provider.setLibrary(tracks("a", "b"));
    await h.music.play();
    await h.exclude("b");
    await h.exclude("a");
    expect([status(h), problem(), h.music.health().state]).toEqual(["stopped", MUSIC_REASONS.onlyExcluded, "ok"]);
    h.music.setLive(true);
    expect(problem()).toBe(MUSIC_REASONS.onlyExcluded);
    h.label("a", "listen-only");
    await h.exclude("a", false);
    expect(problem()).toBe(MUSIC_REASONS.onlyHeldOrExcluded);
    h.music.setLive(false);
    expect([status(h), problem()]).toEqual(["stopped", null]);
    await h.music.play();
    expect(h.nowId()).toBe("a");
  });

  it("is started neither with the stream nor again after a restart", async () => {
    const h = await createHarness({ music: inOrder });
    h.attach("listen", "listen");
    await h.exclude("x");
    await h.music.playNow(fakeTrack("x"));
    h.music.addToQueue(tracks("a"));
    h.music.pause();
    await h.music.play({ auto: true });
    expect(h.nowId()).toBe("a");
    await h.music.playNow(fakeTrack("x"));
    h.music.addToQueue(tracks("b"));
    const after = await h.restart();
    await after.music.play();
    expect(after.nowId()).toBe("b");
  });
});

describe("music: a track that is another one now (FIXB3-2)", () => {
  it("changes in every playlist, the queue and what is playing, and is in a playlist once", async () => {
    const h = await createHarness({ music: { ...inOrder, repeat: "all" } });
    const listen = h.attach("listen", "listen");
    h.music.createPlaylist("One", tracks("a", "old", "b"));
    h.music.createPlaylist("Both", tracks("new", "a", "old"));
    h.music.addToQueue(tracks("old", "a", "old"));
    await h.music.play();
    await h.finish(listen);
    h.music.replaceTracks(new Map([["fake\u0000old", fakeTrack("new")]]));
    const s = h.music.state();
    expect(s.playlists.map((p) => p.tracks.map((t) => t.track.id))).toEqual([
      ["a", "new", "b"],
      ["new", "a"],
    ]);
    expect([h.nowId(), h.queueIds(), s.played.map((p) => p.track.id)]).toEqual(["a", ["new"], ["new"]]);
    expect((await h.restart()).queueIds()).toEqual(["new"]);
  });
});

describe('music: a saved "radio" (decision record 50)', () => {
  it("is read as carrying on through the library, in the settings and in where the music was", async () => {
    // As an older copy saved them: version 1, with radio chosen and a track radio had picked playing.
    const doc = (data: unknown): string => `${JSON.stringify({ schemaVersion: 1, data })}\n`;
    const fs = createMemoryFileSystem({
      "/data/settings/music.json": doc({ afterQueue: "radio", shuffle: false, repeat: "all" }),
      "/data/settings/music-session.json": doc({
        queue: [],
        played: [],
        current: { entry: { key: "k1", order: 0, track: fakeTrack("r1") }, origin: "radio", positionSec: 12 },
        playlist: null,
        from: null,
      }),
    });
    const h = await createHarness({ fs });
    expect(h.settings.get(musicArea)).toMatchObject({ afterQueue: "library", shuffle: false, repeat: "all" });
    expect(h.settings.get(musicSessionArea).current).toMatchObject({ origin: "library", positionSec: 12, entry: { track: { id: "r1" } } });
    expect(h.music.state().settings.afterQueue).toBe("library");
  });
});
