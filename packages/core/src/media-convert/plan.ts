/**
 * What happens to each kind of file on import (S-A04, S-A14), and the words for it. Pure: the
 * tests check it as a table of input kinds and actions.
 *
 * | Arrives as                                    | Becomes                         |
 * |-----------------------------------------------|---------------------------------|
 * | PNG, JPEG, WebP, still GIF, SVG               | kept as it is                   |
 * | MP3, OGG (Vorbis, Opus), plain WAV            | kept as it is                   |
 * | WebM (VP8, VP9, AV1), MP4 (H.264, VP9, AV1)   | kept, when 1080p or smaller     |
 * |   ... larger than 1080p                       | VP9 WebM scaled to fit 1080p    |
 * | MOV (any codec, ProRes 4444 with alpha too)   | VP9 WebM, see-through kept      |
 * | MP4 with H.265, MKV, AVI, other WebM codecs   | VP9 WebM                        |
 * | Animated GIF, APNG, animated WebP             | VP9 WebM, see-through kept      |
 * | FLAC, M4A/AAC, AIFF, compressed WAV, OGG FLAC | OGG (Opus)                      |
 * | BMP, TIFF, AVIF, HEIC                         | PNG                             |
 * | Re-save (S-A14, a shared animation's files)   | every picture, video and sound  |
 * |                                               | opened and written again: PNG,  |
 * |                                               | JPEG, WebM, OGG or WAV          |
 *
 * Videos are scaled to fit 1920 x 1080 (or 1080 x 1920 standing up) and slowed to 60 frames a
 * second at most. More than two sound channels are mixed down to stereo.
 *
 * `fitPicture` (a theme's picture, S-O07): a still picture bigger than 1920 x 1080 (1080 x 1920
 * standing up) is scaled down to fit, keeping its shape, and stays a JPEG when it was one (PNG
 * otherwise). One that fits is kept as it is.
 */
import { ASSET_LIMITS, CONVERT_LIMITS, themePictureFit, themePictureTooBig, type AssetConversion, type AssetKind } from "@showsteward/protocol";
import type { MediaFacts, Sniffed } from "../assets/index.js";
import type { ConvertSpec, TargetFormat } from "./args.js";
import type { Container } from "./container.js";
import type { Probed } from "./probe.js";

export type ConversionFamily = "video" | "animation" | "sound" | "still";

export interface ConversionPlan {
  readonly family: ConversionFamily;
  /** What the file becomes. */
  readonly kind: AssetKind;
  /** As the streamer knows the formats: "MOV" to "WebM". */
  readonly from: string;
  readonly to: string;
  readonly extension: string;
  readonly originalExtension: string;
  readonly spec: ConvertSpec;
  /** For progress: how long the source plays, or null. */
  readonly durationMs: number | null;
  /** S-A04's line while it works. */
  readonly doing: string;
  /** Short phrases for what it does, in order. */
  readonly changes: readonly string[];
  /** The summary's first sentence(s), before the sizes. */
  readonly lead: string;
  /** Whether the summary ends with "48 MB became 6.2 MB." (videos, as S-A04 shows them). */
  readonly showSizes: boolean;
  /** A still picture's size once converted (upright, scaled when it is); null for the other families. */
  readonly size: { readonly width: number; readonly height: number } | null;
}

export type PlanResult = { readonly action: "refuse"; readonly reason: string } | { readonly action: "convert"; readonly plan: ConversionPlan };

/**
 * Before anything is run: whether a file the store's own check took needs converting. "check": it was
 * refused, so look inside it. `fitPicture`: a still picture too big for a theme is converted to scale it.
 */
