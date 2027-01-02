import { describe, expect, it } from "vitest";
import { ensureCore, INCOMPATIBLE, readCoreHint, type CoreHint, type CoreLaunchResult } from "./ensure-core.js";
import { coreEnvironment } from "./launch-core.js";

const PIPE = "\\\\.\\pipe\\showsteward-abc";

/**
 * `answering`: endpoints that connect. `incompatible`: endpoints whose Core speaks another protocol.
 * `launch`: what starting a Core does (and which endpoint then answers). `stop`: what asking a stale Core to quit does (it then stops answering).
 */
function run(opts: {
  hint?: CoreHint | null;
  answering?: string[];
  incompatible?: string[];
  launch?: () => Promise<CoreLaunchResult>;
  stop?: () => Promise<void>;
}) {
  const answering = new Set(opts.answering ?? []);
  const incompatible = new Set(opts.incompatible ?? []);
  const log: string[] = [];
  const { stop } = opts;
  const result = ensureCore<string>({
    endpoint: PIPE,
    readHint: () => Promise.resolve(opts.hint ?? null),
    connect: (endpoint) => {
      log.push(`connect ${endpoint}`);
      return Promise.resolve(incompatible.has(endpoint) ? INCOMPATIBLE : answering.has(endpoint) ? `client:${endpoint}` : null);
    },
    launch: async () => {
      log.push("launch");
      if (!opts.launch) throw new Error("launch not expected");
      const launched = await opts.launch();
      answering.add(launched.endpoint);
      return launched;
    },
    stop:
      stop &&
      (async ({ connection, endpoint }) => {
        log.push(`stop ${connection ?? "(other protocol)"}`);
        await stop();
        answering.delete(endpoint);
        incompatible.delete(endpoint);
      }),
  });
  return { result, log };
}

describe("finding or starting the Core", () => {
  it("uses a running Core: the hint's endpoint first, then the data root's endpoint", async () => {
    const viaHint = run({ hint: { pid: 7, endpoint: "\\\\.\\pipe\\older" }, answering: ["\\\\.\\pipe\\older"] });
    await expect(viaHint.result).resolves.toEqual({ connection: "client:\\\\.\\pipe\\older", endpoint: "\\\\.\\pipe\\older", how: "found" });

    // No core.json (deleted, or never written), but a Core answers: no second Core is started.
    const noHint = run({ answering: [PIPE] });
    await expect(noHint.result).resolves.toMatchObject({ endpoint: PIPE, how: "found" });
    expect(noHint.log).toEqual([`connect ${PIPE}`]);
  });

  it("starts a Core when the hint is stale or missing, and joins one started at the same moment", async () => {
    const stale = run({ hint: { pid: 99999, endpoint: PIPE }, launch: () => Promise.resolve({ kind: "ready", endpoint: PIPE, pid: 1 }) });
    await expect(stale.result).resolves.toMatchObject({ endpoint: PIPE, how: "started" });
    expect(stale.log).toEqual([`connect ${PIPE}`, "launch", `connect ${PIPE}`]); // the stale endpoint is tried once, not twice

    const raced = run({ launch: () => Promise.resolve({ kind: "already-running", endpoint: PIPE }) });
    await expect(raced.result).resolves.toMatchObject({ how: "joined" });
  });

  it("explains a Core that fails to start", async () => {
    const failed = run({ launch: () => Promise.reject(new Error("it exited with code 1: settings folder is read-only")) });
    await expect(failed.result).rejects.toThrow(/did not start: it exited with code 1: settings folder is read-only/);
  });
});

describe("replacing a Core built from other code", () => {
  const ready = () => Promise.resolve<CoreLaunchResult>({ kind: "ready", endpoint: PIPE, pid: 2 });

  it("stops one that speaks another protocol before starting this one, and says so when it can't", async () => {
    const otherProtocol = run({ incompatible: [PIPE], stop: () => Promise.resolve(), launch: ready });
    await expect(otherProtocol.result).resolves.toMatchObject({ how: "restarted" });
    expect(otherProtocol.log).toEqual([`connect ${PIPE}`, "stop (other protocol)", "launch", `connect ${PIPE}`]);

    const noStop = run({ incompatible: [PIPE] });
    await expect(noStop.result).rejects.toThrow(/cannot be used: it speaks another protocol version/);
  });
});

describe("core.json", () => {
  const failing = (code: string, times: number) => {
    let asked = 0;
    const read = () =>
      ++asked <= times ? Promise.reject(Object.assign(new Error(code), { code })) : Promise.resolve(JSON.stringify({ pid: 10, endpoint: PIPE }));
    return { read, asked: () => asked };
  };

  it.each(["EPERM", "EBUSY", "EACCES"])("is read again when Windows says %s for a moment, and is not taken for missing", async (code) => {
    const held = failing(code, 2);
    expect(await readCoreHint("core.json", held.read)).toEqual({ pid: 10, endpoint: PIPE });
    expect(held.asked()).toBe(3);
  });

  it("is missing at once when there is none", async () => {
    const none = failing("ENOENT", 1);
    expect(await readCoreHint("core.json", none.read)).toBeNull();
    expect(none.asked()).toBe(1);
  });
});

describe("Core command line", () => {
  it("builds the Core's environment", () => {
    const env = coreEnvironment(
      { PATH: "x", SHOWSTEWARD_TRAY_HELPER: "stale.exe" },
      {
        dataRoot: "D:\\data",
        appVersion: "1.2.3",
        builtInAssetsDir: "C:\\app\\resources\\built-in-assets",
        windowCommand: { command: "ShowSteward.exe", args: ["C:\\app"] },
      },
    );
    expect(env).toEqual({
      PATH: "x",
      ELECTRON_RUN_AS_NODE: "1",
      SHOWSTEWARD_DATA_DIR: "D:\\data",
      SHOWSTEWARD_APP_VERSION: "1.2.3",
      SHOWSTEWARD_WINDOW_COMMAND: "ShowSteward.exe",
      SHOWSTEWARD_WINDOW_ARGS: '["C:\\\\app"]',
      SHOWSTEWARD_BUILT_IN_ASSETS_DIR: "C:\\app\\resources\\built-in-assets",
    });
  });
});
