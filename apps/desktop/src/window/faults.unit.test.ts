/**
 * Errors nobody caught in the window process (faults.ts): never Electron's error box, always in the
 * log with the stack, redacted as the Core's log is, told to the Core, and the process carries on.
 * The test-run file and the suites' check of it are fault-file.ts.
 */
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRedactor, type LogStorage } from "@showsteward/core/log-files";
import { WINDOW_FAULT_LIMITS, windowFaultSchema, type WindowFault } from "@showsteward/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { faultFailure, readFaultFile } from "./fault-file.js";
import { describeFault, FAULTS_PER_MINUTE, KEPT_FOR_CORE, startFaultHandler, type FaultProcess } from "./faults.js";
import type { WebContents } from "electron";
import { pageOf } from "./page-of.js";

/**
 * Node's process as Electron leaves it: Electron's own listener shows its box only when it is the only
 * listener (lib/browser/init.ts), which is what put the box on the owner's screen.
 */
function electronProcess(): { process: FaultProcess & EventEmitter; boxes: string[] } {
  const emitter = new EventEmitter();
  const boxes: string[] = [];
  emitter.on("uncaughtException", (error: Error) => {
    if (emitter.listenerCount("uncaughtException") > 1) return;
    boxes.push(`A JavaScript error occurred in the main process\nUncaught Exception:\n${error.stack}`);
  });
  return { process: emitter, boxes };
}

function memoryStorage(): LogStorage & { lines: string[] } {
  const lines: string[] = [];
  return {
    location: null,
    lines,
    append: (more) => (lines.push(...more), Promise.resolve()),
    readLines: () => Promise.resolve(lines),
    writeBundle: () => Promise.reject(new Error("no")),
  };
}

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
const secretMessage = "Cannot load https://example.com/cb?access_token=abc123def456ghi789 for streamer@example.com";

let dir: string | null = null;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = null;
});

