/**
 * The rule editor's words for the OBS actions of decision record 38 (S-17 "the new actions"):
 * filters, text, image and media files, media control, source volume, recording, chapters and the
 * instant replay. Kept apart from rule-words.ts, which asks here first for these actions.
 */
import type { ActionNode } from "@showsteward/protocol";

type ActionStep = Extract<ActionNode, { type: "action" }>;

/** The actions this file has words for. */
export const OBS_MORE_ACTIONS: readonly string[] = [
  "obs.set-filter",
  "obs.set-text",
  "obs.set-file",
  "obs.media",
  "obs.set-volume",
  "obs.recording",
  "obs.chapter",
  "obs.replay",
];

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const quoted = (v: unknown, fallback: string): string => (str(v).trim() ? `"${str(v)}"` : fallback);
const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** "1 second", "2 minutes", "1.5 seconds". */
export function spanWords(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  if (s < 60 && !Number.isInteger(s)) return `${Math.round(s * 10) / 10} seconds`;
  const whole = Math.round(s);
  if (whole < 60) return whole === 1 ? "1 second" : `${whole} seconds`;
  const m = Math.floor(whole / 60);
  const rest = whole % 60;
  const minutes = m === 1 ? "1 minute" : `${m} minutes`;
  return rest ? `${minutes} ${rest === 1 ? "1 second" : `${rest} seconds`}` : minutes;
}

/** The last part of a path: "logo-winter.png". */
export function fileName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] ?? path;
}

const IMAGE_FILE = /\.(png|apng|jpe?g|webp|gif|bmp|tiff?|svg|avif)$/i;

/** A step's title: `Turn on "Red alert" on "Webcam"`, `Restart "Boss intro"`. Null for other actions. */
export function obsStepTitle(node: ActionStep): string | null {
  const p = node.params;
  switch (node.action) {
    case "obs.set-filter": {
      const filter = quoted(p.filter, "a filter");
      const on = str(p.source).trim() ? ` on "${str(p.source)}"` : "";
      if (p.to === "off") return `Turn off ${filter}${on}`;
      if (p.to === "toggle") return `Turn ${filter}${on} on or off`;
      return `Turn on ${filter}${on}`;
    }
    case "obs.set-text":
      return str(p.source).trim() ? `Set "${str(p.source)}" to "${clip(str(p.text), 60)}"` : "Set a text source's text";
    case "obs.set-file": {
      const file = str(p.file).trim();
      if (!str(p.source).trim()) return "Change an image or media file";
      return file ? `Change "${str(p.source)}" to "${fileName(file)}"` : `Change the file "${str(p.source)}" shows`;
    }
    case "obs.media": {
      const verb = p.do === "pause" ? "Pause" : p.do === "restart" ? "Restart" : p.do === "stop" ? "Stop" : "Play";
      return `${verb} ${quoted(p.source, "an OBS media source")}`;
    }
    case "obs.set-volume":
      return `Set ${quoted(p.source, "a source's volume")} to ${typeof p.percent === "number" ? `${p.percent}%` : "?"}`;
    case "obs.recording":
      return p.start === false ? "Stop recording" : "Start recording";
    case "obs.chapter":
      return str(p.name).trim() ? `Add a recording chapter "${clip(str(p.name), 60)}"` : "Add a recording chapter";
    case "obs.replay":
      return p.play === false ? "Save a replay" : "Save a replay and play it";
    default:
      return null;
  }
}

/** The small line under a step's title. Undefined for other actions; null for no line. */
export function obsStepDetail(node: ActionStep): string | null | undefined {
  const p = node.params;
  switch (node.action) {
    case "obs.set-filter":
      return typeof p.backAfterMs === "number" && p.backAfterMs > 0 ? `OBS filter · back after ${spanWords(p.backAfterMs)}` : "OBS filter";
    case "obs.set-text":
      return "OBS text source";
    case "obs.set-file":
      return IMAGE_FILE.test(str(p.file))
        ? "OBS image source · the file stays where it is on this PC"
        : "OBS media source · the file stays where it is on this PC";
    case "obs.media":
      return p.do === "restart" ? "OBS media source · plays it from the start" : "OBS media source";
    case "obs.set-volume":
      return typeof p.overMs === "number" && p.overMs > 0 ? `OBS source volume · over ${spanWords(p.overMs)}` : "OBS source volume · at once";
    case "obs.recording":
      return "Asks you on the dashboard first";
    case "obs.chapter":
      return "Only while OBS records as Hybrid MP4 · never asks";
    case "obs.replay":
      return p.play === false ? "Waits for OBS to save it" : "Full-screen effects lane · waits for OBS to save it";
    default:
      return undefined;
  }
}

/** What a new step starts with. Undefined for other actions. */
export function obsNewParams(action: string): Record<string, unknown> | undefined {
  switch (action) {
    case "obs.set-filter":
      return { source: "", filter: "", to: "on" };
    case "obs.set-text":
      return { source: "", text: "" };
    case "obs.set-file":
      return { source: "", file: "" };
    case "obs.media":
      return { source: "", do: "restart" };
    case "obs.set-volume":
      return { source: "", percent: 60, overMs: 1000 };
    case "obs.recording":
      return { start: true };
    case "obs.chapter":
      return { name: "" };
    case "obs.replay":
      return { play: true, sound: false };
    default:
      return undefined;
  }
}

/** What is plainly not finished in one of these steps, or null. */
export function obsActionGap(node: ActionStep): string | null {
  const p = node.params;
  const blank = (v: unknown): boolean => typeof v !== "string" || !v.trim();
  switch (node.action) {
    case "obs.set-filter":
      if (blank(p.source)) return "Choose the OBS source the filter is on.";
      return blank(p.filter) ? "Choose the filter." : null;
    case "obs.set-text":
      return blank(p.source) ? "Choose the OBS text source." : null;
    case "obs.set-file":
      if (blank(p.source)) return "Choose the OBS image or media source.";
      if (blank(p.file)) return "Choose the file it shows.";
      return /^([A-Za-z]:[\\/]|[\\/]{2}|\/)/.test(str(p.file))
        ? null
        : `Give the file's full path, such as ${/Mac/i.test(navigator.userAgent) ? "/Users/you/Stream/logo-winter.png" : "C:\\Stream\\logo-winter.png"}.`;
    case "obs.media":
      return blank(p.source) ? "Choose the OBS media source." : null;
    case "obs.set-volume":
      return blank(p.source) ? "Choose the OBS source." : null;
    default:
      return null;
  }
}

/** The S-17 menu entries, by group, with the mock-up's labels. */
export const OBS_MENU = {
  onStream: [{ action: "obs.replay", label: "Save a replay and play it" }],
  obs: [
    { action: "obs.set-filter", label: "Turn a filter on or off" },
    { action: "obs.set-text", label: "Set a text source's text" },
    { action: "obs.set-file", label: "Change an image or media file" },
    { action: "obs.media", label: "Play, pause or restart media" },
    { action: "obs.set-volume", label: "Set a source's volume" },
  ],
  recording: [
    { action: "obs.recording", label: "Start or stop recording", note: "Asks you on the dashboard each time." },
    { action: "obs.chapter", label: "Add a recording chapter" },
  ],
} as const;
