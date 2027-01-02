import { appContract, ok, type StreamEvent } from "@showsteward/protocol";
import { resolveView } from "@showsteward/player";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { FORMER_OVERLAY_SETTINGS, MAIN_LAYOUT, overlayLayoutArea, parseOverlaySettings } from "./area.js";
import { createOverlayLayoutHandlers } from "./layout-ipc.js";
import { createOverlay } from "./overlay.js";
import { createLayout } from "./layouts.js";

async function setup() {
  const clock = { now: () => new Date(1_000_000) };
  const settings = createSettings({ root: "/data/settings", clock, logger: silentLogger, areas: [overlayLayoutArea], fs: createMemoryFileSystem() });
  await settings.open();
  await settings.set(overlayLayoutArea, FORMER_OVERLAY_SETTINGS);
  const overlay = createOverlay({
    settings,
    bus: { subscribe: () => () => undefined },
    publishState: () => undefined,
    publishEvent: () => undefined,
    clock,
    logger: silentLogger,
  });
  const sent: StreamEvent[] = [];
  let n = 0;
  const handlers = createOverlayLayoutHandlers({
    overlay,
    publish: (event) => {
      sent.push(event);
      return ok(1);
    },
    newId: () => `id${++n}`,
    now: () => 5,
    logger: silentLogger,
  });
  type Params<M extends keyof typeof handlers> = Parameters<(typeof handlers)[M]>[0];
  // Results must fit the contract's own result schemas. The first layout, unless it says another.
  const call = async <M extends keyof typeof handlers>(method: M, params: Omit<Params<M>, "layout"> & { layout?: string }) => {
    const result = await (handlers[method] as (p: unknown) => unknown)({ layout: MAIN_LAYOUT, ...params });
    expect(appContract.spec.methods[method].result.safeParse(result).success).toBe(true);
    return result as Awaited<ReturnType<(typeof handlers)[M]>>;
  };
  const main = () => overlay.saved().layouts[0]!.widgets;
  return { settings, overlay, main, call, sent };
}

