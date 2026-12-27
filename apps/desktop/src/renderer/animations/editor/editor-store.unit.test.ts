import { describe, expect, it } from "vitest";
import { ANIMATION_FORMAT, ANIMATION_VERSION, parseAnimationDocument, type AnimationDocument } from "@showsteward/protocol";
import { builtInAnimations, builtInLibrary, templateDocument } from "@showsteward/player";
import {
  addKeyframe,
  addLayer,
  bringToFront,
  duplicateLayers,
  groupLayers,
  moveLayer,
  newShapeLayer,
  newTextLayer,
  removeFromGroup,
  removeLayers,
  renameLayer,
  setHidden,
  setLocked,
  setProp,
  transformLayers,
} from "./editor-commands.js";
import { findLayer, findPlace, layerCount, layerMiddle, MAX_LAYERS } from "./editor-model.js";
import {
  colourSlots,
  exitPoint,
  heldSlots,
  mainTextLayer,
  openingTime,
  placeOnScreen,
  screenCell,
  setLength,
  setPreset,
  setSize,
  setSlotColour,
  setSound,
  setText,
  soundLayer,
} from "./editor-simple.js";
import { rehomed, type LayerBoxes } from "./editor-place.js";
import { COALESCE_MS, createEditorStore, REPLAY_LEAD_MS, type EditorStore } from "./editor-store.js";
import { togglePlay } from "./editor-timeline.js";
import type { EditorApi } from "./use-editor.js";

