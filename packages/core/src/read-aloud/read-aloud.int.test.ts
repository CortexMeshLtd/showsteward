/** What Listen plays is a WAV the overlay's server gives the window. What is heard is said by tests/features/sounds. */
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { appContract, type AppContract } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCore } from "../app/index.js";
import { createIpcClient, type IpcClient } from "../ipc/index.js";
import { patient, pretendTime, realTime } from "../ports/testing.js";
import { createFakeEngines } from "./testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeTwitch } from "../twitch-fake/index.js";

let dir: string;
const cleanup: (() => unknown)[] = [];
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-read-aloud-"));
});
afterEach(async () => {
  realTime();
  for (const step of cleanup.splice(0).reverse()) await step();
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

function get(port: number, target: string): Promise<{ status: number; type: string | undefined; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: target, headers: { host: `127.0.0.1:${port}` } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, type: res.headers["content-type"], body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe("read aloud in the Core", () => {
  it("serves Listen's reading as a WAV, and nothing by a name nobody was given", async () => {
    const time = pretendTime();
    const core = createCore({
      dataRoot: dir,
      app: { version: "2.0.0-test" },
      clock: time.clock,
      secrets: createMemorySecretStore(),
      twitchClientId: null,
      http: createFakeTwitch(time.clock),
      connectWebSocket: () => {
        throw new Error("no live event connection in this test");
      },
      overlayPort: 0,
      tts: createFakeEngines(),
    });
    cleanup.push(() => core.stop());
    await time.during(core.start());
    const ipc: IpcClient<AppContract> = time.driven(createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient }));
    cleanup.push(() => ipc.close());
    const port = core.overlayAddress()?.port ?? 0;

    await time.sees(async () => expect((await ipc.request("readAloud.get", {})).looking).toBe(false));
    const said = await ipc.request("readAloud.say", { text: "pixel_pete says hi www.example.com", voice: null, speed: null, where: "here" });
    expect(said).toMatchObject({ ok: true, said: "pixel_pete says hi" });
    const asset = said.ok ? (said.asset ?? "") : "";
    const served = await get(port, `/assets/${asset}`);
    expect(served.status).toBe(200);
    expect(served.type).toBe("audio/wav");
    expect(served.body.toString("ascii", 0, 4)).toBe("RIFF");
    expect((await get(port, "/assets/tts-00000000-0000-0000-0000-000000000000")).status).toBe(404);
  });
});
