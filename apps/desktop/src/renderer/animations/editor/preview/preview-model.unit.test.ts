import { describe, expect, it } from "vitest";
import { ANIMATION_FORMAT, ANIMATION_VERSION, parseAnimationDocument, type AnimationDocument, type Asset } from "@showsteward/protocol";
import { checkFlashing, type FlashCheck, type LayerReport, type LayoutReport } from "@showsteward/player";
import { LONG_NAME } from "../../animations-format.js";
import {
  checkGroups,
  HEAVY_FILE_BYTES,
  LONGEST_MESSAGE,
  ownStart,
  previewChecks,
  previewFrame,
  previewSamples,
  sentWords,
  type PreviewCheck,
} from "./preview-model.js";

function makeDoc(layers: unknown[], samples: Record<string, string> = { user: "mossy_owl" }): AnimationDocument {
  const parsed = parseAnimationDocument({
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: "test",
    name: "Test",
    stage: { width: 1920, height: 1080 },
    durationMs: 4000,
    samples,
    layers,
  });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

const text = (id: string, words: string, extra: Record<string, unknown> = {}) => ({
  type: "text",
  id,
  name: id,
  x: 960,
  y: 300,
  width: 600,
  height: 120,
  text: words,
  ...extra,
});
const report = (id: string, type: LayerReport["type"], extra: Partial<LayerReport> = {}): LayerReport => ({
  id,
  name: id,
  type,
  group: null,
  box: { x: 960, y: 300, width: 600, height: 120 },
  shrink: type === "text" ? 1 : null,
  overflowed: false,
  clippedLines: 0,
  reach: { x: 700, y: 240, width: 520, height: 120 },
  outsideSafeArea: false,
  ...extra,
});
const layout = (layers: LayerReport[]): LayoutReport => ({ layers, safeArea: { x: 656.25, y: 21.6, width: 607.5, height: 1036.8 } });
const calm: FlashCheck = { ok: true, findings: [], limitArea: 57_500, notChecked: [] };
const asset = (id: string, extra: Partial<Asset> = {}): Asset => ({
  id,
  name: id,
  origin: "mine",
  kind: "sound",
  format: "ogg",
  mime: "audio/ogg",
  bytes: 40_000,
  width: null,
  height: null,
  durationMs: 1000,
  alpha: null,
  streamSafety: "stream-safe",
  addedAt: 1,
  credits: null,
  useCount: 1,
  ...extra,
});
const texts = (checks: ReturnType<typeof previewChecks>) => checks.map((c) => `${c.tone}: ${c.text}`);

describe("S-A12 Try it with", () => {
  it("offers the mock-up's samples, the longest message only when the words show one, and the streamer's own words", () => {
    const follow = makeDoc([text("name", "{user}")]);
    const own = ownStart(follow);
    expect(own).toEqual({ name: "mossy_owl", amount: "", message: "" });
    const cards = previewSamples(follow, own);
    expect(cards.map((c) => c.title)).toEqual(["Short name", "Very long name", "Big amount", "Emoji message", "My own"]);
    expect(cards[1]!.variables.user).toBe(LONG_NAME);
    expect(cards[2]!.detail).toBe("DeeDeeBricks donated £1,000.00");

    const cheer = makeDoc([text("name", "{user} cheered {bits}"), text("msg", "{message}")], { user: "tin_can_tom", bits: "500", message: "hi" });
    const cheerCards = previewSamples(cheer, { name: "Me", amount: "42", message: "Hello" });
    expect(cheerCards.map((c) => c.id)).toEqual(["short", "long", "amount", "emoji", "long-message", "own"]);
    expect(cheerCards[2]!.detail).toBe("DeeDeeBricks cheered 100000 bits");
    expect(cheerCards[4]!.variables.message).toBe(LONGEST_MESSAGE);
    expect(LONGEST_MESSAGE).toHaveLength(500);
    expect(cheerCards[5]!.variables).toMatchObject({ user: "Me", bits: "42", message: "Hello" });
  });
});

describe("S-A12 stage frame", () => {
  it("fits the whole stage, or the 9:16 middle a phone crop keeps; a tall stage is shown whole", () => {
    const wide = previewFrame({ width: 1920, height: 1080 }, "wide", { width: 960, height: 1000 });
    expect(wide).toMatchObject({ width: 960, height: 540, stageLeft: -0, scale: 0.5 });
    const vertical = previewFrame({ width: 1920, height: 1080 }, "vertical", { width: 960, height: 540 });
    expect(vertical.height).toBe(540);
    expect(vertical.width).toBeCloseTo(303.75);
    expect(vertical.stageLeft).toBeCloseTo(-328.125);
    expect(vertical.shows.x).toBeCloseTo(656.25);
    const tall = previewFrame({ width: 1080, height: 1920 }, "vertical", { width: 1000, height: 960 });
    expect(tall).toMatchObject({ width: 540, height: 960, stageLeft: -0 });
  });
});

describe("S-A12 checks", () => {
  it("reads the player's layout report: the name shrunk to fit, words cut short, outside the safe area or the stage", () => {
    const doc = makeDoc([text("name", "{user}"), text("note", "Thanks {user}", { overflow: "wrap", maxLines: 2 }), text("tag", "hi")]);
    const checks = previewChecks({
      doc,
      layout: layout([
        report("name", "text", { shrink: 0.62 }),
        report("note", "text", { clippedLines: 3, outsideSafeArea: true }),
        report("tag", "text", { overflowed: true, shrink: 0.3, reach: { x: 1800, y: 10, width: 300, height: 50 } }),
      ]),
      flashing: calm,
      assets: [],
    });
    expect(texts(checks)).toEqual(
      expect.arrayContaining([
        "good: The name fits its box (shrunk to 62%)",
        "warn: “note” loses 3 lines: it shows at most 2.",
        "bad: “tag” does not fit its box, even shrunk to 30%: it is cut short.",
        "warn: “note” goes outside the vertical safe area, so a phone crop cuts it.",
        "warn: “tag” goes past the edge of the stage at some point; that part is not seen.",
        "good: No strong flashing",
      ]),
    );
    expect(checks.find((c) => c.text.startsWith("The name"))?.layer).toBe("name");
  });

  it("uses the player's flashing check and warns of strong flashing", () => {
    const blink = { t: 0, value: 1 };
    const frames = [blink, ...Array.from({ length: 12 }, (_, i) => ({ t: (i + 1) * 100, value: i % 2 ? 1 : 0, easing: "hold" }))];
    const doc = makeDoc([
      {
        type: "shape",
        id: "strobe",
        name: "Strobe",
        shape: "rect",
        x: 960,
        y: 540,
        width: 1920,
        height: 1080,
        fill: { kind: "solid", colour: "#ffffff" },
        tracks: { opacity: frames },
      },
    ]);
    const checks = previewChecks({ doc, layout: layout([report("strobe", "shape")]), flashing: checkFlashing(doc), assets: [] });
    const strong = checks.find((c) => c.id.startsWith("flashing"));
    expect(strong).toMatchObject({ tone: "bad", layer: "strobe" });
    expect(strong?.text).toMatch(/^Strong flashing from 0\.\d s to 1\.\d s, \d+ times a second \(“Strobe”\)/);
  });

  it("finds words hard to read over a bright game, but not on a dark card or with an outline", () => {
    const pale = makeDoc([
      text("small", "NEW FOLLOWER", { colour: "#e0f7ff" }),
      text("name", "{user}", { colour: "#ffffff", outline: { colour: "#000000", width: 6 } }),
    ]);
    const paleChecks = previewChecks({ doc: pale, layout: layout([report("small", "text"), report("name", "text")]), flashing: calm, assets: [] });
    expect(paleChecks.filter((c) => c.id.startsWith("contrast"))).toEqual([
      {
        id: "contrast-small",
        tone: "warn",
        text: "The small line is hard to read over a bright game.",
        layer: "small",
        fix: { label: "Add an outline", screen: "text" },
      },
    ]);

    const card = makeDoc([
      {
        type: "group",
        id: "g",
        name: "Card group",
        width: 800,
        height: 300,
        children: [
          text("name", "{user}"),
          { type: "shape", id: "face", name: "Card", shape: "rect", width: 800, height: 300, fill: { kind: "solid", colour: "#150a18f0" } },
        ],
      },
    ]);
    const cardChecks = previewChecks({
      doc: card,
      layout: layout([report("g", "group"), report("name", "text"), report("face", "shape", { reach: { x: 500, y: 150, width: 900, height: 300 } })]),
      flashing: calm,
      assets: [],
    });
    expect(texts(cardChecks)).toContain("good: The words stand out from what is behind them");
  });

  it("checks files: missing and heavy files, never a sound's stream-safety label; and how a test send went", () => {
    const doc = makeDoc([
      { type: "image", id: "logo", name: "Logo", asset: "logo.png", width: 200, height: 200 },
      { type: "sound", id: "pop", name: "Pop", asset: "pop.ogg" },
      { type: "sound", id: "horn", name: "Horn", asset: "horn.ogg" },
      { type: "video", id: "clip", name: "Clip", asset: "clip.webm", width: 1920, height: 1080, volume: 0 },
    ]);
    const assets = [
      asset("pop.ogg", { name: "Party pop", streamSafety: "unchecked" }),
      asset("horn.ogg", { name: "Air horn", streamSafety: "do-not-stream" }),
      asset("clip.webm", { kind: "video", bytes: HEAVY_FILE_BYTES + 1, width: 3840, height: 2160 }),
    ];
    const checks = previewChecks({ doc, layout: layout([]), flashing: calm, assets });
    expect(texts(checks)).toEqual(
      expect.arrayContaining([
        "bad: “Logo” uses a file that is not in your assets (logo.png), so it is left out.",
        "warn: “clip.webm” is 20 MB. A file this big can make OBS stutter as the animation starts.",
        "warn: “clip.webm” is 3840 × 2160, bigger than the stage. A smaller copy plays more smoothly in OBS.",
      ]),
    );
    expect(texts(checks).filter((t) => /Party pop|Air horn/.test(t))).toEqual([]);
    expect(previewChecks({ doc, layout: null, flashing: calm, assets: null }).map((c) => c.text)).toContain("Your files could not be checked just now.");

    expect(sentWords(1)).toEqual({ kind: "done", title: "Sent. Look at OBS: it plays once in the scene on air" });
    expect(sentWords(0)).toMatchObject({ kind: "warning", title: "Nothing played: no overlay page is open" });
  });
});

describe("S-A12 checks as listed (UX-139)", () => {
  const safe = (id: string): PreviewCheck => ({
    id: `safe-${id}`,
    tone: "warn",
    text: `“${id}” goes outside the vertical safe area, so a phone crop cuts it.`,
    layer: id,
  });
  const edge = (id: string, tone: "warn" | "info"): PreviewCheck => ({
    id: `edge-${id}`,
    tone,
    text: `“${id}” goes past the edge of the stage at some point; that part is not seen.`,
    layer: id,
  });
  const outline: PreviewCheck = {
    id: "contrast-small",
    tone: "warn",
    text: "The small line is hard to read over a bright game.",
    layer: "small",
    fix: { label: "Add an outline", screen: "text" },
  };
  const checks: PreviewCheck[] = [
    { id: "fit-name", tone: "good", text: "The name fits its box", layer: "name" },
    ...["a", "b", "c", "d", "e"].map(safe),
    edge("a", "warn"),
    edge("pic", "info"),
    edge("b", "warn"),
    { id: "flashing", tone: "good", text: "No strong flashing" },
    outline,
  ];

  it("puts checks with a fix first and folds repeated ones into one line with a count, keeping every check", () => {
    const groups = checkGroups(checks);
    expect(groups.map((g) => g.summary ?? g.checks[0]!.text)).toEqual([
      "The small line is hard to read over a bright game.",
      "The name fits its box",
      "5 layers go outside the vertical safe area, so a phone crop cuts them.",
      "3 layers go past the edge of the stage at some point; those parts are not seen.",
      "No strong flashing",
    ]);
    expect(groups[0]!.checks[0]!.fix?.label).toBe("Add an outline");
    expect(groups[2]!.checks.map((c) => c.layer)).toEqual(["a", "b", "c", "d", "e"]);
    expect(groups[3]!.tone).toBe("warn");
    expect(groups.flatMap((g) => g.checks)).toHaveLength(checks.length);
  });

  it("leaves a check of a kind on its own as it is", () => {
    expect(checkGroups([safe("a"), edge("b", "info")]).map((g) => [g.summary, g.checks.length])).toEqual([
      [null, 1],
      [null, 1],
    ]);
  });
});
