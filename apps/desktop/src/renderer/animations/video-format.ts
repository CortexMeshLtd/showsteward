/** What a video animation's page works out (S-O88): where the video is for each choice, and what its file is. Pure, so it is tested alone. */
import type { Asset, VideoAnimation } from "@showsteward/protocol";
import { seconds } from "./animations-format.js";

export type VideoPlace = "bottom" | "whole" | "corner";
export const PLACES: readonly { readonly place: VideoPlace; readonly label: string }[] = [
  { place: "bottom", label: "Bottom, full width" },
  { place: "whole", label: "Whole screen" },
  { place: "corner", label: "Corner" },
];
/** How big each is to begin with, as a share of the screen. */
export const PLACE_SIZES: Readonly<Record<VideoPlace, number>> = { bottom: 0.45, whole: 1, corner: 0.3 };
export const SMALLEST = 0.1;

type Box = NonNullable<VideoAnimation["video"]["box"]>;
type Stage = VideoAnimation["stage"];
/** From the edges of the screen to a video in the corner, px. */
const MARGIN = 40;

/** Where a video is. Null: all of the screen. `shape`: its width over its height. */
export function boxFor(place: VideoPlace, size: number, { width: W, height: H }: Stage, shape: number): Box | null {
  if (place === "bottom") {
    const height = Math.round(H * size);
    return { x: 0, y: H - height, width: W, height };
  }
  if (place === "corner") {
    // As wide as was asked, unless a tall one would then be higher than the screen.
    const width = Math.round(Math.min(W * size, (H - 2 * MARGIN) * shape));
    const height = Math.round(width / shape);
    return { x: W - MARGIN - width, y: H - MARGIN - height, width, height };
  }
  if (size >= 1) return null;
  const [width, height] = [Math.round(W * size), Math.round(H * size)];
  return { x: Math.round((W - width) / 2), y: Math.round((H - height) / 2), width, height };
}

/** Which choice a box is, and how big; null for one put somewhere else, as an older animation's may be. */
export function placeOf(box: Box | null, stage: Stage, shape: number): { readonly place: VideoPlace; readonly size: number } | null {
  if (!box) return { place: "whole", size: 1 };
  // Both sides were rounded to whole pixels: the size that gives them both back.
  const either = (at: (most: 0.5 | -0.5) => readonly [number, number]): number => (Math.max(...at(-0.5)) + Math.min(...at(0.5))) / 2;
  const sizes: Readonly<Record<VideoPlace, number>> = {
    bottom: box.height / stage.height,
    whole: either((by) => [(box.width + by) / stage.width, (box.height + by) / stage.height]),
    corner: box.width / stage.width,
  };
  for (const { place } of PLACES) {
    const same = boxFor(place, sizes[place], stage, shape);
    if (same && (["x", "y", "width", "height"] as const).every((side) => Math.abs(same[side] - box[side]) <= 1)) return { place, size: sizes[place] };
  }
  return null;
}

export const shapeOf = (file: Pick<Asset, "width" | "height"> | undefined): number => (file?.width && file.height ? file.width / file.height : 16 / 9);

/** "party-parrot.webm · 6.5 s · see-through". */
export const fileWords = (file: Pick<Asset, "name" | "durationMs" | "alpha">): string =>
  [file.name, file.durationMs === null ? null : seconds(file.durationMs), file.alpha ? "see-through" : null].filter(Boolean).join(" · ");
