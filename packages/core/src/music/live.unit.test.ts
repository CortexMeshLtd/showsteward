/**
 * Music while live (decision record 50, S-M12), crossfade, and the web player taking the sound.
 * New in ShowSteward: V1 had none of these.
 */
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeProvider, fakeTrack } from "./fakes.js";
import { createHarness, type Harness } from "./harness.js";
import { createMusicLive, END_FADE_SEC, musicHistoryArea, OBS_LOST_MS, skippedWords, type MusicLive } from "./live.js";
import { onlyYouHear, REASONS } from "./player.js";
import type { MusicControl, OutsidePlayer, OutsideState } from "./types.js";

const tracks = (...ids: string[]) => ids.map((id) => fakeTrack(id));
const inOrder = { shuffle: false, afterQueue: "stop" } as const;

describe("music while live: what is labelled Do not stream", () => {
  it("is passed over in the queue, the next time round and the library, and plays again after the stream", async () => {
    const h = await createHarness({ music: { ...inOrder, repeat: "all" } });
    const listen = h.attach("listen", "listen");
    h.label("own", "listen-only");
    h.music.addToQueue(tracks("own", "a", "b"));
    h.music.setLive(true);
    expect(h.music.state().queue.map((q) => q.skipped)).toEqual([true, false, false]);
    await h.music.play();
    const heard = [h.nowId()];
    for (let i = 0; i < 3; i++) {
      await h.finish(listen);
      heard.push(h.nowId());
    }
    expect(heard).toEqual(["a", "b", "a", "b"]);
    // Still in the queue, and said once each time round.
    expect(h.queueIds()).toContain("own");
    expect(h.events.filter((e) => e.type === "track-passed")).toHaveLength(2);

    h.music.setLive(false);
    const after: (string | null)[] = [];
    for (let i = 0; i < 2; i++) {
      await h.finish(listen);
      after.push(h.nowId());
    }
    expect(after).toContain("own");

    // Carrying on through the library leaves it out too, and says why when nothing else is left.
    const l = await createHarness({ music: { shuffle: false, afterQueue: "library" } });
    const player = l.attach("listen", "listen");
    l.provider.setLibrary(tracks("own", "x"));
    l.label("own", "listen-only");
    l.music.setLive(true);
    await l.music.play();
    expect(l.nowId()).toBe("x");
    l.label("x", "listen-only");
    await l.finish(player);
    expect(l.music.state()).toMatchObject({ nowPlaying: { status: "stopped" }, problem: REASONS.onlyNotForStream });
    expect(l.music.health().state).toBe("ok"); // nothing is broken
    l.music.setLive(false);
    expect(l.music.state().problem).toBeNull();
  });

  it("plays for the streamer only when they pick it, and is refused when a viewer or a rule asks", async () => {
    const h = await createHarness({ music: inOrder });
    const obs = h.attach("obs", "stream");
    const listen = h.attach("listen", "listen");
    h.label("own", "listen-only");
    h.music.setLive(true);
    expect(await h.music.playNow(fakeTrack("own"))).toBeNull();
    expect(listen.client.last("load")?.track.title).toBe("Track own");
    expect(obs.client.last("load")).toBeUndefined();
    expect(h.music.heldBack(fakeTrack("own"))).toBe(true);
    expect(onlyYouHear("Track own")).toBe('"Track own" is labelled "Do not stream", so only you hear it.');

    await expect(h.music.playNow(fakeTrack("own"), { requestedBy: "Rookwood" })).rejects.toThrow("can't be asked for while you're live");
    expect(() => h.music.addToQueue(tracks("own"), { auto: true })).toThrow("can't be asked for");
    await h.music.playNow(fakeTrack("a"), { requestedBy: "Rookwood" });
    expect(h.music.state().nowPlaying).toMatchObject({ requestedBy: "Rookwood", onStream: true });

    // A mixed selection: only the one they picked plays; a whole selection of it plays through.
    await h.music.playTracks([fakeTrack("own"), fakeTrack("b")], { startIndex: 0 });
    expect(h.nowId()).toBe("own");
    h.label("own2", "listen-only");
    await h.music.playTracks(tracks("own", "own2"), { from: "My albums" });
    await h.finish(listen);
    expect(h.nowId()).toBe("own2");
    expect(h.music.state().from).toBe("My albums");
  });
});

