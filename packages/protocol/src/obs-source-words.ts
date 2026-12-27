/**
 * Whether ShowSteward's own two sources in OBS are right, and what is wrong in words. The one judge, shared by
 * the setup wizard's "Check OBS" (W-16) and the pre-show check (D-41), so the two never disagree.
 */
import type { MusicRouting } from "./music.js";
import type { ObsSourceCheck } from "./obs.js";

const OVERLAY = "ShowSteward Overlay";
const MUSIC = "ShowSteward Music";

/** "Gameplay, Just Chatting and BRB"; past five, the first four and how many more. */
export function sceneList(names: readonly string[]): string {
  const shown = names.length > 5 ? [...names.slice(0, 4), `${names.length - 4} more scenes`] : names;
  return shown.length < 2 ? (shown[0] ?? "") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)!}`;
}

export const hiddenWords = (scenes: readonly { sceneName: string }[]): string =>
  `${OVERLAY} is hidden in ${sceneList(scenes.map((s) => s.sceneName))}. In OBS, click the eye beside it to show it.`;

export interface SourceProblem {
  code: "not-connected" | "not-read" | "missing" | "needs-fixing" | "in-no-scene" | "hidden" | "not-answering";
  text: string;
}
const found = (code: SourceProblem["code"], text: string): SourceProblem => ({ code, text });

/** `pageOpen`: the overlay's page is open and answering. Null: nothing is wrong. */
export function overlaySourceProblem(sources: ObsSourceCheck, pageOpen: boolean): SourceProblem | null {
  if (!sources.connected) return found("not-connected", "OBS is not connected.");
  if (sources.error) return found("not-read", sources.error);
  const { overlay, inScenes, hidden } = sources;
  if (!overlay || overlay.status === "missing") return found("missing", `${OVERLAY} is not in OBS.`);
  if (overlay.status !== "ok") return found("needs-fixing", overlay.message ?? `${OVERLAY} needs fixing.`);
  if (inScenes.length === 0) return found("in-no-scene", `${OVERLAY} is not in any scene.`);
  if (hidden?.length) return found("hidden", hiddenWords(hidden));
  return pageOpen ? null : found("not-answering", `${OVERLAY} is in OBS, but it is not answering.`);
}

export function musicSourceProblem(music: { source: MusicRouting["source"]; scenes: readonly string[]; problem: string | null }): SourceProblem | null {
  if (music.source === "missing") return found("missing", `${MUSIC} is not in OBS.`);
  if (music.source === "unknown") return found("not-read", `${MUSIC} could not be checked.`);
  if (music.scenes.length === 0) return found("in-no-scene", `${MUSIC} is not in any scene.`);
  return music.source === "in-obs" ? found("not-answering", music.problem ?? `${MUSIC} is in OBS, but it is not answering.`) : null;
}
