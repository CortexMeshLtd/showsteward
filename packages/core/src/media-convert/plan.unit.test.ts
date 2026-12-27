/**
 * What happens to each kind of file (S-A04, S-A14), as a table: input kind -> action, and the
 * words the streamer sees.
 */
import { describe, expect, it } from "vitest";
import type { MediaFacts, Sniffed } from "../assets/index.js";
import type { Container } from "./container.js";
import { describeConversion, firstLook, fitTo1080p, planConversion, sizeName, sizeWords, type ConversionPlan } from "./plan.js";
import type { Probed, ProbedVideo } from "./probe.js";

const ok = (facts: Partial<MediaFacts> & Pick<MediaFacts, "kind" | "format">): Sniffed => ({
  ok: true,
  facts: { width: null, height: null, durationMs: null, frames: null, alpha: null, ...facts },
});
const refused: Sniffed = { ok: false, reason: "MOV videos cannot be added yet." };
const c = (demuxer: string, label: string, extension = label.toLowerCase()): Container => ({ demuxer, label, extension });
const video = (v: Partial<ProbedVideo> = {}): ProbedVideo => ({
  codec: "h264",
  profile: null,
  width: 1280,
  height: 720,
  pixFmt: "yuv420p",
  alpha: false,
  fps: 30,
  rotation: 0,
  ...v,
});
const probed = (p: Partial<Probed>): Probed => ({ durationMs: 5000, video: null, audio: null, ...p });

function plan(input: Parameters<typeof planConversion>[0]): ConversionPlan {
  const result = planConversion(input);
  if (result.action !== "convert") throw new Error(`refused: ${result.reason}`);
  return result.plan;
}

describe("first look, before anything runs", () => {
  it.each([
    ["PNG", ok({ kind: "image", format: "png" }), false, "keep"],
    ["SVG", ok({ kind: "image", format: "svg" }), false, "keep"],
    ["MP3", ok({ kind: "sound", format: "mp3" }), false, "keep"],
    ["1080p MP4", ok({ kind: "video", format: "mp4", width: 1920, height: 1080 }), false, "keep"],
    ["standing-up 1080p WebM", ok({ kind: "video", format: "webm", width: 1080, height: 1920 }), false, "keep"],
    ["1440p WebM", ok({ kind: "video", format: "webm", width: 2560, height: 1440 }), false, "convert"],
    ["animated GIF", ok({ kind: "animated-image", format: "gif" }), false, "convert"],
    ["a refused MOV", refused, false, "check"],
    ["re-saving a PNG", ok({ kind: "image", format: "png" }), true, "convert"],
    ["re-saving an SVG (checked as text instead)", ok({ kind: "image", format: "svg" }), true, "keep"],
  ] as const)("%s: %s", (_name, sniffed, resave, expected) => {
    expect(firstLook(sniffed, resave)).toBe(expected);
  });
});

