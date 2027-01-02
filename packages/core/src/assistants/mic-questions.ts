/**
 * What the streamer is asked before an assistant lets viewers hear a microphone without unmuting it (decision record 87): a change
 * of scene, a source shown, a build, a device chosen, another game's mix, a filter that moves other sources, and rules, commands,
 * running orders and the panic button that do any of them. rule-guard.ts puts these in front of the Core's methods and the remote
 * runner; mic-heard.ts says what is heard. Null everywhere: nothing silent would be heard, so nothing is asked.
 */
import { panicScene, type ActionNode, type AppContract, type MethodParamsInput, type Rule } from "@showsteward/protocol";
import {
  cantTell,
  hasItem,
  hasScene,
  heardIn,
  MOVE_WORDS,
  movesOthers,
  openedByShowing,
  openedLater,
  openedScenes,
  openedWords,
  openings,
  openingWords,
  sceneNames,
  someSilent,
  withBuild,
  withDevice,
  withShown,
  withSound,
  type Heard,
  type MicReader,
  type MicsNow,
  type MixerNow,
  type NewDevice,
  type ObsNow,
} from "./mic-heard.js";
import { listed, micKinds, micWords, named, openedBy, stepsIn, type ActionStep } from "./mic-guard.js";
import { buildQuestion } from "./obs-build-tools.js";
import { ToolFailure, type CallCore } from "./tools.js";

export interface MicQuestion {
  title: string;
  why: string;
}
type Params<M extends "obs.setSourceVisible" | "obs.switchScene" | "obsBuild.build" | "obsBuild.arrange" | "obsBuild.chooseDevice"> = MethodParamsInput<
  AppContract,
  M
>;

export interface MicQuestions {
  scene(target: Params<"obs.switchScene">): Promise<MicQuestion | null>;
  shown(params: Params<"obs.setSourceVisible">): Promise<MicQuestion | null>;
  arrange(params: Params<"obsBuild.arrange">): Promise<MicQuestion | null>;
  build(params: Params<"obsBuild.build">): Promise<MicQuestion | null>;
  device(params: Params<"obsBuild.chooseDevice">): Promise<MicQuestion | null>;
  /** The mix of the game that goes on stream; null: Default's. */
  game(to: string | null, title: string): Promise<MicQuestion | null>;
  filter(source: string, filter: string): Promise<MicQuestion | null>;
  /** Setting the panic button off: its scene (null: none is chosen) and the filters it turns on. */
  panic(scene: string | null | undefined, filters: readonly { source: string; filter: string }[]): Promise<MicQuestion | null>;
  /** The scene the panic button's Undo goes back to, in words. */
  panicBack(scene: { to: string | null; back: string | null }): Promise<string | null>;
  /**
   * What each of these steps lets viewers hear: `unmute "Mic" in OBS (viewers will hear that microphone)`, or null. "later": they
   * are saved, to run some other time. "now": they are about to run.
   */
  steps(steps: readonly ActionStep[], rules: readonly Rule[], when: "later" | "now"): Promise<(step: ActionStep, does: string) => string | null>;
}

const sceneOf = (target: Params<"obs.switchScene">): string => ("sceneName" in target ? target.sceneName : target.sceneUuid);
const plain = (heard: readonly Heard[]): { heard: Heard }[] => heard.map((h) => ({ heard: h }));
const SHOW_STEPS: ReadonlySet<string> = new Set(["show.start", "show.next", "show.back"]);
/** A filter step that turns one on, now or when it goes back. */
const turnsOn = ({ action, params }: ActionStep): boolean => action === "obs.set-filter" && (params.to !== "off" || params.backAfterMs !== undefined);
const shows = ({ action, params }: ActionStep): boolean => action === "obs.set-source-visible" && params.visible !== false;
const text = (value: unknown): string => (typeof value === "string" ? value : "");

