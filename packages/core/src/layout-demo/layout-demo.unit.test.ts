import { ANIMATION_FEED_EVENTS, type AnimationPlayPayload, type PlayerState, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createPretendObs, startObsEvents } from "../obs-actions/index.js";
import { OVERLAY_WIDGET_EVENTS } from "../overlay/index.js";
import { MAIN_LAYOUT, setUpOverlay } from "../overlay/testing.js";
import { silentLogger } from "../ports/index.js";
import { createLayoutDemo, DEMO_FIRST_MS, DEMO_LEAVE_MS } from "./layout-demo.js";

const timing = { id: "l", name: "l", hidden: false, startMs: 0, durationMs: 1_000 };
/** An alert of the streamer's own, with a sound of its own and a video with one, in a group too. */
const DOCUMENT = {
  durationMs: 4_000,
  layers: [
    { ...timing, type: "sound", bus: "alerts" },
    { ...timing, type: "video", volume: 0.8 },
    {
      ...timing,
      type: "group",
      children: [
        { ...timing, type: "video", volume: 1 },
        { ...timing, type: "sound", bus: "alerts" },
        { ...timing, type: "text" },
      ],
    },
  ],
};

/** Main on Live Scene, which is on air, and Breaks (Alerts only) on BRB, with the demo wired as the Core wires it. */
async function start() {
  const h = await setUpOverlay();
  await h.call("overlayLayouts.setScenes", { layout: MAIN_LAYOUT, scenes: [h.ref("Live Scene")] });
  const { id: breaks } = await h.call("overlayLayouts.create", { name: "Breaks", start: { kind: "alerts" }, scenes: [{ sceneUuid: h.ref("BRB").uuid }] });
  await h.goTo("Live Scene");
  const now = { on: true, live: false, panic: false, rehearsal: false };
  const quiet = createPretendObs(h.time.clock);
  /** The scene changes the rules would hear of. */
  const heard: unknown[] = [];
  startObsEvents({
    obs: h.obs,
    bus: { publish: (e: { type: string; payload: { scene?: string } }) => (e.type === "obs.scene.changed" ? heard.push(e.payload.scene) : 0) } as never,
    demo: quiet,
    logger: silentLogger,
  });
  const sent: { page: string; event: StreamEvent }[] = [];
  let n = 0;
  let alerts = [
    { id: "gone", type: "raid", enabled: true, animation: "mine" },
    { id: "off", type: "cheer", enabled: false, animation: "mine" },
    { id: "follow", type: "follow", enabled: true, animation: "mine" },
  ];
  const demo = createLayoutDemo({
    on: () => now.on,
    overlay: h.overlay,
    scenes: h.layouts,
    obs: h.obs,
    quiet,
    live: () => now.live,
    panic: () => now.panic,
    rehearsal: () => now.rehearsal,
    alerts: {
      list: () => ({ alerts }) as never,
      sampleCard: ({ id }) => {
        if (id === "gone") throw new Error("its animation has gone");
        return {
          play: {
            animation: "mine",
            document: DOCUMENT,
            first: false,
            together: false,
            lane: "alerts",
            variables: { user: "mossy_owl" },
            countdownTo: null,
            text: {},
            durationMs: 4_000,
            sound: { asset: "ding", volume: 1 },
            test: true,
            tag: null,
          },
          values: {},
        } as never;
      },
    },
    card: () => null,
    hasCard: () => false,
    nowPlaying: () => ({}) as never,
    publish: (event, page) => void sent.push({ page, event }),
    clock: h.time.clock,
    schedule: h.time.schedule,
    newId: () => `id${++n}`,
    logger: silentLogger,
  });
  h.obs.subscribe(demo.look);
  const onAir = () => h.fake.scenes.find((s) => s.uuid === h.fake.programSceneUuid)!.name;
  /** The editor opens on a layout. */
  const open = async (layout: string) => {
    demo.follow(true);
    demo.show(layout);
    await h.time.advance(200);
  };
  const leave = async () => {
    demo.follow(false);
    await h.time.advance(DEMO_LEAVE_MS + 200);
  };
  const plays = () => sent.filter((s) => s.event.type === ANIMATION_FEED_EVENTS.play).map((s) => s.event.payload as AnimationPlayPayload);
  const pageOf = (layout: string) => `layout-${h.overlay.saved().layouts.find((l) => l.id === layout)!.number}`;
  return { ...h, demo, now, heard, demoSent: sent, breaks, onAir, open, leave, plays, pageOf, noAlerts: () => void (alerts = []) };
}

