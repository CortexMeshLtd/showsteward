/**
 * An assistant that may do everything asks the streamer before a microphone goes from silent to heard, whichever way it does it, and
 * at no other time (decision record 87). OBS is the fake one behind the real OBS module, so what is read of it is what OBS answers.
 */
import type { ActionNode, MixerChannel, Rule } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createFakeMixer } from "../mixer-fake/index.js";
import { createObs, obsArea } from "../obs/index.js";
import { createFakeObs, createFakeTime, makeScene, type FakeInput } from "../obs/testing.js";
import { createObsBuilder, createObsBuildHandlers, obsBuiltArea } from "../obs-build/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createMicReader } from "./mic-heard.js";
import { createGuard, type RuleQuestion } from "./rule-guard.js";
import type { AssistantActions } from "./run-and-setup.js";
import type { CallCore } from "./tools.js";

const EVERYTHING = ["look", "setup", "obs", "control", "moderate"] as const;
const step = (action: string, params: Record<string, unknown> = {}): ActionNode => ({ type: "action", action, params });
const both = (...steps: ActionNode[]): ActionNode => ({ type: "sequence", steps, stopOnError: false });
const goTo = (scene: string): ActionNode => step("obs.switch-scene", { scene });
const show = (scene: string, source: string, visible = true): ActionNode => step("obs.set-source-visible", { scene, source, visible });
const HEARD_THERE = 'Viewers will hear the microphone "Desk mic", which is silent now.';

/**
 * OBS with "BRB" on air, where nobody is heard. "Live" and "Chat" have the desk microphone and a picture; "Console" has a capture card
 * that is hidden, and a group with the microphone in it, hidden too; "Nested" shows Live. The mixer is off.
 */
