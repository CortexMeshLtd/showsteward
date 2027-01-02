/** Short tracks one after another, and what comes back with the stream. The rest of music while live is in tests/features/music. */
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { fakeTrack } from "./fakes.js";
import { createHarness, type Harness } from "./harness.js";
import { createMusicLive, END_FADE_SEC, musicHistoryArea, OBS_LOST_MS, type MusicLive } from "./live.js";
import type { MusicControl, OutsidePlayer, OutsideState } from "./types.js";

const tracks = (...ids: string[]) => ids.map((id) => fakeTrack(id));
const inOrder = { shuffle: false, afterQueue: "stop" } as const;

describe("music: short tracks with no crossfade", () => {
  /**
   * The music page as engine.ts plays: a track that follows waits for the one before it to end, and one replaced before
   * it began is let go unheard. `silent`: it never says "started".
   */
  function page(h: Awaited<ReturnType<typeof createHarness>>, silent = false) {
    const heard: string[] = [];
    type Deck = { seq: number; title: string; ms: number; sounding: boolean };
    let current: Deck | null = null;
    let before: Deck | null = null;
    let connection: ReturnType<typeof h.music.attachClient> | null = null;
    const start = (d: Deck): void => {
      d.sounding = true;
      if (!silent) connection?.report({ type: "started", seq: d.seq, positionSec: 0 });
      h.time.schedule(() => {
        if (!d.sounding) return;
        d.sounding = false;
        heard.push(d.title);
        if (d === current) return connection?.report({ type: "ended", seq: d.seq });
        if (d === before) before = null;
        if (current && !current.sounding) start(current);
      }, d.ms);
    };
    connection = h.music.attachClient({
      id: "page",
      kind: "stream",
      send(c) {
        if (c.type === "pause") {
          // Paused in the gap: the one before it stops, and Play starts the new one.
          if (before) before.sounding = false;
          before = null;
        }
        if (c.type === "play" && current && !current.sounding) start(current);
        if (c.type !== "load" || c.seq === current?.seq) return;
        if (current?.sounding) before = current;
        current = { seq: c.seq, title: c.track.title, ms: c.track.durationSec * 1000, sounding: false };
        const d = current;
        if (!before?.sounding) h.time.schedule(() => void (d === current && !d.sounding && start(d)), 0);
      },
    });
    return heard;
  }
  const list = (ms: number) => [fakeTrack("a", { durationMs: 10_000 }), fakeTrack("b", { durationMs: ms }), fakeTrack("c", { durationMs: ms }), fakeTrack("d")];

  it.each([
    [1_000, false],
    [2_000, true],
  ])("plays a %i ms track whole after another (a page that never says started: %s)", async (ms, silent) => {
    // The bug this catches: the wait for the next track was counted from when this one was sent, not from when it began.
    const h = await createHarness({ music: { ...inOrder, crossfadeSec: 0 } });
    h.music.addToQueue(list(ms));
    const heard = page(h, silent);
    await h.music.play();
    await h.time.advance(10_000 + 2 * ms + 500);
    expect(heard).toEqual(["Track a", "Track b", "Track c"]);
    expect(h.nowId()).toBe("d");
  });

  it("paused before a short track has begun, plays it whole on Play; skipped, goes on to the next at once", async () => {
    const h = await createHarness({ music: { ...inOrder, crossfadeSec: 0 } });
    h.music.addToQueue(list(2_000));
    const heard = page(h);
    await h.music.play();
    await h.time.advance(9_000);
    expect(h.nowId()).toBe("b");
    h.music.pause();
    await h.time.advance(60_000);
    expect(h.nowId()).toBe("b");
    await h.music.play();
    await h.time.advance(2_100);
    expect(heard).toEqual(["Track b"]);
    expect(h.nowId()).toBe("c");
    await h.music.next();
    expect(h.nowId()).toBe("d");
  });
});

