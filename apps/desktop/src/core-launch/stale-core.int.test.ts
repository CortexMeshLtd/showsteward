import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { alive, cleanup, cleanUp, hintFor, READING_MS, readsTheSource, start } from "./launch-support.test.js";
import { stopTestTree } from "./run-mark.test.js";
import { BUILD_FILE, readBuildRecord } from "./stale-core.js";

beforeAll(readsTheSource, READING_MS);
afterEach(cleanUp);

describe("a Core built from other code", () => {
  it("is asked to quit and replaced once it has exited and freed its endpoint; a current one is kept", { timeout: 180_000 }, async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "showsteward-stale-"));
    cleanup.push(() => rm(dataRoot, { recursive: true, force: true, maxRetries: 5 }));

    const old = await start(dataRoot, "build-a");
    cleanup.push(() => old.connection.close());
    expect(old.how).toBe("started");
    const oldPid = (await hintFor(dataRoot, old.endpoint)).pid;
    cleanup.push(() => alive(oldPid) && stopTestTree(oldPid));
    expect(await readBuildRecord(join(dataRoot, BUILD_FILE))).toEqual({ pid: oldPid, build: "build-a" });

    // Same code: the running Core is used as it is.
    const same = await start(dataRoot, "build-a");
    same.connection.close();
    expect(same.how).toBe("found");
    expect(alive(oldPid)).toBe(true);

    // Rebuilt: the old Core quits (the window it served hears app.stopping), a new one takes over.
    const stopping = new Promise((resolve) => old.connection.subscribe("app.stopping", resolve));
    // Looked at when the new Core is about to start, which is when the old one must have gone: once the new one is up,
    // seconds and many new processes later, Windows can have given the old number to another program (STALE-CORE-PID).
    let oldAtLaunch: boolean | null = null;
    const fresh = await start(dataRoot, "build-b", () => (oldAtLaunch = alive(oldPid)));
    cleanup.push(() => fresh.connection.close());
    expect(fresh.how).toBe("restarted");
    await expect(stopping).resolves.toEqual({});
    expect(oldAtLaunch).toBe(false);
    const newPid = (await hintFor(dataRoot, fresh.endpoint)).pid;
    cleanup.push(() => alive(newPid) && stopTestTree(newPid));
    expect(newPid).not.toBe(oldPid);
    expect(await readBuildRecord(join(dataRoot, BUILD_FILE))).toEqual({ pid: newPid, build: "build-b" });
    expect((await fresh.connection.request("app.getStatus", {})).versions.app).toBe("1.8.0-test");

    await fresh.connection.request("app.quit", {});
    await vi.waitFor(() => expect(alive(newPid)).toBe(false), { timeout: 10_000 });
  });
});
