import { describe, expect, it } from "vitest";
import { createResampler } from "./resample.js";

/** One second of a pitch at `from`, in pieces of `size`, changed to `to`. */
function changed(hz: number, from: number, to: number, size: number): Float32Array {
  const resampler = createResampler(from, to);
  const out: number[] = [];
  for (let start = 0; start < from; start += size) {
    const piece = Float32Array.from({ length: Math.min(size, from - start) }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * (start + i)) / from));
    out.push(...resampler.next([piece])[0]!);
  }
  // From the sound's own beginning.
  return Float32Array.from(out).slice(resampler.lead);
}

/** The furthest any sample is from what the same pitch is at the new rate. The first and last moments, where the sound starts and stops, are left out. */
const furthest = (sound: Float32Array, hz: number, rate: number): number =>
  sound.reduce((most, v, i) => (i < 100 || i > sound.length - 100 ? most : Math.max(most, Math.abs(v - 0.5 * Math.sin((2 * Math.PI * hz * i) / rate)))), 0);

describe("changing the sample rate", () => {
  it.each([
    [440, 44_100, 48_000],
    [15_000, 44_100, 48_000],
    [1000, 96_000, 48_000],
    [1000, 48_000, 44_100],
  ])("%i Hz from %i to %i is the same sound, at the same moment, with nothing at the joins between pieces", (hz, from, to) => {
    for (const size of [441, 960, 1000]) {
      const sound = changed(hz, from, to, size);
      expect(Math.abs(sound.length - to)).toBeLessThan(60);
      expect(furthest(sound, hz, to)).toBeLessThan(0.001);
    }
  });

  it.each([
    [44_100, 48_000],
    [96_000, 48_000],
  ])("two tracks from %i to %i, laid with their edges over each other, are what one file of both would be", (from, to) => {
    // Bug: the last 26 new samples never came out, so each join skipped half a millisecond: a step ten times the pitch's own.
    // The first one's length is not a whole number of new samples, as almost no track's is.
    const pitch = Float32Array.from({ length: from * 2 }, (_, i) => 0.5 * Math.cos((2 * Math.PI * 440 * i) / from));
    const all = (sound: Float32Array<ArrayBuffer>, late = 0): { made: Float32Array; ends: number; lead: number } => {
      const resampler = createResampler(from, to, late);
      const made = [...resampler.next([sound])[0]!];
      const ends = made.length + resampler.owed();
      made.push(...resampler.next([new Float32Array(resampler.tail)])[0]!);
      return { made: Float32Array.from(made), ends, lead: resampler.lead };
    };
    const [one, both] = [all(pitch.slice(0, from - 7)), all(pitch)];
    const whole = Math.floor(one.ends);
    const two = all(pitch.slice(from - 7), one.ends - whole);
    const laid = new Float32Array(both.made.length + 2);
    one.made.forEach((v, i) => (laid[i]! += v));
    two.made.forEach((v, i) => (laid[whole - two.lead + i]! += v));
    expect(both.made.reduce((most, v, i) => Math.max(most, Math.abs(v - laid[i]!)), 0)).toBeLessThan(0.0001);
  });

  it("takes out what the lower rate can't hold, rather than turning it into another pitch", () => {
    const sound = changed(30_000, 96_000, 48_000, 960);
    expect(sound.slice(100, -100).reduce((most, v) => Math.max(most, Math.abs(v)), 0)).toBeLessThan(0.001);
  });
});
