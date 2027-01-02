/**
 * Decision 61: each overlay layout has its own source in OBS, so each can go wrong on its own. The
 * words and judgements for X-20 ("A layout's overlay in OBS: what can go wrong") and for the screens
 * that name a layout's source: S-05, S-23, S-31 with X-19, and X-13. Pure, so it is tested alone.
 *
 * Everything here reads `overlayLayouts.state` (overlay-layouts.ts). Before the one-time swap
 * (`perLayout` false) there is one shared "ShowSteward Overlay" source and none of this applies:
 * each function says so by giving nothing, and the screens keep their old words.
 */
import {
  layoutOfScene,
  layoutSourceName,
  sceneList,
  SHARED_OVERLAY_SOURCE,
  withoutPageKey,
  type OverlayLayoutInfo,
  type OverlayLayoutsState,
  type OverlayScene,
} from "@showsteward/protocol";
import { possessive } from "../overlays/layouts-format.js";

type Layouts = Pick<OverlayLayoutsState, "layouts" | "scenes" | "defaultLayout" | "perLayout" | "obsOpen" | "showing">;
export interface SceneRef {
  name: string;
  uuid: string;
}

/** A layout's source as OBS calls it, or as ShowSteward will name it. */
export const sourceOf = (layout: Pick<OverlayLayoutInfo, "name" | "obs">): string => layout.obs?.source ?? layoutSourceName(layout.name);

/** "127.0.0.1:38951/overlay/1": an address as S-05 and X-20 show it, without "http://" or its page key. Copy gives the whole of it. */
export const shortAddress = (address: string): string =>
  withoutPageKey(address)
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "");

/** The layout the scene on air shows, or null when it has none (or nothing is known to be on air). */
export function onAirLayout(state: Layouts): { scene: OverlayScene | null; layout: OverlayLayoutInfo | null } {
  const scene = state.scenes.find((s) => s.onAir) ?? null;
  const id = scene ? layoutOfScene(state, scene) : state.obsOpen ? null : state.showing;
  return { scene, layout: state.layouts.find((l) => l.id === id) ?? null };
}

/** The four variants of X-20, each about one layout and one scene. */
export type LayoutProblem =
  | { kind: "taken-out"; key: string; layout: OverlayLayoutInfo; scene: SceneRef }
  | { kind: "not-answering"; key: string; layout: OverlayLayoutInfo }
  | { kind: "no-overlay"; key: string; scene: SceneRef }
  | {
      kind: "two-layouts";
      key: string;
      scene: SceneRef;
      own: OverlayLayoutInfo;
      extra: OverlayLayoutInfo;
      how: "hand" | "nested" | "placed";
      via: string | null;
    };

/** In its scenes, with a source, so a page that hasn't loaded is a fault. */
const inUse = (layout: OverlayLayoutInfo): boolean => layout.obs !== null && layout.obs.source !== null && layout.obs.scenes.length > 0;

/**
 * Every X-20 problem OBS has now, in the order X-20 draws them. Nothing before the swap, or while OBS
 * is closed (what was last read may have changed: lesson 10). "Leave it out", "Leave it without" and
 * "Keep both" are remembered, so those scenes are not asked about again.
 */
