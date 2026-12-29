/**
 * Smoke test of the split shell, end to end, with the built app: the window process starts the
 * Core, its (hidden) Dashboard and Studio windows come up, close, and the window process exits by itself while the
 * Core keeps running. Needs `pnpm build` and the tray helper's release build
 * (`cargo build --release` in apps/tray-helper), which on Windows also starts the Core.
 *
 * Uses the development-only switches in src/main.ts: the window is never shown on screen.
 */
import { spawn } from "node:child_process";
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
import { alive, Control, controlPath, ended, gone } from "./test-control-client.test.js";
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

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

describe("app shell", () => {
  it("starts the Core from the window process, which exits when its windows close while the Core runs on", async () => {
    expect(existsSync(join(appDir, "dist", "main.js")), "run pnpm build first").toBe(true);
    expect(existsSync(trayHelper), "build the tray helper first (cargo build --release)").toBe(true);

    const dataRoot = await mkdtemp(join(tmpdir(), "showsteward-e2e-"));
    cleanup.push(() => rm(dataRoot, { recursive: true, force: true, maxRetries: 5 }));
    const endpoint = ipcEndpoint({ dataRoot });
    const control = new Control(controlPath(dataRoot));
    await control.listen();
    cleanup.push(() => control.close());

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
      SHOWSTEWARD_TEST_CONTROL: control.path,
      // The Studio opens too, on a page the dashboard asks for: hidden as well.
      SHOWSTEWARD_TEST_OPEN: "#overlay-themes/animations",
      // An error nobody caught in the window process goes here, not into a box (window/faults.ts).
      SHOWSTEWARD_TEST_FAULTS: join(dataRoot, "window-faults.jsonl"),
    };
    delete env.ELECTRON_RUN_AS_NODE; // must start as Electron, not as Node
    let stderr = "";
    const ui = spawn(electronPath, [appDir, ...testRunArgs()], { env, stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    ui.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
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

    // The windows close; the process exits by itself: the code is 0, and one ended by the Core's guard has another.
    await vi.waitFor(() => expect(control.ready).toBe(true), { timeout: 10_000 });
    await control.send({ op: "close" });
    await ended(ui, 0, () => stderr);
    expect(faultFailure(readFaultFile(join(dataRoot, "window-faults.jsonl")).faults)?.message).toBeUndefined();

    // The Core runs on and answers.
    expect(alive(hint.pid)).toBe(true);
    await expect(client.request("app.ping", {})).resolves.toMatchObject({ time: expect.any(Number) as unknown });
    expect((await client.request("app.getStatus", {})).windowsOpen).toEqual({ dashboard: false, studio: false });

    // Quit from the tray's point of view: the Core exits and removes its core.json.
    expect(await client.request("app.quit", {})).toBeNull();
    await gone(hint.pid, "the Core");
    await expect(readFile(join(dataRoot, "core.json"), "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });
});