async function world({ obsOpen = true } = {}) {
  const time = createFakeTime();
  const fake = createFakeObs();
  const settings = createSettings({
    root: "/data/settings",
    clock: time.clock,
    logger: silentLogger,
    areas: [obsArea, obsBuiltArea],
    fs: createMemoryFileSystem(),
  });
  await settings.open();
  const input = (name: string, kind: string, over: Partial<FakeInput> = {}): FakeInput => ({
    name,
    uuid: `u-${name}`,
    kind,
    muted: false,
    active: false,
    ...over,
  });
  fake.inputs = [
    input("Desktop Audio", "wasapi_output_capture"),
    input("Desk mic", "wasapi_input_capture", { settings: { device_id: "{desk}" } }),
    input("Elgato", "dshow_input"),
    input("Picture", "image_source"),
  ];
  fake.micNames = [];
  const scene = (name: string, items: string[]) => ({ ...makeScene(name, items), uuid: `u-${name}` });
  fake.scenes = [
    scene("Live", ["Desk mic", "Picture"]),
    scene("Chat", ["Desk mic"]),
    scene("BRB", ["Picture"]),
    scene("Console", ["Elgato", "Talk"]),
    scene("Nested", ["Live"]),
  ];
  fake.groups = [scene("Talk", ["Desk mic"])];
  const item = (at: string, name: string) => [...fake.scenes, ...fake.groups].find((s) => s.name === at)!.items.find((i) => i.sourceName === name)!;
  item("Console", "Talk").sourceUuid = "u-Talk";
  item("Console", "Talk").enabled = false;
  item("Console", "Elgato").enabled = false;
  fake.programSceneUuid = "u-BRB";
  fake.running = obsOpen;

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
  let ids = 0;
  const builder = createObsBuildHandlers(
    createObsBuilder({
      obs,
      settings,
      logger: silentLogger,
      clock: time.clock,
      newId: () => `b${++ids}`,
      sceneWaitMs: 50,
      overlayLayouts: () => Promise.resolve({ layouts: [], defaultLayout: "main" }),
      placeOverlay: () => Promise.resolve(null),
      leaveOverlay: () => Promise.resolve(),
      placeMusic: () => Promise.resolve(null),
      fileExists: () => Promise.resolve(true),
    }),
  ) as unknown as Record<string, (params: unknown) => Promise<unknown>>;

  const mixer = createFakeMixer({ on: false, replaces: [], missingScenes: [] });
  /** What each game's mix would make of the microphone. */
  const games: Record<string, Partial<MixerChannel>> = {};
  const inputs = (): MixerChannel[] => mixer.state().channels.filter((c) => c.kind === "mic");
  const mics = createMicReader({
    obs,
    mixer: {
      state: () => mixer.state(),
      carrying: () => mixer.state().on,
      inputsFor: (game) => inputs().map((c) => ({ ...c, ...games[game ?? "default"] })),
      sourceUuid: () => fake.inputs.find((i) => i.name === "ShowSteward Mix")?.uuid ?? null,
    },
  });
  /** Puts the mixer on: its source is in every scene, it has the desk microphone, and that is silent in these. */
  const mixerOn = (silentIn: string[]): void => {
    fake.inputs.push(input("ShowSteward Mix", "browser_source"));
    fake.inputs.find((i) => i.name === "Desk mic")!.muted = true;
    for (const s of fake.scenes) s.items.push({ sceneItemId: 90, sourceName: "ShowSteward Mix", sourceUuid: "u-ShowSteward Mix", enabled: true });
    const channels = mixer
      .state()
      .channels.map((c) => (c.id === "mic" ? { ...c, silentIn, muted: false, volume: 100, device: { id: "{desk}", name: "Desk mic" } } : c));
    mixer.set({ on: true, replaces: ["Desk mic"], channels });
  };

  const rules: Rule[] = [];
  const rule = (id: string, actions: ActionNode): void =>
    void rules.push({
      id,
      name: id,
      kind: "command",
      enabled: true,
      triggers: [{ event: "chat.command", command: { name: id, aliases: [] } }],
      conditions: [],
      actions,
      whileRunning: "queue",
      alsoPlayAlert: true,
      meta: { description: "", group: null, tags: [], createdAt: 0, updatedAt: 0 },
    });
  const shows = { shows: [] as unknown[], picked: "s1", running: null as unknown };
  const panic = { steps: [] as unknown[], settings: { steps: [] as unknown[] } };
  const answers: Record<string, (params: unknown) => unknown> = {
    ...builder,
    "rules.list": () => ({ rules: rules.map((r) => ({ rule: r })) }),
    "shows.get": () => shows,
    "panic.get": () => panic,
    "obs.getInputs": async () => ({ inputs: await obs.getInputs() }),
    "mixer.get": () => mixer.state(),
    "gameLayouts.get": () => ({
      games: [
        { id: "racing", name: "Racing", theme: "plain", wrong: [] },
        { id: "chess", name: "Chess", theme: "plain", wrong: [] },
      ],
      game: "racing",
      themeWithoutGame: "plain",
    }),
    "overlayTheme.get": () => ({ theme: "plain", tweaks: {} }),
    "overlayThemes.list": () => ({ themes: [{ id: "plain", name: "Plain", looks: {} }] }),
  };
  const done: string[] = [];
  const raw = (async (method: string, params: unknown) => {
    const answer = answers[method];
    if (!answer || ["obsBuild.build", "obsBuild.arrange", "obsBuild.chooseDevice"].includes(method)) done.push(method);
    return (await answer?.(params)) ?? null;
  }) as unknown as CallCore;
  const runner = {
    state: () => Promise.resolve({ obs: { mics: [] }, mixer: null }),
    run: (call: { action: string }) => {
      done.push(call.action);
      return Promise.resolve({ ok: true, done: "done" });
    },
  } as unknown as AssistantActions;
  const asked: RuleQuestion[] = [];
  const answer = { yes: false, meanwhile: (): void => undefined };
  const guard = () =>
    createGuard(
      raw,
      EVERYTHING,
      (question) => {
        asked.push(question);
        answer.meanwhile();
        return answer.yes ? Promise.resolve() : Promise.reject(new Error("Not now"));
      },
      mics,
    );
  /** One tool call each: what was asked, or null when it was done with no question. */
  const outcome = async (work: () => Promise<unknown>): Promise<string | null> => {
    const [before, did] = [asked.length, done.length];
    const failed = await work().then(
      () => null,
      (err: unknown) => (err instanceof Error ? err.message : String(err)),
    );
    if (failed !== null && failed !== "Not now") throw new Error(failed);
    expect(asked.length - before, "one question at most").toBeLessThanOrEqual(1);
    expect(done.length - did, "done only when nothing was asked").toBe(failed === null ? 1 : 0);
    return failed === null ? null : asked.at(-1)!.why;
  };
  const call = (method: string, params: unknown) => outcome(() => (guard().call as unknown as (m: string, p: unknown) => Promise<unknown>)(method, params));
  const run = (action: string, input: Record<string, unknown> = {}, on?: boolean) =>
    outcome(() =>
      guard()
        .actions(runner)
        .run({ action, input, confirmed: true, ...(on === undefined ? {} : { on }) } as Parameters<AssistantActions["run"]>[0]),
    );
  const save = (actions: ActionNode) => call("rules.save", { rule: { name: "x", actions } });
  const onAir = (name: string): void => void (fake.programSceneUuid = `u-${name}`);
  const find = (name: string): FakeInput => fake.inputs.find((i) => i.name === name)!;
  return { fake, find, item, input, onAir, mixer, mixerOn, games, rule, rules, shows, panic, asked, answer, done, guard, call, run, save };
}

