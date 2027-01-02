/**
 * The Core process. Run by the Electron program in plain-Node mode
 * (ELECTRON_RUN_AS_NODE=1 ShowSteward.exe <core>/dist/app/main.js), or by Node in development:
 *   node --conditions=@showsteward/source --import tsx packages/core/src/app/main.ts
 *
 * Environment (in a packaged copy the window process has first taken out what somebody else set, all but a few that hide,
 * hold back or switch off: apps/desktop, window/installed-environment.ts):
 *   SHOWSTEWARD_DATA_DIR            data root override (dev and test instances; each gets its own endpoint)
 *   SHOWSTEWARD_CONNECTION_DIR      where the Stream Deck and Loupedeck plugins' connection file goes (decision 44; tests and throwaway copies;
 *                                   default: data-root.ts; none with SHOWSTEWARD_OVERLAY_PORT=0)
 *   SHOWSTEWARD_APP_VERSION         version reported by app.getStatus (the shell passes its own)
 *   SHOWSTEWARD_SECRET_STORE        "memory": keep secrets in memory, never the OS keychain (tests);
 *                                   "dev": in the keychain under a name of their own, so `pnpm dev` stays signed in and
 *                                   never touches an installed copy's
 *   SHOWSTEWARD_ECHO_LOGS           "1": also print log entries to the console
 *   SHOWSTEWARD_OVERLAY_PORT        overrides the overlay port setting; 0 picks any free port (tests)
 *   SHOWSTEWARD_OVERLAY_PAGES_DIR   the built-in overlay pages folder, served at /pages/ (the shell passes it)
 *   SHOWSTEWARD_TRAY_HELPER         the tray helper program; the Core runs it as a child (no tray icon without it)
 *   SHOWSTEWARD_MIXER_ENGINE        the mixer's engine (decision 81), started when the mixer is switched on; without it, or "off", the mixer
 *                                   can't be. Tests give Node and the fake engine (mixer/fake-engine-main.ts) with
 *   SHOWSTEWARD_MIXER_ENGINE_ARGS   its arguments, as a JSON array of strings
 *   SHOWSTEWARD_WINDOW_COMMAND      the window program, started when the tray asks for a window
 *   SHOWSTEWARD_WINDOW_ARGS         its arguments, as a JSON array of strings (development: the app folder)
 *   SHOWSTEWARD_OVERLAY_PAGE_DIR    the built overlay page folder, served at /overlay/ (set by the window process)
 *   SHOWSTEWARD_MUSIC_PAGE_DIR      the built music page folder, served at /music/ (set by the window process)
 *   SHOWSTEWARD_BUILT_IN_ASSETS_DIR the built-in media files (sounds with their licences), served at /assets/ (default: packages/core/built-in-assets)
 *   SHOWSTEWARD_STARTER_MUSIC      "off": this copy has no starter music (tests); otherwise it is the built-in media's starter-music folder
 *   SHOWSTEWARD_FFMPEG_DIR          the folder with the bundled ffmpeg and ffprobe (default: beside the installed app, or apps/desktop/out/ffmpeg/<platform>-<arch>)
 *   SHOWSTEWARD_OBS                 "off" stops the Core looking for and connecting to OBS (tests)
 *   SHOWSTEWARD_OBS_PROGRAM         "off": the OBS program on this computer is never looked at, closed or started, and its files are never read
 *                                   or written (tests); or the folder of a stand-in for it, taken only in the temporary folder with a data
 *                                   folder there and secrets in memory (tests). See obs-setup/environment.ts
 *   SHOWSTEWARD_TWITCH_CLIENT_ID    Twitch client ID override (development and tests; the shipped one is in twitch-auth/client-id.ts)
 *   SHOWSTEWARD_FIREBOT_URL         Firebot's local API for the settings importer (default http://localhost:7472/api/v1; "off": never asked; tests)
 *   SHOWSTEWARD_V1_CONFIG           where Intermission V1's settings file is (default: V1's own folder; tests)
 *   SHOWSTEWARD_V1_PROGRAM          where Intermission V1 is installed, with its command videos (default: where V1 installs itself; tests)
 *   SHOWSTEWARD_PLEX                "off" stops the Core contacting Plex; or a fake Plex's address, taken only with a data folder of
 *                                   its own and secrets in memory (tests)
 *   SHOWSTEWARD_TILTIFY             the same for Tiltify (tests)
 *   SHOWSTEWARD_PATREON, SHOWSTEWARD_FOURTHWALL  the same for Patreon's and Fourthwall's APIs (tests)
 *   SHOWSTEWARD_DONORDRIVE          the same for DonorDrive sites (tests)
 *   SHOWSTEWARD_STREAMELEMENTS      the same for StreamElements' websocket gateway, the fake's http:// address (tests)
 *   SHOWSTEWARD_STREAMLABS          the same for Streamlabs, its API and its socket at one address (tests)
 *   SHOWSTEWARD_SERVICES_READY      services that count as ready although SERVICE_READY says "Coming soon", "patreon,fourthwall" (tests, and `pnpm dev`)
 *   SHOWSTEWARD_COUNTRY             the country of the computer's region settings, two letters: the currency donations start in (the shell passes it)
 *   SHOWSTEWARD_RELAY               the same for ShowSteward's relay, which Ko-fi sends to, such as one running on this computer (tests)
 *   SHOWSTEWARD_RELAY_TWITCH        with a relay on this computer: the Twitch token sent to it for a donation link, as nobody is signed in (tests)
 *   SHOWSTEWARD_MODVIEW_TWITCH      the mod view's Twitch (decision 64): the address of the relay's Twitch stand-in on this computer
 *                                   (apps/relay/src/local/twitch-stand-in.ts), signed in as whoever its signInAs names, with the client
 *                                   id "showstewardmodviewtest000000000" (give the stand-in and the local relay the same), so the whole
 *                                   mod view runs with Twitch otherwise off; taken only with a data folder of its own and secrets in
 *                                   memory (tests)
 *   SHOWSTEWARD_BACKUP_HOME         a home folder of its own where W-28 looks for backups (decision 67), with no OneDrive, Dropbox or
 *                                   G:\My Drive; taken only in the temporary folder with a data folder there and secrets in memory.
 *                                   Without it a test run looks nowhere (tests)
 *   SHOWSTEWARD_TTS                 "fake": Read aloud uses only the test engine (tones; no speech model, no PowerShell) (tests)
 *   SHOWSTEWARD_TTS_MODELS          Read aloud's model folder, holding pocket/ (Pocket TTS) and voices/ (the clips that come with ShowSteward)
 *   SHOWSTEWARD_TTS_VOICES          the clips that come with ShowSteward, when not in <models>/voices (development: the shell passes
 *                                   apps/desktop/packaging/tts-voices)
 *   SHOWSTEWARD_WEB_REQUESTS        "off": Web request steps send nothing; "loopback": only to this computer (tests). See web-and-programs/environment.ts
 *   SHOWSTEWARD_PROGRAMS            "off": Run a program steps never start a program (tests)
 *   SHOWSTEWARD_WEB_PLAYER_TEST_SITE http://127.0.0.1:<port>: the web player may open this one address although it is not a public
 *                                   https site; only with a data folder in the temporary folder (tests)
 *   SHOWSTEWARD_TEST_LIMITS         a JSON file of shorter limits for tests of the whole app; only with a data folder in the temporary
 *                                   folder and secrets in memory (tests). See test-limits.ts
 * Flags:
 *   --stop-when-stdin-closes   stop cleanly when the parent closes our stdin.
 * Stopping: SIGINT/SIGTERM where the OS has them; on Windows, the app.quit IPC method (or the flag above).
 *
 * Writes one JSON line to stdout per state:
 *   {"core":"ready","endpoint":...,"pid":...,"overlayPort":<number|null>}
 *   {"core":"already-running","endpoint":...}   another Core has this data root; exit code 0
 *   {"core":"stopped"}
 * Exit code 0 after a clean stop (signal, app.quit, stdin closed), 1 after a fatal error. After a
 * fatal error the windows stay open and the window process starts the Core again (apps/desktop,
 * core-launch/keep-core.ts); with every window closed the Core starts a window process for that, as the
 * tray helper does when the Core freezes (apps/tray-helper/src/watch.rs). A promise rejection nobody handled is logged and shown in Diagnostics,
 * and the Core carries on: one stray error must not end the alerts in the middle of a stream.
 * While running, <dataRoot>/core.json holds the same facts (see CoreReadyFile in core.ts).
 */
