/** The music page's parts that need no browser: ramps, levelling, the engine's order of things, its connection and the sound device. What it sounds like is measured in plan group 36b. */
import { MUSIC_CLOSE, PROTOCOL_VERSION, type MusicOutputDevice, type PlaybackCommand, type PlaybackReport } from "@showsteward/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeSockets, fakeTimers } from "../testing/fakes.js";
import { createMusicClient } from "./client.js";
import { createMusicEngine } from "./engine.js";
import { ceilingCurve, createMusicGraph, type DeckEvents, type MusicGraph } from "./graph.js";
import { createLevelling, createLoudnessMeter, gainFromTag } from "./levelling.js";
import { createOutputChooser } from "./output.js";
import { createRamp } from "./ramp.js";

const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe("ramps and levels", () => {
  it("a ramp told to turn round starts from where it has got to, so nothing jumps", () => {
    let now = 0;
    const ramp = createRamp({ cancelScheduledValues: () => 0, setValueAtTime: () => 0, linearRampToValueAtTime: () => 0 }, () => now, 1);
    ramp.to(0, 2);
    now = 1;
    expect(ramp.value()).toBeCloseTo(0.5);
    ramp.to(1, 1);
    expect(ramp.value()).toBeCloseTo(0.5);
    now = 2;
    expect(ramp.value()).toBe(1);
  });

  it("levelling only ever turns down, follows a tag, and remembers what it measured; the ceiling never passes full scale", () => {
    expect([gainFromTag(-8), gainFromTag(6), gainFromTag(-90)]).toEqual([-6, 0, -20]);
    const levelling = createLevelling();
    const loud = levelling.track("/music-files/a", null);
    expect(loud.gainDb()).toBe(-6); // a usual master, until there is something to go on
    for (let i = 0; i < 50; i++) loud.add(1, 0.1);
    const measured = loud.gainDb();
    expect(measured).toBeCloseTo(-15.3, 1);
    expect(levelling.track("/music-files/a", null).gainDb()).toBe(measured);
    const quiet = levelling.track("/music-files/b", null);
    for (let i = 0; i < 50; i++) quiet.add(0.0001, 0.1);
    expect(quiet.gainDb()).toBeCloseTo(0);
    // Silence between the notes does not make a track quieter.
    const meter = createLoudnessMeter();
    for (let i = 0; i < 50; i++) meter.add(i % 2 ? 0.1 : 0, 0.1);
    for (let i = 0; i < 50; i++) meter.add(0.1, 0.1);
    expect(meter.loudness()).toBeCloseTo(-10.7, 1);
    expect(Math.max(...ceilingCurve())).toBeLessThan(1);
  });
});

const param = { cancelScheduledValues: () => 0, setValueAtTime: () => 0, linearRampToValueAtTime: () => 0 };

/** The real graph on a context that runs only while its device works, and sleeps until told to resume. */
function sleepyGraph(device: { works: boolean }) {
  let sink = "";
  let state = "suspended";
  const heard: (() => void)[] = [];
  const set = (next: string): void => {
    if (next === state) return;
    state = next;
    for (const listener of heard) listener();
  };
  const node = (): object => ({ gain: param, connect: (to: object) => to });
  const context = {
    get state() {
      return state;
    },
    currentTime: 0,
    createGain: node,
    createWaveShaper: node,
    addEventListener: (_type: string, listener: () => void) => void heard.push(listener),
    resume() {
      if (device.works) set("running");
      return Promise.resolve();
    },
    setSinkId(id: string) {
      sink = id;
      return Promise.resolve();
    },
  };
  return { graph: createMusicGraph(context as unknown as AudioContext, { doc: {} as Document }), sleep: () => set("suspended"), sink: () => sink };
}

/** The real graph with one track that is still arriving, as a Plex one being converted: it has no end, and can't go anywhere in it. */
function arrivingTrack(positionSec: number) {
  const node = (): unknown =>
    new Proxy({}, { get: (own: Record<string, unknown>, name: string) => (own[name] ??= name === "connect" ? (to: unknown) => to : { ...param }) });
  const media = Object.assign(new EventTarget(), { currentTime: 0, readyState: 4, paused: true, seekable: { length: 1, start: () => 0, end: () => Infinity } });
  const asked: string[] = [];
  vi.stubGlobal("fetch", (url: string) => {
    asked.push(url);
    return new Promise(() => undefined);
  });
  const parts = ["createGain", "createWaveShaper", "createBiquadFilter", "createChannelSplitter", "createAnalyser", "createMediaElementSource"];
  const context = Object.assign(new EventTarget(), { state: "running", currentTime: 0 }, Object.fromEntries(parts.map((name) => [name, node])));
  let ready = false;
  createMusicGraph(context as unknown as AudioContext, { doc: { createElement: () => media } as unknown as Document }).deck("/arriving", positionSec, {
    ready: () => void (ready = true),
    ended: () => undefined,
    failed: () => undefined,
  });
  for (const type of ["loadedmetadata", "canplay"]) media.dispatchEvent(new Event(type));
  return { ready: () => ready, asked };
}

