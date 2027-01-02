import { combineEventCatalogues, eventCatalogue, obsEventCatalogue, type ObsWindowState, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createActionRegistry, createEventBus, parseActionNode, startRun } from "../engine/index.js";
import { createObs, obsArea, type Obs } from "../obs/index.js";
import { createFakeObs, createFakeTime, makeScene } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import {
  createObsRestores,
  createPretendObs,
  obsPutBackArea,
  obsWindowState,
  registerObsActions,
  shownKey,
  startObsEvents,
  startObsStateFeed,
  type ObsRestores,
  type PretendObs,
} from "./index.js";

/** A real OBS module talking to the fake OBS, on fake time. Nothing touches the network or disk. */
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
  return { time, fake, obs, boot: () => obs.start().then(() => time.settle()) };
}

const event: StreamEvent = { id: "ev-1", type: "manual.fired", timestamp: 0, source: "manual", payload: { ruleId: "r1", from: "dashboard" } };

function runner(time: ReturnType<typeof createFakeTime>, obs: Obs | null, restores?: ObsRestores, pretend?: PretendObs) {
  const registry = createActionRegistry();
  registerObsActions(registry, obs, restores, pretend);
  return (tree: unknown, test = false, rehearsal = false) =>
    startRun(
      { registry, clock: time.clock, schedule: time.schedule, logger: silentLogger, random: () => 0 },
      { runId: "run-1", tree: parseActionNode(tree), event, rule: { id: "r1", name: "Rule", kind: "custom" }, test, rehearsal, variables: {} },
    );
}

const act = (action: string, params: Record<string, unknown>) => ({ type: "action", action, params });
const item = (fake: ReturnType<typeof createFakeObs>, scene: string, source: string) =>
  fake.scenes.find((s) => s.name === scene)!.items.find((i) => i.sourceName === source)!;

describe("OBS actions", () => {
  it("mute and unmute as the step says, and leave the sound alone in a test run", async () => {
    const { time, fake, obs, boot } = await setup();
    await boot();
    const run = runner(time, obs);
    const muted = () => fake.inputs.find((i) => i.name === "Mic/Aux")!.muted;
    const mute = act("obs.set-muted", { input: "Mic/Aux", muted: true });
    expect((await run(mute, true).done).steps.map((s) => s.note)).toEqual(['Test run: would mute "Mic/Aux" in OBS.']);
    expect(muted()).toBe(false);
    await run(mute).done;
    expect(muted()).toBe(true);
    await run(act("obs.set-muted", { input: "Mic/Aux", muted: false })).done;
    expect(muted()).toBe(false);
  });

  it("put back at the next start what ShowSteward closed or stopped without putting back, as OBS was away", async () => {
    const { time, fake, obs, boot } = await setup();
    await boot();
    const settings = createSettings({ root: "/data/kept", clock: time.clock, logger: silentLogger, areas: [obsPutBackArea], fs: createMemoryFileSystem() });
    await settings.open();
    /** ShowSteward started: what was kept is read. */
    const start = () => {
      const restores = createObsRestores(obs, silentLogger, { settings, clock: time.clock });
      restores.start();
      return { restores, run: runner(time, obs, restores) };
    };
    const kept = () => settings.get(obsPutBackArea).waiting;
    const webcam = item(fake, "Live Scene", "Webcam");
    const hide = act("obs.set-source-visible", { scene: "Live Scene", source: "Webcam", visible: false, forMs: 10_000 });

    // OBS closes first, then ShowSteward, before the time is up.
    const first = start();
    first.run(hide);
    const filters = [{ name: "Red alert", kind: "color_filter_v2", enabled: true }];
    fake.inputs.find((i) => i.name === "Webcam")!.filters = filters;
    first.restores.begin({ kind: "filter", source: "Webcam", filter: "Red alert" }, false, true);
    await time.settle();
    fake.quit();
    await time.settle();
    await first.restores.flush();
    // The second time closing puts things back forgets nothing.
    await first.restores.flush();
    expect(webcam.enabled).toBe(false);
    expect(kept()).toHaveLength(2);

    // OBS opens after ShowSteward has: put back, and forgotten.
    const second = start();
    fake.launch();
    await time.advance(60_000);
    expect(webcam.enabled).toBe(true);
    expect(filters[0]!.enabled).toBe(false);
    expect(kept()).toEqual([]);

    // The time is up while OBS is away: kept already, should ShowSteward stop without closing.
    second.run(hide);
    await time.advance(1_000);
    fake.quit();
    await time.advance(9_000);
    expect(kept()).toHaveLength(1);
  });

  it("leave alone what was to be put back more than a day ago", async () => {
    const { time, fake, obs, boot } = await setup();
    const settings = createSettings({ root: "/data/kept", clock: time.clock, logger: silentLogger, areas: [obsPutBackArea], fs: createMemoryFileSystem() });
    await settings.open();
    const scene = fake.scenes.find((s) => s.name === "Live Scene")!;
    const webcam = item(fake, "Live Scene", "Webcam");
    const what = { kind: "item", sceneUuid: scene.uuid, sceneItemId: webcam.sceneItemId } as const;
    await settings.set(obsPutBackArea, { waiting: [{ what, to: false, at: time.clock.now().getTime() - 25 * 3_600_000 }] });
    createObsRestores(obs, silentLogger, { settings, clock: time.clock }).start();
    await boot();
    expect(obs.state().status).toBe("connected");
    expect(webcam.enabled).toBe(true);
    await time.settle();
    expect(settings.get(obsPutBackArea).waiting).toEqual([]);
  });
});

