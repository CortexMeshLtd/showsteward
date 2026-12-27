/**
 * The sound of an <audio> element that nothing else hears, for the app's own Listen player.
 *
 * Why: an element that can be heard makes a Windows media session. The window process has only one, which
 * the web player (S-M17) needs, and the keyboard's media keys would pause the element behind the player's
 * back. A muted one makes none (measured), and captureStream() gives its sound as if it were not muted.
 *
 * Why not createMediaStreamSource, which is meant for this: its buffer is too small for an element, and
 * every ten seconds or so about 30 ms of the sound were missing. The captured samples themselves are whole
 * (both measured), so they are read here and played by page/cushion.js, which keeps CUSHION_MS in hand.
 * The samples come at the file's own rate, so those of most music (44,100 a second) are changed to the
 * context's on the way (resample.ts). The browser's node is still used where this can't be done: an old browser.
 *
 * One track following on from another (`lineUp`): an element takes some 80 ms from play() to its first sample, and
 * hands over up to 100 ms of silence of its own after a file's last sample before it says "ended"; together they
 * were heard as a gap of 80 to 100 ms (measured). So the next one is played a moment beforehand, into a cushion that
 * keeps it, and paused; that silence is left out; and the cushion of the one before says at which sample it runs
 * dry, which is where the next one begins. Where the rate is changed, each sound reaches half a millisecond past its two
 * ends (resample.ts), so the two overlap by that much and add up to what one file of both would be. The one before then
 * ends between two samples, as a rule, so the next one is kept as it is in its file, and changed once that moment is known.
 */
import { createResampler, type Resampler } from "./resample.js";

export interface Source {
  readonly node: AudioNode;
  /** Resolves once it sounds. */
  play(): Promise<void>;
  /** Stops. One lined up, or just starting after the one before, also forgets what it had in hand: play() starts it afresh. */
  pause(): void;
  /** The sound may still come out this long after the element has played it. */
  readonly behindMs: number;
  /** Gets ready to begin at the very moment `before` runs out; play() is then called when `before` has ended. Where it can't be done, nothing. */
  lineUp(before: Source): void;
  /** Its sound's last moment, for the one lined up after it. null: this source can't say. */
  readonly tail: Tail | null;
  dispose(): void;
}

export interface Tail {
  ended(): boolean;
  /** Told the audio clock's sample at which the sound runs out, and again if that moves. */
  onEnds(listener: (frame: number) => void): void;
}

/**
 * Enough for the next track to be told in time where this one ends. That takes two goes of the audio thread, and an output with
 * a long delay (Bluetooth headphones) has it work in goes of 40 to 60 ms: with 120 in hand the next one began 50 ms late (measured).
 */
const CUSHION_MS = 240;
/** Kept in hand of a track lined up: more than a cushion, as some is used up while its element starts again. */
const PRIME_MS = 360;
/** Its element is started again no sooner than this before its first sample is heard, so what is in hand doesn't grow from track to track. */
const RESUME_MS = 40;
/** Silence this near a file's end may be the element's own, so it is kept back until there is more sound, or the end. */
const NEAR_END_SEC = 0.1;
/** The one before says when it runs out at once, unless the audio thread stands still. */
const TAIL_WAIT_MS = 300;
/** One stopped as it starts is let go this much later, when the fade that hides it (engine.ts FADE.follow) is over. */
const LET_GO_MS = 30;
/** cushion.js never holds more than this. */
const MOST_HELD_MS = CUSHION_MS * 4;

/** In Chromium; not in the browser types. */
interface TrackProcessor {
  readonly readable: ReadableStream<AudioData>;
}
type TrackProcessorClass = new (init: { track: MediaStreamTrack }) => TrackProcessor;

/** Must have loaded before the first track; a page that can't have it gets the browser's own node. */
export function loadCushion(context: AudioContext): Promise<boolean> {
  return context.audioWorklet.addModule("cushion.js").then(
    () => "MediaStreamTrackProcessor" in globalThis,
    () => false,
  );
}

