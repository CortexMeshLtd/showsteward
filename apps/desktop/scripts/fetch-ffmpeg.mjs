// Fetches the pinned LGPL FFmpeg build for one platform and architecture (roadmap 7.2) and stages
// it for the app. Run by package.mjs (every architecture it packages) and by dev.mjs (this
// computer's, when missing); also by hand:
//
//   node apps/desktop/scripts/fetch-ffmpeg.mjs                      this computer's platform and arch
//   node apps/desktop/scripts/fetch-ffmpeg.mjs --platform=darwin --arch=arm64
//   node apps/desktop/scripts/fetch-ffmpeg.mjs --check              only check what is staged
//
// What it does, in order, refusing at the first thing that is not exactly as pinned:
//   1. reads the build's entry in ffmpeg-manifest.json (URL, SHA-256, the files to take and each one's SHA-256);
//   2. downloads the archive into apps/desktop/out/ffmpeg/downloads/ (git-ignored), unless a copy
//      with the right SHA-256 is already there, and checks its SHA-256 before anything reads it;
//   3. extracts only the listed files, with the system's own tar, into a new empty folder;
//   4. checks every extracted file's SHA-256, then moves them to apps/desktop/out/ffmpeg/<platform>-<arch>/;
//   5. writes SOURCE.txt beside them (version, licence, where the source is, the configure line);
//   6. on this computer's own platform and arch, runs `ffmpeg -version` and refuses a build whose
//      configuration says --enable-gpl or --enable-nonfree, or whose licence is not LGPL.
// Nothing from the archive is ever run except that one `-version`.
//
// Exit codes: 0 staged and checked; 1 refused or failed; 2 no build pinned for that platform.
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, readFileSync } from "node:fs";
import { lstat, mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { URL, fileURLToPath } from "node:url";

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ffmpegRoot = path.join(appDir, "out", "ffmpeg");
const manifest = JSON.parse(readFileSync(new URL("./ffmpeg-manifest.json", import.meta.url), "utf8"));
const say = (text) => process.stdout.write(`[ffmpeg] ${text}\n`);

export class FetchError extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

/** Where a platform's build is staged (what electron-builder copies to resources/ffmpeg). */
export const stagedDir = (platform, arch) => path.join(ffmpegRoot, `${platform}-${arch}`);

/** The manifest entry, or null when none is pinned. */
export function pinned(platform, arch) {
  return manifest.builds[`${platform}-${arch}`] ?? null;
}

export async function sha256Of(file) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

/** Downloads one file to `to`, which it becomes only once its SHA-256 is the expected one (also fetch-pocket-tts.mjs). */
export async function download(url, to, expected) {
  const response = await globalThis.fetch(url, { redirect: "follow" });
  if (!response.ok || !response.body) throw new FetchError(`download failed: HTTP ${response.status} from ${url}`);
  const partial = `${to}.${randomUUID()}.part`;
  const hash = createHash("sha256");
  const hashing = async function* (source) {
    for await (const chunk of source) {
      hash.update(chunk);
      yield chunk;
    }
  };
  try {
    await pipeline(Readable.fromWeb(response.body), hashing, createWriteStream(partial, { flags: "wx" }));
  } catch (err) {
    await rm(partial, { force: true });
    throw err;
  }
  const actual = hash.digest("hex");
  if (actual !== expected) {
    await rm(partial, { force: true });
    throw new FetchError(`REFUSED: ${url} has SHA-256 ${actual}, but ${expected} is pinned. Nothing of it was kept.`);
  }
  await rename(partial, to);
}

/** The system's own tar (bsdtar reads zip and tar.xz on Windows 10+ and macOS), never one from PATH's tool folders. */
function systemTar() {
  if (process.platform === "win32") return path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
  return "/usr/bin/tar";
}

async function checkStaged(dir, build) {
  for (const { as, sha256 } of Object.values(build.files)) {
    const file = path.join(dir, as);
    if (!existsSync(file)) return `${as} is missing`;
    if ((await sha256Of(file)) !== sha256) return `${as} is not the pinned file`;
  }
  return null;
}

function checkLicence(dir, platform, arch) {
  if (platform !== process.platform || arch !== process.arch) {
    say(`not running ${platform}-${arch} FFmpeg on this ${process.platform}-${process.arch} computer; its licence is checked by its SHA-256 only`);
    return;
  }
  const exe = path.join(dir, platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
  const run = (args) =>
    spawnSync(exe, args, { encoding: "utf8", env: platform === "win32" ? { SystemRoot: process.env.SystemRoot } : {}, timeout: 30_000, windowsHide: true });
  const version = run(["-hide_banner", "-version"]);
  const licence = run(["-hide_banner", "-L"]);
  if (version.status !== 0 || licence.status !== 0) throw new FetchError(`the staged FFmpeg does not run: ${version.error?.message ?? version.stderr}`);
  const configuration = /configuration:(.*)/.exec(version.stdout)?.[1] ?? "";
  if (/--enable-(gpl|nonfree)\b/.test(configuration))
    throw new FetchError(`REFUSED: this FFmpeg build is configured with GPL or non-free parts: ${configuration.trim()}`);
  // Version 2.1's text (the Mac's build) breaks its lines inside the licence's name; version 3's doesn't.
  if (!licence.stdout.replace(/\s+/g, " ").includes("GNU Lesser General Public License as published by"))
    throw new FetchError("REFUSED: this FFmpeg build does not say it is under the GNU Lesser General Public License");
  say(`${version.stdout.split(/\r?\n/)[0]} (LGPL, no GPL or non-free parts)`);
}

/**
 * The platform part of the release file holding this build's source (windows-x64, mac-arm64, mac-x64).
 * The ffmpeg-source job in .github/workflows/package.yml names the files the same way.
 */
const sourceLabel = (platform, arch) => `${platform === "win32" ? "windows" : platform === "darwin" ? "mac" : platform}-${arch}`;

function sourceText(platform, arch, build) {
  return [
    `FFmpeg ${build.version} for ${platform}-${arch}, as shipped with ShowSteward.`,
    "",
    `Licence: ${build.licence} (GNU Lesser General Public License; the full text is in LICENSE.txt beside this file).`,
    "This build has no GPL or non-free parts. ShowSteward runs it as a separate program; you may replace",
    "the files in this folder with your own build of FFmpeg.",
    "",
    `Binary: ${build.url}`,
    `SHA-256: ${build.sha256}`,
    "",
    "Corresponding source:",
    `  FFmpeg: ${build.source.ffmpeg}`,
    `  Build:  ${build.source.build}`,
    `  Made by: ${build.source.builtBy}`,
    ...(build.source.libraries ? ["  The libraries inside it:", ...build.source.libraries.map(({ url }) => `    ${url}`)] : []),
    "",
    "The source this build was made from is also published with every ShowSteward release, next to its",
    `installers: https://dl.showsteward.com/ShowSteward-<version>-ffmpeg-source-${sourceLabel(platform, arch)}.tar.xz,`,
    "where <version> is the ShowSteward version shown in About and support. See THIRD-PARTY-NOTICES.md.",
    "",
    "Configured with:",
    `  ${build.configure}`,
    "",
  ].join("\n");
}

/** Stages and checks one build. Returns its folder. Throws FetchError (code 2 when nothing is pinned). */
export async function ensureFfmpeg({ platform = process.platform, arch = process.arch, checkOnly = false } = {}) {
  const build = pinned(platform, arch);
  if (!build) {
    throw new FetchError(
      `no FFmpeg build is pinned for ${platform}-${arch}. Run the "FFmpeg for macOS" workflow (.github/workflows/ffmpeg-macos.yml), ` +
        "then add its URL and SHA-256 to apps/desktop/scripts/ffmpeg-manifest.json.",
      2,
    );
  }
  const dir = stagedDir(platform, arch);
  const problem = existsSync(dir) ? await checkStaged(dir, build) : "nothing is staged";
  if (!problem) {
    say(`${platform}-${arch}: ${build.version} staged and checked in ${dir}`);
    if (!checkOnly) checkLicence(dir, platform, arch);
    return dir;
  }
  if (checkOnly) throw new FetchError(`${platform}-${arch}: ${problem}`);

  const downloads = path.join(ffmpegRoot, "downloads");
  await mkdir(downloads, { recursive: true });
  const archive = path.join(downloads, `${build.sha256}.${build.format}`);
  if (existsSync(archive) && (await sha256Of(archive)) !== build.sha256) await rm(archive, { force: true });
  if (!existsSync(archive)) {
    say(`downloading ${build.url}`);
    await download(build.url, archive, build.sha256);
  }
  say(`archive SHA-256 ${build.sha256} matches`);

  // Extract only the listed files into a new, empty folder of its own.
  const work = path.join(ffmpegRoot, `.extract-${randomUUID()}`);
  await mkdir(work);
  try {
    const members = Object.keys(build.files);
    for (const member of members) {
      if (member.startsWith("/") || member.includes("..") || member.includes("\\")) throw new FetchError(`REFUSED: unsafe path in the manifest: ${member}`);
    }
    const tar = spawnSync(systemTar(), ["-x", "-f", archive, "-C", work, ...members], { encoding: "utf8", windowsHide: true });
    if (tar.status !== 0) throw new FetchError(`could not extract the archive: ${tar.error?.message ?? tar.stderr}`);
    const staging = path.join(work, "staged");
    await mkdir(staging);
    for (const [member, { as, sha256 }] of Object.entries(build.files)) {
      const file = path.join(work, ...member.split("/"));
      const info = await lstat(file).catch(() => null);
      if (!info?.isFile()) throw new FetchError(`REFUSED: ${member} is not in the archive as a file`);
      const actual = await sha256Of(file);
      if (actual !== sha256) throw new FetchError(`REFUSED: ${member} has SHA-256 ${actual}, but ${sha256} is pinned`);
      await rename(file, path.join(staging, as));
    }
    await writeFile(path.join(staging, "SOURCE.txt"), sourceText(platform, arch, build));
    await rm(dir, { recursive: true, force: true });
    await mkdir(path.dirname(dir), { recursive: true });
    await rename(staging, dir);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  say(`${platform}-${arch}: ${build.version} staged in ${dir} (${(await readdir(dir)).length} files)`);
  checkLicence(dir, platform, arch);
  return dir;
}

// Run directly: stage (or check) one build.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  try {
    await ensureFfmpeg({ platform: arg("platform") ?? process.platform, arch: arg("arch") ?? process.arch, checkOnly: process.argv.includes("--check") });
  } catch (err) {
    say(err instanceof Error ? err.message : String(err));
    process.exit(err instanceof FetchError ? err.code : 1);
  }
}