describe("OBS events on the bus", () => {
  it("publish connection, scene, stream and recording changes, with the scene before", async () => {
    const { time, fake, obs, boot } = await setup();
    const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue: combineEventCatalogues(eventCatalogue, obsEventCatalogue) });
    const seen: { type: string; source: string; payload: unknown }[] = [];
    bus.subscribe((e) => void seen.push({ type: e.type, source: e.source, payload: e.payload }));
    startObsEvents({ obs, bus, logger: silentLogger });

    await boot();
    fake.switchScene("BRB"); // in OBS itself
    await time.settle();
    await obs.switchScene({ sceneName: "Starting Soon" }); // from ShowSteward
    fake.setStreaming(true);
    fake.setRecording(true);
    fake.setRecording(false);
    fake.setStreaming(false);
    await time.settle();
    fake.quit();
    await time.settle();

    expect(seen).toEqual([
      { type: "obs.connected", source: "obs", payload: { obsVersion: "33.0.3" } },
      { type: "obs.scene.changed", source: "obs", payload: { scene: "BRB", sceneUuid: fake.scenes[2]!.uuid, previousScene: "Live Scene" } },
      { type: "obs.scene.changed", source: "obs", payload: { scene: "Starting Soon", sceneUuid: fake.scenes[0]!.uuid, previousScene: "BRB" } },
      { type: "obs.stream.started", source: "obs", payload: {} },
      { type: "obs.recording.started", source: "obs", payload: {} },
      { type: "obs.recording.stopped", source: "obs", payload: {} }, // the file path in OBS's event is not passed on
      { type: "obs.stream.stopped", source: "obs", payload: {} },
      { type: "obs.disconnected", source: "obs", payload: {} },
    ]);
    expect(bus.stats().rejected).toBe(0);
  });
});

describe("the layout demo's change of scene (decision 90)", () => {
  it("tells no rule, and the next change still says which scene it came from", async () => {
    const { time, fake, obs, boot } = await setup();
    await boot();
    const demo = createPretendObs(time.clock);
    const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue: combineEventCatalogues(eventCatalogue, obsEventCatalogue) });
    const seen: unknown[] = [];
    bus.subscribe((e) => void (e.type === "obs.scene.changed" && seen.push(e.payload)));
    startObsEvents({ obs, bus, demo, logger: silentLogger });
    const brb = fake.scenes[2]!.uuid;
    demo.expect("obs.scene.changed", (e) => e.sceneUuid === brb);
    await obs.switchScene({ sceneUuid: brb });
    await time.settle();
    expect(seen).toEqual([]);
    fake.switchScene("Starting Soon");
    await time.settle();
    expect(seen).toEqual([{ scene: "Starting Soon", sceneUuid: fake.scenes[0]!.uuid, previousScene: "BRB" }]);
  });
});

describe("a rehearsal's change in OBS (D-47)", () => {
  it("comes back marked as the rehearsal's; what anybody else changes meanwhile, or later, is real", async () => {
    const { time, fake, obs, boot } = await setup();
    await boot();
    const pretend = createPretendObs(time.clock);
    const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue: combineEventCatalogues(eventCatalogue, obsEventCatalogue) });
    const seen: [string, boolean][] = [];
    bus.subscribe((e, meta) => void seen.push([(e.payload as { scene?: string }).scene ?? e.type, meta.rehearsal === true]));
    startObsEvents({ obs, bus, pretend, logger: silentLogger });
    const run = runner(time, obs, undefined, pretend);

    await run(act("obs.switch-scene", { scene: "BRB" }), false, true).done;
    await time.settle();
    fake.switchScene("Live Scene");
    await time.settle();
    await run(act("obs.switch-scene", { scene: "BRB" })).done;
    await time.settle();
    expect(seen).toEqual([
      ["BRB", true],
      ["Live Scene", false],
      ["BRB", false],
    ]);

    // On air already: what OBS says of it is pretend, and the streamer's own switch back to it afterwards is real.
    await run(act("obs.switch-scene", { scene: "BRB" }), false, true).done;
    await time.settle();
    await run(act("obs.switch-scene", { scene: "BRB" })).done;
    fake.switchScene("Live Scene");
    fake.switchScene("BRB");
    await time.settle();
    expect(seen.slice(3)).toEqual([
      ["BRB", true],
      ["BRB", false],
      ["Live Scene", false],
      ["BRB", false],
    ]);
    const cancel = pretend.expect("obs.recording.started");
    cancel();
    expect(pretend.take("obs.recording.started", {})).toBe(false);
    pretend.expect("obs.recording.started");
    await time.advance(15_001);
    expect(pretend.take("obs.recording.started", {})).toBe(false);
  });
});

