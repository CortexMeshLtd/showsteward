import { ANIMATION_FEED_EVENTS, type PlayerState, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  ANIMATION_FORMAT,
  ANIMATION_VERSION,
  animationSounds,
  animationVideos,
  builtInAnimation,
  parseAnimationDocument,
  parseQueueSettings,
  type BuiltInSound,
} from "@showsteward/protocol";
import { createActionRegistry, createEventBus, parseActionNode, startRun } from "../engine/index.js";
import { createScheduler, type Scheduler } from "../scheduler/index.js";
import { silentLogger, type Schedule } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type SettingsFileSystem } from "../settings/index.js";
import {
  ANIMATION_ACTION_NAME,
  ANIMATION_HIDE_ACTION_NAME,
  ANIMATION_HOLD_MAX_MS,
  buildAnimationPlay,
  parseAnimationParams,
  sendAnimationTest,
  type AnimationLookups,
} from "./animation.js";
import { addAnimationStages, FORMER_OVERLAY_SETTINGS, overlayLayoutArea } from "./area.js";
import { toChatLine } from "./chat.js";
import { createOverlayLatest, overlayLatestArea, withLatestValues } from "./latest.js";
import { createOverlay } from "./overlay.js";
import { copyWidget, removeLayout, restoreLayout, setLayoutScenes } from "./layouts.js";

/** A clock and schedule that move only when told; advance lets promise work settle. */
function fakeTime(start = 1_000_000) {
  let now = start;
  const timers: { at: number; run: () => void; live: boolean }[] = [];
  const settle = async () => {
    for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setImmediate(resolve));
  };
  const schedule: Schedule = (run, ms) => {
    const timer = { at: now + ms, run, live: true };
    timers.push(timer);
    return () => void (timer.live = false);
  };
  return {
    clock: { now: () => new Date(now) },
    schedule,
    now: () => now,
    async advance(ms: number) {
      const end = now + ms;
      await settle();
      for (;;) {
        const due = timers.filter((t) => t.live && t.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        due.live = false;
        now = due.at;
        due.run();
        await settle();
      }
      now = end;
      await settle();
    },
  };
}

async function setup(
  fs: SettingsFileSystem = createMemoryFileSystem(),
  lookups?: AnimationLookups,
  queue?: Parameters<typeof parseQueueSettings>[0],
  soundLength?: (asset: string) => number | null,
) {
  const time = fakeTime();
  const scheduler: Scheduler | null = queue
    ? createScheduler({ clock: time.clock, logger: silentLogger, schedule: time.schedule, settings: parseQueueSettings(queue) })
    : null;
  const settings = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas: [overlayLayoutArea, overlayLatestArea], fs });
  await settings.open();
  // The small layout from before every widget was there by default: less to read past.
  if (settings.status(overlayLayoutArea).state === "defaults") await settings.set(overlayLayoutArea, FORMER_OVERLAY_SETTINGS);
  const bus = createEventBus({ clock: time.clock, logger: silentLogger });
  const states: { overlay: string; state: PlayerState }[] = [];
  const layoutStates: { overlay: string; state: PlayerState }[] = [];
  const events: { overlay: string | undefined; event: StreamEvent }[] = [];
  /** Overlay pages open in OBS. */
  const pages = { count: 1 };
  let ids = 0;
  const music: string[] = [];
  const overlay = createOverlay({
    settings,
    bus,
    publishState: (name, state) => {
      // Decision 61: each layout's own page gets its layout too; these tests follow the old single address.
      if (name === "overlay") states.push({ overlay: name, state });
      else layoutStates.push({ overlay: name, state });
      return { ok: true, value: 1 };
    },
    publishEvent: (event, name) => {
      if (pages.count > 0) events.push({ overlay: name, event });
      return { ok: true, value: pages.count };
    },
    clock: time.clock,
    logger: silentLogger,
    newId: () => `id-${++ids}`,
    duck: (key) => void music.push(`duck ${key}`),
    restore: (key) => void music.push(`restore ${key}`),
    ...(lookups ? { lookups } : {}),
    ...(scheduler ? { requestPlay: scheduler.request } : {}),
    ...(soundLength ? { soundLength } : {}),
  });
  const sent = (type?: string) => events.filter((e) => type === undefined || e.event.type === type).map((e) => e.event.payload);
  return { time, settings, bus, overlay, states, layoutStates, events, sent, fs, music, scheduler, pages };
}

it("keeps a volume that is changed, and sends it to the page at the old address too", async () => {
  const { overlay, states } = await setup();
  overlay.start();
  await overlay.setVolume("music", 0.4);
  await overlay.setVolume("music", 0.7);
  expect(states.at(-1)?.state.audio?.buses.music).toBe(0.7);
});

