/**
 * Read aloud's sound (decision record 40): WAV files written and read back, every reading levelled
 * to the same peak, pieces joined with a pause, and S-32's checks on a recording.
 */
import { describe, expect, it } from "vitest";
import { checkTake, createTakes, trimSilence } from "./takes.js";
import { decodeWav, encodeWav, join, level, peakOf, secondsOf, type Audio } from "./wav.js";

const RATE = 24000;

/** Talking-like sound: 0.4 s of tone, 0.2 s of the noise behind it, over and over. */
function talking(seconds: number, voice = 0.3, noise = 0.001, rate = RATE): Audio {
  const samples = new Float32Array(Math.round(seconds * rate));
  let seed = 7;
  const random = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const on = t % 0.6 < 0.4;
    samples[i] = (on ? voice * Math.sin(2 * Math.PI * 180 * t) : 0) + noise * random();
  }
  return { samples, sampleRate: rate };
}

function pcmBase64(audio: Audio): string {
  const out = Buffer.alloc(audio.samples.length * 2);
  audio.samples.forEach((v, i) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 0x7fff), i * 2));
  return out.toString("base64");
}

describe("read aloud audio", () => {
  it("writes 16-bit mono WAV and reads it back, levels to one peak and joins pieces with a pause", () => {
    const quiet: Audio = { samples: Float32Array.from([0, 0.1, -0.1, 0.05]), sampleRate: RATE };
    const wav = encodeWav(quiet);
    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.length).toBe(44 + 8);
    const back = decodeWav(wav);
    expect(back.sampleRate).toBe(RATE);
    expect(back.samples[1]).toBeCloseTo(0.1, 3);

    // A quiet voice is turned up to the same peak, at most six times.
    expect(peakOf(level(quiet).samples)).toBeCloseTo(0.6, 5);
    expect(peakOf(level({ samples: Float32Array.from([0.5, -0.2]), sampleRate: RATE }).samples)).toBeCloseTo(0.89, 5);

    const joined = join([
      { samples: new Float32Array(RATE), sampleRate: RATE },
      { samples: new Float32Array(6000), sampleRate: 12000 },
    ]);
    expect(joined.sampleRate).toBe(RATE);
    expect(secondsOf(joined)).toBeCloseTo(1 + 0.12 + 0.5, 2);
    expect(() => decodeWav(Buffer.from("not a wav file at all"))).toThrow("not a WAV file");
  });

  it("checks a take as S-32 does: loud enough, 10 seconds of talking, quiet behind", () => {
    const good = checkTake(talking(16));
    expect(good).toMatchObject({ loudEnough: true, longEnough: true, quietBehind: true, problem: null });
    expect(good.speechSeconds).toBeGreaterThanOrEqual(10);
    expect(checkTake(talking(16, 0.005)).problem).toBe("quiet");
    expect(checkTake(talking(8)).problem).toBe("short");
    expect(checkTake(talking(16, 0.3, 0.08)).problem).toBe("noisy");
    // Cut to the talking, with a little kept each side.
    const padded = { samples: new Float32Array([...new Float32Array(RATE * 2), ...talking(3).samples, ...new Float32Array(RATE * 2)]), sampleRate: RATE };
    expect(secondsOf(trimSilence(padded))).toBeLessThan(4);
  });

  it("keeps a take in memory for 10 minutes and at most 40 seconds of it", () => {
    let now = 0;
    const takes = createTakes({ now: () => now });
    const take = takes.begin(16000);
    expect(take).toMatch(/^take-[0-9a-f-]{36}$/);
    const chunk = pcmBase64(talking(30, 0.3, 0.001, 16000));
    expect(takes.append(take, chunk)).toBeCloseTo(30, 1);
    expect(takes.append(take, chunk)).toBeCloseTo(40, 1);
    expect(takes.check(take).seconds).toBeCloseTo(40, 1);
    now += 10 * 60 * 1000 + 1;
    expect(() => takes.check(take)).toThrow("Record again");
  });
});