describe("a change of scene by an assistant", () => {
  it("asks when a microphone goes from silent to heard, by either tool, and names it and the scene", async () => {
    const { call, run, asked } = await world();
    expect(await call("obs.switchScene", { sceneName: "Live" })).toBe(HEARD_THERE);
    expect(asked[0]?.title).toBe('Switch OBS to the scene "Live"');
    expect(await call("obs.switchScene", { sceneUuid: "u-Live" })).toBe(HEARD_THERE);
    expect(asked[1]?.title).toBe('Switch OBS to the scene "Live"');
    expect(await run("obs.scene", { target: "Live" })).toBe(HEARD_THERE);
    // In a scene shown in that one too.
    expect(await call("obs.switchScene", { sceneName: "Nested" })).toBe(HEARD_THERE);
  });

  it("never asks when it is heard before and after, when it is silent after, or when it is muted", async () => {
    const { call, onAir, find, fake, input } = await world();
    onAir("Live");
    for (const sceneName of ["Chat", "Nested", "BRB", "Console"]) expect(await call("obs.switchScene", { sceneName }), sceneName).toBeNull();
    onAir("BRB");
    for (const quiet of [{ muted: true }, { muted: false, volumeMul: 0 }, { volumeMul: 1, monitorType: "OBS_MONITORING_TYPE_MONITOR_ONLY" }]) {
      Object.assign(find("Desk mic"), quiet);
      expect(await call("obs.switchScene", { sceneName: "Live" }), JSON.stringify(quiet)).toBeNull();
    }
    Object.assign(find("Desk mic"), { monitorType: undefined, audioTracks: [false, false, false, false, false, false] });
    expect(await call("obs.switchScene", { sceneName: "Live" })).toBeNull();
    // One of OBS's own is heard in every scene. The same microphone in a source of its own is the same microphone.
    find("Desk mic").audioTracks = undefined;
    fake.inputs.push(input("Mic/Aux", "wasapi_input_capture", { settings: { device_id: "{desk}" } }));
    fake.micNames = ["Mic/Aux"];
    expect(await call("obs.switchScene", { sceneName: "Live" })).toBeNull();
    find("Mic/Aux").settings = { device_id: "{another}" };
    expect(await call("obs.switchScene", { sceneName: "Live" })).toBe(HEARD_THERE);
  });

  it("asks about a webcam or capture card, which may have a microphone, only while no other is heard all along", async () => {
    const { call, item, find, fake, input } = await world();
    item("Console", "Elgato").enabled = true;
    const why = await call("obs.switchScene", { sceneName: "Console" });
    expect(why).toContain('Viewers will hear "Elgato", which is silent now, and it may be a microphone or a capture card.');
    expect(why).toContain("mute it in OBS and you won't be asked about it again");
    find("Elgato").muted = true;
    expect(await call("obs.switchScene", { sceneName: "Console" })).toBeNull();
    find("Elgato").muted = false;
    fake.inputs.push(input("Mic/Aux", "wasapi_input_capture"));
    fake.micNames = ["Mic/Aux"];
    expect(await call("obs.switchScene", { sceneName: "Console" })).toBeNull();
    // Told to use another microphone, it is that one.
    find("Elgato").settings = { use_custom_audio_device: true, audio_device_id: "{lapel}" };
    expect(await call("obs.switchScene", { sceneName: "Console" })).toBe('Viewers will hear the microphone "Elgato", which is silent now.');
  });

  it("goes by the mixer while it is on: silent in one scene and heard in the next asks", async () => {
    const { call, run, onAir, mixerOn, mixer, fake } = await world();
    mixerOn(["u-BRB"]);
    expect(await call("obs.switchScene", { sceneName: "Live" })).toBe("Viewers will hear your microphone, which is silent now.");
    expect(await run("obs.scene", { target: "Console" })).toBe("Viewers will hear your microphone, which is silent now.");
    onAir("Live");
    for (const sceneName of ["Chat", "BRB"]) expect(await call("obs.switchScene", { sceneName })).toBeNull();
    onAir("BRB");
    // Without its source in a scene, nothing of it is heard there; one made just now is given it in a moment.
    const chat = fake.scenes.find((s) => s.name === "Chat")!;
    chat.items = chat.items.filter((i) => i.sourceName !== "ShowSteward Mix");
    expect(await call("obs.switchScene", { sceneName: "Chat" })).toContain("your microphone");
    mixer.set({ missingScenes: ["Chat"] });
    expect(await call("obs.switchScene", { sceneName: "Chat" })).toBeNull();
    mixer.set({ channels: mixer.state().channels.map((c) => (c.id === "mic" ? { ...c, muted: true } : c)) });
    expect(await call("obs.switchScene", { sceneName: "Live" })).toBeNull();
  });

  it("asks when it can't be told, and says what couldn't be; with OBS closed nothing is asked, as nothing can be done", async () => {
    const { call, run, fake } = await world();
    fake.refuseNotReady(true);
    const why = "ShowSteward can't tell whether viewers would hear a microphone: OBS didn't answer.";
    expect(await call("obs.switchScene", { sceneName: "Live" })).toBe(why);
    expect(await call("obs.setSourceVisible", { sceneName: "Live", sourceName: "Picture", visible: true })).toBe(why);
    // Hiding can't cause it.
    expect(await call("obs.setSourceVisible", { sceneName: "Live", sourceName: "Desk mic", visible: false })).toBeNull();
    fake.refuseNotReady(false);
    const closed = await world({ obsOpen: false });
    await expect(closed.call("obs.switchScene", { sceneName: "Live" })).rejects.toThrow(/OBS/);
    await expect(closed.run("obs.scene", { target: "Live" })).rejects.toThrow(/OBS/);
    expect([closed.asked, closed.done]).toEqual([[], []]);
    expect(await run("obs.scene", { target: "Chat" })).toBe(HEARD_THERE);
  });

  it("does nothing when OBS has changed while the streamer was being asked", async () => {
    const { call, answer, fake, done } = await world();
    answer.yes = true;
    answer.meanwhile = () => void fake.scenes[0]!.items.push({ sceneItemId: 9, sourceName: "Elgato", sourceUuid: "u-Elgato", enabled: true });
    await expect(call("obs.switchScene", { sceneName: "Live" })).rejects.toThrow("OBS changed while the streamer was being asked");
    expect(done).toEqual([]);
  });
});