export function layoutProblems(state: Layouts | null): LayoutProblem[] {
  if (!state?.perLayout || !state.obsOpen) return [];
  const byId = new Map(state.layouts.map((l) => [l.id, l]));
  const leftOut = new Set(state.scenes.filter((s) => s.leftOut && s.uuid).map((s) => s.uuid));
  const problems: LayoutProblem[] = [];
  for (const layout of state.layouts) {
    for (const t of layout.obs?.takenOut ?? [])
      if (!leftOut.has(t.uuid)) problems.push({ kind: "taken-out", key: `taken-out|${layout.id}|${t.uuid}`, layout, scene: { name: t.name, uuid: t.uuid } });
  }
  for (const layout of state.layouts) {
    if (inUse(layout) && !layout.obs!.answering) problems.push({ kind: "not-answering", key: `not-answering|${layout.id}`, layout });
  }
  for (const scene of state.scenes) {
    if (!scene.onAir || !scene.inObs || scene.uuid === null || scene.leftOut || scene.hasOverlay === true) continue;
    if (layoutOfScene(state, scene) !== null) continue;
    // Its layout's source was taken out: that is the first variant, about the same scene.
    if (problems.some((p) => p.kind === "taken-out" && p.scene.uuid === scene.uuid)) continue;
    problems.push({ kind: "no-overlay", key: `no-overlay|${scene.uuid}`, scene: { name: scene.name, uuid: scene.uuid } });
  }
  for (const scene of state.scenes) {
    if (scene.uuid === null || scene.bothKept || scene.holds.length < 2) continue;
    const own = byId.get(scene.layout ?? scene.holds[0]!);
    if (!own) continue;
    for (const id of scene.holds) {
      const extra = byId.get(id);
      if (!extra || extra.id === own.id) continue;
      const place = extra.obs?.scenes.find((p) => p.uuid === scene.uuid);
      problems.push({
        kind: "two-layouts",
        key: `two-layouts|${scene.uuid}|${extra.id}`,
        scene: { name: scene.name, uuid: scene.uuid },
        own,
        extra,
        how: place?.how ?? "hand",
        via: place?.via ?? null,
      });
    }
  }
  return problems;
}

/** "Still working": the other layouts that are in their scenes and answering, by name. */
export function stillWorking(state: Layouts, except: string | null): string[] {
  return state.layouts.filter((l) => l.id !== except && inUse(l) && l.obs!.answering).map((l) => l.name);
}

/** The words of one X-20 variant. `actions` are in Tab order, the main one last (X-20's Keyboard). */
export interface ProblemWords {
  title: string;
  text: string;
  /** Under "Still working:"; empty when there is nothing to list. */
  works: string[];
  /** A quiet line about what the main button does. */
  note: string | null;
  /** Details, in the card that has them. */
  details: string | null;
}

/** `chat`: whether chat works now (chatWorks), so it can be named as still working. */
export function problemWords(state: Layouts, problem: LayoutProblem, chat = false): ProblemWords {
  switch (problem.kind) {
    case "taken-out": {
      const scene = problem.scene.name;
      return {
        title: `"${sourceOf(problem.layout)}" isn't in ${scene} any more`,
        text: `It was taken out of the scene in OBS. While ${scene} is on air there is no overlay there: nothing is drawn, and alerts are skipped and listed in Activity.`,
        works: stillWorking(state, problem.layout.id),
        note: `"Put it back" adds the same source to ${scene}, on top and the size of your canvas. Nothing else in the scene is moved.`,
        details: null,
      };
    }
    case "not-answering": {
      const scenes = problem.layout.obs?.scenes.map((s) => s.name) ?? [];
      const address = problem.layout.address ? ` (${shortAddress(problem.layout.address)})` : "";
      return {
        title: `"${sourceOf(problem.layout)}" isn't answering`,
        text: `The source is in ${sceneList(scenes)}, but its page hasn't loaded in OBS. Reloading it usually clears this.`,
        works: [...stillWorking(state, problem.layout.id), ...(chat ? ["Chat"] : [])],
        note: null,
        details: `Browser source "${sourceOf(problem.layout)}"${address} · in ${scenes.length} ${scenes.length === 1 ? "scene" : "scenes"} · no hello from its page`,
      };
    }
    case "no-overlay":
      return {
        title: `"${problem.scene.name}" has no overlay`,
        text: "It has no layout yet. Alerts are skipped while it is on air, and listed in Activity.",
        works: [],
        note: null,
        details: null,
      };
    case "two-layouts": {
      const added =
        problem.how === "nested" && problem.via
          ? `which shows through "${problem.via}"`
          : problem.how === "placed"
            ? "which is in it too"
            : "which was added by hand";
      return {
        title: `"${problem.scene.name}" has two layouts' sources`,
        text: `${problem.own.name}, its layout, and "${sourceOf(problem.extra)}", ${added}. Both draw on stream; alerts play only on ${problem.own.name}.`,
        works: [],
        note: null,
        details: null,
      };
    }
  }
}

/** An open X-20 dialog whose problem has left the list since. */
export const goneWords = (state: Pick<OverlayLayoutsState, "obsOpen">): string =>
  state.obsOpen
    ? "This has changed in OBS since, and there is nothing to put right now."
    : "OBS isn't connected now, so this can't be put right from here. ShowSteward looks again when OBS connects.";

