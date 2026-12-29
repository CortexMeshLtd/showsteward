import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ipcKeyFile } from "@showsteward/core/ipc-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { connectCore } from "./connect.js";
import { endCore } from "./frozen-core.js";
import { CORE_GONE_MS, keepCore } from "./keep-core.js";
import { alive, cleanup, cleanUp, endLater, freeze, pidIn, standIn } from "./launch-support.test.js";
import { CHECK_MS, FROZEN_MS, watchCore } from "./watch-core.js";

afterEach(cleanUp);

describe("a Core that freezes", () => {
  it("is ended while a window is connected to it, and another one starts and is reached", { timeout: 90_000 }, async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "showsteward-frozen-"));
    cleanup.push(() => rm(dataRoot, { recursive: true, force: true, maxRetries: 5 }));
    const launch = await standIn(dataRoot);
    const client = (await connectCore(await launch(), ipcKeyFile(dataRoot)))!;
    cleanup.push(() => client.close());
    endLater(dataRoot);
    const first = await pidIn(dataRoot);

    // The watcher's clock is the test's: it looks every CHECK_MS, and only when the test says that this long has passed.
    let time = 0;
    let look = (): void => undefined;
    const passes = (): void => {
      time += CHECK_MS;
      look();
    };
    const ended: number[] = [];
    // The watcher's questions, counted as they are answered.
    let answered = 0;
    const counted: Parameters<typeof watchCore>[0]["client"] = {
      get state() {
        return client.state;
      },
      onStateChange: (listener) => client.onStateChange(listener),
      request: (method, _params, options) =>
        client.request(method, {}, options).then((answer) => {
          answered++;
          return answer;
        }),
    };
    const keeper = keepCore({
      client,
      expected: () => false,
      start: () => launch().then(() => "started" as const),
      gaveUp: () => undefined,
      log: () => undefined,
      // How long a dropped connection may be gone is keep-core.unit.test.ts's: here it is over at once.
      setTimer: (fn, ms) => {
        const t = setTimeout(fn, ms === CORE_GONE_MS ? 0 : ms);
        return () => clearTimeout(t);
      },
    });
    const watcher = watchCore({
      client: counted,
      expected: () => false,
      end: (pid) => {
        ended.push(pid);
        endCore(pid);
      },
      startingPid: () => Promise.resolve(null),
      startAgain: () => Promise.resolve(false),
      log: () => undefined,
      now: () => time,
      every: (fn, ms) => {
        expect(ms).toBe(CHECK_MS);
        look = fn;
        return () => (look = () => undefined);
      },
    });
    cleanup.push(
      () => keeper.stop(),
      () => watcher.stop(),
    );
    // Asked, and answering, for longer than a frozen Core is given: it is left alone.
    for (let n = 1; n <= FROZEN_MS / CHECK_MS + 2; n++) {
      passes();
      await vi.waitFor(() => expect(answered).toBe(n), { timeout: 20_000, interval: 5 });
    }
    expect(ended).toEqual([]);
    expect(alive(first)).toBe(true);

    await freeze(client, dataRoot);
    // Asked once more, and silent since: left alone until FROZEN_MS of that has gone by.
    passes();
    for (let ms = CHECK_MS; ms < FROZEN_MS; ms += CHECK_MS) passes();
    expect(ended).toEqual([]);
    passes();
    expect(ended).toEqual([first]);
    await vi.waitFor(() => expect(alive(first)).toBe(false), { timeout: 20_000 });
    const second = await vi.waitFor(async () => (await client.request("app.heartbeat", {})).pid, { timeout: 30_000 });
    expect(second).not.toBe(first);
    expect(alive(second)).toBe(true);
  });
});
