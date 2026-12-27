/**
 * Words and numbers the animation editor shows (mock-ups S-A05 and S-A07). Pure.
 */
import type { AnimationEntry, AnimationLayer } from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { LONG_NAME, useName } from "../animations-format.js";

/** S-A05's timeline clock: "0.60". */
export const clock = (ms: number): string => (Math.max(0, ms) / 1000).toFixed(2);

/** "/ 6.00 s". */
export const clockLength = (ms: number): string => `/ ${clock(ms)} s`;

/** S-A05's Simple view transport: "1.9 / 6.0 s". */
export const shortProgress = (ms: number, durationMs: number): string =>
  `${(Math.max(0, Math.min(ms, durationMs)) / 1000).toFixed(1)} / ${(durationMs / 1000).toFixed(1)} s`;

/** "6.0 s". */
export const oneDecimal = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

/** The icon each kind of layer has in the lists and the timeline (S-A05, S-A07). */
export const LAYER_ICON: Readonly<Record<AnimationLayer["type"], IconName>> = {
  text: "type",
  image: "image",
  "animated-image": "image",
  video: "video",
  shape: "max",
  particles: "sparkle",
  sound: "volume",
  group: "folder",
};

/** The chip beside the inspector's heading (S-A05 "Text"). */
export const LAYER_KIND: Readonly<Record<AnimationLayer["type"], string>> = {
  text: "Text",
  image: "Image",
  "animated-image": "Moving image",
  video: "Video",
  shape: "Shape",
  particles: "Particles",
  sound: "Sound",
  group: "Group",
};

/** S-A07's count beside the heading: "7 layers". */
export const layersWord = (n: number): string => `${n} ${n === 1 ? "layer" : "layers"}`;

/** S-A05's chip: "Used by: Follow alert" (commands with their "!"), or "Not used yet". */
export function usedByChip(entry: AnimationEntry | undefined): string {
  if (!entry || entry.usedBy.length === 0) return "Not used yet";
  return `Used by: ${entry.usedBy.map(useName).join(", ")}`;
}

/** Where autosave has got to: S-A05's "Saved" beside Undo. */
export type SaveState =
  | { kind: "saved" }
  | { kind: "pending" }
  | { kind: "saving" }
  | { kind: "invalid"; problem: string }
  | { kind: "failed"; problem: string }
  /** Changed (or deleted) somewhere else while there were changes here: the editor asks which to keep. */
  | { kind: "changed"; deleted: boolean; problem: string }
  | { kind: "read-only" };

export function saveStateText(state: SaveState): string {
  switch (state.kind) {
    case "saved":
      return "Saved";
    case "pending":
    case "saving":
      return "Saving…";
    case "invalid":
      return "Not saved yet: needs a fix";
    case "failed":
      return "Not saved";
    case "changed":
      return "Not saved: changed somewhere else";
    case "read-only":
      return "Built-in: cannot be changed";
  }
}

/** S-A05's "Try it with": the animation's own name, a very long one, and one with numbers. */
export interface EditorTry {
  readonly label: string;
  readonly variables: Readonly<Record<string, string>>;
}

export const NUMBERS_NAME = "Pixel_Pal_2009_77";

export function editorTryOptions(samples: Readonly<Record<string, string>>): EditorTry[] {
  const user = samples.user;
  return [
    { label: user ? `${user}${user.length <= 12 ? " (short name)" : ""}` : "Its own sample", variables: samples },
    { label: "A very long name", variables: { ...samples, user: LONG_NAME } },
    { label: "A name with numbers", variables: { ...samples, user: NUMBERS_NAME } },
  ];
}
