import path from "node:path";
import { describe, expect, it } from "vitest";
import { copyTarget, freeFileIn } from "./theme-files.js";

const at = (name: string): string => path.resolve("/exports", name);

describe("where an exported theme goes", () => {
  it("adds a number before the whole ending, never writing over a file", async () => {
    const there = new Set([at("mine.showsteward.html"), at("mine-2.showsteward.html"), at("mine.showsteward-theme")]);
    const free = (name: string) => freeFileIn(at(""), name, (f) => Promise.resolve(there.has(f)));
    expect(await free("mine.showsteward.html")).toBe(at("mine-3.showsteward.html"));
    expect(await free("mine.showsteward-theme")).toBe(at("mine-2.showsteward-theme"));
    there.add(at("meter.showsteward-look"));
    expect(await free("meter.showsteward-look")).toBe(at("meter-2.showsteward-look"));
    there.add(at("minecraft.showsteward-game"));
    expect(await free("minecraft.showsteward-game")).toBe(at("minecraft-2.showsteward-game"));
    expect(await free("yours.showsteward.html")).toBe(at("yours.showsteward.html"));
  });

  it("replaces only the very file the save dialog asked about", async () => {
    const all = () => Promise.resolve(true);
    expect(await copyTarget(at("mine.showsteward.html"), "page", all)).toEqual({ file: at("mine.showsteward.html"), replace: true });
    // With the ending added it is another file, which nobody was asked about.
    const there = (f: string) => Promise.resolve(f === at("mine.showsteward.html"));
    expect(await copyTarget(at("mine"), "page", there)).toEqual({ file: at("mine-2.showsteward.html"), replace: false });
    expect(await copyTarget(at("mine.showsteward-theme"), "page", there)).toEqual({ file: at("mine.showsteward-theme.showsteward.html"), replace: false });
  });
});
