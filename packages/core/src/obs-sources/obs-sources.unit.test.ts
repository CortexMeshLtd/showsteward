import { describe, expect, it } from "vitest";
import type { ObsSourceCheck } from "@showsteward/protocol";
import { createObs, obsArea } from "../obs/index.js";
import { createFakeObs, createFakeTime } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import {
  createObsSources,
  createOverlayOnAirCheck,
  createPageWatch,
  createSourceKeeper,
  createViewSources,
  oldAddress,
  obsSourcesArea,
  OVERLAY_SOURCE_NAME,
  settingsSourceMemory,
  webSocketServerGuide,
} from "./index.js";

const WRITES = /^(Create|Set|Remove)/;

/** A real OBS module talking to the in-memory fake OBS, on fake time. Nothing touches the network or disk. */
async function setup() {
  const time = createFakeTime();
  const fake = createFakeObs();
  const settings = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas: [obsArea], fs: createMemoryFileSystem() });
  await settings.open();
  const obs = createObs({
    settings,
    secrets: createMemorySecretStore(),
    clock: time.clock,
    logger: silentLogger,
    registerSecret: () => undefined,
    socket: fake.socket,
    configFiles: { readText: () => Promise.resolve(null), listDir: () => Promise.resolve([]) },
    locations: { platform: "win32", home: "C:\\Users\\streamer" },
    processProbe: null,
    schedule: time.schedule,
  });
  await obs.start();
  await time.settle();
  const page = { url: "http://127.0.0.1:7420/overlay/" as string | null };
  const sources = createObsSources({ obs, overlayUrl: () => page.url, logger: silentLogger });
  const scene = (name: string) => fake.scenes.find((s) => s.name === name)!;
  const ours = () => fake.inputs.find((i) => i.kind === "browser_source");
  /** Request types sent while `run` ran. */
  const during = async <T>(run: () => Promise<T>): Promise<{ value: T; sent: string[] }> => {
    const from = fake.requests.length;
    const value = await run();
    return { value, sent: fake.requests.slice(from) };
  };
  return { time, fake, obs, page, sources, scene, ours, during };
}

