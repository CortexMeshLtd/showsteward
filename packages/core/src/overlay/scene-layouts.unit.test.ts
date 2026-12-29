/**
 * A layout for each OBS scene (decision records 47 and 61), with the real overlay module, OBS module, source
 * keeper and sources, talking to the in-memory fake OBS on fake time.
 */
import { ADDABLE_WIDGET_TYPES, ANIMATION_FEED_EVENTS, type PlayerWidget } from "@showsteward/protocol";
import { defaultRegistry } from "@showsteward/player";
import { describe, expect, it } from "vitest";
import { makeScene } from "../obs/testing.js";
import { createMemoryFileSystem } from "../settings/index.js";
import { DEFAULT_OVERLAY_SETTINGS, FORMER_OVERLAY_SETTINGS, MAIN_LAYOUT } from "./area.js";
import { everything, justAlerts } from "./everything.js";
import { overlayLayoutArea } from "./area.js";
import { overlayScenesArea } from "./scenes-area.js";
import { OWN, PAGE, setup } from "./testing/scene-layouts.js";

describe("a layout with everything, and one with just Alerts", () => {
  const widgets = everything({ canvas: { width: 1920, height: 1080 }, layouts: [], defaultLayout: MAIN_LAYOUT });

  it("has one of every widget there is but the end credits, the points widgets, Sounds and the Giveaway card, inside the canvas, none over another", () => {
    // The end credits roll over the whole canvas and are made for the Ending scene alone (O-26); the heist card
    // and leaderboard are for a streamer who wants the games or the board on stream (O-28, O-29); the Sounds
    // widget's corner is taken, and a video sound still plays its sound without it (O-31); a giveaway runs in chat
    // without the Giveaway card (O-32).
    const left = ["end-credits", "heist-card", "leaderboard", "sounds", "giveaway-card"];
    const kinds = widgets.filter((w) => w.props.lane !== "effects").map((w) => w.type);
    expect([...kinds].sort()).toEqual(ADDABLE_WIDGET_TYPES.filter((t) => !left.includes(t)).sort());
    const covering = (w: PlayerWidget) => w.width === 1920 && w.height === 1080;
    const spread = widgets.filter((w) => !covering(w));
    expect(spread).toHaveLength(ADDABLE_WIDGET_TYPES.length - 8); // all but the alerts, the emote wall, the wheel and the five left out
    for (const a of spread) {
      expect(a.x >= 0 && a.y >= 0 && a.x + a.width <= 1920 && a.y + a.height <= 1080, a.id).toBe(true);
      for (const b of spread)
        if (a !== b)
          expect(a.x >= b.x + b.width || b.x >= a.x + a.width || a.y >= b.y + b.height || b.y >= a.y + a.height, `${a.id} covers ${b.id}`).toBe(true);
    }
  });

  it("is made of settings every widget can read, at first and from a layout with the usual ones", () => {
    const registry = defaultRegistry();
    for (const w of [...widgets, ...everything({ canvas: { width: 1080, height: 1920 }, layouts: [{ id: "a", widgets }], defaultLayout: "a" })]) {
      const definition = registry.get(w.type);
      expect(definition, w.type).toBeDefined();
      const read = definition!.props?.(w.props);
      expect(read === undefined || read.ok, `${w.id}: ${JSON.stringify(read)}`).toBe(true);
    }
  });

  it("brings the settings a widget has in another layout, as the same widget, and fits another canvas", () => {
    const goal: PlayerWidget = {
      id: "w-1",
      type: "goal",
      x: 900,
      y: 900,
      width: 300,
      height: 60,
      layer: 1,
      visible: false,
      props: { label: "Nether fund", target: 50 },
    };
    const next = everything({ canvas: { width: 1280, height: 720 }, layouts: [{ id: "a", widgets: [goal] }], defaultLayout: "a" });
    expect(next.find((w) => w.type === "goal")).toMatchObject({ id: "w-1", visible: true, x: 5, props: { label: "Nether fund", target: 50 } });
    expect(next.every((w) => w.x + w.width <= 1280 && w.y + w.height <= 720)).toBe(true);
    expect(new Set(next.map((w) => w.id)).size).toBe(next.length);
  });

  it("starts a new install, and a new layout, with just Alerts, with the settings Alerts has in another layout (decision 61)", async () => {
    expect(DEFAULT_OVERLAY_SETTINGS.layouts[0]?.widgets.map((w) => `${w.type}:${String(w.props.lane)}`)).toEqual([
      "animation-stage:alerts",
      "animation-stage:effects",
    ]);
    expect([DEFAULT_OVERLAY_SETTINGS.perLayout, DEFAULT_OVERLAY_SETTINGS.layouts[0]?.number]).toEqual([true, 1]);
    const own = { ...FORMER_OVERLAY_SETTINGS.layouts[0]!.widgets[0]!, x: 40, props: { lane: "alerts", sound: "quiet" } };
    expect(justAlerts({ canvas: { width: 1920, height: 1080 }, layouts: [{ id: "a", widgets: [own] }], defaultLayout: "a" })[0]).toMatchObject({
      id: own.id,
      props: own.props,
    });
    const { call } = await setup({ connect: false });
    const { state, id } = await call("overlayLayouts.create", { name: "Breaks", start: { kind: "alerts" }, scenes: [] });
    expect(state.layouts.find((l) => l.id === id)).toMatchObject({ number: 2, address: `${PAGE}2`, widgets: 0, alerts: true, effects: true });
  });
});

