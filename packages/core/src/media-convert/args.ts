/**
 * FFmpeg's command lines, built from a plan as fixed lists: no shell, no string joining, the file
 * names passed as single arguments with the `file:` protocol named (so a name with a colon, or one
 * starting with "-", is only ever a file name).
 *
 * Every run:
 * - `-nostdin`, `-n` (never overwrite: the output is a new temporary name), `-v error`;
 * - `-protocol_whitelist file` and the demuxer forced with `-f` (container.ts): no network, no
 *   playlists, no other files opened through the input;
 * - `-max_alloc` and `-max_pixels` against files built to exhaust memory;
 * - `-fs` (the most the store would keep) so a runaway output stops early;
 * - metadata, chapters, subtitles and data streams dropped (`-map_metadata -1`, `-sn -dn`): nothing
 *   but the picture and sound reaches OBS, and no location tags from a phone.
 *
 * Pure: the tests check the lists as tables.
 */
import { ASSET_LIMITS } from "@showsteward/protocol";
import type { Container } from "./container.js";

/** Largest single block FFmpeg may allocate (an 8192 x 8192 picture at 16 bits a channel is 512 MiB). */
export const MAX_ALLOC_BYTES = 1024 * 1024 * 1024;
/** Most pixels in one picture: the store's largest side, squared. */
export const MAX_PIXELS = ASSET_LIMITS.maxSide * ASSET_LIMITS.maxSide;

export type TargetFormat = "webm" | "ogg" | "png" | "jpeg" | "wav";

/** What one run makes. */
export interface ConvertSpec {
  readonly target: TargetFormat;
  /** WebM: keep the see-through background (yuva420p). */
  readonly alpha: boolean;
  /** WebM, and a theme's PNG or JPEG picture (S-O07): the size to scale to, already turned upright (even for WebM); null to keep the size. */
  readonly scale: { readonly width: number; readonly height: number } | null;
  /** WebM: slow to this many frames a second; null to keep the rate. */
  readonly fpsCap: number | null;
  /** WebM: keep the first sound track (as Opus). */
  readonly audio: boolean;
  /** OGG and WebM: mix more than two channels down to stereo. */
  readonly downmix: boolean;
  /** WebM from a moving picture: sharper settings for drawn pictures. */
  readonly drawn: boolean;
  /** The source is VP8/VP9 with alpha in WebM: only libvpx's decoder reads its alpha. */
  readonly libvpxDecoder: "libvpx" | "libvpx-vp9" | null;
  /** Largest output, bytes. */
  readonly maxBytes: number;
}

/** The input half: shared by FFprobe and FFmpeg. */
export function inputArgs(file: string, container: Container, options: { probe?: boolean; libvpxDecoder?: "libvpx" | "libvpx-vp9" | null } = {}): string[] {
  return [
    "-max_alloc",
    String(MAX_ALLOC_BYTES),
    "-protocol_whitelist",
    "file",
    "-max_pixels",
    String(MAX_PIXELS),
    "-f",
    container.demuxer,
    ...(options.libvpxDecoder && !options.probe ? ["-c:v", options.libvpxDecoder] : []),
    "-i",
    `file:${file}`,
  ];
}

const OPUS_BITRATE = "160k";

function videoArgs(spec: ConvertSpec): string[] {
  const filters: string[] = [];
  if (spec.fpsCap !== null) filters.push(`fps=${spec.fpsCap}`);
  if (spec.scale) filters.push(`scale=${spec.scale.width}:${spec.scale.height}:flags=lanczos`);
  return [
    "-map",
    "0:v:0",
    ...(spec.audio ? ["-map", "0:a:0?"] : ["-an"]),
    ...(filters.length > 0 ? ["-vf", filters.join(",")] : []),
    "-c:v",
    "libvpx-vp9",
    "-pix_fmt",
    spec.alpha ? "yuva420p" : "yuv420p",
    // Constant quality: as small as the picture allows.
    "-b:v",
    "0",
    "-crf",
    spec.drawn ? "28" : "32",
    "-deadline",
    "good",
    "-cpu-used",
    "4",
    "-row-mt",
    "1",
    // libvpx cannot use alternate reference frames together with alpha.
    ...(spec.alpha ? ["-auto-alt-ref", "0"] : []),
    ...(spec.audio ? ["-c:a", "libopus", "-b:a", OPUS_BITRATE, ...(spec.downmix ? ["-ac", "2"] : [])] : []),
    "-f",
    "webm",
  ];
}

/** A theme's picture scaled down to fit (S-O07), with the same filter videos use. */
function stillScale(spec: ConvertSpec): string[] {
  return spec.scale ? ["-vf", `scale=${spec.scale.width}:${spec.scale.height}:flags=lanczos`] : [];
}

function outputArgs(spec: ConvertSpec): string[] {
  switch (spec.target) {
    case "webm":
      return videoArgs(spec);
    case "ogg":
      return ["-map", "0:a:0", "-vn", "-c:a", "libopus", "-b:a", OPUS_BITRATE, ...(spec.downmix ? ["-ac", "2"] : []), "-f", "ogg"];
    case "wav":
      return ["-map", "0:a:0", "-vn", "-c:a", "pcm_s16le", "-f", "wav"];
    case "png":
      return ["-map", "0:v:0", "-frames:v", "1", ...stillScale(spec), "-c:v", "png", "-f", "image2", "-update", "1"];
    case "jpeg":
      return ["-map", "0:v:0", "-frames:v", "1", ...stillScale(spec), "-c:v", "mjpeg", "-q:v", "2", "-f", "image2", "-update", "1"];
  }
}

/** The whole FFmpeg command line (without the program). Progress goes to standard output as key=value lines. */
export function convertArgs(input: string, container: Container, output: string, spec: ConvertSpec): string[] {
  return [
    "-hide_banner",
    "-nostdin",
    "-n",
    "-v",
    "error",
    "-progress",
    "pipe:1",
    "-nostats",
    ...inputArgs(input, container, { libvpxDecoder: spec.libvpxDecoder }),
    "-map_metadata",
    "-1",
    "-map_chapters",
    "-1",
    "-sn",
    "-dn",
    ...outputArgs(spec),
    "-fs",
    String(spec.maxBytes + 1),
    `file:${output}`,
  ];
}
