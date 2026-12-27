/**
 * Reading what is inside a file with FFprobe, for files the store's own check could not take.
 *
 * FFprobe rather than parsing `ffmpeg -i`: FFprobe prints JSON with a fixed shape (pixel format,
 * frame rate, rotation, alpha tags), where `ffmpeg -i` prints a human summary whose wording changes
 * between versions. FFprobe ships in the same build and shares its libraries, so it costs about
 * 0.3 MB on Windows.
 *
 * Arguments and parsing are pure (tested as tables); running it is the converter's job.
 */
import { inputArgs } from "./args.js";
import type { Container } from "./container.js";

export interface ProbedVideo {
  readonly codec: string;
  /** ProRes "4444", H.264 "High"; null when FFprobe gives none. */
  readonly profile: string | null;
  /** As stored, before rotation. */
  readonly width: number;
  readonly height: number;
  readonly pixFmt: string | null;
  /** The picture has a see-through part (an alpha channel, or VP8/VP9 alpha in WebM). */
  readonly alpha: boolean;
  /** Frames per second, or null when it cannot be told (a picture, a variable rate). */
  readonly fps: number | null;
  /** Phone videos say to turn the picture: 0, 90, 180 or 270 degrees. */
  readonly rotation: 0 | 90 | 180 | 270;
}

export interface ProbedAudio {
  readonly codec: string;
  readonly channels: number | null;
  readonly sampleRate: number | null;
}

export interface Probed {
  readonly durationMs: number | null;
  /** The first real video stream (a cover picture in a sound file does not count). */
  readonly video: ProbedVideo | null;
  readonly audio: ProbedAudio | null;
}

/** FFprobe's arguments: JSON out, the format forced, files only. */
export function probeArgs(file: string, container: Container): string[] {
  return ["-hide_banner", "-v", "error", ...inputArgs(file, container, { probe: true }), "-of", "json", "-show_format", "-show_streams"];
}

const ALPHA_PIXEL_FORMATS = /^(yuva|rgba|bgra|argb|abgr|gbrap|ya8|ya16|rgba64|bgra64)/;

const num = (value: unknown): number | null => {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
};

const str = (value: unknown): string | null => (typeof value === "string" && value.length > 0 ? value.slice(0, 64) : null);

/** "30000/1001" -> 29.97. Null for "0/0" and nonsense. */
export function parseRate(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const [n, d] = value.split("/").map(Number);
  if (n === undefined || !Number.isFinite(n) || n <= 0) return null;
  const rate = d === undefined ? n : Number.isFinite(d) && d > 0 ? n / d : NaN;
  return Number.isFinite(rate) && rate > 0 && rate <= 1000 ? rate : null;
}

function rotationOf(stream: Record<string, unknown>): 0 | 90 | 180 | 270 {
  const tags = (stream.tags ?? {}) as Record<string, unknown>;
  let degrees = num(tags.rotate);
  const sideData = Array.isArray(stream.side_data_list) ? (stream.side_data_list as Record<string, unknown>[]) : [];
  for (const entry of sideData) {
    const r = num(entry.rotation);
    if (r !== null) degrees = r;
  }
  const turned = (((Math.round((degrees ?? 0) / 90) * 90) % 360) + 360) % 360;
  return turned as 0 | 90 | 180 | 270;
}

/** FFprobe's JSON as Probed. Null when it is not FFprobe's output. */
export function parseProbe(json: string): Probed | null {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const root = data as { streams?: unknown; format?: unknown };
  const streams = Array.isArray(root.streams) ? (root.streams as Record<string, unknown>[]) : [];
  const format = (typeof root.format === "object" && root.format !== null ? root.format : {}) as Record<string, unknown>;
  let video: ProbedVideo | null = null;
  let audio: ProbedAudio | null = null;
  for (const s of streams) {
    const type = s.codec_type;
    const disposition = (s.disposition ?? {}) as Record<string, unknown>;
    if (type === "video" && !video && disposition.attached_pic !== 1) {
      const width = num(s.width);
      const height = num(s.height);
      if (!width || !height) continue;
      const pixFmt = str(s.pix_fmt);
      const tags = (s.tags ?? {}) as Record<string, unknown>;
      const alphaTag = tags.alpha_mode ?? tags.ALPHA_MODE;
      video = {
        codec: str(s.codec_name) ?? "unknown",
        profile: str(s.profile),
        width: Math.round(width),
        height: Math.round(height),
        pixFmt,
        alpha: (pixFmt !== null && ALPHA_PIXEL_FORMATS.test(pixFmt)) || alphaTag === "1",
        fps: parseRate(s.avg_frame_rate) ?? parseRate(s.r_frame_rate),
        rotation: rotationOf(s),
      };
    }
    if (type === "audio" && !audio) {
      audio = { codec: str(s.codec_name) ?? "unknown", channels: num(s.channels), sampleRate: num(s.sample_rate) };
    }
  }
  const seconds = num(format.duration);
  return { durationMs: seconds !== null && seconds >= 0 ? Math.round(seconds * 1000) : null, video, audio };
}
