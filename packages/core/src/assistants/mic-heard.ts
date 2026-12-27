/**
 * Whether viewers hear a microphone now, and whether they would after a change: the one place that says so, for every way an
 * assistant has of changing what is on stream (decision record 87; lessons 24 and 254). rule-guard.ts asks the streamer first.
 *
 * It is asked about only when a microphone goes from silent to heard. One that is heard before and after a change of scene, or
 * silent after it, is never asked about.
 *
 * What is heard in a scene, as far as OBS tells: its audio inputs for every scene (Settings, Audio) and what is showing in it,
 * groups and nested scenes included, less what is muted, at 0, monitored only or on no track. "ShowSteward Mix" carries the mixer's
 * microphones, less those that are muted, at 0 or silent in that scene (decision 81).
 *
 * Two sources with the same microphone chosen in them are one microphone. A webcam or capture card may have one or not, and OBS
 * doesn't say which (`maybe`): it counts as one unless a microphone that is known is heard both before and after.
 *
 * What can't be told asks, and says what couldn't be told (lesson 31).
 */
import { MIX_SOURCE_NAME, mixerIsInput, type MixerChannel, type ObsBuildParams } from "@showsteward/protocol";
import type { MixerCore } from "../mixer/index.js";
import { MONITORING, readMonitoring, type Obs, type ObsData } from "../obs/index.js";
import { inputsIn, notConnectedWords, sceneItemsOf, scenesIn, str } from "../obs-sources/index.js";
import { listed, micKindOf, named, type MicKind } from "./mic-guard.js";

// ---------------------------------------------------------------- how things are

/** An input of OBS's that may carry a microphone. */
export interface SoundSource {
  uuid: string;
  name: string;
  /** "mix": "ShowSteward Mix", with the mixer's microphones in it. */
  kind: Exclude<MicKind, "no">;
  /** The microphone chosen in it; null: OBS doesn't say. */
  device: string | null;
  /** Muted, or its slider at 0. Null: OBS didn't say. */
  silent: boolean | null;
  /** Monitored only, or on no track: viewers never hear it, muted or not. */
  never: boolean;
  /** One of OBS's own for every scene. */
  everywhere: boolean;
}
export interface SceneSource {
  id: number;
  uuid: string;
  name: string;
  shown: boolean;
}
/** A scene, or a group in one. */
export interface SceneNow {
  uuid: string;
  name: string;
  group: boolean;
  items: SceneSource[];
}
export interface ObsNow {
  /** The scene on air, by UUID. */
  onAir: string | null;
  scenes: SceneNow[];
  sources: SoundSource[];
}
export interface MixerNow {
  on: boolean;
  /** Viewers hear it now: it is on and running. */
  carrying: boolean;
  /** Its microphones and capture cards. */
  inputs: readonly MixerChannel[];
  /** The OBS sources it has taken the place of, muted by it. */
  replaces: readonly string[];
  /** Scenes the streamer took its source out of, by name. One made just now is given it. */
  without: readonly string[];
}
export interface MicsNow {
  /** Null: it couldn't be read, and `why` says so. */
  obs: ObsNow | null;
  /** OBS isn't connected, so nothing in it can be changed either. */
  closed: boolean;
  /** "it isn't connected to OBS", after "ShowSteward can't tell …: ". */
  why: string;
  /** What to do about it, for the assistant. */
  advice: string;
  mixer: MixerNow;
}

export interface MicReader {
  read(): Promise<MicsNow>;
  /** The mixer's microphones and capture cards as a game's mix would set them. */
  inputsFor(game: string | null): readonly MixerChannel[];
  /** OBS's kind of this filter; null: there is no such filter now, or OBS can't be asked. */
  filterKind(source: string, filter: string): Promise<string | null>;
  /** "ShowSteward Mix" in OBS, by UUID. */
  mixSource(): string | null;
}

export interface MicReaderDeps {
  /** Null when this copy runs without OBS. */
  obs: Pick<Obs, "state" | "call"> | null;
  mixer: Pick<MixerCore, "state" | "carrying" | "inputsFor" | "sourceUuid">;
}

