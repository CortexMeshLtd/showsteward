/**
 * Sound configuration (mock-up S-A09): the numbers and words behind the screen, the timeline's
 * sound clips and "Hear it". Pure.
 *
 * A sound layer plays the part of its file between `trimStartMs` and `trimEndMs` (null: the end of
 * the file), from where it starts on the timeline (a marker, or its own start), and is cut off when
 * its window ends (the layer's end, else the animation's). The player (packages/player) does the
 * playing; these functions say where and for how long, so the screen, the timeline and "Hear it"
 * agree with it.
 */
import { ANIMATION_LIMITS, type AnimationDocument, type Asset, type SoundLayer } from "@showsteward/protocol";
import { waveformPeaks } from "@showsteward/player";
import { lengthWords } from "../../../assets/assets-format.js";

/** The shortest part of a file the trim keeps. */
export const MIN_PLAY_MS = 50;
/** The longest fade the format takes (animation.ts). */
export const MAX_FADE_MS = 10_000;
/** The waveform is kept as one peak for every this many ms of the file. */
export const ENVELOPE_MS = 5;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const whole = (ms: number): number => Math.round(Number.isFinite(ms) ? ms : 0);

// ---------- the part of the file that plays ----------

export interface SoundSpan {
  /** Where in the file it starts and stops, ms. */
  readonly start: number;
  readonly end: number;
  /** end - start. */
  readonly plays: number;
  /** The file's length. */
  readonly file: number;
}

/** S-A09 "Starts at 0.08 s · Plays for 0.99 s · Ends at 1.07 s of 1.30 s". */
export function soundSpan(layer: Pick<SoundLayer, "trimStartMs" | "trimEndMs">, fileMs: number): SoundSpan {
  const file = Math.max(0, whole(fileMs));
  const start = clamp(layer.trimStartMs, 0, file);
  const end = clamp(layer.trimEndMs ?? file, start, file);
  return { start, end, plays: end - start, file };
}

type TrimFields = Pick<SoundLayer, "trimStartMs" | "trimEndMs" | "fadeInMs" | "fadeOutMs">;

/**
 * A new trim from the handles or the typed times: kept inside the file with at least MIN_PLAY_MS
 * between them, the fades no longer than what is left. The end is left open (null, "to the end of
 * the file") when it is the file's end, unless the sound fades out: the player fades out where the
 * sound is cut, so the end has to be written down for the fade to land on it.
 */
export function trimmed(layer: TrimFields, startMs: number, endMs: number, fileMs: number): TrimFields {
  const file = Math.max(MIN_PLAY_MS, whole(fileMs));
  const start = clamp(whole(startMs), 0, file - MIN_PLAY_MS);
  const end = clamp(whole(endMs), start + MIN_PLAY_MS, file);
  const plays = end - start;
  const fadeOutMs = Math.min(layer.fadeOutMs, plays);
  const fadeInMs = Math.min(layer.fadeInMs, plays - fadeOutMs);
  return { trimStartMs: start, trimEndMs: end === file && fadeOutMs === 0 ? null : end, fadeInMs, fadeOutMs };
}

/** The longest a fade can be: what plays, less the other fade, and never more than ten seconds. */
export function fadeRoom(layer: TrimFields, which: "in" | "out", fileMs: number): number {
  const { plays } = soundSpan(layer, fileMs);
  const other = which === "in" ? layer.fadeOutMs : layer.fadeInMs;
  return Math.max(0, Math.min(MAX_FADE_MS, plays - other));
}

/** A new fade in or out. A fade out writes the end down (see `trimmed`). */
export function faded(layer: TrimFields, which: "in" | "out", ms: number, fileMs: number): TrimFields {
  const v = clamp(whole(ms), 0, fadeRoom(layer, which, fileMs));
  if (which === "in") return { ...layer, fadeInMs: v };
  const trimEndMs = v > 0 && layer.trimEndMs === null && fileMs > 0 ? whole(fileMs) : layer.trimEndMs;
  return { ...layer, fadeOutMs: v, trimEndMs };
}

/** How loud the sound is at `t` ms into what plays, 0 to 1, from its fades alone. */
export function fadeGain(t: number, plays: number, fadeInMs: number, fadeOutMs: number): number {
  let g = 1;
  if (fadeInMs > 0 && t < fadeInMs) g = Math.min(g, Math.max(0, t / fadeInMs));
  if (fadeOutMs > 0 && t > plays - fadeOutMs) g = Math.min(g, Math.max(0, (plays - t) / fadeOutMs));
  return g;
}

// ---------- where it sits in the animation ----------

export interface SoundPlace {
  /** When it starts in the animation, ms (its marker's time, if it has one). */
  readonly start: number;
  /** How long it is heard. */
  readonly length: number;
  /** How long the trimmed sound is. */
  readonly plays: number;
  /** How much of it the end of the animation (or of the layer) cuts off. */
  readonly cut: number;
}

/** Where a sound layer sits on the timeline, as the player plays it. `fileMs` null: not known yet. */
export function soundPlace(doc: Pick<AnimationDocument, "markers" | "durationMs">, layer: SoundLayer, fileMs: number | null): SoundPlace {
  const marker = layer.startMarker === null ? undefined : doc.markers.find((m) => m.name === layer.startMarker);
  const start = marker ? marker.t : layer.start;
  const windowEnd = Math.max(start, layer.end ?? doc.durationMs);
  const window = windowEnd - start;
  const plays = fileMs !== null ? soundSpan(layer, fileMs).plays : layer.trimEndMs !== null ? Math.max(0, layer.trimEndMs - layer.trimStartMs) : window;
  const length = Math.min(plays, window);
  return { start, length, plays, cut: Math.max(0, plays - length) };
}

