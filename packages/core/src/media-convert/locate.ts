/**
 * Where FFmpeg is. It is never looked up on PATH or anywhere on the computer: only the copy that
 * ships with ShowSteward (or one named on purpose) is used, so the build and its licence are known.
 *
 * - Installed: `<resources>/ffmpeg/`, copied there by electron-builder (extraResources). The Core
 *   runs from `<resources>/app.asar/...`, so the folder is found from this file's own path.
 * - From source (pnpm dev, tests): `apps/desktop/out/ffmpeg/<platform>-<arch>/`, where
 *   apps/desktop/scripts/fetch-ffmpeg.mjs puts the pinned, checked build.
 * - SHOWSTEWARD_FFMPEG_DIR (read by the Core's entry, app/main.ts) names another folder.
 */
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface FfmpegPaths {
  readonly ffmpeg: string;
  readonly ffprobe: string;
}

const exe = (name: string, platform: NodeJS.Platform) => (platform === "win32" ? `${name}.exe` : name);

/** The two programs in `dir`, or null when either is missing. */
export function ffmpegIn(dir: string, platform: NodeJS.Platform = process.platform): FfmpegPaths | null {
  const ffmpeg = path.join(dir, exe("ffmpeg", platform));
  const ffprobe = path.join(dir, exe("ffprobe", platform));
  const isFile = (file: string) => {
    try {
      return existsSync(file) && statSync(file).isFile();
    } catch {
      return false;
    }
  };
  return isFile(ffmpeg) && isFile(ffprobe) ? { ffmpeg, ffprobe } : null;
}

/** The folder this copy of the Core would use, from where its own code is. */
export function defaultFfmpegDir(moduleUrl: string = import.meta.url, platform: NodeJS.Platform = process.platform, arch: string = process.arch): string {
  const here = fileURLToPath(moduleUrl);
  const parts = here.split(path.sep);
  const asar = parts.lastIndexOf("app.asar");
  if (asar > 0) return path.join(parts.slice(0, asar).join(path.sep) || path.sep, "ffmpeg");
  // packages/core/{src,dist}/media-convert/locate.{ts,js} -> the repo root is four folders up.
  const repoRoot = path.resolve(path.dirname(here), "..", "..", "..", "..");
  return path.join(repoRoot, "apps", "desktop", "out", "ffmpeg", `${platform}-${arch}`);
}
