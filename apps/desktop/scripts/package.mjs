// Builds ShowSteward's packages for this computer's system (task 1.11). Unsigned.
//
//   pnpm package                  build everything, then the installer and the unpacked app
//   pnpm package -- --dir         the unpacked app only (quicker; no installer)
//   pnpm package -- --arch=x64,arm64   Mac: both architectures (needs both Rust targets)
//   pnpm package -- --build-only  everything but electron-builder's part, and then
//   pnpm package -- --pack-only   only that part. The workflow does the two apart, so the signing secrets are there for the second alone
//   pnpm package -- "-c.<option>=<value>" ...   passed to electron-builder as they are (CI adds
//                                 signing and the release version this way; see .github/workflows/package.yml)
//
// Steps: TypeScript, the overlay page and the window script (as `pnpm build`), the tray helper in release mode
// for each architecture, the pinned LGPL FFmpeg for each architecture (fetch-ffmpeg.mjs: downloaded,
// SHA-256 checked, staged in out/ffmpeg/<platform>-<arch>), electron-builder with electron-builder.config.mjs, and then
// the packed app loads its own native modules (load-natives.mjs) and has every starter music file, or the build fails. It makes the same app whether pnpm
// or plain node starts it. Output in apps/desktop/out/release (git-ignored):
//   Windows   ShowSteward-Setup-<version>.exe, win-unpacked/
//   Mac       ShowSteward-<version>-<arch>.dmg, ShowSteward-<version>-<arch>-mac.zip, mac*/ShowSteward.app
//
// Read aloud (decision record 40) needs the Pocket TTS model, which is never in git: fetch-pocket-tts.mjs
// downloads it, SHA-256 checked, to apps/desktop/tts-staging/pocket (git-ignored), or point
// SHOWSTEWARD_TTS_POCKET_DIR at a copy. Any extra voice clips (a WAV and a JSON with its name,
// language, source and licence) go in apps/desktop/tts-staging/voices. Staged with
// packaging/tts-voices (Stuart Bell) in out/tts. See the README, "Read aloud's voices".
// SHOWSTEWARD_ALLOW_NO_TTS=1 downloads nothing and packages without the model when none is there
// (trial builds only; Read aloud then has only the computer's own voices).
//
// Signing is not done here; see docs/v2/release.md.
//
// FFmpeg is required: a package without it could not convert files on import. Until a macOS build
// is pinned (ffmpeg-manifest.json), SHOWSTEWARD_ALLOW_NO_FFMPEG=1 packages without it (trial builds
// only; the Core then says conversion is unavailable and refuses those files with the reason).
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { buildersFolders, checkFuses, checkPacked, checkPublisher } from "./check-packed.mjs";
import { ensureFfmpeg, FetchError, stagedDir } from "./fetch-ffmpeg.mjs";
import { ensurePocketTts, POCKET_TTS_FILES, pocketTtsDir } from "./fetch-pocket-tts.mjs";

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(appDir, "..", "..");
const trayDir = path.join(repoRoot, "apps", "tray-helper");
const args = process.argv.slice(2);
const say = (text) => process.stdout.write(`[package] ${text}\n`);
const buildOnly = args.includes("--build-only");
const packOnly = args.includes("--pack-only");

