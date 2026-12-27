import { afterEach, describe, expect, it, vi } from "vitest";
import { lessMotion } from "./less-motion.js";

afterEach(() => vi.unstubAllGlobals());
/** A window with S-19's choice (absent: "Match Windows") on a PC that asks for less movement, or doesn't. */
function on(motion: "reduce" | "full" | undefined, pc: boolean): void {
  vi.stubGlobal("document", { documentElement: { dataset: motion ? { motion } : {} } });
  vi.stubGlobal("matchMedia", () => ({ matches: pc }));
}

describe("lessMotion", () => {
  it("does as S-19's Reduce motion says, whatever the PC says", () => {
    on("reduce", false);
    expect(lessMotion()).toBe(true);
    on("full", true);
    expect(lessMotion()).toBe(false);
  });

  it("does as the PC says when S-19 leaves it to Windows", () => {
    on(undefined, true);
    expect(lessMotion()).toBe(true);
    on(undefined, false);
    expect(lessMotion()).toBe(false);
  });
});
