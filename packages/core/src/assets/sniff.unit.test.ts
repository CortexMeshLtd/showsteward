import { describe, expect, it } from "vitest";
import { apng, font, gif, jpeg, mp3, mp4, oggTheora, oggVorbis, png, svg, wav, webm, webpAnimated, webpLossless, woff2 } from "./fixtures.js";
import { bufferSource, sniffMedia, UNKNOWN_FILE, type MediaFacts } from "./sniff.js";
import { importWarnings, limitProblem } from "./store.js";

const sniff = (b: Buffer) => sniffMedia(bufferSource(b));

describe("recognising files by their content", () => {
  it.each<[string, Buffer, Partial<MediaFacts>]>([
    ["PNG", png(800, 600), { kind: "image", format: "png", width: 800, height: 600, alpha: true }],
    ["PNG without transparency", png(10, 10, { alpha: false }), { format: "png", alpha: false }],
    ["APNG", apng(120, 90, [500, 250]), { kind: "animated-image", format: "apng", width: 120, height: 90, frames: 2, durationMs: 750 }],
    ["JPEG", jpeg(1920, 600), { kind: "image", format: "jpeg", width: 1920, height: 600, alpha: false }],
    ["JPEG, an upright phone photo", jpeg(4000, 3000, { orientation: 6 }), { width: 3000, height: 4000 }],
    ["JPEG, upside down", jpeg(4000, 3000, { orientation: 3 }), { width: 4000, height: 3000 }],
    ["MP4, an upright phone video", mp4({ width: 1920, height: 1080, ms: 3000, turned: true }), { format: "mp4", width: 1080, height: 1920 }],
    ["GIF, one frame", gif(32, 16, 1, 0), { kind: "image", format: "gif", width: 32, height: 16 }],
    ["GIF, moving", gif(32, 16, 3, 5), { kind: "animated-image", format: "gif", frames: 3, durationMs: 150, alpha: true }],
    ["WebP", webpLossless(512, 256, true), { kind: "image", format: "webp", width: 512, height: 256, alpha: true }],
    ["WebP, moving", webpAnimated(64, 64, [100, 200]), { kind: "animated-image", format: "webp", frames: 2, durationMs: 300 }],
    ["SVG", svg('<rect width="64" height="32" fill="#f00"/><use href="#a"/>'), { kind: "image", format: "svg", width: 64, height: 32 }],
    [
      "SVG with a font named by escapes",
      svg("<style>.a{font-family:\\4d yriad\\20 Pro;fill:url(#g)}</style><title>Art\\src (2)</title>"),
      { kind: "image", format: "svg" },
    ],
    [
      "WebM, see-through",
      webm({ width: 960, height: 540, ms: 2400, alpha: true }),
      { kind: "video", format: "webm", width: 960, height: 540, durationMs: 2400, alpha: true },
    ],
    ["MP4 (H.264)", mp4({ width: 1280, height: 720, ms: 3000 }), { kind: "video", format: "mp4", width: 1280, height: 720, durationMs: 3000, alpha: false }],
    ["MP3", mp3(2), { kind: "sound", format: "mp3", durationMs: 52 }],
    ["OGG Vorbis", oggVorbis(1300), { kind: "sound", format: "ogg", durationMs: 1300 }],
    ["WAV", wav(100), { kind: "sound", format: "wav", durationMs: 100 }],
    ["TTF", font("ttf"), { kind: "font", format: "ttf", width: null, durationMs: null }],
    ["OTF", font("otf"), { kind: "font", format: "otf" }],
    ["WOFF2", woff2(), { kind: "font", format: "woff2" }],
  ])("accepts %s", async (_name, file, expected) => {
    const result = await sniff(file);
    expect(result).toMatchObject({ ok: true, facts: expected });
  });

  it.each<[string, Buffer, string]>([
    ["a text file named .png", Buffer.from("just some notes, renamed to logo.png"), UNKNOWN_FILE],
    ["an empty file", Buffer.alloc(0), "The file is empty."],
    [
      "a Photoshop file",
      Buffer.concat([Buffer.from("8BPS"), Buffer.alloc(40)]),
      "Photoshop files cannot be used here. Export it as a PNG with a see-through background, then drop that in.",
    ],
    ["FLAC", Buffer.concat([Buffer.from("fLaC"), Buffer.alloc(40)]), "FLAC sounds cannot be added yet"],
    ["a MOV video", mp4({ width: 640, height: 360, ms: 1000, brand: "qt  " }), "MOV videos cannot be added yet"],
    ["an H.265 MP4", mp4({ width: 640, height: 360, ms: 1000, codec: "hvc1" }), "H.265 (HEVC)"],
    ["an MKV video", webm({ width: 640, height: 360, ms: 1000, docType: "matroska" }), "MKV videos cannot be added"],
    ["a WebM with only sound", webm({ width: 0, height: 0, ms: 1000, audioOnly: true }), "only sound in it"],
    ["a WebM in a codec OBS cannot play", webm({ width: 640, height: 360, ms: 1000, codec: "V_MPEG4/ISO/AVC" }), "Export it as VP9 WebM"],
    ["an OGG with video", oggTheora(), "This OGG file holds video"],
    ["a compressed WAV", wav(100, 2), "compressed in a way OBS cannot play"],
    ["a PNG cut short", png(10, 10).subarray(0, 20), "damaged"],
    ["SVG with a script", svg("<script>alert(1)</script>"), "cannot be used safely"],
    ["SVG with an event handler", svg('<rect onload="alert(1)"/>'), "cannot be used safely"],
    ["SVG loading another file", svg('<image href="https://example.com/a.png"/>'), "cannot be used safely"],
    ["SVG hiding a script link in character codes", svg('<a xlink:href="&#106;avascript:alert(1)"><rect/></a>'), "cannot be used safely"],
    ["SVG hiding an address in its style's own escapes", svg('<rect style="fill:u\\72l(https://example.com/a)"/>'), "cannot be used safely"],
    ["SVG hiding an import the same way", svg('<style>@\\69 mport "https://example.com/a.css";</style>'), "cannot be used safely"],
    ["SVG loading a picture another way", svg('<style>rect{mask-image:image-set("https://example.com/a.png" 1x)}</style>'), "cannot be used safely"],
    ["SVG with embedded HTML", svg("<foreignObject><div>hi</div></foreignObject>"), "cannot be used safely"],
    ["a TTF missing a table a font needs", font("ttf", { leaveOut: "cmap" }), "missing parts a font needs"],
    ["a WOFF2 cut short", woff2({ statedLength: 4000 }), "cut short"],
    ["a WOFF font", Buffer.concat([Buffer.from("wOFF"), Buffer.alloc(60)]), "WOFF fonts cannot be added"],
    ["a font collection", Buffer.concat([Buffer.from("ttcf"), Buffer.alloc(60)]), "Font collections (.ttc) cannot be added"],
    ["SVG with entities", Buffer.from('<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x "y">]><svg>&x;</svg>'), "cannot be used safely"],
  ])("refuses %s, saying why", async (_name, file, reason) => {
    const result = await sniff(file);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain(reason);
  });

  it("applies the limits by kind and says what does not stop a file being used", () => {
    const facts = (f: Partial<MediaFacts>): MediaFacts => ({
      kind: "image",
      format: "png",
      width: 100,
      height: 100,
      durationMs: null,
      frames: null,
      alpha: true,
      ...f,
    });
    expect(limitProblem(facts({}), 26 * 1024 * 1024)).toBe("Pictures can be at most 25 MB; this one is 26 MB.");
    expect(limitProblem(facts({ kind: "video", format: "webm" }), 26 * 1024 * 1024)).toBeNull();
    expect(limitProblem(facts({ width: 9000, height: 100 }), 1000)).toContain("at most 8192 pixels on each side");
    expect(limitProblem(facts({ kind: "sound", format: "mp3", width: null, height: null, durationMs: 11 * 60_000 }), 1000)).toContain("longer than 10 minutes");
    expect(importWarnings(facts({ kind: "video", format: "mp4", width: 3840, height: 2160 }))).toEqual([expect.stringContaining("larger than 1080p")]);
    expect(limitProblem(facts({ kind: "font", format: "ttf", width: null, height: null }), 21 * 1024 * 1024)).toBe(
      "Fonts can be at most 20 MB; this one is 21 MB.",
    );
    expect(importWarnings(facts({ kind: "animated-image", format: "gif" }))).toEqual([
      expect.stringContaining("Converting them to video is not available yet"),
    ]);
    // No licence or stream-safety nags: what a streamer adds is up to them.
    expect([
      ...importWarnings(facts({ kind: "sound", format: "wav" })),
      ...importWarnings(facts({ kind: "font", format: "woff2", width: null, height: null })),
    ]).toEqual([]);
  });
});