describe("music: crossfade", () => {
  it("sends the next track early, so the players can fade between them, and only when something follows", async () => {
    const h = await createHarness({ music: { ...inOrder, crossfadeSec: 5 } });
    h.music.addToQueue([fakeTrack("a"), fakeTrack("b", { durationMs: 6_000 }), fakeTrack("c")]);
    await h.music.play();
    await h.time.advance(400_000);
    expect(h.nowId()).toBe("a"); // no player is connected, so nothing is heard and nothing ends

    h.music.seek(0);
    const obs = h.attach("obs", "stream");
    obs.report("started");
    await h.time.advance(174_000);
    expect(h.nowId()).toBe("a");
    await h.time.advance(1_000); // 175 of 180 seconds
    expect(h.nowId()).toBe("b");
    expect(obs.client.last("load")).toMatchObject({ positionSec: 0, playing: true });
    obs.connection.report({ type: "ended", seq: obs.seq() - 1 }); // the old one, faded out
    await h.time.settle();
    expect(h.nowId()).toBe("b");
    await h.time.advance(3_000); // a 6 second track fades over half of it
    expect(h.nowId()).toBe("c");

    // The last one has nothing to fade into: it plays to its end. Paused time doesn't count.
    h.music.pause();
    await h.time.advance(600_000);
    await h.music.play();
    await h.time.advance(179_000);
    expect(h.nowId()).toBe("c");
    expect(h.music.state().nowPlaying.status).toBe("playing");
  });

  it("with none, sends the next track a moment early to begin as the last one ends, counted from then", async () => {
    const h = await createHarness({ music: { ...inOrder, crossfadeSec: 0 } });
    h.music.addToQueue(tracks("a", "b"));
    const obs = h.attach("obs", "stream");
    await h.music.play();
    obs.report("started");
    await h.time.advance(178_000);
    expect(h.nowId()).toBe("a");
    // The bug this catches: the next track was asked for only once the page said the last had ended, so a gap was heard.
    await h.time.advance(1_000); // 179 of 180 seconds: FOLLOW_AHEAD_SEC before the end
    expect(h.nowId()).toBe("b");
    expect(obs.client.last("load")).toMatchObject({ seq: obs.seq(), positionSec: 0, playing: true, follows: true });
    // Its clock waits for the last one's end, so its place and when it began are true.
    await h.time.advance(1_000);
    expect(h.music.state().nowPlaying.positionSec).toBe(0);
    await h.time.advance(2_000);
    expect(h.music.state().nowPlaying.positionSec).toBeCloseTo(2, 1);
    obs.report("started");
    // A player that joins once it has begun starts it at once.
    expect(h.attach("listen", "listen").client.last("load")?.follows).toBeUndefined();
  });
});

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
    [2_000, false],
    [2_900, false],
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