/** What signs a release: only electron-builder is given these, never a compiler, a build script or the packed app. */
const SIGNING = /^(?:AZURE_|APPLE_|CSC_)/;
const signing = Object.fromEntries(Object.entries(process.env).filter(([name]) => SIGNING.test(name)));
for (const name of Object.keys(signing)) delete process.env[name];

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, { stdio: "inherit", cwd: repoRoot, ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const platform = process.platform;
if (platform !== "win32" && platform !== "darwin") {
  say(`no package for ${platform}: ShowSteward's first release is Windows and Mac`);
  process.exit(1);
}

const archArg = args.find((a) => a.startsWith("--arch="));
const arches = archArg ? archArg.slice("--arch=".length).split(",").filter(Boolean) : [process.arch];
for (const arch of arches) {
  if (arch !== "x64" && arch !== "arm64") {
    say(`unknown architecture ${arch}`);
    process.exit(1);
  }
  if (platform === "win32" && arch !== "x64") {
    say("Windows packages are x64 only");
    process.exit(1);
  }
}

/** Rust writes the folder of each library into the program, for its error messages: here the builder's own home, with their name in it. */
const cargoHome = process.env.CARGO_HOME ?? path.join(homedir(), ".cargo");
const cargoEnv = {
  ...process.env,
  CARGO_ENCODED_RUSTFLAGS: [`--remap-path-prefix=${cargoHome}=/cargo`, `--remap-path-prefix=${repoRoot}=/showsteward`].join("\x1f"),
};

/** The Rust target for an architecture on this system. */
const rustTarget = (arch) => (platform === "win32" ? "x86_64-pc-windows-msvc" : arch === "arm64" ? "aarch64-apple-darwin" : "x86_64-apple-darwin");
const helperName = platform === "win32" ? "showsteward-tray-helper.exe" : "showsteward-tray-helper";

// A fresh build: what a deleted source file once made would otherwise still be packed.
async function build() {
  say("building TypeScript, the overlay page and the window script");
  const stamp = path.join(repoRoot, "tools", "build", "stamp.mjs");
  run(process.execPath, [stamp, "clear"]);
  for (const dir of [appDir, ...["core", "player", "protocol", "ui"].map((name) => path.join(repoRoot, "packages", name))]) {
    rmSync(path.join(dir, "dist"), { recursive: true, force: true });
    for (const file of readdirSync(dir)) if (file.endsWith(".tsbuildinfo")) rmSync(path.join(dir, file));
  }
  run(process.execPath, [path.join(repoRoot, "tools", "check", "types.mjs")]);
  // The overlay page OBS loads and the music page; packed as the "overlay-page" and "music-page" resources.
  run(process.execPath, [path.join(repoRoot, "packages", "player", "scripts", "build-page.mjs")]);
  run(process.execPath, [path.join(appDir, "scripts", "build-window.mjs")]);
  run(process.execPath, [stamp, "write"]);

  // The tray helper, release mode, staged where electron-builder's extraResources expects it.
  const staged = path.join(appDir, "out", "tray-helper");
  rmSync(staged, { recursive: true, force: true });
  for (const arch of arches) {
    const target = rustTarget(arch);
    say(`building the tray helper for ${target}`);
    run("cargo", ["build", "--release", "--locked", "--target", target, "--manifest-path", path.join(trayDir, "Cargo.toml")], { env: cargoEnv });
    const built = path.join(trayDir, "target", target, "release", helperName);
    if (!existsSync(built)) throw new Error(`cargo did not produce ${built}`);
    mkdirSync(path.join(staged, arch), { recursive: true });
    copyFileSync(built, path.join(staged, arch, helperName));
  }
  // The licences of the Rust libraries in it. Stops on one that may not ship.
  const licences = (program, file) =>
    run(process.execPath, [path.join(trayDir, "scripts", "licences.mjs"), program, path.join(appDir, "out", file), ...arches.map(rustTarget)]);
  licences("tray-helper", "TRAY-HELPER-LICENCES.txt");

  // The mixer's engine (decision 81), the same way. Windows only for now: elsewhere the folder is there with nothing in it.
  const mixerStaged = path.join(appDir, "out", "mixer-engine");
  rmSync(mixerStaged, { recursive: true, force: true });
  for (const arch of arches) mkdirSync(path.join(mixerStaged, arch), { recursive: true });
  if (platform === "win32") {
    const manifest = path.join(repoRoot, "apps", "mixer-engine", "Cargo.toml");
    for (const arch of arches) {
      const target = rustTarget(arch);
      say(`building the mixer for ${target}`);
      run("cargo", ["build", "--release", "--locked", "--target", target, "--manifest-path", manifest], { env: cargoEnv });
      copyFileSync(
        path.join(path.dirname(manifest), "target", target, "release", "showsteward-mixer.exe"),
        path.join(mixerStaged, arch, "showsteward-mixer.exe"),
      );
    }
    licences("mixer-engine", "MIXER-LICENCES.txt");
  }

  // FFmpeg for each architecture, checked against its pins before it is packed.
  for (const arch of arches) {
    try {
      await ensureFfmpeg({ platform, arch });
    } catch (err) {
      if (err instanceof FetchError && err.code === 2 && process.env.SHOWSTEWARD_ALLOW_NO_FFMPEG === "1") {
        say(`WARNING: packaging ${platform}-${arch} WITHOUT FFmpeg (SHOWSTEWARD_ALLOW_NO_FFMPEG=1): ${err.message}`);
        mkdirSync(stagedDir(platform, arch), { recursive: true });
        continue;
      }
      say(err instanceof Error ? err.message : String(err));
      process.exit(1);
    }
  }

  // Read aloud's model folder: the Pocket TTS model and the voices that come with ShowSteward.
  /** Kyutai's sample clips that come with the model: their licence isn't stated, so they never ship. */
  const NEVER_SHIP = /^(bria|loona)\b|test_wavs/i;
  const ttsStaging = path.join(appDir, "tts-staging");
  const ttsOut = path.join(appDir, "out", "tts");
  rmSync(ttsOut, { recursive: true, force: true });
  mkdirSync(path.join(ttsOut, "voices"), { recursive: true });
  if (process.env.SHOWSTEWARD_ALLOW_NO_TTS === "1" && !POCKET_TTS_FILES.some((file) => existsSync(path.join(pocketTtsDir(), file)))) {
    say(`WARNING: packaging WITHOUT the Pocket TTS model (SHOWSTEWARD_ALLOW_NO_TTS=1): Stuart Bell and Your voices will not read`);
  } else {
    let pocketFrom;
    try {
      pocketFrom = await ensurePocketTts();
    } catch (err) {
      say(`Read aloud's Pocket TTS model is not in place (see the README, "Read aloud's voices"): ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    }
    mkdirSync(path.join(ttsOut, "pocket"));
    // Its files, its licence and its readme by name: nothing else that lies in the folder.
    for (const file of POCKET_TTS_FILES) copyFileSync(path.join(pocketFrom, file), path.join(ttsOut, "pocket", file));
  }
  for (const from of [path.join(appDir, "packaging", "tts-voices"), path.join(ttsStaging, "voices")]) {
    if (!existsSync(from)) continue;
    for (const file of readdirSync(from)) {
      if (!/\.(wav|json)$/i.test(file)) continue;
      if (NEVER_SHIP.test(file)) {
        say(`${file} is one of Kyutai's sample clips, whose licence isn't stated: it must not ship. Take it out of ${from}.`);
        process.exit(1);
      }
      copyFileSync(path.join(from, file), path.join(ttsOut, "voices", file));
    }
  }
}
if (!packOnly) await build();
if (buildOnly) {
  say("built; pack it with --pack-only");
  process.exit(0);
}

// electron-builder's command line, from its own package (a dependency of this app only).
const builderCli = path.join(path.dirname(createRequire(path.join(appDir, "package.json")).resolve("electron-builder/package.json")), "cli.js");
const builderArgs = [
  builderCli,
  "--config",
  "electron-builder.config.mjs",
  platform === "win32" ? "--win" : "--mac",
  ...arches.map((arch) => `--${arch}`),
  "--publish",
  "never",
];
if (args.includes("--dir")) builderArgs.push("--dir");
builderArgs.push(...args.filter((a) => a.startsWith("-c.")));

const env = { ...process.env, ...signing };
delete env.ELECTRON_RUN_AS_NODE;
// Unsigned until signing is set up (docs/v2/release.md): never pick up a certificate by chance.
if (!env.CSC_LINK && !env.CSC_NAME) env.CSC_IDENTITY_AUTO_DISCOVERY = "false";
// electron-builder asks the environment which package manager to read the dependencies with. Started by
// plain node it would take npm, which does not find pnpm's platform packages (the native modules).
env.npm_config_user_agent = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8")).packageManager.replace("@", "/");

const releaseDir = path.join(appDir, "out", "release");
/** Where electron-builder leaves the unpacked app for an architecture. */
const unpackedDir = (arch) => path.join(releaseDir, platform === "win32" ? "win-unpacked" : arch === "arm64" ? "mac-arm64" : "mac");
// What an earlier run left must not be what is checked below.
for (const arch of arches) rmSync(unpackedDir(arch), { recursive: true, force: true });

say(`running electron-builder (${arches.join(", ")})`);
run(process.execPath, builderArgs, { cwd: appDir, env });

// The packed app's own program loads what the Core loads: a package that can't is not finished.
for (const arch of arches) {
  const inside = platform === "win32" ? unpackedDir(arch) : path.join(unpackedDir(arch), "ShowSteward.app", "Contents");
  const program = path.join(inside, ...(platform === "win32" ? ["ShowSteward.exe"] : ["MacOS", "ShowSteward"]));
  const resources = path.join(inside, platform === "win32" ? "resources" : "Resources");
  say(`loading the native modules with the packed ${arch} app`);
  const loaded = spawnSync(program, [path.join(appDir, "scripts", "load-natives.mjs"), resources], {
    stdio: "inherit",
    cwd: releaseDir,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", NODE_PATH: "", NODE_OPTIONS: "" },
    timeout: 120_000,
  });
  if (loaded.status !== 0) {
    say(`the packed ${arch} app could not load its native modules, so it must not be released${loaded.error ? ` (${loaded.error.message})` : ""}`);
    process.exit(1);
  }
  const electron = platform === "win32" ? program : path.join(inside, "Frameworks", "Electron Framework.framework", "Electron Framework");
  const feed = path.join(resources, "app-update.yml");
  const wrong = [
    ...checkPacked(resources, buildersFolders(process.env, [homedir(), cargoHome])),
    ...checkFuses(electron),
    ...(platform === "win32" ? checkPublisher(program, existsSync(feed) ? readFileSync(feed, "utf8") : "") : []),
  ];
  if (wrong.length > 0) {
    say(`the packed ${arch} app must not be released:\n  ${wrong.join("\n  ")}`);
    process.exit(1);
  }
  say(`the packed ${arch} app has no stand-ins, no keys and nobody's folder in it, misses nothing it needs, and its switches are right`);
  // The starter music (packages/core/built-in-assets/starter-music) is in the packed app, every file whole.
  const starterFrom = path.join(repoRoot, "packages", "core", "built-in-assets", "starter-music");
  const starterIn = path.join(resources, "built-in-assets", "starter-music");
  const starterFiles = readdirSync(starterFrom);
  const short = starterFiles.filter(
    (file) => !existsSync(path.join(starterIn, file)) || statSync(path.join(starterIn, file)).size !== statSync(path.join(starterFrom, file)).size,
  );
  if (starterFiles.length === 0 || short.length > 0) {
    say(`the packed ${arch} app is missing starter music (${short.length ? short.join(", ") : "none found to pack"}), so it must not be released`);
    process.exit(1);
  }
  say(`the packed ${arch} app has all ${starterFiles.length} starter music files`);
}
say(`done: ${releaseDir}`);
