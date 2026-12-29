import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ipcKeyFile } from "@showsteward/core/ipc-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { connectCore } from "./connect.js";
import { readCoreHint } from "./ensure-core.js";
import { openOrEndCore, pidIn as pidInFile } from "./frozen-core.js";
import { alive, cleanup, cleanUp, endLater, freeze, pidIn, standIn } from "./launch-support.test.js";

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await cleanUp();
});

/** The event loop has gone round once, whatever clock the timers are on. */
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * What it comes to when all the time it waits for has gone by, on a pretend clock: the 20 seconds a frozen Core is given and
 * the 3 minutes of a slow start. Only a process that has been ended is waited for as long as it really takes to go.
 */
async function whenTimeHasPassed<T>(pid: number, work: () => Promise<T>): Promise<T> {
  const kill = vi.spyOn(process, "kill");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  let over = false;
  const result = work().finally(() => (over = true));
  while (!over) {
    if (kill.mock.calls.some(([ended, signal]) => ended === pid && signal === "SIGKILL")) while (alive(pid)) await turn();
    if (vi.getTimerCount() > 0) await vi.advanceTimersToNextTimerAsync();
    await turn();
  }
  vi.useRealTimers();
  kill.mockRestore();
  return result;
}

describe("a Core that freezes", () => {
  it("is ended by a window that opens and finds it so; one that is still starting only when the streamer says so", { timeout: 90_000 }, async () => {
    for (const starting of [false, true]) {
      const dataRoot = await mkdtemp(join(tmpdir(), "showsteward-frozen-"));
      cleanup.push(() => rm(dataRoot, { recursive: true, force: true, maxRetries: 5 }));
      const endpoint = await (await standIn(dataRoot, starting))();
      const client = (await connectCore(endpoint, ipcKeyFile(dataRoot)))!;
      endLater(dataRoot);
      const pid = await pidIn(dataRoot);
      await freeze(client, dataRoot);
      client.close();
      const hint = () => readCoreHint(join(dataRoot, "core.json"));
      if (!starting) {
        expect(await whenTimeHasPassed(pid, () => openOrEndCore(endpoint, ipcKeyFile(dataRoot), hint))).toBeNull();
        expect(alive(pid)).toBe(false);
        continue;
      }
      const aliveWhenAsked: boolean[] = [];
      await writeFile(join(dataRoot, "core-starting.json"), JSON.stringify({ pid, endpoint }));
      const slow = {
        pid: (e: string) => pidInFile(join(dataRoot, "core-starting.json"), e),
        // "Keep waiting", then "Start it again".
        startAgain: () => Promise.resolve(aliveWhenAsked.push(alive(pid)) === 2),
      };
      expect(await whenTimeHasPassed(pid, () => openOrEndCore(endpoint, ipcKeyFile(dataRoot), hint, slow))).toBeNull();
      expect(aliveWhenAsked).toEqual([true, true]);
      expect(alive(pid)).toBe(false);
    }
  });
});