describe("a source shown by an assistant", () => {
  it("asks before a hidden capture card or a hidden group with a microphone is shown, and for nothing else", async () => {
    const { call, onAir, asked, find } = await world();
    expect(await call("obs.setSourceVisible", { sceneName: "Console", sourceName: "Elgato", visible: true })).toContain(
      'Viewers will hear "Elgato" in the scene "Console", where it is silent now, and it may be a microphone or a capture card.',
    );
    expect(asked[0]?.title).toBe('Show "Elgato" in OBS');
    expect(await call("obs.setSourceVisible", { sceneName: "Console", sceneItemId: 2, visible: true })).toBe(
      'Viewers will hear the microphone "Desk mic" in the scene "Console", where it is silent now.',
    );
    // A capture card asks although a microphone is heard: it is another.
    onAir("Live");
    expect(await call("obs.setSourceVisible", { sceneName: "Console", sourceName: "Elgato", visible: true })).toContain('"Elgato"');
    find("Elgato").muted = true;
    expect(await call("obs.setSourceVisible", { sceneName: "Console", sourceName: "Elgato", visible: true })).toBeNull();
    for (const [sceneName, sourceName, visible] of [
      ["Live", "Picture", true],
      ["Live", "Desk mic", true],
      ["Live", "Desk mic", false],
    ] as const)
      expect(await call("obs.setSourceVisible", { sceneName, sourceName, visible }), sourceName).toBeNull();
    expect(await call("obsBuild.arrange", { scene: "Console", source: "Talk", order: "top", ownScenes: true })).toBeNull();
    expect(await call("obsBuild.arrange", { scene: "Console", source: "Talk", visible: true, ownScenes: true })).toContain('the microphone "Desk mic"');
  });

  it("asks before ShowSteward Mix is shown or unmuted, as the mixer's microphone comes with it", async () => {
    const { call, item, mixerOn, save } = await world();
    mixerOn([]);
    item("Live", "ShowSteward Mix").enabled = false;
    expect(await call("obs.setSourceVisible", { sceneName: "Live", sourceName: "ShowSteward Mix", visible: true })).toContain(
      "Viewers will hear your microphone",
    );
    expect(await save(step("obs.set-muted", { input: "ShowSteward Mix", muted: false }))).toContain("viewers will hear the mixer, with your microphone in it");
  });
});

