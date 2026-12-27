/**
 * Is the running Core the one this window would start? If not, replace it. Electron-free.
 *
 * The Core outlives the window on purpose, so a window can meet a Core started from other code:
 * in development after a rebuild, in a packaged app after an update the old Core survived. Such a
 * window fails on every method the old Core lacks.
 *
 * The rule:
 *   Packaged: the app version decides. An update always changes it, so a Core is restarted only
 *     when the code really changed; opening the window never restarts a live streamer's Core
 *     otherwise. (The updater stops the Core before it installs, so normally there is no old Core.)
 *   Development: the version is always 0.0.0, and methods were added with no protocol bump, so a
 *     fingerprint of the Core's code decides: a hash of the JavaScript it runs (its package's dist
 *     and its workspace dependencies'). The window that starts a Core writes it to core-build.json
 *     with the Core's pid, once the Core names that pid in core.json. A Core with no record (looked
 *     at twice if it has only just started), or another fingerprint, is replaced.
 *   Both: a Core that speaks another protocol version is replaced.
 *
 * Replacing: app.quit over IPC (the graceful path), then wait until the Core's process has exited
 * (it says its own pid; core.json is asked only when it doesn't) and the endpoint is free. The
 * endpoint alone is not enough: the Core frees it before it has closed its files. Nothing is ever
 * killed: if it does not go, the user is told what to do (see ensure-core.ts).
 */