describe("music: lowered by a rule", () => {
  it("is as low for viewers as any rule still wants it, never lower for me, and a rule that raises it without a name ends them all (MUS2-9)", async () => {
    const h = await createHarness({ music: inOrder });
    const obs = h.attach("obs", "stream");
    const listen = h.attach("listen", "listen");
    const level = (): number => Math.round(obs.client.last("volume")!.volume * 100);
    h.music.setVolumeFraction("stream", 0.5);
    h.music.lowerStream(0.05, 0, "a");
    h.music.lowerStream(0.2, 0, "a");
    expect(level()).toBe(5);
    h.music.lowerStream(0.1, 0, "b");
    h.music.raiseStream(0);
    expect(level()).toBe(50);
    h.music.lowerStream(0.1, 0, "a");
    h.music.setVolumeFraction("stream", 0.6);
    expect([level(), h.music.isLowered()]).toEqual([60, false]);
    expect(listen.client.last("volume")).toBeUndefined();
  });
});

describe("music: the web player has the sound", () => {
  it("gives it back to a queue that was playing, which stays quiet when I paused the site myself meanwhile", async () => {
    const h = await createHarness({ music: inOrder });
    h.attach("listen", "listen");
    h.music.addToQueue(tracks("a"));
    await h.music.play();
    const state: OutsideState = { playing: true, title: null, artist: null, name: "Epidemic Sound", label: "stream" };
    const site: OutsidePlayer = { id: "web", control: () => undefined, state: () => state };
    const after = async (): Promise<string> => {
      h.music.giveBack();
      await h.time.settle();
      return h.music.state().nowPlaying.status;
    };
    h.music.takeOver(site);
    expect(await after()).toBe("playing");
    h.music.takeOver(site);
    await h.music.toggle();
    expect(await after()).toBe("paused");
  });
});

