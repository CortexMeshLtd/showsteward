/**
 * 16-bit PCM WAV in plain TypeScript (no speech engine needed, so tests run anywhere), and the
 * sound work every reading gets: pieces joined with a short pause, and every voice levelled to the
 * same peak, so a quiet Windows voice and Pocket TTS sound alike on stream.
 */

export interface Audio {
  /** Mono samples from -1 to 1. */
  samples: Float32Array;
  sampleRate: number;
}

/** The peak every reading is levelled to (about -1 dBFS). */
export const LEVEL_PEAK = 0.89;
/** Most a quiet voice is turned up. */
export const MAX_GAIN = 6;
/** The pause between pieces, seconds. */
export const PIECE_PAUSE_SECONDS = 0.12;

/** A WAV file of 16-bit mono samples. */
export function encodeWav(audio: Audio): Buffer {
  const { samples, sampleRate } = audio;
  const data = samples.length * 2;
  const out = Buffer.alloc(44 + data);
  out.write("RIFF", 0, "ascii");
  out.writeUInt32LE(36 + data, 4);
  out.write("WAVE", 8, "ascii");
  out.write("fmt ", 12, "ascii");
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); // PCM
  out.writeUInt16LE(1, 22); // mono
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36, "ascii");
  out.writeUInt32LE(data, 40);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i] ?? 0));
    out.writeInt16LE(Math.round(v < 0 ? v * 0x8000 : v * 0x7fff), 44 + i * 2);
  }
  return out;
}

/**
 * Reads a WAV file: PCM 8, 16, 24 or 32-bit, or 32-bit float, any number of channels (mixed to
 * mono). Throws a plain Error for anything else.
 */
export function decodeWav(bytes: Uint8Array): Audio {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buf.length < 12 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") throw new Error("not a WAV file");
  let format = 0;
  let channels = 0;
  let sampleRate = 0;
  let bits = 0;
  let data: Buffer | null = null;
  let at = 12;
  while (at + 8 <= buf.length) {
    const id = buf.toString("ascii", at, at + 4);
    const size = buf.readUInt32LE(at + 4);
    const body = at + 8;
    if (id === "fmt " && body + 16 <= buf.length) {
      format = buf.readUInt16LE(body);
      channels = buf.readUInt16LE(body + 2);
      sampleRate = buf.readUInt32LE(body + 4);
      bits = buf.readUInt16LE(body + 14);
      // WAVE_FORMAT_EXTENSIBLE: the real format is the sub-format's first two bytes.
      if (format === 0xfffe && size >= 26 && body + 26 <= buf.length) format = buf.readUInt16LE(body + 24);
    } else if (id === "data") {
      data = buf.subarray(body, Math.min(buf.length, body + size));
      break;
    }
    at = body + size + (size % 2);
  }
  if (!data || !channels || !sampleRate) throw new Error("the WAV file has no sound in it");
  const width = bits / 8;
  if (!((format === 1 && [1, 2, 3, 4].includes(width)) || (format === 3 && width === 4))) throw new Error("the WAV file is in a format ShowSteward can't read");
  const frames = Math.floor(data.length / (width * channels));
  const samples = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      const o = (f * channels + c) * width;
      let v: number;
      if (format === 3) v = data.readFloatLE(o);
      else if (width === 1) v = (data.readUInt8(o) - 128) / 128;
      else if (width === 2) v = data.readInt16LE(o) / 0x8000;
      else if (width === 3) v = data.readIntLE(o, 3) / 0x800000;
      else v = data.readInt32LE(o) / 0x80000000;
      sum += v;
    }
    samples[f] = sum / channels;
  }
  return { samples, sampleRate };
}

/** 16-bit little-endian samples (a recording from the window) as audio. */
export function fromPcm16(bytes: Uint8Array, sampleRate: number): Audio {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const samples = new Float32Array(Math.floor(buf.length / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = buf.readInt16LE(i * 2) / 0x8000;
  return { samples, sampleRate };
}

export function peakOf(samples: Float32Array): number {
  let peak = 0;
  for (const v of samples) {
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }
  return peak;
}

/** Turned up or down to the same peak as every other reading (a quiet voice at most MAX_GAIN times). */
export function level(audio: Audio, peak = LEVEL_PEAK): Audio {
  const now = peakOf(audio.samples);
  if (now <= 0) return audio;
  const gain = Math.min(MAX_GAIN, peak / now);
  if (Math.abs(gain - 1) < 1e-6) return audio;
  return { samples: audio.samples.map((v) => v * gain), sampleRate: audio.sampleRate };
}

/** The pieces one after another, with a short pause between them. All at the first piece's rate. */
export function join(parts: readonly Audio[], pauseSeconds = PIECE_PAUSE_SECONDS): Audio {
  const first = parts[0];
  if (!first) return { samples: new Float32Array(0), sampleRate: 24000 };
  const rate = first.sampleRate;
  const same = parts.map((p) => (p.sampleRate === rate ? p : resample(p, rate)));
  const pause = Math.round(rate * pauseSeconds);
  const total = same.reduce((n, p) => n + p.samples.length, 0) + pause * (same.length - 1);
  const out = new Float32Array(total);
  let at = 0;
  same.forEach((p, i) => {
    out.set(p.samples, at);
    at += p.samples.length + (i < same.length - 1 ? pause : 0);
  });
  return { samples: out, sampleRate: rate };
}

/** A different sample rate, by straight-line interpolation (good enough for speech). */
export function resample(audio: Audio, rate: number): Audio {
  if (audio.sampleRate === rate || audio.samples.length === 0) return { samples: audio.samples, sampleRate: rate };
  const ratio = audio.sampleRate / rate;
  const length = Math.max(1, Math.floor(audio.samples.length / ratio));
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const x = i * ratio;
    const i0 = Math.floor(x);
    const i1 = Math.min(audio.samples.length - 1, i0 + 1);
    const t = x - i0;
    out[i] = (audio.samples[i0] ?? 0) * (1 - t) + (audio.samples[i1] ?? 0) * t;
  }
  return { samples: out, sampleRate: rate };
}

export const secondsOf = (audio: Audio): number => (audio.sampleRate > 0 ? audio.samples.length / audio.sampleRate : 0);