describe("the ShowSteward overlay source", () => {
  it("is planned without changing OBS, then created on top, stretched and locked in the chosen scenes only, and a second ensure changes nothing", async () => {
    const { fake, sources, scene, ours, during } = await setup();
    const before = JSON.stringify(scene("Starting Soon"));
    const liveItems = scene("Live Scene").items.map((i) => ({ ...i }));

    const planned = await during(() => sources.plan());
    expect(planned.sent.filter((r) => WRITES.test(r))).toEqual([]);
    expect(planned.value).toMatchObject({ ok: true, canvas: { width: 1920, height: 1080 }, source: { status: "missing" } });
    expect(planned.value.scenes.map((s) => [s.sceneName, s.contains])).toEqual([
      ["Starting Soon", false],
      ["Live Scene", false],
      ["BRB", false],
    ]);

    const first = await sources.ensure({ scenes: [{ sceneName: "Live Scene" }, { sceneUuid: scene("BRB").uuid }, { sceneName: "Live Scene" }] });
    expect(first).toMatchObject({ ok: true, error: null, changed: true, source: { outcome: "created", name: OVERLAY_SOURCE_NAME } });
    expect(first.scenes.map((s) => [s.sceneName, s.outcome, s.message])).toEqual([
      ["Live Scene", "added", null],
      ["BRB", "added", null],
    ]);
    expect(ours()?.settings).toEqual({
      url: "http://127.0.0.1:7420/overlay/",
      width: 1920,
      height: 1080,
      shutdown: false,
      restart_when_active: false,
      reroute_audio: true,
    });
    for (const name of ["Live Scene", "BRB"]) {
      const top = scene(name).items.at(-1)!;
      expect(top).toMatchObject({
        sourceUuid: ours()!.uuid,
        locked: true,
        transform: { positionX: 0, positionY: 0, boundsType: "OBS_BOUNDS_STRETCH", boundsWidth: 1920, boundsHeight: 1080 },
      });
    }
    // The streamer's own sources and the unchosen scene are as they were.
    expect(scene("Live Scene").items.slice(0, 3)).toEqual(liveItems);
    expect(JSON.stringify(scene("Starting Soon"))).toBe(before);
    expect(fake.inputs.filter((i) => i.kind === "browser_source")).toHaveLength(1);

    const second = await during(() => sources.ensure({ scenes: [{ sceneName: "Live Scene" }, { sceneName: "BRB" }] }));
    expect(second.sent.filter((r) => WRITES.test(r))).toEqual([]);
    expect(second.value).toMatchObject({ ok: true, changed: false, source: { outcome: "unchanged" } });
    expect(second.value.scenes.map((s) => s.outcome)).toEqual(["already-there", "already-there"]);
    expect((await sources.plan()).scenes.map((s) => s.contains)).toEqual([false, true, true]);
  });

  it("is repaired when the overlay port or canvas size drifts, and found again after the streamer renames it", async () => {
    const { fake, page, sources, scene, ours } = await setup();
    await sources.ensure({ scenes: [{ sceneName: "Live Scene" }] });
    const source = ours()!;
    source.name = "My Alerts"; // renamed in OBS
    for (const item of scene("Live Scene").items) if (item.sourceUuid === source.uuid) item.sourceName = "My Alerts";
    page.url = "http://127.0.0.1:7421/overlay/";
    fake.canvas = { width: 2560, height: 1440 };

    const plan = await sources.plan();
    expect(plan.source).toMatchObject({ status: "needs-repair", name: "My Alerts", uuid: source.uuid });
    expect(plan.source?.changes).toEqual([
      "Point it at http://127.0.0.1:7421/overlay/ (it points at http://127.0.0.1:7420/overlay/).",
      "Make it 2560 × 1440 to match the OBS canvas (it is 1920 × 1080).",
    ]);

    const result = await sources.ensure({ scenes: [{ sceneName: "Live Scene" }, { sceneName: "Starting Soon" }] });
    expect(result).toMatchObject({ ok: true, changed: true, source: { outcome: "repaired", name: "My Alerts", uuid: source.uuid } });
    expect(result.scenes.map((s) => s.outcome)).toEqual(["already-there", "added"]);
    expect(source.settings).toMatchObject({ url: "http://127.0.0.1:7421/overlay/", width: 2560, height: 1440, reroute_audio: true });
    expect(fake.inputs.filter((i) => i.kind === "browser_source")).toHaveLength(1);
    expect((await sources.plan()).source?.status).toBe("ok");
  });

  it("never touches what is not its own, and explains each failure in plain words", async () => {
    const { time, fake, page, sources, scene, ours } = await setup();
    // Another program's text source has taken the name.
    fake.inputs.push({ name: OVERLAY_SOURCE_NAME, uuid: "someone-elses", kind: "text_gdiplus_v3", muted: false, active: true, settings: { text: "hi" } });
    expect((await sources.plan()).source?.status).toBe("name-taken");
    const blocked = await sources.ensure({ scenes: [{ sceneName: "BRB" }] });
    expect(blocked).toMatchObject({ ok: false, changed: false, source: { outcome: "not-created" }, scenes: [{ sceneName: "BRB", outcome: "skipped" }] });
    expect(blocked.source?.message).toMatch(/^OBS already has a source or scene called "ShowSteward Overlay" that is not ShowSteward's overlay/);
    expect(await sources.remove()).toMatchObject({ ok: true, outcome: "not-found" });
    expect(fake.inputs.find((i) => i.uuid === "someone-elses")).toBeDefined();
    fake.inputs = fake.inputs.filter((i) => i.uuid !== "someone-elses");

    // A renamed-away scene is reported; the other chosen scene still gets the source.
    const mixed = await sources.ensure({ scenes: [{ sceneName: "Gone" }, { sceneName: "BRB" }] });
    expect(mixed).toMatchObject({ ok: false, source: { outcome: "created" } });
    expect(mixed.scenes.map((s) => [s.sceneName, s.outcome])).toEqual([
      ["Gone", "scene-missing"],
      ["BRB", "added"],
    ]);
    expect(mixed.scenes[0]?.message).toBe('OBS has no scene called "Gone"; it may have been renamed or removed. Choose the scene again.');

    // Remove takes away ShowSteward's source and its items, nothing else.
    const others = fake.inputs.filter((i) => i !== ours()).map((i) => i.name);
    expect(await sources.remove()).toEqual({ ok: true, outcome: "removed", message: null });
    expect(fake.inputs.map((i) => i.name)).toEqual(others);
    expect(scene("BRB").items).toEqual([]);
    expect(await sources.ensure({ scenes: [] })).toMatchObject({ ok: false, error: "Choose at least one scene for the ShowSteward overlay." });

    page.url = null;
    expect((await sources.ensure({ scenes: [{ sceneName: "BRB" }] })).error).toMatch(/^The overlay server is not running/);
    page.url = "http://127.0.0.1:7420/overlay/";
    fake.quit();
    await time.settle();
    const closed = await sources.ensure({ scenes: [{ sceneName: "BRB" }] });
    expect(closed).toMatchObject({ ok: false, changed: false, scenes: [] });
    expect(closed.error).toMatch(/^ShowSteward could not set up the overlay in OBS\. /);
    expect((await sources.plan()).error).toMatch(/^ShowSteward could not read OBS\. /);
    expect((await sources.remove()).outcome).toBe("failed");
  });

  it("is still recognised after the streamer renames it and ShowSteward restarts", async () => {
    const { time, fake, obs, page, scene, ours } = await setup();
    const fs = createMemoryFileSystem();
    const run = async () => {
      const settings = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas: [obsSourcesArea], fs });
      await settings.open();
      return {
        settings,
        sources: createObsSources({ obs, overlayUrl: () => page.url, logger: silentLogger, memory: settingsSourceMemory(settings, silentLogger) }),
      };
    };
    const before = await run();
    await before.sources.ensure({ scenes: [{ sceneName: "Live Scene" }] });
    await before.settings.flush();
    ours()!.name = "My Alerts"; // renamed in OBS
    for (const item of scene("Live Scene").items) if (item.sourceUuid === ours()!.uuid) item.sourceName = "My Alerts";

    const after = await run();
    const result = await after.sources.ensure({ scenes: [{ sceneName: "Live Scene" }] });
    expect(result).toMatchObject({ ok: true, changed: false, source: { outcome: "unchanged", name: "My Alerts" } });
    expect(fake.inputs.filter((i) => i.kind === "browser_source")).toHaveLength(1);
  });

  it("is found by its address when ShowSteward has forgotten it, renamed or not, and reads the one source older versions remembered", async () => {
    const { fake, page, sources, ours, obs } = await setup();
    await sources.ensure({ scenes: [{ sceneName: "Live Scene" }] });
    ours()!.name = "My Alerts";
    // A new PC, or another scene collection was open last: nothing is remembered.
    const fresh = createObsSources({ obs, overlayUrl: () => page.url, logger: silentLogger });
    expect((await fresh.plan()).source).toMatchObject({ status: "ok", name: "My Alerts" });
    expect(fake.inputs.filter((i) => i.kind === "browser_source")).toHaveLength(1);

    expect(obsSourcesArea.parse({ overlaySourceUuid: "one", overlayScenes: ["scene"] })).toEqual({ overlaySourceUuids: ["one"], overlayScenes: ["scene"] });
    expect(obsSourcesArea.parse({ overlaySourceUuid: null })).toEqual({ overlaySourceUuids: [], overlayScenes: [] });
    const music = { overlaySourceUuids: [], overlayScenes: [], musicSourceUuids: ["m"], musicScenes: ["a", "b"] };
    expect(obsSourcesArea.parse(music)).toEqual(music);
    expect(obsSourcesArea.parse({ ...music, musicHeardIn: ["a"] })).toEqual({ ...music, musicHeardIn: ["a"] });
  });

  it("takes over a browser source with its name only when it shows ShowSteward's overlay page", async () => {
    const { fake, sources } = await setup();
    const theirs = {
      name: OVERLAY_SOURCE_NAME,
      uuid: "their-browser",
      kind: "browser_source",
      muted: false,
      active: true,
      settings: { url: "https://example.com/alerts", width: 800, height: 600 },
    };
    fake.inputs.push(theirs);
    expect((await sources.plan()).source?.status).toBe("name-taken");
    expect(await sources.ensure({ scenes: [{ sceneName: "BRB" }] })).toMatchObject({ changed: false, source: { outcome: "not-created" } });
    expect(await sources.remove()).toMatchObject({ outcome: "not-found" });
    expect(fake.inputs).toContain(theirs);
    expect(theirs.settings).toEqual({ url: "https://example.com/alerts", width: 800, height: 600 });

    // One ShowSteward made before, when the overlay server had another port: its own.
    theirs.settings = { url: "http://127.0.0.1:7999/overlay/", width: 1920, height: 1080 };
    expect(await sources.ensure({ scenes: [{ sceneName: "BRB" }] })).toMatchObject({ ok: true, source: { outcome: "repaired", uuid: "their-browser" } });
    expect(theirs.settings.url).toBe("http://127.0.0.1:7420/overlay/");
  });

  it("counts the overlay shown through a nested scene or a group as already there", async () => {
    const { fake, sources, scene, ours, during } = await setup();
    await sources.ensure({ scenes: [{ sceneName: "BRB" }] });
    const overlay = ours()!;
    // Live Scene shows BRB as a nested scene; Starting Soon shows a group holding the overlay.
    scene("Live Scene").items.push({ sceneItemId: 50, sourceName: "BRB", sourceUuid: scene("BRB").uuid, enabled: true });
    fake.groups.push({ name: "Alert Group", uuid: "group-1", items: [{ sceneItemId: 1, sourceName: overlay.name, sourceUuid: overlay.uuid, enabled: true }] });
    scene("Starting Soon").items.push({ sceneItemId: 7, sourceName: "Alert Group", sourceUuid: "group-1", enabled: true });

    const result = await during(() => sources.ensure({ scenes: [{ sceneName: "Live Scene" }, { sceneName: "Starting Soon" }] }));
    expect(result.sent.filter((r) => WRITES.test(r))).toEqual([]);
    expect(result.value.scenes.map((s) => [s.sceneName, s.outcome, s.sceneItemId])).toEqual([
      ["Live Scene", "already-there", 50],
      ["Starting Soon", "already-there", 7],
    ]);
    // The plan counts them the same way, so the OBS panel does not say "not in the scene on air" for them.
    expect((await sources.plan()).scenes.map((s) => [s.sceneName, s.contains])).toEqual([
      ["Starting Soon", true],
      ["Live Scene", true],
      ["BRB", true],
    ]);
  });
});