describe("plan: input kind -> action", () => {
  it.each([
    // name, container, probed, sniffed, resave -> family, to, alpha, scale, words
    [
      "MOV ProRes 4444",
      c("mov", "MOV"),
      probed({ video: video({ codec: "prores", pixFmt: "yuva444p12le", alpha: true }) }),
      refused,
      false,
      "video",
      "WebM",
      true,
      null,
      "Converting MOV to WebM so the transparent background works.",
    ],
    [
      "MOV H.264",
      c("mov", "MOV"),
      probed({ video: video(), audio: { codec: "aac", channels: 2, sampleRate: 48000 } }),
      refused,
      false,
      "video",
      "WebM",
      false,
      null,
      "Converting MOV to WebM so OBS can play it.",
    ],
    [
      "MP4 H.265",
      c("mov", "MP4"),
      probed({ video: video({ codec: "hevc" }) }),
      { ok: false, reason: "H.265" },
      false,
      "video",
      "WebM",
      false,
      null,
      "Converting MP4 (H.265) to WebM so OBS can play it.",
    ],
    [
      "4K MP4",
      c("mov", "MP4"),
      probed({ video: video({ width: 3840, height: 2160 }) }),
      ok({ kind: "video", format: "mp4", width: 3840, height: 2160 }),
      false,
      "video",
      "WebM",
      false,
      { width: 1920, height: 1080 },
      "This video is 4K. It will be scaled to 1080p to keep OBS smooth.",
    ],
    ["MKV", c("matroska", "MKV"), probed({ video: video() }), refused, false, "video", "WebM", false, null, "Converting MKV to WebM so OBS can play it."],
    [
      "animated GIF",
      c("gif", "GIF"),
      probed({ video: video({ codec: "gif", pixFmt: "bgra", alpha: true }) }),
      ok({ kind: "animated-image", format: "gif", alpha: true }),
      false,
      "animation",
      "WebM",
      true,
      null,
      "Converting GIF to a short video, so it can start on time, pause, and use far less memory in OBS.",
    ],
    [
      "APNG",
      c("apng", "APNG", "png"),
      probed({ video: video({ codec: "apng", pixFmt: "rgba", alpha: true }) }),
      ok({ kind: "animated-image", format: "apng", alpha: true }),
      false,
      "animation",
      "WebM",
      true,
      null,
      "Converting APNG to a short video, so it can start on time, pause, and use far less memory in OBS.",
    ],
    [
      "animated WebP",
      c("webp_anim", "WebP"),
      probed({ durationMs: null, video: video({ codec: "webp_anim", pixFmt: "argb", alpha: true }) }),
      ok({ kind: "animated-image", format: "webp", durationMs: 800 }),
      false,
      "animation",
      "WebM",
      true,
      null,
      "Converting WebP to a short video, so it can start on time, pause, and use far less memory in OBS.",
    ],
    [
      "FLAC",
      c("flac", "FLAC"),
      probed({ audio: { codec: "flac", channels: 2, sampleRate: 44100 } }),
      refused,
      false,
      "sound",
      "OGG",
      false,
      null,
      "Converting FLAC to OGG so OBS can play it.",
    ],
    [
      "M4A with cover art",
      c("mov", "M4A"),
      probed({ audio: { codec: "aac", channels: 2, sampleRate: 44100 } }),
      refused,
      false,
      "sound",
      "OGG",
      false,
      null,
      "Converting M4A to OGG so OBS can play it.",
    ],
    [
      "WebM with only sound",
      c("matroska", "WebM"),
      probed({ audio: { codec: "opus", channels: 2, sampleRate: 48000 } }),
      refused,
      false,
      "sound",
      "OGG",
      false,
      null,
      "Converting WebM to OGG so OBS can play it.",
    ],
    [
      "BMP",
      c("bmp_pipe", "BMP"),
      probed({ durationMs: null, video: video({ codec: "bmp", fps: null }) }),
      refused,
      false,
      "still",
      "PNG",
      false,
      null,
      "Converting BMP to PNG so OBS can show it.",
    ],
    [
      "HEIC",
      c("mov", "HEIC"),
      probed({ durationMs: null, video: video({ codec: "hevc", fps: null }) }),
      refused,
      false,
      "still",
      "PNG",
      false,
      null,
      "Converting HEIC to PNG so OBS can show it.",
    ],
    [
      "re-saved JPEG",
      c("jpeg_pipe", "JPEG", "jpg"),
      probed({ durationMs: null, video: video({ codec: "mjpeg" }) }),
      ok({ kind: "image", format: "jpeg" }),
      true,
      "still",
      "JPEG",
      false,
      null,
      "Opening and re-saving it, so only what ShowSteward wrote is added.",
    ],
    [
      "re-saved WAV",
      c("wav", "WAV"),
      probed({ audio: { codec: "pcm_s24le", channels: 2, sampleRate: 48000 } }),
      ok({ kind: "sound", format: "wav" }),
      true,
      "sound",
      "WAV",
      false,
      null,
      "Opening and re-saving it, so only what ShowSteward wrote is added.",
    ],
    [
      "re-saved 1440p WebM with alpha",
      c("matroska", "WebM"),
      probed({ video: video({ codec: "vp9", width: 2560, height: 1440, alpha: true }) }),
      ok({ kind: "video", format: "webm", alpha: true }),
      true,
      "video",
      "WebM",
      true,
      { width: 1920, height: 1080 },
      "Opening and re-saving it. This video is 1440p; it will be scaled to 1080p to keep OBS smooth.",
    ],
  ] as const)("%s", (_name, container, p, sniffed, resave, family, to, alpha, scale, doing) => {
    const result = plan({ container, probed: p, sniffed, resave });
    expect(result).toMatchObject({ family, to, doing, originalExtension: container.extension });
    expect(result.spec.alpha).toBe(alpha);
    expect(result.spec.scale).toEqual(scale);
  });

  it("keeps a video's sound, mixes more than two channels down, slows past 60 frames a second, and turns phone videos upright before fitting 1080p", () => {
    const phone = plan({
      container: c("mov", "MOV"),
      probed: probed({ video: video({ width: 3840, height: 2160, rotation: 90, fps: 120 }), audio: { codec: "aac", channels: 6, sampleRate: 48000 } }),
      sniffed: refused,
      resave: false,
    });
    expect(phone.spec).toMatchObject({ audio: true, downmix: true, fpsCap: 60, scale: { width: 1080, height: 1920 } });
    expect(phone.changes).toEqual(["converted MOV to WebM", "scaled 4K to 1080p", "slowed to 60 frames a second", "mixed down to stereo"]);
    // An animation has no sound kept; VP9 alpha from WebM is read with libvpx.
    expect(
      plan({
        container: c("gif", "GIF"),
        probed: probed({ video: video(), audio: { codec: "x", channels: 2, sampleRate: 1 } }),
        sniffed: ok({ kind: "animated-image", format: "gif" }),
        resave: false,
      }).spec.audio,
    ).toBe(false);
    expect(
      plan({
        container: c("matroska", "WebM"),
        probed: probed({ video: video({ codec: "vp9", alpha: true }) }),
        sniffed: ok({ kind: "video", format: "webm" }),
        resave: true,
      }).spec.libvpxDecoder,
    ).toBe("libvpx-vp9");
  });

  it.each([
    ["nothing to use", probed({}), "There is no picture or sound"],
    ["too long", probed({ durationMs: 11 * 60_000, video: video() }), "longer than 10 minutes"],
    ["too many pixels", probed({ video: video({ width: 9000, height: 9000 }) }), "9000 × 9000 pixels"],
  ])("refuses: %s", (_name, p, reason) => {
    expect(planConversion({ container: c("mov", "MOV"), probed: p, sniffed: refused, resave: false })).toMatchObject({
      action: "refuse",
      reason: expect.stringContaining(reason) as unknown,
    });
  });
});

