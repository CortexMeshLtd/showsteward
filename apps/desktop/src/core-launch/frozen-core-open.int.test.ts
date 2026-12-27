import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ipcKeyFile } from "@showsteward/core/ipc-client";
import { afterEach, describe, expect, it } from "vitest";
import { connectCore } from "./connect.js";
import { readCoreHint } from "./ensure-core.js";
import { openOrEndCore, pidIn as pidInFile } from "./frozen-core.js";
import { alive, cleanup, cleanUp, endLater, freeze, pidIn, standIn } from "./launch-support.test.js";

afterEach(cleanUp);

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
        expect(await openOrEndCore(endpoint, ipcKeyFile(dataRoot), hint, null, 3_000)).toBeNull();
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
      expect(await openOrEndCore(endpoint, ipcKeyFile(dataRoot), hint, slow, 3_000, 1_000)).toBeNull();
      expect(aliveWhenAsked).toEqual([true, true]);
      expect(alive(pid)).toBe(false);
    }
  });
});
