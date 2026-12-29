/**
 * Errors nobody caught in the window process (Electron's main process). With no listener of its own,
 * Electron shows "A JavaScript error occurred in the main process" in a box, which a streamer could
 * get in the middle of a stream, and which a test run put on the owner's desktop instead of failing.
 * Electron leaves the box out once a program has its own listener, so this module listens, and:
 *   - writes the error, with its stack, to the window process's log (logs/window.log, beside the
 *     Core's, rotated, and redacted by the Core's own rules: tokens, passwords, keys, email addresses);
 *   - tells the Core once it is connected (app.windowFault), so it is in the Core's log and support
 *     bundle, and Diagnostics' "ShowSteward itself" row says something went wrong: never a pop-up;
 *   - in development, prints it to the console;
 *   - in a test run, appends it to the file SHOWSTEWARD_TEST_FAULTS names, which the suites read after
 *     each test so the test that caused it fails with its stack (fault-file.ts).
 * The process carries on, as it does after Electron's box. No part of this ever throws: an error inside
 * an uncaughtException listener would end the process.
 */
import { appendFileSync } from "node:fs";
import type { LogStorage, Redactor } from "@showsteward/core/log-files";
import { WINDOW_FAULT_LIMITS, type WindowFault, type WindowFaultKind } from "@showsteward/protocol";
import type { TestFault } from "./fault-file.js";

/** At most this many faults a minute are written and sent: one thrown by a timer must not fill the log. */
export const FAULTS_PER_MINUTE = 20;
/** Faults kept for the Core while it is not connected yet (the oldest go first). */
export const KEPT_FOR_CORE = 5;
/** A log line is cut to this, as the Core's are. */
const MAX_LINE_BYTES = 32 * 1024;

/** The two events of Node's `process` this listens to. */
export interface FaultProcess {
  on(event: "uncaughtException", listener: (error: Error) => void): unknown;
  on(event: "unhandledRejection", listener: (reason: unknown) => void): unknown;
}

export interface FaultHandlerDeps {
  process: FaultProcess;
  redactor: Redactor;
  /** The window's log files (createFileLogStorage with the Core's WINDOW_LOG_FILES, which support bundles read); null for none. */
  storage: LogStorage | null;
  now?: () => Date;
  /** Development: each fault printed whole. */
  echo?: (text: string) => void;
  /** Test runs only: each fault is also appended here at once, one JSON line each. */
  testFile?: string;
}

export interface FaultHandler {
  /** The Core to tell, once connected; faults kept from before are sent then. null: the Core went. */
  tellCore(send: ((fault: WindowFault) => Promise<unknown>) | null): void;
  /** What the listeners do with an error. Never throws. */
  record(kind: WindowFaultKind, error: unknown): void;
  /** Something that failed and was dealt with: a line in the window's log, and nothing in Diagnostics. Never throws. */
  note(message: string, error: unknown): void;
}

const KIND_WORDS: Readonly<Record<WindowFaultKind, string>> = {
  exception: "uncaught exception",
  rejection: "unhandled promise rejection",
  page: "lost a window's page",
};

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

const errorLike = (value: unknown): value is Error =>
  typeof value === "object" && value !== null && typeof (value as Error).message === "string" && typeof (value as Error).name === "string";

/** The error as the Core is told it: redacted, and cut to the contract's limits. Never throws. */
export function describeFault(kind: WindowFaultKind, error: unknown, redactor: Redactor): WindowFault {
  try {
    return describe(kind, error, redactor);
  } catch {
    // Something that throws when read (a hostile object): still a fault, said plainly.
    return { kind, name: "Unreadable", message: "Something was thrown that could not be read.", stack: null };
  }
}

function describe(kind: WindowFaultKind, error: unknown, redactor: Redactor): WindowFault {
  if (errorLike(error)) {
    return {
      kind,
      name: clip(redactor.string(error.name || "Error"), WINDOW_FAULT_LIMITS.name),
      message: clip(redactor.string(error.message), WINDOW_FAULT_LIMITS.message),
      stack: typeof error.stack === "string" && error.stack ? clip(redactor.string(error.stack), WINDOW_FAULT_LIMITS.stack) : null,
    };
  }
  // A rejection can carry anything: say what it was.
  let text: string;
  try {
    text = typeof error === "string" ? error : (JSON.stringify(redactor.value(error)) ?? String(error));
  } catch {
    text = Object.prototype.toString.call(error);
  }
  return {
    kind,
    name: error === null ? "null" : typeof error,
    message: clip(redactor.string(text), WINDOW_FAULT_LIMITS.message),
    stack: null,
  };
}

/** Listens on `deps.process` from now on. Call it as early as the window process can. */
export function startFaultHandler(deps: FaultHandlerDeps): FaultHandler {
  const now = deps.now ?? (() => new Date());
  const recent: number[] = [];
  let leftOut = 0;
  let core: ((fault: WindowFault) => Promise<unknown>) | null = null;
  const kept: WindowFault[] = [];

  const quietly = (task: () => void): void => {
    try {
      task();
    } catch {
      // Nothing here may throw (see the top of this file).
    }
  };

  const send = (fault: WindowFault): void => {
    if (!core) {
      kept.push(fault);
      if (kept.length > KEPT_FOR_CORE) kept.shift();
      return;
    }
    void core(fault).catch(() => undefined); // it is in the window's log all the same
  };

  const writeLog = (level: "error" | "warn", message: string, error: unknown, fault: WindowFault, time: Date): void => {
    if (!deps.storage) return;
    const entry = {
      time: time.toISOString(),
      level,
      scope: "window",
      message,
      fields: { error: deps.redactor.value(error), ...(leftOut > 0 ? { leftOut } : {}) },
    };
    let line = JSON.stringify(entry);
    if (Buffer.byteLength(line) > MAX_LINE_BYTES) line = JSON.stringify({ ...entry, fields: { error: fault, truncated: true } });
    void deps.storage.append([line]).catch((err: unknown) => quietly(() => deps.echo?.(`The window's log could not be written: ${String(err)}`)));
  };

  const record = (kind: WindowFaultKind, error: unknown): void =>
    quietly(() => {
      const time = now();
      const fault = describeFault(kind, error, deps.redactor);
      // A test run hears of every one, whatever the rate.
      if (deps.testFile) {
        const line: TestFault = { ...fault, time: time.toISOString() };
        const file = deps.testFile;
        quietly(() => appendFileSync(file, `${JSON.stringify(line)}\n`, "utf8"));
      }
      quietly(() => deps.echo?.(`Window process ${KIND_WORDS[kind]}; carrying on: ${fault.stack ?? `${fault.name}: ${fault.message}`}`));
      const at = time.getTime();
      while (recent.length > 0 && at - recent[0]! >= 60_000) recent.shift();
      if (recent.length >= FAULTS_PER_MINUTE) {
        leftOut++;
        return;
      }
      recent.push(at);
      quietly(() => writeLog("error", `Window process ${KIND_WORDS[kind]}; carrying on`, error, fault, time));
      leftOut = 0;
      quietly(() => send(fault));
    });

  deps.process.on("uncaughtException", (error) => record("exception", error));
  deps.process.on("unhandledRejection", (reason) => record("rejection", reason));

  return {
    record,
    note: (message, error) => quietly(() => writeLog("warn", message, error, describeFault("exception", error, deps.redactor), now())),
    tellCore(next) {
      core = next;
      if (core) for (const fault of kept.splice(0)) quietly(() => send(fault));
    },
  };
}
