import { spawn, type ChildProcessByStdio } from "node:child_process";
import { once } from "node:events";
import { connect as netConnect } from "node:net";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { appContract, PROTOCOL_VERSION, type AppContract, type MusicRouting } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import type * as BackupsModule from "../backups/index.js";
import { createIpcClient, ipcKeyFile, type IpcClient } from "../ipc/index.js";
import { silentLogger } from "../ports/index.js";
import { patient, pretendTime, realTime, until } from "../ports/testing.js";
import { createMemoryKeyringBackend, createMemorySecretStore, createSecretStore } from "../secrets/index.js";
import type * as StreamStatusModule from "../stream-status/index.js";
import { createFakeTwitch } from "../twitch-fake/index.js";
import type * as WheelsModule from "../wheels/index.js";
import { createCore } from "./core.js";

/** Lets one test make a module's start() throw part way through the Core's start-up. */
const startFailure = vi.hoisted(() => ({ streamStatus: false, wheels: false }));
vi.mock("../wheels/index.js", async (importOriginal) => {
  const real = await importOriginal<typeof WheelsModule>();
  return {
    ...real,
    createWheels: (deps: WheelsModule.WheelsDeps) => {
      const wheels = real.createWheels(deps);
      return {
        ...wheels,
        start: () => {
          if (startFailure.wheels) throw new Error("the wheels could not start");
          wheels.start();
        },
        stop: () => {
          deps.logger.info("the wheels are closing");
          return wheels.stop();
        },
      };
    },
  };
});
vi.mock("../stream-status/index.js", async (importOriginal) => {
  const real = await importOriginal<typeof StreamStatusModule>();
  return {
    ...real,
    createStreamStatus: (deps: StreamStatusModule.StreamStatusDeps) => {
      const status = real.createStreamStatus(deps);
      return {
        ...status,
        start: () => {
          if (startFailure.streamStatus) throw new Error("stream status could not start");
          status.start();
        },
      };
    },
  };
});

/** Lets a test hold the Core just before it opens its settings. */
const beforeSettings = vi.hoisted(() => ({ wait: null as Promise<void> | null }));
function holdBeforeSettings(): () => void {
  let open!: () => void;
  beforeSettings.wait = new Promise((resolve) => (open = resolve));
  cleanup.push(() => {
    open();
    beforeSettings.wait = null;
  });
  return open;
}
vi.mock("../backups/index.js", async (importOriginal) => {
  const real = await importOriginal<typeof BackupsModule>();
  return {
    ...real,
    applyRestoreAtStart: async (o: Parameters<typeof BackupsModule.applyRestoreAtStart>[0]) => {
      await beforeSettings.wait;
      return real.applyRestoreAtStart(o);
    },
  };
});

const mainScript = fileURLToPath(new URL("./main.ts", import.meta.url));
const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));

interface CoreProcess {
  child: ChildProcessByStdio<Writable, Readable, null>;
  /** The first JSON status line, e.g. {"core":"ready",...}. */
  status: Promise<{ core: string; endpoint?: string; overlayPort?: number | null }>;
  exited: Promise<[number | null, NodeJS.Signals | null]>;
}

/** The test run's mark (Vitest's global setup gives the id), so the run's clean-up finds a Core left running (tests/plan/support/processes.ts). */
const runMark = process.env.SHOWSTEWARD_TEST_RUN ? [`--showsteward-test-run=${process.env.SHOWSTEWARD_TEST_RUN}`] : [];

