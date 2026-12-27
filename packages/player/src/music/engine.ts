/**
 * The music page's engine: does what the Core's player says, with fades, and reports back. It never
 * decides what plays. From V1's page (public/music.js) it keeps the fades on pause and
 * resume, joining a song in the middle, and that a player which may not make sound yet is not an error.
 *
 * - `load` while a track plays: the old one plays on, at full, until the new one really sounds; then
 *   both fades start at the same moment. So a slow file or a late answer is never a gap.
 * - `load` with `follows` (no crossfade): the Core sends it a moment before the end. It loads while the old one
 *   plays at full, and starts the moment the old one ends (its `ended`), its volume already up, so nothing is lost
 *   to asking the Core and loading in between. An old one that fails or stands still does not hold it for ever.
 * - `load` for the track already playing (the page reconnected): it plays on. Only a place more than
 *   DRIFT_SEC out is put right. Nothing is loaded twice, so nothing is heard twice.
 * - After every wait it looks whether the track it was starting is still the wanted one.
 * - Only the leader's reports are sent. A page that becomes the leader says at once where it is, or
 *   that its track has ended, so an end the old leader could not report is not lost.
 */
import type { PlaybackCommand, PlaybackReport, PlaybackSound } from "@showsteward/protocol";
import type { TimerHandle, Timers } from "../ports.js";
import type { GraphDeck, MusicGraph } from "./graph.js";
import { createLevelling, dbToGain, type TrackLevel } from "./levelling.js";

export const FADE = {
  /** Changing track with no crossfade set, and stopping. */
  skip: 0.45,
  pause: 0.35,
  resume: 0.5,
  /** A track started from its beginning with nothing before it: only long enough not to click. */
  start: 0.03,
  /** A track that follows on from the one before (load's `follows`, no crossfade): up before it plays, as short as can be without a click. */
  follow: 0.005,
  volume: 0.05,
  /** Switching levelling on or off. */
  level: 0.5,
} as const;
/** A place this far out is put right on a reconnect; less is the normal delay between here and the Core. */
export const DRIFT_SEC = 2;
/** `play` and `seek` move only if they are further out than this. */
const SEEK_SEC = 1;
/** A track that has not loaded by then, or stands still this long, will not play. */
const LOAD_TIMEOUT_MS = 20_000;
const STALL_MS = 15_000;
const TICK_MS = 100;
const REPORT_MS = 1000;
/** Both fades are told to start this far ahead, so neither is late. */
const AHEAD_SEC = 0.02;
/** Levelling moves no faster than this while a track plays: slower than anyone hears. */
const LEVEL_DB_PER_SEC = 1.5;
/** A track waiting to follow on starts anyway once the one before it has stood still this long. */
const FOLLOW_STUCK_MS = 3_000;

const DEFAULT_SOUND: PlaybackSound = { crossfadeSec: 0, levelling: false, duckBy: 0.6, duckFadeSec: 0.3 };

export interface MusicEngineDeps {
  graph: MusicGraph;
  timers: Timers;
  /** Sends a report to the Core. */
  report: (report: PlaybackReport) => void;
  /** The browser will not let the page make sound until someone clicks it. */
  onBlocked?: (blocked: boolean) => void;
}

export interface MusicEngine {
  command(command: PlaybackCommand): void;
  /** Fades out and lets everything go (another page plays now, or ShowSteward has closed). */
  silence(): void;
  /** Something sounds, or is about to. */
  busy(): boolean;
  /** Someone clicked the page: try again to make sound. */
  clicked(): void;
  dispose(): void;
}

interface Deck {
  seq: number;
  readonly url: string;
  readonly media: GraphDeck;
  readonly loudness: TrackLevel;
  /** What the Core wants of it. */
  wanted: boolean;
  /** Where to start, and when (steady clock) that was so. */
  from: { sec: number; at: number };
  ready: boolean;
  /** play() has worked and it has not been paused since. */
  sounding: boolean;
  ended: boolean;
  failed: boolean;
  /** Goes up whenever it is told something else, so an answer to an older step is dropped. */
  step: number;
  /** Load's `follows`: it waits, loaded, for the track before it to end, and starts the moment it does. Once only. */
  follows: boolean;
  readonly openedAt: number;
  /** For noticing that it stands still. */
  moved: { position: number; at: number };
}

