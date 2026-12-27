/**
 * S-A14 "Add to library" while it works: each picture, video and sound in a shared animation is
 * opened and re-saved by ShowSteward as it is added, which can take a while for a video. The
 * `animationPackages.importing` topic says how far it is, so the screen can show it and offer
 * Cancel (`animationPackages.cancel`, which stops it and takes away anything already added).
 *
 * Its own file so the shapes of animation packages (animation-packages.ts) stay as they were.
 */
import { z } from "zod";
import { PACKAGE_LIMITS, packageImportIdSchema } from "./animation-packages.js";

export const packageImportProgressSchema = z.object({
  /** The opened file being added; null when nothing is being added. */
  importId: packageImportIdSchema.nullable(),
  /** The file being added now, counted from 1; 0 before the first. */
  file: z.number().int().min(0),
  /** How many files from inside it are added (built-in files already on this computer are not counted). */
  files: z.number().int().min(0),
  /** The file's name, as the package gives it. */
  name: z.string().max(PACKAGE_LIMITS.maxNameLength),
  /** How far re-saving this file is, 0 to 1; null when it cannot be told. */
  progress: z.number().min(0).max(1).nullable(),
  /** About how long this file has left; null until it can be told. */
  secondsLeft: z.number().int().min(0).nullable(),
  /** This file is a video that is converted once the stream ends ("Wait to convert videos while I am live"). */
  heldWhileLive: z.boolean(),
});
export type PackageImportProgress = z.output<typeof packageImportProgressSchema>;

/** Nothing is being added. */
export const NO_PACKAGE_IMPORT: PackageImportProgress = {
  importId: null,
  file: 0,
  files: 0,
  name: "",
  progress: null,
  secondsLeft: null,
  heldWhileLive: false,
};