describe("a source for each layout (decision 61)", () => {
  it("puts a layout's one source into its scenes, swaps it for another's in place, and takes it out with its last layout", async () => {
    const { call, ref, given, holding, browsers, scene, input, layouts } = await setup();
    const made = await call("overlayLayouts.create", { name: "Breaks", start: { kind: "empty" }, scenes: [{ sceneUuid: ref("BRB").uuid }] });
    expect([made.added, made.problem]).toEqual([["BRB"], null]);
    expect(holding("BRB")).toEqual(["ShowSteward Overlay: Breaks"]);
    expect(input("ShowSteward Overlay: Breaks").settings).toMatchObject({
      url: `${PAGE}2`,
      width: 1920,
      height: 1080,
      shutdown: false,
      restart_when_active: false,
    });

    await call("overlayLayouts.setScenes", { layout: MAIN_LAYOUT, scenes: [ref("Live Scene"), ref("Starting Soon")] });
    expect(holding("Live Scene")).toEqual(["ShowSteward Overlay: Main"]);
    expect(browsers()).toEqual(["ShowSteward Overlay: Breaks", "ShowSteward Overlay: Main"]); // one shared by both scenes
    const main = layouts.state().layouts.find((l) => l.id === MAIN_LAYOUT)!;
    expect(main.obs).toMatchObject({ source: "ShowSteward Overlay: Main", size: { width: 1920, height: 1080 }, muted: false, takenOut: [] });
    expect(main.obs?.scenes.map((s) => [s.name, s.how, s.hidden])).toEqual([
      ["Starting Soon", "placed", false],
      ["Live Scene", "placed", false],
    ]);

    // Moved to Breaks: its source goes exactly where Main's was.
    const live = scene("Live Scene");
    live.items.find((i) => i.sourceName === "ShowSteward Overlay: Main")!.transform = { positionX: 12, scaleX: 0.5, alignment: 5 };
    await call("overlayLayouts.setScenes", { layout: made.id, scenes: [ref("BRB"), ref("Live Scene")] });
    expect(holding("Live Scene")).toEqual(["ShowSteward Overlay: Breaks"]);
    expect(live.items.find((i) => i.sourceName === "ShowSteward Overlay: Breaks")?.transform).toMatchObject({ positionX: 12, scaleX: 0.5 });
    // Given up: the default layout's source; given up on the default: none.
    await call("overlayLayouts.setScenes", { layout: made.id, scenes: [ref("BRB")] });
    expect([given()["Live Scene"], holding("Live Scene")]).toEqual([MAIN_LAYOUT, ["ShowSteward Overlay: Main"]]);
    await call("overlayLayouts.setScenes", { layout: MAIN_LAYOUT, scenes: [ref("Live Scene")] });
    expect([given()["Starting Soon"], holding("Starting Soon")]).toEqual([null, []]);
  });

  it("remembers a source taken out in OBS at once after it was put in, when the check of the sources comes out as it was before both", async () => {
    const { ref, given, layouts, fake, holding, settle, time } = await setup();
    let done = false;
    const answer = Promise.resolve(layouts.handlers["overlayLayouts.setScenes"]({ layout: MAIN_LAYOUT, scenes: [ref("BRB")] })).finally(() => (done = true));
    for (let i = 0; i < 200 && !done; i++) await time.advance(1);
    await answer;
    expect([given().BRB, holding("BRB")]).toEqual([MAIN_LAYOUT, ["ShowSteward Overlay: Main"]]);
    fake.removeSceneItem("BRB", "ShowSteward Overlay: Main");
    await settle();
    expect(layouts.state().scenes.find((s) => s.name === "BRB")!.hasOverlay).toBe(false);
    expect(layouts.state().layouts.find((l) => l.id === MAIN_LAYOUT)!.obs!.takenOut).toMatchObject([{ name: "BRB" }]);
  });

  it("counts a source added by hand as the scene's layout, remembers one taken out, and puts right one thing at a time", async () => {
    const { call, ref, given, layouts, addByHand, fake, settle, holding, input, reread } = await setup();
    const breaks = (await call("overlayLayouts.create", { name: "Breaks", start: { kind: "empty" }, scenes: [] })).id;
    addByHand("Starting Soon", "My overlay", `${PAGE}2`);
    await reread();
    expect(given()["Starting Soon"]).toBe(breaks);
    const row = () => layouts.state().layouts.find((l) => l.id === breaks)!.obs!;
    expect(row().scenes).toMatchObject([{ name: "Starting Soon", how: "hand", hidden: false }]);
    expect(row().source).toBe("My overlay"); // known by its address

    // Two layouts in one scene: the scene's own plays the alerts, and the warning goes once Keep both is pressed.
    await call("overlayLayouts.setScenes", { layout: MAIN_LAYOUT, scenes: [ref("BRB")] });
    addByHand("BRB", "Extra", `${PAGE}2`);
    await reread();
    const brb = () => layouts.state().scenes.find((s) => s.name === "BRB")!;
    expect([brb().layout, brb().holds, brb().bothKept]).toEqual([MAIN_LAYOUT, [MAIN_LAYOUT, breaks], false]);
    await call("overlayLayouts.fix", { layout: breaks, scene: ref("BRB"), fix: "keep-both" });
    expect(brb().bothKept).toBe(true);
    await call("overlayLayouts.fix", { layout: breaks, scene: ref("BRB"), fix: "take-out" });
    expect(holding("BRB")).toEqual(["ShowSteward Overlay: Main"]);

    // Taken out in OBS: remembered with when, until put back or left out.
    fake.removeSceneItem("BRB", "ShowSteward Overlay: Main");
    await settle();
    const main = () => layouts.state().layouts.find((l) => l.id === MAIN_LAYOUT)!.obs!;
    expect(main().takenOut).toMatchObject([{ name: "BRB" }]);
    await call("overlayLayouts.fix", { layout: MAIN_LAYOUT, scene: ref("BRB"), fix: "put-back" });
    expect([holding("BRB"), main().takenOut]).toEqual([["ShowSteward Overlay: Main"], []]);
    fake.removeSceneItem("BRB", "ShowSteward Overlay: Main");
    await settle();
    await call("overlayLayouts.fix", { layout: MAIN_LAYOUT, scene: ref("BRB"), fix: "leave-out" });
    expect([given().BRB, brb().leftOut, main().takenOut]).toEqual([null, true, []]);

    // Hidden, and muted: Show it and Unmute it change only that.
    fake.setItemShown("Starting Soon", "My overlay", false);
    fake.setMuted("My overlay", true);
    await settle();
    expect([row().scenes[0]?.hidden, row().muted]).toEqual([true, true]);
    await call("overlayLayouts.fix", { layout: breaks, scene: ref("Starting Soon"), fix: "show" });
    await call("overlayLayouts.fix", { layout: breaks, scene: null, fix: "unmute" });
    expect([row().scenes[0]?.hidden, row().muted]).toEqual([false, false]);
    await call("overlayLayouts.fix", { layout: breaks, scene: null, fix: "reload" });
    expect(input("My overlay").pressed).toEqual(["refreshnocache"]);
  });

  it("keeps a scene's new layout, whenever it is chosen while OBS is asked what it holds", async () => {
    let asked = 0;
    // At the first thing OBS is asked, then at the second, until there are no more.
    for (let nth = 1; asked >= nth - 1; nth++) {
      const { call, ref, given, holding, layouts, fake, settle } = await setup();
      const brb = ref("BRB");
      await call("overlayLayouts.create", { name: "Breaks", start: { kind: "empty" }, scenes: [{ sceneUuid: brb.uuid }] });
      const requests = fake.requests;
      const { push } = requests;
      asked = 0;
      requests.push = (...types) => {
        if (++asked === nth) void layouts.handlers["overlayLayouts.setSceneLayout"]({ scene: brb, layout: MAIN_LAYOUT });
        return push.apply(requests, types);
      };
      // Something in OBS that has what it holds read again.
      fake.setMuted("ShowSteward Overlay: Breaks", true);
      await settle();
      if (asked < nth) break;
      expect([given().BRB, holding("BRB")], `request ${nth}`).toEqual([MAIN_LAYOUT, ["ShowSteward Overlay: Main"]]);
      // What the streamer does in OBS counts again after it.
      fake.removeSceneItem("BRB", "ShowSteward Overlay: Main");
      await settle();
      expect(layouts.state().layouts.find((l) => l.id === MAIN_LAYOUT)!.obs!.takenOut, `request ${nth}`).toMatchObject([{ name: "BRB" }]);
    }
    expect(asked).toBeGreaterThan(5);
  });

  it("takes in what changed in OBS while a change here was being saved, when that couldn't be saved", async () => {
    const { call, ref, holding, layouts, fake, settle, settings } = await setup();
    await call("overlayLayouts.setScenes", { layout: MAIN_LAYOUT, scenes: [ref("BRB")] });
    const update = settings.update.bind(settings);
    let refuse = (): void => undefined;
    settings.update = ((area: { key?: string }, change: never) =>
      (area as unknown) === overlayLayoutArea
        ? new Promise<void>((_, reject) => (refuse = () => reject(new Error("The disk is full."))))
        : update(area as never, change)) as typeof settings.update;
    const saving = Promise.resolve(layouts.handlers["overlayLayouts.setSceneLayout"]({ scene: ref("Starting Soon"), layout: MAIN_LAYOUT }));
    const said = expect(saving).rejects.toThrow("The overlay layout could not be saved. Try again.");
    await settle();
    fake.removeSceneItem("BRB", "ShowSteward Overlay: Main");
    await settle();
    const takenOut = () => layouts.state().layouts.find((l) => l.id === MAIN_LAYOUT)!.obs!.takenOut;
    expect(takenOut()).toEqual([]);
    refuse();
    await said;
    settings.update = update;
    await settle();
    expect(takenOut()).toMatchObject([{ name: "BRB" }]);
    expect(holding("Starting Soon")).toEqual([]);
  });

  it("puts the overlay in each scene asked for, though OBS is read for another between saving that and doing it", async () => {
    const { ref, given, holding, layouts, settle } = await setup();
    const ensure = (name: string): Promise<unknown> => layouts.sources!.ensure({ scenes: [{ sceneUuid: ref(name).uuid }] });
    // Two windows at once: the first one's look at OBS comes when the second one's scene is saved and not there yet.
    expect(await Promise.all([ensure("BRB"), ensure("Starting Soon")])).toMatchObject([{ ok: true }, { ok: true }]);
    await settle();
    for (const name of ["BRB", "Starting Soon"]) expect([given()[name], holding(name)], name).toEqual([MAIN_LAYOUT, ["ShowSteward Overlay: Main"]]);
    expect(layouts.state().layouts.find((l) => l.id === MAIN_LAYOUT)!.obs!.takenOut).toEqual([]);
  });

  it("renames its source with it, unless the streamer named it; deleting it swaps its scenes to the default's, and Undo brings it back", async () => {
    const { call, ref, holding, browsers, fake, settle, given, scene } = await setup();
    const { id } = await call("overlayLayouts.create", { name: "Breaks", start: { kind: "empty" }, scenes: [{ sceneUuid: ref("BRB").uuid }] });
    const renamed = await call("overlayLayouts.rename", { layout: id, name: "Coffee break" });
    expect([renamed.problem, holding("BRB")]).toEqual([null, ["ShowSteward Overlay: Coffee break"]]);
    fake.renameInput("ShowSteward Overlay: Coffee break", "My break screen");
    await settle();
    await call("overlayLayouts.rename", { layout: id, name: "Breaks" });
    expect(holding("BRB")).toEqual(["My break screen"]);

    scene("BRB").items[0]!.transform = { positionX: 30, alignment: 5 };
    const gone = await call("overlayLayouts.remove", { layout: id });
    expect([gone.later, gone.problem, given().BRB]).toEqual([false, null, MAIN_LAYOUT]);
    expect([holding("BRB"), browsers()]).toEqual([["ShowSteward Overlay: Main"], ["ShowSteward Overlay: Main"]]);
    expect(scene("BRB").items[0]?.transform).toMatchObject({ positionX: 30 });
    await call("overlayLayouts.restore", { removed: gone.removed });
    expect([given().BRB, holding("BRB")]).toEqual([id, ["ShowSteward Overlay: Breaks"]]);
  });

  it("brings OBS in step with a change made elsewhere: each changed scene gets its layout's source or none, and a layout gone takes its source with it", async () => {
    const { call, ref, holding, browsers, given, layouts } = await setup();
    const { id } = await call("overlayLayouts.create", { name: "Gameplay", start: { kind: "empty" }, scenes: [{ sceneUuid: ref("BRB").uuid }] });
    await call("overlayLayouts.setScenes", { layout: MAIN_LAYOUT, scenes: [ref("Live Scene")] });
    expect([holding("BRB"), holding("Live Scene")]).toEqual([["ShowSteward Overlay: Gameplay"], ["ShowSteward Overlay: Main"]]);
    // As the V1 import's take-out: its layout goes, and the scene it had goes back to none.
    const { problem, later } = await layouts.editScenes((saved) => ({
      ...saved,
      layouts: saved.layouts.filter((l) => l.id !== id),
      scenes: saved.scenes.filter((s) => s.layout !== id),
    }));
    expect([problem, later, given().BRB ?? null, holding("BRB"), holding("Live Scene")]).toEqual([null, false, null, [], ["ShowSteward Overlay: Main"]]);
    expect(browsers()).toEqual(["ShowSteward Overlay: Main"]);
  });

  it("waits for OBS: scenes chosen and a layout deleted while it was closed are done when it connects, and the deleted address shows the default meanwhile", async () => {
    const fs = createMemoryFileSystem();
    const first = await setup({ fs });
    const breaks = (await first.call("overlayLayouts.create", { name: "Breaks", start: { kind: "empty" }, scenes: [{ sceneUuid: first.ref("BRB").uuid }] })).id;
    await first.settings.flush();
    const { call, connect, holding, given, pages, layouts, fake } = await setup({ fs, connect: false });
    // The same PC: the scenes were seen before, and OBS has what the first run left in it.
    fake.scenes.splice(0, fake.scenes.length, ...first.fake.scenes);
    fake.inputs.splice(0, fake.inputs.length, ...first.fake.inputs);
    const chosen = await call("overlayLayouts.setScenes", { layout: MAIN_LAYOUT, scenes: [first.ref("Live Scene")] });
    expect([chosen.added, chosen.later]).toEqual([[], ["Live Scene"]]);
    const gone = await call("overlayLayouts.remove", { layout: breaks });
    expect(gone.later).toBe(true);
    expect((pages.get("layout-2") as { layout: { id: string } }).layout.id).toBe(MAIN_LAYOUT);
    expect(layouts.state().obsOpen).toBe(false);
    await connect();
    expect([holding("Live Scene"), holding("BRB"), given().BRB]).toEqual([["ShowSteward Overlay: Main"], ["ShowSteward Overlay: Main"], MAIN_LAYOUT]);
    expect(fake.inputs.filter((i) => i.kind === "browser_source").map((i) => i.name)).toEqual(["ShowSteward Overlay: Main"]);
  });

  it("plays alerts only on the layout of the scene on air, and nowhere when it has no overlay", async () => {
    const { call, ref, goTo, overlay } = await setup();
    const { id } = await call("overlayLayouts.create", { name: "Breaks", start: { kind: "alerts" }, scenes: [{ sceneUuid: ref("BRB").uuid }] });
    await call("overlayLayouts.setScenes", { layout: MAIN_LAYOUT, scenes: [ref("Live Scene")] });
    const alert = { id: "a", type: ANIMATION_FEED_EVENTS.play, timestamp: 0, source: "overlay", payload: {} } as const;
    const chat = { ...alert, type: "chat.message" };
    await goTo("BRB");
    expect([overlay.onAirLayout(), overlay.routeOf(alert), overlay.routeOf(chat)]).toEqual([id, ["layout-2"], ["overlay", "layout-1", "layout-2"]]);
    await goTo("Live Scene");
    expect(overlay.routeOf(alert)).toEqual(["layout-1"]);
    await goTo("Starting Soon");
    expect([overlay.onAirLayout(), overlay.routeOf(alert), overlay.cannotShow("alerts")]).toEqual([null, [], 'Not shown: "Starting Soon" has no overlay']);
  });

  it("keeps every layout source's volume slider in step", async () => {
    const { call, ref, obs, input, settle } = await setup();
    await call("overlayLayouts.create", { name: "Breaks", start: { kind: "empty" }, scenes: [{ sceneUuid: ref("BRB").uuid }] });
    await call("overlayLayouts.setScenes", { layout: MAIN_LAYOUT, scenes: [ref("Live Scene")] });
    await obs.call("SetInputVolume", { inputName: "ShowSteward Overlay: Main", inputVolumeMul: 0.5 });
    await settle();
    expect(input("ShowSteward Overlay: Breaks").volumeMul).toBe(0.5);
    const { id } = await call("overlayLayouts.create", { name: "Ending", start: { kind: "empty" }, scenes: [{ sceneUuid: ref("Starting Soon").uuid }] });
    expect([id.length > 0, input("ShowSteward Overlay: Ending").volumeMul]).toEqual([true, 0.5]); // a new one starts where the others are
  });
});

