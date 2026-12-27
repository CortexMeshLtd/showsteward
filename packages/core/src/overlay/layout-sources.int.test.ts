/**
 * Decision 61 through a real Core over IPC, with the fake OBS behind a real WebSocket on a free port (never
 * OBS's 4455): each layout's own address served by the overlay server, its own browser source put into its
 * scenes, the source check covering every layout's source, and the one-time swap of the old single source.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, type AppContract } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocketServer } from "ws";
import { createCore, type Core } from "../app/index.js";
import { createIpcClient, type IpcClient } from "../ipc/index.js";
import { createFakeObs, type FakeObs } from "../obs/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeTime, createFakeTwitch } from "../twitch-fake/index.js";
import { FORMER_OVERLAY_SETTINGS } from "./area.js";

let dir: string;
let fake: FakeObs;
let server: WebSocketServer;
let core: Core | null;
let client: IpcClient<AppContract> | null;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "showsteward-layout-sources-"));
  await mkdir(join(dir, "page"), { recursive: true });
  await writeFile(join(dir, "page", "index.html"), "<!doctype html><title>Overlay</title>");
  fake = createFakeObs();
  fake.password = null;
  server = new WebSocketServer({ host: "127.0.0.1", port: 0, perMessageDeflate: false });
  await new Promise<void>((resolve) => server.on("listening", () => resolve()));
  const port = (server.address() as AddressInfo).port;
  fake.port = port;
  server.on("connection", (ws) => {
    const link = fake.socket(`ws://127.0.0.1:${port}`, {
      open: () => undefined,
      message: (text) => {
        if (ws.readyState === 1) ws.send(text);
      },
      close: ({ code, reason }) => {
        if (ws.readyState !== 1) return;
        if (code === 1000 || (code >= 3000 && code < 5000)) ws.close(code, reason);
        else ws.terminate();
      },
    });
    ws.on("message", (data, isBinary) => {
      if (!isBinary) link.send(Buffer.from(data as Buffer).toString("utf8"));
    });
    ws.on("close", () => link.close());
  });
  await mkdir(join(dir, "data", "settings"), { recursive: true });
  // Only the fake OBS's port: never 4455, and never OBS's own settings files.
  await writeFile(join(dir, "data", "settings", "obs.json"), `${JSON.stringify({ schemaVersion: 1, data: { enabled: true, port } })}\n`);
  core = null;
  client = null;
});

afterEach(async () => {
  client?.close();
  await core?.stop();
  for (const ws of server.clients) ws.terminate();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

async function start(overlay: unknown): Promise<IpcClient<AppContract>> {
  await writeFile(join(dir, "data", "settings", "overlay-layout.json"), `${JSON.stringify({ schemaVersion: 4, data: overlay })}\n`);
  const time = createFakeTime();
  core = createCore({
    dataRoot: join(dir, "data"),
    app: { version: "1.5.0-test" },
    clock: time.clock,
    secrets: createMemorySecretStore(),
    twitchClientId: null,
    http: createFakeTwitch(time.clock),
    connectWebSocket: () => {
      throw new Error("no live event connection in this test");
    },
    overlayPort: 0,
    overlayPageDir: join(dir, "page"),
    obs: true,
  });
  expect(await core.start()).toBe("started");
  client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile });
  await vi.waitFor(async () => expect((await client!.request("overlayLayouts.get", {})).obsOpen).toBe(true), { timeout: 15_000, interval: 100 });
  return client;
}

const browsers = () => fake.inputs.filter((i) => i.kind === "browser_source");
const holding = (scene: string) => fake.scenes.find((s) => s.name === scene)!.items.map((i) => i.sourceName);
const uuidOf = (scene: string) => fake.scenes.find((s) => s.name === scene)!.uuid;

describe("an overlay address and a source for each layout (decision 61)", () => {
  it("serves each layout's own address, puts its source into its scenes, checks them all, and takes it out when it is deleted", async () => {
    const ipc = await start({ ...FORMER_OVERLAY_SETTINGS, perLayout: true });
    const made = await ipc.request("overlayLayouts.create", { name: "Breaks", start: { kind: "alerts" }, scenes: [{ sceneUuid: uuidOf("BRB") }] });
    expect([made.added, made.problem]).toEqual([["BRB"], null]);
    const breaks = made.state.layouts.find((l) => l.id === made.id)!;
    expect(breaks.number).toBe(2);
    expect(browsers().map((i) => [i.name, i.settings?.url])).toEqual([["ShowSteward Overlay: Breaks", breaks.address]]);
    expect((await fetch(breaks.address!)).status).toBe(200); // the overlay server serves /overlay/2

    await ipc.request("overlayLayouts.setScenes", { layout: "main", scenes: [{ name: "Live Scene", uuid: uuidOf("Live Scene") }] });
    expect(holding("Live Scene")).toContain("ShowSteward Overlay: Main");
    await vi.waitFor(
      async () => {
        const check = await ipc.request("obs.checkSources", {});
        expect(check.inScenes.map((s) => s.sceneName).sort()).toEqual(["BRB", "Live Scene"]);
      },
      { timeout: 15_000, interval: 100 },
    );
    const state = await ipc.request("overlayLayouts.get", {});
    expect(state.layouts.find((l) => l.id === made.id)?.obs).toMatchObject({ source: "ShowSteward Overlay: Breaks", scenes: [{ name: "BRB", how: "placed" }] });

    const gone = await ipc.request("overlayLayouts.remove", { layout: made.id });
    expect([gone.later, gone.problem]).toEqual([false, null]);
    expect(holding("BRB")).toEqual(["ShowSteward Overlay: Main"]);
    expect(browsers().map((i) => i.name)).toEqual(["ShowSteward Overlay: Main"]);
  });

  it("offers the swap to an overlay from before, and swaps the old single source for each scene's layout's own", async () => {
    const url = "http://127.0.0.1:1/overlay/";
    fake.inputs.push({
      name: "ShowSteward Overlay",
      uuid: "old",
      kind: "browser_source",
      muted: false,
      active: true,
      settings: { url, width: 1920, height: 1080 },
    });
    for (const name of ["Live Scene", "BRB"])
      fake.scenes.find((s) => s.name === name)!.items.push({ sceneItemId: 900, sourceName: "ShowSteward Overlay", sourceUuid: "old", enabled: true });
    const ipc = await start({
      ...FORMER_OVERLAY_SETTINGS,
      layouts: [...FORMER_OVERLAY_SETTINGS.layouts, { id: "b", name: "Breaks", widgets: [], number: 2 }],
      nextNumber: 3,
      scenes: [{ name: "BRB", uuid: uuidOf("BRB"), layout: "b" }],
    });
    await vi.waitFor(async () => expect((await ipc.request("overlayLayouts.get", {})).swap?.rows.length).toBeGreaterThan(0), {
      timeout: 15_000,
      interval: 100,
    });
    const { swap } = await ipc.request("overlayLayouts.get", {});
    expect(swap?.rows.map((r) => [r.name, r.has, r.layout])).toEqual([
      ["Starting Soon", "none", null],
      ["Live Scene", "shared", "main"],
      ["BRB", "shared", "b"],
    ]);
    const done = await ipc.request("overlayLayouts.swapSources", {});
    expect([done.failed, done.removedShared, done.state.perLayout]).toEqual([[], true, true]);
    expect([holding("Live Scene").at(-1), holding("BRB").at(-1)]).toEqual(["ShowSteward Overlay: Main", "ShowSteward Overlay: Breaks"]);
    expect(
      browsers()
        .map((i) => i.name)
        .sort(),
    ).toEqual(["ShowSteward Overlay: Breaks", "ShowSteward Overlay: Main"]);
  });
});
