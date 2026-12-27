/**
 * The rule editor's words for the music actions (S-17 "Music"; the same actions serve rewards,
 * commands, deck buttons and hotkeys). Kept apart from rule-words.ts, which asks here for these actions.
 *
 * The Core's actions and their params:
 *   music.control {do: "lower", percent, seconds} | {do: "raise", seconds} | {do: "volume", percent}
 *                 | {do: "play" | "pause" | "toggle" | "next" | "exclude"}
 *   music.play    {playlist: id | track: {provider, id}, when: "now" | "next" | "last"}
 *                 `name` goes with a track: what it was called when chosen, for the step's title only.
 */
import type { ActionNode } from "@showsteward/protocol";

type ActionStep = Extract<ActionNode, { type: "action" }>;

export const MUSIC_ACTIONS: readonly string[] = ["music.control", "music.play"];

/** "Add an action"'s "Music" group (S-17). */
export const MUSIC_MENU: readonly { action: string; label: string }[] = [
  { action: "music.control", label: "Lower, raise, pause or skip" },
  { action: "music.play", label: "Play a playlist or a track" },
];

/** What a "Lower, raise, pause or skip" step can do, in the list's order. */
export const MUSIC_DOES = [
  { value: "lower", label: "Lower it on stream" },
  { value: "raise", label: "Raise it back" },
  { value: "pause", label: "Pause" },
  { value: "play", label: "Play" },
  { value: "toggle", label: "Play or pause" },
  { value: "next", label: "Skip to the next track" },
  { value: "exclude", label: "Exclude track and skip" },
  { value: "volume", label: "Set the stream volume" },
] as const;
export type MusicDo = (typeof MUSIC_DOES)[number]["value"];

export const MUSIC_WHEN = [
  { value: "now", label: "Now" },
  { value: "next", label: "After the track playing now" },
  { value: "last", label: "At the end of the queue" },
] as const;

/** The mock-up's own steps: "To 20% on stream, over half a second" and "To where it was, over 2 seconds". */
const DEFAULTS: Record<MusicDo, Record<string, unknown>> = {
  lower: { do: "lower", percent: 20, seconds: 0.5 },
  raise: { do: "raise", seconds: 2 },
  volume: { do: "volume", percent: 50 },
  play: { do: "play" },
  pause: { do: "pause" },
  toggle: { do: "toggle" },
  next: { do: "next" },
  exclude: { do: "exclude" },
};
/** The params for another thing to do: only the ones it has, so nothing is left over from the last. */
export const musicDoParams = (what: MusicDo): Record<string, unknown> => ({ percent: undefined, seconds: undefined, ...DEFAULTS[what] });

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const percentWords = (v: unknown): string => (typeof v === "number" ? `${v}%` : "a volume you choose");

/** ", over half a second"; "" when it is at once. */
export function overWords(seconds: unknown): string {
  if (typeof seconds !== "number" || seconds <= 0) return "";
  if (seconds === 0.5) return ", over half a second";
  return `, over ${seconds} ${seconds === 1 ? "second" : "seconds"}`;
}

/** The track a "Play a playlist or a track" step plays, or null. */
export function trackParam(v: unknown): { provider: string; id: string } | null {
  if (typeof v !== "object" || v === null) return null;
  const t = v as { provider?: unknown; id?: unknown };
  return typeof t.provider === "string" && typeof t.id === "string" && t.id !== "" ? { provider: t.provider, id: t.id } : null;
}

/** A step's title. Null for other actions. */
export function musicStepTitle(node: ActionStep, playlistName?: (id: string) => string | undefined): string | null {
  const p = node.params;
  if (node.action === "music.control")
    switch (p.do) {
      case "lower":
        return "Lower the music";
      case "raise":
        return "Raise the music back";
      case "volume":
        return "Set the music's volume on stream";
      case "play":
        return "Play the music";
      case "pause":
        return "Pause the music";
      case "toggle":
        return "Play or pause the music";
      case "next":
        return "Skip to the next track";
      case "exclude":
        return "Exclude this track and skip";
      default:
        return "Lower, raise, pause or skip the music";
    }
  if (node.action !== "music.play") return null;
  const verb = p.when === "next" || p.when === "last" ? "Queue" : "Play";
  if (trackParam(p.track)) return str(p.name) ? `${verb} "${str(p.name)}"` : `${verb} a track`;
  const playlist = str(p.playlist);
  const name = playlist ? playlistName?.(playlist) : undefined;
  return name ? `${verb} the playlist "${name}"` : `${verb} a playlist`;
}

/** A step's line under its title; undefined for other actions. */
export function musicStepDetail(node: ActionStep): string | null | undefined {
  const p = node.params;
  if (node.action === "music.control") {
    if (p.do === "lower") return `To ${percentWords(p.percent)} on stream${overWords(p.seconds)}`;
    if (p.do === "raise") return `To where it was${overWords(p.seconds)}`;
    if (p.do === "volume") return `To ${percentWords(p.percent)}`;
    return null;
  }
  if (node.action !== "music.play") return undefined;
  return p.when === "next" ? "After the track playing now" : p.when === "last" ? "At the end of the queue" : "Straight away";
}

/** A new step's params. Undefined for other actions. */
export function musicNewParams(action: string): Record<string, unknown> | undefined {
  if (action === "music.control") return { ...DEFAULTS.lower };
  if (action === "music.play") return { playlist: "", when: "now" };
  return undefined;
}

/** What is missing before the step can run, or null. */
export function musicActionGap(node: ActionStep): string | null {
  if (node.action !== "music.play" || trackParam(node.params.track) || str(node.params.playlist)) return null;
  return "playlist" in node.params && node.params.playlist !== undefined ? "Choose a playlist." : "Choose a track.";
}