describe("the one-time swap (S-O22)", () => {
  const withOld = async (connect = true) => {
    const h = await setup({ connect: false, saved: { ...FORMER_OVERLAY_SETTINGS } });
    h.addByHand("Live Scene", "ShowSteward Overlay", PAGE);
    h.addByHand("BRB", "ShowSteward Overlay", PAGE);
    h.addByHand("Starting Soon", "Alerts box", PAGE);
    const old = h.input("ShowSteward Overlay");
    old.volumeMul = 0.25;
    old.filters = [{ name: "Colour", kind: "color_filter_v2", enabled: false, settings: { opacity: 0.5 } }];
    if (connect) await h.connect();
    return h;
  };

  it("lists each scene with what it has and what it will show, and keeps the old address on Not now", async () => {
    const { layouts, call, pages, goTo, overlay } = await withOld();
    const swap = layouts.state().swap!;
    expect([layouts.state().perLayout, swap.seen, swap.views]).toEqual([false, false, false]);
    expect(swap.rows.map((r) => [r.name, r.has, r.names, r.layout, r.byDefault, r.first])).toEqual([
      ["Starting Soon", "own", ["Alerts box"], MAIN_LAYOUT, true, false],
      ["Live Scene", "shared", [], MAIN_LAYOUT, true, true],
      ["BRB", "shared", [], MAIN_LAYOUT, true, false],
    ]);
    const later = await call("overlayLayouts.laterSwap", {});
    expect([later.state.swap?.seen, later.state.swap?.lineHidden]).toEqual([true, false]);
    expect((await call("overlayLayouts.hideSwapLine", {})).state.swap?.lineHidden).toBe(true);
    // The old address follows the scene, as before; alerts still reach it.
    await goTo("BRB");
    expect(pages.has("overlay")).toBe(true);
    expect(overlay.routeOf({ id: "a", type: ANIMATION_FEED_EVENTS.play, timestamp: 0, source: "overlay", payload: {} })).toContain("overlay");
  });

  it("swaps each scene's old source for its layout's in place, with its volume and filters, and points the streamer's own at it", async () => {
    const { call, holding, browsers, input, layouts, scene } = await withOld();
    const done = await call("overlayLayouts.swapSources", {});
    expect([done.waiting, done.removedShared, done.removedViews, done.failed, done.problem]).toEqual([false, true, 0, [], null]);
    expect(done.layouts).toEqual([
      { layout: MAIN_LAYOUT, source: "ShowSteward Overlay: Main", scenes: ["Live Scene", "BRB"], own: [{ name: "Alerts box", scene: "Starting Soon" }] },
    ]);
    expect(layouts.state().layouts[0]?.obs?.scenes.map((s) => [s.name, s.how])).toEqual([
      ["Starting Soon", "hand"],
      ["Live Scene", "placed"],
      ["BRB", "placed"],
    ]);
    expect(browsers()).toEqual(["Alerts box", "ShowSteward Overlay: Main"]);
    expect([holding("Live Scene"), holding("BRB"), holding("Starting Soon")]).toEqual([
      ["ShowSteward Overlay: Main"],
      ["ShowSteward Overlay: Main"],
      ["Alerts box"],
    ]);
    expect(scene("BRB").items[0]?.transform).toMatchObject({ positionX: 7, scaleX: 0.5 });
    expect(input("Alerts box").settings?.url).toBe(`${PAGE}1`);
    const main = input("ShowSteward Overlay: Main");
    expect([main.volumeMul, main.filters]).toEqual([0.25, [{ name: "Colour", kind: "color_filter_v2", enabled: false, settings: { opacity: 0.5 } }]]);
    expect([layouts.state().perLayout, layouts.state().swap]).toEqual([true, null]);
  });

  it("waits for OBS when it is closed, and moves on by itself when OBS has no old source", async () => {
    const waiting = await withOld(false);
    // Before OBS is read there is nothing known to swap, so nothing to ask.
    expect([waiting.layouts.state().perLayout, waiting.layouts.state().swap]).toEqual([false, null]);
    expect((await waiting.call("overlayLayouts.swapSources", {})).waiting).toBe(true);
    expect(waiting.layouts.state().swap).toMatchObject({ waiting: true, rows: [] });
    await waiting.connect();
    expect([waiting.layouts.state().perLayout, waiting.holding("BRB")]).toEqual([true, ["ShowSteward Overlay: Main"]]);

    const fresh = await setup({ connect: false, saved: { ...FORMER_OVERLAY_SETTINGS, scenes: [] } });
    fresh.overlay.saved();
    await fresh.connect();
    expect([fresh.layouts.state().perLayout, fresh.layouts.state().swap, fresh.browsers()]).toEqual([true, null, []]);
  });

  it("turns views from before layouts into layouts, and swaps their sources for the layouts' own", async () => {
    const stage = {
      id: "alert-animations",
      type: "animation-stage",
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
      layer: 10,
      visible: true,
      props: { lane: "alerts" },
    };
    const chat = { id: "chat", type: "chat", x: 48, y: 486, width: 900, height: 540, layer: 5, visible: true, props: {} };
    const goal = { id: "g", type: "goal", x: 1300, y: 54, width: 560, height: 120, layer: 6, visible: true, props: { label: "Goal", target: 100 } };
    const before = {
      layout: {
        canvas: { width: 1920, height: 1080 },
        widgets: [stage, chat, goal],
        views: { alerts: { widgets: ["alert-animations"] }, chat: { widgets: ["chat"] }, goals: { widgets: ["g"] } },
      },
      audio: { master: 1, buses: {}, ducks: [] },
    };
    const h = await setup({ connect: false, before });
    h.addByHand("BRB", "ShowSteward: Chat", `${PAGE}?view=chat`);
    h.addByHand("BRB", "ShowSteward: Goals", `${PAGE}?view=goals`);
    h.addByHand("Live Scene", "ShowSteward Overlay", PAGE);
    await h.connect();
    const state = h.layouts.state();
    const joined = state.layouts.find((l) => l.name === "Chat and Goals")!.id;
    expect(state.swap).toMatchObject({ views: true, viewSources: 2 });
    expect(state.swap?.rows.find((r) => r.name === "BRB")).toMatchObject({ has: "views", names: ["Chat", "Goals"], layout: joined, joined: true, first: true });
    const done = await h.call("overlayLayouts.swapSources", {});
    expect([done.removedShared, done.removedViews]).toEqual([true, 2]);
    expect(h.holding("BRB")).toEqual(["ShowSteward Overlay: Chat and Goals"]);
    expect(h.browsers().sort()).toEqual(["ShowSteward Overlay: Chat and Goals", "ShowSteward Overlay: Main"]);
  });
});