describe("the scene in OBS", () => {
  it("goes to a scene with the layout, back when the editor is left, and no rule hears of either", async () => {
    const h = await start();
    await h.open(h.breaks);
    expect(h.onAir()).toBe("BRB");
    expect(h.demo.state()).toEqual({ on: true, playing: h.breaks, scene: "BRB", why: null });

    await h.leave();
    expect(h.onAir()).toBe("Live Scene");
    expect(h.demo.state()).toMatchObject({ playing: null, scene: null, why: null });
    expect(h.heard).toEqual([]);

    // The next one is the streamer's own.
    await h.goTo("Starting Soon");
    expect(h.heard).toEqual(["Starting Soon"]);
  });

  it("stays where it is when the scene on air has the layout, and there is then nothing to go back to", async () => {
    const h = await start();
    await h.open(MAIN_LAYOUT);
    expect(h.onAir()).toBe("Live Scene");
    expect(h.demo.state()).toMatchObject({ playing: MAIN_LAYOUT, scene: "Live Scene" });
    await h.goTo("Starting Soon");
    expect(h.demo.state()).toMatchObject({ playing: MAIN_LAYOUT, scene: null, why: null });
    await h.leave();
    expect(h.onAir()).toBe("Starting Soon");
  });

  it("goes back to the scene from before the first of several layouts", async () => {
    const h = await start();
    await h.goTo("Starting Soon");
    await h.open(h.breaks);
    expect(h.onAir()).toBe("BRB");
    await h.open(MAIN_LAYOUT);
    expect(h.onAir()).toBe("Live Scene");
    await h.leave();
    expect(h.onAir()).toBe("Starting Soon");
  });

  it("a streamer who changes scene meanwhile is neither taken back to the layout nor to the scene from before", async () => {
    const h = await start();
    await h.open(h.breaks);
    await h.goTo("Starting Soon");
    expect(h.onAir()).toBe("Starting Soon");
    await h.leave();
    expect(h.onAir()).toBe("Starting Soon");
  });

  it("a page drawn again, or a widget's settings opened from it, is not leaving", async () => {
    const h = await start();
    await h.open(h.breaks);
    h.demo.follow(false);
    await h.time.advance(DEMO_LEAVE_MS - 100);
    h.demo.follow(true);
    await h.time.advance(5_000);
    expect(h.onAir()).toBe("BRB");
    expect(h.demo.state().playing).toBe(h.breaks);
  });

  it("switched off and on again it goes back, and there again", async () => {
    const h = await start();
    await h.open(h.breaks);
    h.now.on = false;
    h.demo.look();
    await h.time.advance(200);
    expect(h.onAir()).toBe("Live Scene");
    expect(h.demo.state()).toEqual({ on: false, playing: null, scene: null, why: null });
    h.now.on = true;
    h.demo.look();
    await h.time.advance(200);
    expect(h.onAir()).toBe("BRB");
  });

  it("ShowSteward closing puts the scene back before it has closed", async () => {
    const h = await start();
    await h.open(h.breaks);
    const stopped = h.demo.stop();
    await h.time.advance(200);
    await stopped;
    expect(h.onAir()).toBe("Live Scene");
  });

  it("a layout in no scene plays on its address and leaves OBS's scene alone", async () => {
    const h = await start();
    const { id } = await h.call("overlayLayouts.create", { name: "Spare", start: { kind: "alerts" }, scenes: [] });
    await h.open(id);
    expect(h.demo.state()).toEqual({ on: true, playing: id, scene: null, why: "no-scene" });
    expect(h.onAir()).toBe("Live Scene");
  });

  it("a layout of another group shows on its own page while it plays, which is empty again after", async () => {
    const h = await start();
    const { id: group } = await h.call("layoutGroups.create", { name: "Minecraft", copyOf: null });
    const theirs = h.overlay.saved().groups!.find((g) => g.id === group)!.layouts[0]!;
    const page = `layout-${theirs.number}`;
    const shown = () => (h.pages.get(page) as PlayerState | undefined)?.layout.id;
    const before = shown();
    expect(before).not.toBe(theirs.id);
    await h.open(theirs.id);
    expect(shown()).toBe(theirs.id);
    await h.leave();
    expect(shown()).toBe(before);
  });
});

