import type { PackagePlan } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  countTiles,
  fontsLine,
  includedBytes,
  includedRows,
  largeVideosLine,
  leftOut,
  addedLines,
  importingLine,
  resaveLine,
  licenceLine,
  packageRoute,
  packageTitle,
  refusedText,
  sizesLine,
  sizeText,
  usesLine,
} from "./package-format.js";

const KB = 1024;

/** S-A13's sample: Marquee Lights: Follow (mine). */
const plan: PackagePlan = {
  animation: { id: "marquee-follow-mine", name: "Marquee Lights: Follow (mine)", layers: 6, textLayers: 2, hasSamples: true, bytes: 9 * KB },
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
  it("lists what is included in the mock-up's order and words, with no licence or stream-safety words", () => {
    const rows = includedRows(plan).map((r) => [r.title, r.text, r.tick]);
    expect(rows).toEqual([
      ["The animation", "6 layers, timing, movement, text settings and sample values", "fixed"],
      ["Marquee frame, Gold star", "Built-in pictures", "choice"],
      ["channel-logo.png", "Your picture", "choice"],
      ["Light burst", "Built-in see-through video", "choice"],
      ["airhorn.wav", "Your sound", "choice"],
      ["Bungee", "Built-in font", "choice"],
      ["Segoe UI", "A font from this computer. It cannot be packed in, so people without it will see Nunito instead.", "out"],
    ]);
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

  it("adds up what goes in", () => {
    const rows = includedRows(plan);
    expect(sizeText(includedBytes(rows, new Set()))).toBe("1.9 MB");
    const noSound = new Set([plan.media[4]!.ref]);
    expect(includedBytes(rows, noSound)).toBe(includedBytes(rows, new Set()) - 370 * KB);
  });

  it("writes sizes as the mock-ups do", () => {
    expect([sizeText(9 * KB), sizeText(134 * KB), sizeText(3.4 * 1024 * KB), sizeText(10), sizeText(1023 * KB)]).toEqual([
      "9 KB",
      "134 KB",
      "3.4 MB",
      "1 KB",
      "1.0 MB",
    ]);
  });
});

describe("S-A14 import", () => {
  it("says what is inside in the mock-up's words", () => {
    expect(usesLine({ variables: ["user", "viewers", "message"], layers: 9 })).toBe("Uses the name, the raider count and a message. 9 layers.");
    expect(usesLine({ variables: [], layers: 1 })).toBe("1 layer.");
    expect(sizesLine(7, 5.3 * 1024 * KB)).toBe("Sizes are sensible: 7 files, 5.3 MB once unpacked.");
    expect(fontsLine([])).toBe("Fonts included: none.");
    expect(fontsLine([{ family: "Bangers" }])).toBe("Fonts included: 1 (Bangers).");
    expect(fontsLine([{ family: "Bangers" }, { family: "Comic" }])).toBe("Fonts included: 2 (Bangers, Comic).");
    expect(largeVideosLine([])).toBeNull();
    expect(licenceLine({ licence: "credit", note: "" })).toBe('"Free to use, please credit me"');
    expect(licenceLine({ licence: "other", note: "Ask me first" })).toBe('"Ask me first"');
    expect(countTiles({ animations: 1, pictures: 3, videos: 1, sounds: 2 }).map((t) => `${t.label} ${t.value}`)).toEqual([
      "Animation 1",
      "Pictures 3",
      "Videos 1",
      "Sounds 2",
    ]);
    expect(refusedText("It contains a file type that animations are not allowed to carry (a script).")).toBe(
      "It contains a file type that animations are not allowed to carry (a script). Nothing from it was copied to your computer. If a friend sent it, ask them to export it again from ShowSteward.",
    );
  });

  it("says how files are re-saved and large videos scaled, before, during and after adding", () => {
    const on = { available: true, reason: null, drawings: 0 };
    const off = { available: false, reason: "FFmpeg is missing.", drawings: 0 };
    expect(resaveLine(on, 6)).toEqual({ ok: true, text: "Every file is what it says it is. Each one is opened and re-saved by ShowSteward as it is added." });
    expect(resaveLine({ ...on, drawings: 1 }, 6).text).toMatch(/except drawings \(SVG\), which are checked line by line\.$/);
    // An older Core, or no converter: said plainly, not as a check that passed.
    expect(resaveLine(undefined, 6).ok).toBe(false);
    expect(resaveLine(off, 6).text).toBe(
      "Every file is what it says it is. ShowSteward's converter is missing from this copy, so the files are added as they are, without being re-saved.",
    );
    expect(largeVideosLine([])).toBeNull();
    expect(largeVideosLine([{ height: 1440 }], on)).toBe("One video is 1440p. It will be scaled to 1080p to keep OBS smooth.");
    expect(largeVideosLine([{ height: 2160 }, { height: 1440 }], on)).toBe("2 videos are larger than 1080p. They will be scaled to 1080p to keep OBS smooth.");
    expect(largeVideosLine([{ height: 1440 }], off)).toMatch(/^One video is 1440p\. It is added as it is/);
    expect(importingLine({ file: 2, files: 6, name: "raid-intro.webm", progress: 0.62, secondsLeft: 40 }, true)).toBe(
      "Re-saving 2 of 6: raid-intro.webm · 62%. About 40 seconds left.",
    );
    expect(importingLine({ file: 0, files: 0, name: "", progress: null, secondsLeft: null }, true)).toBe("Adding it to your library.");
    expect(importingLine({ file: 2, files: 6, name: "raid-intro.webm", progress: null, secondsLeft: null, heldWhileLive: true }, true)).toContain(
      "converted when your stream ends",
    );
    expect(addedLines({ resaved: 6, scaled: 1 }, [{ height: 1440 }])).toBe(
      "Each one was opened and re-saved by ShowSteward. One video was 1440p. It was scaled to 1080p to keep OBS smooth.",
    );
    expect(addedLines({ resaved: 0, scaled: 0 }, [])).toBeUndefined();
  });

  it("routes and titles the two screens", () => {
    expect(packageRoute("#animations/import")).toEqual({ kind: "import" });
    expect(packageRoute("#animations/import/opened")).toEqual({ kind: "import", given: true });
    expect(packageRoute("#animations/export/raid-stampede-2")).toEqual({ kind: "export", id: "raid-stampede-2" });
    for (const other of ["#animations", "#animations/export", "#animations/export/a/b", "#animations/export/%E0"])
      expect(packageRoute(other), other).toBeNull();
    expect([packageTitle("#animations/export/x"), packageTitle("#animations/import"), packageTitle("#animations")]).toEqual([
      "Studio · Export",
      "Studio · Import",
      null,
    ]);
  });
});