describe("layout sources in OBS, after the fifth review (LAY5)", () => {
  const PLAY = { id: "a", type: ANIMATION_FEED_EVENTS.play, timestamp: 0, source: "overlay", payload: {} } as const;

  it("moves a layout from its only scene to another without OBS deleting its source on the way (LAY5-2)", async () => {
    const { call, ref, holding, input, layouts, settle } = await setup();
    const { id } = await call("overlayLayouts.create", { name: "Breaks", start: { kind: "empty" }, scenes: [{ sceneUuid: ref("Starting Soon").uuid }] });
    await call("overlayLayouts.setScenes", { layout: MAIN_LAYOUT, scenes: [ref("Live Scene")] });
    const breaks = input("ShowSteward Overlay: Breaks");
    breaks.volumeMul = 0.4;
    breaks.filters = [{ name: "Colour", kind: "color_filter_v2", enabled: true }];
    // Starting Soon comes before BRB in OBS's list: its change took Breaks' only item out before BRB's add.
    const moved = await call("overlayLayouts.setScenes", { layout: id, scenes: [ref("BRB")] });
    await settle();
    expect([moved.problem, holding("BRB"), holding("Starting Soon")]).toEqual([null, ["ShowSteward Overlay: Breaks"], ["ShowSteward Overlay: Main"]]);
    // The same source, with its volume and filters.
    expect(input("ShowSteward Overlay: Breaks")).toMatchObject({ uuid: breaks.uuid, volumeMul: 0.4, filters: [{ name: "Colour" }] });
    expect(layouts.state().layouts.find((l) => l.id === id)?.obs?.takenOut).toEqual([]);
  });

  it("follows a fader drag once, and does not chase its own changes (LAY5-1)", async () => {
    const { call, ref, obs, input, settle, fake, time } = await setup();
    await call("overlayLayouts.create", { name: "Breaks", start: { kind: "empty" }, scenes: [{ sceneUuid: ref("BRB").uuid }] });
    await call("overlayLayouts.create", { name: "Ending", start: { kind: "empty" }, scenes: [{ sceneUuid: ref("Starting Soon").uuid }] });
    await call("overlayLayouts.setScenes", { layout: MAIN_LAYOUT, scenes: [ref("Live Scene")] });
    const before = fake.requests.filter((r) => r === "SetInputVolume").length;
    // Three quick moves of one fader, as OBS sends a drag, without waiting for each.
    const moves = [0.9, 0.8, 0.7].map((v) => obs.call("SetInputVolume", { inputName: "ShowSteward Overlay: Main", inputVolumeMul: v }));
    await Promise.all(moves);
    await settle();
    await time.advance(10_000);
    const sent = fake.requests.filter((r) => r === "SetInputVolume").length - before;
    expect(["Main", "Breaks", "Ending"].map((n) => input(`ShowSteward Overlay: ${n}`).volumeMul)).toEqual([0.7, 0.7, 0.7]);
    // The three moves, and at most one change of each of the two others for each move.
    expect(sent).toBeLessThanOrEqual(3 + 2 * 3);
    await time.advance(10_000);
    expect(fake.requests.filter((r) => r === "SetInputVolume").length - before).toBe(sent);
  });

  it("points the streamer's own source at the scene's new layout instead of deleting it, and leaves it on Remove from OBS (LAY5-3)", async () => {
    const { call, ref, addByHand, reread, given, holding, input, layouts, browsers } = await setup();
    const breaks = (await call("overlayLayouts.create", { name: "Breaks", start: { kind: "empty" }, scenes: [] })).id;
    addByHand("BRB", "My overlay", `${PAGE}2`);
    await reread();
    expect(given().BRB).toBe(breaks);
    const moved = await call("overlayLayouts.setSceneLayout", { scene: ref("BRB"), layout: MAIN_LAYOUT });
    expect([moved.problem, holding("BRB"), input("My overlay").settings?.url]).toEqual([null, ["My overlay"], `${PAGE}1`]);
    expect(given().BRB).toBe(MAIN_LAYOUT);
    // Taken off every layout: taking it out would delete it, so it stays, and the answer says why.
    const none = await call("overlayLayouts.setSceneLayout", { scene: ref("BRB"), layout: null });
    expect(none.problem).toContain('"My overlay" is a source you made in OBS');
    expect(browsers()).toContain("My overlay");
    await call("overlayLayouts.setScenes", { layout: MAIN_LAYOUT, scenes: [ref("Live Scene")] });
    expect((await layouts.sources!.remove()).ok).toBe(true);
    expect(browsers()).toEqual(["My overlay"]);
  });

  it("puts a scene's new layout over the same part of the screen when the old one was in a group, and hides that one there (LAY5-7)", async () => {
    const { call, ref, fake, scene, settle, layouts, reread } = await setup();
    await call("overlayLayouts.create", { name: "Breaks", start: { kind: "empty" }, scenes: [{ sceneUuid: ref("BRB").uuid }] });
    const brb = scene("BRB");
    const item = brb.items.find((i) => i.sourceName === "ShowSteward Overlay: Breaks")!;
    // The streamer has put it in a group, top-left at 100,50, at half size.
    brb.items = brb.items.filter((i) => i !== item);
    fake.groups.push({
      name: "Overlay group",
      uuid: "group-1",
      items: [{ ...item, sceneItemId: 1, transform: { positionX: 0, positionY: 0, alignment: 5, scaleX: 1, scaleY: 1, width: 1920, height: 1080 } }],
    });
    brb.items.push({
      sceneItemId: 77,
      sourceName: "Overlay group",
      sourceUuid: "group-1",
      enabled: true,
      transform: { positionX: 100, positionY: 50, alignment: 5, scaleX: 0.5, scaleY: 0.5, width: 960, height: 540 },
    });
    await reread();
    const moved = await call("overlayLayouts.setSceneLayout", { scene: ref("BRB"), layout: MAIN_LAYOUT });
    await settle();
    expect(moved.problem).toBeNull();
    const main = brb.items.find((i) => i.sourceName === "ShowSteward Overlay: Main")!;
    expect(main.transform).toMatchObject({ positionX: 100, positionY: 50, alignment: 5, scaleX: 0.5, scaleY: 0.5 });
    expect(brb.items.indexOf(main)).toBe(brb.items.findIndex((i) => i.sourceUuid === "group-1") + 1); // just above the group
    expect(fake.groups[0]!.items[0]).toMatchObject({ sourceName: "ShowSteward Overlay: Breaks", enabled: false });
    expect(layouts.state().scenes.find((s) => s.name === "BRB")?.holds).toEqual([MAIN_LAYOUT]);
  });

  it("waits and tries again when OBS refuses a scene, rather than calling it taken out in OBS (LAY5-6)", async () => {
    const { call, ref, fake, time, settle, holding, layouts, settings } = await setup();
    fake.refuseNotReady(true);
    const made = await call("overlayLayouts.create", { name: "Breaks", start: { kind: "empty" }, scenes: [{ sceneUuid: ref("BRB").uuid }] });
    expect(made.problem).not.toBeNull();
    expect(layouts.state().layouts.find((l) => l.id === made.id)?.obs?.takenOut ?? []).toEqual([]);
    expect(settings.get(overlayScenesArea).pending.map((p) => p.name)).toEqual(["BRB"]);
    fake.refuseNotReady(false);
    await time.advance(31_000);
    await settle();
    expect(holding("BRB")).toEqual(["ShowSteward Overlay: Breaks"]);
    expect(settings.get(overlayScenesArea).pending).toEqual([]);
  });

  it("holds the scene on air through a short loss of OBS's connection, and lets it go after a while (LAY5-5)", async () => {
    const { call, ref, scene, reread, goTo, overlay, fake, time, settle, obs } = await setup();
    const { id } = await call("overlayLayouts.create", { name: "Breaks", start: { kind: "alerts" }, scenes: [{ sceneUuid: ref("BRB").uuid }] });
    // Starting Soon has no layout of its own; it shows Breaks through BRB nested in it.
    scene("Starting Soon").items.push({ sceneItemId: 900, sourceName: "BRB", sourceUuid: scene("BRB").uuid, enabled: true });
    await reread();
    await goTo("Starting Soon");
    expect(overlay.onAirLayout()).toBe(id);
    // The connection drops and OBS can't be reached for a while, though it is still running (no ExitStarted).
    fake.drop();
    fake.running = false;
    await time.advance(5_000);
    expect([obs.state().status === "connected", overlay.onAirLayout(), overlay.routeOf(PLAY)]).toEqual([false, id, ["layout-2"]]);
    fake.launch();
    for (let i = 0; i < 30 && obs.state().status !== "connected"; i++) await time.advance(1_000);
    expect(obs.state().status).toBe("connected");
    expect(overlay.onAirLayout()).toBe(id);
    await settle();
    expect(overlay.onAirLayout()).toBe(id);
    // Gone for longer (dropped, and it never comes back): OBS isn't showing anything, so nothing is held.
    fake.drop();
    fake.running = false;
    await time.advance(25_000);
    expect(overlay.onAirLayout()).not.toBe(id);
  });

  it("lets the scene on air go at once when OBS says it is closing: it shows nothing, so nothing is held", async () => {
    const { call, ref, scene, reread, goTo, overlay, fake, time, obs } = await setup();
    const { id } = await call("overlayLayouts.create", { name: "Breaks", start: { kind: "alerts" }, scenes: [{ sceneUuid: ref("BRB").uuid }] });
    scene("Starting Soon").items.push({ sceneItemId: 900, sourceName: "BRB", sourceUuid: scene("BRB").uuid, enabled: true });
    await reread();
    await goTo("Starting Soon");
    expect(overlay.onAirLayout()).toBe(id);
    fake.quit();
    await time.advance(1_000);
    expect(obs.state().status).not.toBe("connected");
    expect(overlay.onAirLayout()).not.toBe(id);
  });

  it("keeps the swap for each OBS scene collection: one still on the old source is offered it, and alerts reach the old source there (LAY5-4)", async () => {
    const h = await setup({ connect: false, saved: { ...FORMER_OVERLAY_SETTINGS } });
    h.addByHand("Live Scene", "ShowSteward Overlay", PAGE);
    await h.connect();
    await h.call("overlayLayouts.swapSources", {});
    expect(h.layouts.state().perLayout).toBe(true);
    const mainScenes = [...h.fake.scenes];
    // Another collection, still with the old single source.
    h.fake.startCollectionChange();
    await h.time.advance(1_000);
    const intro = makeScene("Intro");
    h.fake.endCollectionChange("Charity", [intro]);
    h.addByHand("Intro", "ShowSteward Overlay", PAGE);
    await h.settle();
    await h.reread();
    expect(h.layouts.state().perLayout).toBe(false);
    expect(h.layouts.state().swap?.rows.map((r) => [r.name, r.has])).toEqual([["Intro", "shared"]]);
    expect(h.overlay.routeOf(PLAY)).toContain("overlay");
    // Back to the first: each layout has its own source there still.
    h.fake.startCollectionChange();
    await h.time.advance(1_000);
    h.fake.endCollectionChange("Main", mainScenes);
    await h.settle();
    await h.reread();
    expect([h.layouts.state().perLayout, h.layouts.state().swap]).toEqual([true, null]);
    h.fake.startCollectionChange();
    await h.time.advance(1_000);
    h.fake.endCollectionChange("Charity", [intro]);
    await h.settle();
    await h.reread();
    expect(h.layouts.state().perLayout).toBe(false);
  });

  /** The overlay of another profile (S-02): Main on Live Scene, Breaks on BRB, with numbers of its own. */
  const otherProfile = (live: string, brb: string) => ({
    ...OWN,
    layouts: [
      { ...OWN.layouts[0]!, id: "main", name: "Main", number: 11 },
      { ...OWN.layouts[0]!, id: "talk", name: "Talk", number: 12 },
    ],
    nextNumber: 13,
    scenes: [
      { uuid: live, name: "Live Scene", layout: "talk" },
      { uuid: brb, name: "BRB", layout: "main" },
    ],
  });

  for (const closed of [false, true])
    it(`another profile's overlay gets its layouts' sources into its scenes ${closed ? "when OBS next opens" : "at once"}, and keeps its layout for each scene`, async () => {
      const h = await setup();
      const breaks = (await h.call("overlayLayouts.create", { name: "Breaks", start: { kind: "alerts" }, scenes: [{ sceneUuid: h.ref("BRB").uuid }] })).id;
      await h.call("overlayLayouts.setScenes", { layout: MAIN_LAYOUT, scenes: [h.ref("Live Scene"), h.ref("Starting Soon")] });
      expect(h.given()).toMatchObject({ "Live Scene": MAIN_LAYOUT, BRB: breaks, "Starting Soon": MAIN_LAYOUT });
      const next = otherProfile(h.ref("Live Scene").uuid, h.ref("BRB").uuid);

      if (closed) {
        h.fake.quit();
        await h.time.advance(1_000);
      }
      await h.settings.replaceAreas({ "overlay-layout": { schemaVersion: 4, data: next } }, { reason: "pre-switch" });
      await h.settle();
      if (closed) {
        expect(h.settings.get(overlayScenesArea).behind).toBe(true);
        h.fake.launch();
        for (let i = 0; i < 30 && h.obs.state().status !== "connected"; i++) await h.time.advance(1_000);
        await h.settle();
      }

      expect(h.given()).toMatchObject({ "Live Scene": "talk", BRB: "main" });
      const shows = (name: string) => h.holding(name).map((source) => h.input(source).settings?.url);
      expect([shows("Live Scene"), shows("BRB")]).toEqual([[`${PAGE}12`], [`${PAGE}11`]]);
      // One this profile was never told about showed an overlay: the default layout, not a source that is nothing here.
      expect([h.given()["Starting Soon"], shows("Starting Soon")]).toEqual(["main", [`${PAGE}11`]]);
      expect(h.settings.get(overlayScenesArea)).toMatchObject({ behind: false, pending: [], takenOut: [] });
      await h.goTo("BRB");
      expect(h.overlay.onAirLayout()).toBe("main");
      // From then on what OBS holds counts again.
      h.fake.removeSceneItem("BRB", h.holding("BRB")[0]!);
      await h.settle();
      expect(h.settings.get(overlayScenesArea).takenOut).toMatchObject([{ uuid: h.ref("BRB").uuid, layout: "main" }]);
    });
});