export function createMicReader({ obs, mixer }: MicReaderDeps): MicReader {
  const isMix = (input: { uuid: string; name: string }): boolean => input.uuid === mixer.sourceUuid() || input.name === MIX_SOURCE_NAME;

  async function readSource(
    live: Pick<Obs, "call">,
    input: { uuid: string; name: string; kind: string },
    special: ReadonlySet<string>,
  ): Promise<SoundSource[]> {
    const kind = isMix(input) ? "mix" : micKindOf(input.kind);
    if (kind === "no") return [];
    const inputUuid = input.uuid;
    /** One that OBS doesn't answer is not known, and the rest still are. */
    const ask = (request: string): Promise<ObsData | null> => live.call(request, { inputUuid }).catch(() => null);
    const [mute, volume, tracks, settings, monitoring] = await Promise.all([
      ask("GetInputMute"),
      ask("GetInputVolume"),
      ask("GetInputAudioTracks"),
      ask("GetInputSettings"),
      readMonitoring(live, { inputUuid }).catch(() => null),
    ]);
    const set = (settings?.inputSettings ?? {}) as Record<string, unknown>;
    // A webcam or capture card told to use another microphone says which.
    const own = kind === "maybe" && set.use_custom_audio_device === true && str(set.audio_device_id) !== "" ? str(set.audio_device_id) : null;
    const on = Object.values((tracks?.inputAudioTracks ?? {}) as Record<string, unknown>);
    const quiet = mute?.inputMuted === true || volume?.inputVolumeMul === 0;
    return [
      {
        uuid: inputUuid,
        name: input.name,
        kind: own === null ? kind : "mic",
        device: own ?? (kind === "mic" && settings !== null ? str(set.device_id) || "default" : null),
        silent: quiet ? true : typeof mute?.inputMuted === "boolean" && typeof volume?.inputVolumeMul === "number" ? false : null,
        never: monitoring === MONITORING.only || (on.length > 0 && on.every((track) => track === false)),
        everywhere: special.has(input.name),
      },
    ];
  }

  async function readObs(live: Pick<Obs, "call">): Promise<ObsNow> {
    const call = (request: string, data?: ObsData): Promise<ObsData> => live.call(request, data);
    const [list, inputs, global] = await Promise.all([call("GetSceneList"), call("GetInputList"), call("GetSpecialInputs")]);
    const read = async (uuid: string, name: string, group: boolean): Promise<SceneNow[]> => {
      const items = (await sceneItemsOf(call, uuid, group)).map((item) => ({
        id: Number(item.sceneItemId),
        uuid: str(item.sourceUuid),
        name: str(item.sourceName),
        shown: item.sceneItemEnabled !== false,
        group: item.isGroup === true,
      }));
      const groups = await Promise.all(items.filter((i) => i.group).map((i) => read(i.uuid, i.name, true)));
      return [{ uuid, name, group, items: items.map(({ group: _group, ...item }) => item) }, ...groups.flat()];
    };
    const special = new Set(Object.values(global).filter((name) => typeof name === "string"));
    const [scenes, sources] = await Promise.all([
      Promise.all(scenesIn(list).map(({ uuid, name }) => read(uuid, name, false))),
      Promise.all(inputsIn(inputs).map((input) => readSource(live, input, special))),
    ]);
    return { onAir: str(list.currentProgramSceneUuid) || null, scenes: scenes.flat(), sources: sources.flat() };
  }

  return {
    async read() {
      const state = mixer.state();
      const now: Omit<MicsNow, "obs" | "why"> = {
        closed: obs?.state().status !== "connected",
        advice: notConnectedWords(obs?.state()),
        mixer: {
          on: state.on,
          carrying: mixer.carrying(),
          inputs: state.channels.filter(mixerIsInput),
          replaces: state.replaces,
          without: state.missingScenes,
        },
      };
      if (!obs || now.closed) return { ...now, obs: null, why: "it isn't connected to OBS" };
      const read = await readObs(obs).catch(() => null);
      return { ...now, obs: read, why: read ? "" : "OBS didn't answer" };
    },
    inputsFor: (game) => mixer.inputsFor(game),
    async filterKind(source, filter) {
      const answer = await obs?.call("GetSourceFilterList", { sourceName: source }).catch(() => null);
      const filters = Array.isArray(answer?.filters) ? (answer.filters as ObsData[]) : [];
      return str(filters.find((f) => f.filterName === filter)?.filterKind) || null;
    },
    mixSource: () => mixer.sourceUuid(),
  };
}

// ---------------------------------------------------------------- what is heard

/** A microphone, or what may be one, that viewers hear in a scene. */
export interface Heard {
  /** Which microphone it is: the same one in another source is the same. */
  key: string;
  /** `the microphone "Mic/Aux"`, "your microphone", `"Webcam"`. */
  words: string;
  /** A webcam or capture card, which may have a microphone or not. */
  maybe: boolean;
  /** False: OBS didn't say whether it is muted. */
  sure: boolean;
  /** The source it comes through. */
  via: string;
}

