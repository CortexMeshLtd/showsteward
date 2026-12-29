import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ipcEndpoint } from "@showsteward/core/ipc-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CoreClient } from "./connect.js";
import type { CoreHint } from "./ensure-core.js";
import { BUILD_FILE, coreCodeDirs, fingerprintCode, judgeCore, readBuildRecord, recordedBuild, staleCoreSteps } from "./stale-core.js";

describe("is the running Core the one this window would start?", () => {
  const dev = { packaged: false, appVersion: "0.0.0", build: "aaaa" };
  const packaged = { packaged: true, appVersion: "1.2.0", build: null };

  it("development: the code fingerprint decides; an unknown build counts as stale", () => {
    expect(judgeCore(dev, { appVersion: "0.0.0", build: "aaaa" })).toEqual({ stale: false });
    expect(judgeCore(dev, { appVersion: "0.0.0", build: "bbbb" })).toEqual({ stale: true, reason: "it was built from other code" });
    expect(judgeCore(dev, { appVersion: "0.0.0", build: null })).toMatchObject({ stale: true });
    // No fingerprint of our own (no built code found): never replace a Core on a guess.
    expect(judgeCore({ ...dev, build: null }, { appVersion: "0.0.0", build: null })).toEqual({ stale: false });
  });

  it("packaged: only another version is stale, so opening the window never restarts a live Core otherwise", () => {
    expect(judgeCore(packaged, { appVersion: "1.2.0", build: null })).toEqual({ stale: false });
    expect(judgeCore(packaged, { appVersion: null, build: null })).toEqual({ stale: false });
    expect(judgeCore(packaged, { appVersion: "1.1.0", build: null })).toEqual({ stale: true, reason: "it is version 1.1.0 and this window is version 1.2.0" });
  });

  it("trusts the build record only for the Core that is running now", () => {
    const alive = (pid: number) => pid === 10;
    expect(recordedBuild({ pid: 10, build: "aaaa" }, { pid: 10, endpoint: "e" }, alive)).toBe("aaaa");
    expect(recordedBuild({ pid: 10, build: "aaaa" }, null, alive)).toBe("aaaa"); // core.json not written yet
    expect(recordedBuild({ pid: 10, build: "aaaa" }, { pid: 11, endpoint: "e" }, alive)).toBeNull(); // another Core since
    expect(recordedBuild({ pid: 12, build: "aaaa" }, null, alive)).toBeNull(); // that Core has gone
    expect(recordedBuild(null, { pid: 10, endpoint: "e" }, alive)).toBeNull();
  });

  it("records the build only for the Core that is running, and looks twice at a just-started Core with no record yet", async () => {
    const root = await mkdtemp(join(tmpdir(), "showsteward-record-"));
    try {
      const alive = new Set([10, 11]);
      const steps = staleCoreSteps({
        dataRoot: root,
        packaged: false,
        appVersion: "0.0.0",
        build: () => Promise.resolve("aaaa"),
        // Pid 11 leaves once it has been looked at.
        isAlive: (pid) => (pid === 11 ? alive.delete(pid) : alive.has(pid)),
        recheckMs: 3_000,
        recordWaitMs: 5_000,
        pollMs: 5,
      });
      const record = () => readBuildRecord(join(root, BUILD_FILE));
      await writeFile(join(root, "core.json"), JSON.stringify({ pid: 10, endpoint: "e" }));

      // Two windows launched at once: pid 11 lost, answered "ready" for a moment, and leaves.
      await steps.recordLaunch({ kind: "ready", endpoint: "e", pid: 11 });
      expect(await record()).toBeNull();
      expect(alive.has(11)).toBe(false);

      // A window examining the running Core before its starter has written the record waits once.
      const status = { versions: { app: "0.0.0" }, uptimeSeconds: 1 };
      const client = { request: () => Promise.resolve(status) } as unknown as Parameters<typeof steps.examine>[0];
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const verdict = steps.examine(client, { pid: 10, endpoint: "e" });
      // It has looked, found none, and waits to look again.
      while (vi.getTimerCount() === 0) await new Promise((resolve) => setImmediate(resolve));
      await steps.recordLaunch({ kind: "ready", endpoint: "e", pid: 10 });
      expect(await record()).toEqual({ pid: 10, build: "aaaa" });
      await vi.advanceTimersByTimeAsync(3_000);
      expect(await verdict).toEqual({ stale: false });
    } finally {
      vi.useRealTimers();
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("stopping the Core before another is started", () => {
  /** An endpoint nothing listens on: the old Core has freed it, as it does before it has closed its files. */
  const endpoint = ipcEndpoint({ dataRoot: join(tmpdir(), "showsteward-no-core-here") });

  /** Stops a Core that says it is process 10, which goes once it has been looked at a few times after being asked to quit. */
  async function stopped(hint: CoreHint | null, beat: () => Promise<{ pid: number; started: boolean }>) {
    let asked = false;
    let looks = 0;
    const alive = (pid: number) => pid === 11 || (pid === 10 && !(asked && ++looks > 3));
    const connection = {
      request: (method: string) => {
        if (method === "app.heartbeat") return beat();
        asked = true;
        return Promise.resolve({});
      },
      close: () => undefined,
    } as unknown as CoreClient;
    const steps = staleCoreSteps({ dataRoot: tmpdir(), packaged: true, appVersion: "1.0.0", build: () => Promise.resolve(null), isAlive: alive });
    await steps.stop({ connection, hint, endpoint });
    return alive(10);
  }
  const says = () => Promise.resolve({ pid: 10, started: true });

  it("waits for the process the Core says it is, with core.json missing or about another one", async () => {
    expect(await stopped(null, says)).toBe(false);
    expect(await stopped({ pid: 11, endpoint }, says)).toBe(false);
  });

  it("goes by core.json when the Core does not say", async () => {
    expect(await stopped({ pid: 10, endpoint }, () => Promise.reject(new Error("no such method")))).toBe(false);
  });
});

describe("Core code fingerprint", () => {
  const cleanup: string[] = [];
  afterEach(async () => {
    for (const dir of cleanup.splice(0)) await rm(dir, { recursive: true, force: true });
  });

  it("covers the Core package and its linked workspace packages, changes with the code and with nothing else", async () => {
    // Its real name: Windows may give the short one (RUNNER~1), and a Mac's is behind a link.
    const root = await realpath(await mkdtemp(join(tmpdir(), "showsteward-fingerprint-")));
    cleanup.push(root);
    const core = join(root, "packages", "core");
    const protocol = join(root, "packages", "protocol");
    await mkdir(join(core, "dist", "app"), { recursive: true });
    await mkdir(join(protocol, "dist"), { recursive: true });
    await mkdir(join(core, "node_modules", "@showsteward"), { recursive: true });
    await symlink(protocol, join(core, "node_modules", "@showsteward", "protocol"), "junction"); // as pnpm links it
    await writeFile(join(core, "package.json"), "{}");
    await writeFile(join(protocol, "package.json"), "{}");
    await writeFile(join(core, "dist", "app", "main.js"), "start();");
    await writeFile(join(protocol, "dist", "index.js"), "export const methods = ['a'];");

    const dirs = await coreCodeDirs(join(core, "dist", "app", "main.js"));
    expect(dirs).toEqual([join(core, "dist"), join(protocol, "dist")]);
    const first = await fingerprintCode(dirs);
    expect(first).toMatch(/^[0-9a-f]{16}$/);

    // Rebuilt with the same output, plus files the Core never runs: the same fingerprint.
    await writeFile(join(core, "dist", "app", "main.js"), "start();");
    await writeFile(join(core, "dist", "app", "main.js.map"), "{}");
    await writeFile(join(core, "dist", "app", "main.d.ts"), "export {};");
    await writeFile(join(core, "dist", "app", "main.unit.test.js"), "test();");
    expect(await fingerprintCode(dirs)).toBe(first);

    // A method added on the protocol side only: a different fingerprint.
    await writeFile(join(protocol, "dist", "index.js"), "export const methods = ['a', 'alerts.test'];");
    expect(await fingerprintCode(dirs)).not.toBe(first);

    expect(await fingerprintCode([join(root, "missing")])).toBeNull();
  });
});
