import { describe, expect, it } from "vitest";
import { stackLabels, stageMarks, type LabelPlace, type MarkLayer } from "./editor-stage-labels.js";

describe("stageMarks", () => {
  // A card like the audit's: a headline, a group, two pictures, a shape and confetti.
  const layers: MarkLayer[] = [
    { id: "headline", kind: "text" },
    { id: "ticker", kind: "group" },
    { id: "mascot-l", kind: "other" },
    { id: "mascot-r", kind: "other" },
    { id: "dim", kind: "other" },
    { id: "confetti", kind: "other" },
  ];
  const sorted = (m: { outlines: ReadonlySet<string>; names: ReadonlySet<string> }) => ({ outlines: [...m.outlines].sort(), names: [...m.names].sort() });

  it("with nothing held names only the chosen layer and the one under the pointer, and outlines only that one besides the chosen", () => {
    expect(sorted(stageMarks(layers, { primary: "headline", selected: new Set(["headline"]), hovered: "mascot-l", all: false }))).toEqual({
      outlines: ["mascot-l"],
      names: ["headline", "mascot-l"],
    });
    // Two chosen: both keep their solid outlines (drawn apart), only the last chosen is named.
    expect(sorted(stageMarks(layers, { primary: "dim", selected: new Set(["mascot-r", "dim"]), hovered: null, all: false }))).toEqual({
      outlines: [],
      names: ["dim"],
    });
    expect(sorted(stageMarks(layers, { primary: null, selected: new Set(), hovered: null, all: false }))).toEqual({ outlines: [], names: [] });
  });

  it("with Alt or Outlines outlines and names every layer that is hard to see, and names the chosen ones", () => {
    expect(sorted(stageMarks(layers, { primary: "headline", selected: new Set(["headline", "dim"]), hovered: null, all: true }))).toEqual({
      outlines: ["confetti", "mascot-l", "mascot-r"],
      names: ["confetti", "dim", "headline", "mascot-l", "mascot-r"],
    });
  });
});

const at = (id: string, x: number, y: number, w: number, dir: 1 | -1 = 1): LabelPlace => ({ id, x, y, w, h: 14, dir });

describe("stackLabels", () => {
  it("stacks names that share a corner, one under the last, and leaves the rest where they are", () => {
    // Confetti burst: "Confetti" and "Second burst" both at the full-stage box's top left; Sparkles elsewhere.
    const offsets = stackLabels([at("confetti", 5, 5, 48), at("second", 5, 5, 70), at("sparkles", 300, 120, 50), at("third", 5, 5, 40)]);
    expect([...offsets]).toEqual([
      ["second", 16],
      ["third", 32],
    ]);
  });

  it("moves names at the bottom of a box up, and only past the names they would cover", () => {
    const offsets = stackLabels([at("a", 10, 200, 60, -1), at("b", 30, 205, 60, -1), at("c", 200, 200, 60, -1)]);
    // b's top must end 2 px above a's top: 205 - (200 - 2 - 14) = 21.
    expect([...offsets]).toEqual([["b", 21]]);
  });
});
