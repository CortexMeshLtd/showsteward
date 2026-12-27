import { describe, expect, it } from "vitest";
import type { PlayerWidget } from "@showsteward/protocol";
import { silentLogger, systemClock, type Logger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import {
  addAnimationStages,
  DEFAULT_OVERLAY_SETTINGS,
  FORMER_OVERLAY_SETTINGS,
  layoutsFromOne,
  MAIN_LAYOUT,
  onLeftOut,
  overlayLayoutArea,
  parseOverlaySettings,
  withoutStarting,
  type LeftOut,
  type OverlaySettings,
} from "./area.js";
import { everything } from "./everything.js";
import { NEW_WIDGETS } from "./layout-edit.js";
import { createOverlay } from "./overlay.js";
import { v1Widgets } from "./v1-places.js";

const chat = { id: "chat", type: "chat", x: 48, y: 486, width: 900, height: 540, layer: 5, visible: true, props: { fontSize: 31, look: "outline" } };
/** Text alerts, a kind of widget ShowSteward no longer has. */
const alerts = { id: "alerts", type: "alert-stage", x: 560, y: 60, width: 800, height: 300, layer: 10, visible: false, anchor: "top", props: { gapMs: 700 } };
const audio = { master: 0.8, buses: { alerts: 0.5 }, ducks: [] };
const old = (views: unknown) => ({ layout: { canvas: { width: 2560, height: 1440 }, widgets: [chat, alerts], views }, audio });

describe("an overlay from a set-up file or a backup (FIXC3-1)", () => {
  const countdown = (id: string, endsAt: number | null, text = "Back soon") => ({ ...chat, id, type: "countdown", props: { endsAt, text } });
  const overlay = (widgets: unknown[], oldViews?: object) =>
    parseOverlaySettings({
      canvas: { width: 1920, height: 1080 },
      layouts: [{ id: "main", name: "Main", widgets }],
      defaultLayout: "main",
      scenes: [],
      audio,
      ...(oldViews && { oldViews }),
    });

  it("starts no countdown, stops none that is running, and swaps no old views by itself", () => {
    const views = [{ name: "chat", widgets: [chat] }];
    const now = overlay([countdown("a", 9_000), countdown("b", null)], { views });
    const next = withoutStarting(overlay([countdown("a", 5_000, "Soon"), countdown("b", 5_000), countdown("c", 5_000), chat], { views, waiting: true }), now);
    const [a, b, c, other] = next.layouts[0]!.widgets;
    expect([a!.props, b!.props.endsAt, c!.props.endsAt]).toMatchObject([{ endsAt: 9_000, text: "Soon" }, null, null]);
    expect(other).toMatchObject(chat);
    expect(next.oldViews).toMatchObject({ waiting: false });
  });
});

describe("the overlay's saved settings, from one layout to several (version 2 to 3)", () => {
  it("keeps the streamer's layout exactly as it is, as Main, and sets the views aside with what they showed", () => {
    const next = layoutsFromOne(
      old({
        alerts: { widgets: ["alerts"] },
        chat: { widgets: ["chat", "gone"], region: { x: 0, y: 0, width: 900, height: 500 } },
        corner: { widgets: ["chat"] },
      }),
    );
    expect(next).toEqual({
      canvas: { width: 2560, height: 1440 },
      layouts: [{ id: "main", name: "Main", widgets: [chat, alerts] }],
      defaultLayout: "main",
      scenes: [],
      audio,
      oldViews: {
        views: [
          { name: "alerts", widgets: [alerts], starter: true },
          { name: "chat", widgets: [chat], region: { x: 0, y: 0, width: 900, height: 500 }, starter: true },
          { name: "corner", widgets: [chat] },
        ],
      },
    });
    // Read, all but the Text alerts.
    expect(parseOverlaySettings(next)).toMatchObject({
      canvas: { width: 2560, height: 1440 },
      layouts: [{ id: "main", name: "Main", widgets: [chat] }],
      audio,
      oldViews: {
        views: [
          { name: "alerts", widgets: [], starter: true },
          { name: "chat", widgets: [chat], region: { x: 0, y: 0, width: 900, height: 500 }, starter: true },
          { name: "corner", widgets: [chat] },
        ],
      },
    });
  });

  it("leaves nothing behind for a layout with no views, and leaves what it can't read to the settings' own checks", () => {
    expect(layoutsFromOne(old({}))).not.toHaveProperty("oldViews");
    expect(layoutsFromOne({ layout: "broken" })).toEqual({ layout: "broken" });
    expect(layoutsFromOne(null)).toBeNull();
  });

  it("goes all the way from version 1, whose layout had no animation stages", () => {
    const main = parseOverlaySettings(layoutsFromOne(addAnimationStages(old({ alerts: { widgets: ["alerts"] } }))));
    expect(main.layouts[0]?.widgets.map((w) => [w.id, w.width])).toEqual([
      ["chat", 900],
      ["alert-animations", 2560],
      ["effect-animations", 2560],
    ]);
  });

  it("reads a file saved by the version before through the settings store", async () => {
    const fs = createMemoryFileSystem();
    const first = createSettings({
      root: "/s",
      clock: systemClock,
      logger: silentLogger,
      areas: [{ ...overlayLayoutArea, version: 2, parse: (v: unknown) => v, migrations: [] }],
      fs,
    });
    await first.open();
    await first.set({ ...overlayLayoutArea, version: 2, parse: (v: unknown) => v, migrations: [] } as never, old({ corner: { widgets: ["chat"] } }) as never);
    await first.flush();
    const now = createSettings({ root: "/s", clock: systemClock, logger: silentLogger, areas: [overlayLayoutArea], fs });
    await now.open();
    expect(now.get(overlayLayoutArea)).toMatchObject({ layouts: [{ name: "Main", widgets: [chat] }], oldViews: { views: [{ name: "corner" }] } });
    expect(now.status(overlayLayoutArea).state).not.toBe("defaults");
  });
});

describe("Text alerts, in a file from before they were removed (decision 72)", () => {
  const data = {
    canvas: { width: 1920, height: 1080 },
    layouts: [
      { id: "main", name: "Main", number: 1, widgets: [alerts, chat] },
      { id: "breaks", name: "Breaks", number: 2, widgets: [alerts] },
    ],
    defaultLayout: "breaks",
    scenes: [{ uuid: null, name: "BRB", layout: "breaks" }],
    audio,
    nextNumber: 3,
    perLayout: true,
  };
  const without = (d: typeof data) => ({ ...d, layouts: d.layouts.map((l) => ({ ...l, widgets: l.widgets.filter((w) => w.id !== "alerts") })) });

  it("are left out of the saved overlay, a backup, a set-up file and a profile; the rest is as it was, and the log says so once", async () => {
    const fs = createMemoryFileSystem();
    const store = (area: typeof overlayLayoutArea) => createSettings({ root: "/s", clock: systemClock, logger: silentLogger, areas: [area], fs });
    const loose = { ...overlayLayoutArea, parse: (v: unknown) => v as OverlaySettings };
    const before = store(loose);
    await before.open();
    await before.set(loose, data as never);
    await before.flush();
    await before.backupNow();
    const setUpFile = JSON.stringify(before.exportProfile());
    expect(setUpFile).toContain("alert-stage");

    const settings = store(overlayLayoutArea);
    const said: unknown[] = [];
    const say = (message: string) => void said.push(message);
    const logger: Logger = { ...silentLogger, info: say, warn: say, error: say, child: () => logger };
    const overlay = createOverlay({
      settings,
      bus: { subscribe: () => () => undefined },
      publishState: () => undefined,
      publishEvent: () => undefined,
      clock: systemClock,
      logger,
    });
    await settings.open();
    overlay.start();
    expect(settings.status(overlayLayoutArea).state).toBe("loaded");
    expect(overlay.saved()).toEqual(without(data));

    const [backup] = await settings.listBackups();
    expect((await settings.readBackup(backup!.name)).value).toEqual(without(data));
    expect(settings.readProfile(setUpFile).documents["overlay-layout"]!.data).toEqual(without(data));
    expect(await settings.importProfile(setUpFile)).toEqual({ imported: ["overlay-layout"], skipped: [] });
    expect(overlay.saved()).toEqual(without(data));
    expect(said).toEqual([expect.stringMatching(/^An old Text alerts widget was left out/)]);
    overlay.stop();
  });
});

describe("a widget's saved settings that its type can't use (ARCH-03)", () => {
  const saved = (widgets: unknown[], views: unknown[] = []) => ({
    canvas: { width: 1920, height: 1080 },
    layouts: [{ id: "main", name: "Main", widgets }],
    defaultLayout: "main",
    scenes: [],
    ...(views.length > 0 ? { oldViews: { views } } : {}),
  });
  /** What was left out while `run` read overlays. */
  const leftOut = (run: () => void): LeftOut[] => {
    const heard: LeftOut[] = [];
    const stop = onLeftOut((left) => heard.push(left));
    run();
    stop();
    return heard;
  };

  it("go back to their defaults one by one, in layouts and old views, and the rest stays as it is", () => {
    const wrong = { ...chat, props: { fontSize: 3000, maxLines: 5, hiddenNames: "nightbot", fromLater: { kept: true } } };
    let read = parseOverlaySettings(saved([]));
    const heard = leftOut(
      () => (read = parseOverlaySettings(saved([wrong, { ...chat, id: "new", type: "from-later", props: { any: 1 } }], [{ name: "chat", widgets: [wrong] }]))),
    );
    const right = { ...chat, props: { maxLines: 5, fromLater: { kept: true } } };
    expect(read.layouts[0]!.widgets).toEqual([right, { ...chat, id: "new", type: "from-later", props: { any: 1 } }]);
    expect(read.oldViews!.views[0]!.widgets).toEqual([right]);
    // By name only: what it held may be anyone's words. (Null: a whole widget.)
    const each = ["fontSize", "hiddenNames"].map((setting) => ({ widget: "chat", type: "chat", setting }));
    expect(heard).toEqual([...each, ...each]);
  });

  it("are said in the log as the saved overlay is read", async () => {
    const fs = createMemoryFileSystem();
    const loose = { ...overlayLayoutArea, parse: (v: unknown) => v as OverlaySettings };
    const before = createSettings({ root: "/s", clock: systemClock, logger: silentLogger, areas: [loose], fs });
    await before.open();
    await before.set(loose, saved([{ ...chat, props: { maxLines: 0, newest: "top" } }]) as never);
    await before.flush();

    const settings = createSettings({ root: "/s", clock: systemClock, logger: silentLogger, areas: [overlayLayoutArea], fs });
    const warned: unknown[] = [];
    const logger: Logger = { ...silentLogger, warn: (message, fields) => void warned.push([message, fields]), child: () => logger };
    const overlay = createOverlay({
      settings,
      bus: { subscribe: () => () => undefined },
      publishState: () => undefined,
      publishEvent: () => undefined,
      clock: systemClock,
      logger,
    });
    await settings.open();
    overlay.start();
    expect(overlay.saved().layouts[0]!.widgets[0]!.props).toEqual({ newest: "top" });
    expect(settings.status(overlayLayoutArea).state).toBe("loaded");
    expect(warned).toEqual([[expect.stringContaining("left out"), { widget: "chat", type: "chat", setting: "maxLines" }]]);
    overlay.stop();
  });

  it("are none in anything ShowSteward has made itself: its first layouts, every widget at once, new widgets, V1's", () => {
    const { canvas } = FORMER_OVERLAY_SETTINGS;
    const boxes = (["events", "commands", "chat", "music"] as const).map((page) => ({ page, x: 0, y: 0, width: 400, height: 300 }));
    const made: Record<string, readonly PlayerWidget[]> = {
      first: DEFAULT_OVERLAY_SETTINGS.layouts[0]!.widgets,
      former: FORMER_OVERLAY_SETTINGS.layouts[0]!.widgets,
      everything: everything({ canvas, layouts: [], defaultLayout: MAIN_LAYOUT }),
      added: Object.entries(NEW_WIDGETS).map(([type, { props, ...size }]) => ({ id: type, type, x: 0, y: 0, ...size, layer: 1, visible: true, props })),
      v1: v1Widgets(DEFAULT_OVERLAY_SETTINGS, MAIN_LAYOUT, boxes),
    };
    for (const [name, widgets] of Object.entries(made)) {
      expect(
        leftOut(() => expect(parseOverlaySettings(saved([...widgets])).layouts[0]!.widgets, name).toEqual(widgets)),
        name,
      ).toEqual([]);
    }
  });

  it("never holds what the Core adds as it publishes", () => {
    expect(parseOverlaySettings(saved([{ ...chat, live: { look: "neon" } }])).layouts[0]!.widgets).toEqual([chat]);
  });
});
