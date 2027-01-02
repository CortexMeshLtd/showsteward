/**
 * The music page's sound, on the Web Audio API. Only wiring: what plays and when is engine.ts.
 *
 *   deck: <audio> -> level (loudness levelling) -> fade ─┐
 *   deck: <audio> -> level -> fade ──────────────────────┴-> duck ─┬-> volume -> ceiling -> output (`connectOut`)
 *                         `input` (the web player) ───┘            └-> ceiling -> the mixer (decision 81), which gives it its volume
 *                                               test tone ───────────> both ceilings
 *
 * The app's own Listen player (`quiet`) takes an element's sound without Windows seeing it (quiet-source.ts).
 *
 * Why it never clips: level, volume and duck are never above 1, and of two decks that cross over, the
 * one's fade goes down in a straight line exactly as the other's goes up, so together they are never
 * above 1 either. That leaves files that go over full scale by themselves (a lossy file can, by a
 * little), which the ceiling rounds off: it passes everything up to -0.9 dB through untouched and
 * bends what is above so that nothing ever leaves over full scale.
 *
 * A track that is still being made (Plex converting it) comes with no length and can't be skipped in. Asking
 * for a piece further on waits until it is whole; then the same address is loaded again, and can.
 *
 * An <audio> element streams a track and can seek in it, so a long one is never decoded into memory.
 */
import { elementSource, loadCushion, quietSource, type Source } from "./quiet-source.js";
import { createRamp, type Ramp } from "./ramp.js";

export interface DeckEvents {
  /** Enough has loaded to play from where it was told to. */
  ready(): void;
  ended(): void;
  /** It will not load or play. `detail` is for the log. */
  failed(detail: string): void;
}

/** One track's player and its two volumes. */
export interface GraphDeck {
  readonly fade: Ramp;
  readonly level: Ramp;
  /** Rejects with the browser's own error ("NotAllowedError" when a page may not make sound yet). */
  play(): Promise<void>;
  /** It has loaded and will follow on from `before`: gets ready to, where that makes the join shorter. play() still starts it. */
  lineUp(before: GraphDeck): void;
  pause(): void;
  seek(positionSec: number): void;
  position(): number;
  /** null until known, or for a stream without an end. */
  duration(): number | null;
  /** The weighted mean square now, summed over the channels, before any of the volumes. 0 when nothing sounds. */
  meanSquare(): number;
  dispose(): void;
}

export interface MusicGraph {
  readonly context: AudioContext;
  /** Anything else that plays as music joins here: volume, duck and ceiling then apply to it as to a track. */
  readonly input: AudioNode;
  /** The audio clock, in seconds. */
  now(): number;
  readonly volume: Ramp;
  readonly duck: Ramp;
  deck(url: string, positionSec: number, events: DeckEvents): GraphDeck;
  /** Sound comes out now. */
  running(): boolean;
  /** True once the browser lets this page make sound. Asks for it if not. */
  wake(): Promise<boolean>;
  /** A soft tone at its own level. Resolves when it has ended: false when the page could not make a sound. */
  tone(ms: number): Promise<boolean>;
  /** "" for the computer's default device. Rejects when the device is not there, or the music was sounding and no longer does. */
  setOutput(deviceId: string): Promise<void>;
}

/** Joining such a track in the middle waits this long for it to be whole, then it plays from where it can. */
const JOIN_WAIT_MS = 10_000;
/** Before each try to wake a context whose device failed: one that goes on failing must not be tried without a pause. */
const WAKE_AGAIN_MS = 1_000;
/** Too close to bother: the place after a pause, or a start that was asked for a moment ago, which would have a track still arriving wait for its end. */
const NEAR_SEC = 1;

const TONE_HZ = 440;
/** Soft: about -20 dB. */
const TONE_GAIN = 0.1;
const TONE_FADE_SEC = 0.15;

/** Full scale without a bend, and the highest input the curve covers (+6 dB). */
const KNEE = 0.9;
const CEILING_RANGE = 2;

/** The ceiling's curve over -2..2: a straight line to the knee, then a bend that nears 1 and never passes it. */
export function ceilingCurve(points = 8193): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(points);
  const room = 1 - KNEE;
  for (let i = 0; i < points; i++) {
    const x = ((i / (points - 1)) * 2 - 1) * CEILING_RANGE;
    const size = Math.abs(x);
    curve[i] = Math.sign(x) * (size <= KNEE ? size : KNEE + room * Math.tanh((size - KNEE) / room) * 0.999);
  }
  return curve;
}

export interface MusicGraphOptions {
  /** The app's own Listen player. */
  quiet?: boolean;
  doc?: Document;
  /** Where all the page's sound leaves it (mixer-link/outlet.ts). `full`: the same before its volume. Default: `last` to the context's own output. */
  connectOut?: (last: AudioNode, context: AudioContext, full: AudioNode) => void;
}

