/**
 * The smaller copy of a theme's picture that a theme page gets when the picture is more than a page
 * holds (S-O43), made with the bundled FFmpeg. The theme keeps its own.
 */
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { bufferSource, sniffMedia } from "../assets/index.js";
import { detectContainer, inputArgs, type FfmpegPaths, type ProcessRunner } from "../media-convert/index.js";
import type { Logger } from "../ports/index.js";

export interface SmallerPicture {
  readonly data: Buffer;
  readonly format: "png" | "jpeg";
}

/** A copy of at most `limit` bytes, or null when none could be made. */
export type MakeSmallerPicture = (picture: Buffer, limit: number) => Promise<SmallerPicture | null>;

/** Its own size first: as a JPEG that is often enough, and a tiled picture then still tiles the same. */
const SCALES = [1, 0.7, 0.5, 0.3];

export function createSmallerPicture(deps: { paths: FfmpegPaths | null; run: ProcessRunner; logger: Logger }): MakeSmallerPicture {
  return async (picture, limit) => {
    const sniffed = await sniffMedia(bufferSource(picture));
    const container = detectContainer(picture.subarray(0, 4096));
    if (!deps.paths || !container || !sniffed.ok || sniffed.facts.kind !== "image") return null;
    // Anything see-through stays so; "not known" counts as see-through.
    const format = sniffed.facts.alpha === false ? "jpeg" : "png";
    const folder = await mkdtemp(path.join(tmpdir(), "showsteward-page-picture-"));
    try {
      const input = path.join(folder, "in");
      await writeFile(input, picture);
      for (const scale of SCALES) {
        const output = path.join(folder, `${randomUUID()}.${format}`);
        const result = await deps.run(
          deps.paths.ffmpeg,
          [
            ...["-hide_banner", "-nostdin", "-n", "-v", "error"],
            ...inputArgs(input, container),
            ...["-map_metadata", "-1", "-map", "0:v:0", "-frames:v", "1"],
            ...(scale === 1 ? [] : ["-vf", `scale=w='max(1,trunc(iw*${scale}))':h='max(1,trunc(ih*${scale}))':flags=lanczos`]),
            ...(format === "jpeg" ? ["-c:v", "mjpeg", "-pix_fmt", "yuvj420p", "-q:v", "3"] : ["-c:v", "png"]),
            ...["-f", "image2", "-update", "1", `file:${output}`],
          ],
          { timeoutMs: 30_000 },
        );
        if (result.code !== 0) {
          deps.logger.info("a theme's picture could not be made smaller", { code: result.code, error: result.startError ?? result.stderr.slice(-300) });
          return null;
        }
        const data = await readFile(output);
        if (data.length <= limit) return { data, format };
      }
      return null;
    } catch (err) {
      deps.logger.info("a theme's picture could not be made smaller", { error: err });
      return null;
    } finally {
      await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    }
  };
}
