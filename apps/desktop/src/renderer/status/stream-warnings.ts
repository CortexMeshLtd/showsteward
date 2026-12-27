/**
 * Stream warnings (mock-up D-18): the warnings the Core works out from OBS's health, as the strip
 * under the top bar shows them. Each says what is wrong and what to do, with one button. Pure.
 *
 * UX-040 (decision 62, mock-up audit/mockups/dashboard-warnings.html): each line is one dense row, red first, and after
 * two rows the rest fold into "Show 2 more", which names them.
 *
 * Only the Core's own warnings are shown (packages/core/src/obs/health-rules.ts), with one more from
 * where the Core says music goes: its source missing from OBS (dashboard/music-format.ts), one from the overlay
 * layouts: no overlay in the scene on air (dashboard/overlay-scene-format.ts), and two the Core
 * works out itself (D-45, decision record 58): the microphone gone silent and a waiting scene up too long
 * (warnings/warnings-format.ts). The ones switched off on S-42 Warnings aren't shown.
 */
import type { ObsWarning, ObsWindowState } from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import type { OnAirProblem } from "../dashboard/overlay-scene-format.js";
import { diskSize, percent, WARNING_TONE } from "./obs-format.js";

/**
 * OBS's own, "music-missing": "ShowSteward Music" isn't in OBS, the Core's two (D-45), and no overlay in the
 * scene on air (decision record 61): its layout's source taken out ("overlay-taken-out"), or no layout ("overlay-none").
 */
export type WarningCode =
  | ObsWarning["code"]
  | "music-missing"
  | "music-taken-out"
  | "music-new-scene"
  | "mic-silent"
  | "waiting-scene"
  | "mixer-stopped"
  | "overlay-taken-out"
  | "overlay-none";

/**
 * "unmute": unmute the muted microphones in OBS; "details": open the OBS panel's Details; "dismiss": hide it until it comes back;
 * "put-back": put the music source back in OBS (X-05's dialog); "music-new-scene": Add the music to a new scene, or Not in this scene; "quiet": D-45's "I'm being quiet" and "Check it"; "waiting": "5 more minutes" and "Switch to …";
 * "mixer": start the mixer again (decision 81);
 * "overlay-put-back": put the layout's source back in the scene on air; "overlay-give-layout": choose a layout for it (X-20).
 */
export type WarningAction =
  "unmute" | "details" | "dismiss" | "put-back" | "music-new-scene" | "quiet" | "waiting" | "mixer" | "overlay-put-back" | "overlay-give-layout";

export interface WarningLook {
  code: WarningCode;
  tone: "bad" | "warn";
  icon: IconName;
  title: string;
  text: string;
  action: WarningAction;
  /** "unmute" only: the microphones to unmute. */
  mics: { name: string; uuid: string }[];
  /** "waiting" only: the scene "Switch to" goes back to; null when not known. */
  back?: string | null;
  /** The music's two about scenes: the scenes it is missing from, or the new scene asked about. */
  scenes?: string[];
  /** The overlay's two only: X-20's problem with the scene on air, which its buttons put right. */
  overlay?: OnAirProblem;
}

const quoted = (names: readonly string[]): string => {
  const q = names.map((n) => `"${n}"`);
  return q.length <= 1 ? (q[0] ?? "") : `${q.slice(0, -1).join(", ")} and ${q[q.length - 1]}`;
};

/** One warning in D-18's words. Figures come from the readings that came with it. */
export function warningLook(warning: ObsWarning, state: ObsWindowState): WarningLook {
  const r = state.readings;
  const { code, message } = warning;
  const base = { code, tone: WARNING_TONE[code] ?? "warn", mics: [] };
  switch (code) {
    case "mic-muted": {
      const muted = state.mics.filter((m) => m.muted && m.live);
      const several = muted.length > 1;
      return {
        ...base,
        icon: "micoff",
        title: several ? "Your microphones are muted in OBS" : "Your microphone is muted in OBS",
        text:
          muted.length > 0 ? `${quoted(muted.map((m) => m.name))} ${several ? "are" : "is"} in the scene on air but muted. Viewers can't hear you.` : message,
        action: "unmute",
        mics: muted.map((m) => ({ name: m.name, uuid: m.uuid })),
      };
    }
    case "network-drops":
      return {
        ...base,
        icon: "wifi",
        title: r ? `Frames are being dropped (${percent(r.networkDropPercent)})` : "Frames are being dropped",
        text: "This is usually your internet connection. Lowering the bitrate in OBS helps.",
        action: "details",
      };
    case "reconnecting":
      return {
        ...base,
        icon: "wifi",
        title: "OBS lost its connection to the streaming service",
        text: "It is reconnecting. Viewers see a frozen or missing stream until it is back.",
        action: "details",
      };
    case "encoder-lag":
      return {
        ...base,
        icon: "cpu",
        title: r ? `The encoder is falling behind (${percent(r.encoderLagPercent)} in the last minute)` : "The encoder is falling behind",
        text: "Try a faster encoder preset or a lower output resolution.",
        action: "details",
      };
    case "render-lag":
      return {
        ...base,
        icon: "monitor",
        title: r ? `OBS is skipping frames while drawing (${percent(r.renderLagPercent)} in the last minute)` : "OBS is skipping frames while drawing",
        text: "The graphics card is overloaded. Lower your game's graphics settings or frame rate.",
        action: "details",
      };
    case "cpu-high":
      return {
        ...base,
        icon: "cpu",
        title: "OBS is using a lot of the processor",
        text: "The stream may stutter. Close programs you are not using.",
        action: "details",
      };
    case "disk-low":
      return {
        ...base,
        icon: "save",
        title: "Low disk space while recording",
        text:
          r?.diskFreeMb != null
            ? `${diskSize(r.diskFreeMb)} left. Free some space, or the recording stops when the disk is full.`
            : "Free some space, or the recording stops when the disk is full.",
        action: "dismiss",
      };
    default:
      // A warning from a newer Core: its own words, and a way to put it away.
      return { ...base, icon: "alert", title: message, text: "", action: "dismiss" };
  }
}

