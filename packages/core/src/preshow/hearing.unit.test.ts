import { describe, expect, it } from "vitest";
import { barLevel, createHearing } from "./hearing.js";

const db = (value: number): number => 10 ** (value / 20);
/** Ten seconds at 20 readings a second; how many it took to hear a voice, or null. */
function listen(peak: (reading: number) => number): { after: number | null; sound: string } {
  const hearing = createHearing();
  for (let n = 1; n <= 200; n++) if (hearing.add(peak(n))) return { after: n, sound: hearing.sound() };
  return { after: null, sound: hearing.sound() };
}
/** Words of 300 ms with 200 ms between. */
const talking = (loud: number, room: number) => (n: number) => (n % 10 < 6 ? db(loud) : db(room));

describe("hearing a microphone", () => {
  it("hears an ordinary voice within a quarter of a second", () => {
    const { after } = listen(talking(-14, -60));
    expect(after).toBeLessThanOrEqual(5);
  });

  it("hears a quiet voice, also over a fan", () => {
    expect(listen(talking(-38, -70)).after).toBeLessThan(40);
    expect(listen(talking(-30, -48)).after).toBeLessThan(40);
  });

  it("does not take a hum, a key or a knock for a voice", () => {
    // A fan that comes up and down a little.
    expect(listen((n) => db(-35 + 3 * Math.sin(n)))).toEqual({ after: null, sound: "noise" });
    // Typing: a click every 250 ms, each gone by the next reading or the one after.
    expect(listen((n) => (n % 5 < 2 ? db(-30) : db(-62)))).toEqual({ after: null, sound: "noise" });
    expect(listen((n) => (n === 30 || n === 31 ? 0.9 : db(-65)))).toEqual({ after: null, sound: "noise" });
  });

  it("calls nothing at all silence", () => {
    expect(listen(() => 0)).toEqual({ after: null, sound: "silence" });
    expect(listen(() => db(-80)).sound).toBe("silence");
  });

  it("draws a level on a bar talking fills most of", () => {
    expect(barLevel(0)).toBe(0);
    expect(barLevel(db(-60))).toBeCloseTo(0);
    expect(barLevel(db(-20))).toBeCloseTo(0.667, 2);
    expect(barLevel(1)).toBe(1);
    expect(barLevel(4)).toBe(1);
  });
});
