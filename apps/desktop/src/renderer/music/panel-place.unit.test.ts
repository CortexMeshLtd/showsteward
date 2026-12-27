import { describe, expect, it } from "vitest";
import { panelPlacement } from "./panel-place.js";

const panel = { x: 100, y: 200, width: 800, height: 400 };
const page = { x: 0, y: 40, width: 1000, height: 500 };

describe("where the web player's panel goes", () => {
  it("is cut to the part of it the page shows", () => {
    expect(panelPlacement(panel, [page], [])).toEqual({ panel, seen: { x: 100, y: 200, width: 800, height: 340 } });
    expect(panelPlacement({ ...panel, y: 600 }, [page], [])).toBeNull();
  });

  it("makes room for a message in the corner and a tooltip above it", () => {
    const toast = { x: 700, y: 480, width: 280, height: 50 };
    expect(panelPlacement(panel, [page], [toast])!.seen).toEqual({ x: 100, y: 200, width: 800, height: 272 });
    const tip = { x: 120, y: 190, width: 60, height: 24 };
    expect(panelPlacement(panel, [page], [tip])!.seen).toEqual({ x: 100, y: 222, width: 800, height: 318 });
    expect(panelPlacement(panel, [page], [{ x: 0, y: 0, width: 90, height: 600 }])!.seen.height).toBe(340);
  });

  it("goes while a dialog, or a menu that would leave little of it, is open", () => {
    expect(panelPlacement(panel, [page], [{ x: 0, y: 0, width: 1000, height: 540 }])).toBeNull();
    expect(panelPlacement(panel, [page], [{ x: 300, y: 250, width: 400, height: 200 }])).toBeNull();
  });
});
