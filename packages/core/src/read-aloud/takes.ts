/**
 * S-32 "Make your own voice": the recording, kept in memory while it is made (a take), and the
 * three checks before it can be used: loud enough, at least 10 seconds of talking, not much noise
 * behind it. A take not finished within 10 minutes is thrown away; at most 40 seconds are kept.
 *
 * The checks look at 20 ms frames: the quiet frames give the noise behind the voice, the loud
 * ones the voice, and frames well above the noise count as talking.
 */
import { randomUUID } from "node:crypto";
import { READ_ALOUD_LIMITS, type TakeCheck } from "@showsteward/protocol";
import { fromPcm16, type Audio } from "./wav.js";

export const TAKE_EXPIRY_MS = 10 * 60 * 1000;
const FRAME_SECONDS = 0.02;
/** The voice's level (the loud frames) must reach this, dBFS. */
export const LOUD_ENOUGH_DB = -32;
/** Talking: at least this far above the noise behind it, dB, and above -50 dBFS. */
const SPEECH_ABOVE_NOISE_DB = 10;
const SPEECH_FLOOR_DB = -50;
/** Quiet behind: the noise at most this, dBFS, and the voice at least this far above it. */
const NOISE_MAX_DB = -42;
const VOICE_OVER_NOISE_DB = 20;

/** Talking with hardly a pause: frames within this of the voice's level still count. */
const SPEECH_BELOW_VOICE_DB = 15;

/** The level a frame must reach to count as talking. */
const speechThreshold = (noise: number, voice: number): number =>
  Math.max(SPEECH_FLOOR_DB, Math.min(noise + SPEECH_ABOVE_NOISE_DB, voice - SPEECH_BELOW_VOICE_DB));

const db = (rms: number): number => (rms > 0 ? 20 * Math.log10(rms) : -120);

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return -120;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))] ?? -120;
}

/** Each 20 ms frame's level, dBFS. */
export function frameLevels(audio: Audio): number[] {
  const size = Math.max(1, Math.round(audio.sampleRate * FRAME_SECONDS));
  const levels: number[] = [];
  for (let start = 0; start + size <= audio.samples.length; start += size) {
    let sum = 0;
    for (let i = start; i < start + size; i++) {
      const v = audio.samples[i] ?? 0;
      sum += v * v;
    }
    levels.push(db(Math.sqrt(sum / size)));
  }
  return levels;
}

/** S-32's checks on a recording. */
export function checkTake(audio: Audio): TakeCheck {
  const seconds = audio.sampleRate > 0 ? audio.samples.length / audio.sampleRate : 0;
  const levels = frameLevels(audio);
  const sorted = [...levels].sort((a, b) => a - b);
  const noise = percentile(sorted, 0.1);
  const voice = percentile(sorted, 0.9);
  const threshold = speechThreshold(noise, voice);
  const speechFrames = levels.filter((l) => l >= threshold).length;
  const speechSeconds = Math.round(speechFrames * FRAME_SECONDS * 10) / 10;
  const loudEnough = voice >= LOUD_ENOUGH_DB;
  const longEnough = speechSeconds >= READ_ALOUD_LIMITS.minSpeechSeconds;
  const quietBehind = noise <= NOISE_MAX_DB && voice - noise >= VOICE_OVER_NOISE_DB;
  const problem = !loudEnough ? "quiet" : !longEnough ? "short" : !quietBehind ? "noisy" : null;
  return { seconds: Math.round(seconds * 10) / 10, speechSeconds, loudEnough, longEnough, quietBehind, problem };
}

/** The recording with the quiet before the first word and after the last cut off (a little kept each side). */
export function trimSilence(audio: Audio): Audio {
  const levels = frameLevels(audio);
  const sorted = [...levels].sort((a, b) => a - b);
  const threshold = speechThreshold(percentile(sorted, 0.1), percentile(sorted, 0.9));
  const first = levels.findIndex((l) => l >= threshold);
  if (first < 0) return audio;
  let last = levels.length - 1;
  while (last > first && (levels[last] ?? -120) < threshold) last--;
  const size = Math.round(audio.sampleRate * FRAME_SECONDS);
  const pad = Math.round(audio.sampleRate * 0.2);
  const from = Math.max(0, first * size - pad);
  const to = Math.min(audio.samples.length, (last + 1) * size + pad);
  return { samples: audio.samples.slice(from, to), sampleRate: audio.sampleRate };
}

interface Take {
  sampleRate: number;
  chunks: Buffer[];
  bytes: number;
  startedAt: number;
}

export interface Takes {
  begin(sampleRate: number): string;
  /** Adds base64 16-bit samples; past 40 seconds the rest is dropped. Returns the take's length so far. */
  append(take: string, base64: string): number;
  check(take: string): TakeCheck;
  audio(take: string): Audio;
  discard(take: string): void;
}

export class TakeNotFoundError extends Error {
  constructor() {
    super("That recording has gone (recordings are kept for 10 minutes). Record again.");
    this.name = "TakeNotFoundError";
  }
}

export function createTakes(deps: { now: () => number; expiryMs?: number; newId?: () => string }): Takes {
  const takes = new Map<string, Take>();
  const expiry = deps.expiryMs ?? TAKE_EXPIRY_MS;

  function sweep(): void {
    const now = deps.now();
    for (const [id, take] of takes) if (now - take.startedAt > expiry) takes.delete(id);
  }

  function get(id: string): Take {
    sweep();
    const take = takes.get(id);
    if (!take) throw new TakeNotFoundError();
    return take;
  }

  const audioOf = (take: Take): Audio => fromPcm16(Buffer.concat(take.chunks, take.bytes), take.sampleRate);

  return {
    begin(sampleRate) {
      sweep();
      const id = `take-${(deps.newId ?? randomUUID)()}`;
      takes.set(id, { sampleRate, chunks: [], bytes: 0, startedAt: deps.now() });
      return id;
    },
    append(id, base64) {
      const take = get(id);
      const max = take.sampleRate * READ_ALOUD_LIMITS.maxRecordingSeconds * 2;
      let chunk = Buffer.from(base64, "base64");
      if (chunk.length % 2 === 1) chunk = chunk.subarray(0, chunk.length - 1);
      const room = Math.max(0, max - take.bytes);
      if (chunk.length > room) chunk = chunk.subarray(0, room);
      if (chunk.length > 0) {
        take.chunks.push(chunk);
        take.bytes += chunk.length;
      }
      return take.bytes / 2 / take.sampleRate;
    },
    check: (id) => checkTake(audioOf(get(id))),
    audio: (id) => audioOf(get(id)),
    discard(id) {
      takes.delete(id);
    },
  };
}
