import {
  ANIMATION_FEED_EVENTS,
  animationSounds,
  animationVideos,
  readAnimationTags,
  type AnimationPlayPayload,
  type PlayerState,
  type StreamEvent,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { ObsState } from "../obs/index.js";
import { createPretendObs, startObsEvents } from "../obs-actions/index.js";
import { OVERLAY_WIDGET_EVENTS } from "../overlay/index.js";
import { MAIN_LAYOUT, setUpOverlay } from "../overlay/testing.js";
import { silentLogger } from "../ports/index.js";
import { createLayoutDemo, DEMO_FIRST_MS, DEMO_LEAVE_MS, type LayoutDemoDeps } from "./layout-demo.js";

/** An alert of the streamer's own, with a sound of its own and two videos that have one. */
const DOCUMENT = {
  kind: "html",
  durationMs: 4_000,
  html: '<ss-sound name="fanfare"></ss-sound><ss-video asset="a.webm" volume="0.8"></ss-video><p>{user}</p><ss-video asset="b.webm"></ss-video>',
};

/** What OBS is doing, as last read: as it is, not yet, or from before it began to record. */
type Readings = "right" | "none" | "behind";
const readBy = (how: Readings, state: ObsState): ObsState =>
  how === "right" ? state : { ...state, readings: how === "none" || !state.readings ? null : { ...state.readings, recording: false } };

/** Main on Live Scene, which is on air, and Breaks (Alerts only) on BRB, with the demo wired as the Core wires it. */
async function start() {
  const h = await setUpOverlay();
  await h.call("overlayLayouts.setScenes", { layout: MAIN_LAYOUT, scenes: [h.ref("Live Scene")] });
  const { id: breaks } = await h.call("overlayLayouts.create", { name: "Breaks", start: { kind: "alerts" }, scenes: [{ sceneUuid: h.ref("BRB").uuid }] });
  await h.goTo("Live Scene");
  const now = { on: true, live: false, panic: false, rehearsal: false, readings: "right" as Readings, card: null as ReturnType<LayoutDemoDeps["card"]> };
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
    obs: { ...h.obs, state: () => readBy(now.readings, h.obs.state()) },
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
    card: () => now.card,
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

it("the demo of another game's layout is drawn in OBS only while it plays", async () => {
  const h = await start();
  const { id: group } = await h.call("layoutGroups.create", { name: "Minecraft", copyOf: null });
  const scenes = ["BRB", "Starting Soon"].map((s) => ({ sceneUuid: h.ref(s).uuid }));
  const { id: talk } = await h.call("overlayLayouts.create", { group, name: "Talk", start: { kind: "alerts" }, scenes });
  await h.call("gameLayouts.add", { name: "Minecraft", group, theme: "marquee" });
  const drawn = () => h.scene("BRB").items.some((i) => i.enabled && i.sourceName === "ShowSteward Overlay: Minecraft: Talk");
  await h.open(talk);
  await h.settle();
  const meanwhile = drawn();
  await h.leave();
  await h.settle();
  expect([meanwhile, drawn()]).toEqual([true, false]);
});

describe("when nothing may play", () => {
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

  it("ends as OBS says a recording began, before that is read", async () => {
    const h = await start();
    await h.open(h.breaks);
    expect(h.demo.state()).toMatchObject({ playing: h.breaks });
    h.now.readings = "behind";
    h.fake.setRecording(true);
    await h.time.advance(1_000);
    expect(h.demo.state()).toMatchObject({ playing: null, why: "recording" });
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
    const document = h.plays().find((p) => p.lane === "alerts")!.document!;
    expect(animationSounds(document)).toEqual([]);
    expect(animationVideos(document).map((v) => [v.asset, v.volume])).toEqual([
      ["a.webm", 0],
      ["b.webm", 0],
    ]);
  });

  it("the sounds an alert's own HTML has are left out too, and its videos have none", async () => {
    const h = await start();
    const tags = '<ss-sound name="fanfare"></ss-sound><p>{user}</p><ss-video asset="a.webm" volume="0.8"></ss-video>';
    h.now.card = { look: { tags } } as unknown as typeof h.now.card;
    await h.open(h.breaks);
    await h.time.advance(DEMO_FIRST_MS + 100);
    const played = h.plays().find((p) => p.lane === "alerts")!.card!.look!.tags!;
    expect(played).toContain("{user}");
    expect(readAnimationTags(played).sounds).toEqual([]);
    expect(readAnimationTags(played).videos.map((v) => v.volume)).toEqual([0]);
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