export function quietSource(context: AudioContext, media: HTMLAudioElement, cushioned: Promise<boolean>): Source {
  media.muted = true;
  const out = context.createGain();
  const stream = (media as HTMLAudioElement & { captureStream(): MediaStream }).captureStream();
  let cushion: AudioWorkletNode | null = null;
  let plain: AudioNode | null = null;
  let taken: MediaStreamTrack | null = null;
  let gone = false;
  /** Lined up after this one: its element has been played into its cushion, which keeps it. */
  let after: Tail | null = null;
  /** One lined up whose rate is to be changed: what it has so far, as in its file, until it has begun. `laid`: it is in the cushion. */
  let raw: Float32Array<ArrayBuffer>[][] | null = null;
  let laid = false;
  /** The moment it begins at, in samples (seldom a whole number), once the one before has said. */
  let begins: number | null = null;
  let told = (): void => undefined;
  /** From lineUp until play() has worked. */
  let linedUp = false;
  /** Goes up when it is stopped, so that what waited goes no further. */
  let turn = 0;
  let reading: ReadableStreamDefaultReader<AudioData> | null = null;
  let ended = false;
  let ends: number | null = null;
  let onEnds: ((frame: number) => void) | null = null;
  /** Silence near the end, not handed on yet. */
  let kept: Float32Array<ArrayBuffer>[][] = [];
  /** For a file whose rate is not the context's. */
  let resampler: Resampler | null = null;
  /** The sound has stopped near the end, as far as is known. */
  let ending = false;
  /** Its silence handed on to bring out the resampler's last samples: how much, and how far what came of it goes past the sound's own end. */
  let rung = 0;
  let past = 0;

  const usePlain = (track: MediaStreamTrack): void => {
    if (after) {
      // No cushion to keep it in: it starts when it is told to, from its beginning. Its volume is still at nothing.
      after = null;
      media.pause();
      media.currentTime = 0;
    }
    plain?.disconnect();
    plain = context.createMediaStreamSource(new MediaStream([track]));
    plain.connect(out);
  };

  const samplesIn = (ms: number): number => Math.round((context.sampleRate * ms) / 1000);

  async function read(track: MediaStreamTrack): Promise<void> {
    if (!(await cushioned)) {
      if (track === taken && !gone) usePlain(track);
      return;
    }
    const { MediaStreamTrackProcessor: Processor } = globalThis as unknown as { MediaStreamTrackProcessor: TrackProcessorClass };
    const pieces = new Processor({ track }).readable.getReader();
    reading = pieces;
    for (;;) {
      const { value: piece } = await pieces.read();
      if (!piece) return;
      if (track !== taken || gone) {
        piece.close();
        void pieces.cancel();
        return;
      }
      const rate = piece.sampleRate;
      const channels = Array.from({ length: Math.min(2, piece.numberOfChannels) }, (_, planeIndex) => {
        const samples = new Float32Array(piece.numberOfFrames);
        piece.copyTo(samples, { planeIndex, format: "f32-planar" });
        return samples;
      });
      piece.close();
      if (resampler?.from !== rate) resampler = rate === context.sampleRate ? null : createResampler(rate, context.sampleRate);
      hear(channels);
    }
  }

  /** Hands sound on, but keeps back silence near the end until there is more, or the end: then it was the element's own. */
  function hear(channels: Float32Array<ArrayBuffer>[]): void {
    const nearEnd = media.currentTime > media.duration - NEAR_END_SEC;
    const sounds = nearEnd ? Math.max(...channels.map((c) => c.findLastIndex((sample) => sample !== 0))) + 1 : (channels[0]?.length ?? 0);
    if (sounds > 0) {
      for (const silence of kept.splice(0)) give(silence);
      give(channels.map((c) => c.slice(0, sounds)));
      ending = false;
      rung = past = 0;
    }
    if (sounds === channels[0]?.length) return;
    kept.push(ringOut(channels.map((c) => c.slice(sounds))));
    sayEnding();
  }

  /** Said now rather than at "ended", so the one lined up knows in good time. More sound after all only moves it. */
  function sayEnding(): void {
    if (!ending) cushion?.port.postMessage("ending");
    ending = true;
  }

  /** Hands on as much of the silence after the sound as brings out the resampler's last samples. Answers the rest. */
  function ringOut(silence: Float32Array<ArrayBuffer>[]): Float32Array<ArrayBuffer>[] {
    const many = resampler ? Math.min(resampler.tail - rung, silence[0]?.length ?? 0) : 0;
    if (!resampler || many <= 0) return silence;
    if (rung === 0) past = -resampler.owed();
    rung += many;
    past += give(silence.map((c) => c.slice(0, many)));
    return silence.map((c) => c.slice(many));
  }

  /** Hands sound to the cushion. Answers how many samples that made. */
  function give(piece: Float32Array<ArrayBuffer>[]): number {
    if (raw && resampler) {
      raw.push(piece);
      if (!laid) {
        makeCushion();
        if (raw.reduce((n, p) => n + (p[0]?.length ?? 0), 0) >= (resampler.from * PRIME_MS) / 1000) media.pause();
        if (begins !== null) layDown(begins);
        return 0;
      }
    }
    return send(resampler ? resampler.next(piece) : piece);
  }

  /** It begins at this moment: null for now. One whose rate is changed goes into the cushion, changed to begin right there. */
  function layDown(moment: number | null): void {
    const sample = Math.floor(moment ?? 0);
    if (raw && resampler) {
      resampler = createResampler(resampler.from, context.sampleRate, (moment ?? 0) - sample);
      if (laid) cushion?.port.postMessage("clear"); // the one before had more sound after all
      laid = true;
      for (const piece of raw) send(resampler.next(piece));
      if (moment !== null) cushion?.port.postMessage({ start: sample - resampler.lead });
    } else if (moment !== null) cushion?.port.postMessage({ start: Math.round(moment) }); // nothing to one that has begun
  }

  function makeCushion(): AudioWorkletNode {
    if (!cushion) {
      cushion = new AudioWorkletNode(context, "cushion", {
        numberOfInputs: 0,
        outputChannelCount: [2],
        processorOptions: { cushion: samplesIn(CUSHION_MS), prime: samplesIn(PRIME_MS), waiting: after !== null },
      });
      cushion.port.onmessage = ({ data }: MessageEvent<"full" | { ends: number }>) => {
        if (data === "full") {
          if (after) media.pause();
          return;
        }
        ends = data.ends - past;
        onEnds?.(ends);
      };
      cushion.connect(out);
      if (after && begins !== null && !resampler) layDown(begins);
    }
    return cushion;
  }

  function send(channels: Float32Array<ArrayBuffer>[]): number {
    const made = channels[0]?.length ?? 0;
    if (made === 0) return 0;
    makeCushion().port.postMessage(
      channels,
      channels.map((c) => c.buffer),
    );
    return made;
  }

  function letGo(node: AudioWorkletNode): void {
    node.port.onmessage = null;
    node.port.postMessage("stop");
    node.disconnect();
  }

  // Each time the element loads, its sound is a new track.
  const take = (): void => {
    const track = stream.getAudioTracks().at(-1);
    if (!track || track === taken || gone) return;
    taken = track;
    void read(track).catch(() => {
      if (track === taken && !gone) usePlain(track);
    });
  };
  stream.addEventListener("addtrack", take);
  media.addEventListener("canplay", take);
  const clear = (): void => {
    kept = [];
    if (raw) raw = [];
    laid = false;
    resampler = null;
    ending = false;
    rung = past = 0;
    ends = null;
    cushion?.port.postMessage("clear");
  };
  media.addEventListener("seeking", clear);
  media.addEventListener("play", () => {
    ended = false;
    ends = null;
  });
  media.addEventListener("ended", () => {
    ended = true;
    if (resampler) ringOut([new Float32Array(resampler.tail), new Float32Array(resampler.tail)]);
    sayEnding();
    kept = [];
  });

  return {
    node: out,
    behindMs: MOST_HELD_MS,
    get tail() {
      if (!cushion || plain) return null;
      return {
        ended: () => ended,
        onEnds(listener: (frame: number) => void) {
          onEnds = listener;
          if (ends !== null) listener(ends);
        },
      };
    },
    lineUp(before) {
      // A track that has made sound already has a cushion that doesn't wait.
      if (after || cushion || plain || gone || !media.paused || !before.tail) return;
      after = before.tail;
      raw = [];
      linedUp = true;
      const mine = turn;
      after.onEnds((frame) => {
        if (turn !== mine) return;
        if (frame === begins) return;
        begins = frame;
        layDown(frame);
        told();
      });
      void media.play().catch(() => undefined);
    },
    async play() {
      const before = after;
      const mine = turn;
      after = null;
      if (before && cushion) {
        // Told where to begin already, as a rule; its element goes on a little before that.
        if (before.ended() && begins === null)
          await new Promise<void>((resolve) => {
            told = resolve;
            setTimeout(resolve, TAIL_WAIT_MS);
          });
        if (before.ended() && begins !== null) {
          const early = (begins / context.sampleRate - context.currentTime) * 1000 - RESUME_MS;
          if (early > 0) await new Promise((resolve) => setTimeout(resolve, early));
        } else {
          // The one before was stopped, or stands still.
          if (turn === mine && !laid) layDown(null);
          cushion?.port.postMessage("go");
        }
        raw = null;
        if (turn !== mine) throw new DOMException("stopped before it began", "AbortError");
        await media.play();
        if (turn === mine) linedUp = false;
        return;
      }
      linedUp = false;
      const was = media.paused;
      if (was) clear();
      await media.play();
      if (was) await new Promise((resolve) => setTimeout(resolve, CUSHION_MS));
    },
    pause() {
      turn++;
      media.pause();
      if (!linedUp) return;
      linedUp = false;
      after = null;
      raw = null;
      laid = false;
      begins = null;
      kept = [];
      told();
      const old = cushion;
      cushion = null;
      if (old) setTimeout(() => letGo(old), LET_GO_MS);
    },
    dispose() {
      gone = true;
      turn++;
      clear();
      onEnds = null;
      if (cushion) letGo(cushion);
      cushion = null;
      raw = null;
      plain?.disconnect();
      void reading?.cancel().catch(() => undefined);
    },
  };
}

/** The element's own sound, as the page in OBS has it. */
export function elementSource(context: AudioContext, media: HTMLAudioElement): Source {
  const node = context.createMediaElementSource(media);
  return { node, behindMs: 0, tail: null, lineUp: () => undefined, play: () => media.play(), pause: () => media.pause(), dispose: () => undefined };
}
