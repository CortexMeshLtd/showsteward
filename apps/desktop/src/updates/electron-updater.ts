/**
 * The UpdaterPort over electron-updater. Window process only: electron-updater needs Electron's
 * `app`, which the Core (plain Node) does not have.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import electronUpdater from "electron-updater";
import type { UpdaterPort } from "./controller.js";
import { checkInstaller, InstallerRefused } from "./installer-version.js";

export interface ElectronUpdaterOptions {
  /**
   * Run from source: where to write the feed description when SHOWSTEWARD_UPDATE_URL gives a feed (policy.ts).
   * electron-updater reads its settings (including its download folder's name) from such a file
   * even when given a feed, so an override needs one of its own.
   */
  overrideConfigFile: string;
  log(message: string, error?: unknown): void;
}

/** How long the installer has to take over after quitAndInstall before the attempt counts as failed. */
const HAND_OVER_MS = 30_000;

export function createElectronUpdater(options: ElectronUpdaterOptions): UpdaterPort {
  const updater = electronUpdater.autoUpdater;
  // Nothing happens behind the flow's back: it downloads by itself, and installs only on request,
  // after stopping the Core (never on quit, when the Core would still be running).
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  // Full installers only (no web installer), as electron-builder builds them for ShowSteward.
  updater.disableWebInstaller = true;
  updater.logger = {
    info: () => undefined,
    warn: (message: unknown) => options.log(`updater: ${String(message)}`),
    error: (message: unknown) => options.log(`updater: ${String(message)}`),
  };
  // electron-updater also emits every failure as an "error" event; unheard, it would throw.
  updater.on("error", () => undefined);
  let downloaded: string[] = [];
  /** The version the feed promised at the last check. */
  let promised = "";

  return {
    configure({ url, channel, allowPrerelease }) {
      if (url) {
        mkdirSync(path.dirname(options.overrideConfigFile), { recursive: true });
        // JSON strings are valid YAML; the address was checked in policy.ts.
        writeFileSync(options.overrideConfigFile, `provider: generic\nurl: ${JSON.stringify(url)}\nupdaterCacheDirName: showsteward-updater\n`);
        updater.updateConfigPath = options.overrideConfigFile;
        updater.forceDevUpdateConfig = true;
      }
      updater.channel = channel;
      updater.allowPrerelease = allowPrerelease;
      // Setting a channel turns downgrades on. Moving from beta back to stable waits for the next
      // stable release instead of going back to an older version (settings only move forward).
      updater.allowDowngrade = false;
    },

    async check() {
      const result = await updater.checkForUpdates();
      if (!result) throw new Error("the updater is not active in this copy");
      promised = result.updateInfo.version;
      return { available: result.isUpdateAvailable, version: promised };
    },

    async download(onProgress, signal) {
      const listener = (progress: { percent: number }): void => onProgress(progress.percent);
      // X-09 Pause: electron-updater stops a download through its cancellation token.
      const token = new electronUpdater.CancellationToken();
      const cancel = (): void => token.cancel();
      signal?.addEventListener("abort", cancel, { once: true });
      updater.on("download-progress", listener);
      try {
        downloaded = await updater.downloadUpdate(token);
      } catch (err) {
        if ((err as { code?: unknown }).code === "ERR_UPDATER_INVALID_SIGNATURE") throw new InstallerRefused("the update isn't signed by us", { cause: err });
        throw err;
      } finally {
        updater.off("download-progress", listener);
        signal?.removeEventListener("abort", cancel);
      }
      await checkInstaller(downloaded[0] ?? "", promised, (version) => (updater.currentVersion as { compare(other: string): number }).compare(version) < 0);
    },

    async install(options = { restart: true }) {
      // Gone, or held by a virus checker: electron-updater would close ShowSteward and install nothing.
      for (const file of downloaded) await (await open(file, "r")).close();
      await new Promise<void>((_resolve, reject) => {
        updater.once("error", reject);
        setTimeout(() => reject(new Error("the installer did not take over")), HAND_OVER_MS).unref();
        try {
          // Silent (no installer pages), and start ShowSteward again when done, unless it was quitting.
          updater.quitAndInstall(true, options.restart);
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    },
  };
}
