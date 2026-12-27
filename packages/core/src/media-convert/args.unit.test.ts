/**
 * FFmpeg's and FFprobe's command lines, the container a file is opened as, and FFprobe's answer
 * read back: tables, no programs run.
 */
import { describe, expect, it } from "vitest";
import { convertArgs, MAX_ALLOC_BYTES, MAX_PIXELS, type ConvertSpec } from "./args.js";
import { detectContainer } from "./container.js";
import { parseProbe, parseRate, probeArgs } from "./probe.js";

const mov = { demuxer: "mov", label: "MOV", extension: "mov" };
const base: ConvertSpec = {
  target: "webm",
  alpha: false,
  scale: null,
  fpsCap: null,
  audio: false,
  downmix: false,
  drawn: false,
  libvpxDecoder: null,
  maxBytes: 1000,
};

/** The value after a flag, or undefined. */
const after = (args: readonly string[], flag: string) => args[args.indexOf(flag) + 1];
/** Every flag-value pair in `expected` appears somewhere in `args`. */
const expectPairs = (args: readonly string[], expected: readonly string[]) => {
  for (let i = 0; i < expected.length; i += 2) {
    const at = args.findIndex((a, j) => a === expected[i] && args[j + 1] === expected[i + 1]);
    expect(at, `${expected[i]} ${expected[i + 1]}`).toBeGreaterThanOrEqual(0);
  }
};

describe("command lines", () => {
  it("open only the one file, as the forced format, with no stdin, no overwrite and memory limits", () => {
    const args = convertArgs("C:\\media\\assets\\.import-1.tmp", mov, "C:\\media\\assets\\.import-2.webm", base);
    // The safety options come before -i, so they apply to the input.
    const input = args.indexOf("-i");
    for (const flag of ["-nostdin", "-n", "-protocol_whitelist", "-max_alloc", "-max_pixels", "-f"]) expect(args.indexOf(flag)).toBeGreaterThanOrEqual(0);
    expect(args.indexOf("-protocol_whitelist")).toBeLessThan(input);
    expect(after(args, "-protocol_whitelist")).toBe("file");
    expect(after(args, "-max_alloc")).toBe(String(MAX_ALLOC_BYTES));
    expect(after(args, "-max_pixels")).toBe(String(MAX_PIXELS));
    expect(args[input - 1]).toBe("mov");
    expect(args[input + 1]).toBe("file:C:\\media\\assets\\.import-1.tmp");
    expect(args.at(-1)).toBe("file:C:\\media\\assets\\.import-2.webm");
    expect(args).not.toContain("-y");
    expect(after(args, "-fs")).toBe("1001");
    expect(after(args, "-map_metadata")).toBe("-1");
    expect(args).toEqual(expect.arrayContaining(["-sn", "-dn", "-progress", "pipe:1"]));
    // A file name is one argument whatever it holds.
    const odd = convertArgs("/tmp/-i x;rm -rf ~ |.mov", mov, "/tmp/out.webm", base);
    expect(odd).toContain("file:/tmp/-i x;rm -rf ~ |.mov");
  });

  it.each([
    [
      "see-through video, scaled, slowed, with stereo sound",
      { alpha: true, scale: { width: 1920, height: 1080 }, fpsCap: 60, audio: true, downmix: true },
      [
        "-pix_fmt",
        "yuva420p",
        "-auto-alt-ref",
        "0",
        "-vf",
        "fps=60,scale=1920:1080:flags=lanczos",
        "-map",
        "0:a:0?",
        "-c:a",
        "libopus",
        "-ac",
        "2",
        "-crf",
        "32",
      ],
    ],
    ["plain video, no sound", {}, ["-pix_fmt", "yuv420p", "-c:v", "libvpx-vp9", "-b:v", "0", "-f", "webm", "-map", "0:v:0"]],
    ["moving picture", { drawn: true, alpha: true }, ["-crf", "28", "-pix_fmt", "yuva420p"]],
  ] as const)("WebM: %s", (_name, patch, expected) => {
    const args = convertArgs("in", mov, "out", { ...base, ...patch });
    expectPairs(args, expected);
    expect(args.includes("-an")).toBe(!("audio" in patch));
    if (!("alpha" in patch)) expect(args).not.toContain("-auto-alt-ref");
    if (!("scale" in patch) && !("fpsCap" in patch)) expect(args).not.toContain("-vf");
  });

  it.each([
    ["ogg", ["-c:a", "libopus", "-f", "ogg", "-map", "0:a:0"]],
    ["wav", ["-c:a", "pcm_s16le", "-f", "wav"]],
    ["png", ["-c:v", "png", "-frames:v", "1", "-f", "image2", "-update", "1"]],
    ["jpeg", ["-c:v", "mjpeg", "-q:v", "2", "-f", "image2"]],
  ] as const)("%s", (target, expected) => {
    const args = convertArgs("in", mov, "out", { ...base, target });
    expectPairs(args, expected);
    expect(args).not.toContain("libvpx-vp9");
    expect(args).not.toContain("-vf");
  });

  it.each(["png", "jpeg"] as const)("a theme's %s picture is scaled down with the same filter, keeping one frame", (target) => {
    const args = convertArgs("in", { demuxer: "png_pipe", label: "PNG", extension: "png" }, "out", { ...base, target, scale: { width: 1440, height: 1080 } });
    expectPairs(args, ["-vf", "scale=1440:1080:flags=lanczos", "-frames:v", "1", "-f", "image2"]);
  });

  it("reads VP9 alpha with libvpx's decoder (FFmpeg's own drops it), named before -i", () => {
    const args = convertArgs("in", { demuxer: "matroska", label: "WebM", extension: "webm" }, "out", { ...base, alpha: true, libvpxDecoder: "libvpx-vp9" });
    expect(args.indexOf("-c:v")).toBeLessThan(args.indexOf("-i"));
    expect(after(args, "-c:v")).toBe("libvpx-vp9");
  });

  it("FFprobe: JSON, the format forced, files only, no decoder forced", () => {
    const args = probeArgs("/tmp/a.tmp", mov);
    expect(args).toEqual([
      "-hide_banner",
      "-v",
      "error",
      "-max_alloc",
      String(MAX_ALLOC_BYTES),
      "-protocol_whitelist",
      "file",
      "-max_pixels",
      String(MAX_PIXELS),
      "-f",
      "mov",
      "-i",
      "file:/tmp/a.tmp",
      "-of",
      "json",
      "-show_format",
      "-show_streams",
    ]);
  });
});