describe("overlay: chat", () => {
  const message = {
    messageId: "m1",
    user: { id: "42", login: "pixelwarden", displayName: "PixelWarden", roles: ["moderator", "subscriber"], subTier: 2, isFollower: true },
    text: "hi Kappa",
    fromShowSteward: false,
    color: "#FF0000",
    fragments: [
      { type: "text", text: "hi " },
      { type: "emote", text: "Kappa", emote: { id: "25", emote_set_id: "0", owner_id: "1" } },
    ],
  };

  it("forwards public chat with only the fields the widget draws, and removals, but not test events or with no chat widget", async () => {
    const { overlay, bus, sent, events } = await setup();
    overlay.start();
    bus.publish({ type: "chat.message", source: "twitch", payload: message });
    bus.publish({ type: "chat.message", source: "twitch", payload: { ...message, messageId: "m2" } }, { test: true });
    expect(sent("overlay.chat.message")).toEqual([
      {
        id: "m1",
        userId: "42",
        name: "PixelWarden",
        color: "#ff0000",
        badges: ["moderator", "subscriber"],
        action: false,
        fragments: [{ text: "hi " }, { emote: "25", text: "Kappa" }],
      },
    ]);
    expect(JSON.stringify(events)).not.toMatch(/pixelwarden|subTier|isFollower|fromShowSteward|owner_id/);
    expect(events.every((e) => e.overlay === "overlay" && e.event.source === "overlay")).toBe(true);

    bus.publish({ type: "chat.message.deleted", source: "twitch", payload: { messageId: "m1" } });
    bus.publish({ type: "chat.user.cleared", source: "twitch", payload: { user: { id: "42" } } });
    bus.publish({ type: "chat.cleared", source: "twitch", payload: {} });
    expect(sent().slice(1)).toEqual([{ id: "m1" }, { userId: "42" }, {}]);
    expect(events.slice(1).map((e) => e.event.type)).toEqual(["overlay.chat.delete", "overlay.chat.clear_user", "overlay.chat.clear"]);

    overlay.clearChat(); // another channel signed in
    expect(events.at(-1)?.event.type).toBe("overlay.chat.clear");

    await overlay.removeWidget("chat");
    bus.publish({ type: "chat.message", source: "twitch", payload: { ...message, messageId: "m3" } });
    overlay.stop();
    await overlay.addWidget({ id: "chat2", type: "chat", x: 0, y: 0, width: 600, height: 400 });
    bus.publish({ type: "chat.message", source: "twitch", payload: { ...message, messageId: "m4" } });
    expect(sent("overlay.chat.message")).toHaveLength(1);
  });

  it("splits text by an IRC emote tag counting code points, and falls back to plain text", () => {
    const line = toChatLine({ messageId: "m", user: { id: "1", displayName: "Sam" }, text: "Kappa hi 😀 Kappa", emotes: "25:0-4,11-15" });
    expect(line?.fragments).toEqual([{ emote: "25", text: "Kappa" }, { text: " hi 😀 " }, { emote: "25", text: "Kappa" }]);
    expect(line?.color).toBeUndefined();
    const plain = toChatLine({ messageId: "m", user: { id: "1", login: "sam", roles: ["broadcaster"] }, text: "<b>hello</b>", action: true });
    expect(plain).toMatchObject({ name: "sam", badges: ["broadcaster"], action: true, fragments: [{ text: "<b>hello</b>" }] });
    expect(toChatLine({ messageId: "m", user: { id: "1" }, text: "" })).toBeNull();
  });

  it("carries Twitch's badge for each role and each cheer's prefix and tier for their pictures (O-03), and nothing for badges of no role", () => {
    const line = toChatLine({
      messageId: "m",
      user: { id: "1", displayName: "Fern", roles: ["moderator", "subscriber"] },
      text: "Cheer100 nice",
      display: {
        color: "",
        isAction: false,
        reply: null,
        fragments: [
          { type: "cheermote", text: "Cheer100", prefix: "Cheer", bits: 100, tier: 100 },
          { type: "text", text: " nice" },
          { type: "cheermote", text: "Bad1", prefix: "../x", bits: 1, tier: 1 },
        ],
        // Twitch's order: the sub badge (founder stands for subscriber) before the moderator's; bits is no role.
        badges: [
          { setId: "founder", id: "0" },
          { setId: "bits", id: "100" },
          { setId: "moderator", id: "1" },
        ],
        channelId: "2101",
      },
    });
    expect(line).toMatchObject({
      badges: ["moderator", "subscriber"],
      badgePictures: [
        { badge: "moderator", setId: "moderator", version: "1" },
        { badge: "subscriber", setId: "founder", version: "0" },
      ],
      pictureChannel: "2101",
      fragments: [{ text: "Cheer100", cheer: { prefix: "cheer", tier: 100, bits: 100 } }, { text: " niceBad1" }],
    });
    // A role Twitch sent no badge for keeps its word only; a line without Twitch's badges has none.
    expect(toChatLine({ messageId: "m", user: { id: "1", roles: ["vip"] }, text: "hi" })).not.toHaveProperty("badgePictures");
  });
});

