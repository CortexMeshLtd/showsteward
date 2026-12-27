import { describe, expect, it } from "vitest";
import {
  ANIMATION_FORMAT,
  ANIMATION_VERSION,
  parseAnimationDocument,
  type AnimationDocument,
  type ParticleLayer,
  type VisualLayer,
} from "@showsteward/protocol";
import { builtInLibrary, checkFlashing, sampleLayer } from "@showsteward/player";
import { transformLayers } from "../editor-commands.js";
import { findLayer } from "../editor-model.js";
import * as simple from "../editor-simple.js";
import { createEditorStore } from "../editor-store.js";
import { keyValueCommand, layerKeys, moveKeysCommand } from "../timeline-detail/timeline-edit.js";
import {
  addParticleColour,
  addParticles,
  flashNote,
  kindOfRoute,
  presetOf,
  presetRefusal,
  removeParticleColour,
  removePreset,
  setGlowStyle,
  setParticlePreset,
  setParticleSettings,
  setPreset,
  setPresetSettings,
  usesDirection,
} from "./effects-format.js";

function makeDoc(layers: unknown[], extra: Record<string, unknown> = {}): AnimationDocument {
  const parsed = parseAnimationDocument({
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: "test",
    name: "Test",
    stage: { width: 1920, height: 1080 },
    durationMs: 4000,
    layers,
    ...extra,
  });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

const box = { type: "shape", id: "box", name: "Box", shape: "rect", x: 960, y: 540, width: 400, height: 200, fill: { kind: "solid", colour: "#ff5fa8" } };
const valid = (doc: AnimationDocument): void => {
  const checked = parseAnimationDocument(doc);
  expect(checked.ok ? null : checked.error).toBeNull();
};
const layer = (doc: AnimationDocument, id: string) => findLayer(doc, id) as VisualLayer;

describe("movement presets (S-A08)", () => {
  it("puts on, changes, replaces and removes a preset, leaving the tracks as they were", () => {
    const store = createEditorStore(makeDoc([box], { markers: [{ name: "exit", t: 3000 }] }));
    expect(store.run(setPreset(["box"], "entrance", "slide", { durationMs: 500, feel: "springy", from: "left" }))).toBe(true);
    let entrance = presetOf(layer(store.getState().doc, "box"), "entrance")!;
    expect(entrance).toMatchObject({ preset: "slide", at: 0, durationMs: 500, feel: "springy", from: "left" });
    expect(layer(store.getState().doc, "box").tracks.position?.length).toBeGreaterThan(1);

    // Longer, then a different preset: the settings are kept, the old keyframes go.
    store.run(setPresetSettings(["box"], "entrance", { durationMs: 800 }));
    store.run(setPreset(["box"], "entrance", "pop"));
    entrance = presetOf(layer(store.getState().doc, "box"), "entrance")!;
    expect(entrance).toMatchObject({ preset: "pop", durationMs: 800, feel: "springy" });
    expect(layer(store.getState().doc, "box").tracks.position).toBeUndefined();

    // An exit starts at the "exit" marker; an emphasis goes between them; none overlap.
    store.run(setPreset(["box"], "exit", "fade"));
    store.run(setPreset(["box"], "emphasis", "shake"));
    const after = layer(store.getState().doc, "box");
    const exit = presetOf(after, "exit")!;
    const emphasis = presetOf(after, "emphasis")!;
    expect(exit.at).toBe(3000);
    expect(emphasis.at).toBeGreaterThan(entrance.at + entrance.durationMs);
    expect(emphasis.at + emphasis.durationMs).toBeLessThan(exit.at);
    valid(store.getState().doc);

    // Removing the emphasis leaves the entrance's and exit's keyframes alone.
    const opacity = after.tracks.opacity;
    store.run(removePreset(["box"], "emphasis"));
    const removed = layer(store.getState().doc, "box");
    expect(presetOf(removed, "emphasis")).toBeNull();
    expect(removed.tracks.rotation).toBeUndefined();
    expect(removed.tracks.opacity).toEqual(opacity);
    store.undo();
    expect(presetOf(layer(store.getState().doc, "box"), "emphasis")?.preset).toBe("shake");
  });

  it("keeps a layer where it was moved, and as large, when its entrance is changed or taken off", () => {
    const store = createEditorStore(makeDoc([{ ...box, width: 400 }], { markers: [{ name: "exit", t: 3000 }] }));
    store.run(setPreset(["box"], "entrance", "slide", { from: "left" }));
    store.run(setPreset(["box"], "exit", "slide"));
    const at = simple.openingTime(store.getState().doc);
    store.run(transformLayers(["box"], { move: [300, 200] }, at));
    const moved = layer(store.getState().doc, "box");
    // It comes from as far to its left as before, and leaves from where it is now.
    expect(moved).toMatchObject({ x: 1260, y: 740 });
    expect(moved.tracks.position!.map((f) => f.value)).toEqual([
      [1140, 740],
      [1260, 740],
      [1260, 740],
      [1260, 740],
    ]);
    const resting = (): readonly number[] => sampleLayer(layer(store.getState().doc, "box"), 1500, store.getState().doc).position;
    store.run(setPresetSettings(["box"], "entrance", { durationMs: 450, feel: "springy" }));
    expect(resting()).toEqual([1260, 740]);
    store.run(setPreset(["box"], "entrance", "fade"));
    expect(resting()).toEqual([1260, 740]);
    store.run(removePreset(["box"], "entrance"));
    store.run(removePreset(["box"], "exit"));
    expect(layer(store.getState().doc, "box")).toMatchObject({ x: 1260, y: 740, tracks: {} });
    valid(store.getState().doc);

    // A size set on a Pop, and one typed for its last keyframe alone, stay through another entrance.
    store.run(setPreset(["box"], "entrance", "pop"));
    const end = simple.openingTime(store.getState().doc);
    store.run(transformLayers(["box"], { scale: 1.5 }, end));
    store.run(setPreset(["box"], "entrance", "fade"));
    expect(layer(store.getState().doc, "box")).toMatchObject({ scale: [1.5, 1.5] });
    store.run(setPreset(["box"], "entrance", "pop"));
    store.run(keyValueCommand({ layer: "box", track: "scale", t: end }, [2, 2]));
    store.run(setPresetSettings(["box"], "entrance", { durationMs: 600 }));
    expect(layer(store.getState().doc, "box").tracks.scale?.at(-1)?.value).toEqual([2, 2]);
  });

  it("a preset moved in the timeline goes with its keyframes; one pulled apart becomes ordinary keyframes", () => {
    const store = createEditorStore(makeDoc([box]));
    store.run(setPreset(["box"], "entrance", "slide"));
    const keys = layerKeys(layer(store.getState().doc, "box"));
    store.run(moveKeysCommand(keys, 1000));
    expect(presetOf(layer(store.getState().doc, "box"), "entrance")?.at).toBe(1000);
    store.run(removePreset(["box"], "entrance"));
    expect(layerKeys(layer(store.getState().doc, "box"))).toEqual([]);

    store.run(setPreset(["box"], "entrance", "slide"));
    const before = store.getState().doc;
    const some = moveKeysCommand(
      keys.filter((k) => k.track === "position"),
      1000,
    );
    store.run(some);
    const apart = layer(store.getState().doc, "box");
    expect(presetOf(apart, "entrance")).toBeNull();
    expect(layerKeys(apart)).toHaveLength(keys.length);
    expect(some.note!(before, store.getState().doc)?.title).toBe("The entrance is now your own keyframes");
  });

  it("slides and bounces a line its group places by its offset, takes that off again, and the Simple view uses the same presets", () => {
    const marquee = builtInLibrary().get("marquee-follow")!;
    const name = simple.mainTextLayer(marquee)!.id;
    expect(presetRefusal(marquee, name, "entrance", "slide")).toBeNull();
    expect(presetRefusal(marquee, name, "emphasis", "bounce")).toBeNull();
    const store = createEditorStore(marquee);
    expect(store.run(setPreset([name], "entrance", "slide"))).toBe(true);
    expect(store.run(setPresetSettings([name], "entrance", { from: "left" }))).toBe(true);
    expect(store.run(setPreset([name], "emphasis", "bounce"))).toBe(true);
    const moved = layer(store.getState().doc, name);
    expect(moved.tracks.position).toBeUndefined();
    expect(moved.tracks.offset?.[0]?.value).toEqual([-120, 0]);
    expect(moved.tracks.offset?.at(-1)?.value).toEqual([0, 0]);
    valid(store.getState().doc);
    store.run(removePreset([name], "entrance"));
    store.run(removePreset([name], "emphasis"));
    expect(layer(store.getState().doc, name).tracks.offset).toBeUndefined();
    expect(usesDirection("entrance", "slide")).toBe(true);
    expect(usesDirection("entrance", "pop")).toBe(false);
    expect(simple.setPreset).toBe(setPreset);
    expect(simple.SIMPLE_PRESETS.exit).toEqual(["fade", "slide", "pop"]);
    expect(kindOfRoute("#animations/x/effects/exit")).toBe("exit");
    expect(kindOfRoute("#animations/x/effects")).toBe("entrance");
  });

  it("gives the glow preset its glow track, with the layer's own colour and size", () => {
    const store = createEditorStore(makeDoc([box]));
    store.run(setPreset(["box"], "entrance", "glow"));
    store.run(setGlowStyle(["box"], { colour: "#00ff00", size: 500 }));
    const glowing = layer(store.getState().doc, "box");
    expect(glowing.tracks.glow?.length).toBeGreaterThan(1);
    expect(glowing.glowStyle).toEqual({ colour: "#00ff00", size: 200 });
    store.run(setGlowStyle(["box"], { colour: { theme: "accent" } }));
    expect(layer(store.getState().doc, "box").glowStyle.colour).toEqual({ theme: "accent" });
    valid(store.getState().doc);
  });
});

describe("particles and flashing (S-A08)", () => {
  it("adds a particle layer and changes its preset, settings and colours", () => {
    const store = createEditorStore(makeDoc([box]), { selection: ["box"] });
    store.run(addParticles("confetti", null));
    const added = store.getState().doc.layers.find((l) => l.type === "particles") as ParticleLayer;
    expect(added).toMatchObject({ name: "Confetti", preset: "confetti", count: 150 });
    expect(store.getState().selection).toEqual(["box"]);

    store.run(setParticlePreset(added.id, "sparks"));
    store.run(setParticleSettings(added.id, { count: 999, size: "large", from: "bottom" }));
    store.run(addParticleColour(added.id));
    store.run(removeParticleColour(added.id, 0));
    const changed = findLayer(store.getState().doc, added.id) as ParticleLayer;
    expect(changed).toMatchObject({ name: "Sparks", preset: "sparks", count: 400, size: "large", from: "bottom" });
    expect(changed.colours).toHaveLength(added.colours.length);
    valid(store.getState().doc);
  });

  it("words the flashing check: fine, or strong flashing with when and which layer", () => {
    const calm = makeDoc([box]);
    expect(flashNote(checkFlashing(calm), calm)).toMatchObject({ tone: "good", title: "No strong flashing found", at: null });

    const strobe = Array.from({ length: 20 }, (_, i) => ({ t: i * 100, value: i % 2, easing: "hold" }));
    const flashing = makeDoc(
      [{ ...box, id: "strobe", name: "Strobe", width: 1920, height: 1080, fill: { kind: "solid", colour: "#ffffff" }, tracks: { opacity: strobe } }],
      { reduceFlashing: false },
    );
    const note = flashNote(checkFlashing(flashing), flashing);
    expect(note.tone).toBe("warn");
    expect(note.title).toMatch(/^Strong flashing at /);
    expect(note.text).toMatch(/^Strobe flashes about \d+ times a second/);
    expect(note.text).toMatch(/turn on Reduce flashing/);
  });
});
