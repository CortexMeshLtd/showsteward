import { appContract, ok, soundsWidgetOf, widgetPlaceWords, type StreamEvent } from "@showsteward/protocol";
import { defaultRegistry, resolveView } from "@showsteward/player";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { FORMER_OVERLAY_SETTINGS, MAIN_LAYOUT, overlayLayoutArea, parseOverlaySettings } from "./area.js";
import { anchorOf, fitWidgets } from "./layout-edit.js";
import { createOverlayLayoutHandlers } from "./layout-ipc.js";
import { createLayout } from "./layouts.js";
import { createOverlay } from "./overlay.js";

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
  it("adds a widget in the middle and in front of widgets but behind the stages, places, locks and anchors it, and refuses a missing one", async () => {
    const { call, main } = await setup();
    const { widget } = await call("overlayLayout.add", { widget: { type: "goal" } });
    expect(widget).toMatchObject({ type: "goal", x: 680, y: 434, width: 560, height: 212, layer: 6, visible: true, props: { label: "Goal", target: 100 } });

    const { layout } = await call("overlayLayout.place", {
      widgets: [
        { id: widget.id, x: 10, y: 20, locked: true, anchor: "bottom-right" },
        { id: "chat", visible: false, layer: 7 },
      ],
    });
    expect(layout.widgets.find((w) => w.id === widget.id)).toMatchObject({ x: 10, y: 20, width: 560, locked: true, anchor: "bottom-right" });
    expect(layout.widgets.find((w) => w.id === "chat")).toMatchObject({ visible: false, layer: 7 });
    // Saved, so the overlay module publishes it (and windows hear of it on settings.changed).
    expect(main().find((w) => w.id === "chat")?.visible).toBe(false);

    // Unlocking and going back to the nearest corner leave no editor fields behind.
    const after = await call("overlayLayout.place", { widgets: [{ id: widget.id, locked: false, anchor: null }] });
    const placed = after.layout.widgets.find((w) => w.id === widget.id)!;
    expect("locked" in placed || "anchor" in placed).toBe(false);

    await expect(call("overlayLayout.place", { widgets: [{ id: "gone", x: 1 }] })).rejects.toThrow(/no widget called "gone"/);
    // A change that would break the layout is refused in plain words, and nothing is saved.
    await expect(call("overlayLayout.place", { widgets: [{ id: "chat", layer: 5000 }] })).rejects.toThrow(/would make the overlay invalid/);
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

  it("removes a widget from one layout, and Undo brings it back as it was", async () => {
    const { call, main } = await setup();
    const removed = await call("overlayLayout.remove", { id: "chat" });
    expect(main().some((w) => w.id === "chat")).toBe(false);

    const back = { ...removed.widget, type: "chat" as const };
    expect((await call("overlayLayout.add", { widget: back })).widget).toEqual(removed.widget);
    await expect(call("overlayLayout.add", { widget: { type: "chat", id: "chat" } })).rejects.toThrow(/already a widget/);
    // Effects always have their stage: it can be hidden, not removed. Alerts can be removed, and added back once.
    await expect(call("overlayLayout.remove", { id: "effect-animations" })).rejects.toThrow("Hide them instead");
    await call("overlayLayout.remove", { id: "alert-animations" });
    expect((await call("overlayLayout.add", { widget: { type: "animation-stage" } })).widget).toMatchObject({
      x: 0,
      y: 0,
      width: 1920,
      layer: 10,
      props: { lane: "alerts" },
    });
    await expect(call("overlayLayout.add", { widget: { type: "animation-stage" } })).rejects.toThrow("already has alerts");
  });

  it("changes only the layout it names, and adds the same chat to another one as the same widget", async () => {
    const { call, overlay, main } = await setup();
    await overlay.edit((now) => createLayout(now, "breaks", "Breaks", { kind: "empty" }));
    const of = (id: string) => overlay.saved().layouts.find((l) => l.id === id)!.widgets;
    const { widget, layout } = await call("overlayLayout.add", { layout: "breaks", widget: { type: "chat" } });
    expect([layout.id, widget.id]).toEqual(["breaks", "chat"]);
    await call("overlayLayout.place", { layout: "breaks", widgets: [{ id: "chat", x: 5 }] });
    expect(of("breaks").find((w) => w.id === "chat")?.x).toBe(5);
    expect(main().find((w) => w.id === "chat")?.x).toBe(48);
    await expect(call("overlayLayout.place", { layout: "gone", widgets: [] })).rejects.toThrow("not there any more");
  });

  it("adds the chat highlight spot above the chat box, once per layout (O-11)", async () => {
    const { call } = await setup();
    const { widget } = await call("overlayLayout.add", { widget: { type: "chat-highlight" } });
    // The chat box is at 48, 486: the spot sits just above it, lined up on the left.
    expect(widget).toMatchObject({ type: "chat-highlight", x: 48, y: 230, width: 640, height: 240 });
    await expect(call("overlayLayout.add", { widget: { type: "chat-highlight" } })).rejects.toThrow(
      "This layout already has a chat highlight spot. Move that one instead.",
    );
  });

  it("puts a widget back in its usual place, scaled to the canvas", async () => {
    const { call } = await setup();
    await call("overlayLayout.place", { widgets: [{ id: "chat", x: 900, y: 10, width: 100, height: 100 }] });
    expect((await call("overlayLayout.reset", { id: "chat" })).widget).toMatchObject({ x: 48, y: 486, width: 900, height: 540 });
    expect((await call("overlayLayout.reset", { id: "alert-animations" })).widget).toMatchObject({ x: 0, y: 0, width: 1920, height: 1080 });
  });

  it("adds a poll and a prediction at the top right without one covering the other (O-17, O-18)", async () => {
    const { call } = await setup();
    const poll = (await call("overlayLayout.add", { widget: { type: "poll" } })).widget;
    expect(poll).toMatchObject({ x: 1221, y: 138, width: 690, height: 780 });
    // The prediction goes beside the poll, at the same height, rather than on top of it.
    const prediction = (await call("overlayLayout.add", { widget: { type: "prediction" } })).widget;
    expect(prediction).toMatchObject({ x: 1221 - 16 - 690, y: 138, width: 690, height: 780 });
    // Reset position keeps them apart too; with the poll moved away, the prediction's usual place is free.
    await call("overlayLayout.place", { widgets: [{ id: prediction.id, x: 1221, y: 138, width: 690, height: 780 }] });
    expect((await call("overlayLayout.reset", { id: prediction.id })).widget).toMatchObject({ x: 515, y: 138 });
    await call("overlayLayout.place", { widgets: [{ id: poll.id, x: 40, y: 300, width: 690, height: 780 }] });
    expect((await call("overlayLayout.reset", { id: prediction.id })).widget).toMatchObject({ x: 1221, y: 138 });
  });

  it("adds the emote wall over the whole canvas, only once per layout (O-12)", async () => {
    const { call } = await setup();
    expect((await call("overlayLayout.add", { widget: { type: "emote-wall" } })).widget).toMatchObject({ x: 0, y: 0, width: 1920, height: 1080 });
    await expect(call("overlayLayout.add", { widget: { type: "emote-wall" } })).rejects.toThrow(/one per layout/);
    // The event list and the tops can be added as often as wanted.
    await call("overlayLayout.add", { widget: { type: "event-list" } });
    expect((await call("overlayLayout.add", { widget: { type: "event-list" } })).widget).toMatchObject({ width: 600, height: 470 });
  });

  it("adds the Sounds widget at the bottom right, a quarter of the canvas wide, once per layout, and says where it is (O-31, S-O02)", async () => {
    const { call, main } = await setup();
    const { widget } = await call("overlayLayout.add", { widget: { type: "sounds" } });
    // As drawn: 480 × 302 px at 1,392, 724.
    expect(widget).toMatchObject({ type: "sounds", x: 1392, y: 724, width: 480, height: 302, props: {} });
    await expect(call("overlayLayout.add", { widget: { type: "sounds" } })).rejects.toThrow(/one per layout/);
    expect(soundsWidgetOf(main())?.id).toBe(widget.id);
    expect(widgetPlaceWords(widget, { width: 1920, height: 1080 })).toBe("bottom right");
    // The overlay page knows it, with its settings filled in as drawn (S-O29).
    expect(defaultRegistry().get("sounds")?.props?.({})).toEqual(ok({ fit: "inside", frame: true, caption: true, look: "marquee", sample: null }));
  });

  it("adds the Giveaway card at the top right, once per layout, with its settings as drawn (O-32, S-O30)", async () => {
    const { call } = await setup();
    const { widget } = await call("overlayLayout.add", { widget: { type: "giveaway-card" } });
    // As drawn: the card 2.5% in from the side and 5% down, its box 46 px bigger all round for the glow.
    expect(widget).toMatchObject({ type: "giveaway-card", x: 1212, y: 8, width: 706, height: 720, props: {} });
    await expect(call("overlayLayout.add", { widget: { type: "giveaway-card" } })).rejects.toThrow(/one per layout/);
    expect(defaultRegistry().get("giveaway-card")?.props?.({})).toEqual(
      ok({ look: "marquee", settings: { title: "Giveaway", names: 3, showWho: true, showClaim: true, winnerSeconds: 15 }, giveaway: null }),
    );
  });

  it("fits the layout to a new canvas: anchors keep their distance, whole-canvas stages fill it, and Undo can put it back", async () => {
    const layout = {
      canvas: { width: 1920, height: 1080 },
      widgets: [
        { id: "stage", type: "animation-stage", x: 0, y: 0, width: 1920, height: 1080, layer: 10, visible: true, props: {} },
        { id: "chat", type: "chat", x: 48, y: 486, width: 900, height: 546, layer: 5, visible: true, props: {} },
        { id: "goal", type: "goal", x: 1420, y: 54, width: 452, height: 110, layer: 6, visible: true, props: {}, anchor: "top-right" as const },
      ],
    };
    // No anchor chosen: the third of the canvas its middle is in (x 498, y 759: bottom left).
    expect(anchorOf(layout.widgets[1]!, layout.canvas)).toBe("bottom-left");
    const portrait = fitWidgets(layout.widgets, layout.canvas, { width: 1080, height: 1920 });
    const [stage, chat, goal] = portrait;
    expect(stage).toMatchObject({ x: 0, y: 0, width: 1080, height: 1920 });
    // Scale is 1080 / 1920 = 0.5625: chat stays 27 px from the left and 27 px from the bottom.
    expect(chat).toMatchObject({ x: 27, width: 506, height: 307 });
    expect(1920 - (chat!.y + chat!.height)).toBe(27);
    // The goal keeps its distance from the top right corner.
    expect(goal).toMatchObject({ y: 30, width: 254 });
    expect(1080 - (goal!.x + goal!.width)).toBe(27);

    // The canvas is OBS's, so every layout is fitted at once, and Undo puts every one back.
    const { call, overlay } = await setup();
    await overlay.edit((now) => createLayout(now, "breaks", "Breaks", { kind: "copy", layout: MAIN_LAYOUT }));
    const was = overlay.saved();
    const fitted = await call("overlayLayout.fitCanvas", { width: 2560, height: 1440 });
    expect(fitted.layout.canvas).toEqual({ width: 2560, height: 1440 });
    expect(overlay.saved().layouts.map((l) => l.widgets[0]?.width)).toEqual([2560, 2560]);
    await call("overlayLayout.unfitCanvas", { before: fitted.before });
    expect(overlay.saved()).toEqual(was);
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

  it("sends the preview's chat burst to the overlay's chat as sample lines (S-O04)", async () => {
    const { call, sent } = await setup();
    const result = await call("overlayPreview.sendChat", {
      lines: [
        { name: "tin_can_tom", text: "HYPE", badges: ["subscriber"] },
        { name: "alexplays", text: "what a save" },
      ],
    });
    expect(result).toEqual({ pages: 1 });
    expect(sent.map((e) => [e.type, (e.payload as { name: string }).name, (e.payload as { fragments: unknown }).fragments])).toEqual([
      ["overlay.chat.message", "tin_can_tom", [{ text: "HYPE" }]],
      ["overlay.chat.message", "alexplays", [{ text: "what a save" }]],
    ]);
  });
});
