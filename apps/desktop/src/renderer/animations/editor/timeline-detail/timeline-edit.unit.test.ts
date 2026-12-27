import { describe, expect, it } from "vitest";
import { ANIMATION_FORMAT, ANIMATION_VERSION, parseAnimationDocument, type AnimationDocument } from "@showsteward/protocol";
import { findLayer } from "../editor-model.js";
import { createEditorStore } from "../editor-store.js";
import {
  addMarker,
  addTrackKey,
  copyKeys,
  dragCommand,
  easingPath,
  moveClip,
  moveKeys,
  linedUpLengths,
  markerLanes,
  markerRowCount,
  moveMarker,
  pasteKeys,
  removeKeys,
  removeMarker,
  renameMarker,
  rulerStep,
  setKeysEasing,
  showingText,
  snapDelta,
  snapTargets,
  stepFrames,
  trimClip,
} from "./timeline-edit.js";

function makeDoc(): AnimationDocument {
  const parsed = parseAnimationDocument({
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: "test",
    name: "Test",
    stage: { width: 1920, height: 1080 },
    durationMs: 6000,
    markers: [
      { name: "hit", t: 300 },
      { name: "name lands", t: 600 },
    ],
    layers: [
      {
        type: "text",
        id: "name",
        name: "Name",
        start: 300,
        width: 600,
        height: 120,
        text: "Hi",
        tracks: {
          position: [
            { t: 300, value: [960, 600] },
            { t: 700, value: [960, 440], easing: "ease-out" },
          ],
          opacity: [
            { t: 300, value: 0 },
            { t: 500, value: 1 },
          ],
        },
        presets: [{ kind: "entrance", preset: "fade", at: 300, durationMs: 200 }],
      },
      { type: "sound", id: "chime", name: "Soft chime", asset: "soft-chime.ogg", start: 300, end: 1600, trimStartMs: 100, startMarker: "hit" },
    ],
  });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

const valid = (doc: AnimationDocument): void => {
  const checked = parseAnimationDocument(doc);
  if (!checked.ok) throw new Error(checked.error);
};
const track = (doc: AnimationDocument, name: "position" | "opacity") => {
  const layer = findLayer(doc, "name");
  return layer && layer.type === "text" ? layer.tracks[name] : undefined;
};

describe("timeline detail: keyframes", () => {
  it("moves a selection by one amount, kept inside the animation, replacing a keyframe it lands on", () => {
    const doc = makeDoc();
    const moved = moveKeys(doc, [{ layer: "name", track: "opacity", t: 300 }], 200);
    expect(track(moved, "opacity")).toEqual([{ t: 500, value: 0, easing: "linear" }]);
    const both = moveKeys(
      doc,
      [
        { layer: "name", track: "position", t: 300 },
        { layer: "name", track: "position", t: 700 },
      ],
      -1000,
    );
    expect(track(both, "position")!.map((f) => f.t)).toEqual([0, 400]);
    valid(both);
  });

  it("removes keyframes, leaving the last value as the one value when a row empties; changes easing; adds one for a property", () => {
    const doc = makeDoc();
    const gone = removeKeys(doc, [
      { layer: "name", track: "position", t: 300 },
      { layer: "name", track: "position", t: 700 },
    ]);
    const layer = findLayer(gone, "name")!;
    expect(layer.type === "text" && [layer.tracks.position, layer.x, layer.y]).toEqual([undefined, 960, 440]);
    expect(track(setKeysEasing(doc, [{ layer: "name", track: "opacity", t: 500 }], "bounce"), "opacity")![1]!.easing).toBe("bounce");
    const added = addTrackKey(doc, "name", "rotation", 1840);
    const l = findLayer(added, "name")!;
    expect(l.type === "text" && l.tracks.rotation).toEqual([{ t: 1840, value: 0, easing: "linear" }]);
    valid(added);
  });

  it("copies and pastes at the playhead, into the selected layer when copied from one", () => {
    const doc = makeDoc();
    const clip = copyKeys(doc, [
      { layer: "name", track: "opacity", t: 300 },
      { layer: "name", track: "opacity", t: 500 },
    ])!;
    const { doc: pasted, keys } = pasteKeys(doc, clip, 2000, "name");
    expect(keys.map((k) => k.t)).toEqual([2000, 2200]);
    expect(track(pasted, "opacity")!.map((f) => f.t)).toEqual([300, 500, 2000, 2200]);
    // Past the end: skipped.
    expect(pasteKeys(doc, clip, 5900, null).keys.map((k) => k.t)).toEqual([5900]);
  });
});

describe("timeline detail: layer bars", () => {
  it("moves a bar with its keyframes and presets; a sound snapped to a marker is lined up with it", () => {
    const doc = makeDoc();
    const moved = moveClip(doc, "name", -200);
    const layer = findLayer(moved, "name")!;
    expect([layer.start, layer.end]).toEqual([100, 5800]);
    expect(layer.type === "text" && [layer.tracks.position!.map((f) => f.t), layer.presets[0]!.at]).toEqual([[100, 500], 100]);
    // A bar that lasts to the end cannot move later.
    expect(moveClip(doc, "name", 500)).toBe(doc);
    const sound = findLayer(moveClip(doc, "chime", 300, "name lands"), "chime")!;
    expect(sound.type === "sound" && [sound.start, sound.end, sound.startMarker]).toEqual([600, 1900, "name lands"]);
  });

  it("trims a sound's start keeping what plays in place, and an end at the end means to the end", () => {
    const doc = makeDoc();
    const later = findLayer(trimClip(doc, "chime", "start", 500), "chime")!;
    expect(later.type === "sound" && [later.start, later.trimStartMs, later.startMarker]).toEqual([500, 300, null]);
    // It cannot start before its file does.
    const earlier = findLayer(trimClip(doc, "chime", "start", 0), "chime")!;
    expect(earlier.type === "sound" && [earlier.start, earlier.trimStartMs]).toEqual([200, 0]);
    expect(findLayer(trimClip(doc, "chime", "end", 9000), "chime")!.end).toBeUndefined();
    valid(trimClip(doc, "name", "end", 100));
  });
});

describe("timeline detail: markers", () => {
  it("adds, renames, moves and removes markers, keeping lined-up sounds with them", () => {
    let doc = addMarker(makeDoc(), 4400, "exit");
    expect(doc.markers.map((m) => m.name)).toEqual(["hit", "name lands", "exit"]);
    expect(addMarker(doc, 100, "hit")).toBe(doc);
    doc = renameMarker(doc, "hit", "boom");
    expect(findLayer(doc, "chime")).toMatchObject({ startMarker: "boom" });
    doc = moveMarker(doc, "boom", 1000);
    expect(findLayer(doc, "chime")).toMatchObject({ start: 1000, end: 2300 });
    // Typed digit by digit the time passes through others ("40" on the way to "4.0"): the sound keeps its length.
    const lengths = linedUpLengths(doc, "boom");
    doc = moveMarker(moveMarker(doc, "boom", 40_000, lengths), "boom", 1200, lengths);
    expect(findLayer(doc, "chime")).toMatchObject({ start: 1200, end: 2500 });
    doc = moveMarker(doc, "boom", 1000);
    doc = removeMarker(doc, "boom");
    expect(findLayer(doc, "chime")).toMatchObject({ start: 1000, startMarker: null });
    valid(doc);
  });
});

describe("timeline detail: snapping, ruler and easing pictures", () => {
  it("clicks onto the nearest target within reach, lands on frames, or moves freely", () => {
    const doc = makeDoc();
    const targets = snapTargets(doc, { playhead: 1840, skipKeys: new Set(["name|position|700"]) });
    // At 240 px a second, 8 px is about 33 ms: 590 is close to "name lands" (600).
    expect(snapDelta([700], -110, targets, { mode: "marks", fps: 30 }, 0.24, false)).toEqual({
      delta: -100,
      target: { t: 600, label: '"name lands"', marker: "name lands" },
    });
    expect(snapDelta([700], -110, targets, { mode: "marks", fps: 30 }, 0.24, true).target).toBeNull();
    expect(snapDelta([700], 455, targets, { mode: "frames", fps: 30 }, 0.24, false).delta).toBe(467);
    expect(stepFrames(0, 1, 30)).toBe(33);
    expect(stepFrames(1000, -1, 60)).toBe(983);
  });

  it("labels the ruler every second at 240 px a second, and draws easing curves", () => {
    expect(rulerStep(240)).toEqual({ label: 1000, minor: 250 });
    expect(rulerStep(30).label).toBe(5000);
    expect(showingText(0, 4700)).toBe("Showing 0 to 4.7 s");
    expect(easingPath("hold")).toBe("M8 52 L252 52 L252 8");
    expect(easingPath("linear").startsWith("M8 52 L")).toBe(true);
  });

  it("a drag is one undo step", () => {
    const store = createEditorStore(makeDoc());
    expect(store.run(dragCommand({ kind: "keys", keys: [{ layer: "name", track: "opacity", t: 500 }], delta: 300 }))).toBe(true);
    expect(store.getState().undoName).toBe("Move keyframe");
    store.undo();
    expect(track(store.getState().doc, "opacity")!.map((f) => f.t)).toEqual([300, 500]);
  });
});

describe("marker rows (UX-080)", () => {
  // 120 px a second; every name 50 px wide.
  const x = (ms: number): number => (ms / 1000) * 120;
  const width = (): number => 50;

  it("puts a name that would touch the one before on the second row, and cuts only what still has no room", () => {
    const places = markerLanes(
      [
        { name: "name lands", t: 650 },
        { name: "Name in", t: 600 },
        { name: "hit", t: 2000 },
        { name: "third", t: 620 },
      ],
      x,
      width,
    );
    expect(places).toEqual([
      // 600 ms is 72 px: the first row; 620 ms (74 px) touches it, so the second row.
      { name: "Name in", lane: 0, max: 0 },
      { name: "third", lane: 1, max: null },
      // 650 ms (78 px) has no free row: it goes where the row ends first (row 0), and "Name in" is cut to 78 - 72 - 6.
      { name: "name lands", lane: 0, max: null },
      { name: "hit", lane: 0, max: null },
    ]);
    expect(markerRowCount(places)).toBe(2);
  });

  it("gives markers 50 ms apart a row each, both whole (600 and 650 ms at the default zoom)", () => {
    expect(
      markerLanes(
        [
          { name: "Name in", t: 600 },
          { name: "name lands", t: 650 },
        ],
        x,
        width,
      ),
    ).toEqual([
      { name: "Name in", lane: 0, max: null },
      { name: "name lands", lane: 1, max: null },
    ]);
  });

  it("keeps one row when no names touch", () => {
    const places = markerLanes(
      [
        { name: "a", t: 0 },
        { name: "b", t: 1000 },
      ],
      x,
      width,
    );
    expect(places.map((p) => [p.lane, p.max])).toEqual([
      [0, null],
      [0, null],
    ]);
    expect(markerRowCount(places)).toBe(1);
    expect(markerRowCount([])).toBe(1);
  });
});