describe("a track that is still arriving", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("begins at once when it was asked for a moment ago, and waits for the rest only to be joined further on", () => {
    // A busy PC hands the order over a millisecond late.
    const start = arrivingTrack(0.001);
    expect([start.ready(), start.asked]).toEqual([true, []]);
    const further = arrivingTrack(44);
    expect([further.ready(), further.asked]).toEqual([false, ["/arriving"]]);
  });
});

function engine() {
  const timers = fakeTimers(0);
  const reports: PlaybackReport[] = [];
  const decks: {
    url: string;
    events: DeckEvents;
    position: number;
    playing: boolean;
    gone: boolean;
    fade: ReturnType<typeof createRamp>;
    seeks: number[];
    linedUp: unknown[];
    pauses: number;
    play: () => Promise<void>;
  }[] = [];
  const now = (): number => timers.now() / 1000;
  const ramp = (initial: number): ReturnType<typeof createRamp> =>
    createRamp({ cancelScheduledValues: () => 0, setValueAtTime: () => 0, linearRampToValueAtTime: () => 0 }, now, initial);
  const graph: MusicGraph = {
    context: {} as AudioContext,
    input: {} as AudioNode,
    now,
    volume: ramp(1),
    duck: ramp(1),
    deck(url, positionSec, events) {
      const deck = {
        url,
        events,
        position: positionSec,
        playing: false,
        gone: false,
        fade: ramp(0),
        seeks: [] as number[],
        linedUp: [] as unknown[],
        pauses: 0,
        play: () => Promise.resolve(),
      };
      decks.push(deck);
      return {
        fade: deck.fade,
        level: ramp(1),
        play() {
          deck.playing = true;
          return deck.play();
        },
        lineUp: (before) => void deck.linedUp.push(before),
        pause() {
          deck.playing = false;
          deck.pauses++;
        },
        seek(to) {
          deck.seeks.push(to);
          deck.position = to;
        },
        position: () => deck.position,
        duration: () => 200,
        meanSquare: () => 0,
        dispose: () => void (deck.gone = true),
      };
    },
    running: () => true,
    wake: () => Promise.resolve(true),
    tone: () => Promise.resolve(true),
    setOutput: () => Promise.resolve(),
  };
  const it = createMusicEngine({ graph, timers, report: (r) => void reports.push(r) });
  const sound = { crossfadeSec: 4, levelling: false, duckBy: 0.6, duckFadeSec: 0.3 };
  const load = (seq: number, url: string, positionSec = 0, playing = true): void =>
    it.command({
      type: "load",
      seq,
      url,
      positionSec,
      playing,
      volume: 1,
      ducked: false,
      card: "never",
      sound,
      track: { title: "T", artist: "A", album: null, artworkUrl: null, durationSec: 200, requestedBy: null },
    } as unknown as PlaybackCommand);
  /** With no crossfade: sent a moment before the track before it ends. */
  const follow = (seq: number, url: string): void =>
    it.command({
      type: "load",
      seq,
      url,
      positionSec: 0,
      playing: true,
      volume: 1,
      ducked: false,
      cardMode: "never",
      sound,
      follows: true,
      track: { title: "T", artist: "A", album: null, artwork: null, durationSec: 200 },
    } as unknown as PlaybackCommand);
  it.command({ type: "role", leader: true });
  return { it, timers, reports, decks, load, follow, graph, sound };
}

