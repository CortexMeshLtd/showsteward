import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDiagnostics } from "./index.js";
import { WINDOW_LOG_FILES } from "./log-files-entry.js";

const clock = { now: () => new Date("2026-12-17T12:00:00.000Z") };
const app = { version: "0.0.0-test" };
const systemInfo = () => ({ platform: "test" });

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-diagnostics-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("log files", () => {
  it("writes redacted JSON lines to the log file, and a saved bundle reads them back", async () => {
    const logDir = path.join(dir, "logs"); // does not exist yet
    const diagnostics = createDiagnostics({ logDir, clock, app, systemInfo });
    diagnostics.logger.child("obs").info("Connected", { password: "fake-obs-password" });
    diagnostics.logger.warn("Slow frame");
    await diagnostics.close();

    const text = await readFile(path.join(logDir, "showsteward.log"), "utf8");
    const entries = text
      .trimEnd()
      .split("\n")
      .map((l) => JSON.parse(l) as { scope: string; message: string; fields?: object });
    expect(entries).toMatchObject([
      { scope: "core.obs", message: "Connected", fields: { password: "[redacted:secret]" } },
      { scope: "core", message: "Slow frame" },
    ]);
    expect(text).not.toContain("fake-obs-password");

    const bundle = await diagnostics.createSupportBundle({ settingsSnapshot: { theme: "dark" } });
    expect(bundle.path).toBe(path.join(logDir, bundle.fileName));
    const saved = JSON.parse(await readFile(bundle.path!, "utf8")) as { manifest: { logSource: string }; logs: unknown[] };
    expect(saved.manifest.logSource).toBe("files");
    expect(saved.logs).toHaveLength(2);
  });

  it("a bundle holds both of the window process's log files, oldest first, redacted again as the Core's log is", async () => {
    const logDir = path.join(dir, "logs");
    await mkdir(logDir, { recursive: true });
    const line = (message: string, stack: string): string =>
      JSON.stringify({ time: "2026-12-17T11:00:00.000Z", level: "error", scope: "window", message, fields: { error: { name: "TypeError", message, stack } } });
    // As window/faults.ts leaves them (WINDOW_LOG_FILES): window.1.log is the older file. An older version may not have redacted.
    await writeFile(path.join(logDir, "window.1.log"), `${line("first", "TypeError: first\n    at C:\\Users\\jamie\\app.js:1:1")}\n`);
    await writeFile(
      path.join(logDir, "window.log"),
      `${line("second for streamer@example.com", "TypeError: second ?access_token=abc123def456ghi789")}\n{"half a li`,
    );
    const diagnostics = createDiagnostics({ logDir, clock, app, systemInfo });
    const bundle = await diagnostics.createSupportBundle({ save: false });
    await diagnostics.close();
    const saved = JSON.parse(bundle.content) as { windowLogs: { message?: string; unparsed?: string; fields?: { error: { stack: string } } }[] };
    expect(saved.windowLogs.map((e) => e.message ?? e.unparsed)).toEqual(["first", "second for [redacted:email]", `{"half a li`]);
    expect(saved.windowLogs[0]!.fields!.error.stack).toBe("TypeError: first\n    at C:\\Users\\<user>\\app.js:1:1");
    expect(bundle.content).not.toContain("abc123def456ghi789");
    expect(bundle.content).not.toContain("jamie");
    expect(bundle.manifest.contents.find((c) => c.section === "window-logs")).toMatchObject({ count: 3 });
    expect(WINDOW_LOG_FILES).toEqual({ baseName: "window", maxFileBytes: 512 * 1024, maxFiles: 2 });
  });

  it("rotates at the size limit and keeps no more than the file cap", async () => {
    const maxFileBytes = 2_000;
    const diagnostics = createDiagnostics({ logDir: dir, clock, app, systemInfo, rotation: { maxFileBytes, maxFiles: 3 } });
    for (let n = 0; n < 150; n++) diagnostics.logger.info(`entry ${n}`, { padding: "x".repeat(40) });
    await diagnostics.close();

    const files = (await readdir(dir)).sort();
    expect(files).toEqual(["showsteward.1.log", "showsteward.2.log", "showsteward.log"]);
    for (const f of files) expect((await stat(path.join(dir, f))).size).toBeLessThanOrEqual(maxFileBytes);
    const current = (await readFile(path.join(dir, "showsteward.log"), "utf8")).trimEnd().split("\n");
    expect((JSON.parse(current.at(-1)!) as { message: string }).message).toBe("entry 149");
  });

  it("degrades to memory without throwing when the folder can't be written", async () => {
    const blocker = path.join(dir, "not-a-folder");
    await writeFile(blocker, "a file where the log folder should be");
    const diagnostics = createDiagnostics({ logDir: path.join(blocker, "logs"), clock, app, systemInfo });

    expect(() => diagnostics.logger.error("still logged")).not.toThrow();
    await expect(diagnostics.flush()).resolves.toBeUndefined();

    expect(diagnostics.health().find((h) => h.name === "logs")?.state).toBe("degraded");
    expect(diagnostics.recent().map((e) => e.message)).toContain("still logged");
    const bundle = await diagnostics.createSupportBundle();
    expect(bundle.path).toBeNull();
    expect(bundle.saveError).toMatch(/Couldn't save the support bundle/);
    expect(bundle.content).toContain("still logged"); // the text is still there to show or copy
    await diagnostics.close();
  });
});