const sceneBy = (now: ObsNow, ref: string): SceneNow | undefined =>
  now.scenes.find((s) => !s.group && s.uuid === ref) ?? now.scenes.find((s) => !s.group && s.name === ref);
/** The scene or group an item shows, if it is one. */
const inside = (now: ObsNow, item: SceneSource): SceneNow | undefined =>
  now.scenes.find((s) => s.uuid === item.uuid) ?? now.scenes.find((s) => s.name === item.name);
const sourceOf = (now: ObsNow, item: Pick<SceneSource, "uuid" | "name">): SoundSource | undefined =>
  now.sources.find((s) => s.uuid === item.uuid) ?? now.sources.find((s) => s.name === item.name);

/**
 * What viewers hear with this scene on air (null: no scene is known, so only what is in every one). `anyMute`: whether it is muted
 * or at 0 is left out, for something that happens later. What the mixer has taken the place of stays muted, and so does what may
 * have no microphone at all.
 */
export function heardIn(now: ObsNow, mixer: MixerNow, scene: string | null, anyMute = false): Heard[] {
  const found = new Map<string, Heard>();
  const add = (heard: Heard): void => {
    if (!found.has(heard.key) || (!found.get(heard.key)!.sure && heard.sure)) found.set(heard.key, heard);
  };
  function addMixer(sure: boolean, via: string): void {
    if (!(anyMute ? mixer.on : mixer.carrying)) return;
    for (const channel of mixer.inputs) {
      if (!anyMute && (channel.muted || channel.volume === 0)) continue;
      if (scene !== null && channel.silentIn.includes(scene)) continue;
      add({
        key: `device ${channel.device?.id ?? "default"}`,
        words: channel.kind === "mic" ? "your microphone" : `the microphone or capture card ${named(channel.device?.name ?? channel.name)}`,
        maybe: false,
        sure,
        via,
      });
    }
  }
  function addSource(source: SoundSource): void {
    if (source.never) return;
    const anyway = anyMute && source.kind !== "maybe" && !mixer.replaces.includes(source.name);
    if (!anyway && source.silent === true) return;
    const sure = anyway || source.silent === false;
    if (source.kind === "mix") return addMixer(sure, source.uuid);
    const maybe = source.kind === "maybe";
    add({
      key: source.device === null ? `source ${source.uuid}` : `device ${source.device}`,
      words: maybe ? named(source.name) : `the microphone ${named(source.name)}`,
      maybe,
      sure,
      via: source.uuid,
    });
  }
  const seen = new Set<string>();
  let hasMix = false;
  function visit(at: SceneNow): void {
    if (seen.has(at.uuid)) return;
    seen.add(at.uuid);
    for (const item of at.items) {
      const source = sourceOf(now, item);
      if (source?.kind === "mix") hasMix = true;
      if (!item.shown) continue;
      const more = inside(now, item);
      if (more) visit(more);
      else if (source) addSource(source);
    }
  }
  for (const source of now.sources) if (source.everywhere) addSource(source);
  const start = scene === null ? undefined : sceneBy(now, scene);
  if (start) visit(start);
  // A scene made just now is given ShowSteward Mix in a moment.
  if (start && !hasMix && !mixer.without.includes(start.name)) {
    const mix = now.sources.find((s) => s.kind === "mix");
    if (mix) addSource(mix);
    else addMixer(false, "mix");
  }
  return [...found.values()];
}

/** What is heard after and wasn't before. `every`: what may have a microphone counts too when one that is known is heard all along. */
export function openings(before: readonly Heard[], after: readonly Heard[], every = false): Heard[] {
  // One that OBS didn't answer for is as muted, or not, after as it was before.
  const was = (a: Heard): boolean => before.some((b) => b.key === a.key && (b.sure || b.via === a.via));
  const fresh = after.filter((a) => !was(a));
  const stays = after.some((a) => !a.maybe && a.sure && before.some((b) => b.key === a.key && b.sure));
  return every || !stays ? fresh : fresh.filter((a) => !a.maybe);
}

// ---------------------------------------------------------------- changes, each on a copy