describe("overlay: with no page open in OBS", () => {
  it("waits for a page to come back, then counts an alert, animation or sound as not shown and gets on with the next", async () => {
    const horn: BuiltInSound = { id: "airhorn", name: "Airhorn", asset: "sounds/airhorn.ogg" };
    const h = await setup(undefined, { sounds: (id) => (id === horn.id ? horn : undefined) }, {}, () => 1000);
    const registry = createActionRegistry();
    registry.register(h.overlay.animationAction);
    registry.register(h.overlay.soundAction);
    let n = 0;
    const run = (action: string, params: Record<string, unknown>) =>
      startRun(
        { registry, clock: h.time.clock, schedule: h.time.schedule, logger: silentLogger, random: () => 0 },
        {
          runId: `run-${++n}`,
          tree: parseActionNode({ type: "action", action, params }),
          event: { id: `ev-${n}`, type: "twitch.cheer", timestamp: 0, source: "twitch", payload: {} },
          rule: { id: "r1", name: "Cheer alert", kind: "alert" },
          test: false,
          variables: { user: "Sam" },
        },
      );
    const outcomes = () =>
      h
        .scheduler!.state()
        .lanes.flatMap((l) => l.recent.map((r) => r.outcome))
        .sort();

    // OBS loads the page again: the alert is three seconds late, not lost.
    h.pages.count = 0;
    const alert = { animation: "marquee-cheer", lane: "alerts", durationMs: 4000 };
    const late = run(ANIMATION_ACTION_NAME, alert);
    await h.time.advance(3000);
    h.pages.count = 1;
    await h.time.advance(5000);
    expect((await late.done).status).toBe("completed");
    expect(h.sent(ANIMATION_FEED_EVENTS.play)).toHaveLength(1);
    expect(outcomes()).toEqual(["played"]);

    h.pages.count = 0;
    const missed = [
      run(ANIMATION_ACTION_NAME, alert),
      run(ANIMATION_ACTION_NAME, { animation: "marquee-cheer", lane: "effects" }),
      run("sound.play", { sound: { source: "library", id: "airhorn" } }),
    ];
    await h.time.advance(25_000); // the effect also waits for the alert to leave the screen
    for (const one of missed) expect((await one.done).steps[0]?.note).toMatch(/^It did not show on stream/);
    expect(outcomes()).toEqual(["not-shown", "not-shown", "not-shown", "played"]);
    expect(h.music).toEqual([]); // and the music was never lowered for nothing

    // Nobody came a moment ago, so the next does not hold the queue up again.
    const next = run(ANIMATION_ACTION_NAME, alert);
    await h.time.advance(0);
    expect((await next.done).steps[0]?.note).toMatch(/^It did not show on stream/);
  });
});

describe("overlay: latest follower, latest donation and goal bars (O-07)", () => {
  it("keeps the latest real follower and donation for their widgets, and moves on goals that count donations in their currency", async () => {
    const h = await setup();
    h.overlay.start();
    const box = { x: 0, y: 0, width: 600, height: 140 };
    await h.overlay.addWidget({ id: "lf", type: "latest-follower", ...box, props: { name: "left over", look: "neon" } });
    await h.overlay.addWidget({ id: "ld", type: "latest-donation", ...box });
    await h.overlay.addWidget({
      id: "fund",
      type: "goal",
      ...box,
      props: { label: "Nether fund", current: 35, target: 100, currency: "GBP", counts: "donations" },
    });
    await h.overlay.addWidget({ id: "dollars", type: "goal", ...box, props: { target: 50, currency: "USD", counts: "donations" } });
    const latest = createOverlayLatest({ settings: h.settings, bus: h.bus, overlay: h.overlay, clock: h.time.clock, logger: silentLogger });
    latest.start();
    const changed: unknown[] = [];
    latest.subscribe((v) => changed.push(v));
    const live = (id: string) => withLatestValues(h.overlay.state(), latest.values()).layout.widgets.find((w) => w.id === id)?.live;

    // Nothing yet: whatever was saved in the layout is not shown as a name.
    expect(live("lf")).toBeUndefined();
    expect(JSON.stringify(withLatestValues(h.overlay.state(), latest.values()))).not.toContain("left over");
    const viewer = { id: "1", login: "mossy_owl", displayName: "mossy_owl" };
    h.bus.publish({ type: "twitch.follow", source: "twitch", payload: { user: viewer } });
    h.bus.publish({ type: "twitch.follow", source: "test", payload: { user: { ...viewer, displayName: "Tester" } } }, { test: true });
    h.bus.publish({
      type: "donation.received",
      source: "kofi",
      payload: { provider: "kofi", donorName: "DeeDeeBricks", amount: { value: 5, currency: "GBP" }, message: "a private note" },
    });
    await h.time.advance(0);
    expect(live("lf")).toEqual({ name: "mossy_owl" });
    expect(live("ld")).toEqual({ name: "DeeDeeBricks", amount: "£5.00" });
    expect(JSON.stringify(withLatestValues(h.overlay.state(), latest.values()))).not.toContain("a private note");
    expect(h.overlay.state().layout.widgets.find((w) => w.id === "fund")?.props.current).toBe(40);
    expect(h.overlay.state().layout.widgets.find((w) => w.id === "dollars")?.props.current).toBeUndefined();
    expect(changed).toHaveLength(2);
    // Kept in its own settings area, not in the layout.
    expect(h.settings.get(overlayLatestArea)).toEqual({
      follower: { name: "mossy_owl" },
      donation: { name: "DeeDeeBricks", amount: { value: 5, currency: "GBP" }, at: h.time.clock.now().getTime() },
    });
    expect(h.overlay.state().layout.widgets.find((w) => w.id === "ld")?.props).toEqual({});
    latest.stop();
  });

  it("the latest donation goes by when it was made, while a goal counts each as it comes", async () => {
    // As an older version saved it, without its time.
    const saved = { follower: null, donation: { name: "Old", amount: { value: 1, currency: "GBP" } } };
    const h = await setup(createMemoryFileSystem({ "/data/settings/overlay-latest.json": JSON.stringify({ schemaVersion: 1, data: saved }) }));
    const box = { x: 0, y: 0, width: 600, height: 140 };
    await h.overlay.addWidget({ id: "fund", type: "goal", ...box, props: { target: 100, currency: "GBP", counts: "donations" } });
    const latest = createOverlayLatest({ settings: h.settings, bus: h.bus, overlay: h.overlay, clock: h.time.clock, logger: silentLogger });
    latest.start();
    expect(latest.values()).toEqual(saved);
    await h.time.advance(600_000);
    const now = h.time.clock.now().getTime();
    const give = async (donorName: string, at: number) => {
      const payload = { provider: "kofi", donorName, amount: { value: 5, currency: "GBP" }, message: "" };
      h.bus.publish({ type: "donation.received", source: "kofi", timestamp: at, payload }, { quiet: "later" });
      await h.time.advance(0);
    };
    await give("Live", now);
    await give("Late", now - 300_000);
    expect(latest.values().donation?.name).toBe("Live");
    expect(h.overlay.state().layout.widgets.find((w) => w.id === "fund")?.props.current).toBe(10);
    // Saved while the PC's clock was a day ahead: it does not hold the place for a day.
    await h.settings.update(overlayLatestArea, (v) => ({ ...v, donation: { name: "Ahead", amount: { value: 1, currency: "GBP" }, at: now + 86_400_000 } }));
    await give("New", now);
    expect(latest.values().donation?.name).toBe("New");
    latest.stop();
  });
});

