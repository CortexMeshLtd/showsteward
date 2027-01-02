/**
 * The words about "ShowSteward Music" in OBS, from `music.routing`: S-05's card (connections/music-source-card.tsx),
 * X-05's music dialog (music-put-back.tsx) and S-M13's tracks (music/setup/routing-page.tsx). Pure, so they are tested alone.
 */
import type { MusicOutcome, MusicRouting, OverlayLayoutsState } from "@showsteward/protocol";
import { stillWorking } from "./layout-overlay-format.js";

export const MUSIC_NAME = "ShowSteward Music";

/** "−12 dB", with a real minus sign, to a tenth where it has one. */
export function dbWords(db: number): string {
  const rounded = Math.round(db * 10) / 10;
  const text = Number.isInteger(rounded) ? String(Math.abs(rounded)) : Math.abs(rounded).toFixed(1);
  return `${rounded < 0 ? "−" : ""}${text} dB`;
}

/** "Gameplay", "Gameplay and BRB", "Gameplay, BRB and Raid", each in quotation marks. */
export function sceneList(names: readonly string[]): string {
  const q = names.map((n) => `"${n}"`);
  return q.length <= 1 ? (q[0] ?? "") : `${q.slice(0, -1).join(", ")} and ${q[q.length - 1]}`;
}

/** The scenes without it that the streamer hasn't left it out of on purpose: those a page names, and puts it in. */
export function silentSceneNames(routing: Pick<MusicRouting, "missingScenes" | "leftOut">): string[] {
  const leftOut = new Set(routing.leftOut ?? []);
  return routing.missingScenes.filter((s) => !leftOut.has(s));
}

/** The source the streamer took out of OBS on S-05: true, and no fault. */
export const REMOVED_TEXT = "You removed it from OBS. Music plays in ShowSteward, but viewers don't hear it.";

/**
 * X-05's "Still working" while the music is put back: the layouts whose source is in its scenes and answering, alerts when
 * one can come (alertsCanCome) and a layout can show it, and chat while it works (chatWorks). Before the swap to a source
 * for each layout (decision 61) nothing here says whether the overlay works, so neither it nor alerts are named.
 */
export function musicPutBackWorks(layouts: OverlayLayoutsState | null, { chat, alerts }: { chat: boolean; alerts: boolean }): string[] {
  const all = layouts?.perLayout && layouts.obsOpen ? layouts.layouts.length : 0;
  const working = layouts && all > 0 ? stillWorking(layouts, null).length : 0;
  const overlays = working === 0 ? [] : [all === 1 ? "Your overlay layout" : `${working === all ? "Your" : `${working} of your`} ${all} overlay layouts`];
  return [...overlays, ...(alerts && working > 0 ? ["Alerts"] : []), ...(chat ? ["Chat"] : [])];
}

/** Why X-05's Test didn't reach OBS. Its buttons are Audio routing's, not the dialog's, so it says where they are. */
export const musicTestFailed = ({ message, onRouting }: MusicOutcome): string | undefined =>
  message === null ? undefined : onRouting ? `${message} That is on Music, Audio routing.` : message;

export type MusicSceneChip =
  | { kind: "heard"; scene: string; label: string; tone: "good" }
  | { kind: "hidden"; scene: string; label: string; tone: "warn" }
  | { kind: "taken-out"; scene: string; label: string; tone: "warn" }
  | { kind: "new"; scene: string; label: string; tone: "warn" }
  | { kind: "left-out"; scene: string; label: string; tone: "neutral" }
  | { kind: "not-in"; scene: string; label: string; tone: "warn" };

/** S-05's chips, one for each scene: where it is heard, and why not elsewhere. */
export function musicSceneChips(routing: MusicRouting): MusicSceneChip[] {
  const hidden = new Set(routing.hiddenScenes ?? []);
  const takenOut = new Set(routing.takenOut ?? []);
  const fresh = new Set(routing.newScenes ?? []);
  const leftOut = new Set(routing.leftOut ?? []);
  return [
    ...routing.scenes.map((scene): MusicSceneChip => ({ kind: "heard", scene, label: scene, tone: "good" })),
    ...routing.missingScenes.map((scene): MusicSceneChip =>
      hidden.has(scene)
        ? { kind: "hidden", scene, label: `Hidden in ${scene}`, tone: "warn" }
        : takenOut.has(scene)
          ? { kind: "taken-out", scene, label: `Missing from ${scene}`, tone: "warn" }
          : fresh.has(scene)
            ? { kind: "new", scene, label: `New scene: ${scene}`, tone: "warn" }
            : leftOut.has(scene)
              ? { kind: "left-out", scene, label: `Left out of ${scene}`, tone: "neutral" }
              : { kind: "not-in", scene, label: `Not in ${scene}`, tone: "warn" },
    ),
  ];
}