import { createHash } from "node:crypto";
import { readdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { stopCoreAndWait } from "../updates/stop-core.js";
import { ipcKeyFile } from "@showsteward/core/ipc-client";
import { listening, pidOf, requestQuitInVersion, type CoreClient } from "./connect.js";
import { readCoreHint, type CoreHint, type CoreLaunchResult, type CoreVerdict, type EnsureCoreDeps } from "./ensure-core.js";
import { pidAlive } from "./launch-core.js";

/** In the data root, beside core.json. Written by the window process that started the Core. */
export const BUILD_FILE = "core-build.json";
/** The Core's own ready file (packages/core READY_FILE): names its pid once it has started. */
const READY_FILE = "core.json";
/**
 * A Core up for less than this may not have its build record yet: the window that started it
 * writes the record once the Core has written core.json.
 */
const JUST_STARTED_SECONDS = 15;

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export interface BuildRecord {
  pid: number;
  build: string;
}

export interface ExpectedCore {
  packaged: boolean;
  /** This window's app version. */
  appVersion: string;
  /** Development: the fingerprint of the Core code this window starts; null if it could not be made. */
  build: string | null;
}

export interface RunningCore {
  /** null when the Core did not say. */
  appVersion: string | null;
  /** From core-build.json, when that record is about this Core. */
  build: string | null;
}

export function judgeCore(expected: ExpectedCore, running: RunningCore): CoreVerdict {
  if (running.appVersion !== null && running.appVersion !== expected.appVersion) {
    return { stale: true, reason: `it is version ${running.appVersion} and this window is version ${expected.appVersion}` };
  }
  // Packaged builds go by version alone; without a fingerprint of our own there is nothing to compare.
  if (expected.packaged || expected.build === null) return { stale: false };
  if (running.build === null) return { stale: true, reason: "its build is not known" };
  if (running.build !== expected.build) return { stale: true, reason: "it was built from other code" };
  return { stale: false };
}

/**
 * The record's fingerprint if it is about the Core that answered: its pid is alive and, when
 * core.json is there, is the pid core.json names (otherwise another Core has started since).
 */
export function recordedBuild(record: BuildRecord | null, hint: CoreHint | null, isAlive: (pid: number) => boolean): string | null {
  if (!record || !isAlive(record.pid)) return null;
  if (hint && hint.pid !== record.pid) return null;
  return record.build;
}

export async function readBuildRecord(file: string): Promise<BuildRecord | null> {
  try {
    const data = JSON.parse(await readFile(file, "utf8")) as Partial<BuildRecord> | null;
    if (!Number.isInteger(data?.pid) || typeof data?.build !== "string") return null;
    return { pid: data.pid!, build: data.build };
  } catch {
    return null;
  }
}

export async function writeBuildRecord(file: string, record: BuildRecord): Promise<void> {
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(record)}\n`);
  await rename(temp, file);
}

/**
 * The folders holding the Core's code: the top folder of its package the entry is in (dist), and
 * the same folder of each workspace package linked into its node_modules/@showsteward.
 */
export async function coreCodeDirs(entry: string): Promise<string[]> {
  let root = path.dirname(entry);
  for (;;) {
    try {
      await readFile(path.join(root, "package.json"));
      break;
    } catch {
      const parent = path.dirname(root);
      if (parent === root) return [path.dirname(entry)];
      root = parent;
    }
  }
  const top = path.relative(root, entry).split(path.sep)[0]!;
  const dirs = [path.join(root, top)];
  const scope = path.join(root, "node_modules", "@showsteward");
  const linked = await readdir(scope).catch(() => [] as string[]);
  for (const name of linked.sort()) dirs.push(path.join(await realpath(path.join(scope, name)), top));
  return dirs;
}

const isCode = (file: string): boolean => /\.[cm]?js$/.test(file) && !/\.test\.[cm]?js$/.test(file);

/**
 * A hash of every JavaScript file in the folders (tests left out), by path and content: the same
 * code gives the same fingerprint however often it is rebuilt. null if there is no code to hash.
 */
export async function fingerprintCode(dirs: readonly string[]): Promise<string | null> {
  const hash = createHash("sha256");
  let count = 0;
  for (const [index, dir] of dirs.entries()) {
    const files = (await readdir(dir, { recursive: true }).catch(() => [] as string[])).filter(isCode).sort();
    const contents = await Promise.all(files.map((file) => readFile(path.join(dir, file))));
    files.forEach((file, i) => {
      hash.update(`${index}:${file.split(path.sep).join("/")}\0`);
      hash.update(contents[i]!);
      hash.update("\0");
    });
    count += files.length;
  }
  return count === 0 ? null : hash.digest("hex").slice(0, 16);
}

export interface RunningCoreTarget {
  /** null: the Core speaks another protocol version. */
  connection: Pick<CoreClient, "request"> | null;
  /** core.json. It may be missing, unreadable, or about another Core. */
  hint: CoreHint | null;
  endpoint: string;
  requestQuit: () => Promise<unknown>;
  isAlive?: (pid: number) => boolean;
  timeoutMs?: number;
}

/**
 * Stops the Core on this endpoint and waits until it has really gone: before another is started, an update replaces its
 * files, or a restore is put in place.
 */
export function stopRunningCore({ connection, hint, endpoint, requestQuit, isAlive = pidAlive, timeoutMs }: RunningCoreTarget): Promise<void> {
  const hinted = hint && hint.endpoint === endpoint && isAlive(hint.pid) ? hint.pid : null;
  return stopCoreAndWait({
    readPid: async () => (connection ? await pidOf(connection) : null) ?? hinted,
    requestQuit,
    isAlive,
    isListening: () => listening(endpoint),
    timeoutMs,
  });
}

export interface StaleCoreOptions {
  dataRoot: string;
  packaged: boolean;
  appVersion: string;
  /** Development: makes the fingerprint of the Core code this window starts. Not called when packaged. */
  build: () => Promise<string | null>;
  isAlive?: (pid: number) => boolean;
  /** How long a stale Core has to go. Default stopCoreAndWait's (15 s). */
  stopTimeoutMs?: number;
  /** A just-started Core with no build record yet is looked at again after this long. Default 3 s. */
  recheckMs?: number;
  /** How long recordLaunch waits for the launched Core to name its pid in core.json. Default 20 s. */
  recordWaitMs?: number;
  /** How often recordLaunch reads core.json while it waits. Default 100 ms. */
  pollMs?: number;
}

export interface StaleCoreSteps {
  examine: NonNullable<EnsureCoreDeps<CoreClient>["examine"]>;
  stop: NonNullable<EnsureCoreDeps<CoreClient>["stop"]>;
  /** Call after launching: records the new Core's fingerprint (development). */
  recordLaunch(launched: CoreLaunchResult): Promise<void>;
}

/** ensureCore's examine and stop steps, and the record to write after a launch. */
export function staleCoreSteps(options: StaleCoreOptions): StaleCoreSteps {
  const isAlive = options.isAlive ?? pidAlive;
  const recordFile = path.join(options.dataRoot, BUILD_FILE);
  const readyFile = path.join(options.dataRoot, READY_FILE);
  // Started at once, so the hashing overlaps finding the Core.
  const build = options.packaged ? Promise.resolve(null) : options.build().catch(() => null);

  return {
    async examine(client, hint) {
      const status = await client.request("app.getStatus", {}, { timeoutMs: 2_000 }).catch(() => null);
      const hintAlive = hint !== null && isAlive(hint.pid);
      const expected: ExpectedCore = { packaged: options.packaged, appVersion: options.appVersion, build: await build };
      const appVersion = status?.versions.app ?? (hintAlive ? (hint.appVersion ?? null) : null);
      const recorded = async (about: CoreHint | null): Promise<string | null> =>
        options.packaged ? null : recordedBuild(await readBuildRecord(recordFile), about, isAlive);
      let running: RunningCore = { appVersion, build: await recorded(hint) };
      // Just started and no record yet: the window that started it may still be writing it. Look once more.
      if (!options.packaged && expected.build !== null && running.build === null && status !== null && status.uptimeSeconds < JUST_STARTED_SECONDS) {
        await delay(options.recheckMs ?? 3_000);
        running = { appVersion, build: await recorded((await readCoreHint(readyFile)) ?? hint) };
      }
      return judgeCore(expected, running);
    },

    async stop({ connection, hint, endpoint }) {
      let requestQuit: () => Promise<unknown>;
      if (connection) {
        requestQuit = () => connection.request("app.quit", {}, { timeoutMs: 2_000 }).finally(() => connection.close());
      } else if (hint?.protocolVersion !== undefined) {
        const version = hint.protocolVersion;
        requestQuit = () => requestQuitInVersion(endpoint, ipcKeyFile(options.dataRoot), version);
      } else {
        throw new Error("it speaks another protocol version and its core.json does not say which");
      }
      try {
        await stopRunningCore({ connection, hint, endpoint, requestQuit, isAlive, timeoutMs: options.stopTimeoutMs });
      } finally {
        connection?.close();
      }
    },

    async recordLaunch(launched) {
      const fingerprint = await build;
      if (launched.kind !== "ready" || fingerprint === null) return;
      // Only for the Core that is really running. A launch that lost a race with another window
      // can report its own pid for a moment before it leaves; the running Core names its pid in
      // core.json once it has started. No match before the launched Core goes, or in time: no record.
      const deadline = Date.now() + (options.recordWaitMs ?? 20_000);
      while ((await readCoreHint(readyFile))?.pid !== launched.pid) {
        if (!isAlive(launched.pid) || Date.now() > deadline) return;
        await delay(options.pollMs ?? 100);
      }
      // A hint, like core.json: without it the next window replaces this Core once more, no worse.
      await writeBuildRecord(recordFile, { pid: launched.pid, build: fingerprint }).catch(() => undefined);
    },
  };
}