describe("overlay: goal bars in several layouts", () => {
  const box = { x: 0, y: 0, width: 600, height: 140, layer: 1, visible: true };
  const PC = { label: "New PC", target: 500, current: 350, currency: "GBP", counts: "donations" };
  const goal = (props: Record<string, unknown>) => ({ id: "goal", type: "goal", ...box, props });
  const layoutsWith = (main: Record<string, unknown>, charity: Record<string, unknown>) => ({
    ...FORMER_OVERLAY_SETTINGS,
    layouts: [
      { id: "main", name: "Main", widgets: [goal(main)], number: 1 },
      { id: "charity", name: "Charity", widgets: [goal(charity)], number: 2 },
    ],
  });
  const start = async (saved: unknown, schemaVersion = 4) => {
    const h = await setup(createMemoryFileSystem({ "/data/settings/overlay-layout.json": JSON.stringify({ schemaVersion, data: saved }) }));
    const latest = createOverlayLatest({ settings: h.settings, bus: h.bus, overlay: h.overlay, clock: h.time.clock, logger: silentLogger });
    latest.start();
    const give = async (value: number, currency: string) => {
      h.bus.publish({ type: "donation.received", source: "kofi", payload: { provider: "kofi", donorName: "Bea", amount: { value, currency }, message: "" } });
      await h.time.advance(0);
    };
    const set = (layout: string, props: Record<string, unknown>) => {
      const now = h.overlay.saved().layouts.find((l) => l.id === layout)!.widgets[0]!.props;
      return h.overlay.updateWidget("goal", { props: { ...now, ...props } }, layout);
    };
    const amounts = () => h.overlay.saved().layouts.map((l) => l.widgets.find((w) => w.type === "goal")?.props.current);
    return { ...h, give, set, amounts };
  };

  it("are what they were when this version first reads them, whatever they count, and a donation moves on only its own", async () => {
    const dollars = { ...PC, label: "Charity night", currency: "USD" };
    for (const [charity, after] of [
      [PC, [355, 355]],
      [dollars, [355, 350]],
      [{ ...PC, counts: undefined }, [355, 350]],
    ] as const) {
      const saved = layoutsWith(PC, charity);
      const h = await start(saved);
      expect(h.settings.status(overlayLayoutArea).state).toBe("loaded");
      expect(h.overlay.saved().layouts).toEqual(JSON.parse(JSON.stringify(saved.layouts)));
      await h.give(5, "GBP");
      expect(h.amounts()).toEqual(after);
    }
  });

  it("from before layouts keeps its amount too, and so does its old view until that is swapped", async () => {
    const h = await start({ layout: { canvas: { width: 1920, height: 1080 }, widgets: [goal(PC)], views: { goals: { widgets: ["goal"] } } } }, 2);
    const inView = () => h.overlay.saved().oldViews?.views[0]?.widgets[0]?.props;
    expect([h.amounts(), inView()]).toEqual([[350], PC]);
    await h.give(5, "GBP");
    expect([h.amounts(), inView()?.current]).toEqual([[355], 355]);
    await h.set("main", { currency: "USD", current: 0 });
    expect([h.amounts(), inView()]).toEqual([[0], { ...PC, current: 355 }]);
  });
});