describe("scenes an assistant builds", () => {
  const build = (sources: unknown[], name = "Mine") => ["obsBuild.build", { by: "Claude", scenes: [{ name, sources }], ownScenes: true }] as const;

  it("asks before one goes in with a microphone, a webcam or a scene that has one, unless it is heard now or left hidden", async () => {
    const { call, onAir } = await world();
    expect(await call(...build([{ kind: "existing", source: "Desk mic" }]))).toBe(
      'Viewers will hear the microphone "Desk mic" in the scene "Mine", where it is silent now.',
    );
    expect(await call(...build([{ kind: "existing", source: "Live" }]))).toContain('the microphone "Desk mic"');
    expect(await call(...build([{ kind: "microphone" }]))).toContain('the microphone "Microphone" in the scene "Mine"');
    expect(await call(...build([{ kind: "webcam", device: "Elgato Facecam" }]))).toContain('Viewers will hear "Webcam" in the scene "Mine"');
    // The streamer's own scene, whatever is on air: they may switch to it themselves.
    onAir("Live");
    expect(await call(...build([{ kind: "existing", source: "Desk mic" }], "BRB"))).toContain('in the scene "BRB"');
    // Heard now, hidden, waiting for its webcam to be chosen, or nothing with sound.
    for (const source of [
      { kind: "existing", source: "Desk mic" },
      { kind: "existing", source: "Elgato", hidden: true },
      { kind: "webcam" },
      { kind: "existing", source: "Picture" },
      { kind: "text", text: "Hello" },
    ])
      expect(await call(...build([source], `Mine ${JSON.stringify(source)}`.slice(0, 60))), JSON.stringify(source)).toBeNull();
  });

  it("asks before the webcam or microphone it waits for is chosen, as that shows it", async () => {
    const { call } = await world();
    expect(await call(...build([{ kind: "webcam" }]))).toBeNull();
    expect(await call("obsBuild.chooseDevice", { source: "Webcam", device: "Elgato Facecam" })).toContain('Viewers will hear "Webcam" in the scene "Mine"');
  });

  it("puts what the tool asks and what the microphone asks in one question, and asks no more once it is answered", async () => {
    const { guard, answer, asked, done } = await world();
    answer.yes = true;
    const [method, params] = build([{ kind: "existing", source: "Desk mic" }]);
    const change = { method, params } as unknown as Parameters<ReturnType<typeof guard>["askFor"]>[1];
    const one = guard();
    await one.askFor({ title: "Build 1 scene", why: "It shows a file." }, change);
    await (one.call as unknown as (m: string, p: unknown) => Promise<unknown>)(method, params);
    expect(asked).toEqual([
      { title: "Build 1 scene", why: 'It shows a file. Viewers will hear the microphone "Desk mic" in the scene "Mine", where it is silent now.' },
    ]);
    expect(done).toEqual(["obsBuild.build"]);
    // The tool's own question had its yes already ("Ask me first"): only the rest is asked.
    await guard().askFor(null, { ...change, params: { ...change.params, scenes: [] } } as typeof change);
    expect(asked).toHaveLength(1);
  });
});

