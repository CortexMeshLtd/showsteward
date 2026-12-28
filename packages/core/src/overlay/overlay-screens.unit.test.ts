import { ownProps, type PlayerState, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createEventBus, type ActionContext } from "../engine/index.js";
import { createFakeTime } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { FORMER_OVERLAY_SETTINGS, MAIN_LAYOUT, overlayLayoutArea } from "./area.js";
import { COUNTDOWN_FINISHED_EVENT, createCountdowns } from "./countdowns.js";
import { overlayLatestArea } from "./latest.js";
import { createLayout } from "./layouts.js";
import { createOverlay } from "./overlay.js";
import { createOverlayScreensHandlers } from "./screens-ipc.js";
import { createOverlayTheme, overlayThemeArea, withTheme, type ThemeAlerts } from "./theme.js";

/** A real overlay, theme, countdowns and the screens' methods on memory settings and fake time. OBS is off. */
async function setup(alertSet: string | null = "marquee") {
  const time = createFakeTime();
  const settings = createSettings({
    root: "/data/settings",
    clock: time.clock,
    logger: silentLogger,
    areas: [overlayLayoutArea, overlayLatestArea, overlayThemeArea],
    fs: createMemoryFileSystem(),
  });
  await settings.open();
  await settings.set(overlayLayoutArea, FORMER_OVERLAY_SETTINGS);
  const bus = createEventBus({ clock: time.clock, logger: silentLogger });
  const heard: StreamEvent[] = [];
  bus.subscribe((event) => void heard.push(event));
  let ids = 0;
  const overlay = createOverlay({
    settings,
    bus,
    publishState: () => ({ ok: true, value: 1 }),
    publishEvent: () => undefined,
    clock: time.clock,
    logger: silentLogger,
    newId: () => `id-${++ids}`,
  });
  overlay.start();
  const alerts = { set: alertSet, moved: [] as string[] };
  const themeAlerts: ThemeAlerts = {
    list: () => ({ set: alerts.set }),
    useSet: (set) => {
      alerts.moved.push(set);
      alerts.set = set;
      return Promise.resolve({ changed: 9, skipped: [] });
    },
  };
  const theme = createOverlayTheme({ settings, alerts: themeAlerts, logger: silentLogger });
  const countdowns = createCountdowns({ overlay, bus, clock: time.clock, schedule: time.schedule, logger: silentLogger });
  const methods = createOverlayScreensHandlers({
    overlay,
    theme,
    countdowns,
    clock: time.clock,
    logger: silentLogger,
  });
  const countdown = await overlay.addWidget({ id: "trip", type: "countdown", x: 0, y: 0, width: 400, height: 200, props: { label: "Nether trip in" } });
  const finished = () => heard.filter((e) => e.type === COUNTDOWN_FINISHED_EVENT).map((e) => e.payload);
  return { time, settings, overlay, alerts, theme, countdowns, methods, countdown, finished };
}

type Methods = Awaited<ReturnType<typeof setup>>["methods"];
/** Calls one of the screens' methods as the IPC server would. */
const call = <M extends keyof Methods>(methods: Methods, method: M, params: Parameters<Methods[M]>[0]) =>
  (methods[method] as (p: typeof params, ctx: unknown) => unknown)(params, {}) as ReturnType<Methods[M]>;

const fakeRun = (test: boolean, render: (t: string) => string = (t) => t) =>
  ({
    runId: "run-1",
    rule: { id: "rule-1", name: "Rule" },
    test,
    signal: new AbortController().signal,
    render,
    logger: silentLogger,
  }) as unknown as ActionContext;

describe("overlay theme (S-O01)", () => {
  it("puts the theme's look, accent and font into every themed widget, keeps changes per theme, and moves alerts only off a built-in set", async () => {
    const h = await setup("marquee");
    const state = (): PlayerState => withTheme(h.overlay.state(), h.theme.get());
    expect(state().theme).toEqual({ look: "marquee", accent: null, font: "theme" });

    await h.theme.tweak("neon", { accent: "#FF4FD8", font: "condensed" });
    const used = await h.theme.use("neon");
    expect(used.alerts).toEqual({ changed: 9, note: "Your alerts now use the Neon set." });
    expect(h.alerts.moved).toEqual(["neon"]);
    expect(state().theme).toEqual({ look: "neon", accent: "#ff4fd8", font: "condensed" });
    expect(state().layout.widgets.find((w) => w.id === "trip")?.live?.look).toBe("neon");

    // Switching back finds Marquee untouched, and Neon's changes still kept.
    await h.theme.use("marquee");
    expect(state().theme).toEqual({ look: "marquee", accent: null, font: "theme" });
    expect(h.theme.get().tweaks.neon).toEqual({ accent: "#ff4fd8", font: "condensed" });

    // Alerts on the streamer's own set keep their look.
    h.alerts.set = "my-own-set";
    const own = await h.theme.use("cosy");
    expect(own.alerts.changed).toBe(0);
    expect(own.alerts.note).toMatch(/set of your own/);
    expect(h.alerts.moved).toEqual(["neon", "marquee"]);
  });

  it("keeps a saved theme id that is not a built-in (an own theme since deleted) and draws it in plain Marquee", async () => {
    const h = await setup();
    const saved = { theme: "my-theme", tweaks: { "my-theme": { accent: "#123456", font: "rounded" as const } } };
    await h.settings.set(overlayThemeArea, saved);
    expect(h.theme.get()).toMatchObject(saved);
    expect(withTheme(h.overlay.state(), h.theme.get()).theme).toEqual({ look: "marquee", accent: null, font: "theme" });
  });
});