describe("the WebSocket server guide", () => {
  it("gives the click-by-click steps only when the server is off or OBS cannot be reached", () => {
    const off = webSocketServerGuide({ code: "server-off", message: "", fix: "" }, 4455);
    expect(off?.steps).toEqual([
      "In OBS, open the Tools menu and choose WebSocket Server Settings.",
      "Tick Enable WebSocket server.",
      "Check that the server port is 4455.",
      "Leave Enable Authentication as it is. ShowSteward reads the password from OBS on this computer, so there is nothing to copy.",
      "Click OK.",
    ]);
    expect(webSocketServerGuide({ code: "not-reachable", message: "", fix: "" }, 4455)?.steps[0]).toBe("Open OBS, if it is not open already.");
    expect(webSocketServerGuide({ code: "wrong-password", message: "", fix: "" }, 4455)).toBeNull();
    expect(webSocketServerGuide(null, 4455)).toBeNull();
  });
});

describe("the overlay in OBS health check", () => {
  /** The check as the Core wires it, on fake time: `changes` counts onChange calls. */
  async function watching() {
    const env = await setup();
    let ready = true;
    let changes = 0;
    const check = createOverlayOnAirCheck({
      obs: env.obs,
      sources: env.sources,
      overlayReady: () => ready,
      onChange: () => void changes++,
      logger: silentLogger,
      schedule: env.time.schedule,
    });
    check.start();
    await env.time.advance(1_000);
    return { ...env, check, changes: () => changes, setReady: (value: boolean) => void (ready = value) };
  }

  it("warns with the add-overlay fix while the scene on air lacks the overlay, and follows OBS as scenes switch and items come and go", async () => {
    const { time, fake, sources, check, changes, setReady } = await watching();
    expect(check.health()).toEqual({
      state: "degraded",
      reason: 'The ShowSteward Overlay is not in OBS yet, so viewers will not see alerts in "Live Scene", the scene on air.',
      fix: "add-overlay",
    });
    const seen = changes();

    // The Fix: the same ensure() the OBS panel's "Add the overlay to this scene" asks for. OBS's events bring the check up to date.
    await sources.ensure({ scenes: [{ sceneUuid: fake.programSceneUuid }] });
    await time.advance(1_000);
    expect(check.health()).toEqual({ state: "ok", reason: 'The ShowSteward Overlay is in "Live Scene", the scene on air.' });
    expect(changes()).toBeGreaterThan(seen);

    fake.switchScene("BRB");
    await time.advance(1_000);
    expect(check.health()).toMatchObject({
      state: "degraded",
      reason: expect.stringContaining('not in "BRB", the scene on air') as unknown,
      fix: "add-overlay",
    });
    // No overlay server: adding would fail, so no Fix is offered.
    setReady(false);
    expect(check.health()).not.toHaveProperty("fix");
    setReady(true);

    // Live Scene shown inside BRB as a nested scene counts as on air.
    fake.scenes.find((s) => s.name === "BRB")!.items.push({ sceneItemId: 9, sourceName: "Live Scene", sourceUuid: fake.scenes[1]!.uuid, enabled: true });
    check.recheck();
    await time.advance(1_000);
    expect(check.health()).toEqual({ state: "ok", reason: 'The ShowSteward Overlay is in "BRB", the scene on air.' });

    // The streamer deleting the overlay from the scene on air is noticed from OBS's event. It was in no other scene,
    // so OBS deletes the source with it, as a real OBS does.
    fake.switchScene("Live Scene");
    await time.advance(1_000);
    expect(check.health().state).toBe("ok");
    fake.removeSceneItem("Live Scene", OVERLAY_SOURCE_NAME);
    await time.advance(1_000);
    expect(check.health()).toMatchObject({ state: "degraded", reason: expect.stringContaining('"Live Scene", the scene on air') as unknown });
    expect(fake.inputs.some((i) => i.name === OVERLAY_SOURCE_NAME)).toBe(false);

    check.stop();
  });

  it("warns when the overlay is hidden: its own eye, a group's, or a scene's shown inside another", async () => {
    const { time, fake, sources, scene, check } = await watching();
    await sources.ensure({ scenes: [{ sceneName: "Live Scene" }] });
    await time.advance(1_000);
    expect(check.health().state).toBe("ok");
    const hidden = (sceneName: string) => ({
      state: "degraded",
      reason: `The ShowSteward Overlay is in "${sceneName}", the scene on air, but it is hidden there, so viewers will not see alerts. Click the eye beside "${OVERLAY_SOURCE_NAME}" in OBS to show it.`,
    });

    fake.setItemShown("Live Scene", OVERLAY_SOURCE_NAME, false);
    await time.advance(1_000);
    expect(check.health()).toEqual(hidden("Live Scene"));
    fake.setItemShown("Live Scene", OVERLAY_SOURCE_NAME, true);
    await time.advance(1_000);
    expect(check.health().state).toBe("ok");

    // BRB shows a group, which shows Live Scene, which shows the overlay.
    fake.groups.push({
      name: "Frame",
      uuid: "group-1",
      items: [{ sceneItemId: 1, sourceName: "Live Scene", sourceUuid: scene("Live Scene").uuid, enabled: true }],
    });
    scene("BRB").items.push({ sceneItemId: 9, sourceName: "Frame", sourceUuid: "group-1", enabled: true });
    fake.switchScene("BRB");
    await time.advance(1_000);
    expect(check.health().state).toBe("ok");
    fake.setItemShown("Frame", "Live Scene", false);
    await time.advance(1_000);
    expect(check.health()).toMatchObject({
      state: "degraded",
      reason: expect.stringContaining('in "BRB", the scene on air, but it is hidden there') as unknown,
    });
    check.stop();
  });

  it("has OBS load the pages again once when none has loaded, then says so while the overlay is on air", async () => {
    const env = await setup();
    const { time, fake, obs, sources, ours } = env;
    await sources.ensure({ scenes: [{ sceneName: "Live Scene" }] });
    const views = createViewSources({ obs, pageUrl: () => env.page.url, logger: silentLogger });
    const page = { ready: false };
    const watch = createPageWatch({
      obs,
      serving: () => true,
      pageReady: () => page.ready,
      asked: () => ours()!.pressed?.length ?? 0, // OBS asks each time, and what it gets doesn't work
      refresh: () => views.refreshPages(),
      logger: silentLogger,
      schedule: time.schedule,
    });
    const check = createOverlayOnAirCheck({ obs, sources, pageAway: () => watch.away(), logger: silentLogger, schedule: time.schedule });
    check.start();
    watch.start();
    await time.advance(8_000);
    expect(ours()!.pressed ?? []).toEqual([]);
    await time.advance(4_000);
    expect(ours()!.pressed).toEqual(["refreshnocache"]);
    expect(check.health().state).toBe("ok"); // given its time to load
    await time.advance(120_000);
    expect(ours()!.pressed).toEqual(["refreshnocache"]); // never in a loop
    expect(check.health()).toMatchObject({ state: "degraded", reason: expect.stringContaining("its page has not loaded") as unknown });

    page.ready = true;
    await time.advance(2_000);
    expect(check.health().state).toBe("ok");

    // OBS opened again with the page gone: one more press for this connection.
    page.ready = false;
    fake.quit();
    await time.advance(4_000);
    fake.launch();
    await time.advance(90_000);
    expect(ours()!.pressed).toEqual(["refreshnocache", "refreshnocache"]);
    watch.stop();
    check.stop();
  });

  it("says that OBS's own browser has stopped when OBS asks for nothing after the refresh, and offers to restart OBS where it can", async () => {
    const env = await setup();
    const { time, fake, obs, sources } = env;
    await sources.ensure({ scenes: [{ sceneName: "Live Scene" }] });
    const views = createViewSources({ obs, pageUrl: () => env.page.url, logger: silentLogger });
    const page = { ready: false, asked: 4 }; // what it asked for earlier says nothing about now
    let canRestart = true;
    let told = 0;
    const watch = createPageWatch({
      obs,
      serving: () => true,
      pageReady: () => page.ready,
      asked: () => page.asked,
      refresh: () => views.refreshPages(),
      onChange: () => told++,
      logger: silentLogger,
      schedule: time.schedule,
    });
    const check = createOverlayOnAirCheck({
      obs,
      sources,
      pageAway: () => watch.away(),
      pageStalled: () => watch.stalled(),
      canRestart: () => canRestart,
      logger: silentLogger,
      schedule: time.schedule,
    });
    check.start();
    watch.start();
    await time.advance(12_000);
    expect(watch.stalled()).toBe(false); // refreshed, and given its time
    await time.advance(12_000);
    const reason =
      'The ShowSteward Overlay is in "Live Scene", the scene on air, but OBS has stopped loading web pages, so viewers will not see alerts. Refresh in OBS doesn\'t help with this: OBS has to be closed and opened again.';
    expect(check.health()).toEqual({ state: "degraded", reason, fix: "restart-obs" });
    canRestart = false;
    expect(check.health()).toEqual({ state: "degraded", reason });
    expect(told).toBe(1);

    // It asks after all: its browser works, so the fault is another one.
    page.asked++;
    await time.advance(2_000);
    expect(check.health()).toMatchObject({ state: "degraded", reason: expect.stringContaining("its page has not loaded") as unknown });
    expect(told).toBe(2);

    // OBS closed and opened again, and the page loads.
    fake.quit();
    await time.advance(4_000);
    expect(watch.stalled()).toBe(false);
    page.ready = true;
    fake.launch();
    await time.advance(60_000);
    expect(check.health().state).toBe("ok");
    watch.stop();
    check.stop();
  });

  it("says OBS is not connected instead of failing, gives no fix where ShowSteward cannot add it, and reads again after a failed read", async () => {
    const { time, fake, obs, check } = await watching();
    // Something else has the name: ensure() would refuse, so no Fix.
    fake.inputs.push({ name: OVERLAY_SOURCE_NAME, uuid: "someone-elses", kind: "text_gdiplus_v3", muted: false, active: true });
    fake.switchScene("BRB");
    await time.advance(1_000);
    const taken = check.health();
    expect(taken).toMatchObject({
      state: "degraded",
      reason: expect.stringMatching(/^OBS already has a source or scene called "ShowSteward Overlay"/) as unknown,
    });
    expect(taken).not.toHaveProperty("fix");
    fake.inputs = fake.inputs.filter((i) => i.uuid !== "someone-elses");

    fake.quit();
    await time.settle();
    expect(obs.state().status).not.toBe("connected");
    expect(check.health()).toEqual({ state: "off", off: "waiting", reason: "Not connected to OBS, so ShowSteward cannot check the scene on air." });

    // OBS opens again, but its first read fails: a warning in plain words, then a fresh read puts it right.
    fake.launch();
    const realSceneList = fake.scenes;
    fake.scenes = [];
    await time.advance(60_000);
    expect(obs.state().status).toBe("connected");
    expect(check.health()).toMatchObject({ state: "degraded", reason: expect.stringMatching(/^OBS did not say which scene is on air/) as unknown });
    fake.scenes = realSceneList;
    await time.advance(15_000);
    expect(check.health()).toMatchObject({
      state: "degraded",
      reason: expect.stringContaining('not in OBS yet, so viewers will not see alerts in "BRB"') as unknown,
    });
    check.stop();
  });
});

