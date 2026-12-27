import { ANIMATION_FORMAT, ANIMATION_VERSION, parseAnimationDocument, type AnimationDocument } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { marqueeAnimations } from "../animation-packs/index.js";
import { waveformPeaks } from "../audio/waveform.js";
import { checkFlashing, flashAreaLimit } from "./flashing.js";
import { layoutReport, verticalSafeArea } from "./layout-report.js";
import type { Measured } from "./render.js";

const documentOf = (layers: unknown[], extra: Record<string, unknown> = {}): AnimationDocument => {
  const r = parseAnimationDocument({
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: "check",
    name: "Check",
    stage: { width: 1920, height: 1080 },
    durationMs: 2000,
    layers,
    ...extra,
  });
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

/** Opacity switching between 0 and 1 every `everyMs`, cut (hold) from one to the next. */
const flicker = (everyMs: number) => Array.from({ length: Math.floor(2000 / everyMs) + 1 }, (_, i) => ({ t: i * everyMs, value: i % 2, easing: "hold" }));
const box = (size: number, colour: string, extra: Record<string, unknown> = {}) => ({
  type: "shape",
  id: `box-${size}-${colour.slice(1)}`,
  name: "Box",
  x: 960,
  y: 540,
  width: size,
  height: size,
  shape: "rect",
  fill: { kind: "solid", colour },
  ...extra,
});

describe("flashing check (S-A08, S-A12)", () => {
  it.each([
    {
      name: "a big white box switching 10 times a second",
      layers: [box(800, "#ffffff", { tracks: { opacity: flicker(100) } })],
      reduce: false,
      ok: false,
      kinds: ["general"],
    },
    {
      name: "the same with Reduce flashing on (softened, not slowed)",
      layers: [box(800, "#ffffff", { tracks: { opacity: flicker(100) } })],
      reduce: true,
      ok: false,
      kinds: ["general"],
    },
    {
      name: "a big white box switching 2.5 times a second",
      layers: [box(800, "#ffffff", { tracks: { opacity: flicker(400) } })],
      reduce: false,
      ok: true,
      kinds: [],
    },
    {
      name: "a small box switching fast (too small to be strong)",
      layers: [box(100, "#ffffff", { tracks: { opacity: flicker(100) } })],
      reduce: false,
      ok: true,
      kinds: ["general"],
    },
    {
      name: "a saturated red box switching fast",
      layers: [box(300, "#ff0000", { tracks: { opacity: flicker(100) } })],
      reduce: false,
      ok: false,
      kinds: ["general", "red"],
    },
    {
      name: "a glow that pulses once",
      layers: [
        box(800, "#ffffff", {
          presets: [{ kind: "emphasis", preset: "glow", at: 500, durationMs: 600 }],
          tracks: {
            glow: [
              { t: 500, value: 0 },
              { t: 800, value: 1 },
              { t: 1100, value: 0 },
            ],
          },
        }),
      ],
      reduce: true,
      ok: true,
      kinds: [],
    },
  ])("$name", ({ layers, reduce, ok, kinds }) => {
    const check = checkFlashing(documentOf(layers, { reduceFlashing: reduce }));
    expect(check.ok).toBe(ok);
    expect([...new Set(check.findings.map((f) => f.kind))].sort()).toEqual(kinds);
    for (const finding of check.findings) expect(finding.flashesPerSecond).toBeGreaterThan(3);
  });

  it("says when and which layers, adds up layers flashing together, and lists what it cannot see", () => {
    const pair = [
      box(200, "#ffffff", { id: "a", tracks: { opacity: flicker(100) } }),
      box(200, "#000000", { id: "b", x: 400, tracks: { opacity: flicker(100) } }),
    ];
    const check = checkFlashing(
      documentOf(
        [...pair, { type: "particles", id: "fx", name: "Sparkles", width: 1920, height: 1080, preset: "confetti", count: 100, colours: ["#ffffff"] }],
        { reduceFlashing: false },
      ),
    );
    expect(check.findings).toHaveLength(1);
    expect(check.findings[0]).toMatchObject({ layers: ["a", "b"], area: 80_000, strong: true, start: 100 });
    expect(check.notChecked).toEqual(["fx"]);
    expect(check.limitArea).toBe(Math.round(flashAreaLimit({ width: 1920, height: 1080 })));
  });

  it("finds no strong flashing in the Marquee set", () => {
    for (const doc of marqueeAnimations()) expect(checkFlashing(doc).ok, doc.id).toBe(true);
  });
});

describe("layout report (S-A10, S-A12)", () => {
  it("gives each layer's shrink, box and reach over time, and whether it leaves the vertical safe area", () => {
    const doc = documentOf([
      {
        type: "text",
        id: "name",
        name: "Name",
        x: 960,
        y: 540,
        width: 400,
        height: 100,
        text: "{user}",
        tracks: {
          position: [
            { t: 0, value: [960, -100] },
            { t: 400, value: [960, 540] },
          ],
        },
      },
      {
        type: "group",
        id: "card",
        name: "Card",
        x: 960,
        y: 900,
        width: 500,
        height: 100,
        children: [
          { type: "shape", id: "dot", name: "Dot", x: 250, y: 50, width: 20, height: 20, shape: "ellipse", fill: { kind: "solid", colour: "#ffffff" } },
        ],
      },
    ]);
    const measured: Measured = {
      boxes: new Map([
        ["name", { x: 960, y: 540, width: 400, height: 100 }],
        ["card", { x: 960, y: 900, width: 500, height: 100 }],
        ["dot", { x: 250, y: 50, width: 20, height: 20 }],
      ]),
      texts: new Map([["name", { shrink: 0.62, overflowed: false, clippedLines: 0 }]]),
    };
    const safe = verticalSafeArea(doc.stage);
    expect(safe).toEqual({ x: 656.25, y: 21.6, width: 607.5, height: 1036.8 });
    const report = layoutReport(doc, measured, safe);
    const of = (id: string) => report.layers.find((l) => l.id === id);
    // Slides in from above the stage: it reaches up to y = -150 on its way in.
    expect(of("name")).toMatchObject({ shrink: 0.62, overflowed: false, reach: { x: 760, y: -150, width: 400, height: 740 }, outsideSafeArea: true });
    // A group's child is placed through its group: the dot sits in the card's middle.
    expect(of("dot")).toMatchObject({ group: "card", shrink: null, reach: { x: 950, y: 890, width: 20, height: 20 }, outsideSafeArea: false });
    expect(layoutReport(doc, measured, null).layers.every((l) => l.outsideSafeArea === null)).toBe(true);
    expect(verticalSafeArea({ width: 1080, height: 1920 })).toBeNull();
  });
});

describe("waveform (S-A09)", () => {
  it("gives the loudest sample of every channel in each bar, for the whole sound or a part", () => {
    const left = [0, 0.5, -1, 0.2, 0, 0];
    const right = [0.1, -0.7, 0, 0, 0.3, 0];
    expect(waveformPeaks([left, right], 3)).toEqual([0.7, 1, 0.3]);
    expect(waveformPeaks([left, right], 2, 2, 6)).toEqual([1, 0.3]);
    expect(waveformPeaks([], 4)).toEqual([0, 0, 0, 0]);
  });
});
