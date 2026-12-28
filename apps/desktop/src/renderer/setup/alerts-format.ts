/** W-09's words and choices: the built-in sets' lines, which one is ticked, when to ask first, and why a play did not show. */
import {
  ALERT_SETS,
  ALL_ALERT_KEYS,
  setAnimationFor,
  type AlertSetId,
  type AlertsList,
  type AnyAlertKey,
  type ObsSourceCheck,
  type ObsWindowState,
} from "@showsteward/protocol";
import { alertTitle } from "../animations/editor/triggers/triggers-format.js";
import type { SetChange } from "../animations/editor/triggers/use-whole-set.js";

/** Each set's line on W-09. The drawing's drum roll and chiptune are not in the sets, so two lines say what is. */
const SET_LINES: Partial<Readonly<Record<AlertSetId, string>>> = {
  marquee: "Cinema bulbs and a bright chime",
  clean: "A quiet fade and a single chime",
  neon: "Flickering neon and arcade coins",
  cosy: "Paper cards and a soft chime",
};
export const setLine = (id: AlertSetId): string => SET_LINES[id] ?? ALERT_SETS.find((s) => s.id === id)!.blurb;

/** The six kinds W-09 names, in its words. */
export const NAMED_KINDS: readonly { key: AnyAlertKey; label: string }[] = [
  { key: "follow", label: "Follow" },
  { key: "subscription", label: "Sub" },
  { key: "gift", label: "Gift" },
  { key: "cheer", label: "Cheer" },
  { key: "raid", label: "Raid" },
  { key: "donation", label: "Donation" },
];

/** "and 12 more": the other alerts this set has an animation for. */
export const moreKinds = (set: AlertSetId): number =>
  ALL_ALERT_KEYS.filter((key) => setAnimationFor(set, key) !== undefined).length - NAMED_KINDS.filter((k) => setAnimationFor(set, k.key) !== undefined).length;

export const builtInSet = (id: string | null): AlertSetId | null => ALERT_SETS.find((s) => s.id === id)?.id ?? null;

/** What using `set` would change, as [every change, the ones the streamer (or an import) had chosen]. */
export function changesFor(list: AlertsList, set: AlertSetId): { changes: SetChange[]; chosen: boolean } {
  const now = builtInSet(list.set);
  let chosen = false;
  const changes: SetChange[] = [];
  for (const row of list.alerts) {
    const next = setAnimationFor(set, row.type);
    if (!row.editable || !next || row.animation?.id === next.id) continue;
    changes.push({ title: alertTitle(row), from: row.animation?.name ?? "nothing" });
    // Playing what the one set in use gave it: nothing of the streamer's own is lost.
    if (now === null || row.animation?.id !== setAnimationFor(now, row.type)?.id) chosen = true;
  }
  return { changes, chosen };
}

/** Above the sets when the alerts are on none of the built-in ones; null when they are. */
export function keptNote(list: AlertsList, ownSet: string | null): { title: string; text: string } | null {
  if (builtInSet(list.set) !== null || list.alerts.length === 0) return null;
  return {
    title:
      list.set === null ? "Your alerts are a mix you chose yourself" : ownSet ? `Your alerts use your own set, ${ownSet}` : "Your alerts use a set of your own",
    text: "They stay as they are unless you pick a set here.",
  };
}

/** The toast after pressing play. `pages` is how many overlay pages got it. */
export function playedWords(
  set: string,
  kind: string,
  pages: number,
  obs: ObsWindowState | null,
  check: ObsSourceCheck | null,
): { kind: "done" | "warning"; title: string; text: string } {
  const connected = obs?.status === "connected";
  if (pages > 0) {
    const scene = connected ? obs.currentScene : null;
    const there = !scene || !check?.connected || check.overlay === null || check.inScenes.some((s) => s.sceneUuid === scene.uuid);
    return {
      kind: "done",
      title: `Playing ${set} in OBS`,
      text: there ? `The ${kind} alert, as a test.` : `"${scene.name}" does not have ShowSteward Overlay, so switch to a scene that does to see it.`,
    };
  }
  if (!connected)
    return { kind: "warning", title: "Nothing played: OBS is not connected", text: "Open OBS, or go back to the OBS step, then press play again." };
  if (check?.overlay?.status === "missing")
    return {
      kind: "warning",
      title: "Nothing played: ShowSteward Overlay is not in OBS yet",
      text: "Go back to the OBS step to add it, then press play again.",
    };
  return {
    kind: "warning",
    title: "Nothing played: the overlay is not open in OBS",
    text: "Check that the ShowSteward Overlay source is in a scene and switched on, then press play again.",
  };
}