import path from "node:path";
import { backupPlacesFrom } from "../backups/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { resolveTwitchClientId } from "../twitch-auth/index.js";
import { serviceFrom, servicesReadyFrom } from "../donations/index.js";
import { modViewTwitchFrom } from "../modview/index.js";
import { lightsServiceFrom } from "../lights/index.js";
import { obsComputerFrom } from "../obs-setup/index.js";
import { plexFrom } from "../plex/index.js";
import { webAndProgramsFrom } from "../web-and-programs/index.js";
import { defaultV1ConfigFile, defaultV1ProgramDir, FIREBOT_URL } from "../settings-import/index.js";
import { defaultBuiltInAssetsDir } from "../assets/index.js";
import { createCore } from "./core.js";
import { limitsFrom } from "./test-limits.js";
import { resolveConnectionDir, resolveDataRoot } from "./data-root.js";

const STOP_TIMEOUT_MS = 5_000;

/** Resolves once the line is handed to the OS, so a process.exit() after it cannot lose it (pipes are async on macOS). */
const say = (line: Record<string, unknown>): Promise<void> => new Promise((resolve) => process.stdout.write(`${JSON.stringify(line)}\n`, () => resolve()));

// A detached Core outlives the process that started it, which may have held the other end of these
// pipes. Writing to a closed pipe must not count as a crash.
process.stdout.on("error", () => undefined);
process.stderr.on("error", () => undefined);