export function createMusicEngine(deps: MusicEngineDeps): MusicEngine {
  const { graph, timers } = deps;
  const steady = (): number => (timers.steady ?? timers.now)();
  const levelling = createLevelling();
  let leader = false;
  let sound: PlaybackSound = DEFAULT_SOUND;
  let ducked = false;
  let current: Deck | null = null;
  /** Tracks being left: playing on until the next one sounds, or fading out. */
  const leaving = new Set<{ deck: Deck; fading: boolean }>();
  let blocked = false;
  let lastReport = 0;
  let lastTick = 0;
  let disposed = false;
  let tickTimer: TimerHandle | null = null;

  const report = (r: PlaybackReport): void => {
    if (leader) deps.report(r);
  };
  const positionReport = (deck: Deck): void => {
    lastReport = steady();
    const durationSec = deck.media.duration();
    report({ type: "position", seq: deck.seq, positionSec: Math.max(0, deck.media.position()), ...(durationSec === null ? {} : { durationSec }) });
  };
  const setBlocked = (next: boolean): void => {
    if (next === blocked) return;
    blocked = next;
    deps.onBlocked?.(next);
  };
  const after = (seconds: number, run: () => void): TimerHandle => timers.set(run, seconds * 1000 + 50);

  // ---------------------------------------------------------------- levels

  const applyVolume = (volume: number): void => graph.volume.to(volume, FADE.volume);
  const applyDuck = (): void => {
    const level = ducked ? Math.max(0, 1 - sound.duckBy) : 1;
    if (graph.duck.target() !== level) graph.duck.to(level, sound.duckFadeSec);
  };
  const levelOf = (deck: Deck): number => (sound.levelling ? dbToGain(deck.loudness.gainDb()) : 1);

  function applySound(next: PlaybackSound): void {
    const switched = next.levelling !== sound.levelling;
    sound = next;
    applyDuck();
    if (switched) for (const deck of allDecks()) deck.media.level.to(levelOf(deck), FADE.level);
  }

  const allDecks = (): Deck[] => [...(current ? [current] : []), ...[...leaving].map((l) => l.deck)];

  /** While a track without a tag plays, its level follows what has been measured, too slowly to be heard. */
  function followLoudness(seconds: number): void {
    if (!sound.levelling) return;
    for (const deck of allDecks()) {
      if (!deck.sounding) continue;
      deck.loudness.add(deck.media.meanSquare(), seconds);
      const ramp = deck.media.level;
      const want = levelOf(deck);
      const have = ramp.target();
      const apart = 20 * Math.log10(want / have);
      if (Math.abs(apart) < 0.5) continue;
      const step = Math.sign(apart) * Math.min(Math.abs(apart), LEVEL_DB_PER_SEC);
      if (ramp.value() === have) ramp.to(have * dbToGain(step), 1);
    }
  }

  // ---------------------------------------------------------------- decks

  function dispose(deck: Deck): void {
    deck.step++;
    deck.sounding = false;
    deck.media.dispose();
  }

  /** Fades a track out and lets it go. `at`: the moment, on the audio clock, when that starts. */
  function fadeOut(deck: Deck, seconds: number, at?: number): void {
    const entry = [...leaving].find((l) => l.deck === deck) ?? { deck, fading: false };
    leaving.add(entry);
    entry.fading = true;
    deck.step++;
    if (!deck.sounding || deck.ended) {
      leaving.delete(entry);
      dispose(deck);
      return;
    }
    deck.media.fade.to(0, seconds, at);
    after(seconds, () => {
      leaving.delete(entry);
      dispose(deck);
    });
  }

  /** The tracks still at full, waiting for the next one to sound. */
  const held = (): Deck[] => [...leaving].filter((l) => !l.fading).map((l) => l.deck);
  /** What a track that follows on still waits for: those before it that are still heard. */
  const waitingFor = (deck: Deck): Deck[] => (deck.follows ? held().filter((o) => o.sounding && !o.ended && !o.failed) : []);

  function open(c: Extract<PlaybackCommand, { type: "load" }>): Deck {
    const deck: Deck = {
      seq: c.seq,
      url: c.url,
      media: graph.deck(c.url, c.positionSec, {
        ready() {
          deck.ready = true;
          deck.moved = { position: deck.media.position(), at: steady() };
          if (deck === current && deck.wanted) void start(deck);
        },
        ended() {
          deck.ended = true;
          deck.sounding = false;
          if (deck === current) report({ type: "ended", seq: deck.seq });
          else forget(deck);
        },
        failed: (detail) => fail(deck, detail),
      }),
      loudness: levelling.track(c.url, c.gainDb ?? null),
      wanted: c.playing,
      from: { sec: c.positionSec, at: steady() },
      ready: false,
      sounding: false,
      ended: false,
      failed: false,
      step: 0,
      follows: c.follows === true,
      openedAt: steady(),
      moved: { position: 0, at: steady() },
    };
    return deck;
  }

  /** A track being left that ended or failed by itself. The one after it, if it waited, loaded, for this moment, starts. */
  function forget(deck: Deck): void {
    for (const entry of leaving) if (entry.deck === deck) leaving.delete(entry);
    dispose(deck);
    const next = current;
    if (next?.follows && next.ready && next.wanted && !next.sounding && !next.failed && waitingFor(next).length === 0) void start(next, FADE.follow);
  }

  function fail(deck: Deck, detail: string): void {
    if (deck.failed) return;
    if (deck !== current) return forget(deck);
    deck.failed = true;
    deck.sounding = false;
    report({ type: "error", seq: deck.seq, detail: detail.slice(0, 200) });
  }

  /** How long this track takes to come in, and the ones before it to leave. */
  function crossSeconds(deck: Deck, old: readonly Deck[]): number {
    if (old.length === 0) return deck.from.sec > SEEK_SEC ? FADE.resume : FADE.start;
    if (sound.crossfadeSec <= 0) return FADE.skip;
    // Never longer than what is left of the old one, nor than half of the new one.
    const left = old.map((o) => (o.media.duration() ?? Infinity) - o.media.position());
    return Math.max(FADE.skip, Math.min(sound.crossfadeSec, ...left, (deck.media.duration() ?? Infinity) / 2));
  }

  /** Makes the current track sound. Called when it has loaded, and when it is told to play on. */
  async function start(deck: Deck, fade?: number): Promise<void> {
    const step = ++deck.step;
    const stale = (): boolean => disposed || deck !== current || deck.step !== step || !deck.wanted;
    if (!deck.ready) return; // ready() starts it
    // It follows on: not over the track before it, which still plays. That one's end, or its failing, starts it (forget).
    const before = fade === undefined ? waitingFor(deck).at(-1) : undefined;
    if (before) return deck.media.lineUp(before.media);
    if (!(await graph.wake())) {
      if (!stale()) setBlocked(true);
      return;
    }
    if (stale()) return;
    if (deck.follows && (fade === undefined || fade === FADE.follow)) {
      // Up before it plays, so its first notes are not lost to a fade that starts once play() has answered.
      deck.media.level.to(levelOf(deck), 0);
      deck.media.fade.to(1, FADE.follow);
    }
    // Joining a song: it went on while this page was getting ready. A track from its beginning keeps its first notes.
    const from = deck.from.sec > SEEK_SEC ? deck.from.sec + (steady() - deck.from.at) / 1000 : deck.from.sec;
    if (Math.abs(deck.media.position() - from) > SEEK_SEC) deck.media.seek(from);
    try {
      await deck.media.play();
    } catch (err) {
      if (stale()) return;
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError") return setBlocked(true);
      if (name === "AbortError") return; // told something else meanwhile
      return fail(deck, `play: ${name}`);
    }
    if (stale()) {
      if (deck === current && !deck.wanted) deck.media.pause();
      return;
    }
    setBlocked(false);
    deck.follows = false;
    const old = held().filter((o) => o.sounding && !o.ended);
    const seconds = fade ?? crossSeconds(deck, old);
    const at = graph.now() + AHEAD_SEC;
    if (!deck.sounding) deck.media.level.to(levelOf(deck), 0);
    deck.sounding = true;
    deck.moved = { position: deck.media.position(), at: steady() };
    deck.media.fade.to(1, seconds, at);
    for (const o of held()) fadeOut(o, seconds, at);
    lastReport = steady();
    report({ type: "started", seq: deck.seq, positionSec: Math.max(0, deck.media.position()) });
  }

  function playOn(deck: Deck, positionSec: number): void {
    deck.wanted = true;
    deck.from = { sec: positionSec, at: steady() };
    const again = deck.ended;
    deck.ended = false;
    if (deck.ready && (again || Math.abs(deck.media.position() - positionSec) > SEEK_SEC)) deck.media.seek(positionSec);
    if (deck.sounding && deck.media.fade.target() === 1) return;
    // One that was to follow on and never sounded begins as it would have, first notes and all.
    void start(deck, again ? FADE.start : deck.follows ? undefined : FADE.resume);
  }

  function hold(deck: Deck, positionSec: number): void {
    deck.wanted = false;
    deck.from = { sec: positionSec, at: steady() };
    const step = ++deck.step;
    for (const o of held()) fadeOut(o, FADE.pause); // the next track was still on its way: the old one stops too
    if (!deck.sounding) {
      // It was to follow on: its volume may be up already and its first moment on its way, so it is stopped now. Nothing
      // of it has been heard, so it begins from its beginning when it plays on.
      if (deck.follows && deck.ready && !deck.ended && !deck.failed) {
        deck.media.fade.to(0, FADE.follow);
        deck.media.pause();
        deck.media.seek(positionSec > SEEK_SEC ? positionSec : 0);
      }
      return;
    }
    deck.media.fade.to(0, FADE.pause);
    after(FADE.pause, () => {
      if (deck.step !== step) return; // playing again
      deck.media.pause();
      deck.sounding = false;
      // Plays on from where it was paused, not from where the fade ended.
      deck.media.seek(positionSec);
    });
  }

  // ---------------------------------------------------------------- commands

  function load(c: Extract<PlaybackCommand, { type: "load" }>): void {
    const same = current !== null && !current.failed && current.url === c.url && (current.seq === c.seq || stillThere(current, c));
    if (same && current) {
      const deck = current;
      deck.seq = c.seq;
      if (!c.playing) {
        if (deck.wanted) hold(deck, c.positionSec);
        return;
      }
      if (deck.ended) {
        // It ended while nobody was listening: say so now, rather than play the end again.
        if (c.positionSec > SEEK_SEC) report({ type: "ended", seq: deck.seq });
        else playOn(deck, c.positionSec);
        return;
      }
      if (deck.ready && Math.abs(deck.media.position() - c.positionSec) > DRIFT_SEC) deck.media.seek(c.positionSec);
      if (!deck.wanted) return playOn(deck, c.positionSec);
      if (deck.sounding) positionReport(deck);
      return;
    }
    const before = current;
    current = open(c);
    if (!c.playing) for (const o of held()) fadeOut(o, FADE.skip);
    if (!before) return;
    if (!before.sounding || before.ended || before.failed) {
      dispose(before);
      return;
    }
    // Two tracks overlap at most: one already on its way out makes room.
    for (const l of leaving) if (l.fading) l.deck.media.fade.to(0, FADE.pause);
    if (c.playing && before.wanted) leaving.add({ deck: before, fading: false });
    else fadeOut(before, FADE.skip);
  }

  /** The Core came back (its count started again) and wants the track that is still playing, at the same place. */
  function stillThere(deck: Deck, c: Extract<PlaybackCommand, { type: "load" }>): boolean {
    return deck.sounding && Math.abs(deck.media.position() - c.positionSec) <= DRIFT_SEC;
  }

  function silence(): void {
    const deck = current;
    current = null;
    if (deck) fadeOut(deck, FADE.skip);
    for (const o of held()) fadeOut(o, FADE.skip);
    setBlocked(false);
  }

  function tick(): void {
    const now = steady();
    const seconds = Math.min(1, (now - lastTick) / 1000);
    lastTick = now;
    followLoudness(seconds);
    const deck = current;
    if (!deck || deck.failed || deck.ended || !deck.wanted) return;
    if (!deck.ready) {
      if (now - deck.openedAt > LOAD_TIMEOUT_MS) fail(deck, "took too long to load");
      return;
    }
    if (deck.follows && !deck.sounding) {
      // Waiting to follow on. A track before it that stands still (a network file that stopped coming) never ends,
      // so after FOLLOW_STUCK_MS this one starts anyway, fading that one out.
      const before = waitingFor(deck);
      for (const o of before) {
        const at = o.media.position();
        if (at !== o.moved.position || !graph.running()) o.moved = { position: at, at: now };
      }
      if (before.length > 0 && before.every((o) => now - o.moved.at > FOLLOW_STUCK_MS)) {
        deck.follows = false;
        void start(deck);
      }
      return;
    }
    if (!deck.sounding) return;
    const position = deck.media.position();
    if (position !== deck.moved.position || !graph.running()) deck.moved = { position, at: now };
    else if (now - deck.moved.at > STALL_MS) return fail(deck, "stood still");
    if (now - lastReport >= REPORT_MS) positionReport(deck);
  }

  function loop(): void {
    tick();
    if (!disposed) tickTimer = timers.set(loop, TICK_MS);
  }
  lastTick = steady();
  tickTimer = timers.set(loop, TICK_MS);

  return {
    command(c) {
      switch (c.type) {
        case "role": {
          const took = c.leader && !leader;
          leader = c.leader;
          if (!took || !current) return;
          if (current.ended) report({ type: "ended", seq: current.seq });
          else if (current.sounding) positionReport(current);
          return;
        }
        case "load":
          ducked = c.ducked;
          applyVolume(c.volume);
          applySound(c.sound);
          return load(c);
        case "play":
          if (current?.seq === c.seq) playOn(current, c.positionSec);
          return;
        case "pause":
          if (current?.seq === c.seq) hold(current, c.positionSec);
          return;
        case "seek":
          if (current?.seq !== c.seq) return;
          current.from = { sec: c.positionSec, at: steady() };
          current.ended = false;
          if (current.ready) current.media.seek(c.positionSec);
          if (current.sounding) positionReport(current);
          else if (current.wanted) void start(current);
          return;
        case "volume":
          return applyVolume(c.volume);
        case "duck":
          ducked = c.ducked;
          return applyDuck();
        case "sound":
          return applySound(c.sound);
        case "card":
          return; // the now-playing card is the overlay's
        case "idle":
          ducked = c.ducked;
          applyVolume(c.volume);
          applySound(c.sound);
          // The next track is being found: what plays now plays on until it comes.
          if (c.reason !== "loading") silence();
          return;
      }
    },
    silence,
    busy: () => leaving.size > 0 || (current !== null && current.wanted && !current.ended && !current.failed),
    clicked() {
      if (!blocked || !current || !current.wanted) return;
      void start(current);
    },
    dispose() {
      disposed = true;
      if (tickTimer !== null) timers.clear(tickTimer);
      for (const deck of allDecks()) dispose(deck);
      leaving.clear();
      current = null;
    },
  };
}
