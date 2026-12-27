/**
 * The overlay in the scene on air, as the dashboard says it (decision record 61: a source for each
 * layout): D-18's warning, D-30's "Not on stream" and the OBS panel's sources line (D-17). Pure, so it
 * is tested alone.
 *
 * What counts as a fault is X-20's own judge (states/layout-overlay-format.ts), so the dashboard, the
 * Studio and X-20's buttons agree; this only picks the scene on air and words it. Before the one-time
 * swap (`perLayout` false) the one shared "ShowSteward Overlay" source follows the scene, the older
 * checks (obs.sources, obs.planSources) still say where it is, and these give nothing.
 */
import { layoutOfScene, type MusicRouting, type OverlayLayoutsState, type OverlayScene } from "@showsteward/protocol";
import type { WarningLook } from "../status/stream-warnings.js";
import { layoutProblems, sourceOf, type LayoutProblem } from "../states/layout-overlay-format.js";

/** X-20's two variants about the scene on air that D-18 shows: its layout's source taken out, or no layout. */
export type OnAirProblem = Extract<LayoutProblem, { kind: "taken-out" | "no-overlay" }>;

/** The scene on air while OBS is open; null when OBS is closed or has none. */
export function sceneOnAir(state: OverlayLayoutsState | null): OverlayScene | null {
  if (!state?.obsOpen) return null;
  return state.scenes.find((s) => s.onAir) ?? null;
}

/** The scene on air's X-20 problem; null when it shows its layout, was left without one on purpose, or is not known. */
export function onAirProblem(state: OverlayLayoutsState | null): OnAirProblem | null {
  const scene = sceneOnAir(state);
  if (!scene?.uuid) return null;
  for (const p of layoutProblems(state)) if ((p.kind === "taken-out" || p.kind === "no-overlay") && p.scene.uuid === scene.uuid) return p;
  return null;
}

// ---------- D-18: the warning ----------

/**
 * D-18 `No overlay in "BRB", the scene on air`: its layout's source was taken out (Put it back, which
 * opens X-20), or it has no layout (Give it a layout, X-20's menu).
 */
export function overlayWarning(state: OverlayLayoutsState | null): WarningLook | null {
  const problem = onAirProblem(state);
  if (!problem) return null;
  const base: Pick<WarningLook, "tone" | "icon" | "title" | "mics" | "overlay"> = {
    tone: "warn",
    icon: "layers",
    title: `No overlay in "${problem.scene.name}", the scene on air`,
    mics: [],
    overlay: problem,
  };
  return problem.kind === "taken-out"
    ? {
        ...base,
        code: "overlay-taken-out",
        text: `"${sourceOf(problem.layout)}" was taken out of it in OBS. Alerts are skipped until it is back.`,
        action: "overlay-put-back",
      }
    : {
        ...base,
        code: "overlay-none",
        text: "It has no layout's source in OBS. Alerts are skipped while it is on air, and listed in Activity.",
        action: "overlay-give-layout",
      };
}

// ---------- D-30: "Not on stream" ----------

export interface NoOverlayLook {
  title: string;
  text: string;
  /** X-20's problem, for its button: Put it back, or Give it a layout. Null for a scene left without one on purpose. */
  problem: OnAirProblem | null;
  scene: { name: string; uuid: string };
}

/**
 * D-30 while each layout has its own source: the scene on air has no overlay, so a message put on
 * stream can't be seen. Said for a scene left without one on purpose too, since it is still true.
 */
export function noOverlayLook(state: OverlayLayoutsState | null): NoOverlayLook | null {
  const scene = sceneOnAir(state);
  if (!state?.perLayout || !scene?.uuid || scene.hasOverlay !== false) return null;
  return {
    title: "Not on stream: this scene has no overlay",
    text: `"${scene.name}" has no layout's source in OBS, so viewers can't see it.`,
    problem: onAirProblem(state),
    scene: { name: scene.name, uuid: scene.uuid },
  };
}

// ---------- D-17: the OBS panel's sources line ----------

export interface OverlayLine {
  text: string;
  tone: "neutral" | "good" | "warn";
}

const CHECKING: OverlayLine = { text: "Checking the overlay in OBS…", tone: "neutral" };

/**
 * D-17 "Overlay (Gameplay) and Music connected": the layout of the scene on air, its source, and
 * "ShowSteward Music" when that is connected too. Null before the swap, when the older line says it.
 */
export function overlayLine(state: OverlayLayoutsState | null, music: MusicRouting["source"] | null): OverlayLine | null {
  if (!state) return CHECKING;
  if (!state.perLayout) return null;
  const scene = sceneOnAir(state);
  if (!scene || scene.hasOverlay === null) return CHECKING;
  const problem = onAirProblem(state);
  if (problem?.kind === "taken-out") return { text: `"${sourceOf(problem.layout)}" is not in the scene on air`, tone: "warn" };
  const layout = state.layouts.find((l) => l.id === layoutOfScene(state, scene));
  if (!layout || scene.hasOverlay === false) return { text: "No overlay in the scene on air", tone: "warn" };
  if (!layout.obs) return CHECKING;
  const named = `Overlay (${layout.name})`;
  if (!layout.obs.answering) return { text: `${named} isn't answering`, tone: "warn" };
  const via = scene.through?.via;
  const place = layout.obs.scenes.find((p) => (via ? p.name === via : p.uuid === scene.uuid));
  if (place?.hidden) return { text: `${named} is hidden in this scene. Click the eye beside it in OBS to show it.`, tone: "warn" };
  if (layout.obs.muted) return { text: `${named} is muted in OBS`, tone: "warn" };
  return { text: music === "connected" ? `${named} and Music connected` : `${named} connected`, tone: "good" };
}
