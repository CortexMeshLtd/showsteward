/**
 * Sound in the Studio window (mock-up S-A09 "Here in the Studio it plays through your normal
 * speakers"): the window's audio graph, each file's waveform, and "Hear it".
 *
 * - The audio graph is the one the overlay page uses (@showsteward/player), so a sound played in
 *   the window goes through the same volume, fades and bus as on stream. The editor's stage uses it
 *   too (editor-player.ts), which is what lets its sounds fade as they will on stream.
 * - A file's waveform is read once (fetched from the window's /assets/<id> and decoded), kept small
 *   as an envelope (sound-format.ts), and shared by S-A09 and the timeline's sound clips.
 * - "Hear it" plays the animation cut down to one sound with the real player, so what is heard is
 *   what the stream hears: the trim, the fades, the volume, and where the animation cuts it off.
 *   One thing is heard at a time in the window.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { assetPath, type AnimationDocument, type SoundLayer } from "@showsteward/protocol";
import {
  browserTimers,
  createAudioGraph,
  onFirstGesture,
  playAnimation,
  type AnimationPlayback,
  type AudioContextLike,
  type AudioGraph,
} from "@showsteward/player";
import { envelopeOf, hearDocument, loudest } from "./sound-format.js";

// ---------- the window's audio graph ----------

let graph: AudioGraph | null = null;

/** The Studio window's audio graph, made the first time a sound needs it; null where there is no Web Audio. */
export function windowAudio(): AudioGraph | null {
  if (graph) return graph;
  if (typeof AudioContext === "undefined") return null;
  graph = createAudioGraph({
    createContext: () => new AudioContext() as unknown as AudioContextLike,
    timers: browserTimers(),
    onFirstGesture: onFirstGesture(),
  });
  return graph;
}

const frames = (onFrame: (time: number, delta: number) => void): (() => void) => {
  let last = performance.now();
  let id = requestAnimationFrame(function loop(time) {
    onFrame(time, time - last);
    last = time;
    id = requestAnimationFrame(loop);
  });
  return () => cancelAnimationFrame(id);
};

// ---------- waveforms ----------

export interface Wave {
  /** The file's real length, ms. */
  readonly durationMs: number;
  /** One peak per ENVELOPE_MS. */
  readonly envelope: Float32Array;
  /** Its loudest peak, to draw it at full height. */
  readonly loudest: number;
}

const waves = new Map<string, Promise<Wave>>();

/** Reads and decodes a file once; later calls get the same answer. */
export function loadWave(asset: string): Promise<Wave> {
  let wave = waves.get(asset);
  if (!wave) {
    wave = (async () => {
      const response = await fetch(assetPath(asset));
      if (!response.ok) throw new Error(`The sound file could not be read (${response.status}).`);
      const bytes = await response.arrayBuffer();
      // An offline context decodes without speakers or a click first; a low rate is plenty for a picture.
      const decoder = new OfflineAudioContext(1, 1, 22_050);
      const buffer = await decoder.decodeAudioData(bytes);
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
      const envelope = envelopeOf(channels, buffer.sampleRate);
      return { durationMs: Math.round(buffer.duration * 1000), envelope, loudest: loudest(envelope) };
    })();
    // A failure is not kept, so the next look tries again.
    wave.catch(() => waves.delete(asset));
    waves.set(asset, wave);
  }
  return wave;
}

export type WaveState = { readonly kind: "loading" } | { readonly kind: "ready"; readonly wave: Wave } | { readonly kind: "failed" };

/** A file's waveform, for drawing. */
export function useWave(asset: string | null): WaveState {
  const [state, setState] = useState<{ asset: string | null; state: WaveState }>({ asset, state: { kind: "loading" } });
  useEffect(() => {
    if (asset === null) return;
    let current = true;
    loadWave(asset).then(
      (wave) => current && setState({ asset, state: { kind: "ready", wave } }),
      () => current && setState({ asset, state: { kind: "failed" } }),
    );
    return () => {
      current = false;
    };
  }, [asset]);
  return state.asset === asset ? state.state : { kind: "loading" };
}

// ---------- "Hear it" ----------

export interface Hearing {
  /** What is being heard: a layer id, or a list row's key. */
  readonly key: string;
  /** How far it has got, ms. */
  time(): number;
  readonly lengthMs: number;
}

let hearing: (Hearing & { stop(): void }) | null = null;
const listeners = new Set<() => void>();
const changed = (): void => {
  for (const l of [...listeners]) l();
};

/** Counts every "Hear it" and stop, so one still reading its file knows it has been stopped. */
let turn = 0;

/** Stops whatever "Hear it" is playing, or about to play. */
export function stopHearing(): void {
  turn++;
  const was = hearing;
  hearing = null;
  was?.stop();
  if (was) changed();
}

/**
 * Plays one sound layer of `doc` as the stream would hear it. `fileMs` is the file's length if it
 * is known (it decides how a fade out at the open end of a file is heard); otherwise it is read.
 */
export async function hearSound(key: string, doc: AnimationDocument, layer: SoundLayer, onProblem: (message: string) => void): Promise<void> {
  stopHearing();
  const mine = turn;
  const fileMs = await loadWave(layer.asset).then(
    (w) => w.durationMs,
    () => null,
  );
  if (mine !== turn) return;
  const sound = hearDocument(doc, layer, fileMs);
  const host = document.createElement("div");
  let playback: AnimationPlayback | null = null;
  const entry: Hearing & { stop(): void } = {
    key,
    lengthMs: sound.durationMs,
    time: () => playback?.time() ?? 0,
    stop: () => playback?.stop(),
  };
  hearing = entry;
  changed();
  try {
    playback = playAnimation(host, sound, {
      timers: browserTimers(),
      frames,
      audio: windowAudio(),
      autoplay: true,
      report: onProblem,
      onFinish: () => {
        if (hearing === entry) stopHearing();
      },
    });
  } catch {
    if (hearing === entry) stopHearing();
    onProblem("The sound could not be played.");
  }
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** What "Hear it" is playing now, or null. */
export const useHearing = (): Hearing | null => useSyncExternalStore(subscribe, () => hearing);
