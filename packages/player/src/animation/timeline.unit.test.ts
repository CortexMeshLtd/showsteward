import { allLayers, animationDocumentSchema, parseAnimationDocument, PRESETS_BY_KIND, textLayerSchema, type Easing } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { MARQUEE_EVENTS, marqueeAnimations } from "../animation-packs/index.js";
import { cssEasing, ease } from "./easing.js";
import { createParticleSystem } from "./particles.js";
import { applyPreset, expandPreset } from "./presets.js";
import { sampleLayer, sampleTrack, type TrackFrame } from "./sample.js";
import { fillText, isBlank } from "./text.js";
import { FakeCanvasContext } from "./testing.js";

const round = (v: number) => Math.round(v * 1000) / 1000;

describe("easing and keyframes", () => {
  it("gives fixed values at fixed points for every easing, and a matching CSS easing", () => {
    const at = (e: Easing) => [0, 0.25, 0.5, 0.75, 1].map((p) => round(ease(e, p)));
    expect(at("linear")).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(at("ease-out")).toEqual([0, 0.378, 0.685, 0.907, 1]);
    expect(at("ease-in-out")).toEqual([0, 0.129, 0.5, 0.871, 1]);
    expect(at("bounce")).toEqual([0, 0.473, 0.766, 0.973, 1]);
    expect(at("hold")).toEqual([0, 0, 0, 0, 1]);
    expect(ease("elastic", 0)).toBe(0);
    expect(ease("elastic", 1)).toBe(1);
    expect(Math.max(...Array.from({ length: 50 }, (_, i) => ease("elastic", i / 50)))).toBeGreaterThan(1); // overshoots
    expect(cssEasing("ease-out")).toBe("cubic-bezier(0, 0, 0.58, 1)");
    expect(cssEasing("hold")).toBe("steps(1, jump-end)");
    expect(cssEasing("bounce")).toMatch(/^linear\(0, .*, 1\)$/);
  });

  it("interpolates a track between keyframes, holds before the first and after the last, and eases on arrival", () => {
    const frames: TrackFrame<number>[] = [
      { t: 100, value: 0, easing: "linear" },
      { t: 300, value: 1, easing: "linear" },
      { t: 500, value: 0.5, easing: "ease-out" },
      { t: 600, value: 0, easing: "hold" },
    ];
    expect([0, 100, 200, 300, 400, 550, 599, 600, 900].map((t) => round(sampleTrack(frames, t)))).toEqual([0, 0, 0.5, 1, 0.658, 0.5, 0.5, 0, 0]);
    // Reduce flashing: a hold shorter than 334 ms becomes a blend.
    expect(round(sampleTrack(frames, 550, true))).toBe(0.25);
    const pos: TrackFrame<readonly [number, number]>[] = [
      { t: 0, value: [0, 0], easing: "linear" },
      { t: 1000, value: [100, -50], easing: "linear" },
    ];
    expect(sampleTrack(pos, 250)).toEqual([25, -12.5]);
  });

  it("puts a layer where its tracks say at each moment and only within its window", () => {
    const layer = textLayerSchema.parse({
      type: "text",
      id: "n",
      name: "Name",
      x: 960,
      y: 400,
      width: 800,
      height: 100,
      text: "{user}",
      start: 200,
      end: 1000,
      tracks: {
        opacity: [
          { t: 200, value: 0 },
          { t: 400, value: 1 },
        ],
      },
    });
    const doc = { durationMs: 2000, reduceFlashing: true };
    expect(sampleLayer(layer, 100, doc).visible).toBe(false);
    expect(sampleLayer(layer, 300, doc)).toMatchObject({ visible: true, opacity: 0.5, position: [960, 400], scale: [1, 1] });
    expect(sampleLayer(layer, 1000, doc).visible).toBe(false);
  });
});