describe("music: the web player has the sound", () => {
  const web = () => {
    const state: OutsideState = { playing: true, title: "Golden Hour", artist: null, name: "Epidemic Sound", label: "stream" };
    const told: MusicControl[] = [];
    const player: OutsidePlayer = { id: "web", control: (a) => void told.push(a), state: () => state };
    return { state, told, player };
  };

  it("pauses the queue, gets the controls, and gives the sound back", async () => {
    const h = await createHarness({ music: inOrder });
    const listen = h.attach("listen", "listen");
    h.music.addToQueue(tracks("a", "b"));
    await h.music.play();
    const { player, told, state } = web();
    h.music.takeOver(player);
    expect(listen.client.last("pause")).toBeDefined();
    expect(h.music.state()).toMatchObject({
      playingFrom: "web",
      nowPlaying: { status: "playing", track: { provider: "web", metadata: { title: "Golden Hour" } }, sourceName: "Epidemic Sound" },
    });
    await h.music.next();
    expect(told).toEqual(["next"]);
    expect(h.nowId()).toBe("Epidemic Sound");
    h.music.giveBack();
    await h.time.settle();
    expect(h.music.state()).toMatchObject({ playingFrom: "queue", nowPlaying: { status: "playing", track: { id: "a" } } });

    // Paused by the streamer meanwhile: the queue doesn't start by itself.
    h.music.takeOver(player);
    await h.music.toggle();
    expect(told.at(-1)).toBe("toggle");
    state.playing = false;
    h.music.giveBack();
    await h.time.settle();
    expect(h.music.state().nowPlaying.status).toBe("paused");

    // Playing something from the queue takes the sound back, and pauses the web player.
    h.music.takeOver(player);
    await h.music.playNow(fakeTrack("b"));
    expect(told.at(-1)).toBe("pause");
    expect(h.music.state()).toMatchObject({ playingFrom: "queue", nowPlaying: { track: { id: "b" }, status: "playing" } });
  });

  it("says why when the web player can't skip, and stays with it", async () => {
    const h = await createHarness({ music: inOrder });
    const { state } = web();
    const why = "ShowSteward can't reach Epidemic Sound's own buttons on a Mac. Skip the track on its page.";
    h.music.takeOver({ id: "web", control: (a) => (a === "next" ? why : null), state: () => state });
    await expect(h.music.next()).rejects.toThrow(why);
    h.music.pause(); // what it can do still goes to it
    expect(h.music.state()).toMatchObject({ playingFrom: "web" });
  });
});

