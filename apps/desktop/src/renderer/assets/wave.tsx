/**
 * A sound file's waveform, drawn from the real file: read once (fetched from the window's /assets/<id> and decoded), kept
 * small as an envelope, and shared by every picture of it (the media library, and the sounds pages).
 */
import { useEffect, useLayoutEffect, useState, type ReactElement, type RefObject } from "react";
import { assetPath } from "@showsteward/protocol";
import { waveformPeaks } from "@showsteward/player";

/** The waveform is kept as one peak for every this many ms of the file. */
const ENVELOPE_MS = 5;

/** The file's waveform kept small: the loudest sample in each ENVELOPE_MS. */
export function envelopeOf(channels: readonly ArrayLike<number>[], sampleRate: number): Float32Array {
  const length = Math.min(...channels.map((c) => c.length), Number.POSITIVE_INFINITY);
  if (!Number.isFinite(length) || length <= 0 || sampleRate <= 0) return new Float32Array(0);
  const bins = Math.max(1, Math.ceil(((length / sampleRate) * 1000) / ENVELOPE_MS));
  return Float32Array.from(waveformPeaks(channels, bins));
}

/** `bars` peaks for the part of the file from `fromMs` to `toMs`, from its envelope. */
export function peaksBetween(envelope: ArrayLike<number>, fromMs: number, toMs: number, bars: number): number[] {
  return waveformPeaks([envelope], bars, fromMs / ENVELOPE_MS, Math.ceil(toMs / ENVELOPE_MS));
}

/** The loudest peak, so a quiet file still shows its shape (never less than a little, so silence stays flat). */
export function loudest(envelope: ArrayLike<number>): number {
  let max = 0;
  for (let i = 0; i < envelope.length; i++) max = Math.max(max, envelope[i] ?? 0);
  return Math.max(max, 0.05);
}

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

// ---------- drawing it ----------

const BAR = 2;
const GAP = 2;

/** An element's width in px, kept up to date. */
export function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** The bars for `width` px: how many fit. */
export const barsFor = (width: number): number => Math.max(0, Math.floor((width + GAP) / (BAR + GAP)));

/** Bars for these peaks (0 to 1, against `loudest`), centred in `height`. */
export function WaveBars({
  peaks,
  height,
  loudest,
  className,
}: {
  peaks: readonly number[];
  height: number;
  loudest: number;
  className?: string;
}): ReactElement {
  const width = Math.max(1, peaks.length * (BAR + GAP) - GAP);
  let d = "";
  peaks.forEach((p, i) => {
    // On a square-root scale, as sound editors draw it, so a quiet tail still shows.
    const h = Math.max(1.5, Math.sqrt(Math.min(1, p / loudest)) * height);
    d += `M${i * (BAR + GAP)} ${((height - h) / 2).toFixed(1)}h${BAR}v${h.toFixed(1)}h-${BAR}z`;
  });
  return (
    <svg className={className} width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}