describe("when nothing may play", () => {
  it.each([
    ["live", "a stream starting in OBS", (h: Awaited<ReturnType<typeof start>>) => h.fake.setStreaming(true)],
    ["recording", "a recording", (h: Awaited<ReturnType<typeof start>>) => h.fake.setRecording(true)],
    ["live", "a stream from another PC", (h: Awaited<ReturnType<typeof start>>) => void (h.now.live = true)],
    ["panic", "the panic button", (h: Awaited<ReturnType<typeof start>>) => void (h.now.panic = true)],
    ["rehearsal", "a rehearsal", (h: Awaited<ReturnType<typeof start>>) => void (h.now.rehearsal = true)],
  ])("%s: %s ends it at once and leaves the scene where it is", async (why, _what, begins) => {
    const h = await start();
    await h.open(h.breaks);
    begins(h);
    h.demo.look();
    await h.time.settle();
    expect(h.demo.state()).toEqual({ on: true, playing: null, scene: null, why });
    const already = h.demoSent.length;
    await h.leave();
    expect(h.onAir()).toBe("BRB");
    expect(h.demoSent).toHaveLength(already);
  });

  it("ends as OBS says the stream is starting, before it has started", async () => {
    const h = await start();
    await h.open(h.breaks);
    /** Whether OBS was streaming yet as the demo ended. */
    const streaming: boolean[] = [];
    h.demo.subscribe(({ why }) => (why === "live" ? streaming.push(h.fake.stream.outputActive) : 0));
    void h.obs.call("StartStream");
    await h.time.advance(5_000);
    expect(streaming).toEqual([false]);
  });

  it("an editor opened while live plays nothing and touches nothing", async () => {
    const h = await start();
    h.fake.setStreaming(true);
    await h.settle();
    await h.open(h.breaks);
    await h.time.advance(30_000);
    expect(h.demo.state()).toMatchObject({ playing: null, why: "live" });
    expect(h.onAir()).toBe("Live Scene");
    expect(h.demoSent).toEqual([]);
  });

  it("OBS closed: nothing plays until it is there again", async () => {
    const h = await start();
    h.fake.quit();
    await h.time.settle();
    await h.open(h.breaks);
    expect(h.demo.state()).toMatchObject({ playing: null, why: "obs-closed" });
  });
});