function makeDoc(layers: unknown[] = []): AnimationDocument {
  const parsed = parseAnimationDocument({
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: "test",
    name: "Test",
    stage: { width: 1920, height: 1080 },
    durationMs: 6000,
    layers,
  });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

const text = (id: string, extra: Record<string, unknown> = {}) => ({
  type: "text",
  id,
  name: id,
  x: 960,
  y: 540,
  width: 600,
  height: 120,
  text: "Hi",
  ...extra,
});

/** A store whose clock the test moves. */
function storeFor(doc: AnimationDocument) {
  let clock = 0;
  const store = createEditorStore(doc, { now: () => clock });
  return { store, later: (ms: number) => (clock += ms) };
}

const ids = (doc: AnimationDocument): string[] => doc.layers.map((l) => l.id);

describe("editor store: commands, undo and redo", () => {
  it("runs named commands, undoes and redoes them, and refuses changes to built-ins", () => {
    const { store } = storeFor(makeDoc([text("a")]));
    expect(store.run(renameLayer("a", "  Big   name "))).toBe(true);
    expect(findLayer(store.getState().doc, "a")?.name).toBe("Big name");
    expect(store.getState()).toMatchObject({ canUndo: true, undoName: "Rename layer", revision: 1 });
    // Nothing changes: no step.
    expect(store.run(renameLayer("a", "Big name"))).toBe(false);
    expect(store.undo()).toBe(true);
    expect(findLayer(store.getState().doc, "a")?.name).toBe("a");
    expect(store.getState()).toMatchObject({ canUndo: false, canRedo: true, redoName: "Rename layer" });
    expect(store.redo()).toBe(true);
    expect(findLayer(store.getState().doc, "a")?.name).toBe("Big name");

    const builtIn = createEditorStore(makeDoc([text("a")]), { readOnly: true });
    expect(builtIn.run(renameLayer("a", "x"))).toBe(false);
    expect(builtIn.getState().revision).toBe(0);
  });

  it("joins typing and drags into one undo step until they pause or settle", () => {
    const { store, later } = storeFor(makeDoc([text("a")]));
    store.run(setText("a", "H"));
    later(200);
    store.run(setText("a", "He"));
    later(200);
    store.run(setText("a", "Hey"));
    expect(store.undo()).toBe(true);
    expect(findLayer(store.getState().doc, "a")).toMatchObject({ text: "Hi" });
    expect(store.getState().canUndo).toBe(false);

    store.redo();
    store.run(setText("a", "Hey!"));
    store.settle();
    store.run(setText("a", "Hey!!"));
    later(COALESCE_MS + 1);
    store.run(setText("a", "Hey!!!"));
    store.undo();
    expect(findLayer(store.getState().doc, "a")).toMatchObject({ text: "Hey!!" });
    store.undo();
    expect(findLayer(store.getState().doc, "a")).toMatchObject({ text: "Hey!" });
  });

  it("keeps the selection to layers that exist and the playhead inside the animation", () => {
    const { store } = storeFor(makeDoc([text("a"), text("b")]));
    store.select(["a", "gone", "b", "a"]);
    expect(store.getState().selection).toEqual(["a", "b"]);
    store.run(removeLayers(["b"]));
    expect(store.getState().selection).toEqual([]);
    store.undo();
    expect(store.getState().selection).toEqual(["a", "b"]);
    const seeks = store.getState().seekCount;
    store.seek(99_000);
    expect(store.getState()).toMatchObject({ playhead: 6000, seekCount: seeks + 1 });
    store.tick(1200);
    expect(store.getState()).toMatchObject({ playhead: 1200, seekCount: seeks + 1 });
  });
});

describe("layer commands (S-A07)", () => {
  it("adds layers in front of the selected one, with fresh ids, up to 40", () => {
    const { store } = storeFor(makeDoc([text("a"), text("b")]));
    store.run(addLayer(newTextLayer(store.getState().doc), "b"));
    const doc = store.getState().doc;
    expect(ids(doc)).toEqual(["a", "text", "b"]);
    expect(store.getState().selection).toEqual(["text"]);
    store.run(addLayer(newTextLayer(doc), null));
    expect(ids(store.getState().doc)[0]).toBe("text-2");

    const full = makeDoc(Array.from({ length: MAX_LAYERS }, (_, i) => text(`t${i}`)));
    const s = createEditorStore(full);
    expect(s.run(addLayer(newShapeLayer(full), null))).toBe(false);
    expect(s.run(duplicateLayers(["t0"]))).toBe(false);
    expect(layerCount(s.getState().doc)).toBe(MAX_LAYERS);
  });

  it("duplicates, hides, locks, reorders and deletes", () => {
    const { store } = storeFor(makeDoc([text("a"), text("b"), text("c")]));
    store.run(duplicateLayers(["b"]));
    expect(ids(store.getState().doc)).toEqual(["a", "b-copy", "b", "c"]);
    expect(findLayer(store.getState().doc, "b-copy")?.name).toBe("b (copy)");
    store.run(setHidden("a", true));
    store.run(setLocked("a", true));
    expect(findLayer(store.getState().doc, "a")).toMatchObject({ hidden: true, locked: true });
    store.run(bringToFront("c", 0));
    expect(ids(store.getState().doc)).toEqual(["c", "a", "b-copy", "b"]);
    store.run(moveLayer("c", null, 3, 0));
    expect(ids(store.getState().doc)).toEqual(["a", "b-copy", "b", "c"]);
    store.run(removeLayers(["b-copy", "c"]));
    expect(ids(store.getState().doc)).toEqual(["a", "b"]);
  });

  it("groups and ungroups without moving anything on screen", () => {
    const { store } = storeFor(
      makeDoc([text("a", { x: 400, y: 300, width: 200, height: 100 }), text("b", { x: 800, y: 500, width: 200, height: 100 }), text("c")]),
    );
    store.run(groupLayers(["a", "b"], 0));
    const grouped = store.getState().doc;
    expect(ids(grouped)).toEqual(["group", "c"]);
    const group = findLayer(grouped, "group");
    expect(group).toMatchObject({ type: "group", x: 600, y: 400, width: 600, height: 300 });
    // Positions inside the group are measured from its top-left corner (300, 250).
    expect(findLayer(grouped, "a")).toMatchObject({ x: 100, y: 50 });
    // Groups are one level deep.
    expect(store.run(groupLayers(["group", "c"], 0))).toBe(false);
    expect(store.run(moveLayer("group", "group", 0, 0))).toBe(false);

    store.run(removeFromGroup("b", 0));
    expect(findPlace(store.getState().doc, "b")?.parent).toBeNull();
    expect(findLayer(store.getState().doc, "b")).toMatchObject({ x: 800, y: 500 });
    store.run(removeFromGroup("group", 0));
    expect(ids(store.getState().doc)).toEqual(["b", "a", "c"]);
    expect(findLayer(store.getState().doc, "a")).toMatchObject({ x: 400, y: 300 });
  });
});

describe("a layer leaving its group, or going into one, is drawn where it was", () => {
  /** Where a layer's anchor is drawn, its size and its turn, through its group's. */
  const drawn = (doc: AnimationDocument, id: string, boxes: LayerBoxes = new Map()) => {
    const { layer, parent } = findPlace(doc, id)!;
    const out = rehomed(layer, parent, null, 0, doc, boxes) as Extract<AnimationDocument["layers"][number], { type: "text" }>;
    return { x: out.x, y: out.y, scale: out.scale, rotation: out.rotation, opacity: out.opacity };
  };
  const grouped = (over: Record<string, unknown>, child: Record<string, unknown> = {}): AnimationDocument =>
    makeDoc([
      {
        type: "group",
        id: "card",
        name: "Card",
        x: 960,
        y: 540,
        width: 400,
        height: 200,
        ...over,
        children: [text("line", { x: 100, y: 50, width: 200, height: 40, ...child }), text("other")],
      },
      text("top", { x: 300, y: 300 }),
    ]);

  it("out of a group at half size: at the place and size drawn, its movement too", () => {
    const { store } = storeFor(
      grouped(
        { scale: [0.5, 0.5], opacity: 0.8 },
        {
          tracks: {
            position: [
              { t: 0, value: [0, 50] },
              { t: 400, value: [100, 50] },
            ],
          },
        },
      ),
    );
    store.run(removeFromGroup("line", 400));
    // The group's corner is drawn at 860, 490; half of 100, 50 in from it.
    const out = findLayer(store.getState().doc, "line")!;
    expect(out).toMatchObject({ x: 910, y: 515, scale: [0.5, 0.5], opacity: 0.8 });
    expect("tracks" in out && out.tracks.position?.map((f) => f.value)).toEqual([
      [860, 515],
      [910, 515],
    ]);
  });

  it("a line its group lays out takes the place and size the stage gave it", () => {
    // The group fits its words: 600 wide here, not its own 400, so its corner is at 660, 440.
    const boxes: LayerBoxes = new Map([
      ["card", { x: 960, y: 540, width: 600, height: 200 }],
      ["line", { x: 300, y: 80, width: 360, height: 60 }],
    ]);
    const fit = { minWidth: 100, maxWidth: 900, padding: { left: 10, right: 10, top: 10, bottom: 10 } };
    const { store } = storeFor(grouped({ fit }, { flow: true }));
    store.run(removeFromGroup("line", 0, boxes));
    expect(findLayer(store.getState().doc, "line")).toMatchObject({ x: 960, y: 520, width: 360, height: 60, flow: false });
  });

  it("into a turned, larger group and out again, and grouping what is in one: nothing moves", () => {
    const doc = grouped({ scale: [2, 2], rotation: 90 });
    const { store } = storeFor(doc);
    const before = drawn(doc, "top");
    store.run(moveLayer("top", "card", 0, 0));
    expect(findPlace(store.getState().doc, "top")?.parent?.id).toBe("card");
    expect(findLayer(store.getState().doc, "top")).toMatchObject({ scale: [0.5, 0.5], rotation: -90 });
    expect(drawn(store.getState().doc, "top")).toEqual(before);
    const line = drawn(store.getState().doc, "line");
    store.run(groupLayers(["line"], 0));
    expect(drawn(store.getState().doc, "line")).toEqual(line);
  });
});

describe("limits: typing, dragging and K never make an animation that cannot be saved", () => {
  const frames = (n: number) => Array.from({ length: n }, (_, i) => ({ t: i * 10, value: [i, 0] as [number, number] }));
  const valid = (doc: AnimationDocument): string | null => {
    const checked = parseAnimationDocument(doc);
    return checked.ok ? null : checked.error;
  };

  it("keeps a typed place and size within the format", () => {
    const { store } = storeFor(makeDoc([text("a")]));
    store.run(setProp("a", "position", [25_000, -99_999], 0));
    store.run(setProp("a", "scale", [300, 1], 0));
    expect(findLayer(store.getState().doc, "a")).toMatchObject({ x: 20_000, y: -20_000, scale: [20, 1] });
    expect(valid(store.getState().doc)).toBeNull();
  });

  it("adds no keyframe to a full row or a full animation, and says why", () => {
    const full = makeDoc([text("a", { tracks: { position: frames(120) } })]);
    const { store } = storeFor(full);
    for (const command of [addKeyframe("a", 2005), transformLayers(["a"], { move: [5, 5] }, 2005), setProp("a", "position", [1, 1], 2005)]) {
      expect(store.run(command)).toBe(false);
      expect(command.note!(full, null)?.title).toBe("No room for another keyframe");
    }
    // One already there can still be moved.
    expect(store.run(transformLayers(["a"], { move: [5, 5] }, 500))).toBe(true);
    // 2000 in all: 17 rows of 117, and 11 more.
    const many = makeDoc([
      ...Array.from({ length: 17 }, (_, i) => text(`l${i}`, { tracks: { position: frames(117) } })),
      text("z", { tracks: { position: frames(9) } }),
    ]);
    const all = storeFor(many).store;
    expect(all.run(addKeyframe("z", 5000))).toBe(false);
    expect(all.run(transformLayers(["z"], { move: [5, 5] }, 4000))).toBe(true);
    expect(all.run(transformLayers(["z"], { move: [5, 5] }, 4500))).toBe(true);
    expect(all.run(transformLayers(["z"], { move: [5, 5] }, 5000))).toBe(false);
    expect(valid(all.getState().doc)).toBeNull();
  });
});

describe("changing values at the playhead (S-A05)", () => {
  it("changes the base value without keyframes, and writes a keyframe at the playhead with them", () => {
    const { store } = storeFor(makeDoc([text("a")]));
    store.run(setProp("a", "position", [100, 200], 2000));
    expect(findLayer(store.getState().doc, "a")).toMatchObject({ x: 100, y: 200, tracks: {} });

    store.run(addKeyframe("a", 1000));
    store.run(transformLayers(["a"], { move: [10, 0] }, 3000));
    const layer = findLayer(store.getState().doc, "a");
    expect(layer && "tracks" in layer ? layer.tracks.position?.map((f) => [f.t, f.value]) : null).toEqual([
      [1000, [100, 200]],
      [3000, [110, 200]],
    ]);
    // Locked layers do not move.
    store.run(setLocked("a", true));
    expect(store.run(transformLayers(["a"], { move: [10, 0] }, 3000))).toBe(false);
  });
});

describe("Simple view (S-A05) on the built-in Marquee follow", () => {
  const marquee = builtInLibrary().get("marquee-follow")!;

  it("opens after the entrance, and keeps the entrance and exit speed when the length changes", () => {
    const pivot = exitPoint(marquee);
    const t = openingTime(marquee);
    expect(t).toBeGreaterThan(0);
    expect(t).toBeLessThan(pivot);

    const { store } = storeFor(marquee);
    store.run(setLength(marquee.durationMs + 2000));
    const longer = store.getState().doc;
    expect(longer.durationMs).toBe(marquee.durationMs + 2000);
    expect(exitPoint(longer)).toBe(pivot + 2000);
    expect(openingTime(longer)).toBe(t);
  });

  it("shows one swatch per colour and changes every layer that uses it", () => {
    const slots = colourSlots(marquee);
    const keys = slots.map((s) => s.colour.slice(0, 7).toLowerCase());
    expect(new Set(keys).size).toBe(keys.length);
    const shared = slots.find((s) => s.uses.length > 1) ?? slots[0]!;
    const { store } = storeFor(marquee);
    store.run(setSlotColour(shared, "#123456"));
    const after = colourSlots(store.getState().doc).find((s) => s.colour.startsWith("#123456"));
    expect(after?.uses).toEqual(shared.uses);
    expect(store.undo()).toBe(true);
    expect(colourSlots(store.getState().doc)).toEqual(slots);
  });
});

describe("Simple view (S-A05): what is being changed stays the same thing while it changes", () => {
  it("dragging a colour through another layer's colour leaves that layer alone", () => {
    const { store } = storeFor(makeDoc([text("a", { colour: "#ffffff" }), text("b", { colour: "#ff0000" }), text("c", { colour: "#00ff00" })]));
    const held = colourSlots(store.getState().doc);
    for (const colour of ["#ff8888", "#ffffff", "#00ff00", "#3344ff"]) store.run(setSlotColour(heldSlots(store.getState().doc, held)[1]!, colour));
    const colours = ["a", "b", "c"].map((id) => (findLayer(store.getState().doc, id) as { colour: string }).colour);
    expect(colours).toEqual(["#ffffff", "#3344ff", "#00ff00"]);
    expect(heldSlots(store.getState().doc, held).map((s) => s.colour)).toEqual(colours);
  });

  it("the text box keeps its line when {user} is deleted from it, in every built-in", () => {
    for (const doc of builtInAnimations()) {
      const main = mainTextLayer(doc);
      if (!main) continue;
      const { store } = storeFor(doc);
      store.run(setText(main.id, main.text.replace("{user}", "")));
      expect(mainTextLayer(store.getState().doc, main.id)?.id, doc.id).toBe(main.id);
    }
  });

  it("Size keeps a layer at its edge when keyframes place it", () => {
    const doc = makeDoc([
      text("a", {
        x: 960,
        width: 400,
        tracks: {
          position: [
            { t: 0, value: [-300, 540] },
            { t: 400, value: [353.6, 540] },
          ],
        },
      }),
    ]);
    const { store } = storeFor(doc);
    store.run(setSize(2));
    const out = findLayer(store.getState().doc, "a");
    const x = out && "tracks" in out ? out.tracks.position![1]!.value[0] : 0;
    // Its left edge stays 8% in.
    expect(x - (400 * 1.3) / 2).toBeCloseTo(1920 * 0.08, 0);
  });

  it("No sound takes away one inside a group, and another sound keeps the fade out", () => {
    const sound = { type: "sound", id: "chime", name: "Chime", asset: "chime.ogg", trimEndMs: 900, fadeOutMs: 300 };
    const doc = makeDoc([{ type: "group", id: "g", name: "g", width: 10, height: 10, children: [text("a"), sound] }]);
    const { store } = storeFor(doc);
    store.run(setSound(doc, { id: "horn.ogg", name: "Horn", durationMs: 2000 }));
    expect(soundLayer(store.getState().doc)).toMatchObject({ asset: "horn.ogg", trimEndMs: 2000, fadeOutMs: 300 });
    store.run(setSound(store.getState().doc, null));
    expect(soundLayer(store.getState().doc)).toBeNull();
    expect(findLayer(store.getState().doc, "a")).not.toBeNull();
  });
});

describe("Where on screen, Play after a movement change, and snapping to the centre (S-A05)", () => {
  const textPop = (): AnimationDocument => templateDocument("text-pop", { id: "pop", name: "Pop", stage: { width: 1920, height: 1080 } });
  /** Every cell in turn, from the middle, each shown as chosen once it is chosen. */
  const visitAll = (doc: AnimationDocument): AnimationDocument[] => {
    const { store } = storeFor(doc);
    return [0, 4, 8, 2, 6, 1, 3, 5, 7].map((cell) => {
      store.run(placeOnScreen(cell));
      expect(screenCell(store.getState().doc), `cell ${cell}`).toBe(cell);
      return store.getState().doc;
    });
  };

  it("puts the main box in each of the nine places and shows that place, for wide text, narrow text and a wide picture", () => {
    // Text pop's text is 80% of the stage wide: a corner aligns its edge and its words to that side.
    const [topLeft, , bottomRight] = visitAll(textPop());
    const words = (doc: AnimationDocument) => mainTextLayer(doc)!;
    expect(words(topLeft!)).toMatchObject({ align: "left", x: Math.round(1920 * 0.08 + 1536 / 2) });
    expect(words(bottomRight!)).toMatchObject({ align: "right", x: Math.round(1920 * 0.92 - 1536 / 2) });
    expect(words(placed(textPop(), 4))).toMatchObject({ align: "centre", x: 960 });
    // Large grows from the corner, so it stays there with its words on the stage.
    const { store } = storeFor(topLeft!);
    store.run(setSize(2));
    expect(screenCell(store.getState().doc)).toBe(0);
    expect(mainTextLayer(store.getState().doc)!.x - (1536 * 1.3) / 2).toBeCloseTo(1920 * 0.08, -0.5);
    // A narrow text keeps its alignment; a wide picture goes by its nearest edge.
    for (const doc of visitAll(makeDoc([text("a")]))) expect(findLayer(doc, "a")).toMatchObject({ align: "centre" });
    visitAll(makeDoc([{ type: "shape", id: "s", name: "s", shape: "rect", x: 960, y: 540, width: 1400, height: 700 }]));
  });

  const placed = (doc: AnimationDocument, cell: number): AnimationDocument => {
    const { store } = storeFor(doc);
    store.run(placeOnScreen(0));
    store.run(placeOnScreen(cell));
    return store.getState().doc;
  };

  it("plays a changed entrance or exit from just before it, and otherwise plays on from the playhead", () => {
    const doc = textPop();
    const { store } = storeFor(doc);
    const editor = { store } as unknown as EditorApi;
    const main = mainTextLayer(doc)!.id;
    const playAndPause = (s: EditorStore): number => {
      togglePlay(editor);
      expect(s.getState().playing).toBe(true);
      const at = s.getState().playhead;
      togglePlay(editor);
      return at;
    };
    store.seek(openingTime(doc));
    expect(playAndPause(store)).toBe(openingTime(doc));
    store.run(setText(main, "Hello"));
    expect(playAndPause(store)).toBe(openingTime(doc));

    store.run(setPreset(main, "entrance", "bounce"));
    expect(store.getState().replayFrom).toBe(0);
    expect(playAndPause(store)).toBe(0);
    // Played once from there: the next Play carries on where it was paused.
    store.seek(1500);
    expect(playAndPause(store)).toBe(1500);

    store.run(setPreset(main, "exit", "slide"));
    expect(playAndPause(store)).toBe(exitPoint(store.getState().doc) - REPLAY_LEAD_MS);
    // Moving the playhead by hand after a change: Play starts there.
    store.run(setPreset(main, "entrance", "fade"));
    store.seek(2000);
    expect(playAndPause(store)).toBe(2000);
    // At the end, Play starts again from the start.
    store.seek(doc.durationMs);
    expect(playAndPause(store)).toBe(0);
  });

  it("works out a layer's middle from the document, so a move onto the centre lands on it exactly", () => {
    const at = (extra: Record<string, unknown>) => {
      const doc = makeDoc([{ type: "shape", id: "s", name: "s", shape: "rect", x: 1260.37, y: 300.11, width: 200, height: 100, ...extra }]);
      const layer = findLayer(doc, "s");
      if (!layer || layer.type === "sound" || layer.type === "group") throw new Error("no shape");
      return { doc, middle: layerMiddle(layer, 0, doc) };
    };
    expect(at({}).middle).toEqual([1260.37, 300.11]);
    // From its top-left corner: half its size in, turned with it, plus its offset.
    const corner = at({ anchor: [0, 0], scale: [2, 2] }).middle;
    expect(corner[0]).toBeCloseTo(1460.37, 6);
    expect(corner[1]).toBeCloseTo(400.11, 6);
    const turned = at({ anchor: [0, 0], rotation: 90, tracks: { offset: [{ t: 0, value: [5, 7] }] } }).middle;
    expect(turned[0]).toBeCloseTo(1260.37 - 50 + 5, 6);
    expect(turned[1]).toBeCloseTo(300.11 + 100 + 7, 6);
    // The stage's drag moves it by the centre minus its middle: it lands on 960 x 540 exactly.
    const { doc, middle } = at({ anchor: [0.2, 0.7] });
    const { store } = storeFor(doc);
    store.run(transformLayers(["s"], { move: [960 - middle[0], 540 - middle[1]] }, 0));
    const moved = findLayer(store.getState().doc, "s");
    if (!moved || moved.type === "sound" || moved.type === "group") throw new Error("no shape");
    expect(layerMiddle(moved, 0, doc).map((v) => Math.round(v * 100) / 100)).toEqual([960, 540]);
  });
});