describe("obs.state feed", () => {
  it("sends only what a window shows, at most once a second, and nothing for health figures alone", async () => {
    const { time, fake, obs, boot } = await setup();
    await boot();
    const sent: ObsWindowState[] = [];
    startObsStateFeed({ obs, clock: time.clock, schedule: time.schedule, publish: (s) => sent.push(s) });

    for (let n = 0; n < 5; n++) {
      fake.stats.cpuUsage = 10 + n; // changes on every 2-second poll
      await time.advance(2_000);
    }
    expect(sent).toEqual([]);

    fake.switchScene("BRB");
    await time.settle();
    expect(sent.map((s) => s.currentScene?.name)).toEqual(["BRB"]); // at once
    fake.switchScene("Starting Soon");
    fake.addScene("Ending");
    await time.settle();
    expect(sent).toHaveLength(1); // joined into one message at the end of the second
    await time.advance(1_000);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({ available: true, currentScene: { name: "Starting Soon" } });
    expect(sent[1]!.scenes.map((s) => s.name)).toContain("Ending");

    fake.setStreaming(true);
    await time.advance(1_000);
    expect(sent.at(-1)?.readings?.streaming).toBe(true);
  });

  it("tells a window that opened inside the second, when what it was given has changed back to what was sent before", async () => {
    const { time, fake, obs, boot } = await setup();
    await boot();
    const sent: ObsWindowState[] = [];
    startObsStateFeed({ obs, clock: time.clock, schedule: time.schedule, publish: (s) => sent.push(s) });
    fake.setStreaming(true);
    await time.settle();
    expect(sent.map((s) => s.readings?.streaming)).toEqual([true]);
    fake.setStreaming(false);
    await time.settle();
    // A window opens now: this is the state it starts from.
    expect(obsWindowState(obs).readings?.streaming).toBe(false);
    fake.setStreaming(true);
    await time.settle();
    await time.advance(1_000);
    expect(sent.map((s) => s.readings?.streaming)).toEqual([true, true]);
  });

  it("says when each next try is while OBS cannot be reached, so a window's countdown does not stop at zero", async () => {
    const { time, fake, obs, boot } = await setup();
    await boot();
    const sent: ObsWindowState[] = [];
    startObsStateFeed({ obs, clock: time.clock, schedule: time.schedule, publish: (s) => sent.push(s) });
    fake.quit();
    for (let second = 0; second < 60; second++) {
      await time.advance(1_000);
      const shown = sent.at(-1)!;
      expect(shown.nextAttemptAt, `after ${second + 1} s`).toBe(obs.state().nextAttemptAt);
    }
    expect(new Set(sent.map((s) => s.nextAttemptAt)).size).toBeGreaterThan(3);
  });

  it("sends the scene collection and when the connection was made (S-04): a new collection and a reconnect each reach windows", async () => {
    const { time, fake, obs, boot } = await setup();
    await boot();
    const first = obs.state().connectedAt;
    expect(first).toBe(time.clock.now().getTime());
    expect(obsWindowState(obs)).toMatchObject({ sceneCollection: "Main", connectedAt: first });
    const sent: ObsWindowState[] = [];
    startObsStateFeed({ obs, clock: time.clock, schedule: time.schedule, publish: (s) => sent.push(s) });

    fake.startCollectionChange();
    await time.settle();
    fake.endCollectionChange("Charity", [makeScene("Intro")]);
    await time.advance(1_000);
    expect(sent.at(-1)).toMatchObject({ sceneCollection: "Charity", connectedAt: first });

    await time.advance(60_000);
    const reconnected = time.clock.now().getTime();
    await obs.configure({});
    await time.advance(1_000);
    expect(sent.at(-1)).toMatchObject({ status: "connected", sceneCollection: "Charity", connectedAt: reconnected });
    // Two states that differ only in when the connection was made look different on screen (lesson 53).
    const shown = obsWindowState(obs);
    expect(shownKey({ ...shown, connectedAt: first })).not.toBe(shownKey(shown));
  });

  it("still sends within a second after Windows puts the clock back an hour", async () => {
    const { time, fake, obs, boot } = await setup();
    await boot();
    const sent: ObsWindowState[] = [];
    let back = 0;
    const clock = { now: () => new Date(time.clock.now().getTime() - back) };
    startObsStateFeed({ obs, clock, schedule: time.schedule, publish: (s) => sent.push(s) });
    fake.switchScene("BRB");
    await time.settle();
    back = 3_600_000;
    fake.switchScene("Starting Soon");
    await time.advance(1_000);
    expect(sent.map((s) => s.currentScene?.name)).toEqual(["BRB", "Starting Soon"]);
  });
});