describe("countdowns (O-07)", () => {
  it("fires the zero event once per start, not after a stop, and starts from a rule only outside a test run", async () => {
    const h = await setup();
    h.countdowns.start();
    await h.countdowns.set("nether trip in", 60);
    await h.time.advance(59_000);
    expect(h.finished()).toEqual([]);
    await h.time.advance(1_000);
    expect(h.finished()).toEqual([{ widget: "trip", label: "Nether trip in" }]);
    await h.time.advance(120_000);
    expect(h.finished()).toHaveLength(1);

    await h.countdowns.set("trip", 30);
    await h.countdowns.set("trip", null);
    await h.time.advance(60_000);
    expect(h.finished()).toHaveLength(1);
    await expect(h.countdowns.set("nothing", 10)).rejects.toThrow(/no countdown called "nothing"/);

    const action = h.countdowns.startAction;
    const params = action.parse({ countdown: "Nether trip in", seconds: "{1}" });
    await action.run(
      params,
      fakeRun(true, () => "90"),
    );
    expect(h.overlay.state().layout.widgets.find((w) => w.id === "trip")?.props.endsAt).toBeNull();
    await action.run(
      params,
      fakeRun(false, () => "90"),
    );
    expect(h.overlay.state().layout.widgets.find((w) => w.id === "trip")?.props.endsAt).toBe(h.time.clock.now().getTime() + 90_000);
    await expect(
      action.run(
        params,
        fakeRun(false, () => "soon"),
      ),
    ).rejects.toThrow(/not a whole number/);
    expect(() => action.parse({ countdown: "trip", seconds: 0 })).toThrow(/whole number from 1/);
    h.countdowns.stop();
  });
});

describe("the screens' methods (S-O03)", () => {
  it("saves only a widget's own settings, in the layout it is in, and refuses ones the page would refuse", async () => {
    const h = await setup();
    expect(ownProps("latest-follower", { label: "Newest", name: "mossy_owl", amount: 3, look: "neon" })).toEqual({ label: "Newest" });

    const saved = await call(h.methods, "overlayWidgets.setProps", {
      layout: MAIN_LAYOUT,
      id: "trip",
      props: { label: "Back in", look: "neon", doneText: "Off we go" },
    });
    expect(saved.props).toEqual({ label: "Back in", doneText: "Off we go" });
    await expect(call(h.methods, "overlayWidgets.setProps", { layout: MAIN_LAYOUT, id: "trip", props: { fontSize: "huge" } })).rejects.toThrow(
      /That setting is not right/,
    );
    // Only what changed: a countdown started meanwhile keeps running, and a setting can be taken off.
    const { props: running } = await call(h.methods, "overlayWidgets.setCountdown", { layout: MAIN_LAYOUT, id: "trip", seconds: 60 });
    const merged = await call(h.methods, "overlayWidgets.setProps", {
      layout: MAIN_LAYOUT,
      id: "trip",
      props: { label: "Soon" },
      merge: true,
      remove: ["doneText"],
    });
    expect(merged.props).toEqual({ label: "Soon", startedAt: running.startedAt, endsAt: running.endsAt });
    await expect(call(h.methods, "overlayWidgets.setProps", { layout: MAIN_LAYOUT, id: "trip", props: { fontSize: "huge" }, merge: true })).rejects.toThrow(
      /That setting is not right/,
    );
    await expect(call(h.methods, "overlayWidgets.setCountdown", { layout: MAIN_LAYOUT, id: "nope", seconds: 10 })).rejects.toThrow(
      /not in this layout any more/,
    );

    // The same countdown in another layout has its own words, and shows the same time.
    await h.overlay.edit((now) => createLayout(now, "breaks", "Breaks", { kind: "copy", layout: MAIN_LAYOUT }));
    await call(h.methods, "overlayWidgets.setProps", { layout: "breaks", id: "trip", props: { label: "Back at" }, merge: true });
    const { props: again } = await call(h.methods, "overlayWidgets.setCountdown", { layout: "breaks", id: "trip", seconds: 90 });
    const listed = async (layout: string) => (await call(h.methods, "overlayWidgets.list", { layout })).widgets.find((w) => w.id === "trip")?.props;
    expect(await listed("breaks")).toEqual({ label: "Back at", startedAt: again.startedAt, endsAt: again.endsAt });
    expect(await listed(MAIN_LAYOUT)).toEqual({ label: "Soon", startedAt: again.startedAt, endsAt: again.endsAt });
  });
});
