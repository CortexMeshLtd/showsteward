/**
 * The player: what only code can say. Everything a streamer sees of it (the queue, Repeat, Shuffle, playlists, excluded
 * tracks, tracks that won't play) is in tests/features/music.
 */
import { describe, expect, it, vi } from "vitest";
import { musicArea } from "./area.js";
import { createFakeProvider, fakeTrack } from "./fakes.js";
import { createHarness, type Harness, type HarnessOptions, type Player } from "./harness.js";
import { REASONS as MUSIC_REASONS } from "./player.js";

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

describe("music: the track that is playing", () => {
  it("plays on when another that is picked won't load", async () => {
    const h = await createHarness({ music: inOrder });
    h.attach("listen", "listen");
    h.provider.failResolve("bad", "The file could not be opened.");
    h.music.addToQueue(tracks("good", "next"));
    await h.music.play();
    await h.music.playNow(fakeTrack("bad"));
    expect(h.music.state().nowPlaying).toMatchObject({ status: "playing", track: { id: "good" } });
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

  it("never begins with the track the queue ended with, unless there is no other", async () => {
    for (const [others, next] of [
      [["b"], "b"],
      [[], "a"],
    ] as const) {
      for (let seed = 0; seed < 8; seed++) {
        const h = await createHarness({ music: library, seed });
        h.provider.setLibrary(tracks("a", ...others));
        h.music.libraryChanged();
        const listen = h.attach("listen", "listen");
        h.music.addToQueue(tracks("a"));
        await h.music.play();
        expect(await hear(h, listen, 2)).toEqual(["a", next]);
      }
    }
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

describe("music: failure back-off (F1-F3)", () => {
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

  it.each([
    { queued: 12, library: 0, tried: 10 },
    // The library is there to try once the queue has run out.
    { queued: 3, library: 2, tried: 5 },
  ])("tries each of $queued in the queue and $library in the library once, up to ten, before it stops", async ({ queued, library, tried }) => {
    const h = await createHarness({ music: { ...inOrder, afterQueue: library > 0 ? "library" : "stop" } });
    h.attach("listen", "listen");
    h.provider.failResolve("*", "The music source is offline.");
    const ids = (name: string, count: number) => Array.from({ length: count }, (_, i) => `${name}${i + 1}`);
    h.provider.setLibrary(tracks(...ids("lib", library)));
    h.music.addToQueue(tracks(...ids("q", queued)));
    await h.music.play();
    await h.time.advance(10 * 30_000);
    expect(h.provider.resolved).toEqual([...ids("q", queued), ...ids("lib", library)].slice(0, tried));
    expect(h.music.state()).toMatchObject({ nowPlaying: { status: "idle" }, problem: MUSIC_REASONS.stoppedAfterFailures });
  });

  const ALONE = MUSIC_REASONS.stoppedAfterFailure;
  const SEVERAL = MUSIC_REASONS.stoppedAfterFailures;
  it.each([
    { what: "one labelled for me only", queue: "a b c", held: "x", tried: "a b c", says: SEVERAL },
    { what: "one excluded and Repeat all", queue: "a b c", excluded: "x", repeat: "all", tried: "a b c", says: SEVERAL },
    { what: "one in all and Repeat all", queue: "a", repeat: "all", tried: "a", says: ALONE },
    { what: "the same one twice, and Repeat all", queue: "a a b", repeat: "all", tried: "a b", says: SEVERAL },
    { what: "a library that has them too", queue: "a b c d", library: "a b c d e f", tried: "a b c d e f", says: SEVERAL },
    { what: "Repeat all, which never goes on to the library", queue: "a b c", library: "good", repeat: "all", tried: "a b c", says: SEVERAL },
  ] as const)("tries each broken track once, and says that is why the music stopped: $what", async (row) => {
    const { queue, tried, says, ...more } = { held: "", excluded: "", library: "", repeat: "off" as const, ...row };
    const ids = (words: string) => words.split(" ").filter(Boolean);
    const h = await createHarness({ music: { ...inOrder, repeat: more.repeat, afterQueue: more.library ? "library" : "stop" } });
    h.attach("listen", "listen");
    for (const id of ["a", "b", "c", "d", "e", "f"]) h.provider.failResolve(id, "The file could not be opened.");
    h.provider.setLibrary(tracks(...ids(more.library)));
    h.music.setLive(true);
    h.music.addToQueue(tracks(...ids(queue), ...ids(more.held), ...ids(more.excluded)));
    for (const id of ids(more.held)) h.label(id, "listen-only");
    await h.exclude(ids(more.excluded));
    await h.music.play();
    await h.time.advance(20 * 30_000);
    expect(h.provider.resolved).toEqual(ids(tried));
    expect(h.music.state()).toMatchObject({ nowPlaying: { status: "idle" }, problem: says });
    expect(h.music.health()).toEqual({ state: "degraded", reason: says });
  });

  it("says it when the one playing goes away and only music labelled for me is left", async () => {
    const h = await createHarness({ music: inOrder });
    const listen = h.attach("listen", "listen");
    h.provider.setLibrary(tracks("a", "x"));
    h.label("x", "listen-only");
    h.music.setLive(true);
    h.music.addToQueue(tracks("a", "x"));
    await h.music.play();
    h.provider.setUnavailable("a", true);
    listen.report("error");
    await h.time.settle();
    expect(h.music.state().problem).toBe("Nothing left in the queue can play right now. It is no longer available.");
    expect(h.music.health().state).toBe("degraded");
  });

  it("carries on when either comes back: the source that failed, or a track that had gone", async () => {
    const stopped = async () => {
      const h = await createHarness({ music: { ...inOrder, repeat: "all" } });
      h.attach("listen", "listen");
      h.provider.setLibrary(tracks("a", "b", "c", "x"));
      for (const id of ["a", "b", "c"]) h.provider.failResolve(id, "Plex did not answer.");
      h.provider.setUnavailable("x", true);
      h.music.addToQueue(tracks("a", "b", "c", "x"));
      await h.music.play();
      await h.time.advance(5 * 30_000);
      const change = async (id: string, away: boolean) => {
        h.provider.setUnavailable(id, away);
        h.music.libraryChanged();
        await h.time.settle();
      };
      // Something else about the library: nothing is tried again for that.
      h.music.libraryChanged();
      await h.time.settle();
      expect([h.music.state().nowPlaying.status, h.provider.resolved]).toEqual(["idle", ["a", "b", "c"]]);
      return { h, change };
    };
    const track = await stopped();
    await track.change("x", false);
    await track.h.time.advance(5 * 30_000);
    expect(track.h.music.state()).toMatchObject({ nowPlaying: { status: "playing", track: { id: "x" } }, problem: null });

    const source = await stopped();
    for (const id of ["a", "b", "c"]) await source.change(id, true);
    source.h.provider.failResolve("b", null);
    expect(source.h.music.state().problem).toBe(SEVERAL);
    await source.change("b", false);
    expect(source.h.music.state()).toMatchObject({ nowPlaying: { status: "playing", track: { id: "b" } }, problem: null });
  });
});

describe("music: persistence (PS1)", () => {
  it("never saves an address a track plays from: a Plex one has the sign-in in it", async () => {
    const h = await createHarness({ music: inOrder });
    h.attach("listen", "listen");
    h.music.addToQueue(tracks("a", "b"));
    await h.music.play();
    await h.time.advance(42_000);
    const after = await h.restart();
    expect(after.music.state().nowPlaying).toMatchObject({ track: { id: "a" }, positionSec: 42 });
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

  it("is the one that plays when it is picked in a list, and doesn't begin again by itself with the stream or after a restart", async () => {
    const h = await createHarness({ music: inOrder });
    h.attach("listen", "listen");
    await h.exclude("x");
    await h.music.playTracks(tracks("x", "b"), { startIndex: 0 });
    expect(h.nowId()).toBe("x");
    h.music.pause();
    await h.music.play({ auto: true });
    expect(h.nowId()).toBe("b");
    await h.music.playNow(fakeTrack("x"));
    h.music.addToQueue(tracks("c"));
    const after = await h.restart();
    await after.music.play();
    expect(after.nowId()).toBe("c");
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
});

describe("music: a track that is another one now (FIXB3-2)", () => {
  it("begins a playlist at the track that was picked, though one before it can't play now", async () => {
    const h = await createHarness({ music: inOrder });
    const { id } = h.music.createPlaylist("Set", tracks("a", "b", "c"));
    h.provider.setUnavailable("a", true);
    await h.music.playPlaylist(id, { startIndex: 1 });
    expect(h.nowId()).toBe("b");
  });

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
