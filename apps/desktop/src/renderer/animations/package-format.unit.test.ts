import { PACKAGE_NEEDS_APP, type PackagePlan } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { isNewerVersion } from "../shell/shell-format.js";
import { includedRows, largeVideosLine, leftOut, addedLines, resaveLine } from "./package-format.js";

const KB = 1024;

/** S-A13's sample: Marquee Lights: Follow (mine). */
const plan: PackagePlan = {
  animation: { id: "marquee-follow-mine", name: "Marquee Lights: Follow (mine)", kind: "html", hasSamples: true, bytes: 9 * KB },
  defaults: { name: "Marquee Lights: Follow (comedymonkey)", madeBy: "comedymonkey", licence: "credit", note: "" },
  media: [
    { ref: "a".repeat(32) + ".png", name: "Marquee frame", kind: "image", origin: "built-in", streamSafety: "stream-safe", alpha: true, bytes: 100 * KB },
    { ref: "b".repeat(32) + ".png", name: "channel-logo.png", kind: "image", origin: "mine", streamSafety: "stream-safe", alpha: true, bytes: 212 * KB },
    { ref: "c".repeat(32) + ".png", name: "Gold star", kind: "image", origin: "built-in", streamSafety: "stream-safe", alpha: true, bytes: 34 * KB },
    { ref: "d".repeat(32) + ".webm", name: "Light burst", kind: "video", origin: "built-in", streamSafety: "stream-safe", alpha: true, bytes: 1100 * KB },
    { ref: "e".repeat(32) + ".wav", name: "airhorn.wav", kind: "sound", origin: "mine", streamSafety: "unchecked", alpha: null, bytes: 370 * KB },
  ],
  missing: [],
  fonts: [
    { ref: "bungee", family: "Bungee", origin: "built-in", name: "Bungee", packable: true, bytes: 116 * KB, licence: "OFL-1.1" },
    { ref: "Segoe UI", family: "Segoe UI", origin: "system", name: "Segoe UI", packable: false, bytes: 0, licence: null },
  ],
};

describe("S-A13 export", () => {
  it("never says a file needs a ShowSteward newer than the first one that was put online", () => {
    expect(isNewerVersion(PACKAGE_NEEDS_APP, "0.1.0-beta.9")).toBe(false);
  });

  it("lists the streamer's own font file like their other files, and sends unticked fonts apart from unticked files", () => {
    const own = {
      ref: "f".repeat(32) + ".ttf",
      family: "Bangers",
      origin: "mine" as const,
      name: "Bangers-Regular.ttf",
      packable: true,
      bytes: 80 * KB,
      licence: null,
    };
    const rows = includedRows({ ...plan, media: [plan.media[4]!], fonts: [plan.fonts[0]!, own] });
    expect(rows.slice(2).map((r) => [r.title, r.text])).toEqual([
      ["Bungee", "Built-in font"],
      ["Bangers-Regular.ttf", "Your font"],
    ]);
    expect(leftOut(rows, new Set(["bungee", own.ref, plan.media[4]!.ref]))).toEqual({ leaveOut: [plan.media[4]!.ref], leaveOutFonts: ["bungee", own.ref] });
  });
});

describe("S-A14 import", () => {
  it("says plainly that files aren't re-saved where there is no converter, or an older Core", () => {
    const off = { available: false, reason: "FFmpeg is missing.", drawings: 0 };
    expect(resaveLine(undefined, 6).ok).toBe(false);
    expect(resaveLine(off, 6).text).toBe(
      "Every file is what it says it is. ShowSteward's converter is missing from this copy, so the files are added as they are, without being re-saved.",
    );
    expect(largeVideosLine([{ height: 1440 }], off)).toMatch(/^One video is 1440p\. It is added as it is/);
    expect(addedLines({ resaved: 0, scaled: 0 }, [])).toBeUndefined();
  });
});
