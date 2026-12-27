import { mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { REPLAY_FEED_EVENTS, type ReplayPlayPayload, type StreamEvent } from "@showsteward/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createActionRegistry, parseActionNode, startRun } from "../engine/index.js";
import { createObs, obsArea } from "../obs/index.js";
import { createFakeObs, createFakeTime } from "../obs/testing.js";
import { createOverlayServer } from "../overlay-server/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createReplays, type ReplayProbe } from "./index.js";

let dir: string;
const clip = Buffer.from(Array.from({ length: 2048 }, (_, i) => i % 251));

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-replay-"));
  await writeFile(path.join(dir, "Replay 2026-12-18 20-15-00.mp4"), clip);
  await writeFile(path.join(dir, "Other recording.mp4"), "not for the overlay");
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

function get(port: number, target: string, headers: Record<string, string> = {}): Promise<{ status: number; type: string | undefined; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: target, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, type: res.headers["content-type"], body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe("a replay that does not play, or is stopped", () => {
  it("refuses a video the overlay can't decode before it takes a turn, says when it was stopped or no page got it, and gives each of two saves its own file", async () => {
    const time = createFakeTime();
    const fake = createFakeObs();
    fake.replayBuffer.active = true;
    fake.replayBuffer.nextPath = path.join(dir, "Replay 2026-12-18 20-15-00.mp4");
    const settings = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas: [obsArea], fs: createMemoryFileSystem() });
    await settings.open();
    const obs = createObs({
      settings,
      secrets: createMemorySecretStore(),
      clock: time.clock,
      logger: silentLogger,
      registerSecret: () => undefined,
      socket: fake.socket,
      configFiles: { readText: () => Promise.resolve(null), listDir: () => Promise.resolve([]) },
      locations: { platform: "win32", home: "C:\\Users\\streamer" },
      processProbe: null,
      schedule: time.schedule,
    });
    await obs.start();
    await time.settle();
    let n = 0;
    let probed: ReplayProbe | null = { durationMs: 5_000, videoCodec: "hevc" };
    const page = { count: 1 };
    const published: StreamEvent[] = [];
    const notes: string[] = [];
    const replays = createReplays({
      obs,
      publish: (e) => {
        if (page.count > 0) published.push(e);
        return { ok: true, value: page.count };
      },
      newId: () => `id-${++n}`,
      now: () => time.clock.now().getTime(),
      probe: () => Promise.resolve(probed),
      note: (line) => void notes.push(line.title),
    });
    const registry = createActionRegistry();
    registry.register(replays.action);
    const run = (params: Record<string, unknown> = {}) =>
      startRun(
        { registry, clock: time.clock, schedule: time.schedule, logger: silentLogger, random: () => 0 },
        {
          runId: `run-${++n}`,
          tree: parseActionNode({ type: "action", action: "obs.replay", params }),
          event: { id: "e", type: "manual.fired", timestamp: 0, source: "manual", payload: {} },
          rule: { id: "r", name: "Replay that", kind: "custom" },
          test: false,
          variables: {},
        },
      );
    /** Lets the file checks (real disk) finish. */
    const disk = async (): Promise<void> => {
      for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        await time.settle();
      }
    };

    expect((await run().done).failures[0]?.reason).toMatch(/^OBS recorded the replay as HEVC \(H\.265\) video, which the overlay can't play\./);
    expect(published).toEqual([]);

    probed = { durationMs: 5_000, videoCodec: "h264" };
    const cut = run();
    await disk();
    expect(published).toHaveLength(1);
    cut.cancel();
    await cut.done;
    expect(notes.at(-1)).toBe("Replay stopped");

    page.count = 0; // OBS's overlay source is gone
    const unseen = run();
    await disk();
    await time.advance(11_000);
    expect((await unseen.done).steps[0]?.note).toMatch(/^No overlay page was open in OBS\./);
    expect(notes.at(-1)).toBe("Replay saved but not played");

    // Asked for twice at once: the second is saved after the first, so neither takes the other's file.
    fake.requests.length = 0;
    const both = [run({ play: false }), run({ play: false })];
    await Promise.all(both.map((r) => r.done));
    expect(fake.requests.filter((r) => /ReplayBuffer/.test(r))).toEqual([
      "GetReplayBufferStatus",
      "SaveReplayBuffer",
      "GetReplayBufferStatus",
      "SaveReplayBuffer",
    ]);
  });
});