describe("the window process's fault handler", () => {
  it("writes down what failed and was dealt with, redacted, and tells Diagnostics nothing", () => {
    const { process } = electronProcess();
    const storage = memoryStorage();
    const told: WindowFault[] = [];
    const handler = startFaultHandler({ process, redactor: createRedactor(), storage });
    handler.tellCore((fault) => (told.push(fault), Promise.resolve()));
    handler.note("Update check failed", new Error(`404 latest.yml. ${secretMessage}`));
    expect(JSON.parse(storage.lines[0]!)).toMatchObject({ level: "warn", scope: "window", message: "Update check failed" });
    expect(storage.lines[0]).toContain("404 latest.yml");
    expect(storage.lines[0]).not.toContain("abc123def456ghi789");
    expect(told).toEqual([]);
  });

  it("shows no box, writes the error with its stack to the log, redacted, and carries on", async () => {
    const { process, boxes } = electronProcess();
    // Without the handler, the fake shows the box, as Electron did.
    process.emit("uncaughtException", new Error("before"));
    expect(boxes).toHaveLength(1);
    boxes.length = 0;

    const storage = memoryStorage();
    const echoed: string[] = [];
    startFaultHandler({ process, redactor: createRedactor(), storage, now: () => new Date("2026-12-22T21:00:00Z"), echo: (t) => echoed.push(t) });
    const error = new TypeError(secretMessage);
    process.emit("uncaughtException", error);
    await flush();

    expect(boxes).toEqual([]);
    expect(storage.lines).toHaveLength(1);
    const entry = JSON.parse(storage.lines[0]!) as {
      time: string;
      level: string;
      scope: string;
      message: string;
      fields: { error: { name: string; message: string; stack: string } };
    };
    expect([entry.time, entry.level, entry.scope, entry.message]).toEqual([
      "2026-12-22T21:00:00.000Z",
      "error",
      "window",
      "Window process uncaught exception; carrying on",
    ]);
    expect(entry.fields.error.name).toBe("TypeError");
    expect(entry.fields.error.stack).toMatch(/^TypeError: .*\n\s+at /);
    expect(entry.fields.error.stack).toContain("faults.unit.test.ts");
    // The Core's redaction rules: no token, no email address, in any part.
    expect(storage.lines[0]).not.toContain("abc123def456ghi789");
    expect(storage.lines[0]).not.toContain("streamer@example.com");
    expect(entry.fields.error.message).toBe("Cannot load https://example.com/cb?access_token=[redacted] for [redacted:email]");
    expect(echoed[0]).toContain("Window process uncaught exception; carrying on: TypeError: Cannot load");
  });

  it("handles a rejection, what was rejected with need not be an Error", async () => {
    const { process, boxes } = electronProcess();
    const storage = memoryStorage();
    const sent: WindowFault[] = [];
    const handler = startFaultHandler({ process, redactor: createRedactor(), storage });
    handler.tellCore((fault) => (sent.push(fault), Promise.resolve(null)));
    process.emit("unhandledRejection", new Error("the Core went"));
    process.emit("unhandledRejection", { code: 7, password: "hunter22hunter22" });
    process.emit("unhandledRejection", undefined);
    await flush();
    expect(boxes).toEqual([]);
    expect(sent.map((f) => [f.kind, f.name, f.message])).toEqual([
      ["rejection", "Error", "the Core went"],
      ["rejection", "object", '{"code":7,"password":"[redacted:secret]"}'],
      ["rejection", "undefined", "undefined"],
    ]);
    expect(sent[0]!.stack).toMatch(/^Error: the Core went\n\s+at /);
    expect(sent[1]!.stack).toBeNull();
    expect(storage.lines.map((l) => (JSON.parse(l) as { message: string }).message)).toEqual(
      Array(3).fill("Window process unhandled promise rejection; carrying on"),
    );
  });

  it("tells the Core what it kept from before it was connected (the newest few), and a refusal changes nothing", async () => {
    const { process } = electronProcess();
    const handler = startFaultHandler({ process, redactor: createRedactor(), storage: null });
    for (let i = 1; i <= KEPT_FOR_CORE + 2; i++) process.emit("uncaughtException", new Error(`early ${i}`));
    const sent: string[] = [];
    handler.tellCore((fault) => {
      sent.push(fault.message);
      return Promise.reject(new Error("the Core is stopping"));
    });
    expect(sent).toEqual(Array.from({ length: KEPT_FOR_CORE }, (_, i) => `early ${i + 3}`));
    process.emit("uncaughtException", new Error("later"));
    await flush();
    expect(sent.at(-1)).toBe("later");
    // The Core went: kept again until it is back.
    handler.tellCore(null);
    process.emit("uncaughtException", new Error("while away"));
    expect(sent.at(-1)).toBe("later");
  });

  it("never throws, whatever fails inside it: a throw there would end the process", () => {
    const { process, boxes } = electronProcess();
    const storage: LogStorage = {
      location: null,
      append: () => {
        throw new Error("disk");
      },
      readLines: () => Promise.resolve([]),
      writeBundle: () => Promise.reject(new Error("no")),
    };
    const handler = startFaultHandler({
      process,
      redactor: createRedactor(),
      storage,
      echo: () => {
        throw new Error("no console");
      },
      testFile: path.join(tmpdir(), "no-such-folder-here", "x", "faults.jsonl"),
    });
    handler.tellCore(() => {
      throw new Error("not connected");
    });
    const hostile = new Proxy(
      {},
      {
        get: () => {
          throw new Error("hostile");
        },
      },
    );
    expect(() => process.emit("uncaughtException", new Error("one"))).not.toThrow();
    expect(() => process.emit("unhandledRejection", hostile)).not.toThrow();
    expect(boxes).toEqual([]);
  });

  it("writes at most FAULTS_PER_MINUTE a minute, then says how many it left out; a test run hears of every one", async () => {
    dir = mkdtempSync(path.join(tmpdir(), "showsteward-faults-"));
    const testFile = path.join(dir, "faults.jsonl");
    let now = new Date("2026-12-22T21:00:00Z").getTime();
    const { process } = electronProcess();
    const storage = memoryStorage();
    const sent: string[] = [];
    const handler = startFaultHandler({ process, redactor: createRedactor(), storage, now: () => new Date(now), testFile });
    handler.tellCore((fault) => (sent.push(fault.message), Promise.resolve(null)));
    for (let i = 0; i < FAULTS_PER_MINUTE + 5; i++) process.emit("uncaughtException", new Error(`tick ${i}`));
    await flush();
    expect(storage.lines).toHaveLength(FAULTS_PER_MINUTE);
    expect(sent).toHaveLength(FAULTS_PER_MINUTE);
    expect(readFaultFile(testFile).faults).toHaveLength(FAULTS_PER_MINUTE + 5);
    now += 60_000;
    process.emit("uncaughtException", new Error("a minute on"));
    await flush();
    expect(storage.lines).toHaveLength(FAULTS_PER_MINUTE + 1);
    expect((JSON.parse(storage.lines.at(-1)!) as { fields: { leftOut?: number } }).fields.leftOut).toBe(5);
  });

  it("cuts what it sends to the contract's limits, so the Core never refuses it", () => {
    const error = new Error("m".repeat(WINDOW_FAULT_LIMITS.message + 50));
    error.name = "N".repeat(WINDOW_FAULT_LIMITS.name + 50);
    error.stack = `${"s".repeat(WINDOW_FAULT_LIMITS.stack + 50)}`;
    const fault = describeFault("exception", error, createRedactor());
    expect(windowFaultSchema.safeParse(fault).success).toBe(true);
    expect(fault.message.length).toBeLessThanOrEqual(WINDOW_FAULT_LIMITS.message);
  });
});