describe("the engine", () => {
  it("keeps the old track at full until the next one really sounds, then fades both at once and lets the old one go", async () => {
    const { decks, load, timers, reports } = engine();
    load(1, "/a");
    decks[0]!.events.ready();
    await settle();
    timers.advance(1000);
    load(2, "/b");
    timers.advance(3000); // a slow file
    expect([decks[0]!.fade.value(), decks[0]!.playing]).toEqual([1, true]);
    decks[1]!.events.ready();
    await settle();
    expect(reports.filter((r) => r.type === "started").map((r) => r.seq)).toEqual([1, 2]);
    for (let i = 0; i < 8; i++) {
      timers.advance(500);
      expect(decks[0]!.fade.value() + decks[1]!.fade.value()).toBeLessThanOrEqual(1.0001);
      expect(decks[0]!.fade.value() + decks[1]!.fade.value()).toBeGreaterThan(0.98);
    }
    timers.advance(200);
    expect([decks[0]!.gone, decks[1]!.fade.value()]).toEqual([true, 1]);
  });

  it("the same track again after a reconnect plays on: no second deck, no skip; only a place far out is put right", async () => {
    const { decks, load, timers } = engine();
    load(7, "/a", 30);
    decks[0]!.events.ready();
    await settle();
    timers.advance(1000);
    decks[0]!.position = 31;
    load(1, "/a", 31.4); // a Core that started again counts from one
    expect([decks.length, decks[0]!.seeks]).toEqual([1, []]);
    load(1, "/a", 60);
    expect([decks.length, decks[0]!.seeks]).toEqual([1, [60]]);
  });

  it("three quick skips play only the last, and one that will not load is reported, not left hanging", async () => {
    const { decks, load, reports, timers } = engine();
    for (const [seq, url] of [[1, "/a"], [2, "/b"], [3, "/c"]] as const) load(seq, url); // prettier-ignore
    decks[0]!.events.ready();
    decks[2]!.events.ready();
    await settle();
    expect(decks.map((d) => d.playing)).toEqual([false, false, true]);
    load(4, "/never");
    timers.advance(21_000);
    expect(reports.at(-1)).toMatchObject({ type: "error", seq: 4 });
  });

  it("with no crossfade, loads the next track while the last plays and starts it the moment that one ends, never over it", async () => {
    const { decks, load, follow, timers, reports, sound } = engine();
    sound.crossfadeSec = 0;
    load(1, "/a");
    decks[0]!.events.ready();
    await settle();
    timers.advance(1000);
    follow(2, "/b");
    decks[1]!.events.ready();
    await settle();
    timers.advance(1000);
    // Loaded and waiting: the old one is still heard whole, and the new one has not begun.
    expect([decks[0]!.fade.value(), decks[0]!.playing, decks[1]!.playing]).toEqual([1, true, false]);
    // Told once which one it follows, so it can get ready to begin where that one runs out.
    expect(decks[1]!.linedUp).toHaveLength(1);
    // The bug this catches: the next track was asked for only after the old one ended, so a gap was heard between them.
    decks[0]!.events.ended();
    await settle();
    expect([decks[0]!.gone, decks[1]!.playing]).toEqual([true, true]);
    timers.advance(10);
    expect(decks[1]!.fade.value()).toBe(1);
    expect(reports.filter((r) => r.type === "started").map((r) => r.seq)).toEqual([1, 2]);
    expect(reports.filter((r) => r.type === "ended")).toEqual([]); // the Core moved on already

    // One whose track before it stands still (a file that stopped coming) does not wait for ever.
    follow(3, "/c");
    decks[2]!.events.ready();
    await settle();
    timers.advance(2000);
    expect(decks[2]!.playing).toBe(false);
    timers.advance(1500);
    await settle();
    expect(decks[2]!.playing).toBe(true);

    // Ready only after the old one ended: it starts at once.
    follow(4, "/d");
    decks[2]!.events.ended();
    await settle();
    decks[3]!.events.ready();
    await settle();
    expect(decks[3]!.playing).toBe(true);
  });

  it("with no crossfade, starts the waiting track when the one before it fails, and reports a waiting track that fails itself", async () => {
    // Bug: only an end started the waiting track, so an error in the last moment stopped the music for good, unreported.
    const { decks, load, follow, reports, sound } = engine();
    sound.crossfadeSec = 0;
    load(1, "/a");
    decks[0]!.events.ready();
    await settle();
    follow(2, "/b");
    decks[1]!.events.ready();
    await settle();
    expect(decks[1]!.playing).toBe(false);
    decks[0]!.events.failed("media error 2");
    await settle();
    expect([decks[0]!.gone, decks[1]!.playing]).toEqual([true, true]);
    expect(reports.map((r) => `${r.type} ${r.seq}`)).toEqual(["started 1", "started 2"]);

    // The waiting one fails: the Core hears of it at once, and the end of the one before doesn't start it.
    follow(3, "/c");
    decks[2]!.events.ready();
    await settle();
    decks[2]!.events.failed("media error 4");
    expect(reports.at(-1)).toMatchObject({ type: "error", seq: 3 });
    decks[1]!.events.ended();
    await settle();
    expect(decks[2]!.playing).toBe(false);
    load(4, "/d");
    decks[3]!.events.ready();
    await settle();
    expect(reports.at(-1)).toMatchObject({ type: "started", seq: 4 });
  });

  it("paused as one track hands over to the next, lets nothing of the next out, and plays it from its beginning afterwards", async () => {
    // Bug: its volume was up before it played, and a pause before play() had answered did nothing.
    const { it, decks, load, follow, timers, sound } = engine();
    sound.crossfadeSec = 0;
    load(1, "/a");
    decks[0]!.events.ready();
    await settle();
    follow(2, "/b");
    decks[1]!.events.ready();
    await settle();
    const played: (() => void)[] = [];
    decks[1]!.play = () => new Promise((resolve) => played.push(resolve));
    decks[0]!.events.ended();
    await settle();
    expect([played.length, decks[1]!.fade.target()]).toEqual([1, 1]);
    decks[1]!.position = 0.2; // played beforehand, into its cushion
    it.command({ type: "pause", seq: 2, positionSec: 0.1 });
    timers.advance(10);
    expect([decks[1]!.fade.value(), decks[1]!.position, decks[1]!.pauses]).toEqual([0, 0, 1]);
    played[0]!();
    await settle();
    expect(decks[1]!.fade.target()).toBe(0);
    it.command({ type: "play", seq: 2, positionSec: 0.1 });
    await settle();
    played[1]!();
    await settle();
    timers.advance(10);
    expect([decks[1]!.fade.value(), decks[1]!.position]).toEqual([1, 0]);
  });

  it("lowers the music by the amount set, in the time set, and brings it back", () => {
    const { it, graph, timers } = engine();
    it.command({ type: "sound", sound: { crossfadeSec: 0, levelling: false, duckBy: 0.75, duckFadeSec: 1 } });
    it.command({ type: "duck", ducked: true });
    timers.advance(500);
    expect(graph.duck.value()).toBeCloseTo(0.625);
    timers.advance(500);
    expect(graph.duck.value()).toBeCloseTo(0.25);
    it.command({ type: "duck", ducked: false });
    timers.advance(1000);
    expect(graph.duck.value()).toBe(1);
  });
});

