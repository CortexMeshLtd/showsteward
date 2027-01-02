/**
 * What the Core launcher's integration tests share (stale-core.int.test.ts and
 * frozen-core-open.int.test.ts). They are separate files so Vitest runs them side by side: each waits on
 * processes it starts, and together, one after another, they were the longest file of the integration tests.
 */
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ipcEndpoint, ipcKeyFile } from "@showsteward/core/ipc-client";
import { expect, vi } from "vitest";
import { ELECTRON_INSTALL, electronProgram } from "../../../../tools/electron-program.mjs";
import { type CoreClient } from "./connect.js";
import { ensureCore, readCoreHint } from "./ensure-core.js";
import { openOrEndCore } from "./frozen-core.js";
import { coreEnvironment, launchCore } from "./launch-core.js";
import { stopTestTree, testRunArgs } from "./run-mark.test.js";
import { staleCoreSteps } from "./stale-core.js";

export const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
const coreMain = fileURLToPath(new URL("../../../../packages/core/src/app/main.ts", import.meta.url));
const fromSource = ["--conditions=@showsteward/source", "--import", "tsx"];

/**
 * The Electron program, found by its files (lesson 204): loading the electron package would download it in a
 * copy that has none. A worktree uses the main checkout's.
 */
export function electron(): string {
  const found = electronProgram(repoRoot);
  if (found === null) throw new Error(`Electron's program is not in this copy or the main checkout. Put it in with: ${ELECTRON_INSTALL}`);
  return found;
}

/**
 * Reads and translates the Core's source once, before anything is timed. The first time after a change, or after a while, Windows
 * reads more than a thousand loose files for it: 27 seconds at worst, and 5 after that. An installed copy has none of that.
 */
export const readsTheSource = (): Promise<void> =>
  new Promise((resolve, reject) => {
    const core = new URL("../../../../packages/core/src/app/core.ts", import.meta.url).href;
    const args = [...fromSource, "--input-type=module", "-e", `await import(${JSON.stringify(core)}); process.exit(0);`];
    execFile(electron(), args, { cwd: repoRoot, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, windowsHide: true }, (err) =>
      err ? reject(new Error(err.message)) : resolve(),
    );
  });
export const READING_MS = 120_000;

export const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Steps to run after each test, last first; each file runs them in its own afterEach. */
export const cleanup: (() => unknown)[] = [];
export async function cleanUp(): Promise<void> {
  for (const step of cleanup.splice(0).reverse()) await step();
}

/**
 * Finds or starts a Core as the window process does (main.ts, findOrStartCore). `build`: replace a Core not started from
 * this "build", as it does in development. It connects as the window does too, giving a Core that has just started
 * FROZEN_MS to answer: a Core started from source on a busy computer took longer than openCore's 5 seconds.
 * `beforeLaunch` runs the moment it would start a Core of its own.
 */
export function start(dataRoot: string, build?: string, beforeLaunch?: () => void) {
  const endpoint = ipcEndpoint({ dataRoot });
  const stale = build ? staleCoreSteps({ dataRoot, packaged: false, appVersion: "1.8.0-test", build: () => Promise.resolve(build) }) : null;
  const readHint = () => readCoreHint(join(dataRoot, "core.json"));
  return ensureCore<CoreClient>({
    endpoint,
    readHint,
    connect: (endpoint) => openOrEndCore(endpoint, ipcKeyFile(dataRoot), readHint, null),
    examine: stale?.examine,
    stop: stale?.stop,
    launch: async () => {
      beforeLaunch?.();
      const launched = await launchCore({
        execPath: electron(),
        // From source, as the other tests do; the app runs the built dist/app/main.js.
        args: [...fromSource, coreMain, ...testRunArgs()],
        endpoint,
        // Compiling the source as it starts takes about 10 seconds, and more than the app's own 20 on a busy computer.
        timeoutMs: 60_000,
        cwd: repoRoot,
        env: {
          ...coreEnvironment(process.env, { dataRoot, appVersion: "1.8.0-test", windowCommand: { command: "unused", args: [] } }),
          SHOWSTEWARD_SECRET_STORE: "memory",
          SHOWSTEWARD_TWITCH_CLIENT_ID: "none",
          SHOWSTEWARD_OBS: "off",
          // Never the mixer's real engine, which opens the microphone.
          SHOWSTEWARD_MIXER_ENGINE: "off",
          SHOWSTEWARD_OVERLAY_PORT: "0",
          SHOWSTEWARD_CONNECTION_DIR: join(dataRoot, "connection"),
        },
      });
      // Ended after the test if it is still running: one that started but never answered was left running otherwise.
      if (launched.kind === "ready") cleanup.push(() => alive(launched.pid) && stopTestTree(launched.pid));
      await stale?.recordLaunch(launched);
      return launched;
    },
  });
}

