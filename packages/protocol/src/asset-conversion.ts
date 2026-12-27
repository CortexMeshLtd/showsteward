/**
 * What converting a file on import did, and the original that was kept (roadmap 7.2; S-A04).
 * Its own file because both the asset shapes (assets.ts) and the import jobs (media-convert.ts)
 * use it, and neither may import the other first.
 */
import { z } from "zod";

/**
 * Limits on what is converted. A file that needs converting may arrive larger than the store
 * keeps (S-A04's 212 MB 4K video), because the converted copy is what is checked against the
 * store's limits.
 */
export const CONVERT_LIMITS = {
  /** Largest file accepted for converting, bytes (2 GiB). */
  maxSourceBytes: 2 * 1024 * 1024 * 1024,
  /** The size videos are scaled to fit, as the long and short side: 1080p. */
  maxVideoLongSide: 1920,
  maxVideoShortSide: 1080,
  /** Videos and moving pictures faster than this are slowed to it, frames per second. */
  maxFps: 60,
} as const;

/** What converting did to a file, for S-A04's line and S-A03's details. */
export const assetConversionSchema = z.object({
  /** The format it arrived in, as the streamer knows it: "MOV", "GIF", "MP4 (H.265)", "FLAC". */
  from: z.string().min(1).max(40),
  /** The format it was saved in: "WebM", "OGG", "PNG". */
  to: z.string().min(1).max(40),
  /**
   * The changes, each a short phrase: "converted MOV to WebM", "kept the transparent background",
   * "scaled 4K to 1080p", "re-saved". In the order they were made.
   */
  changes: z.array(z.string().min(1).max(120)).max(10),
  /** The whole sentence S-A04 shows: "Converted MOV to WebM so the transparent background works. 48 MB became 6.2 MB." */
  summary: z.string().min(1).max(500),
  /** Size of the file as it arrived, and as saved. */
  bytesBefore: z.number().int().min(0),
  bytesAfter: z.number().int().min(0),
});
export type AssetConversion = z.output<typeof assetConversionSchema>;

/** The original of a converted file, kept so it can be converted again later (S-A04's footnote). The Core's own record. */
export const assetOriginalSchema = z.object({
  /** Its name in the media folder's `originals`: 32 hex digits of its SHA-256 and an extension. */
  file: z.string().regex(/^[0-9a-f]{32}\.[a-z0-9]{1,8}$/),
  bytes: z.number().int().min(0),
  /** As assetConversionSchema.from. */
  format: z.string().min(1).max(40),
});
export type AssetOriginal = z.output<typeof assetOriginalSchema>;