describe("the connection", () => {
  it("plays on through a short break, fades out after a long one or when ShowSteward closes, and waits its turn when another page plays", () => {
    const timers = fakeTimers(0);
    const sockets = fakeSockets();
    let silences = 0;
    let losses = 0;
    const links: (string | null)[] = [];
    const client = createMusicClient({
      url: "ws://x",
      open: sockets.open,
      timers,
      client: "stream",
      key: null,
      page: "p1",
      onCommand: () => undefined,
      onTone: () => undefined,
      onOutput: () => undefined,
      onWebSound: () => undefined,
      onLost: () => void losses++,
      onMixer: (link) => void links.push(link?.url ?? null),
      onHello: () => undefined,
      onSilence: () => void silences++,
    });
    const greet = (): void => {
      sockets.last().receive({ kind: "hello", protocolVersion: PROTOCOL_VERSION, pageBuild: null });
      sockets.last().receive({ kind: "command", command: { type: "role", leader: true } });
    };
    client.start();
    greet();
    sockets.last().drop();
    timers.advance(300);
    greet();
    timers.advance(60_000);
    expect([sockets.all.length, silences, losses]).toEqual([2, 0, 1]);
    // Where its sound goes outlasts a break, but not its place.
    sockets.last().receive({ kind: "mixer", link: { url: "ws://a" } });
    expect(links).toEqual(["ws://a"]);
    sockets.last().drop();
    for (let i = 0; i < 12; i++) {
      timers.advance(3_000);
      if (!sockets.last().closed) sockets.last().drop();
    }
    expect(silences).toBe(1);
    expect(links).toEqual(["ws://a"]);
    timers.advance(5_000);
    greet();
    sockets.last().drop(MUSIC_CLOSE.replaced);
    expect(silences).toBe(2);
    expect(links).toEqual(["ws://a", null]);
    timers.advance(10_000);
    sockets.last().receive({ kind: "hello", protocolVersion: PROTOCOL_VERSION, pageBuild: null });
    expect(sockets.last().sent).toEqual([{ kind: "ready", protocolVersion: PROTOCOL_VERSION, client: "stream", page: "p1", standBy: true }]);
    sockets.last().receive({ kind: "command", command: { type: "role", leader: true } });
    sockets.last().receive({ kind: "mixer", link: { url: "ws://a" } });
    sockets.last().drop(1001);
    expect(silences).toBe(3);
    expect(links).toEqual(["ws://a", null, "ws://a", null]);
  });
});