export function firstLook(sniffed: Sniffed, resave: boolean, fitPicture = false): "keep" | "convert" | "check" {
  if (!sniffed.ok) return "check";
  const facts = sniffed.facts;
  if (resave) return facts.format === "svg" ? "keep" : "convert";
  if (facts.kind === "animated-image") return "convert";
  if (facts.kind === "video" && tooLarge(facts.width ?? 0, facts.height ?? 0)) return "convert";
  if (fitPicture && facts.kind === "image" && facts.format !== "svg" && themePictureTooBig(facts.width ?? 0, facts.height ?? 0)) return "convert";
  return "keep";
}

const tooLarge = (width: number, height: number): boolean =>
  Math.max(width, height) > CONVERT_LIMITS.maxVideoLongSide || Math.min(width, height) > CONVERT_LIMITS.maxVideoShortSide;

/** "4K", "1440p", "8K": how a streamer names a video's size, from its shorter side. */
export function sizeName(width: number, height: number): string {
  const short = Math.min(width, height);
  if (short >= 4320) return "8K";
  if (short >= 2160) return "4K";
  return `${short}p`;
}

/** The size that fits the 1080p box, both sides even; null when it already fits. */
export function fitTo1080p(width: number, height: number): { width: number; height: number } | null {
  if (!tooLarge(width, height)) return null;
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  const factor = Math.min(CONVERT_LIMITS.maxVideoLongSide / long, CONVERT_LIMITS.maxVideoShortSide / short);
  const even = (n: number) => Math.max(2, Math.round((n * factor) / 2) * 2);
  return { width: even(width), height: even(height) };
}

/** "48 MB", "6.2 MB", "410 KB". */
export function sizeWords(bytes: number): string {
  const MB = 1024 * 1024;
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 10 * MB) return `${(Math.round((bytes / MB) * 10) / 10).toString()} MB`;
  return `${Math.round(bytes / MB)} MB`;
}

/** The format's name, refined from what is inside: an MP4 with H.265 is "MP4 (H.265)". */
function fromLabel(container: Container, probed: Probed, sniffed: Sniffed): string {
  if (sniffed.ok && sniffed.facts.format === "apng") return "APNG";
  if (container.label === "MP4" && probed.video?.codec === "hevc") return "MP4 (H.265)";
  if (container.label === "WAV" && probed.audio && !probed.audio.codec.startsWith("pcm_")) return "WAV";
  if (container.label === "OGG" && probed.audio?.codec === "flac") return "OGG (FLAC)";
  return container.label;
}

const STILL_CONTAINERS = new Set(["png_pipe", "jpeg_pipe", "bmp_pipe", "tiff_pipe"]);
const ANIMATION_CONTAINERS = new Set(["gif", "apng", "webp_anim"]);

function familyOf(container: Container, probed: Probed, sniffed: Sniffed): ConversionFamily | null {
  const facts: MediaFacts | null = sniffed.ok ? sniffed.facts : null;
  if (facts?.kind === "animated-image") return "animation";
  if (facts?.kind === "image") return "still";
  if (facts?.kind === "sound") return "sound";
  if (probed.video) {
    if (STILL_CONTAINERS.has(container.demuxer) || container.label === "AVIF" || container.label === "HEIC") return "still";
    if (container.demuxer === "webp_pipe") return "still";
    if (ANIMATION_CONTAINERS.has(container.demuxer)) return "animation";
    return "video";
  }
  if (probed.audio) return "sound";
  return null;
}

/** Re-saving, and scaling a theme's picture, keep a JPEG a JPEG; everything else becomes PNG. */
function stillTarget(sniffed: Sniffed, keepJpeg: boolean): TargetFormat {
  return keepJpeg && sniffed.ok && sniffed.facts.format === "jpeg" ? "jpeg" : "png";
}

const TARGET_WORDS: Readonly<Record<TargetFormat, { to: string; extension: string; kind: AssetKind }>> = {
  webm: { to: "WebM", extension: "webm", kind: "video" },
  ogg: { to: "OGG", extension: "ogg", kind: "sound" },
  wav: { to: "WAV", extension: "wav", kind: "sound" },
  png: { to: "PNG", extension: "png", kind: "image" },
  jpeg: { to: "JPEG", extension: "jpg", kind: "image" },
};