describe("the suites' check of the test-run file", () => {
  it("reads only what is new and whole, and fails with every stack", () => {
    dir = mkdtempSync(path.join(tmpdir(), "showsteward-faults-"));
    const testFile = path.join(dir, "faults.jsonl");
    expect(readFaultFile(testFile)).toEqual({ faults: [], next: 0 });
    const { process } = electronProcess();
    startFaultHandler({ process, redactor: createRedactor(), storage: null, testFile, now: () => new Date("2026-12-22T21:00:00Z") });
    process.emit("uncaughtException", new TypeError("Cannot read properties of undefined (reading 'isDestroyed')"));
    const first = readFaultFile(testFile);
    expect(first.faults.map((f) => [f.kind, f.name, f.time])).toEqual([["exception", "TypeError", "2026-12-22T21:00:00.000Z"]]);
    expect(readFaultFile(testFile, first.next)).toEqual({ faults: [], next: first.next });
    process.emit("unhandledRejection", new Error("second"));
    const second = readFaultFile(testFile, first.next);
    expect(second.faults.map((f) => f.message)).toEqual(["second"]);

    expect(faultFailure([])).toBeNull();
    const failure = faultFailure([...first.faults, ...second.faults])!;
    expect(failure.message).toMatch(/^The window process had 2 errors nobody caught/);
    expect(failure.message).toContain(`Uncaught exception at 2026-12-22T21:00:00.000Z:\n${first.faults[0]!.stack}`);
    expect(failure.message).toContain(`Unhandled promise rejection at 2026-12-22T21:00:00.000Z:\n${second.faults[0]!.stack}`);
  });
});

describe("pageOf", () => {
  it("is null once a window's or view's page has gone, without reading a destroyed window's page", () => {
    const page = (destroyed: boolean) => ({ isDestroyed: () => destroyed }) as unknown as WebContents;
    const live = page(false);
    expect(pageOf({ webContents: live })).toBe(live);
    expect(pageOf({ webContents: live, isDestroyed: () => false })).toBe(live);
    expect(pageOf({ webContents: page(true) })).toBeNull();
    // Electron's view after its window closed: the page reads as undefined.
    expect(pageOf({ webContents: undefined as unknown as WebContents })).toBeNull();
    expect(pageOf({ webContents: null as unknown as WebContents, isDestroyed: () => false })).toBeNull();
    const destroyedWindow = {
      isDestroyed: () => true,
      get webContents(): WebContents {
        throw new TypeError("Object has been destroyed");
      },
    };
    expect(pageOf(destroyedWindow)).toBeNull();
    expect(pageOf(null)).toBeNull();
  });
});
