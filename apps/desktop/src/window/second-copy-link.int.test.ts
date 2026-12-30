import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { windowEndpoint } from "./second-copy.js";
import { askRunningCopy, readStuckProcess, startWindowAnswer, type SecondCopyAsk, type WindowAnswerHost } from "./second-copy-link.js";

const dirs: string[] = [];
const hosts: WindowAnswerHost[] = [];
// The time an ask is given is pretended; the sockets are real.
beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => {
  vi.useRealTimers();
  for (const host of hosts.splice(0)) host.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** An ask, and what has become of it so far. */
function asked(endpoint: string, ask: SecondCopyAsk, timeoutMs: number): { ended: boolean | null; answer: Promise<boolean> } {
  const it = { ended: null as boolean | null, answer: askRunningCopy(endpoint, ask, timeoutMs) };
  void it.answer.then((ended) => (it.ended = ended));
  return it;
}
/** Nothing listened, and the ask waits to try again: that timer, and the one for its whole time. */
async function waitsToTryAgain(): Promise<void> {
  while (vi.getTimerCount() < 2) await new Promise((resolve) => setImmediate(resolve));
}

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

  it.skipIf(process.platform === "win32").each([
    ["made by this copy", null, 0o700],
    ["left readable by others, as beta 8 did", 0o755, 0o700],
    ["that others could write in is left for the Core to refuse", 0o777, 0o777],
  ])("the socket's folder, shared with the Core: one %s", async (_what, before, after) => {
    const { hintFile } = place();
    const dir = path.join(path.dirname(hintFile), "run");
    if (before !== null) {
      mkdirSync(dir);
      chmodSync(dir, before);
    }
    hosts.push(await startWindowAnswer({ endpoint: path.join(dir, "w.sock"), hintFile, answer: () => undefined }));
    expect(statSync(dir).mode & 0o777).toBe(after);
  });

  it("a stuck copy (silent) leaves the ask unanswered until its time is up; once it is back it answers", async () => {
    const { endpoint, hintFile } = place();
    let silent = true;
    const heard: SecondCopyAsk[] = [];
    let got!: () => void;
    const arrived = new Promise<void>((resolve) => (got = resolve));
    const silence = () => (got(), silent);
    hosts.push(await startWindowAnswer({ endpoint, hintFile, answer: (ask) => heard.push(ask), silent: silence }));
    const stuck = asked(endpoint, "hello", 300);
    await arrived;
    await vi.advanceTimersByTimeAsync(299);
    expect(stuck.ended).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(await stuck.answer).toBe(false);
    expect(heard).toEqual([]);
    silent = false;
    expect(await askRunningCopy(endpoint, "front", 3_000)).toBe(true);
    expect(heard).toEqual(["front"]);
  });

  it("with nothing answering, the ask keeps trying until its time is up, then says no", async () => {
    const { endpoint, hintFile } = place();
    const asking = asked(endpoint, "hello", 1_500);
    await waitsToTryAgain();
    // The running copy starts listening a moment later (its first moments).
    hosts.push(await startWindowAnswer({ endpoint, hintFile, answer: () => undefined }));
    expect(asking.ended).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(await asking.answer).toBe(true);
    const nobody = asked(place().endpoint, "hello", 300);
    await waitsToTryAgain();
    await vi.advanceTimersByTimeAsync(299);
    expect(nobody.ended).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(await nobody.answer).toBe(false);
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
