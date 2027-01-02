import type { ObsData } from "./client.js";

/** The parts of a scene item's transform that can be set (SetSceneItemTransform): OBS works the others out (width, sourceWidth...). */
const SETTABLE = [
  "positionX",
  "positionY",
  "rotation",
  "scaleX",
  "scaleY",
  "alignment",
  "boundsType",
  "boundsAlignment",
  "boundsWidth",
  "boundsHeight",
  "cropLeft",
  "cropRight",
  "cropTop",
  "cropBottom",
] as const;

/**
 * An item's transform as OBS gave it, to be given back. OBS says 0 for the box of an item that has none, and refuses the whole request
 * when it gets that 0 back: it takes 1 or more.
 */
export function settableTransform(transform: ObsData): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  for (const key of SETTABLE) {
    const value = transform[key];
    if ((key === "boundsWidth" || key === "boundsHeight") && !(Number(value) >= 1)) continue;
    if (typeof value === "number" || (typeof value === "string" && value.length <= 64)) out[key] = value;
  }
  return out;
}
