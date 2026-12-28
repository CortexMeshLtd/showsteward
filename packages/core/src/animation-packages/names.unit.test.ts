/**
 * The names an exported animation carries (UX-084, S-A13 and S-A14): kept whole, the maker apart,
 * and when a name or file name must be shortened, cut at a word.
 */
import { cutAtWord, PACKAGE_LIMITS, packageFileName, packageName } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { exportName, freeName } from "./packages.js";

const LONG = "Trade Bot follow card with confetti, sparks and the crowd cheer";

describe("names on export and import", () => {
  it("keeps a 63-letter name whole, with no maker added, and takes off (mine)", () => {
    expect([...LONG]).toHaveLength(63);
    expect(exportName(LONG)).toBe(LONG);
    expect(exportName(`${LONG} (mine)`)).toBe(LONG);
    expect(exportName("Marquee Lights: Follow (mine 2)")).toBe("Marquee Lights: Follow");
    expect(exportName("Marquee Lights: Follow  (copy)")).toBe("Marquee Lights: Follow");
    expect(packageName(`  ${LONG}\n `)).toBe(LONG);
  });

  it("cuts a name that must be shorter at a word, with …", () => {
    expect(cutAtWord(LONG, 40)).toBe("Trade Bot follow card with confetti…");
    // The room ends exactly between two words.
    expect(cutAtWord("Hello world again", 12)).toBe("Hello world…");
    expect(cutAtWord("Hello world", 11)).toBe("Hello world");
    // One word longer than the room is cut where it must be.
    expect(cutAtWord("Supercalifragilistic", 8)).toBe("Superca…");
    const long = `${LONG}, the balloons and the whole channel waving goodbye`;
    expect(packageName(long)).toBe("Trade Bot follow card with confetti, sparks and the crowd cheer, the balloons…");
    expect([...packageName(long)].length).toBeLessThanOrEqual(PACKAGE_LIMITS.maxNameLength);
  });

  it("Keep both adds (2) after whole words", () => {
    const name = `${LONG} and the balloons`;
    expect([...name]).toHaveLength(PACKAGE_LIMITS.maxNameLength);
    const taken = new Set([name]);
    expect(freeName(name, (n) => taken.has(n))).toBe("Trade Bot follow card with confetti, sparks and the crowd cheer and the… (2)");
    expect(freeName("Raid stampede", (n) => n === "Raid stampede")).toBe("Raid stampede (2)");
  });

  it("cuts the file name at a word too", () => {
    expect(packageFileName(LONG)).toBe("trade-bot-follow-card-with-confetti-sparks-and-the-crowd.showsteward-anim");
    expect(packageFileName("My text pop")).toBe("my-text-pop.showsteward-anim");
    expect(packageFileName("Death counter +1 (Elden Ring run)")).toBe("death-counter-1-elden-ring-run.showsteward-anim");
    expect(packageFileName("Follow (mine)")).toBe("follow.showsteward-anim");
    expect(packageFileName("!!!")).toBe("animation.showsteward-anim");
    expect(packageFileName("x".repeat(70))).toBe(`${"x".repeat(60)}.showsteward-anim`);
  });
});