it("overlay: a goal bar copied over another, or back with its deleted layout, has its own amount and not the other's", async () => {
  const goal = (label: string, current: number, currency: string) => ({
    ...{ id: "goal", type: "goal", x: 0, y: 0, width: 600, height: 140, layer: 1, visible: true },
    props: { label, target: 500, current, currency, counts: "donations" },
  });
  const { overlay, settings } = await setup();
  await settings.set(overlayLayoutArea, {
    ...FORMER_OVERLAY_SETTINGS,
    layouts: [
      { id: "main", name: "Main", widgets: [goal("New PC", 350, "GBP")], number: 1 },
      { id: "charity", name: "Charity", widgets: [goal("Charity night", 20, "USD")], number: 2 },
    ],
  });
  const before = overlay.saved();
  const amounts = (state: typeof before) => state.layouts.map((l) => l.widgets[0]!.props.current);
  const to = [{ layout: "main", widget: "goal" }];
  expect(amounts(copyWidget(before, { from: "charity", widget: "goal", to, settings: true, place: false }, () => "new").state)).toEqual([20, 20]);
  const { state, removed } = removeLayout(before, "charity");
  expect(amounts(restoreLayout(state, removed))).toEqual([350, 20]);
});

describe("overlay: a goal's setting saved while a donation is being counted", () => {
  it("keeps both", async () => {
    const h = await setup();
    const box = { x: 0, y: 0, width: 600, height: 140 };
    const props = { target: 100, current: 10, currency: "GBP", counts: "donations" };
    await h.overlay.addWidget({ id: "first", type: "goal", ...box, props });
    await h.overlay.addWidget({ id: "second", type: "goal", ...box, props });
    // While the first goal is saved, the second gets a new name.
    let named = false;
    const updateWidget: typeof h.overlay.updateWidget = async (id, changes, layout) => {
      if (!named) {
        named = true;
        await h.overlay.updateWidget("second", { props: { ...props, label: "Creeper fund" } });
      }
      return h.overlay.updateWidget(id, changes, layout);
    };
    const latest = createOverlayLatest({
      settings: h.settings,
      bus: h.bus,
      overlay: { saved: () => h.overlay.saved(), updateWidget },
      clock: h.time.clock,
      logger: silentLogger,
    });
    latest.start();
    h.bus.publish({
      type: "donation.received",
      source: "kofi",
      payload: { provider: "kofi", donorName: "Bea", amount: { value: 5, currency: "GBP" }, message: "" },
    });
    const of = (id: string) => h.overlay.state().layout.widgets.find((w) => w.id === id)?.props;
    await h.time.advance(0);
    expect(of("second")?.current).toBe(15);
    expect(of("first")).toMatchObject({ current: 15 });
    expect(of("second")).toMatchObject({ label: "Creeper fund" });
    latest.stop();
  });
});

describe("overlay: the animation action", () => {
  const event: StreamEvent = { id: "ev", type: "twitch.cheer", timestamp: 0, source: "twitch", payload: {} };
  const chime: BuiltInSound = { id: "soft-chime", name: "Soft chime", asset: "sounds/soft-chime.ogg" };
  const lookups: AnimationLookups = { sounds: (id) => (id === chime.id ? chime : undefined) };

  it("refuses unknown animations and sounds, and lengths outside the page's limits", () => {
    const parse = async (params: Record<string, unknown>) => (await setup(undefined, lookups)).overlay.animationAction.parse(params);
    return Promise.all([
      expect(parse({ animation: "marquee-nope" })).rejects.toThrow(/no animation called "marquee-nope"/),
      expect(parse({ animation: "marquee-follow", sound: { id: "fanfare" } })).rejects.toThrow(/no sound called "fanfare"/),
      expect(parse({ animation: "marquee-follow", durationMs: 500 })).rejects.toThrow(/durationMs/),
    ]);
  });

  it("gives an alert with no time of its own the Alerts widget's in the layout on air, keeps an alert's own, and leaves effects alone (S-O03)", async () => {
    const main = FORMER_OVERLAY_SETTINGS.layouts[0]!;
    const two = { ...FORMER_OVERLAY_SETTINGS, perLayout: true, layouts: [main, { ...main, id: "breaks", name: "Breaks", number: 2 }], nextNumber: 3 };
    const h = await setup(createMemoryFileSystem({ "/data/settings/overlay-layout.json": JSON.stringify({ schemaVersion: 4, data: two }) }), lookups);
    h.overlay.setOnAir({ layout: main.id, scene: "Game" });
    const stage = (props: Record<string, unknown>, layout = main.id) =>
      h.overlay.updateWidget("alert-animations", { props: { lane: "alerts", ...props } }, layout);
    await stage({ durationMs: 9000, entrance: "left" });
    await stage({ durationMs: 5000 }, "breaks");
    const registry = createActionRegistry();
    registry.register(h.overlay.animationAction);
    let n = 0;
    const run = (params: Record<string, unknown>) =>
      startRun(
        { registry, clock: h.time.clock, schedule: h.time.schedule, logger: silentLogger, random: () => 0 },
        {
          runId: `run-${++n}`,
          tree: parseActionNode({ type: "action", action: ANIMATION_ACTION_NAME, params }),
          event,
          rule: { id: `r${n}`, name: "Follow alert", kind: "alert" },
          test: false,
          variables: { user: "mossy_owl" },
        },
      );
    const plays = () => h.sent("overlay.animation.play") as { lane: string; durationMs: number | null }[];
    const own = builtInAnimation("marquee-follow")!.durationMs;
    expect(own).toBeLessThan(9000);

    // "As long as the animation" on S-10: the layout's 9 seconds, timed by the Core as the page plays it.
    let over = false;
    void run({ animation: "marquee-follow" }).done.then(() => {
      over = true;
    });
    await h.time.advance(0);
    expect(plays()[0]).toMatchObject({ lane: "alerts", durationMs: 9000 });
    await h.time.advance(8999);
    expect(over).toBe(false);
    await h.time.advance(1);
    expect(over).toBe(true);

    // S-10's "Set a time" wins over the layout's.
    run({ animation: "marquee-follow", durationMs: 3000 });
    await h.time.advance(3000);
    expect(plays()[1]).toMatchObject({ durationMs: 3000 });

    // Command animations and reward effects are not alerts.
    run({ animation: "marquee-follow", lane: "effects" });
    await h.time.advance(own);
    expect(plays()[2]).toMatchObject({ lane: "effects", durationMs: null });

    // Back to "As long as the animation" on the widget: its own length again, read when the turn comes.
    await stage({ entrance: "left" });
    run({ animation: "marquee-follow" });
    await h.time.advance(own);
    expect(plays()[3]).toMatchObject({ lane: "alerts", durationMs: null });

    // Another layout on air: its Alerts widget's time.
    h.overlay.setOnAir({ layout: "breaks", scene: "BRB" });
    run({ animation: "marquee-follow" });
    await h.time.advance(0);
    expect(plays()[4]).toMatchObject({ lane: "alerts", durationMs: 5000 });
  });
});

