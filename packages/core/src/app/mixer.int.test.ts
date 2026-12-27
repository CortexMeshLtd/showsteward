/** Decision 81: the mixer in a whole Core, with the fake engine: its methods over IPC, its meters only while followed, and what a page is told. */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, type MixerState } from "@showsteward/protocol";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createIpcClient } from "../ipc/index.js";
import { fakeEngines } from "../mixer/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeTime, createFakeTwitch } from "../twitch-fake/index.js";
import { createCore } from "./core.js";

let dir: string;
const undo: (() => unknown)[] = [];
beforeEach(async () => void (dir = await mkdtemp(join(tmpdir(), "showsteward-mixer-"))));
afterEach(async () => {
  for (const step of undo.splice(0).reverse()) await step();
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

it("answers every method, measures only while a window follows the meters, and is one value with the player and the alert sounds", async () => {
  // Never the mixer's usual port: an engine of the PC's own may be there.
  const port = await new Promise<number>((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
  await mkdir(join(dir, "settings"), { recursive: true });
  await writeFile(join(dir, "settings", "mixer-here.json"), JSON.stringify({ schemaVersion: 1, data: { port } }));
  const engines = fakeEngines();
  undo.push(() => engines.end());
  const time = createFakeTime();
  const core = createCore({
    dataRoot: dir,
    app: { version: "1.5.0-test" },
    secrets: createMemorySecretStore(),
    twitchClientId: null,
    http: createFakeTwitch(time.clock),
    connectWebSocket: () => {
      throw new Error("no live event connection in this test");
    },
    overlayPort: 0,
    mixerEngine: { command: "showsteward-mixer.exe" },
    mixerForTests: { platform: "win32", spawn: engines.spawn, spawnRestore: engines.spawnRestore, times: { poll: 15, borrow: 400, send: 5 } },
  });
  undo.push(() => core.stop());
  expect(await core.start()).toBe("started");
  const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile });
  undo.push(() => client.close());
  const states: MixerState[] = [];
  client.subscribe("mixer.state", (state) => states.push(state));
  await vi.waitFor(() => expect(states.at(-1)).toMatchObject({ supported: true, on: false, running: "off", obs: false }));

  // There is no OBS in this Core, so it can't be switched on, and says why.
  expect(await client.request("mixer.switch", { on: true })).toMatchObject({ ok: false, message: expect.stringContaining("OBS") as string });
  expect((await client.request("mixer.choices", {})).apps.map((app) => app.name)).toEqual(["Minecraft", "Spotify"]);
  const engine = engines.now()!;
  expect(engine.port).toBe(port);
  expect(engine.set()!.levels).toBe(false);
  const levels: number[] = [];
  const off = client.subscribe("mixer.levels", ({ levels: now }) => levels.push(now.mic ?? 0));
  // The microphone at its 80, squared.
  await vi.waitFor(() => expect(levels.at(-1)).toBeCloseTo(0.64));
  off();
  await vi.waitFor(() => expect(engine.set()).toMatchObject({ levels: false, channels: [] }));
  // A window that is closed without saying so no longer follows them either.
  const other = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile });
  other.subscribe("mixer.levels", () => undefined);
  await vi.waitFor(() => expect(engine.set()!.levels).toBe(true));
  void other.close();
  await vi.waitFor(() => expect(engine.set()!.levels).toBe(false));

  await client.request("mixer.update", { id: "music", change: { volume: 30, ears: { volume: 20, muted: false } } });
  await client.request("mixer.update", { id: "alerts", change: { volume: 55, muted: true } });
  expect((await client.request("music.get", {})).streamVolume).toBeCloseTo(0.3);
  expect(await client.request("alertAudio.get", {})).toMatchObject({ alertVolume: 55, muted: true });
  await client.request("music.setVolume", { output: "stream", fraction: 0.8 });
  await vi.waitFor(() => expect(states.at(-1)!.channels.find((c) => c.id === "music")).toMatchObject({ volume: 80, muted: false }));
  const { id } = await client.request("mixer.add", { kind: "rest" });
  await client.request("mixer.restore", await client.request("mixer.remove", { id }));
  await expect(client.request("mixer.remove", { id: "mic" })).rejects.toMatchObject({ code: "bad_request" });
  for (const method of ["mixer.restart", "mixer.repair"] as const) expect((await client.request(method, {})).ok).toBe(false);
  expect(await client.request("mixer.setSplit", { on: false })).toMatchObject({ ok: true });
  expect(await client.request("mixer.setHeadphones", { device: null })).toMatchObject({ ok: true });
  expect(await client.request("mixer.sample", { what: "mic" })).toMatchObject({ ok: true });

  await core.stop();
  expect(engine.ended).toBe(true);
});