describe("music: when the stream starts and ends", () => {
  interface Rig {
    h: Harness;
    live: MusicLive;
    plays: string[];
    settle: () => Promise<void>;
  }
  async function rig(music: Parameters<typeof createHarness>[0] = {}): Promise<Rig> {
    const h = await createHarness(music);
    const history = createSettings({ root: "/h", clock: h.time.clock, logger: silentLogger, areas: [musicHistoryArea], fs: createMemoryFileSystem() });
    await history.open();
    const plays: string[] = [];
    const live = createMusicLive({
      settings: history,
      music: h.music,
      playPlaylist: (id, options) => h.music.playPlaylist(id, options),
      played: (t) => plays.push(t.id),
      clock: h.time.clock,
      logger: silentLogger,
      schedule: h.time.schedule,
    });
    live.start();
    return { h, live, plays, settle: () => h.time.settle() };
  }

  it("says why it could not start, until music plays", async () => {
    const { h, live, settle } = await rig({ music: { ...inOrder, startWithStream: true } });
    live.obsStarted();
    await settle();
    expect(live.problem()).toBe("The music could not start with your stream. Nothing to play yet. Add some music to the queue first.");
    h.music.addToQueue(tracks("a"));
    await h.music.play();
    expect(live.problem()).toBeNull();
  });

  it("ends with OBS, though Twitch still says live for a while, and starts again with the next stream", async () => {
    const { h, live, settle } = await rig({ music: { ...inOrder, startWithStream: true } });
    h.attach("obs", "stream");
    h.music.addToQueue(tracks("a"));
    live.obsStarted();
    live.twitchStarted({ late: false });
    await settle();
    live.obsStopped();
    await h.time.advance(END_FADE_SEC * 1000);
    expect([live.isLive(), h.music.state().nowPlaying.status]).toEqual([false, "paused"]);
    live.twitchEnded();
    live.twitchStarted({ late: false });
    await settle();
    expect(h.music.state().nowPlaying.status).toBe("playing");
    live.twitchEnded(); // OBS said nothing this time
    expect(live.isLive()).toBe(false);
  });

  it("starts nothing for a stream found already running", async () => {
    const found = await rig({ music: { ...inOrder, startWithStream: true } });
    found.h.music.addToQueue(tracks("a"));
    found.live.obsReading(true);
    await found.settle();
    expect(found.live.isLive()).toBe(true);
    expect(found.h.music.state().nowPlaying.status).toBe("idle");
    found.live.obsReading(null); // OBS closed, and Twitch never said live
    await found.h.time.advance(OBS_LOST_MS);
    expect(found.live.isLive()).toBe(false);
  });

  it("starts nothing by itself once the streamer has played or paused it since the stream ended (MUS2-8)", async () => {
    const { h, live, settle } = await rig({ music: inOrder });
    h.attach("obs", "stream");
    h.music.addToQueue(tracks("a", "b"));
    const ends = async (): Promise<void> => {
      live.obsStopped();
      await h.time.advance(END_FADE_SEC * 1000);
      expect(h.music.state().nowPlaying.status).toBe("paused");
    };
    const returns = async (): Promise<string> => {
      live.obsStarted();
      await settle();
      return h.music.state().nowPlaying.status;
    };
    live.obsStarted();
    await h.music.play();
    await ends();
    await h.music.play();
    h.music.pause();
    expect(await returns()).toBe("paused");

    // It was off when this one ended, so it is off when it comes back.
    live.obsStopped();
    expect(await returns()).toBe("paused");

    // Paused by hand while it was fading.
    await h.music.play();
    live.obsStopped();
    await h.time.advance(1_000);
    h.music.pause();
    expect(await returns()).toBe("paused");

    await h.music.play();
    await ends();
    expect(await returns()).toBe("playing");
  });

  it("carries on in the web player too, unless the streamer used it since the stream ended", async () => {
    const { h, live } = await rig({ music: inOrder });
    const told: MusicControl[] = [];
    const state: OutsideState = { playing: true, title: "Golden Hour", artist: null, name: "Epidemic Sound", label: "stream" };
    h.music.takeOver({ id: "web", control: (a) => void told.push(a), state: () => state });
    const says = (playing: boolean): void => {
      state.playing = playing;
      h.music.outsideChanged();
    };
    live.obsStarted();
    live.obsStopped();
    h.music.outsideChanged(); // not stopped yet
    says(false);
    live.obsStarted();
    expect(told).toEqual(["pause", "play"]);
    says(true);
    live.obsStopped();
    says(false);
    says(true); // played again on the site itself, then paused there
    says(false);
    live.obsStarted();
    expect(told).toEqual(["pause", "play", "pause"]);
  });

  it("comes back with the stream when its source went away at the same time", async () => {
    const { h, live } = await rig({ music: { shuffle: false, afterQueue: "library" } });
    const obs = h.attach("obs", "stream");
    h.provider.setLibrary(tracks("l1", "l2"));
    live.obsStarted();
    await h.music.play();
    for (const id of ["l1", "l2"]) h.provider.setUnavailable(id, true);
    h.music.libraryChanged();
    await h.finish(obs);
    live.obsStopped();
    for (const id of ["l1", "l2"]) h.provider.setUnavailable(id, false);
    h.music.libraryChanged();
    await h.time.settle();
    expect(h.music.state().nowPlaying.status).toBe("stopped"); // the stream has ended
    live.obsStarted();
    await h.time.settle();
    expect(h.music.state().nowPlaying.status).toBe("playing");
  });

  it("lists a song of the web player once, however often it is paused, and again when something else played in between", async () => {
    const { h, live, plays, settle } = await rig({ music: inOrder });
    h.attach("listen", "listen");
    const state: OutsideState = { playing: true, title: "Golden Hour", artist: "Nora Vale", name: "Epidemic Sound", label: "listen-only" };
    const player: OutsidePlayer = { id: "web", control: () => undefined, state: () => state };
    h.music.takeOver(player);
    // Paused and carrying on, or the turn given back and taken again: the same play.
    state.playing = false;
    h.music.outsideChanged();
    state.playing = true;
    h.music.outsideChanged();
    h.music.giveBack();
    h.music.takeOver(player);
    expect(live.history()).toHaveLength(1);
    Object.assign(state, { title: "Low Tide", artist: null });
    h.music.outsideChanged();
    expect(live.history().map((p) => p.track.metadata.title)).toEqual(["Low Tide", "Golden Hour"]);
    expect(plays).toEqual([]); // not the library's: no play count
    // A queue track in between makes the same song from the site a new play.
    h.music.giveBack();
    await h.music.playNow(fakeTrack("a"));
    await settle();
    h.music.takeOver(player);
    expect(live.history().filter((p) => p.track.metadata.title === "Low Tide")).toHaveLength(2);
  });
});
