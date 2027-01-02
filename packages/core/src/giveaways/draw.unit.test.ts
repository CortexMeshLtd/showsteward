/**
 * Everybody has the same chance (decision 68), and a wheel's choices the chance their shares say. Counted over many draws with
 * the real node:crypto, and over every number there is where that can be done. How the draw asks for its numbers is in
 * parts.unit.test.ts.
 */
import { pickWheelChoice } from "@showsteward/protocol";
import { afterAll, describe, expect, it, vi } from "vitest";

// Unit test files share their workers: another may have loaded the draw with its own stand-in for node:crypto.
vi.hoisted(() => vi.resetModules());
vi.unmock("node:crypto");
afterAll(() => vi.resetModules());
import { CRYPTO_DRAW, drawPlaces, type FairDraw } from "./draw.js";

/** Six times as far off as chance usually is: once in five hundred million. */
const about = (count: number, draws: number, chance: number): void =>
  expect(Math.abs(count - draws * chance)).toBeLessThan(6 * Math.sqrt(draws * chance * (1 - chance)));

describe("everybody has the same chance", () => {
  it("three of five, drawn 20,000 times: to win at all, and to be drawn first, second or third", () => {
    const at = [0, 1, 2].map(() => [0, 0, 0, 0, 0]);
    for (let i = 0; i < 20_000; i++) {
      const places = drawPlaces(CRYPTO_DRAW, 5, 3);
      expect(new Set(places).size).toBe(3);
      places.forEach((who, nth) => at[nth]![who]!++);
    }
    for (const nth of at) for (const one of nth) about(one, 20_000, 1 / 5);
    for (let who = 0; who < 5; who++) about(at[0]![who]! + at[1]![who]! + at[2]![who]!, 20_000, 3 / 5);
  });

  it("every order of three from five comes of exactly one set of numbers", () => {
    const seen = new Map<string, number>();
    for (let a = 0; a < 5; a++)
      for (let b = 0; b < 4; b++)
        for (let c = 0; c < 3; c++) {
          const numbers = [a, b, c];
          const draw: FairDraw = { index: () => numbers.shift()! };
          const order = drawPlaces(draw, 5, 3).join();
          seen.set(order, (seen.get(order) ?? 0) + 1);
        }
    expect(seen.size).toBe(60);
    expect(new Set(seen.values())).toEqual(new Set([1]));
  });
});

describe("a wheel's choice comes up as often as its shares say", () => {
  const choices = [
    { shares: 5, off: false },
    { shares: 1, off: false },
    { shares: 7, off: true },
    { shares: 3, off: false },
    { shares: 1, off: false },
  ];

  it("over every ten-thousandth from 0 to 1, and one that is off never", () => {
    const wins = [0, 0, 0, 0, 0];
    for (let i = 0; i < 10_000; i++) wins[pickWheelChoice(choices, () => (i + 0.5) / 10_000)!]!++;
    expect(wins).toEqual([5000, 1000, 0, 3000, 1000]);
  });
});