describe("overlay: what a rule asked for is what plays", () => {
  const horn: BuiltInSound = { id: "airhorn", name: "Airhorn", asset: "sounds/airhorn.ogg" };
  /** Runs actions as a reward's rule does. */
  const rule = async () => {
    const h = await setup(undefined, { sounds: (id) => (id === horn.id ? horn : undefined) }, {}, () => 2500);
    const registry = createActionRegistry();
    registry.register(h.overlay.animationAction);
    registry.register(h.overlay.soundAction);
    const payload = { user: { id: "1", login: "rookwood", displayName: "Rookwood" }, reward: { id: "r", title: "Hydrate!", cost: 300 } };
    const run = (action: string, params: Record<string, unknown>, test = false) =>
      startRun(
        { registry, clock: h.time.clock, schedule: h.time.schedule, logger: silentLogger, random: () => 0 },
        {
          runId: "run",
          tree: parseActionNode({ type: "action", action, params }),
          event: { id: "ev", type: "twitch.reward.redeemed", timestamp: 0, source: "twitch", payload },
          rule: { id: "r", name: "Hydrate!", kind: "alert" },
          test,
          variables: { user: "Rookwood" },
        },
      );
    return { ...h, run };
  };

  it("a sound: as loud and as long as it is, the music lowered only meanwhile, and off when the rule stops", async () => {
    const { run, sent, music, time } = await rule();
    const sound = { source: "library", id: "airhorn" };
    const whole = run("sound.play", { sound, volume: 0.6, bus: "alerts" });
    await time.advance(2499);
    expect(sent("overlay.sound.play")).toMatchObject([{ volume: 0.6, bus: "alerts", durationMs: 2500 }]);
    expect(music).toEqual(["duck sound:id-1"]);
    await time.advance(1);
    expect((await whole.done).status).toBe("completed");
    expect(music).toEqual(["duck sound:id-1", "restore sound:id-1"]);

    const cut = run("sound.play", { sound });
    await time.advance(0);
    cut.cancel();
    await time.advance(0);
    expect(sent("overlay.sound.stop")).toHaveLength(1);
    expect((await run("sound.play", { sound, wait: false }).done).steps[0]?.note).toBe("Carries on without waiting.");
  });

  it("an alert: its sound as loud as set, a line left empty, no name tag, marked when it is a test, and the rule goes on when told not to wait", async () => {
    const { run, sent, time } = await rule();
    const params = { animation: "marquee-cheer", lane: "alerts", lines: { second: "" }, sound: { id: "airhorn", volume: 0.5 } };
    const alert = run("overlay.animation", { ...params, wait: false }, true);
    await time.advance(0);
    expect(sent("overlay.animation.play")).toMatchObject([{ text: { second: "" }, sound: { asset: horn.asset, volume: 0.5 }, test: true, tag: null }]);
    expect((await alert.done).status).toBe("completed");
  });
});