/** A JSON array of strings, or nothing. Anything else is ignored. */
function parseArgs(text: string | undefined, name: string): string[] {
  if (!text) return [];
  try {
    const value: unknown = JSON.parse(text);
    if (Array.isArray(value) && value.every((item) => typeof item === "string")) return value;
  } catch {
    // fall through
  }
  process.stderr.write(`${name} is not a JSON array of strings; ignored\n`);
  return [];
}

const env = process.env;
const core = createCore({
  dataRoot: resolveDataRoot(env),
  app: { version: env.SHOWSTEWARD_APP_VERSION || "0.0.0-dev" },
  secrets: env.SHOWSTEWARD_SECRET_STORE === "memory" ? createMemorySecretStore() : undefined,
  secretService: env.SHOWSTEWARD_SECRET_STORE === "dev" ? "ShowSteward development" : undefined,
  echoLogs: env.SHOWSTEWARD_ECHO_LOGS === "1",
  twitchClientId: resolveTwitchClientId(env),
  obs: env.SHOWSTEWARD_OBS !== "off",
  obsComputer: obsComputerFrom(env),
  // "off": a copy that must not open on the setup wizard (tests).
  setup: env.SHOWSTEWARD_SETUP !== "off",
  plex: plexFrom(env),
  tiltify: serviceFrom(env, "SHOWSTEWARD_TILTIFY"),
  donordrive: serviceFrom(env, "SHOWSTEWARD_DONORDRIVE"),
  streamelements: serviceFrom(env, "SHOWSTEWARD_STREAMELEMENTS"),
  streamlabs: serviceFrom(env, "SHOWSTEWARD_STREAMLABS"),
  patreon: serviceFrom(env, "SHOWSTEWARD_PATREON"),
  fourthwall: serviceFrom(env, "SHOWSTEWARD_FOURTHWALL"),
  relay: serviceFrom(env, "SHOWSTEWARD_RELAY"),
  relayTwitchToken: env.SHOWSTEWARD_RELAY_TWITCH || undefined,
  modViewTwitch: modViewTwitchFrom(env),
  backupPlaces: backupPlacesFrom(env),
  servicesReady: servicesReadyFrom(env),
  discord: serviceFrom(env, "SHOWSTEWARD_DISCORD"),
  // Decision record 63: a test copy never looks on the home network for lights.
  hue: lightsServiceFrom(env, "SHOWSTEWARD_HUE"),
  homeAssistant: lightsServiceFrom(env, "SHOWSTEWARD_HOME_ASSISTANT"),
  country: env.SHOWSTEWARD_COUNTRY,
  // Not in the shipped app, which has no use for it and must not fail for want of it (scripts/check-packed.mjs).
  tts:
    env.SHOWSTEWARD_TTS === "fake"
      ? await import("../read-aloud/testing.js").then(
          (m) => m.createFakeEngines(),
          () => "local" as const,
        )
      : "local",
  ttsModelsDir: env.SHOWSTEWARD_TTS_MODELS || null,
  ttsVoicesDir: env.SHOWSTEWARD_TTS_VOICES || null,
  overlayPort: env.SHOWSTEWARD_OVERLAY_PORT ? Number(env.SHOWSTEWARD_OVERLAY_PORT) : undefined,
  overlayPagesDir: env.SHOWSTEWARD_OVERLAY_PAGES_DIR || undefined,
  overlayPageDir: env.SHOWSTEWARD_OVERLAY_PAGE_DIR || undefined,
  musicPageDir: env.SHOWSTEWARD_MUSIC_PAGE_DIR || undefined,
  deckPageDir: env.SHOWSTEWARD_DECK_PAGE_DIR || undefined,
  remote: { connectionDir: resolveConnectionDir(env) },
  builtInAssetsDir: env.SHOWSTEWARD_BUILT_IN_ASSETS_DIR || undefined,
  starterMusicDir:
    env.SHOWSTEWARD_STARTER_MUSIC === "off" ? undefined : path.join(env.SHOWSTEWARD_BUILT_IN_ASSETS_DIR || defaultBuiltInAssetsDir(), "starter-music"),
  ffmpegDir: env.SHOWSTEWARD_FFMPEG_DIR || undefined,
  webPlayerTestSite: env.SHOWSTEWARD_WEB_PLAYER_TEST_SITE || undefined,
  trayHelper: env.SHOWSTEWARD_TRAY_HELPER ? { command: env.SHOWSTEWARD_TRAY_HELPER } : undefined,
  mixerEngine:
    env.SHOWSTEWARD_MIXER_ENGINE && env.SHOWSTEWARD_MIXER_ENGINE !== "off"
      ? { command: env.SHOWSTEWARD_MIXER_ENGINE, args: parseArgs(env.SHOWSTEWARD_MIXER_ENGINE_ARGS, "SHOWSTEWARD_MIXER_ENGINE_ARGS") }
      : undefined,
  windowCommand: env.SHOWSTEWARD_WINDOW_COMMAND
    ? { command: env.SHOWSTEWARD_WINDOW_COMMAND, args: parseArgs(env.SHOWSTEWARD_WINDOW_ARGS, "SHOWSTEWARD_WINDOW_ARGS") }
    : undefined,
  settingsImport: {
    firebotUrl: env.SHOWSTEWARD_FIREBOT_URL === "off" ? null : env.SHOWSTEWARD_FIREBOT_URL || FIREBOT_URL,
    v1ConfigFile: env.SHOWSTEWARD_V1_CONFIG || defaultV1ConfigFile(env),
    v1ProgramDir: env.SHOWSTEWARD_V1_PROGRAM || defaultV1ProgramDir(env),
  },
  webRequests: webAndProgramsFrom(env).web,
  programs: webAndProgramsFrom(env).starter,
  limits: limitsFrom(env),
  onQuitRequested: () => shutdown(0),
});

