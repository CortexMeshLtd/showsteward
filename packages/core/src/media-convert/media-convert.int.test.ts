/**
 * Converting on import, through the real asset store on a temp folder.
 *
 * With a fake FFmpeg: what is kept, progress, cancel, failure, time-out, an output too large, and
 * no converter at all. With the real FFmpeg (only when apps/desktop/scripts/fetch-ffmpeg.mjs has
 * staged it; skipped otherwise): one conversion per family on tiny files FFmpeg's own test sources
 * make: a ProRes 4444 MOV with alpha, a 1440p WebM, a see-through GIF, a FLAC, a BMP, and a
 * re-saved JPEG (S-A14).
 */
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { appContract } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assetsArea, createAssetStore, type ConversionProgress } from "../assets/index.js";
import { mp4, png, webm } from "./fixtures.js";
import { silentLogger } from "../ports/index.js";
import { pretendTime } from "../ports/testing.js";
import { createSettings } from "../settings/index.js";
import { createMediaConverter } from "./converter.js";
import { defaultFfmpegDir, ffmpegIn, type FfmpegPaths } from "./locate.js";
import { createNodeProcessRunner, type ProcessRunner, type RunOptions, type RunResult } from "./process.js";

let dir: string;
const clock = { now: () => new Date() };

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-convert-"));
  await mkdir(path.join(dir, "downloads"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const PRORES_ALPHA = JSON.stringify({
  streams: [{ codec_type: "video", codec_name: "prores", profile: "4444", width: 320, height: 240, pix_fmt: "yuva444p12le", avg_frame_rate: "25/1" }],
  format: { duration: "2.000000" },
});

interface FakeCall {
  program: string;
  args: readonly string[];
  options: RunOptions;
}

const done = (patch: Partial<RunResult> = {}): RunResult => ({
  code: 0,
  stdout: "",
  stderr: "",
  timedOut: false,
  cancelled: false,
  startError: null,
  ...patch,
});

/** FFprobe answers `probe`; FFmpeg runs `convert`, which by default writes a small see-through WebM and reports progress. */
function fakeFfmpeg(convert?: (call: FakeCall, output: string) => Promise<RunResult>, probe = PRORES_ALPHA) {
  const calls: FakeCall[] = [];
  const run: ProcessRunner = async (program, args, options) => {
    calls.push({ program, args, options });
    if (program === "ffprobe") return done({ stdout: probe });
    const output = (args.at(-1) ?? "").replace(/^file:/, "");
    if (convert) return convert({ program, args, options }, output);
    for (const line of ["out_time_us=1000000", "progress=continue", "out_time_us=2000000", "progress=end"]) options.onStdoutLine?.(line);
    await writeFile(output, webm({ width: 320, height: 240, ms: 2000, alpha: true }));
    return done();
  };
  return { run, calls };
}

async function boot(run: ProcessRunner | null, paths: FfmpegPaths | null = { ffmpeg: "ffmpeg", ffprobe: "ffprobe" }) {
  const settings = createSettings({ root: path.join(dir, "settings"), clock, logger: silentLogger, areas: [assetsArea] });
  await settings.open();
  const converter = createMediaConverter({ paths: run ? paths : null, run: run ?? createNodeProcessRunner(), clock, logger: silentLogger });
  const store = createAssetStore({ settings, mediaDir: path.join(dir, "media"), converter, clock, logger: silentLogger });
  await store.open();
  return { store, converter };
}

async function file(name: string, content: Buffer): Promise<string> {
  const at = path.join(dir, "downloads", name);
  await writeFile(at, content);
  return at;
}

const movFile = () => mp4({ width: 320, height: 240, ms: 2000, brand: "qt  " });
const assetsFolder = () => readdir(path.join(dir, "media", "assets"));

describe("converting on import (fake FFmpeg)", () => {
  it("converts a MOV, keeps the original, adds the same file once without converting again, and removes both", async () => {
    const fake = fakeFfmpeg();
    const { store } = await boot(fake.run);
    const progress: ConversionProgress[] = [];
    const prepared = await store.prepare({ path: await file("creeper-pop.mov", movFile()) });
    if (!("ready" in prepared)) throw new Error("refused");
    expect(prepared.ready).toMatchObject({
      kind: "video",
      conversion: { video: true, from: "MOV", doing: "Converting MOV to WebM so the transparent background works." },
    });
    const result = await prepared.ready.finish({ onProgress: (p) => progress.push(p) });
    expect(result).toMatchObject({
      added: true,
      duplicate: false,
      asset: { kind: "video", format: "webm", alpha: true, conversion: { from: "MOV", to: "WebM" } },
      conversion: { summary: expect.stringMatching(/^Converted MOV to WebM so the transparent background works\. \d+ KB became \d+ KB\.$/) as unknown },
    });
    expect(appContract.parseResult("assets.import", result).ok).toBe(true);
    expect(progress.at(-1)).toEqual({ fraction: 1, secondsLeft: 0 });
    expect(progress[0]?.fraction).toBe(0.5);
    // The ffmpeg run read the store's own copy and wrote inside the store's folder.
    const ffmpegCall = fake.calls.find((c) => c.program === "ffmpeg");
    expect(ffmpegCall?.args.at(-1)).toMatch(/assets[\\/]\.import-[0-9a-f-]+\.webm$/);
    expect(ffmpegCall?.args[ffmpegCall.args.indexOf("-i") + 1]).toMatch(/assets[\\/]\.import-[0-9a-f-]+\.tmp$/);
    if (!result.added) throw new Error("not added");
    expect(await assetsFolder()).toEqual([result.asset.id]);
    const originals = await readdir(path.join(dir, "media", ".originals"));
    expect(originals).toHaveLength(1);
    expect(originals[0]).toMatch(/^[0-9a-f]{32}\.mov$/);

    const runs = fake.calls.length;
    expect(await store.import({ path: await file("again.mov", movFile()) })).toMatchObject({ added: true, duplicate: true, asset: { id: result.asset.id } });
    expect(fake.calls.filter((c) => c.program === "ffmpeg")).toHaveLength(1);
    expect(fake.calls.length).toBe(runs + 1); // probed, not converted

    expect(await store.remove(result.asset.id)).toEqual({ removed: true });
    expect(await readdir(path.join(dir, "media", ".originals"))).toEqual([]);
    expect(await assetsFolder()).toEqual([]);
  });

  it.each([
    [
      "cancelled",
      async (call: FakeCall) =>
        new Promise<RunResult>((resolve) => {
          const cancelled = () => resolve(done({ code: null, cancelled: true }));
          if (call.options.signal?.aborted) cancelled();
          else call.options.signal?.addEventListener("abort", cancelled);
        }),
      "Cancelled. Nothing was added.",
    ],
    ["FFmpeg fails", () => Promise.resolve(done({ code: 1, stderr: "Invalid data found" })), "could not convert this file"],
    ["out of time", () => Promise.resolve(done({ code: null, timedOut: true })), "took too long"],
    ["FFmpeg will not start", () => Promise.resolve(done({ code: null, startError: "spawn ENOENT" })), "could not be started"],
    [
      "too large even after converting",
      async (_call: FakeCall, output: string) => {
        await writeFile(output, Buffer.alloc(201 * 1024 * 1024));
        return done();
      },
      "Even after converting",
    ],
    [
      "writes something that is not a video",
      async (_call: FakeCall, output: string) => {
        await writeFile(output, png(4, 4));
        return done();
      },
      "could not convert this file into one OBS can play",
    ],
  ])("refuses, leaving nothing behind, when %s", async (_name, convert, reason) => {
    const { store } = await boot(fakeFfmpeg(convert).run);
    const prepared = await store.prepare({ path: await file("clip.mov", movFile()) });
    if (!("ready" in prepared)) throw new Error("refused");
    const abort = new AbortController();
    const finishing = prepared.ready.finish({ signal: abort.signal });
    abort.abort();
    expect(await finishing).toMatchObject({ added: false, reason: expect.stringContaining(reason) as unknown });
    expect(await assetsFolder()).toEqual([]);
  });

  it("refuses what FFprobe cannot read, and without a converter refuses as the store always has", async () => {
    const { store } = await boot(fakeFfmpeg(undefined, "garbage").run);
    expect(await store.import({ path: await file("broken.mov", movFile()) })).toMatchObject({
      added: false,
      reason: expect.stringContaining("could not open this file to convert it") as unknown,
    });
    const none = await boot(null);
    expect(none.converter.status()).toMatchObject({ available: false });
    expect(await none.store.import({ path: await file("plain.mov", movFile()) })).toMatchObject({
      added: false,
      reason: expect.stringContaining("MOV videos cannot be added yet") as unknown,
    });
    // A file OBS plays as it is never reaches FFmpeg.
    const fake = fakeFfmpeg();
    const { store: s2 } = await boot(fake.run);
    expect(await s2.import({ path: await file("logo.png", png(64, 64)) })).toMatchObject({ added: true, conversion: null });
    expect(fake.calls).toEqual([]);
  });

  it("scales a theme's picture bigger than 1920 × 1080 down to fit; one that fits, and the same picture added for itself, stay as they are (S-O07)", async () => {
    const probe = JSON.stringify({ streams: [{ codec_type: "video", codec_name: "png", width: 3840, height: 2160, pix_fmt: "rgba" }], format: {} });
    const fake = fakeFfmpeg(async (_call, output) => {
      await writeFile(output, png(1920, 1080));
      return done();
    }, probe);
    const { store } = await boot(fake.run);
    const theme = await store.import({ path: await file("big.png", png(3840, 2160)), forTheme: true });
    expect(theme).toMatchObject({
      added: true,
      asset: { kind: "image", format: "png", width: 1920, height: 1080 },
      conversion: { summary: "Scaled this 3840 × 2160 picture down to 1920 × 1080 so OBS stays smooth." },
    });
    expect(fake.calls.find((c) => c.program === "ffmpeg")?.args).toEqual(expect.arrayContaining(["-vf", "scale=1920:1080:flags=lanczos"]));
    // The same picture for a theme again: kept once, not scaled again.
    const runs = fake.calls.length;
    expect(await store.import({ path: await file("big-again.png", png(3840, 2160)), forTheme: true })).toMatchObject({ added: true, duplicate: true });
    expect(fake.calls.filter((c) => c.program === "ffmpeg")).toHaveLength(1);
    // A picture that fits never reaches FFmpeg.
    expect(await store.import({ path: await file("fits.png", png(1280, 720)), forTheme: true })).toMatchObject({ added: true, conversion: null });
    expect(fake.calls.length).toBe(runs + 1); // probed once more for big-again.png, nothing for fits.png
    // Added for itself, the big one is kept at its own size.
    expect(await store.import({ path: await file("mine.png", png(3840, 2160)) })).toMatchObject({
      added: true,
      conversion: null,
      asset: { width: 3840, height: 2160 },
    });
  });
});

describe("the process runner", () => {
  it("passes arguments as they are (no shell), gives a clean environment, and kills on cancel and time-out", { timeout: 60_000 }, async () => {
    const time = pretendTime();
    const run = createNodeProcessRunner();
    const node = process.execPath;
    const echo = await run(
      node,
      [
        "-e",
        "process.stdout.write(JSON.stringify([process.argv[1], Object.keys(process.env).filter(k => k.startsWith('SHOWSTEWARD'))]) + '\\nprogress=end\\n')",
        "a b;&|$(x)",
      ],
      // The runner starts every program below normal priority, as FFmpeg must be on a streaming PC, so while the computer
      // is busy (the unit tests alongside) even this one line can wait many seconds for a turn, and the test's limit is as long.
      { timeoutMs: 1_000, onStdoutLine: () => undefined },
    );
    expect(echo.code).toBe(0);
    expect(JSON.parse(echo.stdout.split("\n")[0] ?? "")).toEqual(["a b;&|$(x)", []]);
    // A program that never ends by itself, so an answer at all means it was ended.
    const forever = ["-e", "console.log('running'); setInterval(() => {}, 1000)"];
    const abort = new AbortController();
    expect(await run(node, forever, { timeoutMs: 1_000, signal: abort.signal, onStdoutLine: () => abort.abort() })).toMatchObject({
      cancelled: true,
      timedOut: false,
      code: null,
    });
    let running = (): void => undefined;
    const runs = new Promise<void>((resolve) => (running = resolve));
    const slow = run(node, forever, { timeoutMs: 1_000, onStdoutLine: running });
    await runs;
    await time.advance(1_000);
    expect(await slow).toMatchObject({ timedOut: true, cancelled: false, code: null });
    expect((await run(path.join(dir, "no-such-program"), [], { timeoutMs: 1000 })).startError).not.toBeNull();
  });
});

// ---- The real FFmpeg, when it has been fetched ----

const real = ffmpegIn(defaultFfmpegDir());

describe.skipIf(!real)("converting on import (the real FFmpeg)", () => {
  /** Makes a test file with FFmpeg's own test sources, never from outside: as filters, since the Mac's build has no lavfi input. */
  function make(name: string, args: readonly string[]): string {
    const out = path.join(dir, "downloads", name);
    const result = spawnSync(real?.ffmpeg ?? "", ["-hide_banner", "-nostdin", "-v", "error", ...args, out], { encoding: "utf8", windowsHide: true });
    if (result.status !== 0) throw new Error(`could not make ${name}: ${result.stderr}`);
    return out;
  }

  it.each([
    [
      "video: ProRes 4444 MOV with alpha",
      "alpha.mov",
      ["-filter_complex", "testsrc2=s=320x240:d=1:r=25,format=yuva444p10le", "-c:v", "prores_ks", "-profile:v", "4444"],
      false,
      { kind: "video", format: "webm", alpha: true, width: 320, height: 240 },
      "Converted MOV to WebM so the transparent background works.",
    ],
    [
      "video: 1440p WebM scaled to 1080p",
      "big.webm",
      ["-filter_complex", "testsrc2=s=2560x1440:d=1:r=30", "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-b:v", "1M"],
      false,
      { kind: "video", format: "webm", width: 1920, height: 1080 },
      "Scaled this 1440p video to 1080p to keep OBS smooth.",
    ],
    [
      "animation: see-through GIF",
      "party.gif",
      [
        "-filter_complex",
        "testsrc=s=64x48:d=1:r=10[v];color=c=black@0.0:s=64x48:d=1:r=10,format=rgba[c];[v][c]overlay,format=rgba,split[a][b];[b]palettegen=reserve_transparent=1[p];[a][p]paletteuse=alpha_threshold=128",
      ],
      false,
      { kind: "video", format: "webm", alpha: true, width: 64, height: 48 },
      "Converted GIF to a short video.",
    ],
    [
      "sound: FLAC",
      "tone.flac",
      ["-filter_complex", "sine=frequency=440:duration=1", "-c:a", "flac"],
      false,
      { kind: "sound", format: "ogg" },
      "Converted FLAC to OGG so OBS can play it.",
    ],
    [
      "still: BMP",
      "still.bmp",
      ["-filter_complex", "testsrc=s=64x48:d=1", "-frames:v", "1"],
      false,
      { kind: "image", format: "png", width: 64, height: 48 },
      "Converted BMP to PNG so OBS can show it.",
    ],
    [
      "re-save (S-A14): JPEG",
      "photo.jpg",
      ["-filter_complex", "testsrc=s=64x48:d=1", "-frames:v", "1"],
      true,
      { kind: "image", format: "jpeg", width: 64, height: 48 },
      "Opened and re-saved by ShowSteward.",
    ],
  ] as const)("%s", async (_name, name, args, resave, asset, summary) => {
    const { store } = await boot(createNodeProcessRunner(), real);
    const result = await store.import({ path: make(name, args), resave });
    expect(result).toMatchObject({ added: true, duplicate: false, asset, conversion: { summary: expect.stringContaining(summary) as unknown } });
    expect(await assetsFolder()).toHaveLength(1);
  });

  it("a theme's 2560 × 1600 picture is scaled down to 1728 × 1080, keeping its shape (S-O07)", async () => {
    const { store } = await boot(createNodeProcessRunner(), real);
    const result = await store.import({ path: make("wide.png", ["-filter_complex", "testsrc=s=2560x1600:d=1", "-frames:v", "1"]), forTheme: true });
    expect(result).toMatchObject({ added: true, asset: { kind: "image", format: "png", width: 1728, height: 1080 } });
  });
});