describe("a game's mix, by an assistant", () => {
  it("asks before one goes on stream in which the microphone is heard where it is silent now, and not otherwise", async () => {
    const { call, asked, games, mixerOn, mixer, onAir } = await world();
    games.chess = { silentIn: [] };
    games.default = { silentIn: [] };
    // Off, no mix is heard.
    expect(await call("gameLayouts.use", { id: "chess" })).toBeNull();
    mixerOn(["u-BRB"]);
    expect(await call("gameLayouts.use", { id: "chess" })).toBe("Viewers will hear your microphone, which is silent now.");
    expect(asked[0]?.title).toBe('Put the game layout "Chess" on stream');
    expect(await call("gameLayouts.use", { id: null })).toContain("your microphone");
    expect(await call("gameLayouts.remove", { id: "racing" })).toContain("your microphone");
    expect(await call("gameLayouts.remove", { id: "chess" })).toBeNull();
    expect(await call("gameLayouts.use", { id: "racing" })).toBeNull();
    games.chess = { silentIn: ["u-BRB"] };
    expect(await call("gameLayouts.use", { id: "chess" })).toBeNull();
    games.chess = { silentIn: [] };
    onAir("Live");
    expect(await call("gameLayouts.use", { id: "chess" })).toBeNull();
    // Turned down to nothing in this game's mix, and up in the next's.
    mixer.set({ channels: mixer.state().channels.map((c) => (c.id === "mic" ? { ...c, volume: 0 } : c)) });
    games.chess = { volume: 80 };
    expect(await call("gameLayouts.use", { id: "chess" })).toContain("your microphone");
  });

  it("asks when OBS can't say which scene is on, if that mix is heard where this one isn't", async () => {
    const { call, games, mixerOn, fake } = await world();
    mixerOn(["u-BRB"]);
    fake.refuseNotReady(true);
    expect(await call("gameLayouts.use", { id: "chess" })).toBeNull();
    games.chess = { silentIn: [] };
    expect(await call("gameLayouts.use", { id: "chess" })).toContain("OBS didn't answer");
  });
});

