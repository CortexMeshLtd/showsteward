/**
 * The overlay, its layouts, layout groups and game layouts for tests: the real overlay module, OBS module, source keeper
 * and sources, wired as the Core wires them, talking to the in-memory fake OBS on fake time.
 */
import { appContract, type GameLayoutsState, type OverlayLayoutsState, type OwnTheme, type StreamEvent } from "@showsteward/protocol";
import { expect } from "vitest";
import { createObs, obsArea } from "../../obs/index.js";
import { createFakeObs, createFakeTime } from "../../obs/testing.js";
import { createLayoutSources, createObsSources, createSourceKeeper, createViewSources, type ObsSources } from "../../obs-sources/index.js";
import { silentLogger } from "../../ports/index.js";
import { createMemorySecretStore } from "../../secrets/index.js";
import { createMemoryFileSystem, createSettings, type SettingsFileSystem } from "../../settings/index.js";
import { FORMER_OVERLAY_SETTINGS, layoutsFromOne, overlayLayoutArea, parseOverlaySettings, type OverlaySettings as SavedOverlay } from "../area.js";
import { createGameLayouts, type GameLayouts } from "../game-layouts.js";
import { createOverlay } from "../overlay.js";
import { createSceneLayouts, type SceneLayouts } from "../scene-layouts.js";
import { overlayScenesArea } from "../scenes-area.js";
import { createOverlayTheme, overlayThemeArea } from "../theme.js";
import { overlayViewsArea } from "../views-area.js";

export const PAGE = "http://127.0.0.1:7420/overlay/";
/** The overlay a new copy starts with, each layout having its own source. */
export const OWN = { ...FORMER_OVERLAY_SETTINGS, perLayout: true };