let exiting = false;
function shutdown(code: number, failed = false): void {
  if (exiting) return;
  exiting = true;
  setTimeout(() => {
    core.stopCutShort();
    process.exit(code || 1);
  }, STOP_TIMEOUT_MS).unref();
  void core
    .stop({ failed })
    .catch((err: unknown) => {
      process.stderr.write(`Core did not stop cleanly: ${String(err)}\n`);
      code = code || 1;
    })
    .then(() => say({ core: "stopped" }))
    .finally(() => process.exit(code));
}

process.on("uncaughtException", (err) => {
  core.logger.error("Core uncaught exception; stopping", { error: err });
  shutdown(1, true);
});
process.on("unhandledRejection", (err) => core.strayError(err));
for (const signal of ["SIGINT", "SIGTERM", "SIGBREAK"] as const) process.on(signal, () => shutdown(0));
if (process.argv.includes("--stop-when-stdin-closes")) {
  process.stdin.on("end", () => shutdown(0));
  process.stdin.on("error", () => shutdown(0));
  process.stdin.resume();
}

try {
  const result = await core.start();
  if (result === "already-running") {
    await say({ core: "already-running", endpoint: core.endpoint });
    process.exit(0);
  }
  await say({ core: "ready", endpoint: core.endpoint, pid: process.pid, overlayPort: core.overlayAddress()?.port ?? null });
} catch (err) {
  process.stderr.write(`Core failed to start: ${err instanceof Error ? err.message : String(err)}\n`);
  core.logger.error("Core failed to start", { error: err });
  await core.stop().catch(() => undefined);
  process.exit(1);
}