describe("overlay: the streamer's own animations and Studio tests", () => {
  const raw = {
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: "my-card",
    name: "My card",
    stage: { width: 1920, height: 1080 },
    durationMs: 3000,
    samples: { user: "mossy_owl" },
    kind: "html" as const,
    html: "<p>{user}</p>",
    css: "",
  };
  const parsed = parseAnimationDocument(raw);
  if (!parsed.ok) throw new Error(parsed.error);
  const mine = parsed.value;

  it("plays one by sending its whole document; without the lookup only built-ins are known", () => {
    const lookups: AnimationLookups = { userAnimations: (id) => (id === mine.id ? mine : undefined) };
    expect(() => parseAnimationParams({ animation: "my-card" })).toThrow(/no animation called "my-card"/);
    const params = parseAnimationParams({ animation: "my-card" }, lookups);
    const { play, lengthMs } = buildAnimationPlay(params, { user: "alexplays", bits: "5" }, (t) => t, lookups);
    expect(play).toMatchObject({ animation: "my-card", document: mine, variables: { user: "alexplays" }, first: false });
    expect(lengthMs).toBe(3000);
    // A play may give it another big line where it still has ShowSteward's own (the name or the amount); words of the streamer's stay.
    const title = (text: string) => {
      const card = { ...mine, html: `<p data-line="title">${text}</p>` } as typeof mine;
      const own: AnimationLookups = { userAnimations: () => card };
      return buildAnimationPlay(parseAnimationParams({ animation: "my-card", lines: { title: "{tier}" } }, own), { user: "a", tier: "Gold" }, (t) => t, own)
        .play;
    };
    expect(title("{user}")).toMatchObject({ text: { title: "{tier}" }, variables: { tier: "Gold" } });
    expect(title("Welcome {user}").text).toEqual({});
    // A built-in with the same id wins, and travels by id only.
    const shadow: AnimationLookups = { userAnimations: () => ({ ...mine, id: "marquee-follow" }) };
    expect(buildAnimationPlay(parseAnimationParams({ animation: "marquee-follow" }, shadow), {}, (t) => t, shadow).play.document).toBeNull();
  });

  it("with No sound plays nothing of its own either, a video's sound included; another sound takes the place of its sounds only", () => {
    const loud = {
      ...mine,
      html: '<ss-sound name="fanfare"></ss-sound><ss-video asset="0123456789abcdef0123456789abcdef.webm"></ss-video>',
    } as typeof mine;
    const lookups: AnimationLookups = { userAnimations: () => loud };
    const play = (sound: object) => buildAnimationPlay(parseAnimationParams({ animation: "my-card", sound }, lookups), {}, (t) => t, lookups).play;
    const none = play({ source: "none" });
    expect(none).toMatchObject({ silent: true, sound: null });
    expect([animationSounds(none.document!), animationVideos(none.document!).map((v) => v.volume)]).toEqual([[], [0]]);
    expect(play({ source: "library", id: "whoosh" })).toMatchObject({ silent: true, document: loud });
    const own = play({ source: "animation" });
    expect(own.document).toBe(loud);
    expect(own.silent).toBeUndefined();
  });

  it("sends an unsaved document as a test that goes ahead of anything waiting, and refuses one that is not valid", () => {
    const sent: StreamEvent[] = [];
    const deps = { publish: (e: StreamEvent) => void sent.push(e), newId: () => `id-${sent.length + 1}`, now: () => 5 };
    expect(sendAnimationTest(deps, { document: raw, lane: "effects" })).toEqual({ id: "id-1", lengthMs: 3000, holds: false });
    expect(sent[0]?.payload).toMatchObject({
      animation: "my-card",
      document: { id: "my-card" },
      first: true,
      test: true,
      lane: "effects",
      variables: { user: "mossy_owl" },
    });
    expect(() => sendAnimationTest(deps, { document: { ...raw, durationMs: -1 } })).toThrow(/durationMs/);
    expect(() => sendAnimationTest({ ...deps, publish: () => ({ ok: false, error: "feed closed" }) }, { document: raw })).toThrow(/feed closed/);
  });

  it("keeps one that stays until hidden on screen until a hide (or an hour), freeing its lane once it is on screen; a hide takes a waiting one out; a stopped run stops it", async () => {
    // S-A02's Lower third: 6 s long, leaving at 5.5 s, held there.
    const third = parseAnimationDocument({ ...raw, id: "my-third", durationMs: 6000, untilHidden: true, leavesAt: 5500 });
    if (!third.ok) throw new Error(third.error);
    const never = parseAnimationDocument({ ...raw, untilHidden: true });
    expect(never.ok ? "" : never.error).toContain("untilHidden: needs a time it leaves at");
    const lookups: AnimationLookups = { userAnimations: (id) => (id === "my-third" ? third.value : undefined) };
    const h = await setup(undefined, lookups, {});
    const registry = createActionRegistry();
    registry.register(h.overlay.animationAction);
    registry.register(h.overlay.animationHideAction);
    let n = 0;
    const run = (action: string, params: Record<string, unknown>) =>
      startRun(
        { registry, clock: h.time.clock, schedule: h.time.schedule, logger: silentLogger, random: () => 0 },
        {
          runId: `run-${++n}`,
          tree: parseActionNode({ type: "action", action, params }),
          event: { id: "ev", type: "chat.command", timestamp: 0, source: "twitch", payload: {} },
          rule: { id: `r${n}`, name: "Lower third", kind: "command" },
          test: false,
          variables: {},
        },
      );
    const played = () => h.sent("overlay.animation.play") as { id: string; animation: string; durationMs: number | null }[];
    const playId = (i: number) => ({ id: played()[i]?.id });

    // Its entrance holds the lane; then the step is done and the lane is free for the alert behind it.
    const shown = run(ANIMATION_ACTION_NAME, { animation: "my-third" });
    const follow = run(ANIMATION_ACTION_NAME, { animation: "marquee-follow" });
    await h.time.advance(5500);
    expect((await shown.done).steps[0]?.note).toBe("On screen until it is hidden.");
    await h.time.advance(5000); // the lane's gap between alerts
    expect(played().map((p) => [p.animation, p.durationMs])).toEqual([
      ["my-third", null],
      ["marquee-follow", null],
    ]);
    await h.time.advance(60_000);
    expect((await follow.done).status).toBe("completed");
    expect(h.sent("overlay.animation.hide")).toEqual([]); // long past its 6 s, still on screen
    // A page that connects now (a refreshed source) is told it is there, and sent it; the follow has been and gone.
    const told = (overlay: string) => h.overlay.stillOnScreen(overlay).map((e) => [e.type, e.payload]);
    expect(told("overlay")).toEqual([
      ["overlay.animation.held", { plays: [played()[0]?.id] }],
      ["overlay.animation.resume", played()[0]],
    ]);
    expect(told("music")).toEqual([]);

    // A hide: it plays its way out; one waiting for its turn does not play.
    h.scheduler?.pause("alerts");
    const waiting = run(ANIMATION_ACTION_NAME, { animation: "my-third" });
    await h.time.advance(0);
    expect((await run(ANIMATION_HIDE_ACTION_NAME, { animation: "my-third" }).done).steps[0]?.note).toBe("Hid 2 plays of it.");
    await h.time.advance(0);
    expect(h.sent("overlay.animation.hide")).toEqual([playId(0)]);
    // On its way out: a page that missed the hide is told nothing stays.
    expect(told("overlay")).toEqual([["overlay.animation.held", { plays: [] }]]);
    expect((await waiting.done).steps[0]?.note).toBe("It was hidden before its turn came, so it did not play.");
    h.scheduler?.resume("alerts");
    await h.time.advance(499); // the way out: 6 s less the marker
    expect(h.overlay.heldPlays.list()).toHaveLength(1);
    await h.time.advance(1);
    expect(h.overlay.heldPlays.list()).toEqual([]);
    expect(h.sent("overlay.animation.stop")).toEqual([]);

    // Left alone it leaves by itself after an hour; a stopped run still takes it off at once.
    run(ANIMATION_ACTION_NAME, { animation: "my-third" });
    await h.time.advance(5500);
    await h.time.advance(ANIMATION_HOLD_MAX_MS - 1);
    expect(h.sent("overlay.animation.hide")).toHaveLength(1);
    await h.time.advance(1);
    expect(h.sent("overlay.animation.hide")).toEqual([playId(0), playId(2)]);
    await h.time.advance(500);
    const stopped = run(ANIMATION_ACTION_NAME, { animation: "my-third" });
    await h.time.advance(10_000);
    expect((await stopped.done).steps[0]?.note).toBe("On screen until it is hidden.");
    stopped.cancel();
    await h.time.advance(0);
    expect(h.sent("overlay.animation.stop")).toEqual([playId(3)]);
    expect((await run(ANIMATION_HIDE_ACTION_NAME, { animation: "my-third" }).done).steps[0]?.note).toBe("It was not on screen, so there was nothing to hide.");
    // A Studio test of it without the held plays plays straight through; with them it holds.
    const sent: StreamEvent[] = [];
    sendAnimationTest({ publish: (e) => void sent.push(e), newId: () => "t", now: () => 5 }, { document: third.value });
    expect(sent[0]?.payload).toMatchObject({ durationMs: 6000 });
    expect(
      sendAnimationTest(
        { publish: (e) => void sent.push(e), newId: () => "u", now: () => 5, held: h.overlay.heldPlays, schedule: h.time.schedule },
        { document: third.value },
      ),
    ).toMatchObject({ holds: true });
    expect(sent[1]?.payload).toMatchObject({ durationMs: null });
  });
});