describe("the words S-A04 shows", () => {
  it("summaries say what was done, with sizes for videos as the mock-up does", () => {
    const movPlan = plan({ container: c("mov", "MOV"), probed: probed({ video: video({ alpha: true }) }), sniffed: refused, resave: false });
    expect(describeConversion(movPlan, 48 * 1024 * 1024, 6.2 * 1024 * 1024)).toEqual({
      from: "MOV",
      to: "WebM",
      changes: ["converted MOV to WebM", "kept the transparent background"],
      summary: "Converted MOV to WebM so the transparent background works. 48 MB became 6.2 MB.",
      bytesBefore: 48 * 1024 * 1024,
      bytesAfter: 6.2 * 1024 * 1024,
    });
    const gif = plan({ container: c("gif", "GIF"), probed: probed({ video: video() }), sniffed: ok({ kind: "animated-image", format: "gif" }), resave: false });
    expect(describeConversion(gif, 900_000, 410 * 1024).summary).toBe(
      "Converted GIF to a short video. That lets it start on time, pause, and use far less memory in OBS.",
    );
    const big = plan({
      container: c("mov", "MP4"),
      probed: probed({ video: video({ width: 2560, height: 1440 }) }),
      sniffed: ok({ kind: "video", format: "mp4" }),
      resave: false,
    });
    expect(describeConversion(big, 212 * 1024 * 1024, 38 * 1024 * 1024).summary).toBe(
      "Scaled this 1440p video to 1080p to keep OBS smooth, and saved it as WebM. 212 MB became 38 MB.",
    );
  });

  it("sizes and size names", () => {
    expect([sizeWords(410 * 1024), sizeWords(6.24 * 1024 * 1024), sizeWords(48.4 * 1024 * 1024), sizeWords(10)]).toEqual(["410 KB", "6.2 MB", "48 MB", "1 KB"]);
    expect([sizeName(3840, 2160), sizeName(2560, 1440), sizeName(7680, 4320), sizeName(1440, 2560)]).toEqual(["4K", "1440p", "8K", "1440p"]);
    expect([fitTo1080p(1920, 1080), fitTo1080p(3840, 2160), fitTo1080p(2048, 1080), fitTo1080p(1001, 3001)]).toEqual([
      null,
      { width: 1920, height: 1080 },
      { width: 1920, height: 1012 },
      { width: 640, height: 1920 },
    ]);
  });
});

