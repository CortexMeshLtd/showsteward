/**
 * What lets viewers hear a microphone or a capture card, for the questions rule-guard.ts asks the streamer on the PC first
 * (decision record 81; lesson 254: every route to the same thing is guarded, not each tool). Whether somebody can be heard is
 * theirs alone to say, so it is asked whatever the assistant's permissions are and with "Ask me first" off too. Muting,
 * silencing and turning down stay free.
 *
 * This file is for what unmutes one or turns it up. What makes one heard without that (a scene, a source shown, a game's mix, a
 * build) is mic-questions.ts, which asks mic-heard.ts whether it is heard now and would be after.
 *
 * The routes: the mixer's own methods, OBS's mute, every action of the remote runner (a deck's mute and volume, a command, a rule,
 * the running order, the panic button's Undo), and what is saved to run later (a rule, a command, a show).
 *
 * What can't be told apart from a microphone asks: OBS closed, a name OBS doesn't have, a kind this file doesn't know (lesson 31).
 */
import {
  actionChildren,
  MIX_SOURCE_NAME,
  mixerActionParts,
  mixerIsInput,
  remoteActionLit,
  type ActionNode,
  type MixerState,
  type MixerUpdateParams,
  type RemoteActionCallInput,
  type RemoteState,
  type Rule,
} from "@showsteward/protocol";
import type { CallCore } from "./tools.js";

