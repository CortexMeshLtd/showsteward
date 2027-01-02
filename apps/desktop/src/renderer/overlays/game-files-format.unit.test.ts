import { describe, expect, it } from "vitest";
import type { PlayerWidget } from "@showsteward/protocol";
import { pictureBoxes, sceneHint } from "./game-files-format.js";

const CANVAS = { width: 1920, height: 1080 };
const widget = (id: string, type: string, more: Partial<PlayerWidget> = {}): PlayerWidget => ({
  id,
  type,
  x: 192,
  y: 108,
  width: 960,
  height: 270,
  layer: 1,
  visible: true,
  props: {},
  ...more,
});

describe("S-O82, exporting a game", () => {
  it("draws a box for each widget that shows, back to front, and alerts as one though they cover the canvas", () => {
    const whole = { x: 0, y: 0, ...CANVAS };
    const boxes = pictureBoxes({
      canvas: CANVAS,
      widgets: [
        widget("deaths", "counter", { layer: 5, props: { label: "Deaths" } }),
        widget("alerts", "animation-stage", { ...whole, layer: 4 }),
        widget("effects", "animation-stage", { ...whole, props: { lane: "effects" } }),
        widget("wall", "emote-wall", whole),
        widget("hidden", "chat", { visible: false }),
        widget("chat", "chat"),
      ],
    });
    expect(boxes.map((b) => b.id)).toEqual(["chat", "alerts", "deaths"]);
    expect(boxes[0]).toMatchObject({ left: 10, top: 10, width: 50, height: 25 });
    expect(boxes[1]!.height).toBeNull();
    expect(boxes[2]!.words).toBe("Deaths 3");
  });
});

describe("S-O83, importing a game", () => {
  it("says what a layout's scene was called, and why none is picked", () => {
    const live = { name: "Live Scene", uuid: "live" };
    expect(sceneHint({ scenes: ["Live Scene"], match: live }, [live])).toBe("Its scene was called Live Scene too");
    expect(sceneHint({ scenes: ["Building cam"], match: null }, [live])).toBe("Its scene was Building cam, which you don't have");
    expect(sceneHint({ scenes: ["Live Scene"], match: null }, [live])).toBe("Its scene was Live Scene, which another layout has");
    expect(sceneHint({ scenes: ["Live Scene", "BRB"], match: live }, [live])).toBe("It was on Live Scene and BRB. Add it to more in Overlay layouts");
    expect(sceneHint({ scenes: [], match: null }, [live])).toBe("It wasn't on a scene");
  });
});
