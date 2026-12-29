import type { LayoutDrawing, PlayerWidget } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { drawingKey, emptyWords, ownDrawn, stillState } from "./still-overlay-format.js";

const widget = (id: string, type: string, props: PlayerWidget["props"] = {}, more: Partial<PlayerWidget> = {}): PlayerWidget => ({
  ...{ id, type, x: 0, y: 0, width: 100, height: 50, layer: 1, visible: true, props },
  ...more,
});
const WIDGETS = [widget("alerts", "animation-stage", { lane: "alerts" }), widget("goal", "goal"), widget("gone", "poll")];
const frame = { look: "l-1", hash: "h1" };
const drawing = {
  at: 1,
  state: {
    layout: {
      id: "main",
      canvas: { width: 1920, height: 1080 },
      widgets: WIDGETS.map((w) => (w.id === "goal" ? { ...w, live: { current: 5 }, lookFrame: frame } : w)),
    },
  },
  alerts: [
    { id: "a0", name: "Follow", sample: { alert: "follow", look: null, play: { animation: "neon-follow", durationMs: 4_000 } } },
    { id: "a1", name: "Raid", sample: { alert: "raid", look: { look: "l-2", hash: "h2" }, play: { animation: "neon-raid", durationMs: 6_000 } } },
  ],
} as unknown as LayoutDrawing;
const STILL = { index: 0, playing: false, turn: 0 };

describe("what stands on the canvas of Overlay layouts (decision 93)", () => {
  it("has each widget where it is now, and one alert half-way through its time", () => {
    const now = [WIDGETS[0]!, { ...WIDGETS[1]!, x: 700, width: 300 }, widget("new", "chat")];
    const { layout } = stillState(drawing, now, STILL);
    // Without an id another layout doesn't fade in; one taken away has gone, and one just added comes with the next drawing.
    expect(layout).not.toHaveProperty("id");
    expect(layout.widgets.map((w) => w.id)).toEqual(["alerts", "goal"]);
    expect(layout.widgets[1]).toMatchObject({ x: 700, width: 300, live: { current: 5 } });
    expect(layout.widgets[0]!.live?.cardSample).toMatchObject({ alert: "follow", at: 2_000, playing: false });
    const playing = stillState(drawing, now, { index: 1, playing: true, turn: 4 });
    expect(playing.layout.widgets[0]!.live?.cardSample).toMatchObject({ alert: "raid", at: 0, playing: true, turn: 4 });
  });

  it("leaves what has HTML of the streamer's own to the page that draws it, the alert that shows with it", () => {
    expect(ownDrawn(drawing, WIDGETS, STILL).map((o) => [o.widget.id, o.look.id])).toEqual([["goal", "l-1"]]);
    const hidden = WIDGETS.map((w) => (w.id === "goal" ? { ...w, visible: false } : w));
    expect(ownDrawn(drawing, hidden, { ...STILL, index: 1 })).toEqual([
      expect.objectContaining({ look: { id: "l-2", hash: "h2" }, alert: expect.objectContaining({ kind: "raid", id: "a1", at: 3_000 }) as unknown }),
    ]);
  });

  it("needs a new drawing for another setting, never for another place", () => {
    const layout = { id: "main", canvas: { width: 1920, height: 1080 }, widgets: WIDGETS };
    const key = (widgets: PlayerWidget[]) => drawingKey({ ...layout, widgets });
    expect(key(WIDGETS.map((w) => ({ ...w, x: 5, width: 9, layer: 7, locked: true })))).toBe(key(WIDGETS));
    expect(key(WIDGETS.map((w) => ({ ...w, props: { ...w.props, label: "x" } })))).not.toBe(key(WIDGETS));
    expect([emptyWords(widget("i", "image")), emptyWords(widget("i", "image", { asset: "a" }))]).toEqual(["No picture yet", null]);
  });
});
