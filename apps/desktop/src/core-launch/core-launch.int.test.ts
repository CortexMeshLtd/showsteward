import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { alive, cleanup, cleanUp, hintFor, start } from "./launch-support.test.js";
import { stopTestTree } from "./run-mark.test.js";

afterEach(cleanUp);

describe("Core launcher", () => {
  it("starts a detached Core from the Electron program in Node mode, finds it again, and app.quit ends it", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "showsteward-launch-"));
    cleanup.push(() => rm(dataRoot, { recursive: true, force: true, maxRetries: 5 }));

    // It ran out of time once, on 2026-12-29, without saying where: a failure tells how far it got, and what the Core wrote.
    let doing = "starting the Core";
    cleanup.push(async () => {
      if (doing === "") return;
      const log = await readFile(join(dataRoot, "logs", "showsteward.log"), "utf8").catch(() => "(no log)");
      console.error(`It stopped while ${doing}. The end of the Core's log:\n${log.trimEnd().split("\n").slice(-30).join("\n")}`);
    });

    const first = await start(dataRoot);
    doing = "asking the Core how it is";
    cleanup.push(() => first.connection.close());
    expect(first.how).toBe("started");
    // The Core writes core.json just after it starts listening, so it may be a moment behind.
    const corePid = (await hintFor(dataRoot, first.endpoint)).pid;
    cleanup.push(() => alive(corePid) && stopTestTree(corePid)); // only if the test failed before quitting it

    const status = await first.connection.request("app.getStatus", {});
    expect(status.versions).toEqual({ app: "1.8.0-test", node: expect.any(String) as unknown });
    expect(status.overlay?.port).toBeGreaterThan(0);
    expect(status.windowsOpen).toEqual({ dashboard: false, studio: false });

    // The window process reports its window; it counts while that process (here, this one) lives.
    await first.connection.request("app.reportWindows", { pid: process.pid, dashboard: true, studio: false });
    expect((await first.connection.request("app.getStatus", {})).windowsOpen).toEqual({ dashboard: true, studio: false });

    // A second launch (another window process, or --background) finds the same Core: no second one.
    doing = "finding the Core again";
    const second = await start(dataRoot);
    cleanup.push(() => second.connection.close());
    expect(second.how).toBe("found");

    // Quit: windows hear app.stopping, the Core exits and removes its core.json.
    const stopping = new Promise((resolve) => second.connection.subscribe("app.stopping", resolve));
    // Health's snapshot comes back on the same connection after the subscription above was taken.
    doing = "waiting for the first health snapshot";
    await new Promise((resolve) => second.connection.subscribe("diagnostics.health", resolve));
    doing = "waiting for the Core to end";
    expect(await first.connection.request("app.quit", {})).toBeNull();
    await expect(stopping).resolves.toEqual({});
    await vi.waitFor(() => expect(alive(corePid)).toBe(false), { timeout: 10_000 });
    await expect(readFile(join(dataRoot, "core.json"), "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    doing = "";
  });
});