describe("music: lowered by a rule", () => {
  it("moves what viewers hear in steps, never up, and back; the Stream volume itself stays as set", async () => {
    const h = await createHarness({ music: inOrder });
    const obs = h.attach("obs", "stream");
    const listen = h.attach("listen", "listen");
    h.music.setVolumeFraction("stream", 0.45);
    h.music.lowerStream(0.2, 0.5, "run-1");
    await h.time.advance(500);
    const levels = obs.client.commands.flatMap((c) => (c.type === "volume" ? [Math.round(c.volume * 100) / 100] : []));
    expect(levels).toEqual([0.45, 0.4, 0.35, 0.3, 0.25, 0.2]);
    expect(listen.client.last("volume")).toBeUndefined();
    expect(h.music.state()).toMatchObject({ ducked: true, settings: { streamVolume: 0.45 } });
    h.music.lowerStream(0.9, 0, "run-1");
    expect(obs.client.last("volume")?.volume).toBeCloseTo(0.2);
    h.music.raiseStream(2);
    await h.time.advance(2_000);
    expect(obs.client.last("volume")?.volume).toBeCloseTo(0.45);
    expect(h.music.state().ducked).toBe(false);
  });

  it("stays as low as any rule still wants it, and a rule without one of its own ends them all (MUS2-9)", async () => {
    const h = await createHarness({ music: inOrder });
    const obs = h.attach("obs", "stream");
    const level = (): number => Math.round((obs.client.last("volume")?.volume ?? 1) * 100);
    h.music.setVolumeFraction("stream", 0.5);
    h.music.lowerStream(0.1, 0, "a");
    h.music.lowerStream(0.05, 0, "b");
    h.music.raiseStream(0, "a");
    expect(level()).toBe(5);
    h.music.raiseStream(0, "a"); // it has none now
    expect(level()).toBe(5);
    h.music.lowerStream(0.2, 0, "c");
    h.music.raiseStream(0, "b");
    expect(level()).toBe(20);
    expect(h.music.state().ducked).toBe(true);
    h.music.raiseStream(0, "c");
    expect(level()).toBe(50);
    h.music.lowerStream(0.1, 0, "a");
    h.music.lowerStream(0.05, 0, "b");
    h.music.raiseStream(0);
    expect(level()).toBe(50);
    h.music.lowerStream(0.1, 0, "a");
    h.music.setVolumeFraction("stream", 0.6);
    expect([level(), h.music.isLowered()]).toEqual([60, false]);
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

  it("starts once per stream, from the playlist, whichever of OBS and Twitch says so first", async () => {
    const { h, live, settle } = await rig({ music: { ...inOrder, startWithStream: true, startShuffled: false } });
    h.attach("obs", "stream");
    h.label("own", "listen-only");
    const { id } = h.music.createPlaylist("Cosy", tracks("own", "a", "b"));
    h.music.setPreferences({ startPlaylist: id });
    live.obsStarted();
    await settle();
    expect(h.nowId()).toBe("a"); // "own" is for the streamer only
    h.music.pause();
    live.twitchStarted({ late: false });
    await settle();
    expect(h.music.state().nowPlaying.status).toBe("paused"); // the same stream: not started again

    // Ends with OBS, though Twitch still says live for a while.
    await h.music.play();
    live.obsStopped();
    expect(live.isLive()).toBe(false);
    await h.time.advance(END_FADE_SEC * 1000);
    expect(h.music.state().nowPlaying.status).toBe("paused");
    live.twitchEnded();

    // Back within ten minutes: the same stream, so it carries on with the same track.
    await h.time.advance(60_000);
    live.obsStarted();
    await settle();
    expect(h.music.state().nowPlaying).toMatchObject({ status: "playing", track: { id: "a" } });
    // An hour later it is a new stream: the playlist again, from its start.
    await h.music.next();
    await settle();
    expect(h.nowId()).toBe("b");
    live.obsStopped();
    await h.time.advance(60 * 60_000);
    live.twitchStarted({ late: false });
    await settle();
    expect(h.music.state().nowPlaying).toMatchObject({ status: "playing", track: { id: "a" }, positionSec: 0 });
    expect(h.queueIds()).toEqual(["own", "b"]);
    expect(live.problem()).toBeNull();
  });

  it("fades out at the end, and starts again at the full level", async () => {
    const { h, live } = await rig({ music: inOrder });
    const obs = h.attach("obs", "stream");
    h.music.addToQueue(tracks("a"));
    live.twitchStarted({ late: false });
    await h.music.play();
    live.twitchEnded();
    await h.time.advance(END_FADE_SEC * 1000);
    expect(obs.client.commands.slice(-2).map((c) => c.type)).toEqual(["volume", "pause"]);
    expect(obs.client.last("volume")?.volume).toBe(0);
    await h.music.play();
    expect(obs.client.commands.slice(-2)).toMatchObject([{ type: "volume", volume: 0.5 }, { type: "play" }]);
  });

  it("starts nothing for a stream found already running, or when switched off, and leaves music viewers can hear alone", async () => {
    const found = await rig({ music: { ...inOrder, startWithStream: true } });
    found.h.music.addToQueue(tracks("a"));
    found.live.obsReading(true);
    await found.settle();
    expect(found.live.isLive()).toBe(true);
    expect(found.h.music.state().nowPlaying.status).toBe("idle");
    found.live.obsReading(null); // OBS closed, and Twitch never said live
    await found.h.time.advance(OBS_LOST_MS);
    expect(found.live.isLive()).toBe(false);

    const playing = await rig({ music: { ...inOrder, startWithStream: true } });
    playing.h.music.addToQueue(tracks("a", "b"));
    await playing.h.music.play();
    const { id } = playing.h.music.createPlaylist("Other", tracks("z"));
    playing.h.music.setPreferences({ startPlaylist: id });
    playing.live.twitchStarted({ late: false });
    await playing.settle();
    expect(playing.h.nowId()).toBe("a");
  });

  it("keeps what played this stream, who asked, and why one was skipped, until the next stream", async () => {
    const provider = createFakeProvider();
    const { h, live, plays } = await rig({ music: inOrder, provider });
    const listen = h.attach("listen", "listen");
    provider.failResolve("bad", "Plex was offline.");
    h.label("own", "listen-only");
    live.obsStarted();
    h.music.addToQueue(tracks("own"));
    h.music.addToQueue(tracks("a"), { requestedBy: "Rookwood" });
    h.music.addToQueue(tracks("bad", "b"));
    const at = h.time.clock.now().getTime();
    await h.music.play();
    await h.time.advance(10_000);
    await h.finish(listen);
    expect(live.history().map((p) => [p.track.id, p.requestedBy, p.skippedWhy])).toEqual([
      ["bad", null, "skipped, Plex was offline"],
      ["a", "Rookwood", null],
      ["own", null, 'skipped, it is labelled "Do not stream"'],
    ]);
    expect(live.history()[1]?.at).toBe(at);
    expect(plays).toEqual([]); // only tracks from the library count there, and these are not

    live.obsStopped();
    await h.time.advance(60 * 60_000);
    live.obsStarted();
    expect(live.history()).toEqual([]);
    expect(skippedWords('"X" was skipped. It would not load.')).toBe("skipped, it would not load");
  });

  it("plays on when the connection to OBS drops for a moment, and plays again if it was longer (MUS2-5)", async () => {
    const { h, live, settle } = await rig({ music: inOrder });
    h.attach("obs", "stream");
    h.music.addToQueue(tracks("a", "b"));
    live.obsStarted();
    await h.music.play();
    live.obsReading(null);
    await h.time.advance(5_000);
    expect(live.isLive()).toBe(true);
    live.obsReading(true);
    await h.time.advance(OBS_LOST_MS);
    expect(live.isLive()).toBe(true);
    expect(h.music.state().nowPlaying.status).toBe("playing");

    live.obsReading(null);
    await h.time.advance(OBS_LOST_MS + END_FADE_SEC * 1000);
    expect(live.isLive()).toBe(false);
    expect(h.music.state().nowPlaying.status).toBe("paused");
    live.obsReading(true); // still the same stream, though OBS never said it started
    await settle();
    expect(h.music.state().nowPlaying).toMatchObject({ status: "playing", track: { id: "a" } });

    // Found not streaming once it is back: that is the end.
    live.obsReading(null);
    live.obsReading(false);
    expect(live.isLive()).toBe(false);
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

  it("says why it could not start", async () => {
    const { h, live, settle } = await rig({ music: { ...inOrder, startWithStream: true } });
    live.obsStarted();
    await settle();
    expect(live.problem()).toBe("The music could not start with your stream. Nothing to play yet. Add some music to the queue first.");
    h.music.addToQueue(tracks("a"));
    await h.music.play();
    expect(live.problem()).toBeNull();
  });

  it("lists what the web player plays among what has played, once each, with its site's label, and only with a title", async () => {
    const { h, live, plays, settle } = await rig({ music: inOrder });
    h.attach("listen", "listen");
    const state: OutsideState = { playing: true, title: null, artist: null, name: "Epidemic Sound", label: "listen-only" };
    const player: OutsidePlayer = { id: "web", control: () => undefined, state: () => state };
    h.music.takeOver(player);
    // No title from the system's media controls (a Mac): nothing is made up, the site's name least of all.
    expect(live.history()).toEqual([]);
    Object.assign(state, { title: "Golden Hour", artist: "Nora Vale" });
    h.music.outsideChanged();
    // The bug this catches: the web player's tracks never reached the history at all.
    expect(live.history()).toMatchObject([{ track: { provider: "web", metadata: { title: "Golden Hour", artist: "Nora Vale" } }, label: "listen-only" }]);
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
