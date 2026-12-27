import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ipcKeyFile } from "@showsteward/core/ipc-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { connectCore } from "./connect.js";
import { endCore } from "./frozen-core.js";
import { keepCore } from "./keep-core.js";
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

    const SPEED = 5; // a second counts as five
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
    });
    const watcher = watchCore({
      client: counted,
      expected: () => false,
      end: endCore,
      startingPid: () => Promise.resolve(null),
      startAgain: () => Promise.resolve(false),
      log: () => undefined,
      now: () => Date.now() * SPEED,
      every: (fn, ms) => {
        const t = setInterval(fn, ms / SPEED);
        return () => clearInterval(t);
      },
    });
    cleanup.push(
      () => keeper.stop(),
      () => watcher.stop(),
    );
    // Asked, and answering, for longer than a frozen Core is given: it is left alone. A question is asked every
    // CHECK_MS by the watcher's clock, so this many answers span more than FROZEN_MS however busy the computer is.
    await vi.waitFor(() => expect(answered).toBeGreaterThanOrEqual(FROZEN_MS / CHECK_MS + 2), { timeout: 60_000, interval: 50 });
    expect(alive(first)).toBe(true);

    await freeze(client, dataRoot);
    await vi.waitFor(() => expect(alive(first)).toBe(false), { timeout: 20_000 });
    const second = await vi.waitFor(async () => (await client.request("app.heartbeat", {})).pid, { timeout: 30_000 });
    expect(second).not.toBe(first);
    expect(alive(second)).toBe(true);
  });
});
