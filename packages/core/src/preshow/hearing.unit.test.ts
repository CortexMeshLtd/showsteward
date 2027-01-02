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

  it("draws a level on a bar talking fills most of", () => {
    expect(barLevel(0)).toBe(0);
    expect(barLevel(db(-60))).toBeCloseTo(0);
    expect(barLevel(db(-20))).toBeCloseTo(0.667, 2);
    expect(barLevel(1)).toBe(1);
    expect(barLevel(4)).toBe(1);
  });
});