describe("text variables", () => {
  it("fills variables as plain text, leaves missing ones blank and keeps literal braces", () => {
    expect(fillText("{user} cheered {bits} bits", { user: "tin_can_tom", bits: "500" })).toBe("tin_can_tom cheered 500 bits");
    expect(fillText("Thanks {user}{message}", { user: "a" })).toBe("Thanks a");
    expect(fillText("{{user}} and {user}", { user: "{bits}<b>" })).toBe("{user} and {bits}<b>");
    expect(fillText("{user}", { user: "line\nbreak\u0007" })).toBe("line break ");
    expect(fillText("{user} gave {amount}", { user: "Jo\u202E", amount: "£10.00" })).toBe("Jo gave £10.00");
    expect(fillText("{toString}", {})).toBe("");
    expect(fillText("{user}", { user: "x".repeat(900) })).toHaveLength(500);
    expect(fillText("Gifted {count|a sub|# subs}", { count: "1" })).toBe("Gifted a sub");
    expect(fillText("Gifted {count|a sub|# subs}", { count: "5" })).toBe("Gifted 5 subs");
    expect(fillText("Raid · {viewers|# viewer|# viewers}", {})).toBe("Raid · ");
    expect(isBlank('"{message}"', { message: "" })).toBe(true);
    expect(isBlank('"{message}"', { message: "hi" })).toBe(false);
    expect(isBlank("Hype train", {})).toBe(false);
  });
});

describe("presets", () => {
  const rest = { position: [960, 400] as const, scale: [1, 1] as const, rotation: 0, opacity: 1 };

  it("expands each preset to keyframes around the layer's resting state", () => {
    expect(expandPreset(rest, { kind: "entrance", preset: "pop", at: 300, durationMs: 400 })).toEqual({
      scale: [
        { t: 300, value: [0.6, 0.6], easing: "linear" },
        { t: 700, value: [1, 1], easing: "ease-out" },
      ],
      opacity: [
        { t: 300, value: 0, easing: "linear" },
        { t: 540, value: 1, easing: "linear" },
      ],
    });
    expect(expandPreset(rest, { kind: "entrance", preset: "slide", at: 0, durationMs: 500, from: "left", distance: 200, feel: "sharp" }).position).toEqual([
      { t: 0, value: [760, 400], easing: "linear" },
      { t: 500, value: [960, 400], easing: "linear" },
    ]);
    expect(expandPreset(rest, { kind: "exit", preset: "fade", at: 1000, durationMs: 300 })).toEqual({
      opacity: [
        { t: 1000, value: 1, easing: "linear" },
        { t: 1300, value: 0, easing: "ease-in-out" },
      ],
    });
    expect(expandPreset(rest, { kind: "emphasis", preset: "shake", at: 0, durationMs: 600 }).rotation?.map((f) => f.value)).toEqual([0, 6, -6, 4, -4, 2, 0]);
  });

  it("offers all six presets for entrances, emphasis and exits (S-A08); Glow is a real glow, back to rest after", () => {
    for (const kind of ["entrance", "emphasis", "exit"] as const) {
      expect(PRESETS_BY_KIND[kind]).toEqual(["pop", "slide", "fade", "bounce", "shake", "glow"]);
      for (const preset of PRESETS_BY_KIND[kind])
        expect(Object.keys(expandPreset(rest, { kind, preset, at: 0, durationMs: 600 })).length, `${kind} ${preset}`).toBeGreaterThan(0);
    }
    const glow = expandPreset(rest, { kind: "emphasis", preset: "glow", at: 100, durationMs: 1000 }).glow;
    expect(glow?.map((f) => [f.t, f.value])).toEqual([
      [100, 0],
      [500, 1],
      [1100, 0],
    ]);
    expect(expandPreset(rest, { kind: "exit", preset: "glow", at: 0, durationMs: 400 }).opacity?.at(-1)?.value).toBe(0);
  });

  it("writes a preset into editable keyframes, replacing the span it covers and the earlier preset of its kind", () => {
    const layer = textLayerSchema.parse({
      type: "text",
      id: "n",
      name: "N",
      x: 960,
      y: 400,
      width: 10,
      height: 10,
      text: "x",
      tracks: {
        opacity: [
          { t: 0, value: 1 },
          { t: 350, value: 0.2 },
          { t: 2000, value: 1 },
        ],
      },
    });
    const once = applyPreset(layer, { kind: "entrance", preset: "fade", at: 300, durationMs: 400 });
    expect(once.tracks.opacity?.map((f) => f.t)).toEqual([0, 300, 700, 2000]);
    const twice = applyPreset(once, { kind: "entrance", preset: "pop", at: 100, durationMs: 200 });
    expect(twice.presets).toEqual([expect.objectContaining({ kind: "entrance", preset: "pop" })]);
    expect(
      parseAnimationDocument({
        format: "showsteward-animation",
        version: 1,
        id: "p",
        name: "P",
        stage: { width: 100, height: 100 },
        durationMs: 3000,
        layers: [twice],
      }).ok,
    ).toBe(true);
  });
});