function startCore(dataRoot: string): CoreProcess {
  const child = spawn(process.execPath, ["--conditions=@showsteward/source", "--import", "tsx", mainScript, "--stop-when-stdin-closes", ...runMark], {
    cwd: repoRoot,
    env: {
      ...process.env,
      SHOWSTEWARD_DATA_DIR: dataRoot,
      SHOWSTEWARD_CONNECTION_DIR: join(dataRoot, "connection"),
      SHOWSTEWARD_SECRET_STORE: "memory",
      SHOWSTEWARD_APP_VERSION: "1.5.0-test",
      SHOWSTEWARD_OVERLAY_PORT: "0",
      SHOWSTEWARD_TWITCH_CLIENT_ID: "none",
      SHOWSTEWARD_OBS: "off",
    },
    stdio: ["pipe", "pipe", "inherit"],
  });
  const exited = once(child, "exit") as Promise<[number | null, NodeJS.Signals | null]>;
  const status = new Promise<{ core: string; endpoint?: string; overlayPort?: number | null }>((resolve, reject) => {
    createInterface({ input: child.stdout }).once("line", (line) => resolve(JSON.parse(line) as { core: string }));
    void exited.then(([code]) => reject(new Error(`Core exited with code ${code} before reporting`)));
  });
  return { child, status, exited };
}