const changeScene = (now: ObsNow, scene: string, items: (all: SceneSource[]) => SceneSource[]): ObsNow => {
  const target = sceneBy(now, scene);
  return { ...now, scenes: now.scenes.map((s) => (s === target ? { ...s, items: items(s.items) } : s)) };
};
/** A source of a scene shown or hidden, by its name or by its item in that scene. */
export const withShown = (now: ObsNow, scene: string, item: string | number, shown: boolean): ObsNow =>
  changeScene(now, scene, (all) => all.map((i) => ((typeof item === "number" ? i.id === item : i.name === item) ? { ...i, shown } : i)));

/** A source unmuted and turned up. One the mixer has taken the place of is unmuted in the mixer. */
export function withSound(now: ObsNow, mixer: MixerNow, source: unknown): { now: ObsNow; mixer: MixerNow } {
  const hit = now.sources.find((s) => s.name === source || s.uuid === source);
  if (!hit) return { now, mixer };
  if (mixer.replaces.includes(hit.name)) return { now, mixer: { ...mixer, inputs: mixer.inputs.map((c) => ({ ...c, muted: false })) } };
  return { now: { ...now, sources: now.sources.map((s) => (s === hit ? { ...s, silent: false } : s)) }, mixer };
}

/** A microphone a build makes, once its device is known. Null: it is left hidden until one is chosen. */
export type NewDevice = (kind: "webcam" | "microphone", device: string | undefined) => { device: string | null } | null;

/** OBS with what a build makes. Only what may carry a microphone is put in. */
export function withBuild(now: ObsNow, scenes: ObsBuildParams["scenes"], deviceOf: NewDevice): ObsNow {
  let next: ObsNow = { ...now, sources: [...now.sources], scenes: [...now.scenes] };
  // Every scene first: one may be shown in another.
  for (const { name } of scenes) if (!sceneBy(next, name)) next.scenes.push({ uuid: `new ${name}`, name, group: false, items: [] });
  scenes.forEach((scene, at) =>
    scene.sources.forEach((source, n) => {
      if (source.hidden === true) return;
      const uuid = `new ${at} ${n}`;
      let name = source.source ?? "";
      if (source.kind === "webcam" || source.kind === "microphone") {
        const mic = deviceOf(source.kind, source.device);
        if (!mic) return;
        name = source.name ?? (source.kind === "webcam" ? "Webcam" : "Microphone");
        const kind = source.kind === "webcam" ? "maybe" : "mic";
        next.sources.push({ uuid, name, kind, device: kind === "mic" ? mic.device : null, silent: false, never: false, everywhere: false });
      } else if (source.kind !== "existing") return;
      // By name, as the build finds one that is there already.
      const there = source.kind === "existing" ? (next.sources.find((s) => s.name === name)?.uuid ?? sceneBy(next, name)?.uuid) : uuid;
      if (there !== undefined) next = changeScene(next, scene.name, (all) => [...all, { id: -1, uuid: there, name, shown: true }]);
    }),
  );
  return next;
}

/** A source that has been given another device and is shown in every scene it is in. */
export function withDevice(now: ObsNow, source: string, device: string | null): ObsNow {
  const hit = now.sources.find((s) => s.name === source);
  return {
    ...now,
    sources: now.sources.map((s) => (s === hit && s.kind === "mic" ? { ...s, device } : s)),
    scenes: now.scenes.map((s) => ({ ...s, items: s.items.map((i) => (i.name === source ? { ...i, shown: true } : i)) })),
  };
}

/** Scene by scene, what a change to what is in them lets viewers hear. A new scene is held against what is on air now. */
export function openedScenes(mixer: MixerNow, before: ObsNow, after: ObsNow): { heard: Heard; scenes: string[] }[] {
  const found = new Map<string, { heard: Heard; scenes: string[] }>();
  for (const scene of after.scenes.filter((s) => !s.group)) {
    const there = sceneBy(before, scene.uuid);
    // What every new scene has by itself isn't this one's doing.
    const bare = there ? [] : heardIn({ ...after, scenes: [{ ...scene, items: [] }] }, mixer, scene.uuid);
    const was = there ? heardIn(before, mixer, scene.uuid) : [...bare, ...heardIn(before, mixer, before.onAir)];
    for (const heard of openings(was, heardIn(after, mixer, scene.uuid), true)) {
      const had = found.get(heard.key);
      if (had) had.scenes.push(scene.name);
      else found.set(heard.key, { heard, scenes: [scene.name] });
    }
  }
  return [...found.values()];
}