describe("the Listen player's device", () => {
  it("is found by its name, gives way to the default when it is unplugged, and is gone back to when it returns", async () => {
    const timers = fakeTimers(0);
    const headphones: MusicOutputDevice = { id: "page-id", name: "Headphones" };
    let devices: MusicOutputDevice[] = [{ id: "s", name: "Speakers" }, headphones];
    const using: string[] = [];
    const said: [string | null, boolean][] = [];
    const chooser = createOutputChooser({
      devices: () => Promise.resolve(devices),
      setOutput(id) {
        using.push(id);
        return Promise.resolve();
      },
      onChange: (name, fallback) => void said.push([name, fallback]),
      timers,
    });
    chooser.choose({ id: "settings-page-id", name: "Headphones" });
    await settle();
    devices = [{ id: "s", name: "Speakers" }];
    chooser.devicesChanged();
    timers.advance(500);
    await settle();
    devices = [
      { id: "s", name: "Speakers" },
      { id: "new-id", name: "Headphones" },
    ];
    chooser.devicesChanged();
    timers.advance(500);
    await settle();
    expect(using).toEqual(["page-id", "", "new-id"]);
    expect(said).toEqual([
      ["Headphones", false],
      [null, true],
      ["Headphones", false],
    ]);
    chooser.choose(null);
    await settle();
    expect([using.at(-1), said.at(-1)]).toEqual(["", [null, false]]);
  });

  it("is found when a page is told more of its name than Windows says: a USB device's numbers, or Bluetooth", async () => {
    const using: string[] = [];
    const said: [string | null, boolean][] = [];
    const chooser = createOutputChooser({
      devices: () =>
        Promise.resolve([
          { id: "tv", name: "Speakers (LG TV)" },
          { id: "second", name: "Speakers (2- Creative BT-W5) (041e:3130)" },
          { id: "usb", name: "Speakers (Creative BT-W5) (041e:3130)" },
          { id: "bt", name: "Headphones (WH-1000XM5) (Bluetooth)" },
        ]),
      setOutput: (id) => Promise.resolve(void using.push(id)),
      onChange: (name, fallback) => void said.push([name, fallback]),
      timers: fakeTimers(0),
    });
    // As the mixer's "Listen on" gives them, then as "Play to" does, then one that isn't there.
    for (const name of ["Speakers (Creative BT-W5)", "Headphones (WH-1000XM5)", "Speakers (2- Creative BT-W5) (041e:3130)", "Speakers (Realtek)"]) {
      chooser.choose({ id: "{0.0.0.00000000}.{ec43}", name });
      await settle();
    }
    expect(using).toEqual(["usb", "bt", "second", ""]);
    expect(said.map(([, fallback]) => fallback)).toEqual([false, false, false, true]);
  });

  it("changes one after another: back to the default before the first change has finished ends on the default", async () => {
    const said: (string | null)[] = [];
    let device = "";
    const waiting: (() => void)[] = [];
    const chooser = createOutputChooser({
      devices: () => Promise.resolve([{ id: "h", name: "Headphones" }]),
      setOutput: (id) =>
        new Promise((resolve) =>
          waiting.push(() => {
            device = id;
            resolve();
          }),
        ),
      onChange: (name) => void said.push(name),
      timers: fakeTimers(0),
    });
    chooser.choose({ id: "h", name: "Headphones" });
    await settle();
    chooser.choose(null);
    while (waiting.length > 0) {
      waiting.shift()!();
      await settle();
    }
    expect([device, said]).toEqual(["", [null]]);
  });

  it("a device that goes puts the sound to sleep: choosing another wakes it, and one that stays silent is refused", async () => {
    const device = { works: true };
    const { graph, sleep, sink } = sleepyGraph(device);
    await graph.setOutput("before"); // nothing has played yet: nothing to wake
    expect(graph.running()).toBe(false);
    expect(await graph.wake()).toBe(true);
    device.works = false;
    sleep();
    await settle();
    expect(graph.running()).toBe(false);
    await expect(graph.setOutput("dead")).rejects.toThrow();
    device.works = true;
    await graph.setOutput("");
    expect([sink(), graph.running()]).toEqual(["", true]);
  });

  it("the same device that comes back is heard again by itself", async () => {
    vi.useFakeTimers();
    try {
      const device = { works: true };
      const { graph, sleep } = sleepyGraph(device);
      await graph.wake();
      device.works = false;
      sleep();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(graph.running()).toBe(false);
      device.works = true;
      await vi.advanceTimersByTimeAsync(2_000);
      expect(graph.running()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
