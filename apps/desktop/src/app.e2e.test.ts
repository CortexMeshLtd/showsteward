/**
 * Smoke test of the split shell, end to end, with the built app: the window process starts the
 * Core, its (hidden) Dashboard and Studio windows come up, close, and the window process exits by itself while the
 * Core keeps running. Needs `pnpm build` and the tray helper's release build
 * (`cargo build --release` in apps/tray-helper), which on Windows also starts the Core.
 *
 * Uses the development-only switches in src/main.ts: the window is never shown on screen.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ipcEndpoint, ipcKeyFile } from "@showsteward/core/ipc-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { connectCore } from "./core-launch/connect.js";
import { readCoreHint } from "./core-launch/ensure-core.js";
import { stopTestTree, testRunArgs } from "./core-launch/run-mark.test.js";
import { faultFailure, readFaultFile } from "./window/fault-file.js";

const appDir = fileURLToPath(new URL("..", import.meta.url));
const electronPath = createRequire(import.meta.url)("electron") as string;
const trayHelper = join(
  appDir,
  "..",
  "tray-helper",
  "target",
  "release",
  process.platform === "win32" ? "showsteward-tray-helper.exe" : "showsteward-tray-helper",
);
/** How long the window stays open once ready. */
const CLOSE_AFTER_MS = 1_500;
/** The window process must be gone this soon after closing its window (the Core's exit guard would take 5 s). */
const EXIT_WITHIN_MS = 3_000;

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

function exited(child: ChildProcess): Promise<number | null> {
  return child.exitCode !== null ? Promise.resolve(child.exitCode) : new Promise((resolve) => child.once("exit", (code) => resolve(code)));
}

describe("app shell", () => {
  it("starts the Core from the window process, which exits when its windows close while the Core runs on", async () => {
    expect(existsSync(join(appDir, "dist", "main.js")), "run pnpm build first").toBe(true);
    expect(existsSync(trayHelper), "build the tray helper first (cargo build --release)").toBe(true);

    const dataRoot = await mkdtemp(join(tmpdir(), "showsteward-e2e-"));
    cleanup.push(() => rm(dataRoot, { recursive: true, force: true, maxRetries: 5 }));
    const endpoint = ipcEndpoint({ dataRoot });

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      SHOWSTEWARD_DATA_DIR: dataRoot,
      SHOWSTEWARD_CONNECTION_DIR: join(dataRoot, "connection"),
      SHOWSTEWARD_SECRET_STORE: "memory",
      SHOWSTEWARD_TWITCH_CLIENT_ID: "none",
      SHOWSTEWARD_SETUP: "off",
      SHOWSTEWARD_OBS: "off",
      // Never the mixer's real engine, which opens the microphone.
      SHOWSTEWARD_MIXER_ENGINE: "off",
      SHOWSTEWARD_FIREBOT_URL: "off",
      SHOWSTEWARD_OVERLAY_PORT: "0",
      SHOWSTEWARD_HIDDEN_WINDOW: "1",
      SHOWSTEWARD_TEST_CLOSE_AFTER_MS: String(CLOSE_AFTER_MS),
      // The Studio opens too, as the dashboard's "Animation Studio" opens it: hidden as well.
      SHOWSTEWARD_TEST_OPEN: "#animations",
      // An error nobody caught in the window process goes here, not into a box (window/faults.ts).
      SHOWSTEWARD_TEST_FAULTS: join(dataRoot, "window-faults.jsonl"),
    };
    delete env.ELECTRON_RUN_AS_NODE; // must start as Electron, not as Node
    let stderr = "";
    const ui = spawn(electronPath, [appDir, ...testRunArgs()], { env, stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    ui.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    const uiExit = exited(ui);
    cleanup.push(() => ui.exitCode === null && stopTestTree(ui.pid));

    // The Core comes up and the window reports itself open once it is ready to show.
    const client = await vi.waitFor(
      async () => {
        const found = await connectCore(endpoint, ipcKeyFile(dataRoot), 2_000);
        if (!found) throw new Error(`no Core yet; window process stderr: ${stderr}`);
        return found;
      },
      { timeout: 30_000, interval: 250 },
    );
    cleanup.push(() => client.close());
    const hint = await vi.waitFor(
      async () => {
        // The Core answers before it has written its hint file: wait for the file too.
        const found = await readCoreHint(join(dataRoot, "core.json"));
        if (!found) throw new Error("no core.json yet");
        return found;
      },
      { timeout: 10_000, interval: 100 },
    );
    cleanup.push(() => alive(hint.pid) && stopTestTree(hint.pid)); // only if the test failed before quitting it
    await vi.waitFor(async () => expect((await client.request("app.getStatus", {})).windowsOpen).toEqual({ dashboard: true, studio: true }), {
      timeout: 30_000,
      interval: 100,
    });
    const readyAt = Date.now();

    // The window closes; the process exits by itself (code 0: not ended by the Core's guard).
    const code = await Promise.race([uiExit, new Promise((resolve) => setTimeout(() => resolve("still running"), CLOSE_AFTER_MS + EXIT_WITHIN_MS + 2_000))]);
    expect(code, stderr).toBe(0);
    expect(Date.now() - readyAt).toBeLessThan(CLOSE_AFTER_MS + EXIT_WITHIN_MS);
    expect(faultFailure(readFaultFile(join(dataRoot, "window-faults.jsonl")).faults)?.message).toBeUndefined();

    // The Core runs on and answers.
    expect(alive(hint.pid)).toBe(true);
    await expect(client.request("app.ping", {})).resolves.toMatchObject({ time: expect.any(Number) as unknown });
    expect((await client.request("app.getStatus", {})).windowsOpen).toEqual({ dashboard: false, studio: false });

    // Quit from the tray's point of view: the Core exits and removes its core.json.
    expect(await client.request("app.quit", {})).toBeNull();
    await vi.waitFor(() => expect(alive(hint.pid)).toBe(false), { timeout: 10_000 });
    await expect(readFile(join(dataRoot, "core.json"), "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });
});