/**
 * S-A09 "Hear it": the animation cut down to this one sound, starting at once, for the player to
 * play in the window exactly as the stream would hear it (trim, fades, volume). Its length is how
 * long the sound is heard in the animation. A sound whose end is left open fades out where the
 * animation cuts it, so when the file ends first, the stream hears no fade, and neither does this.
 */
export function hearDocument(doc: AnimationDocument, layer: SoundLayer, fileMs: number | null): AnimationDocument {
  const place = soundPlace(doc, layer, fileMs);
  const window = Math.max(0, (layer.end ?? doc.durationMs) - place.start);
  const fadeOutMs = layer.trimEndMs === null && fileMs !== null && window > place.plays ? 0 : layer.fadeOutMs;
  const durationMs = clamp(place.length, ANIMATION_LIMITS.minDurationMs, ANIMATION_LIMITS.maxDurationMs);
  const { end: _end, ...rest } = layer;
  return { ...doc, durationMs, markers: [], layers: [{ ...rest, hidden: false, start: 0, startMarker: null, fadeOutMs }] };
}

// ---------- when it starts ----------

export type StartChoice = { readonly kind: "animation" } | { readonly kind: "marker"; readonly name: string } | { readonly kind: "time"; readonly ms: number };

/** S-A09 "Starts": with the animation, at a marker, or at a time the streamer chooses. */
export function startChoice(doc: Pick<AnimationDocument, "markers">, layer: Pick<SoundLayer, "start" | "startMarker">): StartChoice {
  if (layer.startMarker !== null && doc.markers.some((m) => m.name === layer.startMarker)) return { kind: "marker", name: layer.startMarker };
  if (layer.start === 0 && layer.startMarker === null) return { kind: "animation" };
  return { kind: "time", ms: layer.start };
}

/** The layer, starting as chosen; null for a marker that is not there. An end that would now come first is let go of. */
export function withStart(doc: Pick<AnimationDocument, "markers" | "durationMs">, layer: SoundLayer, choice: StartChoice): SoundLayer | null {
  const latest = Math.max(0, doc.durationMs - MIN_PLAY_MS);
  let start: number;
  let startMarker: string | null = null;
  if (choice.kind === "animation") start = 0;
  else if (choice.kind === "time") start = clamp(whole(choice.ms), 0, latest);
  else {
    const marker = doc.markers.find((m) => m.name === choice.name);
    if (!marker) return null;
    start = Math.min(marker.t, latest);
    startMarker = marker.name;
  }
  if (start === layer.start && startMarker === layer.startMarker) return layer;
  const { end, ...rest } = layer;
  return end !== undefined && end > start ? { ...rest, end, start, startMarker } : { ...rest, start, startMarker };
}

// ---------- words ----------

/** "0.08" (seconds, two places), for the trim's times. */
export const seconds = (ms: number): string => (Math.max(0, ms) / 1000).toFixed(2);

/** "0.1 s", or "0.25 s" when a tenth would hide the difference: fades and markers. */
export const secondsWords = (ms: number): string => `${(ms / 1000).toFixed(ms % 100 === 0 ? 1 : 2)} s`;

/** A typed time in seconds: "0.5", "0,5", ".5", "0.5 s", "500 ms". Null when it is not a time. */
export function parseSeconds(text: string): number | null {
  const m = /^\s*(\d*(?:[.,]\d*)?)\s*(ms|s|secs?|seconds?)?\s*$/i.exec(text);
  if (!m || m[1] === undefined || m[1] === "" || m[1] === "." || m[1] === ",") return null;
  const n = Number(m[1].replace(",", "."));
  if (!Number.isFinite(n)) return null;
  return Math.round(m[2]?.toLowerCase() === "ms" ? n : n * 1000);
}

/** S-A09's list: "Built-in · 1.3 s", "Mine · 2.1 s". */
export function soundLine(asset: Pick<Asset, "origin" | "durationMs">): string {
  return [asset.origin === "built-in" ? "Built-in" : "Mine", lengthWords(asset.durationMs)].filter(Boolean).join(" · ");
}

/** S-A09 "Sounds in this animation" (UX-083): a row's start, how long it is heard and how loud. */
export interface SoundRowWords {
  readonly starts: string;
  readonly length: string;
  readonly volume: string;
}

/** "With the animation", `At the marker "hit"` or "At 1.2 s"; "2.9 s"; "80%". `fileMs` null: the file's length is not known yet. */
export function soundRowWords(doc: Pick<AnimationDocument, "markers" | "durationMs">, layer: SoundLayer, fileMs: number | null): SoundRowWords {
  const choice = startChoice(doc, layer);
  const starts =
    choice.kind === "animation" ? "With the animation" : choice.kind === "marker" ? `At the marker "${choice.name}"` : `At ${secondsWords(choice.ms)}`;
  const place = soundPlace(doc, layer, fileMs);
  return { starts, length: `${(place.length / 1000).toFixed(1)} s`, volume: `${Math.round(layer.volume * 100)}%` };
}

/** "The animation ends 0.4 s before this sound does…", when the end of the animation cuts it off. */
export function cutWords(place: SoundPlace): string | null {
  if (place.cut < MIN_PLAY_MS) return null;
  return `The animation ends ${(place.cut / 1000).toFixed(1)} s before this sound does, so its end is cut off. Trim the sound, start it earlier, or make the animation longer.`;
}

// ---------- the waveform ----------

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