describe("what does it later", () => {
  it("asks before a rule is saved that goes where a microphone is heard which is silent elsewhere, or that shows one", async () => {
    const { save, call, rule } = await world();
    expect(await save(goTo("Live"))).toBe(
      'When it runs, it will switch OBS to the scene "Live" (viewers will hear the microphone "Desk mic", which is silent in other scenes). That always needs your yes.',
    );
    expect(await save(show("Console", "Elgato"))).toContain('show "Elgato" in the scene "Console" (viewers will hear "Elgato", and it may be a microphone');
    expect(await save(show("Console", "Talk"))).toContain('viewers will hear the microphone "Desk mic"');
    rule("live", goTo("Live"));
    expect(await save(step("rule.run", { rule: "live" }))).toContain('"Desk mic"');
    expect(await call("commands.setEnabled", { id: "live", enabled: false })).toBeNull();
    expect(
      await call("shows.save", { rev: 1, show: { id: "s1", name: "Friday", parts: [{ id: "p1", name: "Go", things: [{ id: "t1", action: goTo("Live") }] }] } }),
    ).toContain('"Desk mic"');
    for (const harmless of [goTo("BRB"), show("Live", "Picture"), show("Live", "Desk mic", false), step("chat.send", { text: "Hi" })])
      expect(await save(harmless), JSON.stringify(harmless)).toBeNull();
  });

  it("doesn't ask about a microphone that is heard in every scene, and does about one muted only for now", async () => {
    const { save, fake, find, input } = await world();
    fake.inputs = fake.inputs.filter((i) => i.name !== "Desk mic");
    fake.inputs.push(input("Mic/Aux", "wasapi_input_capture"));
    fake.micNames = ["Mic/Aux"];
    expect(await save(goTo("Live"))).toBeNull();
    find("Mic/Aux").muted = true;
    expect(await save(goTo("Live"))).toBeNull();
    const other = await world();
    other.find("Desk mic").muted = true;
    expect(await other.save(goTo("Live"))).toContain('"Desk mic"');
  });

  it("goes by the scenes of the mixer, whose place an OBS source has lost", async () => {
    const { save, mixerOn, mixer } = await world();
    mixerOn(["u-BRB"]);
    expect(await save(goTo("Live"))).toContain("viewers will hear your microphone, which is silent in other scenes");
    mixer.set({ channels: mixer.state().channels.map((c) => ({ ...c, silentIn: [] })) });
    expect(await save(goTo("Live"))).toBeNull();
  });

  it("asks when it can't be told: OBS closed, or no such scene or source yet", async () => {
    const { save } = await world();
    expect(await save(goTo("Gone"))).toContain(
      `switch OBS to the scene "Gone" (ShowSteward can't tell whether viewers would hear a microphone: OBS has no such scene now)`,
    );
    expect(await save(show("Live", "Gone"))).toContain("OBS has no such source in that scene now");
    const closed = await world({ obsOpen: false });
    expect(await closed.save(goTo("Live"))).toContain("ShowSteward can't tell whether viewers would hear a microphone: it isn't connected to OBS");
    expect(await closed.save(show("Live", "Desk mic", false))).toBeNull();
  });
});