describe("the overlay layout editor's changes (S-O02)", () => {
  it("refuses to place a widget that isn't there, and a change that would break the layout", async () => {
    const { call } = await setup();
    await expect(call("overlayLayout.place", { widgets: [{ id: "gone", x: 1 }] })).rejects.toThrow(/no widget called "gone"/);
    // A change that would break the layout is refused in plain words, and nothing is saved.
    await expect(call("overlayLayout.place", { widgets: [{ id: "chat", layer: 5000 }] })).rejects.toThrow(/would make the overlay invalid/);
  });

  it("adds a widget in front of the others, and an event list as often as it is wanted", async () => {
    const { call, main } = await setup();
    await call("overlayLayout.add", { widget: { type: "event-list" } });
    const { widget } = await call("overlayLayout.add", { widget: { type: "event-list" } });
    const others = main().filter((w) => w.id !== widget.id && !w.type.endsWith("-stage"));
    expect(others.filter((w) => w.type === "event-list")).toHaveLength(1);
    expect(widget.layer).toBeGreaterThan(Math.max(...others.map((w) => w.layer)));
  });

  it("fits every layout to a new canvas, and gives a widget added to a second layout the name rules and deck keys know it by", async () => {
    const { call, overlay } = await setup();
    await overlay.edit((now) => createLayout(now, "breaks", "Breaks", { kind: "copy", layout: MAIN_LAYOUT }));
    await call("overlayLayout.remove", { layout: "breaks", id: "chat" });
    expect((await call("overlayLayout.add", { layout: "breaks", widget: { type: "chat" } })).widget.id).toBe("chat");
    await call("overlayLayout.fitCanvas", { width: 2560, height: 1440 });
    expect(overlay.saved().layouts.map((l) => l.widgets[0]?.width)).toEqual([2560, 2560]);
  });

  it("puts a deleted widget back in its layer, and keeps the side a widget is held to until it is let go", async () => {
    const { call } = await setup();
    const { widget } = await call("overlayLayout.remove", { id: "chat" });
    expect((await call("overlayLayout.add", { widget: { ...widget, type: "chat" } })).widget).toEqual(widget);
    const placed = async (place: object) =>
      (await call("overlayLayout.place", { widgets: [{ id: "chat", ...place }] })).layout.widgets.find((w) => w.id === "chat");
    expect(await placed({ x: 900, anchor: "bottom-right" })).toMatchObject({ x: 900, anchor: "bottom-right" });
    expect(await placed({ anchor: null })).not.toHaveProperty("anchor");
  });

  it("refuses a new widget with a setting it can't use, in the settings page's words, and keeps the Core's own values out", async () => {
    const { call, main } = await setup();
    const before = main();
    await expect(call("overlayLayout.add", { widget: { type: "countdown", props: { label: "Back in", fontSize: 9000 } } })).rejects.toThrow(
      "That setting is not right: fontSize must be a whole number from 24 to 300.",
    );
    await expect(call("overlayLayout.add", { widget: { type: "goal", props: { target: 0 } } })).rejects.toThrow("target must be a number above 0");
    expect(main()).toEqual(before);
    // A goal bar that follows Twitch's goal has its target from there.
    const { widget } = await call("overlayLayout.add", { widget: { type: "goal", props: { follows: "twitch", look: "neon", hidden: true } } });
    expect(widget.props).toEqual({ follows: "twitch" });
  });

  it("refuses a second widget of the same name or second alerts, and never removes the effects", async () => {
    const { call } = await setup();
    await expect(call("overlayLayout.add", { widget: { type: "chat", id: "chat" } })).rejects.toThrow(/already a widget/);
    // Effects always have their stage: it can be hidden, not removed. Alerts can be removed, and added back once.
    await expect(call("overlayLayout.remove", { id: "effect-animations" })).rejects.toThrow("Hide them instead");
    await expect(call("overlayLayout.add", { widget: { type: "animation-stage" } })).rejects.toThrow("already has alerts");
  });

  it("adds a poll and a prediction at the top right without one covering the other (O-17, O-18)", async () => {
    const { call } = await setup();
    const poll = (await call("overlayLayout.add", { widget: { type: "poll" } })).widget;
    expect(poll).toMatchObject({ x: 1280, y: 166, width: 610, height: 340 });
    // The prediction goes beside the poll, at the same height, rather than on top of it.
    const prediction = (await call("overlayLayout.add", { widget: { type: "prediction" } })).widget;
    expect(prediction).toMatchObject({ x: 1280 - 16 - 610, y: 166, width: 610, height: 720 });
    // Reset position keeps them apart too; with the poll moved away, the prediction's usual place is free.
    await call("overlayLayout.place", { widgets: [{ id: prediction.id, x: 1280, y: 166, width: 610, height: 720 }] });
    expect((await call("overlayLayout.reset", { id: prediction.id })).widget).toMatchObject({ x: 654, y: 166 });
    await call("overlayLayout.place", { widgets: [{ id: poll.id, x: 40, y: 300, width: 610, height: 340 }] });
    expect((await call("overlayLayout.reset", { id: prediction.id })).widget).toMatchObject({ x: 1280, y: 166 });
  });

  it("fits the old views whose sources are still in OBS with the layouts, and Undo puts them back", async () => {
    const { call, overlay, settings } = await setup();
    const box = { layer: 1, visible: true, props: {} };
    const whole = { name: "goals", widgets: [{ id: "g", type: "goal", x: 1300, y: 54, width: 560, height: 120, ...box }] };
    const part = {
      name: "corner",
      widgets: [{ id: "c", type: "chat", x: 1500, y: 600, width: 300, height: 400, ...box }],
      region: { x: 1400, y: 500, width: 500, height: 560 },
    };
    await settings.set(overlayLayoutArea, parseOverlaySettings({ ...overlay.saved(), oldViews: { views: [whole, part] } }));
    const was = overlay.saved();
    const shown = (name: string) => {
      const view = resolveView(overlay.state(), name);
      if (!view.ok) throw new Error(view.error);
      // As a part of what the source shows, which is what viewers see whatever size the source is.
      const { region, widgets } = view.value;
      const p = widgets[0]!.placement;
      return [p.x / region.width, p.y / region.height, p.width / region.width, p.height / region.height].map((n) => Number(n.toFixed(2)));
    };
    const before = [shown("goals"), shown("corner")];
    const fitted = await call("overlayLayout.fitCanvas", { width: 2560, height: 1440 });
    expect([shown("goals"), shown("corner")]).toEqual(before);
    expect(overlay.saved().oldViews?.views[0]?.widgets[0]).toMatchObject({ x: 1733, y: 72, width: 747, height: 160 });
    await call("overlayLayout.unfitCanvas", { before: fitted.before });
    expect(overlay.saved()).toEqual(was);
    // A canvas of another shape: a view of a part of it still shows that part.
    await call("overlayLayout.fitCanvas", { width: 1080, height: 1920 });
    expect(shown("corner")).toEqual(before[1]);
  });
});
