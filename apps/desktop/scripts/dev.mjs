// Development launcher. Works from any shell, including ones that set ELECTRON_RUN_AS_NODE.
//
//   pnpm dev                     build (TypeScript + tray helper), fetch FFmpeg if missing, then open the app
//   pnpm dev -- --background     build, then start the Core and tray only (as at login)
//   pnpm dev -- --no-build       skip building
//   pnpm dev:stop                stop the development Core (and its tray icon and window)
//
// Always uses a development data folder, <repo>/.dev-data (or SHOWSTEWARD_DATA_DIR), never the
// installed app's %APPDATA%\ShowSteward, and keeps secrets in the system keychain under a name of their
// own (SHOWSTEWARD_SECRET_STORE=dev), so sign-ins last between runs and an installed copy's are never touched.
//
// SHOWSTEWARD_SERVICES_READY=patreon (or fourthwall, or "patreon,fourthwall") before it lets a service that says "Coming soon" be connected, to try it.
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(appDir, "..", "..");
const dataDir = path.resolve(process.env.SHOWSTEWARD_DATA_DIR || path.join(repoRoot, ".dev-data"));
const args = process.argv.slice(2);
const say = (text) => process.stdout.write(`[dev] ${text}\n`);

if (args.includes("--stop")) {
  const { createIpcClient, ipcEndpoint, ipcKeyFile } = await import("@showsteward/core/ipc-client");
  const { appContract } = await import("@showsteward/protocol");
  const client = createIpcClient({
    contract: appContract,
    endpoint: ipcEndpoint({ dataRoot: dataDir }),
    keyFile: ipcKeyFile(dataDir),
    // A Core still running from an older build can be stopped too.
    older: true,
    backoff: { maxDelayMs: 200 },
  });
  try {
    await client.request("app.quit", {}, { timeoutMs: 2_000 });
    say(`stopped the development Core for ${dataDir}`);
  } catch {
    say(`no development Core is running for ${dataDir}`);
  } finally {
    client.close();
  }
  process.exit(0);
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, { stdio: "inherit", cwd: repoRoot, ...options });
  if (result.error) return result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
  return null;
}

if (!args.includes("--no-build")) {
  say("building TypeScript");
  run(process.execPath, [path.join(repoRoot, "tools", "check", "types.mjs")]);
  say("bundling the window script");
  run(process.execPath, [path.join(appDir, "scripts", "build-window.mjs")]);
  // What OBS shows: without this the overlay stays as the last `pnpm build` made it.
  say("bundling the overlay page");
  run(process.execPath, [path.join(repoRoot, "packages", "player", "scripts", "build-page.mjs")]);
  say("building the tray helper");
  const missing = run("cargo", ["build", "--release", "--quiet", "--manifest-path", path.join(repoRoot, "apps", "tray-helper", "Cargo.toml")]);
  if (missing) say("cargo not found: running without a tray icon");
  else if (process.platform === "win32") {
    say("building the mixer");
    run("cargo", ["build", "--release", "--quiet", "--manifest-path", path.join(repoRoot, "apps", "mixer-engine", "Cargo.toml")]);
  }
  // The pinned LGPL FFmpeg that converts files on import, fetched and checked the first time.
  // The Core finds it in apps/desktop/out/ffmpeg/<platform>-<arch>; without it, conversion is off.
  const { ensureFfmpeg } = await import("./fetch-ffmpeg.mjs");
  await ensureFfmpeg().catch((err) =>
    say(`running without FFmpeg (files that need converting are refused): ${err instanceof Error ? err.message : String(err)}`),
  );
}

const electron = createRequire(import.meta.url)("electron"); // from Node, the package gives the program's path
const env = { ...process.env, SHOWSTEWARD_DATA_DIR: dataDir, SHOWSTEWARD_SECRET_STORE: process.env.SHOWSTEWARD_SECRET_STORE || "dev" };
delete env.ELECTRON_RUN_AS_NODE; // set in some shells; Electron would start as plain Node

say(`data folder ${dataDir}`);
const passThrough = args.filter((arg) => arg !== "--no-build");
const child = spawn(electron, [appDir, ...passThrough], { env, stdio: "inherit" });
child.on("exit", (code) => {
  say("window process ended; the Core and tray icon keep running (pnpm dev:stop, or Quit in the tray, ends them)");
  process.exit(code ?? 0);
});
