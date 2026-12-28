import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { windowEndpoint } from "./second-copy.js";
import { askRunningCopy, readStuckProcess, startWindowAnswer, type SecondCopyAsk, type WindowAnswerHost } from "./second-copy-link.js";

const dirs: string[] = [];
const hosts: WindowAnswerHost[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function place(): { endpoint: string; hintFile: string } {
  const dir = mkdtempSync(path.join(os.tmpdir(), "showsteward-second-copy-"));
  dirs.push(dir);
  const name = path.basename(dir);
  const core = process.platform === "win32" ? `\\\\.\\pipe\\${name}` : path.join(dir, "core.sock");
  return { endpoint: windowEndpoint(core), hintFile: path.join(dir, "window.json") };
}

describe("X-13: the running copy and a second copy (UX-098)", () => {
  it("the running copy answers once it has acted, and says which process it is", async () => {
    const { endpoint, hintFile } = place();
    const heard: SecondCopyAsk[] = [];
    hosts.push(await startWindowAnswer({ endpoint, hintFile, answer: (ask) => heard.push(ask) }));
    expect(await askRunningCopy(endpoint, "hello", 3_000)).toBe(true);
    expect(await askRunningCopy(endpoint, "front", 3_000)).toBe(true);
    expect(heard).toEqual(["hello", "front"]);
    expect(JSON.parse(readFileSync(hintFile, "utf8"))).toEqual({ pid: process.pid, endpoint });
  });

  it("a stuck copy (silent) leaves the ask unanswered until its time is up; once it is back it answers", async () => {
    const { endpoint, hintFile } = place();
    let silent = true;
    const heard: SecondCopyAsk[] = [];
    hosts.push(await startWindowAnswer({ endpoint, hintFile, answer: (ask) => heard.push(ask), silent: () => silent }));
    const started = Date.now();
    expect(await askRunningCopy(endpoint, "hello", 300)).toBe(false);
    expect(Date.now() - started).toBeGreaterThanOrEqual(250);
    expect(heard).toEqual([]);
    silent = false;
    expect(await askRunningCopy(endpoint, "front", 3_000)).toBe(true);
    expect(heard).toEqual(["front"]);
  });

  it("with nothing answering, the ask keeps trying until its time is up, then says no", async () => {
    const { endpoint, hintFile } = place();
    const asking = askRunningCopy(endpoint, "hello", 1_500);
    // The running copy starts listening a moment later (its first moments).
    await new Promise((resolve) => setTimeout(resolve, 400));
    hosts.push(await startWindowAnswer({ endpoint, hintFile, answer: () => undefined }));
    expect(await asking).toBe(true);
    const nobody = place();
    expect(await askRunningCopy(nobody.endpoint, "hello", 300)).toBe(false);
  });

  it("reads the stuck copy's process only for its own channel", async () => {
    const { endpoint, hintFile } = place();
    hosts.push(await startWindowAnswer({ endpoint, hintFile, answer: () => undefined }));
    // This process wrote it, and a copy never ends itself.
    expect(await readStuckProcess(hintFile, endpoint)).toBeNull();
    expect(await readStuckProcess(path.join(path.dirname(hintFile), "missing.json"), endpoint)).toBeNull();
    // Another process's, as the stuck copy left it.
    const pid = process.pid + 1;
    writeFileSync(hintFile, `${JSON.stringify({ pid, endpoint })}\n`);
    expect(await readStuckProcess(hintFile, endpoint)).toBe(pid);
    expect(await readStuckProcess(hintFile, place().endpoint)).toBeNull();
  });
});
