/**
 * Converting files on import (roadmap 7.2; mock-ups S-A04 Asset importer, S-A14 Import a shared
 * animation): the shapes behind `assets.importStart`, `assets.importCancel`, `assets.importDismiss`,
 * `assets.importJobs` and the `assets.imports` topic.
 *
 * Files OBS cannot play well are converted by an LGPL build of FFmpeg that ships beside the app:
 * MOV and other videos become VP9 WebM (with the see-through background kept), videos larger than
 * 1080p are scaled to 1080p, GIF and other moving pictures become short videos, sounds OBS cannot
 * play become OGG (Opus), and pictures in other formats become PNG. Each file says plainly what
 * happened to it (S-A04): "Converted MOV to WebM so the transparent background works. 48 MB became
 * 6.2 MB."
 *
 * Importing is a job: `assets.importStart` answers at once with the job, and the job's progress
 * and outcome arrive on `assets.imports`. Jobs run one at a time ("Next in line"). With
 * "wait to convert videos while I am live" on, a video that needs converting waits until the
 * stream ends. The streamer's original file is never changed; ShowSteward keeps the original of
 * anything it converts so it can be converted again later.
 */
import { z } from "zod";
import { assetConversionSchema } from "./asset-conversion.js";
import { ASSET_KINDS, ASSET_LIMITS, assetImportResultSchema, STREAM_SAFETY } from "./assets.js";

/**
 * Where an import job is.
 * - waiting: in line behind another file ("Next in line"), or held while live (`heldWhileLive`).
 * - checking: being copied in and recognised.
 * - converting: FFmpeg is working; `progress` and `secondsLeft` say how far.
 * - added / not-added: finished; `result` says how. "not-added" carries the reason.
 * - cancelled: the streamer cancelled it; nothing was added.
 */
export const ASSET_IMPORT_STATES = ["waiting", "checking", "converting", "added", "not-added", "cancelled"] as const;
export type AssetImportState = (typeof ASSET_IMPORT_STATES)[number];

export const assetImportJobIdSchema = z.string().regex(/^[a-z0-9-]{8,64}$/, "must be an import job id");

/** One file in S-A04's list. */
export const assetImportJobSchema = z.object({
  id: assetImportJobIdSchema,
  /** The file's own name: "creeper-pop.mov". */
  fileName: z.string().min(1).max(260),
  /** Size of the file as picked; null until it has been looked at. */
  bytes: z.number().int().min(0).nullable(),
  /** What it is (the row's icon); null until it has been recognised. Converted files: what they become. */
  kind: z.enum(ASSET_KINDS).nullable(),
  state: z.enum(ASSET_IMPORT_STATES),
  /** While waiting: true when it is a video held until the stream ends ("Wait to convert videos while I am live"). */
  heldWhileLive: z.boolean(),
  /** While converting: 0 to 1, or null when FFmpeg cannot tell how far it is yet. */
  progress: z.number().min(0).max(1).nullable(),
  /** While converting: about how long is left ("About 40 seconds left"); null until it can be told. */
  secondsLeft: z.number().int().min(0).nullable(),
  /**
   * The line under the file, in S-A04's words: "Next in line.", "This video is 4K. It will be
   * scaled to 1080p to keep OBS smooth.", "No changes needed.", the conversion's summary, or why
   * it was not added.
   */
  message: z.string().max(600),
  /** What converting does (while converting) or did (once added). Null when nothing is converted, or not yet known. */
  conversion: assetConversionSchema.nullable(),
  /** Once finished: the same result `assets.import` gives. */
  result: assetImportResultSchema.nullable(),
  /** Milliseconds since the Unix epoch. */
  createdAt: z.number().int().min(0),
  finishedAt: z.number().int().min(0).nullable(),
});
export type AssetImportJob = z.output<typeof assetImportJobSchema>;

/** Most jobs kept in the list; the oldest finished ones go first. */
export const MAX_IMPORT_JOBS = 200;

/** The `assets.imports` topic and `assets.importJobs`: every job, oldest first, and whether conversion is available. */
export const assetImportJobsSchema = z.object({
  jobs: z.array(assetImportJobSchema).max(MAX_IMPORT_JOBS),
  /** S-A04 "2 of 7 still working": jobs not yet finished, and all jobs listed. */
  working: z.number().int().min(0),
  total: z.number().int().min(0),
  /** Whether files can be converted on this computer, and if not, why (shown once above the list). */
  converter: z.object({ available: z.boolean(), reason: z.string().max(300).nullable() }),
});
export type AssetImportJobs = z.output<typeof assetImportJobsSchema>;

/** `assets.importStart`: a file the streamer picked. As `assets.import`, plus whether a video conversion waits while live. */
export const assetImportStartParamsSchema = z.object({
  path: z.string().min(1).max(ASSET_LIMITS.maxPathLength),
  name: z
    .string()
    .max(ASSET_LIMITS.maxNameLength * 4)
    .optional(),
  streamSafety: z.enum(STREAM_SAFETY).optional(),
  /** S-A04 "Wait to convert videos while I am live". Default: the saved choice (settings area "media-import"). */
  waitWhileLive: z.boolean().optional(),
});

export const assetImportJobTargetSchema = z.object({ id: assetImportJobIdSchema });

/** Settings area "media-import": S-A04's checkbox, remembered. On by default. */
export const mediaImportSettingsSchema = z.object({ waitWhileLive: z.boolean() });
export type MediaImportSettings = z.output<typeof mediaImportSettingsSchema>;