describe("a theme's picture (S-O07: bigger than 1920 × 1080 is scaled down)", () => {
  const still = (width: number, height: number, format: "png" | "jpeg" | "webp" = "png") => ({
    container: format === "png" ? c("png_pipe", "PNG") : format === "jpeg" ? c("jpeg_pipe", "JPEG", "jpg") : c("webp_pipe", "WebP"),
    probed: probed({ durationMs: null, video: video({ codec: format === "jpeg" ? "mjpeg" : format, width, height, pixFmt: "rgba", fps: null }) }),
    sniffed: ok({ kind: "image", format, width, height }),
    resave: false,
    fitPicture: true,
  });

  it("is looked at only when it is too big, and only for a theme", () => {
    const big = ok({ kind: "image", format: "png", width: 3840, height: 2160 });
    expect(firstLook(big, false, true)).toBe("convert");
    expect(firstLook(big, false, false)).toBe("keep");
    expect(firstLook(ok({ kind: "image", format: "png", width: 1920, height: 1080 }), false, true)).toBe("keep");
    // Standing up, 1080 × 1920 fits; 1200 wide does not.
    expect(firstLook(ok({ kind: "image", format: "png", width: 1080, height: 1920 }), false, true)).toBe("keep");
    expect(firstLook(ok({ kind: "image", format: "png", width: 1200, height: 1920 }), false, true)).toBe("convert");
    expect(firstLook(ok({ kind: "image", format: "svg", width: 5000, height: 5000 }), false, true)).toBe("keep");
  });

  it("scales down keeping its shape, stays a PNG or a JPEG, and says so in S-O07's words", () => {
    const png = plan(still(3840, 2160));
    expect(png).toMatchObject({
      family: "still",
      to: "PNG",
      size: { width: 1920, height: 1080 },
      spec: { target: "png", scale: { width: 1920, height: 1080 } },
    });
    expect(png.doing).toBe("This picture is 3840 × 2160. It will be scaled down to 1920 × 1080 so OBS stays smooth.");
    expect(describeConversion(png, 9_000_000, 2_000_000).summary).toBe("Scaled this 3840 × 2160 picture down to 1920 × 1080 so OBS stays smooth.");
    expect(png.changes).toEqual(["scaled 3840 × 2160 down to 1920 × 1080"]);
    // 4:3 fits by its height; a photo stays a JPEG; WebP is saved as PNG.
    expect(plan(still(4000, 3000, "jpeg"))).toMatchObject({ to: "JPEG", spec: { target: "jpeg", scale: { width: 1440, height: 1080 } } });
    const webp = plan(still(2560, 1600, "webp"));
    expect(webp).toMatchObject({ to: "PNG", spec: { scale: { width: 1728, height: 1080 } } });
    expect(webp.lead).toBe("Scaled this 2560 × 1600 picture down to 1728 × 1080 so OBS stays smooth, and saved it as PNG.");
    // An imported theme file's picture is re-saved and scaled in one go.
    const resaved = plan({ ...still(3840, 2160), resave: true });
    expect(resaved.spec.scale).toEqual({ width: 1920, height: 1080 });
    expect(resaved.lead).toBe("Opened and re-saved by ShowSteward. It was 3840 × 2160 and was scaled down to 1920 × 1080 so OBS stays smooth.");
    // Not for a theme: re-saved at its own size.
    expect(plan({ ...still(3840, 2160), resave: true, fitPicture: false })).toMatchObject({ spec: { scale: null }, size: { width: 3840, height: 2160 } });
  });
});