/**
 * core.json once the Core has written it (just after it starts listening). Vitest waits 1 second unless told otherwise,
 * which a Core started from source on a busy computer can pass: it then failed, and left its Core running.
 */
const HINT_WAIT = { timeout: 10_000, interval: 50 };
export const hintFor = (dataRoot: string, endpoint: string) =>
  vi.waitFor(async () => {
    const read = await readCoreHint(join(dataRoot, "core.json"));
    expect(read).toMatchObject({ endpoint });
    return read!;
  }, HINT_WAIT);

/**
 * A stand-in Core with the real IPC server. It freezes when pinged, and says so first in a file (`frozen`), so a
 * test waits for that and not for a guess at how long it takes. `starting` ones say they are starting for ever and
 * leave no core.json. Its pid is in `pid` before it answers anything.
 */
export async function standIn(dataRoot: string, starting = false): Promise<() => Promise<string>> {
  const entry = join(dataRoot, "stand-in.mts");
  const source = (file: string): string => JSON.stringify(pathToFileURL(join(repoRoot, file)).href);
  await writeFile(
    entry,
    `import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createIpcServer, ipcKeyFile } from ${source("packages/core/src/ipc/index.ts")};
import { appContract } from ${source("packages/protocol/src/index.ts")};
const { STAND_IN_ENDPOINT: endpoint, STAND_IN_DIR: dir } = process.env;
const handlers = {
  ...Object.fromEntries(appContract.methodNames.map((name) => [name, () => null])),
  "app.heartbeat": () => ({ pid: process.pid, started: ${!starting} }),
  "app.ping": () => { writeFileSync(join(dir, "frozen"), String(process.pid)); for (;;); },
};
await createIpcServer({ contract: appContract, handlers, endpoint, keyFile: ipcKeyFile(dir) }).listen().catch(() => process.exit(0));
writeFileSync(join(dir, "pid"), String(process.pid));
if (${!starting}) writeFileSync(join(dir, "core.json"), JSON.stringify({ pid: process.pid, endpoint }));
`,
  );
  const endpoint = ipcEndpoint({ dataRoot });
  return async () => {
    await launchCore({
      execPath: electron(),
      args: [...fromSource, entry, ...testRunArgs()],
      endpoint,
      cwd: repoRoot,
      env: { ...process.env, STAND_IN_ENDPOINT: endpoint, STAND_IN_DIR: dataRoot },
    });
    return endpoint;
  };
}

/** The stand-in's process, from the file it writes before it answers anything. */
export const pidIn = async (dataRoot: string): Promise<number> => Number(await readFile(join(dataRoot, "pid"), "utf8"));

/** Ends the stand-in after the test, if it is still running (the test failed before it was ended). */
export const endLater = (dataRoot: string): void => void cleanup.push(() => pidIn(dataRoot).then((pid) => alive(pid) && stopTestTree(pid)));

/** Sends the stand-in the request that freezes it, and waits until it has frozen (its `frozen` file says so). */
export async function freeze(client: CoreClient, dataRoot: string): Promise<void> {
  void client.request("app.ping", {}, { timeoutMs: 1_000 }).catch(() => undefined);
  await vi.waitFor(() => readFile(join(dataRoot, "frozen"), "utf8"), { timeout: 20_000, interval: 25 });
}
