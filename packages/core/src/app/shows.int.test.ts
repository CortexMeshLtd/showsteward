/** Every action a rule can hold, over the real Core: a new one can't be forgotten by the running order (decision record 55). OBS and Twitch are off. */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createIpcClient } from "../ipc/index.js";
import { systemClock } from "../ports/index.js";
import { patient, pretendTime, type PretendTime } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { ACTION_AGAIN } from "../shows/index.js";
import { createFakeTwitch } from "../twitch-fake/index.js";
import { createCore } from "./core.js";

let dir: string;
const cleanup: (() => unknown)[] = [];
/** The whole Core goes by this, and the stand-ins too: the system's own clock and timers are pretend ones here. */
let time: PretendTime;
beforeEach(async () => {
  time = pretendTime();
  dir = await mkdtemp(join(tmpdir(), "showsteward-shows-"));
});
afterEach(async () => {
  time.restore();
  for (const undo of cleanup.splice(0).reverse()) await undo();
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

async function open() {
  const core = createCore({
    dataRoot: dir,
    app: { version: "1.5.0-test" },
    secrets: createMemorySecretStore(),
    twitchClientId: null,
    http: createFakeTwitch(systemClock),
    connectWebSocket: () => {
      throw new Error("no live event connection in this test");
    },
    overlayPort: 0,
  });
  cleanup.push(() => core.stop());
  expect(await time.during(core.start())).toBe("started");
  const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
  cleanup.push(() => client.close());
  return { client };
}

describe("the running order in the Core", () => {
  it("knows for every action a rule can hold whether a part does it again", async () => {
    const { client } = await open();
    const { actions } = await client.request("rules.catalogue", {});
    expect(actions.length).toBeGreaterThan(40);
    expect(actions.map((a) => a.name).filter((name) => !Object.hasOwn(ACTION_AGAIN, name))).toEqual([]);
  });
});