describe("what an assistant runs now", () => {
  it("asks before a command, a rule or a part of the show that ends with one heard, taken together", async () => {
    const { run, rule, shows, onAir } = await world();
    rule("live", goTo("Live"));
    rule("brb", goTo("BRB"));
    // Neither does it alone: the group is shown in a scene it then goes to.
    rule("talk", both(show("Console", "Talk"), goTo("Console")));
    expect(await run("commands.run", { target: "live" })).toBe(
      'It will switch OBS to the scene "Live" (viewers will hear the microphone "Desk mic", which is silent now).',
    );
    expect(await run("commands.run", { target: "brb" })).toBeNull();
    expect(await run("rules.run", { target: "talk" })).toContain('switch OBS to the scene "Console" (viewers will hear the microphone "Desk mic"');
    const part = (id: string, action: ActionNode) => ({ id, name: id, things: [{ id: `t-${id}`, action }] });
    shows.shows = [{ show: { id: "s1", name: "Friday", parts: [part("live", goTo("Live")), part("brb", goTo("BRB"))] } }];
    expect(await run("shows.start-end")).toContain('"Desk mic"');
    shows.running = { show: "s1", part: "live" };
    expect(await run("shows.next")).toBeNull();
    // A rule that moves the show on does what its parts do.
    rule("next", step("show.next"));
    expect(await run("rules.run", { target: "next" })).toContain('its parts can let viewers hear a microphone: they change "Live"');
    onAir("Live");
    expect(await run("commands.run", { target: "live" })).toBeNull();
  });

  it("asks before two steps that only together show one", async () => {
    const { run, rule, fake } = await world();
    // Console, with its hidden group, is hidden in the scene on air.
    fake.scenes[2]!.items.push({ sceneItemId: 7, sourceName: "Console", sourceUuid: "u-Console", enabled: false });
    rule("one", show("Console", "Talk"));
    expect(await run("rules.run", { target: "one" })).toBeNull();
    rule("two", both(show("Console", "Talk"), show("BRB", "Console")));
    const why = await run("rules.run", { target: "two" });
    expect(why).toContain('show "Talk" in the scene "Console" (viewers will hear the microphone "Desk mic"');
    expect(why).toContain('show "Console" in the scene "BRB" (viewers will hear the microphone "Desk mic"');
  });

  it("asks before a filter of the Move plugin, which can show others, while a microphone is silent; no other filter asks", async () => {
    const { run, save, find, onAir } = await world();
    find("Picture").filters = [
      { name: "Slide in", kind: "move_source_filter", enabled: false },
      { name: "Red", kind: "color_filter_v2", enabled: false },
    ];
    expect(await run("obs.filter", { target: "Slide in", source: "Picture" }, true)).toContain("the Move plugin's");
    expect(await run("obs.filter", { target: "Slide in", source: "Picture" }, false)).toBeNull();
    expect(await run("obs.filter", { target: "Red", source: "Picture" }, true)).toBeNull();
    expect(await save(step("obs.set-filter", { source: "Picture", filter: "Slide in", to: "on" }))).toContain("the Move plugin's");
    expect(await save(step("obs.set-filter", { source: "Picture", filter: "Red", to: "toggle" }))).toBeNull();
    // Every microphone there is, heard already.
    find("Elgato").kind = "image_source";
    onAir("Live");
    expect(await run("obs.filter", { target: "Slide in", source: "Picture" }, true)).toBeNull();
  });

  it("asks before the panic button, or its Undo, goes to a scene where one is heard; its usual scene doesn't", async () => {
    const { run, panic, asked, onAir } = await world();
    const scene = { id: "scene", kind: "scene", on: true, scene: null as string | null };
    panic.settings.steps = [scene];
    onAir("Live");
    expect(await run("panic.press")).toBeNull();
    onAir("BRB");
    scene.scene = "Chat";
    expect(await run("panic.press")).toBe(`It switches OBS to the scene "Chat". ${HEARD_THERE}`);
    scene.on = false;
    expect(await run("panic.press")).toBeNull();
    const switched = { kind: "scene", status: "done", undo: "none", did: 'Switched to "BRB"', putsBack: 'Back to "Live"' };
    panic.steps = [switched];
    expect(await run("panic.undo")).toBe(`It goes back to the scene "Live". ${HEARD_THERE}`);
    expect(asked.at(-1)?.title).toBe("Undo the panic button");
    // Switched since, it is left alone.
    onAir("Console");
    expect(await run("panic.undo")).toBeNull();
    onAir("BRB");
    panic.steps = [{ ...switched, putsBack: "Stays: it isn't known which scene was on" }];
    expect(await run("panic.undo")).toBeNull();
  });
});