/** D-18's order: what viewers notice first (no sound, a broken picture), then what may get worse. */
const ORDER: readonly WarningCode[] = [
  "mic-silent",
  "mic-muted",
  "mixer-stopped",
  "reconnecting",
  "network-drops",
  "waiting-scene",
  "encoder-lag",
  "render-lag",
  "cpu-high",
  "disk-low",
  "overlay-taken-out",
  "overlay-none",
  "music-missing",
  "music-taken-out",
  "music-new-scene",
];
const rank = (code: WarningCode): number => {
  const at = ORDER.indexOf(code);
  return at < 0 ? ORDER.length : at;
};

/** How serious a line in the strip is: red first (UX-040), then amber, then good news, then plain news. */
export type StripTone = "bad" | "warn" | "good" | "info";
const TONE_RANK: Readonly<Record<StripTone, number>> = { bad: 0, warn: 1, good: 2, info: 3 };
/** A line's place by its tone alone; a line with no tone counts as amber. */
export const toneRank = (tone: StripTone | undefined): number => TONE_RANK[tone ?? "warn"];

/** The most serious first (UX-040: red is always the first row), then D-18's order. */
const strongestFirst = (a: WarningLook, b: WarningLook): number => toneRank(a.tone) - toneRank(b.tone) || rank(a.code) - rank(b.code);

/** The warnings to show, red first and then in D-18's order: only while OBS is connected, without the ones dismissed or switched off on S-42. */
export function visibleWarnings(state: ObsWindowState | null, dismissed: ReadonlySet<WarningCode>, off: readonly WarningCode[] = []): WarningLook[] {
  if (!state || !state.available || state.status !== "connected") return [];
  return state.warnings
    .filter((w) => !dismissed.has(w.code) && !off.includes(w.code))
    .map((w) => warningLook(w, state))
    .sort(strongestFirst);
}

/**
 * Dismissed warnings stay dismissed only while the Core still has them: once one clears, it is
 * forgotten, so it shows again if it comes back. Returns the same set when nothing changed.
 */
export function keepDismissed(dismissed: ReadonlySet<WarningCode>, state: ObsWindowState | null): ReadonlySet<WarningCode> {
  if (dismissed.size === 0) return dismissed;
  const active = new Set<WarningCode>(state?.status === "connected" ? state.warnings.map((w) => w.code) : []);
  const kept = [...dismissed].filter((code) => active.has(code));
  return kept.length === dismissed.size ? dismissed : new Set(kept);
}

/** Every warning red first, then in D-18's order (the Core's own among OBS's). */
export const inOrder = (looks: readonly WarningLook[]): WarningLook[] => [...looks].sort(strongestFirst);

/** UX-040: how many rows the strip shows before the rest fold into "Show 2 more". */
export const ROWS_SHOWN = 2;

/**
 * UX-040: the strip's lines, the most serious first (a stable sort, so lines of one tone keep their order), split into
 * the rows shown and the rows folded behind "Show N more".
 */
export function foldRows<T extends { tone: StripTone }>(rows: readonly T[], shown = ROWS_SHOWN): { shown: T[]; folded: T[] } {
  const sorted = [...rows].sort((a, b) => toneRank(a.tone) - toneRank(b.tone));
  return { shown: sorted.slice(0, shown), folded: sorted.slice(shown) };
}

/** UX-040: the fold's words, naming every folded line, so nothing is hidden without saying what: "Show 2 more: …". */
export const moreWords = (titles: readonly string[]): string => `Show ${titles.length} more: ${titles.join(", ")}`;

/** What a screen reader hears when a warning appears: the new ones' titles, without figures that change every second. */
export function newWarningsSpoken(before: readonly WarningCode[], now: readonly WarningLook[]): string {
  const added = now.filter((w) => !before.includes(w.code));
  if (added.length === 0) return "";
  return `Stream ${added.length === 1 ? "warning" : "warnings"}: ${added.map((w) => w.title.replace(/\s*\([^)]*\)$/, "")).join(". ")}.`;
}