describe("containers", () => {
  const head = (...parts: (string | number[])[]) =>
    Buffer.concat([...parts.map((p) => (typeof p === "string" ? Buffer.from(p, "latin1") : Buffer.from(p))), Buffer.alloc(64)]);
  it.each([
    ["MOV", head([0, 0, 0, 20], "ftypqt  "), "mov", "MOV"],
    ["MP4", head([0, 0, 0, 20], "ftypisom"), "mov", "MP4"],
    ["M4A", head([0, 0, 0, 20], "ftypM4A "), "mov", "M4A"],
    ["HEIC", head([0, 0, 0, 20], "ftypheic"), "mov", "HEIC"],
    ["old MOV", head([0, 0, 0, 8], "wide"), "mov", "MOV"],
    ["WebM", head([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84], "webm"), "matroska", "WebM"],
    ["MKV", head([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x88], "matroska"), "matroska", "MKV"],
    ["AVI", head("RIFF", [0, 0, 0, 0], "AVI "), "avi", "AVI"],
    ["WAV", head("RIFF", [0, 0, 0, 0], "WAVE"), "wav", "WAV"],
    ["still WebP", head("RIFF", [0, 0, 0, 0], "WEBPVP8 "), "webp_pipe", "WebP"],
    ["animated WebP", head("RIFF", [0, 0, 0, 0], "WEBPVP8X", [0, 0, 0, 0, 0x02]), "webp_anim", "WebP"],
    ["FLAC", head("fLaC"), "flac", "FLAC"],
    ["AIFF", head("FORM", [0, 0, 0, 0], "AIFF"), "aiff", "AIFF"],
    ["GIF", head("GIF89a"), "gif", "GIF"],
    [
      "APNG",
      head([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], [0, 0, 0, 13], "IHDR", [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 8], "acTL"),
      "apng",
      "APNG",
    ],
    ["BMP", head("BM"), "bmp_pipe", "BMP"],
    ["TIFF", head("II*\u0000"), "tiff_pipe", "TIFF"],
    ["JPEG", head([0xff, 0xd8, 0xff, 0xe0]), "jpeg_pipe", "JPEG"],
    ["MP3", head("ID3"), "mp3", "MP3"],
    ["ADTS AAC", head([0xff, 0xf1, 0x50, 0x80]), "aac", "AAC"],
  ])("%s", (_name, bytes, demuxer, label) => {
    expect(detectContainer(bytes)).toMatchObject({ demuxer, label });
  });

  it.each([
    ["Photoshop", head("8BPS")],
    ["a program", head("MZ")],
    ["a zip", head("PK\u0003\u0004")],
    ["a playlist", head("#EXTM3U\n#EXT-X-VERSION:3")],
    ["a concat list", head("ffconcat version 1.0\nfile 'x'")],
    ["text", head("hello there, this is text")],
    ["too short", Buffer.from("RIFF")],
  ])("%s is never opened", (_name, bytes) => {
    expect(detectContainer(bytes)).toBeNull();
  });
});

describe("FFprobe's answer", () => {
  it("reads the picture, sound, alpha, rate and rotation; a cover picture is not a video", () => {
    const json = JSON.stringify({
      streams: [
        { codec_type: "video", codec_name: "mjpeg", width: 600, height: 600, disposition: { attached_pic: 1 } },
        {
          codec_type: "video",
          codec_name: "prores",
          profile: "4444",
          width: 1920,
          height: 1080,
          pix_fmt: "yuva444p12le",
          avg_frame_rate: "30000/1001",
          side_data_list: [{ rotation: -90 }],
        },
        { codec_type: "audio", codec_name: "aac", channels: 6, sample_rate: "48000" },
      ],
      format: { duration: "12.345" },
    });
    expect(parseProbe(json)).toEqual({
      durationMs: 12345,
      video: { codec: "prores", profile: "4444", width: 1920, height: 1080, pixFmt: "yuva444p12le", alpha: true, fps: 30000 / 1001, rotation: 270 },
      audio: { codec: "aac", channels: 6, sampleRate: 48000 },
    });
  });

  it("VP9 alpha is a tag, not a pixel format; nonsense is null", () => {
    const vp9 = parseProbe(
      JSON.stringify({
        streams: [{ codec_type: "video", codec_name: "vp9", width: 8, height: 8, pix_fmt: "yuv420p", tags: { alpha_mode: "1" }, r_frame_rate: "25/1" }],
        format: {},
      }),
    );
    expect(vp9?.video).toMatchObject({ alpha: true, fps: 25, rotation: 0 });
    expect(vp9?.durationMs).toBeNull();
    expect(parseProbe("not json")).toBeNull();
    expect(parseProbe(JSON.stringify({ streams: [{ codec_type: "video", width: 0, height: 0 }] }))?.video).toBeNull();
    expect([parseRate("0/0"), parseRate("25"), parseRate("x/y"), parseRate(undefined)]).toEqual([null, 25, null, null]);
  });
});