let dir: string;
const cleanup: (() => unknown)[] = [];
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "showsteward-core-"));
});
afterEach(async () => {
  realTime();
  for (const step of cleanup.splice(0).reverse()) await step();
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

function connect(endpoint: string): IpcClient<AppContract> {
  // However long the Core takes to answer: one of its own process, or a backup packed on another thread.
  const client = createIpcClient({ contract: appContract, endpoint, keyFile: ipcKeyFile(dir), ...patient });
  cleanup.push(() => client.close());
  return client;
}

describe("Core process", () => {
  it("serves a window over IPC and overlays over HTTP, keeps state across window restarts, refuses a second Core and quits cleanly", async () => {
    const core = startCore(dir);
    cleanup.push(() => core.child.kill());
    const ready = await core.status;
    expect(ready.core).toBe("ready");
    const endpoint = ready.endpoint!;

    const window1 = connect(endpoint);
    const before = Date.now();
    const ping = await window1.request("app.ping", {});
    expect(ping.time).toBeGreaterThanOrEqual(before);
    expect(ping.time).toBeLessThanOrEqual(Date.now());
    const status = await window1.request("app.getStatus", {});
    expect(status).toMatchObject({ protocolVersion: 1, versions: { app: "1.5.0-test" }, windowsOpen: { dashboard: false, studio: false } });

    // The overlay server runs on the reported port and serves its check page to a plain GET.
    const overlayPort = ready.overlayPort!;
    expect(overlayPort).toBeGreaterThan(0);
    expect(status.overlay).toMatchObject({ host: "127.0.0.1", port: overlayPort });
    const check = await fetch(`http://127.0.0.1:${overlayPort}/check/`); // Host: 127.0.0.1:<port>
    expect(check.status).toBe(200);
    await check.arrayBuffer();
    await stat(join(dir, "media")); // the stream media folder exists

    // The ready file is a hint for the shell, matching the ready line.
    const readyFile = (): Promise<unknown> => readFile(join(dir, "core.json"), "utf8").then((t) => JSON.parse(t) as unknown);
    expect(await readyFile()).toMatchObject({ pid: core.child.pid, endpoint, overlayPort, appVersion: "1.5.0-test", protocolVersion: 1 });

    // And the connection file says where the Stream Deck and Loupedeck plugins connect (decision 44).
    const connectionFile = join(dir, "connection", "local-connection.json");
    expect(JSON.parse(await readFile(connectionFile, "utf8"))).toMatchObject({ pid: core.child.pid });

    const changed = new Promise((resolve) => window1.subscribe("settings.changed", resolve));
    const health = new Promise((resolve) => window1.subscribe("diagnostics.health", resolve));
    expect(await window1.request("settings.set", { area: "app", value: { logLevel: "debug" } })).toEqual({
      area: "app",
      value: { logLevel: "debug", clock: "24h", language: "en-GB", openDashboardOnLive: true, layoutDemo: true },
    });
    expect(await changed).toEqual({ area: "app", value: { logLevel: "debug", clock: "24h", language: "en-GB", openDashboardOnLive: true, layoutDemo: true } });
    expect(await health).toMatchObject({
      overall: expect.stringMatching(/^(ok|degraded|failed)$/) as unknown,
      checks: expect.arrayContaining([expect.objectContaining({ name: "settings" })]) as unknown,
    });

    // Twitch sign-in is wired through: with no client ID it says so, and nothing reaches Twitch.
    const twitch = await new Promise((resolve) => window1.subscribe("twitch.auth", resolve));
    expect(twitch).toMatchObject({ available: false, broadcaster: { status: "signed-out" }, bot: { status: "signed-out" } });
    await expect(window1.request("twitch.signIn", { slot: "broadcaster" })).rejects.toMatchObject({ code: "unavailable" });
    // So the live event connection stays off, and says so on its topic and its method.
    const live = await new Promise((resolve) => window1.subscribe("twitch.connection", resolve));
    expect(live).toMatchObject({ state: "off", active: [], skipped: [], lastEventAt: null });
    await expect(window1.request("twitch.getConnection", {})).resolves.toMatchObject({ state: "off" });

    // OBS is off in this copy (SHOWSTEWARD_OBS=off): the topic and every method say so plainly.
    const obs = await new Promise((resolve) => window1.subscribe("obs.state", resolve));
    expect(obs).toMatchObject({ available: false, status: "off", unavailableReason: expect.stringContaining("switched off") as unknown });
    await expect(window1.request("obs.setSourceVisible", { sceneName: "Live", sourceName: "Webcam", visible: true })).rejects.toMatchObject({
      code: "unavailable",
    });

    // Decision record 38 over IPC: the built-in commands (on, with their defaults), Twitch's goals
    // (not readable yet) and stream info (which needs a channel signed in) answer in plain words.
    const builtins = await new Promise<{ commands: { id: string; enabled: boolean }[] }>((resolve) => window1.subscribe("builtinCommands.state", resolve));
    expect(builtins.commands.map((c) => [c.id, c.enabled])).toEqual([
      ["title", true],
      ["game", true],
      ["clip", true],
      ["marker", true],
      ["song", true],
      ["permit", true],
      ["schedule", true],
      // Decision record 63: the viewers' own lookups are off in a new copy.
      ["watchtime", false],
      ["firstseen", false],
      ["messages", false],
    ]);
    await expect(window1.request("builtinCommands.save", { id: "clip", waitSeconds: 120 })).resolves.toMatchObject({ id: "clip", waitSeconds: 120 });
    await expect(window1.request("twitchGoals.get", {})).resolves.toEqual({ permitted: false, known: false, goals: [] });
    await expect(window1.request("streamInfo.get", {})).rejects.toMatchObject({
      code: "unavailable",
      message: expect.stringContaining("Connect Twitch first") as unknown,
    });
    // D-01 and D-14: the top bar's figures are wired through; without a channel nothing is known, asked or snoozed.
    const stats = await new Promise((resolve) => window1.subscribe("streamStats.state", resolve));
    expect(stats).toEqual({ signedIn: false, viewers: null, followers: null, subs: null, subsWhy: null, category: null, ads: null, adsWhy: null });
    await expect(window1.request("streamStats.get", {})).resolves.toEqual(stats);
    await expect(window1.request("ads.snooze", {})).rejects.toMatchObject({
      code: "unavailable",
      message: expect.stringContaining("Connect Twitch first") as unknown,
    });

    // A change to your own animations reaches every open window, so none shows an old list.
    const animations = new Promise((resolve) => window1.subscribe("animations.changed", resolve));
    await window1.request("animations.save", {
      document: {
        format: "showsteward-animation",
        version: 1,
        id: "pop",
        name: "Pop",
        stage: { width: 1920, height: 1080 },
        durationMs: 4000,
        layers: [{ type: "text", id: "name", name: "Name", width: 400, height: 80, text: "{user}" }],
      },
    });
    expect(await animations).toEqual({});

    // Held messages, pins and the chat highlight (D-29, D-30, O-11) are wired through, and say plainly what they cannot do.
    expect(await window1.request("chat.getPinned", {})).toEqual({ pinned: null });
    // A new install's layout starts with just Alerts (decision 61), so it has no spot for the highlight yet.
    expect(await window1.request("chatHighlight.get", {})).toEqual({ current: null, hasSpot: false });
    await expect(window1.request("chat.pin", { messageId: "m-1" })).resolves.toMatchObject({
      ok: false,
      reason: expect.stringContaining("Connect Twitch first") as unknown,
    });
    await expect(window1.request("automod.answer", { messageId: "m-1", action: "allow" })).resolves.toMatchObject({ ok: false });
    await expect(window1.request("chatHighlight.show", { messageId: "m-1" })).resolves.toEqual({
      ok: false,
      reason: "That message is no longer in the chat panel.",
    });
    expect(await window1.request("chatHighlight.hide", {})).toEqual({ hidden: false });
    // Shield mode and shared chat (D-34, D-35) are wired through; without Twitch nothing is known and nothing is sent.
    expect(await window1.request("shield.get", {})).toMatchObject({ active: null, changing: null, failure: null });
    await expect(window1.request("shield.set", { on: true })).resolves.toMatchObject({
      ok: false,
      reason: expect.stringContaining("Connect Twitch first") as unknown,
    });
    expect(await window1.request("chat.getShared", {})).toEqual({ active: false, channels: [], showOthers: true });
    expect(await window1.request("chat.setShowOthers", { show: false })).toMatchObject({ showOthers: false });
    expect(await window1.request("chat.getShared", {})).toMatchObject({ showOthers: false });
    expect(await window1.request("chat.getSharedPicture", { id: "77" })).toEqual({ picture: null });
    // S-O12 and S-O15: the event list and the tops are served to windows; "Start again now" can be undone.
    expect(await window1.request("streamWidgets.state", {})).toEqual({
      events: [],
      tops: expect.objectContaining({ startedAt: null, canUndo: false }) as unknown,
    });
    expect((await window1.request("streamWidgets.resetTops", {})).tops.canUndo).toBe(true);
    expect((await window1.request("streamWidgets.undoResetTops", {})).tops).toMatchObject({ startedAt: null, canUndo: false });
    // D-32, D-33, S-O17 and S-O18 (decision record 40): polls and predictions, and the widgets' tests.
    expect(await window1.request("polls.get", {})).toMatchObject({ poll: null, prediction: null, ready: { signedIn: false, permission: false } });
    await expect(window1.request("polls.start", { question: "Next build?", choices: ["A", "B"], seconds: 60, pointsPerVote: null })).resolves.toMatchObject({
      ok: false,
      problem: "not-signed-in",
    });
    await expect(window1.request("polls.testOnStream", { widget: "hype-train" })).resolves.toMatchObject({ ok: true });
    // W-09's play, with no overlay page open: nothing played, and nothing waits in the queue to come up later.
    const [alert] = (await window1.request("alerts.list", {})).alerts.filter((a) => a.enabled);
    expect(await window1.request("alerts.test", { id: alert!.id, onlyIfOpen: true })).toMatchObject({ played: [], noPage: true });
    expect((await window1.request("queues.getState", {})).lanes.flatMap((l) => [...l.running, ...l.queued, ...l.recent])).toEqual([]);
    // D-19, D-21 and D-22: a test alert never reaches the bus, but Activity lists it, marked Test; Run now refuses a rule that isn't there.
    expect((await window1.request("alerts.test", { kind: "follow" })).played).not.toEqual([]);
    expect((await window1.request("activity.get", {})).entries.find((e) => e.test)).toMatchObject({
      group: "alerts",
      icon: "heart",
      words: [{ bold: true }, { text: " followed" }],
    });
    await expect(window1.request("rules.runNow", { id: "rule-gone" })).rejects.toMatchObject({ code: "bad_request" });

    // The window process goes away and comes back: the Core kept its state.
    window1.close();
    const window2 = connect(endpoint);
    expect(await window2.request("settings.get", { area: "app" })).toEqual({
      area: "app",
      value: { logLevel: "debug", clock: "24h", language: "en-GB", openDashboardOnLive: true, layoutDemo: true },
    });

    // A second Core on the same data root sees the first and leaves without touching anything.
    const second = startCore(dir);
    cleanup.push(() => second.child.kill());
    expect(await second.status).toEqual({ core: "already-running", endpoint });
    expect((await second.exited)[0]).toBe(0);
    expect(await window2.request("app.ping", {})).toHaveProperty("time");
    expect(await readyFile()).toMatchObject({ pid: core.child.pid }); // the second Core left it alone

    // app.quit is how the shell and tray stop the Core on Windows (no SIGTERM there): answer, then a clean exit.
    expect(await window2.request("app.quit", {})).toBeNull();
    expect((await core.exited)[0]).toBe(0);
    await until(() => expect(window2.state).toBe("connecting"));
    await expect(readyFile()).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(connectionFile)).rejects.toMatchObject({ code: "ENOENT" });

    // Settings were flushed and logs written before exit.
    const saved = JSON.parse(await readFile(join(dir, "settings", "app.json"), "utf8")) as { data: unknown };
    expect(saved.data).toEqual({ logLevel: "debug", clock: "24h", language: "en-GB", openDashboardOnLive: true, layoutDemo: true });
    const log = await readFile(join(dir, "logs", (await readdir(join(dir, "logs")))[0]!), "utf8");
    expect(log).toContain("Core stopped");
  });

  it("says who it is while it starts, and after an error with every window closed has itself started again, unless that would go round and round (FIXC3-5)", async () => {
    const asked = join(dir, "asked.txt");
    const script = `require("node:fs").appendFileSync(${JSON.stringify(asked)}, process.argv.slice(1).join(" ") + "\\n")`;
    const time = pretendTime();
    const run = async (minutes: number, failed: boolean): Promise<void> => {
      const open = holdBeforeSettings();
      const core = createCore({
        dataRoot: dir,
        app: { version: "1.5.0-test" },
        clock: time.clock,
        secrets: createMemorySecretStore(),
        twitchClientId: null,
        http: createFakeTwitch(time.clock),
        connectWebSocket: () => {
          throw new Error("no live event connection in this test");
        },
        overlayPort: 0,
        // Each run is told apart by its name in the file.
        windowCommand: { command: process.execPath, args: ["-e", script, "--", `${minutes}-minutes-${failed ? "failed" : "closed"}`] },
      });
      cleanup.push(() => core.stop());
      const started = core.start();
      const starting = async () => JSON.parse(await readFile(join(dir, "core-starting.json"), "utf8")) as unknown;
      await time.sees(async () => expect(await starting()).toEqual({ pid: process.pid, endpoint: core.endpoint }));
      open();
      await time.during(started);
      await expect(stat(join(dir, "core-starting.json"))).rejects.toMatchObject({ code: "ENOENT" });
      await time.advance(minutes * 60_000);
      await time.during(core.stop({ failed }));
    };
    await run(6, false);
    await run(4, true);
    await run(6, true);
    await time.sees(async () => expect(await readFile(asked, "utf8")).toBe("6-minutes-failed --background\n"), 0, Infinity);
    // And only that one was started: another could still be on its way to the file.
    expect((await readFile(join(dir, "logs", "showsteward.log"), "utf8")).match(/Starting the window program/g)).toHaveLength(1);
  });

  it("gives a window that connects before the settings are open its answers and states once they are, and a later listener too", async () => {
    const open = holdBeforeSettings();
    const time = pretendTime();
    const core = createCore({
      dataRoot: dir,
      app: { version: "1.5.0-beta.1" },
      clock: time.clock,
      secrets: createMemorySecretStore(),
      twitchClientId: null,
      http: createFakeTwitch(time.clock),
      connectWebSocket: () => {
        throw new Error("no live event connection in this test");
      },
      overlayPort: 0,
    });
    cleanup.push(() => core.stop());
    const started = core.start();
    const client = connect(core.endpoint);
    // The first three are followed by the window process as it opens, before any page asks.
    const topics = ["modView.state", "webPlayer.state", "warnings.state", "hotkeys.state", "profiles.state", "backups.state"] as const;
    const first = new Map<string, boolean>();
    for (const topic of topics)
      cleanup.push(
        client.subscribe(topic, (_payload, isState) => {
          if (!first.has(topic)) first.set(topic, isState);
        }),
      );
    await time.during(client.request("app.ping", {})); // answered after the subscribes, on the same connection
    expect([...first.keys()]).toEqual([]);
    // What the window process reads as it opens. "Not yet" was once taken for "stable", so a beta never heard of the next one.
    let updates: unknown;
    const asked = client.request("settings.get", { area: "updates" }).then(({ value }) => (updates = value));
    await client.request("app.ping", {});
    expect(updates).toBeUndefined();

    open();
    expect(await time.during(started)).toBe("started");
    await time.during(asked);
    expect(updates).toEqual({ channel: "beta", checkAutomatically: true });
    await time.sees(() => expect([...first.keys()].sort()).toEqual([...topics].sort()));
    // A page opened later shares that connection: it is told at once, without waiting for a change.
    const later = new Set<string>();
    for (const topic of topics) cleanup.push(client.subscribe(topic, () => later.add(topic)));
    await time.sees(() => expect([...later].sort()).toEqual([...topics].sort()));
    client.close();
    await time.during(core.stop());
    expect(await readFile(join(dir, "logs", "showsteward.log"), "utf8")).not.toContain("snapshot failed");
  });

  it("says in the health checks when the PC won't keep the sign-ins", async () => {
    const backend = createMemoryKeyringBackend();
    backend.failWith = Object.assign(new Error("no storage access"), { code: "NoStorageAccess" });
    const time = pretendTime();
    const core = createCore({
      dataRoot: dir,
      app: { version: "1.5.0-test" },
      clock: time.clock,
      secrets: createSecretStore({ service: "test", logger: silentLogger, backend }),
      twitchClientId: null,
      http: createFakeTwitch(time.clock),
      overlayPort: 0,
    });
    cleanup.push(() => core.stop());
    expect(await time.during(core.start())).toBe("started");
    const client = connect(core.endpoint);
    const kept = async () => (await client.request("diagnostics.getHealth", {})).checks.find((c) => c.name === "kept sign-ins");
    await time.sees(async () => expect(await kept()).toMatchObject({ state: "degraded" }));
    expect((await kept())!.reason).toContain("so your sign-ins won't be kept");
    client.close();
  });

  it("closes and has itself started again to finish a restore when every window is closed (REL-19)", async () => {
    const asked = join(dir, "asked.txt");
    const script = `require("node:fs").appendFileSync(${JSON.stringify(asked)}, process.argv.slice(1).join(" ") + "\\n")`;
    const time = pretendTime();
    const core = createCore({
      dataRoot: dir,
      app: { version: "1.5.0-test" },
      clock: time.clock,
      secrets: createMemorySecretStore(),
      twitchClientId: null,
      http: createFakeTwitch(time.clock),
      connectWebSocket: () => {
        throw new Error("no live event connection in this test");
      },
      overlayPort: 0,
      windowCommand: { command: process.execPath, args: ["-e", script, "--"] },
    });
    cleanup.push(() => core.stop());
    await time.during(core.start());
    const client = connect(core.endpoint);
    const folder = join(dir, "my backups");
    await mkdir(folder);
    await client.request("backups.setFolder", { path: folder });
    await client.request("backups.runNow", {});
    let made: string[] = [];
    await time.sees(async () => {
      made = (await client.request("backups.list", {})).files.map((f) => f.name);
      expect(made).not.toEqual([]);
      expect((await client.request("backups.get", {})).running).toBeNull();
    });
    const chosen = await client.request("backups.inspectPath", { path: join(folder, made[0]!) });
    expect(await time.during(client.request("backups.restore", { token: chosen.token, fromSetup: false }))).toMatchObject({ state: "restarting" });
    await time.sees(async () => expect(await readFile(asked, "utf8")).toBe("--background\n"), 250, Infinity);
    // It has let go of the files, so the Core that window process starts puts the restore in place.
    await expect(stat(join(dir, "core.json"))).rejects.toMatchObject({ code: "ENOENT" });
    expect((await stat(join(dir, "restore-pending"))).isDirectory()).toBe(true);
  });

  it("opens without a part that fails to start and names it in Diagnostics, then stops everything", async () => {
    const time = pretendTime();
    const core = createCore({
      dataRoot: dir,
      app: { version: "1.5.0-test" },
      clock: time.clock,
      secrets: createMemorySecretStore(),
      twitchClientId: null,
      http: createFakeTwitch(time.clock),
      connectWebSocket: () => {
        throw new Error("no live event connection in this test");
      },
      overlayPort: 0,
    });
    startFailure.streamStatus = startFailure.wheels = true;
    cleanup.push(() => {
      startFailure.streamStatus = startFailure.wheels = false;
      return core.stop();
    });

    expect(await time.during(core.start())).toBe("started");
    const client = connect(core.endpoint);
    const health = await client.request("diagnostics.getHealth", {});
    expect(health.checks.find((c) => c.name === "ShowSteward itself")).toMatchObject({
      state: "failed",
      reason: expect.stringMatching(/did not start: Wheels, Stream status\./) as unknown,
    });
    // What starts after the wheels started all the same.
    expect(await client.request("giveaways.get", {})).toMatchObject({ saved: [] });
    await time.during(core.stop());

    expect(core.overlayAddress()).toBeNull();
    const refused = await new Promise<boolean>((resolve) => {
      const socket = netConnect(core.endpoint);
      socket.once("connect", () => {
        socket.destroy();
        resolve(false);
      });
      socket.once("error", () => resolve(true));
    });
    expect(refused).toBe(true); // the IPC server is closed
    const log = await readFile(join(dir, "logs", (await readdir(join(dir, "logs")))[0]!), "utf8");
    expect(log).toContain("rule engine stopped");
    expect(log).toContain("Core stopped");
  });

  it("stops the rules before the parts they use", async () => {
    const time = pretendTime();
    const core = createCore({
      dataRoot: dir,
      app: { version: "1.5.0-test" },
      clock: time.clock,
      secrets: createMemorySecretStore(),
      twitchClientId: null,
      http: createFakeTwitch(time.clock),
      connectWebSocket: () => {
        throw new Error("no live event connection in this test");
      },
      overlayPort: 0,
    });
    cleanup.push(() => core.stop());
    await time.during(core.start());
    await time.during(core.stop());
    const log = await readFile(join(dir, "logs", (await readdir(join(dir, "logs")))[0]!), "utf8");
    expect(log.indexOf("rule engine stopped")).toBeGreaterThan(-1);
    expect(log.indexOf("the wheels are closing")).toBeGreaterThan(log.indexOf("rule engine stopped"));
  });

  it("plays music through its page: holding to lower, muting and panic reach it, the window process is asked for the Listen player, and says why a tone can't be heard", async () => {
    const musicPageDir = join(dir, "music-page");
    await mkdir(musicPageDir);
    await writeFile(join(musicPageDir, "index.html"), "<!doctype html><title>music</title>");
    const time = pretendTime();
    const core = createCore({
      dataRoot: dir,
      app: { version: "1.5.0-test" },
      clock: time.clock,
      secrets: createMemorySecretStore(),
      twitchClientId: null,
      http: createFakeTwitch(time.clock),
      connectWebSocket: () => {
        throw new Error("no live event connection in this test");
      },
      overlayPort: 0,
      musicPageDir,
    });
    cleanup.push(() => core.stop());
    expect(await time.during(core.start())).toBe("started");
    const client = connect(core.endpoint);
    const port = core.overlayAddress()!.port;
    expect((await fetch(`http://127.0.0.1:${port}/music/`)).status).toBe(200);
    const { address } = await new Promise<MusicRouting>((resolve) => client.subscribe("music.routing", resolve));
    const key = new URL(address!).searchParams.get("key")!;
    expect(address).toBe(`http://127.0.0.1:${port}/music/?key=${key}`);

    const page = new WebSocket(`ws://127.0.0.1:${port}/music-feed`, key, { headers: { Origin: `http://127.0.0.1:${port}` } });
    cleanup.push(() => page.close());
    const commands: { type: string; volume?: number; ducked?: boolean }[] = [];
    page.on("message", (data: Buffer) => {
      const message = JSON.parse(data.toString()) as { kind: string; command?: { type: string } };
      if (message.kind === "hello") page.send(JSON.stringify({ kind: "ready", protocolVersion: PROTOCOL_VERSION, client: "stream", page: "the-page-in-obs" }));
      if (message.command) commands.push(message.command);
    });
    await time.sees(() => expect(commands.map((c) => c.type)).toContain("idle"));
    const last = (type: string) => commands.findLast((c) => c.type === type);

    await client.request("remote.run", { action: "music.lower", down: true });
    await time.sees(() => expect(last("duck")).toEqual({ type: "duck", ducked: true }));
    await client.request("remote.run", { action: "music.lower", down: false });
    await time.sees(() => expect(last("duck")).toEqual({ type: "duck", ducked: false }));
    await client.request("remote.run", { action: "music.mute" });
    await time.sees(() => expect(last("volume")).toMatchObject({ volume: 0 }));
    await client.request("remote.run", { action: "music.mute" });
    await time.sees(() => expect(last("volume")!.volume).toBeGreaterThan(0));
    await client.request("panic.press", { from: "dashboard" });
    await time.sees(() => expect(last("volume")).toMatchObject({ volume: 0 }));

    const routing: MusicRouting = await new Promise((resolve) => client.subscribe("music.routing", resolve));
    expect(routing).toMatchObject({ source: "unknown", listening: false, problem: null });
    expect(await client.request("music.testTone", { output: "stream" })).toMatchObject({ ok: false });
    const wanted: (string | null)[] = [];
    client.subscribe("music.listenPlayer", ({ page: address }) => void wanted.push(address));
    await time.sees(() => expect(wanted).toEqual([null]));
    void client.request("music.testTone", { output: "listen" }).catch(() => undefined);
    await time.sees(() => expect(wanted.at(-1)).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:${port}/music/\\?key=${key}&listen=[0-9a-f-]{36}$`)));
  });

  it("starts a new install with just Alerts in its layout, and leaves one that was used before layouts with what it had", async () => {
    const time = pretendTime();
    const start = async (root: string) => {
      const core = createCore({
        dataRoot: root,
        app: { version: "1.5.0-test" },
        clock: time.clock,
        secrets: createMemorySecretStore(),
        twitchClientId: null,
        http: createFakeTwitch(time.clock),
        connectWebSocket: () => {
          throw new Error("no live event connection in this test");
        },
        overlayPort: 0,
      });
      cleanup.push(() => core.stop());
      expect(await time.during(core.start())).toBe("started");
      const client = connect(core.endpoint);
      const { layouts } = await client.request("overlayLayouts.get", {});
      return { core, client, layouts };
    };
    const fresh = await start(dir);
    // Decision 61: just Alerts, its own address, and a source for each layout from the start.
    // No overlay page in this test, so no address.
    const own = { id: "main", name: "Main", number: 1, address: null, obs: null, alerts: true, effects: true };
    expect(fresh.layouts).toEqual([{ ...own, widgets: 0 }]);
    expect((await fresh.client.request("overlayLayouts.get", {})).perLayout).toBe(true);
    await time.during(fresh.core.stop());

    // The same install as if from before: other settings saved, and the overlay never touched, so no file for it.
    const folder = join(dir, "settings");
    const files = await readdir(folder);
    expect(files).toContain("overlay-layout.json");
    for (const name of files.filter((f) => f.startsWith("overlay-layout"))) await rm(join(folder, name), { recursive: true });
    expect((await readdir(folder)).length).toBeGreaterThan(0);
    const before = await start(dir);
    expect(before.layouts).toEqual([{ ...own, widgets: 1 }]);
    expect((await before.client.request("overlayLayouts.get", {})).perLayout).toBe(false); // until the swap (S-O22)
    await time.during(before.core.stop());
  });
});