/** What a switch to this scene some other time may let viewers hear: what is heard there, and is silent in another scene. */
export function openedLater(now: ObsNow, mixer: MixerNow, scene: string): Heard[] {
  const target = sceneBy(now, scene);
  if (!target) return [];
  const others = now.scenes.filter((s) => !s.group && s !== target);
  const everyOther = (check: (heard: Heard[]) => boolean, anyMute: boolean): boolean => others.every((s) => check(heardIn(now, mixer, s.uuid, anyMute)));
  const fresh = heardIn(now, mixer, target.uuid, true).filter((a) => !everyOther((there) => there.some((b) => b.key === a.key), true));
  // One that is known, and heard now whatever the scene is.
  const stays = heardIn(now, mixer, target.uuid).some((a) => !a.maybe && a.sure && everyOther((there) => there.some((b) => b.key === a.key && b.sure), false));
  return stays ? fresh.filter((a) => !a.maybe) : fresh;
}

/** What showing this source some other time may let viewers hear in its scene. */
export function openedByShowing(now: ObsNow, mixer: MixerNow, scene: string, item: string): Heard[] {
  const at = sceneBy(now, scene);
  if (!at) return [];
  const heard = (shown: boolean): Heard[] => heardIn(withShown(now, scene, item, shown), mixer, at.uuid, true);
  return openings(heard(false), heard(true), true);
}

export const hasScene = (now: ObsNow, scene: string): boolean => sceneBy(now, scene) !== undefined;
export const hasItem = (now: ObsNow, scene: string, item: string): boolean => sceneBy(now, scene)?.items.some((i) => i.name === item) ?? false;
export const sceneNames = (now: ObsNow): string[] => now.scenes.filter((s) => !s.group).map((s) => s.name);

/** Some microphone, or what may be one, isn't heard now. */
export function someSilent(now: ObsNow, mixer: MixerNow): boolean {
  const heard = heardIn(now, mixer, now.onAir);
  const inObs = now.sources.some((s) => s.kind !== "mix" && !s.never && !mixer.replaces.includes(s.name) && !heard.some((h) => h.via === s.uuid && h.sure));
  return inObs || (mixer.carrying && mixer.inputs.some((c) => !heard.some((h) => h.key === `device ${c.device?.id ?? "default"}` && h.sure)));
}

// ---------------------------------------------------------------- words

const MAYBE_TIP = "If it has no microphone, mute it in OBS and you won't be asked about it again.";
const where = (scenes: readonly string[]): string =>
  scenes.length > 5
    ? `${scenes.length} scenes where it is silent now`
    : `the ${scenes.length === 1 ? "scene" : "scenes"} ${listed(scenes.map((s) => named(s)))}, where it is silent now`;

/** "Viewers will hear the microphone "Desk mic", which is silent now." `scenes`: only in those, when they are on air. */
export function openingWords(opened: readonly { heard: Heard; scenes?: readonly string[] }[]): string {
  const lines = opened.map(({ heard, scenes }) => {
    const what = scenes ? `${heard.words} in ${where(scenes)}` : `${heard.words}, which is silent now`;
    const may = heard.maybe ? `, and it may be a microphone or a capture card` : "";
    return heard.sure ? `Viewers will hear ${what}${may}.` : `Viewers may hear ${what}${may}: OBS didn't say whether it is muted.`;
  });
  return [...lines, ...(opened.some((o) => o.heard.maybe) ? [MAYBE_TIP] : [])].join(" ");
}

/** The same beside one step of a rule: `viewers will hear your microphone, which is silent now`. */
export function openedWords(opened: readonly Heard[], silent: "now" | "in other scenes" | null): string {
  const known = opened.filter((h) => !h.maybe).map((h) => h.words);
  const maybe = opened.filter((h) => h.maybe).map((h) => h.words);
  const it = (all: readonly string[], one: string, many: string): string => (all.length === 1 ? one : many);
  return [
    ...(known.length > 0 ? [`viewers will hear ${listed(known)}${silent ? `, which ${it(known, "is", "are")} silent ${silent}` : ""}`] : []),
    ...(maybe.length > 0 ? [`viewers will hear ${listed(maybe)}, and ${it(maybe, "it", "each")} may be a microphone or a capture card`] : []),
  ].join("; ");
}

export const cantTell = (why: string, what = "whether viewers would hear a microphone"): string => `ShowSteward can't tell ${what}: ${why}`;

/** OBS's Move plugin has filters that show, unmute or turn up other sources when they are switched on. */
export const movesOthers = (kind: string): boolean => /(^|[_-])move([_-]|$)/.test(kind);
export const MOVE_WORDS = "it is one of the Move plugin's, which can show or unmute other sources, and ShowSteward can't tell whether one is a microphone";