export const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
/** A name from a rule's settings, in quotes. The assistant wrote it, so it is cut to a sensible length. */
export const named = (value: unknown, max = 60): string => `"${clip(typeof value === "string" ? value.replace(/\s+/g, " ") : "?", max)}"`;
/** "A, B and C". */
export const listed = (all: readonly string[]): string => (all.length > 1 ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)!}` : (all[0] ?? ""));

export type ActionStep = Extract<ActionNode, { type: "action" }>;

/** Every action in these, a rule they run followed to what it does, each such rule once. */
export function stepsIn(trees: readonly ActionNode[], rules: readonly Rule[]): ActionStep[] {
  const steps: ActionStep[] = [];
  const followed = new Set<string>();
  const visit = (node: ActionNode): void => {
    for (const child of actionChildren(node)) visit(child);
    if (node.type !== "action") return;
    steps.push(node);
    if (node.action !== "rule.run") return;
    const target = rules.find((r) => r.id === node.params.rule);
    if (!target || followed.has(target.id)) return;
    followed.add(target.id);
    visit(target.actions);
  };
  for (const tree of trees) visit(tree);
  return steps;
}

// ---------------------------------------------------------------- OBS's own sources

/** Whether a source of OBS's is a microphone; "maybe": a capture card, or nobody can say; "mix": ShowSteward Mix, with the mixer's in it. */
export type MicKind = "mic" | "maybe" | "mix" | "no";
/** OBS's kinds of source that never have a microphone's or a capture card's sound: what the PC plays, files, pages and pictures. */
const NOT_A_MIC =
  /^(wasapi_(process_)?output_capture|coreaudio_output_capture|sck_audio_capture|pulse_output_capture|jack_output_capture|browser_source|ffmpeg_source|vlc_source|slideshow|image_source|color_source|text_.*|game_capture|window_capture|monitor_capture|display_capture|screen_capture|xcomposite_input|xshm_input)(_v\d+)?$/;
const MIC = /_input_capture(_v\d+)?$/;

/** By OBS's own word for what kind of source it is. */
export const micKindOf = (kind: string): Exclude<MicKind, "mix"> => (MIC.test(kind) ? "mic" : NOT_A_MIC.test(kind) ? "no" : "maybe");

/** Tells the sources OBS has now apart, by name or id. `mix`: the UUID of ShowSteward Mix, which may have another name by now. */
export async function micKinds(call: CallCore, mix: string | null = null): Promise<(source: unknown) => MicKind> {
  const inputs = await call("obs.getInputs", {})
    .then((r) => r.inputs)
    .catch(() => []);
  return (source) => {
    const input = inputs.find((i) => i.name === source || i.uuid === source);
    if (source === MIX_SOURCE_NAME || (input && input.uuid === mix)) return "mix";
    return input ? micKindOf(input.kind) : "maybe";
  };
}

/** The OBS source this step of a rule may unmute or turn up; undefined when it does neither. */
export function openedBy({ action, params }: ActionStep): unknown {
  if (action === "obs.set-muted" && params.muted !== true) return params.input ?? null;
  if (action === "obs.set-volume" && params.percent !== 0) return params.source ?? null;
  return undefined;
}
const HEARD: Readonly<Record<Exclude<MicKind, "no">, string>> = {
  mic: "viewers will hear that microphone",
  maybe: "viewers will hear it, and it may be a microphone or a capture card",
  mix: "viewers will hear the mixer, with your microphone in it",
};
/** `unmute "Mic" in OBS (viewers will hear that microphone)`. Null when the step lets no microphone be heard. */
export function micWords(step: ActionStep, does: string, kindOf: (source: unknown) => MicKind): string | null {
  const source = openedBy(step);
  const kind = source === undefined ? "no" : kindOf(source);
  return kind === "no" ? null : `${does} (${HEARD[kind]})`;
}

// ---------------------------------------------------------------- the mixer

export type MixerSound = MixerState["channels"][number];
export interface SceneHeard {
  readonly scene: string;
  readonly heard: boolean;
}
/** One thing asked about: what it does, and what a yes to it is remembered by for the rest of the same tool call. */
export interface Opening {
  readonly key: string;
  readonly words: string;
}
export const mixerKey = (id: string, what: "muted" | "volume" | "scene" | "device" | "app", to: unknown = ""): string => JSON.stringify([id, what, to]);

/** What of a change lets viewers hear a microphone or a capture card where, or while, they can't now. */
export function mixerOpenings(
  sound: MixerSound,
  change: MixerUpdateParams["change"],
  scenes: readonly SceneHeard[],
  state: Pick<MixerState, "scenes">,
): Opening[] {
  const device = change.device === undefined ? sound.device : change.device;
  if (!mixerIsInput({ kind: sound.kind, device })) return [];
  const { id } = sound;
  return [
    ...(change.muted === false && sound.muted ? [{ key: mixerKey(id, "muted"), words: "unmute it" }] : []),
    ...((change.volume ?? 0) > 0 && sound.volume === 0 ? [{ key: mixerKey(id, "volume", change.volume), words: "turn it up from 0" }] : []),
    ...scenes
      .filter(({ scene, heard }) => heard && sound.silentIn.includes(scene))
      .map(({ scene }) => ({
        key: mixerKey(id, "scene", scene),
        words: named(state.scenes.find((s) => s.uuid === scene)?.name ?? "a scene OBS doesn't have now"),
      })),
  ];
}

/** "Viewers will hear your microphone. It will unmute it, and let it be heard in the scene "BRB"." */
export function mixerOpeningWords(sound: MixerSound, openings: readonly Opening[], change: MixerUpdateParams["change"], on: boolean): string {
  const device = change.device === undefined ? sound.device : change.device;
  const what = sound.kind === "mic" ? "your microphone" : `the microphone or capture card ${named(device?.name ?? sound.name, 120)}`;
  const heard = on && !(change.muted ?? sound.muted) && (change.volume ?? sound.volume) > 0;
  const isScene = ({ key }: Opening): boolean => (JSON.parse(key) as unknown[])[1] === "scene";
  const scenes = openings.filter(isScene).map(({ words }) => words);
  const all = listed(scenes);
  const parts = [
    ...openings.filter((o) => !isScene(o)).map(({ words }) => words),
    ...(scenes.length > 0
      ? [`let it be heard in ${all.length > 500 ? `${scenes.length} scenes where it is silent now` : `the ${scenes.length === 1 ? "scene" : "scenes"} ${all}`}`]
      : []),
  ];
  return `Viewers will hear ${what}${heard ? "" : " whenever the mixer is on and it isn't muted"}. This will ${listed(parts)}.`;
}

// ---------------------------------------------------------------- the remote runner's actions

/** What an action of the remote runner would do, for the guard to judge. Null: nothing to do with a microphone. */
export type ActionOpens =
  | { kind: "obs-mic"; name: string | null }
  | { kind: "mixer"; id: string; change: MixerUpdateParams["change"] }
  | { kind: "steps"; title: string; trees: readonly ActionNode[] }
  | { kind: "scene"; scene: string }
  | { kind: "filter"; source: string; filter: string }
  /** `scene`: the one chosen for its step, or null while it finds one by its name; left out: that step is off. `filters`: those it turns on. */
  | { kind: "panic"; scene?: string | null; filters: readonly { source: string; filter: string }[] }
  /** `scene`: the one it went to, and the one it goes back to; null: it doesn't say which. */
  | { kind: "panic-undo"; did: readonly string[]; scene?: { to: string | null; back: string | null } };

/**
 * The same call with a switch told which way to go, as it is now: what is judged is then what is done, and a mute that comes
 * in between isn't turned round into an unmute.
 */
export function pinned(asked: RemoteActionCallInput, state: RemoteState): RemoteActionCallInput {
  if (asked.on !== undefined || (asked.action !== "obs.mic" && asked.action !== "mixer.mute")) return asked;
  const lit = remoteActionLit(asked.action, asked.input ?? {}, state);
  return lit === null ? asked : { ...asked, on: !lit };
}

export async function actionOpens({ action, input, on }: RemoteActionCallInput, state: RemoteState, call: CallCore): Promise<ActionOpens | null> {
  switch (action) {
    case "obs.mic": {
      // `on` is muted here, as the key is lit while it is. Without a target it is OBS's first.
      const mics = state.obs?.mics ?? [];
      const mic = input?.target ? mics.find((m) => m.name === input.target) : mics[0];
      if (on === true || mic?.muted === false) return null;
      return { kind: "obs-mic", name: input?.target ?? mic?.name ?? null };
    }
    case "mixer.mute":
    case "mixer.volume":
    case "mixer.louder": {
      // Off, the runner refuses it.
      if (!input?.target || on === true || !state.mixer?.on) return null;
      const does = mixerActionParts(action)!.does;
      return {
        kind: "mixer",
        id: input.target,
        change: does === "mute" ? { muted: false } : { volume: does === "louder" ? 1 : Math.round(input.value ?? 0) },
      };
    }
    case "commands.run":
    case "rules.run": {
      const rule = (await call("rules.list", {})).rules.find((r) => r.rule.id === input?.target)?.rule;
      // One that is off, the runner refuses.
      return rule?.enabled ? { kind: "steps", title: `Run ${named(rule.name, 120)}`, trees: [rule.actions] } : null;
    }
    case "shows.next":
    case "shows.back":
    case "shows.start-end": {
      const { shows, running, picked } = await call("shows.get", {});
      const starts = action === "shows.start-end";
      // Ending a show does none of its things.
      if (starts ? running !== null : running === null) return null;
      const show = shows.find((s) => s.show.id === (running?.show ?? picked))?.show;
      const at = show?.parts.findIndex((p) => p.id === running?.part) ?? -1;
      const part = show?.parts[starts ? 0 : action === "shows.next" ? at + 1 : at - 1];
      return part ? { kind: "steps", title: `Start the part ${named(part.name, 120)} of your show`, trees: part.things.map((t) => t.action) } : null;
    }
    case "obs.scene":
      return input?.target ? { kind: "scene", scene: input.target } : null;
    case "obs.filter":
      return input?.target && input.source && on !== false ? { kind: "filter", source: input.source, filter: input.target } : null;
    case "panic.press": {
      const steps = (await call("panic.get", {})).settings.steps.filter((s) => s.on);
      const scene = steps.find((s) => s.kind === "scene");
      const filters = steps.flatMap((s) => (s.kind === "filter" ? [{ source: s.source, filter: s.filter }] : []));
      return { kind: "panic", ...(scene?.kind === "scene" ? { scene: scene.scene } : {}), filters };
    }
    case "panic.undo": {
      const steps = (await call("panic.get", {})).steps.filter((s) => s.status === "done" && s.undo !== "done");
      const did = steps.filter((s) => s.kind === "mute-source").map((s) => s.did);
      // As the panic button words it (../panic/steps.ts): 'Switched to "BRB"' and 'Back to "Live"', or that it stays.
      const switched = steps.find((s) => s.kind === "scene" && !s.putsBack.startsWith("Stays"));
      if (did.length === 0 && !switched) return null;
      const nameIn = (words: string): string | null => /^[^"]*"(.+)"$/.exec(words)?.[1] ?? null;
      return { kind: "panic-undo", did, ...(switched ? { scene: { to: nameIn(switched.did), back: nameIn(switched.putsBack) } } : {}) };
    }
    default:
      return null;
  }
}