describe("what plays", () => {
  it("the streamer's own alerts, switched on ones only, one after the other, on the layout's page alone and without sound", async () => {
    const h = await start();
    await h.open(h.breaks);
    await h.time.advance(DEMO_FIRST_MS + 7_000);
    expect(h.plays().filter((p) => p.lane === "alerts")).toHaveLength(2);
    expect(new Set(h.demoSent.map((s) => s.page))).toEqual(new Set([h.pageOf(h.breaks)]));
    for (const play of h.plays()) expect(play).toMatchObject({ sound: null, test: false });
    const { layers } = h.plays().find((p) => p.lane === "alerts")!.document!;
    expect(layers).toMatchObject([
      { type: "video", volume: 0 },
      { type: "group", children: [{ type: "video", volume: 0 }, { type: "text" }] },
    ]);
    expect(layers).toHaveLength(2);
  });

  it("leaves nothing of itself on the page, and takes off nothing but its own", async () => {
    const h = await start();
    await h.open(h.breaks);
    await h.time.advance(DEMO_FIRST_MS + 500);
    const lines = () => h.demoSent.filter((s) => s.event.type === OVERLAY_WIDGET_EVENTS.chatMessage).map((s) => (s.event.payload as { id: string }).id);
    expect(lines().length).toBeGreaterThan(2);
    const [playing] = h.plays();
    await h.leave();
    const deleted = h.demoSent.filter((s) => s.event.type === OVERLAY_WIDGET_EVENTS.chatDelete).map((s) => (s.event.payload as { id: string }).id);
    expect(deleted).toEqual(lines());
    expect(h.demoSent.filter((s) => s.event.type === ANIMATION_FEED_EVENTS.stop).map((s) => s.event.payload)).toEqual([{ id: playing!.id }]);
    const already = h.demoSent.length;
    await h.time.advance(60_000);
    expect(h.demoSent).toHaveLength(already);
  });

  it("gives way to a real alert or a test, and goes on after it", async () => {
    const h = await start();
    await h.open(h.breaks);
    await h.time.advance(DEMO_FIRST_MS + 100);
    const mine = h.plays().find((p) => p.lane === "alerts")!;
    h.demo.makeWay({ id: "real", type: ANIMATION_FEED_EVENTS.play, timestamp: 0, source: "test", payload: { ...mine, id: "real", durationMs: 10_000 } });
    expect(h.demoSent.at(-1)!.event).toMatchObject({ type: ANIMATION_FEED_EVENTS.stop, payload: { id: mine.id } });
    const before = h.plays().length;
    await h.time.advance(10_000);
    expect(h.plays()).toHaveLength(before);
    await h.time.advance(4_000);
    expect(h.plays().length).toBeGreaterThan(before);
  });

  it("with no alerts to play, the rest still does", async () => {
    const h = await start();
    h.noAlerts();
    await h.open(h.breaks);
    await h.time.advance(20_000);
    expect(h.plays().filter((p) => p.lane === "alerts")).toEqual([]);
    expect(h.demoSent.length).toBeGreaterThan(3);
  });
});

describe("what is made up", () => {
  const widget = (id: string, type: string, props: Record<string, unknown>, live?: Record<string, unknown>) => ({
    id,
    type,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    visible: true,
    props,
    ...(live ? { live } : {}),
  });
  const state = (layout: string): PlayerState =>
    ({
      layout: {
        id: layout,
        canvas: { width: 1920, height: 1080 },
        widgets: [
          widget("own", "text-label", { text: "Welcome in" }),
          widget("none", "latest-follower", {}),
          widget("some", "latest-follower", {}, { name: "RealPerson" }),
          widget("train", "hype-train", {}),
          widget("wheel", "wheel", {}),
          widget("over", "countdown", { endsAt: 1 }),
        ],
      },
    }) as unknown as PlayerState;
  const live = (from: PlayerState) => Object.fromEntries(from.layout.widgets.map((w) => [w.id, w.live]));

  it("is only over the layout playing, while it plays, and never over what is the streamer's own", async () => {
    const h = await start();
    const theirs = state(h.breaks);
    expect(h.demo.fill(theirs)).toBe(theirs);
    await h.open(h.breaks);
    const filled = live(h.demo.fill(theirs));
    expect(filled.none).toEqual({ name: "mossy_owl" });
    expect(filled.some).toEqual({ name: "RealPerson" });
    expect(filled.train).toBeTruthy();
    expect(filled.wheel).toMatchObject({ spin: { wheel: "What next?" } });
    expect(filled.over).toBeTruthy();
    expect(JSON.stringify(filled.own ?? {})).not.toContain("mossy_owl");
    // Another layout's page, and one that is hidden.
    const other = state(MAIN_LAYOUT);
    expect(h.demo.fill(other)).toBe(other);
    const hidden = { ...theirs, hidden: true } as PlayerState;
    expect(h.demo.fill(hidden)).toBe(hidden);
    await h.leave();
    expect(h.demo.fill(theirs)).toBe(theirs);
  });
});
