/**
 * FFmpeg and FFprobe in a scenario: stand-ins, on its clock. A real one takes as long as the computer it is on, and no pretend time
 * can wait for it. Each does what it is told on its command line, as the real one would: the file it writes is as wide, as long
 * and as see-through as that says. How long a file takes, and how far it is, is always the same: a hundred seconds, for a video.
 */
import { readFile, rm, writeFile } from "node:fs/promises";
import { oggVorbis, png, jpeg, wav, webm } from "../../../packages/core/src/assets/fixtures.js";
import { bufferSource, sniffMedia } from "../../../packages/core/src/assets/index.js";
import type { ProcessRunner, RunOptions, RunResult } from "../../../packages/core/src/media-convert/index.js";
import { createHash } from "node:crypto";
import { grown, hasInside, insideOf, type Inside } from "./media-files.js";

const PATHS = { ffmpeg: "the program that converts", ffprobe: "the program that looks inside" };
/** Of a video. A sound or a picture is done in one go. */
const VIDEO_MS = 100_000;
const OTHER_MS = 1_000;
/** It says how far it is this often. */
const SAYS_MS = 5_000;

const done: RunResult = { code: 0, stdout: "", stderr: "", timedOut: false, cancelled: false, startError: null };
const after = (args: readonly string[], option: string, from = 0): string | undefined => {
  const at = args.indexOf(option, from);
  return at < 0 ? undefined : args[at + 1];
};
const fileOf = (arg: string | undefined): string => String(arg).replace(/^file:/, "");

export class Converter {
  /** Whether this computer has the two programs. */
  isThere = true;
  /** What was converted, by the program's own command line. */
  readonly ran: string[][] = [];

  get instead(): { paths: typeof PATHS | null; run: ProcessRunner } {
    return { paths: this.isThere ? PATHS : null, run: this.run };
  }
  private readonly run: ProcessRunner = async (program, args, options) => {
    if (args.includes("-version")) return { ...done, stdout: "ffmpeg version of a scenario" };
    const content = await readFile(fileOf(after(args, "-i")));
    const inside = insideOf(content) ?? (await found(content));
    if (!inside) return { ...done, code: 1, stderr: "Invalid data found when processing input" };
    return program === PATHS.ffprobe ? { ...done, stdout: JSON.stringify(probed(inside)) } : this.converts(args, options, content, inside);
  };

  private async converts(args: readonly string[], options: RunOptions, content: Buffer, inside: Inside): Promise<RunResult> {
    this.ran.push([...args]);
    const output = fileOf(args.at(-1));
    const long = after(args, "-c:v") === "libvpx-vp9" ? VIDEO_MS : OTHER_MS;
    // It is there from the beginning, and whole only at the end.
    await writeFile(output, "");
    for (let ms = 0; ms < long; ms += SAYS_MS) {
      if (!(await waited(Math.min(SAYS_MS, long - ms), options.signal))) {
        await rm(output, { force: true });
        return { ...done, code: null, cancelled: true };
      }
      const part = Math.min(1, (ms + SAYS_MS) / long);
      options.onStdoutLine?.(`out_time_us=${Math.round((inside.ms ?? 0) * part * 1_000)}`);
      options.onStdoutLine?.(`progress=${part === 1 ? "end" : "continue"}`);
    }
    const made = written(args, content, inside);
    await writeFile(output, made);
    // A video keeps its sound, which nothing in a made-up one says.
    const { ms, picture, sound } = (await found(made)) ?? inside;
    hasInside(made, { ms, picture, sound: inside.sound ?? sound });
    return done;
  }
}

/** False when it was stopped before. */
const waited = (ms: number, stop?: AbortSignal): Promise<boolean> =>
  new Promise((resolve) => {
    if (stop?.aborted) return resolve(false);
    const over = setTimeout(() => (stop?.removeEventListener("abort", stopped), resolve(true)), ms);
    const stopped = (): void => (clearTimeout(over), resolve(false));
    stop?.addEventListener("abort", stopped, { once: true });
  });

/** What is in a file no scenario said anything of. */
async function found(content: Buffer): Promise<Inside | null> {
  const sniffed = await sniffMedia(bufferSource(content));
  if (!sniffed.ok) return null;
  const { kind, durationMs: ms, width, height, alpha, format } = sniffed.facts;
  const picture = width && height ? { codec: format, width, height, alpha: alpha === true, turned: false } : null;
  return { ms, picture, sound: kind === "sound" ? { codec: format, channels: 2 } : null };
}

/** What FFprobe prints of it. */
const probed = ({ ms, picture, sound }: Inside): object => ({
  streams: [
    ...(picture
      ? [
          {
            ...{ codec_type: "video", codec_name: picture.codec, width: picture.width, height: picture.height },
            ...{ pix_fmt: picture.alpha ? "yuva444p10le" : "yuv420p", avg_frame_rate: "30/1" },
            side_data_list: picture.turned ? [{ side_data_type: "Display Matrix", rotation: -90 }] : [],
          },
        ]
      : []),
    ...(sound ? [{ codec_type: "audio", codec_name: sound.codec, channels: sound.channels, sample_rate: "48000" }] : []),
  ],
  format: ms === null ? {} : { duration: String(ms / 1_000) },
});

/** The file it writes, by what it was told. */
function written(args: readonly string[], content: Buffer, { ms, picture }: Inside): Buffer {
  const from = args.indexOf("-i");
  const to = after(args, "-f", from);
  const video = after(args, "-c:v", from);
  const [, width, height] = /scale=(\d+):(\d+)/.exec(after(args, "-vf", from) ?? "") ?? [];
  // As it is shown, and not as it is stored: FFmpeg turns it by itself.
  const shown = picture?.turned ? { width: picture.height, height: picture.width } : { width: picture?.width ?? 0, height: picture?.height ?? 0 };
  const size = width ? { width: Number(width), height: Number(height) } : shown;
  const alpha = picture?.alpha === true && after(args, "-pix_fmt", from) === "yuva420p";
  const file =
    to === "webm"
      ? webm({ ...size, ms: ms ?? 0, alpha })
      : to === "ogg"
        ? oggVorbis(ms ?? 0)
        : to === "wav"
          ? wav(ms ?? 0)
          : video === "mjpeg"
            ? jpeg(size.width, size.height)
            : png(size.width, size.height, { alpha: picture?.alpha === true });
  // Another picture or sound makes another file, and a video of an eighth of the size.
  const own = Buffer.concat([file, Buffer.from(`\0${createHash("sha256").update(content).digest("hex")}`)]);
  return grown(own, Math.max(own.length, to === "webm" ? Math.round(content.length / 8) : 0));
}