/** Decides what converting does, from what FFprobe found. */
export function planConversion(input: { container: Container; probed: Probed; sniffed: Sniffed; resave: boolean; fitPicture?: boolean }): PlanResult {
  const { container, probed, sniffed, resave } = input;
  const family = familyOf(container, probed, sniffed);
  if (!family) return { action: "refuse", reason: "There is no picture or sound in this file that ShowSteward can use." };
  const facts = sniffed.ok ? sniffed.facts : null;
  const durationMs = probed.durationMs ?? facts?.durationMs ?? null;
  if (family !== "still" && durationMs !== null && durationMs > ASSET_LIMITS.maxDurationMs) {
    return { action: "refuse", reason: `This is longer than ${ASSET_LIMITS.maxDurationMs / 60_000} minutes, the most a sound or video can be.` };
  }
  const from = fromLabel(container, probed, sniffed);
  const upright = probed.video
    ? probed.video.rotation % 180 === 0
      ? { w: probed.video.width, h: probed.video.height }
      : { w: probed.video.height, h: probed.video.width }
    : null;
  if (upright && Math.max(upright.w, upright.h) > ASSET_LIMITS.maxSide) {
    return {
      action: "refuse",
      reason: `This is ${upright.w} × ${upright.h} pixels. Pictures and videos can be at most ${ASSET_LIMITS.maxSide} pixels on each side; scale it down, then add it.`,
    };
  }

  // S-O07: a theme's picture bigger than 1920 x 1080 is scaled down to fit, keeping its shape.
  const fit =
    input.fitPicture === true && family === "still" && upright && themePictureTooBig(upright.w, upright.h) ? themePictureFit(upright.w, upright.h) : null;
  const target: TargetFormat =
    family === "video" || family === "animation"
      ? "webm"
      : family === "sound"
        ? resave && facts?.format === "wav"
          ? "wav"
          : "ogg"
        : stillTarget(sniffed, resave || fit !== null);
  const words = TARGET_WORDS[target];
  const alpha = family === "video" || family === "animation" ? (probed.video?.alpha ?? false) || (facts?.alpha ?? false) : false;
  const videoScale = target === "webm" && upright ? fitTo1080p(upright.w, upright.h) : null;
  const scale = videoScale ?? fit;
  const fps = probed.video?.fps ?? null;
  const fpsCap = target === "webm" && fps !== null && fps > CONVERT_LIMITS.maxFps + 0.5 ? CONVERT_LIMITS.maxFps : null;
  const channels = probed.audio?.channels ?? null;
  const audio = family === "video" && probed.audio !== null;
  const downmix = (family === "sound" || audio) && channels !== null && channels > 2;
  const vpxAlpha = container.demuxer === "matroska" && alpha && (probed.video?.codec === "vp9" || probed.video?.codec === "vp8");
  const spec: ConvertSpec = {
    target,
    alpha,
    scale,
    fpsCap,
    audio,
    downmix,
    drawn: family === "animation",
    libvpxDecoder: vpxAlpha ? (probed.video?.codec === "vp8" ? "libvpx" : "libvpx-vp9") : null,
    maxBytes: ASSET_LIMITS.maxBytes[words.kind],
  };

  const sameFormat = from === words.to || (from === "WebM" && target === "webm") || (from === "JPEG" && target === "jpeg");
  const changes: string[] = [];
  if (resave) changes.push(sameFormat ? "re-saved" : `re-saved as ${words.to}`);
  else if (family === "animation") changes.push(`converted ${from} to a short video`);
  else if (!sameFormat) changes.push(`converted ${from} to ${words.to}`);
  // A theme's picture, in the words S-O07 uses: "3840 × 2160" down to "1920 × 1080".
  const fitWords = fit && upright ? { from: `${upright.w} × ${upright.h}`, to: `${fit.width} × ${fit.height}` } : null;
  if (alpha) changes.push("kept the transparent background");
  if (videoScale && upright) changes.push(`scaled ${sizeName(upright.w, upright.h)} to 1080p`);
  if (fitWords) changes.push(`scaled ${fitWords.from} down to ${fitWords.to}`);
  if (fpsCap !== null) changes.push(`slowed to ${fpsCap} frames a second`);
  if (downmix) changes.push("mixed down to stereo");

  const scaled = videoScale && upright ? sizeName(upright.w, upright.h) : null;
  let doing: string;
  let lead: string;
  if (resave && fitWords) {
    doing = `Opening and re-saving it. This picture is ${fitWords.from}; it will be scaled down to ${fitWords.to} so OBS stays smooth.`;
    lead = `Opened and re-saved by ShowSteward. It was ${fitWords.from} and was scaled down to ${fitWords.to} so OBS stays smooth.`;
  } else if (resave) {
    doing = scaled
      ? `Opening and re-saving it. This video is ${scaled}; it will be scaled to 1080p to keep OBS smooth.`
      : "Opening and re-saving it, so only what ShowSteward wrote is added.";
    lead = scaled ? `Opened and re-saved by ShowSteward. It was ${scaled} and was scaled to 1080p to keep OBS smooth.` : "Opened and re-saved by ShowSteward.";
  } else if (fitWords) {
    doing = `This picture is ${fitWords.from}. It will be scaled down to ${fitWords.to} so OBS stays smooth.`;
    lead = sameFormat
      ? `Scaled this ${fitWords.from} picture down to ${fitWords.to} so OBS stays smooth.`
      : `Scaled this ${fitWords.from} picture down to ${fitWords.to} so OBS stays smooth, and saved it as ${words.to}.`;
  } else if (family === "animation") {
    doing = `Converting ${from} to a short video, so it can start on time, pause, and use far less memory in OBS.`;
    lead = `Converted ${from} to a short video. That lets it start on time, pause, and use far less memory in OBS.`;
  } else if (scaled && (sameFormat || sniffed.ok)) {
    // A video OBS could play, only too large (S-A04's 4K line).
    doing = `This video is ${scaled}. It will be scaled to 1080p to keep OBS smooth.`;
    lead = sameFormat
      ? `Scaled this ${scaled} video to 1080p to keep OBS smooth.`
      : `Scaled this ${scaled} video to 1080p to keep OBS smooth, and saved it as ${words.to}.`;
  } else {
    const why = alpha ? "so the transparent background works" : family === "still" ? "so OBS can show it" : "so OBS can play it";
    doing = scaled
      ? `This video is ${scaled}. It will be converted from ${from} to ${words.to} and scaled to 1080p to keep OBS smooth.`
      : `Converting ${from} to ${words.to} ${why}.`;
    lead = scaled ? `Converted ${from} to ${words.to} and scaled it from ${scaled} to 1080p to keep OBS smooth.` : `Converted ${from} to ${words.to} ${why}.`;
  }

  return {
    action: "convert",
    plan: {
      family,
      kind: words.kind,
      from,
      to: words.to,
      extension: words.extension,
      originalExtension: container.extension,
      spec,
      durationMs,
      doing,
      changes,
      lead,
      showSizes: family === "video",
      size: family === "still" && upright ? (fit ?? { width: upright.w, height: upright.h }) : null,
    },
  };
}

/** What a finished conversion did, with its sizes: the asset's `conversion`. */
export function describeConversion(plan: ConversionPlan, bytesBefore: number, bytesAfter: number): AssetConversion {
  const sizes = plan.showSizes ? ` ${sizeWords(bytesBefore)} became ${sizeWords(bytesAfter)}.` : "";
  return { from: plan.from, to: plan.to, changes: [...plan.changes], summary: `${plan.lead}${sizes}`, bytesBefore, bytesAfter };
}