it("forgets a scene no longer in OBS when its layout gives it up", () => {
  const widgets = FORMER_OVERLAY_SETTINGS.layouts[0]!.widgets;
  const saved = {
    ...FORMER_OVERLAY_SETTINGS,
    perLayout: true,
    layouts: [
      { id: "main", name: "Main", widgets, number: 1 },
      { id: "b", name: "Breaks", widgets, number: 2 },
    ],
    scenes: [
      { uuid: "brb", name: "BRB", layout: "b" },
      { uuid: "guests", name: "Guests", layout: "b" },
    ],
  };
  // Guests was deleted in OBS; BRB is still there, so it goes to the default layout.
  expect(setLayoutScenes(saved, "b", [], [{ uuid: "brb", name: "BRB" }]).scenes).toEqual([{ uuid: "brb", name: "BRB", layout: "main" }]);
});

describe("overlay: layouts saved before the animation stages", () => {
  it("gain an alerts and an effects stage sized to their canvas, keep everything they had, and add the alerts one to the alerts view", () => {
    const old = {
      layout: {
        canvas: { width: 1280, height: 720 },
        widgets: [
          { id: "alerts", type: "alert-stage", x: 0, y: 0, width: 1280, height: 720, layer: 10, visible: true, props: {} },
          { id: "alert-animations", type: "text-label", x: 0, y: 0, width: 10, height: 10, layer: 1, visible: true, props: {} },
        ],
        views: { alerts: { widgets: ["alerts"] } },
      },
    };
    const next = addAnimationStages(old) as typeof old;
    expect(next.layout.widgets.map((w) => `${w.id}:${w.type}:${w.width}x${w.height}`)).toEqual([
      "alerts:alert-stage:1280x720",
      "alert-animations:text-label:10x10",
      "alert-animations-2:animation-stage:1280x720",
      "effect-animations:animation-stage:1280x720",
    ]);
    expect(next.layout.views.alerts.widgets).toEqual(["alerts", "alert-animations-2"]);
    expect(addAnimationStages(next)).toEqual(next);
  });
});