export async function setup(options: { connect?: boolean; fs?: SettingsFileSystem; before?: unknown; saved?: SavedOverlay } = {}) {
  const time = createFakeTime();
  const fake = createFakeObs();
  const areas = [obsArea, overlayLayoutArea, overlayScenesArea, overlayViewsArea, overlayThemeArea];
  const settings = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas, fs: options.fs ?? createMemoryFileSystem() });
  await settings.open();
  if (!options.fs || options.saved || options.before)
    await settings.set(overlayLayoutArea, options.before ? parseOverlaySettings(layoutsFromOne(options.before)) : (options.saved ?? OWN));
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
  /** What each page was last sent, by overlay name. */
  const pages = new Map<string, unknown>();
  /** Every message a page was sent, with the layout and the theme it had. */
  const sent: { page: string; layout: string | undefined; theme: string }[] = [];
  /** The feed events sent, with the page each went to. */
  const events: { page: string | undefined; event: StreamEvent }[] = [];
  /** The streamer's own themes there are. */
  const ownThemes: OwnTheme[] = [];
  const theme = createOverlayTheme({ settings, alertsIn: () => new Map(), logger: silentLogger, ownThemes: () => ownThemes });
  const overlay = createOverlay({
    settings,
    bus: { subscribe: () => () => undefined },
    publishState: (name, state) => {
      pages.set(name, state);
      sent.push({ page: name, layout: state.layout.id, theme: theme.get().theme });
    },
    publishEvent: (event, page) => void events.push({ page, event }),
    clock: time.clock,
    logger: silentLogger,
  });
  let shared: string[] = [];
  const oldSource = createObsSources({
    obs,
    overlayUrl: () => PAGE,
    logger: silentLogger,
    memory: { list: () => shared, add: (u) => void (shared = [u, ...shared]), forget: (u) => void (shared = shared.filter((x) => x !== u)) },
  });
  // Kept in the settings, as the Core keeps it: the same PC remembers the sources it made.
  let made: { uuid: string; number: number }[] = settings.get(overlayScenesArea).made;
  const remember = (next: typeof made): void => {
    made = next;
    void settings.update(overlayScenesArea, (s) => ({ ...s, made: next }));
  };
  const layoutSources = createLayoutSources({
    obs,
    addressOf: (n) => `${PAGE}${n}`,
    made: {
      list: () => made,
      add: (uuid, number) => remember([...made, { uuid, number }]),
      forget: (uuid) => remember(made.filter((m) => m.uuid !== uuid)),
    },
    asleep: (parent, item) => settings.get(overlayScenesArea).asleep.some((a) => a.parent === parent && a.item === item),
    sharedUuids: () => shared,
    logger: silentLogger,
  });
  const views = createViewSources({ obs, pageUrl: () => PAGE, logger: silentLogger });
  const sources: ObsSources = {
    plan: () => layouts.sources!.plan(),
    onAir: () => layouts.sources!.onAir(),
    ensure: (o) => layouts.sources!.ensure(o),
    remove: () => layouts.sources!.remove(),
  };
  let remembered: string[] = [];
  const keeper = createSourceKeeper({
    obs,
    sources,
    scenes: { get: () => remembered, set: (uuids) => void (remembered = [...uuids]) },
    clock: time.clock,
    logger: silentLogger,
    publish: (check) => layouts.checked(check),
    schedule: time.schedule,
  });
  const published: OverlayLayoutsState[] = [];
  let n = 0;
  const layouts: SceneLayouts = createSceneLayouts({
    settings,
    overlay,
    obs,
    sources: oldSource,
    layoutSources,
    keeper,
    views,
    pageUrl: () => PAGE,
    layoutUrl: (number) => `${PAGE}${number}`,
    answering: () => false,
    publish: (state) => published.push(state),
    looked: () => games.refresh(),
    newId: () => `new${++n}`,
    clock: () => time.clock.now().getTime(),
    logger: silentLogger,
    schedule: time.schedule,
  });
  /** Every state of the groups and games the windows were told. */
  const told: GameLayoutsState[] = [];
  const games: GameLayouts = createGameLayouts({
    overlay,
    scenes: layouts,
    theme,
    ownThemes: () => ownThemes,
    publish: (state) => told.push(state),
    newId: () => `made${++n}`,
    logger: silentLogger,
  });
  overlay.start();
  // As the Core wires it.
  theme.subscribe(() => overlay.republish());
  settings.onReplaced((areas) => void games.replaced(areas));
  keeper.start();
  layouts.start();
  games.start();
  const settle = () => time.advance(3_000);
  const connect = async () => {
    await obs.start();
    await settle();
  };
  if (options.connect !== false) await connect();
  const handlers = { ...layouts.handlers, ...games.handlers };
  type Handlers = typeof handlers;
  /** A method's answer, which must fit the contract. OBS answers on fake time, so time moves while it is waited for. */
  const call = async <M extends keyof Handlers>(method: M, params: Parameters<Handlers[M]>[0]) => {
    let done = false;
    const answer = Promise.resolve((handlers[method] as (p: unknown) => unknown)(params)).finally(() => (done = true));
    answer.catch(() => undefined);
    for (let i = 0; i < 200 && !done; i++) await time.advance(1);
    const result = await answer;
    expect(appContract.spec.methods[method].result.safeParse(result).error).toBeUndefined();
    await settle();
    return result as Awaited<ReturnType<Handlers[M]>>;
  };
  const scene = (name: string) => fake.scenes.find((s) => s.name === name)!;
  const ref = (name: string) => ({ name, uuid: scene(name).uuid });
  const given = () => Object.fromEntries(layouts.state().scenes.map((s) => [s.name, s.layout]));
  const goTo = async (name: string) => {
    await obs.call("SetCurrentProgramScene", { sceneName: name });
    await settle();
  };
  const browsers = () => fake.inputs.filter((i) => i.kind === "browser_source").map((i) => i.name);
  /** The browser sources in a scene, bottom first. */
  const holding = (sceneName: string) =>
    scene(sceneName)
      .items.filter((i) => fake.inputs.some((x) => x.uuid === i.sourceUuid && x.kind === "browser_source"))
      .map((i) => i.sourceName);
  const input = (name: string) => fake.inputs.find((i) => i.name === name)!;
  /** The streamer adds a browser source by hand. */
  const addByHand = (sceneName: string, inputName: string, url: string) => {
    const uuid = `hand-${inputName}`;
    if (!fake.inputs.some((i) => i.uuid === uuid))
      fake.inputs.push({ name: inputName, uuid, kind: "browser_source", settings: { url, width: 1920, height: 1080 }, muted: false } as never);
    scene(sceneName).items.push({
      sceneItemId: scene(sceneName).items.length + 500,
      sourceName: inputName,
      sourceUuid: uuid,
      enabled: true,
      transform: { positionX: 7, scaleX: 0.5 },
    });
  };
  /** OBS says nothing about a source added by hand here: the keeper is asked to look again. */
  const reread = async () => {
    await keeper.checkNow();
    await settle();
  };
  return {
    time,
    fake,
    settings,
    obs,
    overlay,
    layouts,
    games,
    theme,
    ownThemes,
    pages,
    sent,
    events,
    told,
    published,
    call,
    scene,
    ref,
    given,
    goTo,
    connect,
    settle,
    browsers,
    holding,
    input,
    addByHand,
    reread,
  };
}
