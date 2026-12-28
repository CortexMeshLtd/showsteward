import { describe, expect, it } from "vitest";
import type { LookNow } from "../looks/look-now.js";
import type { PlayerState, PlayerWidget } from "../state/player-state.js";
import { sidedNow } from "../widgets/look.js";
import { fitToViewport, resolveView, sideOfStream } from "./layout.js";

const widget = (id: string, x: number, y: number): PlayerWidget => ({
  id,
  type: "text-label",
  x,
  y,
  width: 400,
  height: 100,
  layer: 0,
  visible: true,
  props: {},
});

const state: PlayerState = {
  layout: { canvas: { width: 1920, height: 1080 }, widgets: [widget("chat", 100, 600), widget("title", 100, 50), widget("ticker", 0, 1000)] },
  oldViews: {
    chat: { widgets: [widget("chat", 1500, 600)], region: { x: 1440, y: 540, width: 480, height: 540 } },
    lower: { widgets: [widget("title", 100, 50), widget("ticker", 0, 1000)] },
  },
};

describe("layout", () => {
  it("scales the canvas to the source, keeping proportions and centring", () => {
    expect(fitToViewport({ width: 1920, height: 1080 }, { width: 1920, height: 1080 })).toEqual({ scale: 1, offsetX: 0, offsetY: 0 });
    expect(fitToViewport({ width: 1920, height: 1080 }, { width: 1280, height: 720 }).scale).toBeCloseTo(2 / 3, 10);
    // A taller source: full width, bars above and below.
    expect(fitToViewport({ width: 1920, height: 1080 }, { width: 960, height: 1080 })).toEqual({ scale: 0.5, offsetX: 0, offsetY: 270 });
    expect(fitToViewport({ width: 1920, height: 1080 }, { width: 0, height: 0 }).scale).toBe(0);
  });

  it("shows the layout's widgets, and at an old view's address that view's own as they were, relative to its region", () => {
    const all = resolveView(state, null);
    expect(all.ok && all.value.widgets.map((w) => w.id)).toEqual(["chat", "title", "ticker"]);

    const chat = resolveView(state, "chat");
    expect(chat.ok && chat.value.region).toEqual({ x: 1440, y: 540, width: 480, height: 540 });
    expect(chat.ok && chat.value.widgets.map((w) => [w.id, w.placement.x, w.placement.y])).toEqual([["chat", 60, 60]]);

    const lower = resolveView(state, "lower");
    expect(lower.ok && lower.value.widgets.map((w) => w.id)).toEqual(["title", "ticker"]);
    expect(lower.ok && lower.value.region).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
  });

  it("tells a card with no side of its own which side of the stream it is on, and leaves one that has chosen", () => {
    const sides = [0, 700, 760, 820, 1520].map((x) => sideOfStream({ x, width: 400 }, 1920));
    expect(sides).toEqual(["left", "center", "center", "center", "right"]);
    expect([sideOfStream({ x: 640, width: 400 }, 1920), sideOfStream({ x: 880, width: 400 }, 1920)]).toEqual(["left", "right"]);
    // As wide as the stream: its middle.
    expect(sideOfStream({ x: 0, width: 1920 }, 1920)).toBe("center");
    const all = resolveView(state, "chat");
    expect(all.ok && all.value.widgets.map((w) => w.side)).toEqual(["center"]);

    const now = { texts: {}, vars: {}, classes: [], pulse: [], align: "left", size: null } as unknown as LookNow;
    expect(sidedNow({ ...now, bySide: true }, { side: "right" })).toMatchObject({ align: "left", side: "right" });
    expect(sidedNow(now, { side: "right" })).toBe(now);
  });

  it("shows nothing for a view there is not", () => {
    expect(resolveView(state, "nope")).toMatchObject({ ok: false, error: expect.stringContaining('no view named "nope"') as string });
    expect(resolveView(state, "constructor").ok).toBe(false);
  });

  it("plays sounds and readings on stages of their own in every layout, also one without alerts", () => {
    const stage = { ...widget("alert-animations", 0, 0), type: "animation-stage", props: { lane: "alerts" } };
    const of = (...widgets: PlayerWidget[]) => resolveView({ layout: { ...state.layout, id: "main", widgets } }, null);
    const plays = (r: ReturnType<typeof of>) => (r.ok ? r.value.widgets.map((w) => [w.id, w.props.plays, w.placement.visible]) : []);
    expect(plays(of(stage))).toEqual([
      ["alert-animations", "animations", true],
      ["alerts-sounds", "sounds", false],
      ["effects-sounds", "sounds", false],
    ]);
    expect(plays(of())).toEqual([
      ["alerts-sounds", "sounds", false],
      ["effects-sounds", "sounds", false],
    ]);
  });
});