describe("the source keeper (S-05, X-05, X-13)", () => {
  async function keeping() {
    const base = await setup();
    const remembered = { uuids: [] as string[] };
    const published: ObsSourceCheck[] = [];
    const keeper = createSourceKeeper({
      obs: base.obs,
      sources: base.sources,
      scenes: { get: () => remembered.uuids, set: (uuids) => void (remembered.uuids = [...uuids]) },
      clock: base.time.clock,
      logger: silentLogger,
      publish: (check) => published.push(check),
      schedule: base.time.schedule,
      settleMs: 10,
    });
    keeper.start();
    await base.time.advance(100);
    return { ...base, keeper, remembered, published };
  }

  it("remembers the scenes that show the overlay, names one it goes missing from, and stops once it is removed on purpose", async () => {
    const { time, fake, sources, keeper, remembered } = await keeping();
    expect(keeper.state()).toMatchObject({ connected: true, overlay: { status: "missing" }, inScenes: [], missing: [] });

    await sources.ensure({ scenes: [{ sceneName: "Live Scene" }, { sceneName: "BRB" }] });
    await time.advance(1_000); // OBS's SceneItemCreated events ask for a fresh check
    expect(keeper.state().inScenes.map((s) => s.sceneName)).toEqual(["Live Scene", "BRB"]);
    expect(remembered.uuids).toHaveLength(2);

    fake.removeSceneItem("BRB", OVERLAY_SOURCE_NAME); // deleted in OBS
    await time.advance(1_000);
    expect(keeper.state()).toMatchObject({ overlay: { status: "ok" }, inScenes: [{ sceneName: "Live Scene" }], missing: [{ sceneName: "BRB" }] });

    // "Put it back" is ensure for those scenes; the next check finds nothing missing.
    await sources.ensure({ scenes: keeper.state().missing.map((s) => ({ sceneUuid: s.sceneUuid })) });
    expect((await keeper.checkNow()).missing).toEqual([]);

    // The whole source deleted: every remembered scene misses it. Removed on purpose: nothing is missing.
    await sources.remove();
    expect((await keeper.checkNow()).missing.map((s) => s.sceneName)).toEqual(["Live Scene", "BRB"]);
    keeper.forget();
    expect((await keeper.checkNow()).missing).toEqual([]);

    fake.quit();
    await time.settle();
    expect(keeper.state()).toMatchObject({ connected: false, overlay: null });
    keeper.stop();
  });

  it("keeps the scenes of the streamer's other scene collections, also when the overlay is removed from this one", async () => {
    const { time, fake, sources, keeper, scene } = await keeping();
    await sources.ensure({ scenes: [{ sceneName: "Live Scene" }] });
    await time.advance(1_000);
    const firstCollection = [...fake.scenes];
    fake.scenes = [{ name: "Just Chatting", uuid: "other-collection-scene", items: [] }]; // another collection is loaded
    fake.programSceneUuid = fake.scenes[0]!.uuid;
    expect((await keeper.checkNow()).missing).toEqual([]);
    keeper.forget();
    fake.scenes = firstCollection;
    fake.programSceneUuid = scene("Live Scene").uuid;
    fake.removeSceneItem("Live Scene", OVERLAY_SOURCE_NAME);
    expect((await keeper.checkNow()).missing.map((s) => s.sceneName)).toEqual(["Live Scene"]);
    keeper.stop();
  });

  it("asks nothing while OBS changes its scene collection, and checks the new one when it is there", async () => {
    const { time, fake, sources, keeper, published } = await keeping();
    await sources.ensure({ scenes: [{ sceneName: "Live Scene" }] });
    await time.advance(1_000);
    const before = { asked: fake.requests.length, published: published.length };
    fake.startCollectionChange();
    await time.advance(3_000);
    expect(fake.requests.length).toBe(before.asked);
    expect(published.length).toBe(before.published);

    // "Check again" meanwhile says why not.
    expect((await keeper.checkNow()).error).toContain("OBS is changing its scene collection or still starting. Try again in a moment.");
    expect(fake.requests.length).toBe(before.asked);

    fake.endCollectionChange("Charity", [{ name: "Intro", uuid: "other-collection-scene", items: [] }]);
    await time.advance(1_000);
    expect(keeper.state()).toMatchObject({ connected: true, error: null, inScenes: [], missing: [] });
    keeper.stop();
  });

  it("points the source at the overlay's new port by itself when OBS connects, and leaves any other change to the streamer", async () => {
    const { time, fake, page, sources, keeper, ours, published } = await keeping();
    await sources.ensure({ scenes: [{ sceneName: "Live Scene" }] });
    fake.quit();
    await time.settle();
    page.url = "http://127.0.0.1:7421/overlay/"; // the overlay server had to move
    ours()!.settings = { ...ours()!.settings, height: 1000 }; // the streamer's own size
    fake.launch();
    await time.advance(60_000);
    expect(ours()!.settings).toMatchObject({ url: "http://127.0.0.1:7421/overlay/", height: 1000 });
    ours()!.settings = { ...ours()!.settings, height: 1080 };
    await keeper.checkNow();
    expect(keeper.state()).toMatchObject({
      overlay: { status: "ok" },
      repaired: { fromUrl: "http://127.0.0.1:7420/overlay/", toUrl: "http://127.0.0.1:7421/overlay/" },
    });
    expect(published.at(-1)?.repaired).not.toBeNull();

    // A size that drifted is not "moved": it waits for Repair on S-05.
    ours()!.settings = { ...ours()!.settings, width: 800 };
    const check = await keeper.checkNow();
    expect(check.overlay?.status).toBe("needs-repair");
    expect(ours()!.settings!.width).toBe(800);
    expect(oldAddress("http://127.0.0.1:7420/overlay/", "http://127.0.0.1:7421/overlay/")).toBe(true);
    expect(oldAddress("https://example.com/overlay/", "http://127.0.0.1:7421/overlay/")).toBe(false);
    keeper.stop();
  });

  it("gives a source with an address from before the page key, or with an old key, the new address by itself, and never says a key", async () => {
    const { time, fake, page, sources, keeper, ours, published } = await keeping();
    await sources.ensure({ scenes: [{ sceneName: "Live Scene" }] });
    const [first, second] = ["a".repeat(43), "b".repeat(43)];
    for (const key of [first, second]) {
      fake.quit();
      await time.settle();
      page.url = `http://127.0.0.1:7420/overlay/?key=${key}`;
      expect((await sources.plan()).ok).toBe(false);
      fake.launch();
      await time.advance(60_000);
      expect(ours()!.settings?.url).toBe(page.url);
    }
    // Nothing moved, so nothing is said to have.
    expect(keeper.state()).toMatchObject({ overlay: { status: "ok" }, repaired: null });
    ours()!.settings = { ...ours()!.settings, url: `http://127.0.0.1:7420/overlay/?key=${first}` };
    expect((await sources.plan()).source?.changes).toEqual(["Renew its address, so ShowSteward knows the page is its own."]);
    ours()!.settings = { ...ours()!.settings, url: `http://127.0.0.1:7419/overlay/?key=${first}` };
    expect((await keeper.checkNow()).repaired).toMatchObject({ fromUrl: "http://127.0.0.1:7419/overlay/", toUrl: "http://127.0.0.1:7420/overlay/" });
    expect(JSON.stringify(published)).not.toMatch(/key=|aaaa|bbbb/);
    keeper.stop();
  });
});
