/** Makes an album picture smaller with the bundled FFmpeg, the way media added to ShowSteward is converted. */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { detectContainer, inputArgs, type FfmpegPaths, type ProcessRunner } from "../media-convert/index.js";
import type { Logger } from "../ports/index.js";

export interface ShrinkDeps {
  paths: FfmpegPaths | null;
  run: ProcessRunner;
  /** Where the two files it needs for a moment go. */
  dir: string;
  side: number;
  logger: Logger;
}

export function createShrink(deps: ShrinkDeps): (picture: Uint8Array) => Promise<Uint8Array | null> {
  return async (picture) => {
    const container = detectContainer(Buffer.from(picture.buffer, picture.byteOffset, Math.min(64, picture.byteLength)));
    if (!deps.paths || !container) return null;
    const name = path.join(deps.dir, `.shrink-${randomUUID()}`);
    const input = `${name}.in`;
    const output = `${name}.jpg`;
    try {
      await mkdir(deps.dir, { recursive: true });
      await writeFile(input, picture);
      const result = await deps.run(
        deps.paths.ffmpeg,
        [
          ...["-hide_banner", "-nostdin", "-n", "-v", "error"],
          ...inputArgs(input, container),
          ...["-map_metadata", "-1", "-map", "0:v:0", "-frames:v", "1"],
          ...["-vf", `scale=w='min(iw,${deps.side})':h='min(ih,${deps.side})':force_original_aspect_ratio=decrease:flags=lanczos`],
          ...["-c:v", "mjpeg", "-pix_fmt", "yuvj420p", "-q:v", "3", "-f", "image2", "-update", "1", `file:${output}`],
        ],
        { timeoutMs: 30_000 },
      );
      if (result.code !== 0) {
        deps.logger.info("an album picture could not be made smaller", { code: result.code, error: result.startError ?? result.stderr.slice(-300) });
        return null;
      }
      return await readFile(output);
    } catch (err) {
      deps.logger.info("an album picture could not be made smaller", { error: err });
      return null;
    } finally {
      await Promise.all([rm(input, { force: true }), rm(output, { force: true })]).catch(() => undefined);
    }
  };
}