export function createMicQuestions(call: CallCore, mics: MicReader): MicQuestions {
  /** OBS as it is. With OBS closed none of it can be changed, so the assistant is told that instead. */
  async function open(): Promise<MicsNow> {
    const read = await mics.read();
    if (read.closed) throw new ToolFailure(read.advice);
    return read;
  }
  const untold = (title: string, { why }: MicsNow): MicQuestion => ({ title, why: `${cantTell(why)}.` });

  /** Asks about a change to what is in OBS's scenes. */
  async function changed(title: string, change: (now: ObsNow) => ObsNow): Promise<MicQuestion | null> {
    const read = await open();
    if (!read.obs) return untold(title, read);
    const opened = openedScenes(read.mixer, read.obs, change(read.obs));
    return opened.length > 0 ? { title, why: openingWords(opened) } : null;
  }

  /** `Viewers will hear …`, or null, for a switch to this scene as things are. One OBS doesn't have: the method says so. */
  async function switching(scene: string): Promise<string | null> {
    const read = await open();
    if (!read.obs) return `${cantTell(read.why)}.`;
    if (!hasScene(read.obs, scene)) return null;
    const opened = openings(heardIn(read.obs, read.mixer, read.obs.onAir), heardIn(read.obs, read.mixer, scene));
    return opened.length > 0 ? openingWords(plain(opened)) : null;
  }

  async function moving(source: string, filter: string): Promise<string | null> {
    if (!movesOthers((await mics.filterKind(source, filter)) ?? "")) return null;
    const read = await mics.read();
    return !read.obs || someSilent(read.obs, read.mixer) ? `Viewers may hear a microphone that is silent now: ${MOVE_WORDS}.` : null;
  }

  /** The devices OBS has of a kind, as the build and its choice see them (../obs-build/builder.ts). Null: OBS has no source to read them from. */
  async function devicesOf(kind: "webcam" | "microphone"): Promise<{ name: string; value: string | number }[] | null> {
    const found = await call("obsBuild.devices", { kind }).catch(() => null);
    return found?.from ? found.devices : null;
  }
  const valueOf = (devices: { name: string; value: string | number }[] | null, wanted: string | number): string => {
    const name = String(wanted).trim().toLowerCase();
    return String(devices?.find((d) => d.name.trim().toLowerCase() === name)?.value ?? wanted);
  };

  /** What these steps may let viewers hear some other time, by step. */
  async function later(steps: readonly ActionStep[], read: MicsNow): Promise<Map<ActionStep, string>> {
    const found = new Map<ActionStep, string>();
    for (const step of steps) {
      const { action, params } = step;
      if (turnsOn(step)) {
        const kind = await mics.filterKind(text(params.source), text(params.filter));
        if (kind === null) found.set(step, cantTell(read.obs ? "OBS has no such filter now" : read.why, "what that filter does to a microphone"));
        else if (movesOthers(kind)) found.set(step, MOVE_WORDS);
        continue;
      }
      if (!read.obs) {
        found.set(step, cantTell(read.why));
        continue;
      }
      const scene = text(params.scene);
      if (!hasScene(read.obs, scene)) found.set(step, cantTell("OBS has no such scene now"));
      else if (action === "obs.switch-scene") {
        const opened = openedLater(read.obs, read.mixer, scene);
        if (opened.length > 0) found.set(step, openedWords(opened, "in other scenes"));
      } else if (!hasItem(read.obs, scene, text(params.source))) found.set(step, cantTell("OBS has no such source in that scene now"));
      else {
        const opened = openedByShowing(read.obs, read.mixer, scene, text(params.source));
        if (opened.length > 0) found.set(step, openedWords(opened, null));
      }
    }
    return found;
  }

  /**
   * The same for steps about to run. Waits, choices and conditions aren't followed: it is as if each one that could make something
   * heard has been done, in any scene they go to.
   */
  async function atOnce(steps: readonly ActionStep[], all: readonly ActionStep[], read: MicsNow): Promise<Map<ActionStep, string>> {
    const found = new Map<ActionStep, string>();
    const { obs } = read;
    for (const step of steps.filter(turnsOn)) {
      const kind = await mics.filterKind(text(step.params.source), text(step.params.filter));
      if (kind !== null && movesOthers(kind) && (!obs || someSilent(obs, read.mixer))) found.set(step, MOVE_WORDS);
    }
    const placed = steps.filter((step) => !turnsOn(step));
    if (!obs) {
      for (const step of placed) found.set(step, cantTell(read.why));
      return found;
    }
    const before = heardIn(obs, read.mixer, obs.onAir);
    const after = (showing: (step: ActionStep) => boolean): { now: ObsNow; mixer: MixerNow } =>
      all.reduce<{ now: ObsNow; mixer: MixerNow }>(
        (so, step) => {
          if (shows(step) && !showing(step)) return so;
          if (shows(step)) return { ...so, now: withShown(so.now, text(step.params.scene), text(step.params.source), true) };
          const source = openedBy(step);
          return source === undefined ? so : withSound(so.now, so.mixer, source);
        },
        { now: obs, mixer: read.mixer },
      );
    const done = after(() => true);
    const goesTo = all
      .filter((s) => s.action === "obs.switch-scene")
      .map((s) => text(s.params.scene))
      .filter((s) => hasScene(obs, s));
    for (const step of placed.filter((s) => s.action === "obs.switch-scene")) {
      const scene = text(step.params.scene);
      const opened = hasScene(obs, scene) ? openings(before, heardIn(done.now, done.mixer, scene)) : [];
      if (opened.length > 0) found.set(step, openedWords(opened, "now"));
    }
    /** What is heard in one of those scenes only because these are shown. */
    const none = after(() => false);
    const byShowing = (showing: (step: ActionStep) => boolean): Heard[] => {
      const so = after(showing);
      const opened = [obs.onAir, ...goesTo].flatMap((scene) => {
        const without = [...before, ...heardIn(none.now, none.mixer, scene)];
        return openings(without, heardIn(so.now, so.mixer, scene), true);
      });
      return opened.filter((h, i) => opened.findIndex((o) => o.key === h.key) === i);
    };
    const showing = placed.filter(shows);
    const each = new Map(showing.map((step) => [step, byShowing((other) => other === step)] as const));
    // One that is heard only when several are shown, such as a hidden source in a hidden group, is said beside each.
    const together = byShowing(() => true).filter((h) => ![...each.values()].flat().some((o) => o.key === h.key));
    for (const [step, own] of each) if (own.length + together.length > 0) found.set(step, openedWords([...own, ...together], "now"));
    return found;
  }

  async function steps(all: readonly ActionStep[], rules: readonly Rule[], when: "later" | "now"): Promise<(step: ActionStep, does: string) => string | null> {
    // OBS is asked what its sources are only when a step may unmute one.
    const kindOf = all.some((step) => openedBy(step) !== undefined) ? await micKinds(call, mics.mixSource()) : null;
    const placed = all.filter((step) => step.action === "obs.switch-scene" || shows(step) || turnsOn(step));
    const read = placed.length > 0 ? await mics.read() : null;
    const opened = read ? await (when === "now" ? atOnce(placed, all, read) : later(placed, read)) : new Map<ActionStep, string>();
    // Moving the running order on does what its parts do, whichever is next by then.
    let parts: string[] = [];
    if (all.some((step) => SHOW_STEPS.has(step.action))) {
      const trees: ActionNode[] = (await call("shows.get", {})).shows.flatMap((s) => s.show.parts.flatMap((p) => p.things.map((t) => t.action)));
      const inside = stepsIn(trees, rules).filter((step) => !SHOW_STEPS.has(step.action));
      const words = await steps(inside, rules, "later");
      parts = inside.filter((step) => words(step, "") !== null).map((step) => named(step.params.scene ?? step.params.input ?? step.params.source));
    }
    return (step, does) => {
      if (SHOW_STEPS.has(step.action) && parts.length > 0)
        return `${does} (its parts can let viewers hear a microphone: they change ${listed([...new Set(parts)])})`;
      const mic = opened.get(step);
      if (mic !== undefined) return `${does} (${mic})`;
      return kindOf ? micWords(step, does, kindOf) : null;
    };
  }

  return {
    async scene(target) {
      const scene = sceneOf(target);
      const why = await switching(scene);
      if (why === null) return null;
      const name = (await mics.read()).obs?.scenes.find((s) => s.uuid === scene)?.name ?? scene;
      return { title: `Switch OBS to the scene ${named(name, 120)}`, why };
    },
    async shown(params) {
      if (!params.visible) return null;
      const item = "sourceName" in params ? params.sourceName : params.sceneItemId;
      const title = typeof item === "string" ? `Show ${named(item, 120)} in OBS` : "Show a source in OBS";
      return changed(title, (now) => withShown(now, sceneOf(params), item, true));
    },
    async arrange({ scene, source, visible, restore }) {
      if (visible !== true && restore?.to.visible !== true) return null;
      return changed(`Show ${named(source, 120)} in OBS`, (now) => withShown(now, scene, source, true));
    },
    async build({ scenes }) {
      const uses = (kind: "webcam" | "microphone"): boolean => scenes.some((s) => s.sources.some((x) => x.kind === kind && x.hidden !== true));
      if (!uses("webcam") && !uses("microphone") && !scenes.some((s) => s.sources.some((x) => x.kind === "existing" && x.hidden !== true))) return null;
      const [webcams, microphones] = await Promise.all([uses("webcam") ? devicesOf("webcam") : null, uses("microphone") ? devicesOf("microphone") : null]);
      // As the build decides it: the one named, else the only one there is; with several it is left hidden until one is chosen.
      const deviceOf: NewDevice = (kind, wanted) => {
        const devices = kind === "webcam" ? webcams : microphones;
        if (wanted !== undefined) return { device: valueOf(devices, wanted) };
        if (devices === null) return { device: "a new one" };
        if (devices.length === 0) return kind === "microphone" ? { device: "default" } : null;
        return devices.length === 1 ? { device: String(devices[0]!.value) } : null;
      };
      const there = (await mics.read()).obs?.scenes.map((s) => s.name) ?? [];
      const ownScenes = scenes.map((s) => s.name).filter((name) => there.includes(name));
      return changed(buildQuestion(scenes, { ownScenes, shows: [] }), (now) => withBuild(now, scenes, deviceOf));
    },
    async device({ source, device }) {
      if (device === null) return null;
      const kind = (await micKinds(call, mics.mixSource()))(source);
      const devices = kind === "mic" ? await devicesOf("microphone") : null;
      return changed(`Use ${named(String(device), 120)} for ${named(source, 120)} in OBS`, (now) => withDevice(now, source, valueOf(devices, device)));
    },
    async game(to, title) {
      const read = await mics.read();
      if (!read.mixer.on) return null;
      // One that has stopped goes on with that mix when it is back.
      const was: MixerNow = { ...read.mixer, carrying: true };
      const is: MixerNow = { ...was, inputs: mics.inputsFor(to) };
      if (read.obs) {
        const opened = openings(heardIn(read.obs, was, read.obs.onAir), heardIn(read.obs, is, read.obs.onAir), true);
        return opened.length > 0 ? { title, why: openingWords(plain(opened)) } : null;
      }
      const louder = is.inputs.some((c) => {
        const before = was.inputs.find((b) => b.id === c.id);
        return !c.muted && c.volume > 0 && (!before || before.volume === 0 || before.silentIn.some((s) => !c.silentIn.includes(s)));
      });
      return louder ? { title, why: `${cantTell(read.why)}. In that game's mix it is heard where it is silent now.` } : null;
    },
    async filter(source, filter) {
      const why = await moving(source, filter);
      return why === null ? null : { title: `Turn on the filter ${named(filter, 120)} on ${named(source, 120)} in OBS`, why };
    },
    async panic(scene, filters) {
      const read = await mics.read();
      // Its other steps are done all the same, and OBS's can't be.
      if (read.closed) return null;
      const to = scene === undefined ? null : panicScene(scene, read.obs ? sceneNames(read.obs) : []);
      const switched = to !== null || (scene === null && !read.obs) ? await switching(to ?? "") : null;
      const moved = await Promise.all(filters.map((f) => moving(f.source, f.filter)));
      const why = [
        ...(switched ? [`${to === null ? "It switches scene" : `It switches OBS to the scene ${named(to, 120)}`}. ${switched}`] : []),
        ...new Set(moved.flatMap((m) => m ?? [])),
      ];
      return why.length > 0 ? { title: "Set off the panic button", why: why.join(" ") } : null;
    },
    async panicBack({ to, back }) {
      const read = await mics.read();
      if (read.closed) return null;
      if (back === null) return `${cantTell("it doesn't say which scene it goes back to")}.`;
      // Undo leaves the scene alone once it has been switched since.
      const onAir = read.obs?.scenes.find((s) => s.uuid === read.obs?.onAir)?.name;
      if (to !== null && onAir !== undefined && onAir !== to) return null;
      const why = await switching(back);
      return why === null ? null : `It goes back to the scene ${named(back, 120)}. ${why}`;
    },
    steps,
  };
}
