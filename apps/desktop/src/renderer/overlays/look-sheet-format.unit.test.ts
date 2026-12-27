import { describe, expect, it } from "vitest";
import { canvasPixels, chosenStages, fitScale, packSheet, sameSheet } from "./look-sheet-format.js";

describe("the sheet of previews", () => {
  it("puts the widgets one under another with a gap, drawn as sharp as the one that needs it most", () => {
    const sheet = packSheet([
      { key: "a", width: 560, height: 214, scale: 0.7 },
      { key: "b", width: 420, height: 140, scale: 1.25 },
    ])!;
    expect(sheet).toMatchObject({ width: 560, height: 214 + 8 + 140, scale: 1.25 });
    expect(sheet.places.get("a")).toEqual({ x: 0, y: 0, width: 560, height: 214, zoom: 1 });
    expect(sheet.places.get("b")).toEqual({ x: 0, y: 222, width: 420, height: 140, zoom: 1 });
  });

  it("draws the small ones beside a big one at twice their own size, not at the big one's", () => {
    const small = (key: string) => ({ key, width: 1_000, height: 600, scale: 0.0625 });
    const sheet = packSheet([{ key: "main", width: 1_000, height: 600, scale: 1 }, small("a"), small("b")])!;
    expect(sheet.scale).toBe(1);
    expect(sheet.places.get("main")).toMatchObject({ y: 0, zoom: 1 });
    expect(sheet.places.get("a")!.zoom).toBe(0.125);
    expect(sheet.places.get("b")).toMatchObject({ y: 608 + 75 + 8, width: 1_000, height: 600 });
    expect(sheet.height).toBe(608 + 75 + 8 + 75);
    // Alone, as when the big one is scrolled away, they are what the sheet is made for.
    expect(packSheet([small("a"), small("b")])!.places.get("a")!.zoom).toBe(1);
  });

  it("starts another column rather than going past what the window process takes, and never asks for more pixels than that", () => {
    const tall = (key: string) => ({ key, width: 1_000, height: 5_000, scale: 3 });
    const sheet = packSheet([tall("a"), tall("b")])!;
    expect(sheet.places.get("b")).toMatchObject({ x: 1_008, y: 0 });
    expect(sheet.height * sheet.scale).toBeLessThanOrEqual(8_192);
    expect(packSheet([])).toBeNull();
    // Only the small pictures of a list are in view: no window is as small as they are together.
    const small = packSheet([{ key: "a", width: 572, height: 760, scale: 0.05 }])!;
    expect(small.width * small.scale).toBeGreaterThanOrEqual(200);
  });

  it("is another sheet when a widget moves, and the same one when only what is drawn changes", () => {
    const ask = { key: "a", width: 560, height: 214, scale: 1 };
    expect(sameSheet(packSheet([ask])!, packSheet([{ ...ask }])!)).toBe(true);
    expect(sameSheet(packSheet([ask])!, packSheet([{ ...ask, height: 215 }])!)).toBe(false);
    expect(sameSheet(packSheet([ask])!, packSheet([{ ...ask, key: "b" }])!)).toBe(false);
    // The big one is the same, and a small one beside it is drawn at another size.
    const beside = (scale: number) => packSheet([ask, { key: "small", width: 100, height: 4, scale }])!;
    expect(sameSheet(beside(0.2), beside(0.2))).toBe(true);
    expect(sameSheet(beside(0.2), beside(0.21))).toBe(false);
  });

  it("turns a painted pixel round and takes the opacity out of its colour", () => {
    // Half see-through orange (255, 128, 0), as painted: blue, green, red, opacity.
    expect([...canvasPixels(new Uint8Array([0, 64, 128, 128, 10, 20, 30, 255, 0, 0, 0, 0]))]).toEqual([255, 128, 0, 128, 30, 20, 10, 255, 0, 0, 0, 0]);
  });

  it("fits a widget by its width, or by its height in a low stage", () => {
    expect(fitScale({ width: 500, height: 100 }, { width: 1_000, height: 500 }, 0.9)).toBeCloseTo(1.8);
    expect(fitScale({ width: 500, height: 500 }, { width: 1_000, height: 200 }, 0.9)).toBeCloseTo(0.368);
  });

  it("draws the big preview and those without a picture first when there are too many", () => {
    const stage = (id: string, main = false, painted = false) => ({ id, main, painted });
    const all = [stage("a", false, true), stage("b"), stage("c", false, true), stage("d", true, true)];
    expect(chosenStages(all, 2).map((s) => s.id)).toEqual(["b", "d"]);
    expect(chosenStages(all, 9)).toEqual(all);
    // Alerts: a page has only so many frames for them, whatever else is drawn.
    const frames = [...all.map((s) => ({ ...s, frame: true })), stage("e")];
    expect(chosenStages(frames, 9, 2).map((s) => s.id)).toEqual(["b", "d", "e"]);
  });
});