/** S-05's chip at the top of the music card. */
export function musicSourceChip(routing: MusicRouting | null): { tone: "good" | "warn" | "neutral"; label: string } {
  if (!routing || routing.source === "unknown") return { tone: "neutral", label: "OBS not connected" };
  if (routing.source === "missing") return routing.removed ? { tone: "neutral", label: "Removed by you" } : { tone: "warn", label: "Not in OBS" };
  if (routing.problem) return { tone: "warn", label: "Needs repair" };
  const missing = silentSceneNames(routing).length;
  if (missing > 0) return { tone: "warn", label: `Missing from ${missing} ${missing === 1 ? "scene" : "scenes"}` };
  return { tone: "good", label: "In every scene" };
}

/** What X-05's music dialog is about: every scene it was in (the source has gone from OBS), or these scenes. */
export type MusicPutBack = { whole: true } | { whole: false; scenes: string[] };

export interface MusicPutBackLook {
  title: string;
  text: string;
  steps: string[];
  details: string;
  /** What Put it back sends: the scenes, or "before" for where it was. */
  repair: "before" | string[];
  /** The scenes "Not in this scene" leaves it out of; empty when not offered. */
  leaveOut: string[];
}

export function musicPutBackLook(what: MusicPutBack, routing: MusicRouting | null): MusicPutBackLook {
  const volume = routing?.volumeDb ?? null;
  if (what.whole)
    return {
      title: `${MUSIC_NAME} is missing from OBS`,
      text: "It was probably deleted in OBS. Without it, music plays in ShowSteward but your viewers can't hear it.",
      steps: [
        `Add a browser source called ${MUSIC_NAME} to the scenes it was in`,
        "Point it at ShowSteward and switch its audio on",
        ...(volume === null ? [] : [`Set its mixer volume to where it was (${dbWords(volume)})`]),
      ],
      details: `Source "${MUSIC_NAME}" not in OBS`,
      repair: "before",
      leaveOut: [],
    };
  const where = what.scenes.length === 1 ? `the scene "${what.scenes[0]}"` : `${what.scenes.length} scenes`;
  return {
    title: `${MUSIC_NAME} is missing from ${where}`,
    text: "It was probably deleted or renamed in OBS. Without it, music plays in ShowSteward but your viewers can't hear it there.",
    steps: [`Add ${MUSIC_NAME} to ${sceneList(what.scenes)}`, "Point it at ShowSteward and switch its audio on"],
    details: `Not in ${sceneList(what.scenes)} · source "${MUSIC_NAME}" found`,
    repair: what.scenes,
    leaveOut: what.scenes,
  };
}

/** S-M13's "Exclude music from VODs", in words: whether it works, and what to press when it doesn't. */
export interface VodLook {
  tone: "good" | "warn" | "neutral";
  title: string;
  text: string;
  /** The button that puts it right (music.excludeFromVods again); null when there is nothing to press. */
  fix: string | null;
}

export function vodLook(routing: MusicRouting | null): VodLook | null {
  if (!routing || routing.source === "unknown") return null;
  if (!routing.vod)
    return {
      tone: "neutral",
      title: "ShowSteward couldn't read OBS's Twitch VOD Track setting",
      text: "Check it in OBS: Settings, Output, Streaming.",
      fix: null,
    };
  const track = typeof routing.vodTrack === "number" ? `Track ${routing.vodTrack}` : "Twitch's VOD track";
  switch (routing.vod.state) {
    case "off":
      return null;
    case "working":
      return {
        tone: "good",
        title: "Music is kept out of your VODs",
        text: `Twitch makes them from ${track}, without the music. Viewers still hear it live.`,
        fix: null,
      };
    case "next-stream":
      return {
        tone: "neutral",
        title: "Starts with your next stream",
        text: "You were live when you switched it on. This stream's VOD still has the music.",
        fix: null,
      };
    case "music-on-track":
      return {
        tone: "warn",
        title: `Music goes to ${track}`,
        text: "Twitch makes your VODs from that track, so the music is in them.",
        fix: `Keep music off ${track}`,
      };
    case "switched-off":
      return { tone: "warn", title: "Twitch VOD Track is off in OBS", text: "It was switched off in OBS, so the music is in your VODs.", fix: "Switch it on" };
    case "same-track":
      return {
        tone: "warn",
        title: "Your stream and your VOD use the same track",
        text: "Choose another VOD track in OBS: Settings, Output, Streaming. Until then the music is in your VODs.",
        fix: null,
      };
    case "not-twitch":
      return {
        tone: "neutral",
        title: "OBS isn't set to stream to Twitch",
        text: "OBS sends a VOD track to Twitch only. It starts when OBS streams straight to Twitch.",
        fix: null,
      };
  }
}