/** X-20's buttons, by variant: what they say, and what they ask the Core for. */
export const takeOutLabel = (extra: Pick<OverlayLayoutInfo, "name">): string => `Take ${possessive(extra.name)} out`;
export const leaveWithoutLabel = (scene: string): string => `Leave ${scene} without one`;

/** The toasts after each X-20 button. Said from the answer, never before it (lesson 1). */
export const fixDoneWords = {
  putBack: (layout: string, scene: string): string => `${layout} is back in ${scene}`,
  leaveOut: (scene: string): string => `${scene} now has no overlay. It is listed as No overlay in Choose scenes.`,
  reloaded: (layout: string, answering: boolean): string =>
    answering ? `Reloaded in OBS. ${layout} is answering.` : `Reloaded in OBS. Waiting for ${layout} to answer.`,
  given: (scene: string, layout: string): string => `${scene} now shows ${layout}`,
  leftWithout: (scene: string): string => `Not asked again for ${scene}`,
  takenOut: (extra: string, scene: string): string => `${possessive(extra)} source taken out of ${scene}`,
  keptBoth: (scene: string): string => `Both kept. Not asked again for ${scene}.`,
  shown: (scene: string): string => `Shown again in ${scene}`,
  unmuted: (layout: string): string => `${possessive(layout)} source unmuted in OBS`,
} as const;

// ------------------------------------------------------------ S-05

/** One scene chip on a layout's row of S-05. */
export interface SceneChip {
  key: string;
  label: string;
  tone: "good" | "warn";
  title: string | null;
  /** The fix it offers beside it, if any. */
  fix: "show" | "put-back" | null;
  scene: SceneRef;
}

/** S-05's row for one layout: its source, its scenes, its address, and what is wrong with it. */
export interface SourceRow {
  layout: OverlayLayoutInfo;
  name: string;
  isDefault: boolean;
  chips: SceneChip[];
  /** "Not on any scene yet" and the like, when there are no chips. */
  empty: string | null;
  address: string | null;
  muted: boolean;
}

export function sourceRows(state: Layouts): SourceRow[] {
  return state.layouts.map((layout) => {
    const obs = layout.obs;
    const chips: SceneChip[] = [];
    for (const place of obs?.scenes ?? []) {
      const scene = { name: place.name, uuid: place.uuid };
      if (place.hidden) {
        chips.push({ key: `h|${place.uuid}`, label: `Hidden in ${place.name}`, tone: "warn", title: null, fix: "show", scene });
        continue;
      }
      const label =
        place.how === "hand" ? `${place.name} · added by you` : place.how === "nested" && place.via ? `${place.name} · through ${place.via}` : place.name;
      const title =
        place.how === "hand" ? "You added this one yourself" : place.how === "nested" && place.via ? `It shows through the scene "${place.via}"` : null;
      chips.push({ key: `s|${place.uuid}`, label, tone: "good", title, fix: null, scene });
    }
    for (const t of obs?.takenOut ?? []) {
      chips.push({
        key: `t|${t.uuid}`,
        label: `Not in ${t.name}`,
        tone: "warn",
        title: "Taken out of the scene in OBS",
        fix: "put-back",
        scene: { name: t.name, uuid: t.uuid },
      });
    }
    const scenesGiven = state.scenes.filter((s) => s.layout === layout.id).length;
    const empty = chips.length > 0 ? null : obs === null ? null : scenesGiven === 0 ? "Not on any scene yet" : "Not in its scenes yet";
    return {
      layout,
      name: sourceOf(layout),
      isDefault: layout.id === state.defaultLayout,
      chips,
      empty,
      address: layout.address,
      muted: obs?.muted === true && obs.source !== null,
    };
  });
}

/** How many things S-05 asks the streamer to put right: every X-20 problem, each hidden scene and each muted source. */
export function toPutRight(state: Layouts): number {
  if (!state.perLayout || !state.obsOpen) return 0;
  const rows = sourceRows(state);
  const hidden = rows.reduce((n, r) => n + r.chips.filter((c) => c.fix === "show").length, 0);
  const muted = rows.filter((r) => r.muted).length;
  return layoutProblems(state).length + hidden + muted;
}

