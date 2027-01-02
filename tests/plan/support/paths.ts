/** Where things are: the repo, the built app, Electron, and the app's own FFmpeg. */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { staleBuild } from "../../../tools/build/stamp.mjs";
import { electronProgram, mainCheckout } from "../../../tools/electron-program.mjs";

export const REPO = path.resolve(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "..");
export const APP_DIR = path.join(REPO, "apps", "desktop");
const helperIn = (repo: string): string => path.join(repo, "apps", "tray-helper", "target", "release", "showsteward-tray-helper.exe");
/** The tray helper (`cargo build --release` in apps/tray-helper), which also starts the Core on Windows: this copy's, or the main checkout's. */
export const LAUNCHER = [REPO, mainCheckout(REPO) ?? REPO].map(helperIn).find((file) => existsSync(file)) ?? null;
/**
 * The Electron program apps/desktop depends on: the main checkout's in a worktree when it is the same version,
 * so Windows asks about the firewall once (tools/electron-program.mjs). Loading the package, as a last resort,
 * downloads it.
 */
export const ELECTRON = electronProgram(REPO) ?? (createRequire(path.join(APP_DIR, "package.json"))("electron") as string);
/** The built overlay page OBS loads. */
export const OVERLAY_PAGE_DIR = path.join(REPO, "packages", "player", "dist", "overlay-page");
/** The built-in fonts and sounds. */
export const BUILT_IN_ASSETS = path.join(REPO, "packages", "core", "built-in-assets");

let checked = false;
/** Refuses an app that is missing, half built, or built from other source (tools/build/stamp.mjs). */
export function assertBuilt(): void {
  if (checked) return;
  const stale = staleBuild();
  if (stale) throw new Error(`${stale} Run pnpm build, and check that it ends without an error.`);
  checked = true;
}

let ffmpeg: string | null | undefined;
/**
 * The folder with the FFmpeg the app uses (apps/desktop/out/ffmpeg/<platform>-<arch>, fetched by
 * `pnpm dev`): in this checkout, or, in a git worktree, in the main checkout. Null when there is
 * none; the lines that need converting are then skipped with that reason.
 */
export function ffmpegDir(): string | null {
  if (ffmpeg !== undefined) return ffmpeg;
  const sub = path.join("apps", "desktop", "out", "ffmpeg", `${process.platform}-${process.arch}`);
  const exe = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
  const roots = [REPO];
  try {
    const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: REPO, encoding: "utf8" }).trim();
    roots.push(path.dirname(common));
  } catch {
    // not a git checkout: only this folder
  }
  ffmpeg = roots.map((root) => path.join(root, sub)).find((dir) => existsSync(path.join(dir, exe))) ?? null;
  return ffmpeg;
}
