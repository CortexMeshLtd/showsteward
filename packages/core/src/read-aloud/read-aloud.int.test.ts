/**
 * Read aloud through a whole Core with the test engine (decision record 40): the window's Listen
 * gets a WAV the overlay server serves, a recording becomes one of Your voices in <data>/voices,
 * and "Test in OBS" says plainly when the overlay isn't connected.
 */
import { mkdtemp, readdir, rm } from "node:fs/promises";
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

/** Talking-like 16-bit samples at 16 kHz: 0.4 s of tone, 0.2 s of quiet; in chunks as the window sends them. */
function recording(seconds: number): string[] {
  const rate = 16000;
  const out = Buffer.alloc(seconds * rate * 2);
  for (let i = 0; i < seconds * rate; i++) {
    const t = i / rate;
    out.writeInt16LE(t % 0.6 < 0.4 ? Math.round(9000 * Math.sin(2 * Math.PI * 180 * t)) : (i % 7) - 3, i * 2);
  }
  const chunks: string[] = [];
  for (let at = 0; at < out.length; at += rate * 2 * 4) chunks.push(out.subarray(at, at + rate * 2 * 4).toString("base64"));
  return chunks;
}

describe("read aloud in the Core", () => {
  it("serves Listen's reading as a WAV, makes one of Your voices from a recording, and won't test in OBS without the overlay", async () => {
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

    let state = await ipc.request("readAloud.lookAgain", {});
    await time.sees(async () => {
      state = await ipc.request("readAloud.get", {});
      expect(state.looking).toBe(false);
    });
    expect(state.voices.map((v) => v.name)).toEqual(["Stuart Bell", "System One", "System Two"]);
    expect(state.usualVoice?.id).toBe("fake:Stuart Bell");

    const said = await ipc.request("readAloud.say", { text: "pixel_pete says hi www.example.com", voice: null, speed: null, where: "here" });
    expect(said).toMatchObject({ ok: true, said: "pixel_pete says hi" });
    const asset = said.ok ? (said.asset ?? "") : "";
    const served = await get(port, `/assets/${asset}`);
    expect(served.status).toBe(200);
    expect(served.type).toBe("audio/wav");
    expect(served.body.toString("ascii", 0, 4)).toBe("RIFF");
    expect((await get(port, "/assets/tts-00000000-0000-0000-0000-000000000000")).status).toBe(404);

    // S-32: record, check, make, save.
    const { take } = await ipc.request("readAloud.takeBegin", { sampleRate: 16000 });
    for (const pcm of recording(18)) await ipc.request("readAloud.takeAppend", { take, pcm });
    expect(await ipc.request("readAloud.takeCheck", { take })).toMatchObject({ problem: null, longEnough: true });
    const made = await ipc.request("readAloud.voiceMake", { take });
    if (!made.ok) throw new Error(made.reason);
    const saved = await ipc.request("readAloud.voiceSave", { voice: made.voice, name: "Late night me" });
    expect(saved).toMatchObject({ group: "own", name: "Late night me", available: true });
    expect((await readdir(path.join(dir, "voices"))).filter((f) => !f.startsWith("."))).toEqual([saved.id.slice(4)]);
    await expect(ipc.request("readAloud.voiceRename", { voice: saved.id, name: "" })).rejects.toThrow("Give the voice a name");
    expect((await ipc.request("readAloud.get", {})).voices.at(-1)?.id).toBe(saved.id);

    // No overlay page is connected in this test.
    expect(await ipc.request("readAloud.say", { text: "hello", voice: saved.id, speed: 1, where: "obs" })).toMatchObject({ ok: false });
    expect(await ipc.request("readAloud.cleanUp", { text: "soooooo good", cheer: false })).toEqual({ said: "soo good" });
  });
});
