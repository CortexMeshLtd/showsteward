import { describe, expect, it } from "vitest";
import { isDrawn, lookSheetOf, previewMayLoad, sheetSize, stageAreas, zoomStyles } from "./sheet.js";

const SHEET = { number: 3, width: 560, height: 428, scale: 1.25, widgets: [{ id: "main", x: 0, y: 214, width: 560, height: 214, zoom: 1 }] };
const SMALL = { id: "thumb", x: 0, y: 100, width: 600, height: 400, zoom: 0.25 };

describe("the preview's sheet", () => {
  it("is taken as asked for, and refused when it isn't one that can be drawn", () => {
    expect(lookSheetOf({ ...SHEET, more: "x" })).toEqual(SHEET);
    expect(sheetSize(SHEET)).toEqual({ width: 700, height: 535 });
    for (const bad of [null, "x", { ...SHEET, scale: 0 }, { ...SHEET, width: 9_000 }, { ...SHEET, width: 8_000, scale: 2 }, { ...SHEET, number: NaN }])
      expect(lookSheetOf(bad)).toBeNull();
    // Its ids are put in a script run in the preview's page.
    expect(lookSheetOf({ ...SHEET, widgets: [{ ...SHEET.widgets[0], id: '");alert(1)//' }] })).toBeNull();
    for (const zoom of [0, -1, 2, NaN, "1; color: red", undefined]) expect(lookSheetOf({ ...SHEET, widgets: [{ ...SMALL, zoom }] })).toBeNull();
  });

  it("draws a small preview small, and leaves one at the sheet's own scale as it is", () => {
    const sheet = { number: 1, width: 600, height: 200, scale: 2, widgets: [{ ...SHEET.widgets[0]!, y: 0 }, SMALL] };
    expect(zoomStyles(sheet)).toBe('[data-widget="thumb"] { scale: 0.25 !important; transform-origin: 0 0 !important; }');
    expect(isDrawn(sheet)).toContain("scale: 0.25");
  });

  it("knows where each preview is in the picture, with a pixel round it and never past the picture's edge", () => {
    const sheet = { number: 1, width: 600, height: 200, scale: 2, widgets: [{ ...SHEET.widgets[0]!, y: 0, width: 580, height: 90 }, SMALL] };
    expect(stageAreas(sheet)).toEqual([
      { x: 0, y: 0, width: 1_161, height: 181 },
      { x: 0, y: 199, width: 301, height: 201 },
    ]);
  });

  it("loads from the overlay server alone", () => {
    for (const url of ["http://127.0.0.1:8317/overlay/", "ws://127.0.0.1:8317/feed"]) expect(previewMayLoad(url, 8317)).toBe(true);
    for (const url of [
      "http://127.0.0.1:8318/",
      "http://localhost:8317/",
      "https://127.0.0.1:8317/",
      "https://example.com/",
      "file:///C:/x",
      "data:text/html,x",
    ])
      expect(previewMayLoad(url, 8317)).toBe(false);
    expect(previewMayLoad("http://127.0.0.1:8317/overlay/", null)).toBe(false);
  });
});
