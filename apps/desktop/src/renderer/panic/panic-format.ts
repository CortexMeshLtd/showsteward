/**
 * S-33 Panic button's words, its list of steps and its saves, the parts without React (tested alone).
 * What a step does, and the words it says while panic is on, are the Core's (packages/core/src/panic).
 */
import {
  isFixedPanicKind,
  PANIC_FOLLOW_AGES,
  PANIC_LIMITS,
  panicCounts,
  panicScene,
  type HotkeyRow,
  type PanicAddedKind,
  type PanicSettings,
  type PanicState,
  type PanicStep,
  type PanicStepKind,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { wordsOfKeys } from "../hotkeys/hotkeys-format.js";
import { createChangeQueue } from "../shell/change-queue.js";
import { putBack } from "../shell/put-back.js";

// ---------------------------------------------------------------- the page's route

export const PANIC_ROUTE = "#panic-button";
/** Opens the page at one step: "Choose a scene" on the dashboard (D-39) is `panicStepRoute("scene")`. */
export const panicStepRoute = (id: string): string => `${PANIC_ROUTE}/${id}`;
export function panicStepOf(hash: string): string | null {
  const id = hash.startsWith(`${PANIC_ROUTE}/`) ? hash.slice(PANIC_ROUTE.length + 1) : "";
  return /^[a-z][a-z0-9-]{0,31}$/.test(id) ? id : null;
}

// ---------------------------------------------------------------- the steps

/** A step's name and the line under it. */
export function stepWords(step: PanicStep): { title: string; text: string } {
  switch (step.kind) {
    case "stop-alerts":
      return { title: "Stop alerts and effects", text: "Everything playing stops, Read aloud too. New alerts are held until Undo." };
    case "hide-overlay":
      return { title: "Hide the overlay", text: "Everything ShowSteward shows on stream. Your own OBS sources are left alone." };
    case "music":
      return { title: "The music", text: "Undo puts the volume back, or plays on from where it stopped." };
    case "scene":
      return { title: "Switch scene", text: "The OBS scene viewers see while panic is on. Undo goes back to the one you were on." };
    case "followers-only":
      return { title: "Followers-only chat", text: "Only people who have followed for this long can chat. Undo turns it off only if it was off before." };
    case "shield-mode":
      return { title: "Turn on shield mode", text: "With the settings you chose for it on Twitch. Undo turns it off only if the panic button turned it on." };
    case "mute-source":
      return { title: `Mute "${step.source}"`, text: "A source in OBS. Undo turns its sound back on, unless it was muted before." };
    case "filter":
      return { title: `Turn on "${step.filter}"`, text: `A filter on "${step.source}" in OBS. Undo turns it off, unless it was on before.` };
    case "emotes-only":
      return { title: "Emote-only chat", text: "Only emotes can be sent in chat. Undo turns it off only if it was off before." };
    case "subs-only":
      return { title: "Subscribers-only chat", text: "Only subscribers can chat. Undo turns it off only if it was off before." };
    case "pause-timers":
      return { title: "Pause timed messages", text: "None is posted while panic is on. Undo starts them again." };
    case "chat-message":
      return { title: "Send a message in chat", text: "Sent as soon as panic starts. Can't be taken back." };
  }
}

/** "Add a step"'s entries. `needs`: something is chosen or written before it can be added. */
export const ADD_STEP: Readonly<Record<PanicAddedKind, { label: string; icon: IconName; why?: string; needs: boolean }>> = {
  "mute-source": { label: "Mute an OBS source", icon: "micoff", needs: true },
  filter: { label: "Turn on an OBS filter", icon: "eyeoff", why: "For example a blur on your webcam", needs: true },
  "emotes-only": { label: "Emote-only chat", icon: "smile", needs: false },
  "subs-only": { label: "Subscribers-only chat", icon: "star", needs: false },
  "pause-timers": { label: "Pause timed messages", icon: "clock", needs: false },
  "chat-message": { label: "Send a message in chat", icon: "chat", needs: true },
};

/** "6 of 7 on". */
export const stepsOnText = (steps: readonly PanicStep[]): string => `${steps.filter((s) => s.on).length} of ${steps.length} on`;

export const canAddStep = (steps: readonly PanicStep[]): boolean => steps.filter((s) => !isFixedPanicKind(s.kind)).length < PANIC_LIMITS.added;

/** An id that is none of `ids`: "x-3". */
export function newStepId(ids: readonly string[]): string {
  const used = ids.map((id) => Number(/^x-(\d+)$/.exec(id)?.[1] ?? 0));
  return `x-${Math.max(0, ...used) + 1}`;
}

/** "Moved to 3 of 6", as a screen reader says it. */
export const movedText = (to: number, count: number): string => `Moved to ${to + 1} of ${count}`;

// ---------- changes: each is made to the newest settings, and making it twice changes nothing more ----------

export type PanicChange = (settings: PanicSettings) => PanicSettings;

export const setStep =
  (step: PanicStep): PanicChange =>
  (s) => ({ ...s, steps: s.steps.map((x) => (x.id === step.id ? step : x)) });

export const switchStep =
  (id: string, on: boolean): PanicChange =>
  (s) => ({ ...s, steps: s.steps.map((x) => (x.id === id ? { ...x, on } : x)) });

export const addStep =
  (step: PanicStep): PanicChange =>
  (s) =>
    s.steps.some((x) => x.id === step.id) ? s : { ...s, steps: [...s.steps, step] };

/** Undo for `removeStep`. `order`: the steps' order when it was taken off (shell/put-back.ts). */
export const putStepBack =
  (step: PanicStep, order: readonly string[]): PanicChange =>
  (s) => ({ ...s, steps: putBack(s.steps, step, order) });

/** Takes off an added step; one of the six stays. */
export const removeStep =
  (id: string): PanicChange =>
  (s) => ({ ...s, steps: s.steps.filter((x) => x.id !== id || isFixedPanicKind(x.kind)) });

/** Moves a step to a place in the list (0 is the top). */
export const moveStep =
  (id: string, to: number): PanicChange =>
  (s) => {
    const step = s.steps.find((x) => x.id === id);
    if (!step) return s;
    return { ...s, steps: s.steps.filter((x) => x.id !== id).toSpliced(Math.max(0, to), 0, step) };
  };

// ---------------------------------------------------------------- a step's option

/**
 * "Scene to switch to". `names`: OBS's scenes, or null while OBS isn't connected, when nothing can
 * be said about whether a scene is still there.
 */
export function sceneChoice(
  chosen: string | null,
  names: readonly string[] | null,
): { value: string; options: { value: string; label: string }[]; problem: string | null } {
  const value = panicScene(chosen, names ?? []) ?? "";
  const options = (names ?? []).map((name) => ({ value: name, label: name }));
  if (names === null) return { value, options: value ? [{ value, label: value }] : [], problem: null };
  if (value === "") return { value, options, problem: "No scene in OBS is called Be right back. Choose one, or this step can't be done." };
  if (!names.includes(value))
    return {
      value,
      options: [...options, { value, label: `${value} (not in OBS)` }],
      problem: `There's no scene called "${value}" in OBS any more. Choose another.`,
    };
  return { value, options, problem: null };
}

/** Twitch's follow ages, and the one set when it is none of those. */
export const followAges = (minutes: number): readonly { minutes: number; label: string }[] =>
  PANIC_FOLLOW_AGES.some((a) => a.minutes === minutes) ? PANIC_FOLLOW_AGES : [...PANIC_FOLLOW_AGES, { minutes, label: `${minutes} minutes` }];

/** OBS's kinds of source that never make a sound, so they aren't offered for muting. */
export const isSilentSource = (kind: string): boolean => /^(text_|image_source|color_source|slideshow|monitor_capture|display_capture|xshm_input)/.test(kind);

/** Why a source or filter step needs a look: what it names has gone from OBS. Null lists: not known, so nothing is said. */
export function goneText(step: PanicStep, sources: readonly string[] | null, filters: readonly string[] | null): string | null {
  if (step.kind !== "mute-source" && step.kind !== "filter") return null;
  if (sources && !sources.includes(step.source)) return `There's no source called "${step.source}" in OBS any more. Choose another.`;
  if (step.kind === "filter" && filters && !filters.includes(step.filter))
    return `"${step.source}" has no filter called "${step.filter}" any more. Choose another.`;
  return null;
}

// ---------------------------------------------------------------- hotkeys, Try it, What viewers see

/** S-20's line under "Set off the panic button". */
export const hotkeyPressText = (hotkey: PanicSettings["hotkey"]): string => (hotkey === "twice" ? "Press twice within 2 seconds" : "Press once");

/** "Also on": the hotkey's real keys, "Ctrl Alt Shift P". */
export const shortKeys = (row: HotkeyRow | undefined): string => (row?.keys ? wordsOfKeys(row.keys).replaceAll(" + ", " ") : "Not set");

const isOn = (settings: PanicSettings, kind: PanicStepKind): boolean => settings.steps.some((s) => s.kind === kind && s.on);

/** The scene panic switches to, or null when it doesn't switch or there is none to switch to. */
export function sceneShown(settings: PanicSettings, names: readonly string[] | null): string | null {
  const step = settings.steps.find((s) => s.kind === "scene");
  if (!step?.on) return null;
  const { value, problem } = sceneChoice(step.scene, names);
  return value !== "" && problem === null ? value : null;
}

/** What Try it asks while live: the mock-up's sentence, with only the steps that are on. */
export function liveWarning(settings: PanicSettings, names: readonly string[] | null): string {
  const scene = sceneShown(settings, names);
  const modes = [
    isOn(settings, "followers-only") ? "followers-only" : null,
    isOn(settings, "subs-only") ? "subscribers-only" : null,
    isOn(settings, "emotes-only") ? "emote-only" : null,
  ].filter((m) => m !== null);
  const shield = isOn(settings, "shield-mode");
  const chat = modes.length > 0 ? `chat goes ${modes.join(" and ")}${shield ? " with shield mode on" : ""}` : shield ? "shield mode goes on" : null;
  const seen = scene ? `your viewers will see "${scene}"` : isOn(settings, "hide-overlay") ? "your viewers won't see your overlay" : null;
  const what = [seen, chat].filter((w) => w !== null).join(", and ") || "the steps that are on run for real";
  const sent = isOn(settings, "chat-message") ? " Your message is sent in chat too, and can't be taken back." : "";
  return `${what[0]!.toUpperCase()}${what.slice(1)}, until you press Undo on the dashboard.${sent}`;
}

const countOf = (n: number): string => `${n} ${n === 1 ? "step" : "steps"}`;

/** Try it's result: a line, and why each step that wasn't done wasn't (those stopped by the same thing together). Null while panic is off. */
export function triedText(state: PanicState): { text: string; problems: string[] } | null {
  const { total, done, notPutBack } = panicCounts(state);
  switch (state.phase) {
    case "off":
      return null;
    case "running":
      return { text: "Panic is on. Running the steps…", problems: [] };
    case "undoing":
      return { text: "Putting things back…", problems: [] };
    case "undone":
      return { text: notPutBack > 0 ? `Undone, but ${countOf(notPutBack)} couldn't be put back. The dashboard says why.` : "Undone.", problems: [] };
    case "on": {
      const because = new Map<string, string[]>();
      for (const { status, problem, title } of state.steps)
        if (status === "failed" && problem) because.set(problem.reason, [...(because.get(problem.reason) ?? []), title]);
      return {
        text:
          done === total ? `Panic is on. ${total === 1 ? "The step is" : `All ${total} steps are`} done.` : `Panic is on. ${done} of ${countOf(total)} done.`,
        problems: [...because].map(([reason, titles]) => `${titles.join(", ")}: ${reason}`),
      };
    }
  }
}

// ---------------------------------------------------------------- saving

export interface PanicSaves {
  /** The Core's settings, now. */
  follow(settings: PanicSettings): void;
  /** Shows a change at once and saves it. Null once the Core has it, else why not (and it is taken back). Never throws. */
  change(change: PanicChange): Promise<string | null>;
}

/** Every change saves the whole settings, one at a time (shell/change-queue.ts). */
export function createPanicSaves(send: (settings: PanicSettings) => Promise<PanicSettings>, show: (settings: PanicSettings) => void): PanicSaves {
  const queue = createChangeQueue(show);
  return { follow: queue.follow, change: (change) => queue.change(change, (settings) => send(change(settings))) };
}