/** S-05's chip on the card. */
export function sourcesChip(state: Layouts): { tone: "good" | "warn" | "neutral"; label: string } {
  if (!state.obsOpen) return { tone: "neutral", label: "OBS not connected" };
  const n = toPutRight(state);
  return n > 0 ? { tone: "warn", label: `${n} to put right` } : { tone: "good", label: "Healthy" };
}

/** S-05's line at the foot of the card: the scenes in OBS with no overlay, named. */
export function noOverlayLine(state: Layouts): string {
  const without = state.scenes.filter((s) => s.inObs && s.uuid !== null && layoutOfScene(state, s) === null && s.hasOverlay !== true).map((s) => s.name);
  const lead = "Which scenes show which layout is chosen in Overlay layouts.";
  if (without.length === 0) return lead;
  return `${lead} ${without.length === 1 ? "A scene with no overlay" : "Scenes with no overlay"}: ${sceneList(without)}.`;
}

// ------------------------------------------------------------ S-23

/** S-23's overlay check, for a source for each layout: a line under the Core's own reason. Null before the swap or while OBS is closed. */
export function layoutsCheckLine(state: Layouts | null): string | null {
  if (!state?.perLayout || !state.obsOpen) return null;
  const problems = layoutProblems(state);
  if (problems.length > 0) return problems.map((p) => problemWords(state, p).title).join("; ");
  const used = state.layouts.filter(inUse);
  const idle = state.layouts.filter((l) => !inUse(l)).map((l) => l.name);
  const n = state.layouts.length;
  const all =
    n === 1
      ? "A source for your layout, loaded in its scenes and answering"
      : `A source for each of your ${n} layouts, each loaded in its scenes and answering`;
  if (idle.length === 0) return all;
  if (used.length === 0) return n === 1 ? `${idle[0]} isn't on any scene yet` : `None of your ${n} layouts is on a scene yet`;
  return `${used.length} of your ${n} layouts loaded in their scenes and answering; ${sceneList(idle)} ${idle.length === 1 ? "isn't" : "aren't"} on any scene yet`;
}

// ------------------------------------------------------------ X-13

/** How many overlay sources an address change updates: one for each layout in OBS, or each layout a scene has while OBS is closed. */
export function overlaySourceCount(state: Pick<OverlayLayoutsState, "layouts" | "scenes" | "perLayout"> | null): number {
  if (!state?.perLayout) return 1;
  const read = state.layouts.filter((l) => l.obs?.source).length;
  if (read > 0) return read;
  const given = new Set(state.scenes.map((s) => s.layout).filter((id) => id !== null)).size;
  return given > 0 ? given : state.layouts.length;
}

// ------------------------------------------------------------ S-31 and X-19

/** The source of the layout on air: "ShowSteward Overlay: Just Chatting". Before the swap, or with no layout on air, the one shared source. */
export function onAirSource(state: Layouts | null): string {
  if (!state?.perLayout) return SHARED_OVERLAY_SOURCE;
  const { layout } = onAirLayout(state);
  return layout ? sourceOf(layout) : SHARED_OVERLAY_SOURCE;
}

/** What Fix opens for the "overlay in OBS" check with a source for each layout: the scene on air's problem first, else the first there is. */
export function overlayFix(state: Layouts | null): LayoutProblem | null {
  const onAir = putBackTarget(state);
  return onAir === "obs" ? (layoutProblems(state)[0] ?? null) : onAir;
}

/** What X-19's "Put it back" opens for the scene on air: X-20's variant, or the OBS connection when OBS itself is the trouble. */
export function putBackTarget(state: Layouts | null): LayoutProblem | "obs" {
  const problems = layoutProblems(state);
  const scene = state?.scenes.find((s) => s.onAir);
  const { layout } = state ? onAirLayout(state) : { layout: null };
  return (
    problems.find((p) => p.kind === "taken-out" && p.scene.uuid === scene?.uuid) ??
    problems.find((p) => p.kind === "no-overlay" && p.scene.uuid === scene?.uuid) ??
    problems.find((p) => p.kind === "not-answering" && p.layout.id === layout?.id) ??
    "obs"
  );
}