export function createMusicGraph(context: AudioContext, options: MusicGraphOptions = {}): MusicGraph {
  const { quiet = false, doc = document, connectOut = (last, to) => void last.connect(to.destination) } = options;
  const cushioned = quiet ? loadCushion(context) : null;
  const now = (): number => context.currentTime;
  const gain = (): GainNode => context.createGain();

  /** The last of each way out. */
  function way(): { in: GainNode; out: WaveShaperNode } {
    const scale = gain();
    scale.gain.value = 1 / CEILING_RANGE; // the curve's range is -1..1 to the browser
    const ceiling = context.createWaveShaper();
    ceiling.curve = ceilingCurve();
    scale.connect(ceiling);
    return { in: scale, out: ceiling };
  }
  const [own, full] = [way(), way()];
  connectOut(own.out, context, full.out);

  const duckNode = gain();
  const volumeNode = gain();
  duckNode.connect(volumeNode).connect(own.in);
  duckNode.connect(full.in);

  /** Hears a deck as BS.1770 weighs it, for levelling. Nothing comes out of it. */
  function meter(source: AudioNode): { read(): number; dispose(): void } {
    const shelf = context.createBiquadFilter();
    shelf.type = "highshelf";
    shelf.frequency.value = 1500;
    shelf.gain.value = 4;
    const low = context.createBiquadFilter();
    low.type = "highpass";
    low.frequency.value = 38;
    low.Q.value = -6; // in decibels: 0.5
    const split = context.createChannelSplitter(2);
    const ears = [context.createAnalyser(), context.createAnalyser()];
    source.connect(shelf).connect(low).connect(split);
    ears.forEach((ear, channel) => {
      ear.fftSize = 8192;
      split.connect(ear, channel);
    });
    const samples = new Float32Array(8192);
    return {
      read() {
        let sum = 0;
        for (const ear of ears) {
          ear.getFloatTimeDomainData(samples);
          let square = 0;
          for (const s of samples) square += s * s;
          sum += square / samples.length;
        }
        return sum;
      },
      dispose: () => [source, shelf, low, split, ...ears].forEach((node) => node.disconnect()),
    };
  }

  const sources = new WeakMap<GraphDeck, Source>();

  /** It has made sound, and from then on it is meant to run. */
  let woken = false;
  let waking = false;
  const running = (): boolean => context.state === "running";

  async function wake(): Promise<boolean> {
    // Without a click the browser may never answer resume(), so it is not waited for long.
    if (!running()) await Promise.race([context.resume().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 1000))]);
    woken ||= running();
    return running();
  }
  // The browser puts a context to sleep when its device goes, and never wakes it by itself.
  context.addEventListener("statechange", () => {
    if (!woken || waking || running()) return;
    waking = true;
    const again = (): void => {
      if (context.state === "closed") return;
      void wake().then((ok) => {
        waking = !ok;
        if (!ok) setTimeout(again, WAKE_AGAIN_MS);
      });
    };
    setTimeout(again, WAKE_AGAIN_MS);
  });

  return {
    context,
    input: duckNode,
    now,
    volume: createRamp(volumeNode.gain, now, 1),
    duck: createRamp(duckNode.gain, now, 1),

    deck(url, positionSec, events) {
      const media = doc.createElement("audio");
      media.preload = "auto";
      const sound = cushioned ? quietSource(context, media, cushioned) : elementSource(context, media);
      const source = sound.node;
      const levelNode = gain();
      const fadeNode = gain();
      // Two channels whatever the file has: a mono track is heard on both sides, and measured on both.
      levelNode.channelCount = 2;
      levelNode.channelCountMode = "explicit";
      source.connect(levelNode).connect(fadeNode).connect(duckNode);
      const stereo = gain();
      stereo.channelCount = 2;
      stereo.channelCountMode = "explicit";
      source.connect(stereo);
      const ear = meter(stereo);
      let gone = false;
      let told = false;
      /** A place to go to once the track is whole; and, once it is being loaded again, until it is there. */
      let skipTo: number | null = positionSec > NEAR_SEC ? positionSec : null;
      let reloading = false;
      let asking = false;
      /** It has played to its end, and a quiet one's sound ended with it: only loading it again brings it back. */
      let spent = false;
      let joining: ReturnType<typeof setTimeout> | null = null;
      const on = (type: string, run: () => void): void => media.addEventListener(type, () => !gone && run());
      /** A track still arriving has no end yet, and Chromium says it can go anywhere in it: there it would fall silent until the rest has come. */
      const canGoTo = (to: number): boolean => {
        for (let i = 0; i < media.seekable.length; i++)
          if (to >= media.seekable.start(i) && media.seekable.end(i) > 0 && media.seekable.end(i) < Infinity && to <= media.seekable.end(i) + 1) return true;
        return false;
      };
      /** Waits until the track is whole, and loads it again at the place asked for last. */
      async function whenWhole(): Promise<void> {
        if (asking) return;
        asking = true;
        // Any piece but the first means "skipping", and is answered once the rest is here.
        const whole = await fetch(url, { headers: { Range: "bytes=1-1" }, cache: "no-store" }).then(
          (answer) => {
            // What is in it isn't wanted. Left unread, the browser would keep it on its way.
            void answer.body?.cancel().catch(() => undefined);
            return answer.status === 206;
          },
          () => false,
        );
        asking = false;
        if (gone || skipTo === null) return;
        if (!whole) {
          skipTo = null; // it plays on from where it is
          return tell();
        }
        loadAgain(skipTo);
      }
      function loadAgain(at: number): void {
        const playing = !media.paused;
        skipTo = at;
        reloading = true;
        spent = false;
        media.src = url;
        if (playing) void media.play().catch(() => undefined);
      }
      function tell(): void {
        if (joining !== null) clearTimeout(joining);
        joining = null;
        if (told) return;
        told = true;
        events.ready();
      }
      on("loadedmetadata", () => {
        if (skipTo === null) return;
        if (canGoTo(skipTo) || reloading) {
          media.currentTime = skipTo;
          skipTo = null;
          reloading = false;
          if (joining !== null) clearTimeout(joining);
          joining = null;
          return;
        }
        joining = setTimeout(() => !gone && tell(), JOIN_WAIT_MS);
        void whenWhole();
      });
      on("canplay", () => {
        if (joining === null && !reloading) tell();
      });
      on("ended", () => {
        spent = quiet;
        events.ended();
      });
      on("error", () => events.failed(`media error ${media.error?.code ?? "?"}: ${(media.error?.message ?? "").slice(0, 120)}`));
      media.src = url;
      const made: GraphDeck = {
        fade: createRamp(fadeNode.gain, now, 0),
        level: createRamp(levelNode.gain, now, 1),
        play() {
          if (spent) loadAgain(0);
          return sound.play();
        },
        lineUp(before) {
          const other = sources.get(before);
          if (other && !gone && told && skipTo === null && !reloading) sound.lineUp(other);
        },
        pause: () => sound.pause(),
        seek(to) {
          if (reloading || asking) {
            skipTo = to;
            return;
          }
          if (spent) return loadAgain(to);
          if (media.readyState === 0 || canGoTo(to)) {
            skipTo = null;
            media.currentTime = to;
          } else if (Math.abs(media.currentTime - to) > NEAR_SEC) {
            skipTo = to;
            void whenWhole();
          }
        },
        position: () => (reloading && skipTo !== null ? skipTo : media.currentTime),
        duration: () => (Number.isFinite(media.duration) && media.duration > 0 ? media.duration : null),
        meanSquare: () => (media.paused ? 0 : ear.read()),
        dispose() {
          if (gone) return;
          gone = true;
          if (joining !== null) clearTimeout(joining);
          media.pause(); // not sound.pause(): what a spent one has in hand still comes out
          media.removeAttribute("src");
          media.load(); // lets go of the connection
          ear.dispose();
          const letGo = (): void => {
            sound.dispose();
            source.disconnect();
            levelNode.disconnect();
            fadeNode.disconnect();
          };
          // One that played to its end has its last moment still to come out.
          if (spent) setTimeout(letGo, sound.behindMs);
          else letGo();
        },
      };
      sources.set(made, sound);
      return made;
    },

    running,
    wake,

    async tone(ms) {
      if (!(await wake())) return false;
      const start = now() + 0.05;
      const end = start + ms / 1000;
      const oscillator = context.createOscillator();
      oscillator.frequency.value = TONE_HZ;
      const level = gain();
      level.gain.setValueAtTime(0, start);
      level.gain.linearRampToValueAtTime(TONE_GAIN, start + TONE_FADE_SEC);
      level.gain.setValueAtTime(TONE_GAIN, end - TONE_FADE_SEC);
      level.gain.linearRampToValueAtTime(0, end);
      oscillator.connect(level).connect(own.in);
      level.connect(full.in);
      oscillator.start(start);
      oscillator.stop(end);
      await new Promise((resolve) => oscillator.addEventListener("ended", resolve, { once: true }));
      level.disconnect();
      return running();
    },

    async setOutput(deviceId) {
      await (context as AudioContext & { setSinkId(id: string): Promise<void> }).setSinkId(deviceId);
      // A new device does not wake a context that went to sleep with the old one.
      if (woken && !(await wake())) throw new Error("no sound comes out of this device");
    },
  };
}