describe("particles", () => {
  const settings: Parameters<typeof createParticleSystem>[0] = {
    preset: "fireworks",
    count: 300,
    size: "medium",
    speed: "medium",
    spread: "wide",
    from: "top",
    colours: ["#ffffff"],
    seed: 7,
  };

  it("is deterministic: seeking to t gives the same picture whether reached directly, stepwise or by going back", () => {
    const direct = createParticleSystem(settings, { width: 1920, height: 1080 }, 6000);
    direct.stepTo(1000);
    const stepped = createParticleSystem(settings, { width: 1920, height: 1080 }, 6000);
    for (let t = 0; t <= 4000; t += 37) stepped.stepTo(t);
    stepped.stepTo(1000);
    expect(stepped.alive()).toBe(direct.alive());
    const a = new FakeCanvasContext();
    const b = new FakeCanvasContext();
    direct.draw(a, 1);
    stepped.draw(b, 1);
    expect(a.calls).toEqual(b.calls);
    expect(direct.alive()).toBeGreaterThan(0);
    expect(direct.alive()).toBeLessThanOrEqual(400);
  });

  it("never has more than 400 pieces on screen, for any preset", () => {
    for (const preset of ["fireworks", "streamers", "finale", "confetti", "sparks", "hearts", "snow"] as const) {
      const system = createParticleSystem({ ...settings, preset, count: 400 }, { width: 1920, height: 1080 }, 9000);
      let most = 0;
      for (let t = 0; t <= 9000; t += 250) {
        system.stepTo(t);
        most = Math.max(most, system.alive());
      }
      expect(most, preset).toBeLessThanOrEqual(400);
      expect(most, preset).toBeGreaterThan(0);
    }
  });
});

describe("the Marquee alert set", () => {
  it("has one valid animation per S-09 alert, with its id, name and length", () => {
    const docs = marqueeAnimations();
    expect(docs.map((d) => [d.id, d.name, d.durationMs])).toEqual([
      ["marquee-follow", "Marquee · Follow", 6000],
      ["marquee-subscriber", "Marquee · Subscriber", 6000],
      ["marquee-resub", "Marquee · Resub", 6000],
      ["marquee-gift", "Marquee · Gift", 5000],
      ["marquee-cheer", "Marquee · Cheer", 6000],
      ["marquee-raid", "Marquee · Raid", 6000],
      ["marquee-donation", "Marquee · Donation", 8000],
      ["marquee-reward", "Marquee · Reward", 6000],
      ["marquee-hype-train", "Marquee · Hype Train", 6000],
    ]);
    expect(MARQUEE_EVENTS.map((e) => e.id)).toEqual(docs.map((d) => d.id));
    for (const doc of docs) {
      // Survives a round trip as JSON: the stored form is the document.
      expect(animationDocumentSchema.parse(JSON.parse(JSON.stringify(doc))), doc.id).toEqual(doc);
      expect(doc).toMatchObject({ group: "alert-sets", set: "marquee", stage: { width: 1920, height: 1080 }, reduceFlashing: true });
      const layers = allLayers(doc);
      // No bundled files: no image, video or sound layers.
      expect(
        layers.filter((l) => ["image", "animated-image", "video", "sound"].includes(l.type)),
        doc.id,
      ).toEqual([]);
      // Every variable the texts use is in the samples.
      const texts = layers.flatMap((l) => (l.type === "text" ? [l.text] : []));
      for (const text of texts) expect(isBlank(text, doc.samples), `${doc.id}: ${text}`).toBe(false);
    }
  });
});