describe("instant replay through the overlay server (O-14)", () => {
  it("saves the replay in OBS, tells the overlay to play it, and serves that one file and nothing else", async () => {
    const time = createFakeTime();
    const fake = createFakeObs();
    fake.replayBuffer.active = true;
    fake.replayBuffer.nextPath = path.join(dir, "Replay 2026-12-18 20-15-00.mp4");
    const settings = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas: [obsArea], fs: createMemoryFileSystem() });
    await settings.open();
    const obs = createObs({
      settings,
      secrets: createMemorySecretStore(),
      clock: time.clock,
      logger: silentLogger,
      registerSecret: () => undefined,
      socket: fake.socket,
      configFiles: { readText: () => Promise.resolve(null), listDir: () => Promise.resolve([]) },
      locations: { platform: "win32", home: "C:\\Users\\streamer" },
      processProbe: null,
      schedule: time.schedule,
    });
    await obs.start();
    await time.settle();

    const published: StreamEvent[] = [];
    let n = 0;
    const replays = createReplays({
      obs,
      publish: (e) => published.push(e),
      newId: () => `id-${++n}`,
      now: () => 0,
      probe: () => Promise.resolve({ durationMs: 12_000, videoCodec: "h264" }),
    });
    const registry = createActionRegistry();
    registry.register(replays.action);
    const server = createOverlayServer({ mounts: [], port: 0, assets: { resolve: (id) => replays.resolve(id) } });
    const { port } = await server.start();
    try {
      const run = startRun(
        { registry, clock: time.clock, schedule: time.schedule, logger: silentLogger, random: () => 0 },
        {
          runId: "run-1",
          tree: parseActionNode({ type: "action", action: "obs.replay", params: {} }),
          event: { id: "e", type: "manual.fired", timestamp: 0, source: "manual", payload: {} },
          rule: { id: "r", name: "Replay that", kind: "custom" },
          test: false,
          variables: {},
        },
      );
      // OBS's ReplayBufferSaved arrives, then the file is checked on disk.
      for (let i = 0; i < 20 && published.length === 0; i++) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        await time.settle();
      }
      expect(published.map((e) => e.type)).toEqual([REPLAY_FEED_EVENTS.play]);
      const payload = published[0]!.payload as ReplayPlayPayload;
      expect(payload).toMatchObject({ durationMs: 12_000, sound: false, test: false });
      expect(payload.asset).toMatch(/^replay-[0-9a-f-]{36}$/);

      const whole = await get(port, `/assets/${payload.asset}`);
      expect([whole.status, whole.type]).toEqual([200, "video/mp4"]);
      expect(whole.body.equals(clip)).toBe(true);
      const part = await get(port, `/assets/${payload.asset}`, { range: "bytes=0-9" });
      expect(part.status).toBe(206);
      for (const refused of [
        await get(port, "/assets/replay-00000000-0000-4000-8000-000000000000"),
        await get(port, `/assets/${encodeURIComponent("Other recording.mp4")}`),
        await get(port, `/assets/..%2f${payload.asset}`),
        await get(port, `/assets/${payload.asset}`, { origin: "https://evil.example" }),
      ])
        expect(refused.status).toBe(404);

      // In, 12 seconds of clip, then out.
      await time.advance(13_000);
      expect(await run.done).toMatchObject({ status: "completed", failures: [] });
      expect(fake.requests.filter((r) => r === "SaveReplayBuffer")).toHaveLength(1);
    } finally {
      await server.stop();
    }
  });
});
