import os from "node:os";
import type { Clock, Logger } from "../ports/index.js";
import { buildSupportBundle, type BundleManifest } from "./bundle.js";
import { createHealthRegistry, type HealthCheck, type HealthReport } from "./health.js";
import { createRedactor } from "./redact.js";
import { createRing } from "./ring.js";
import { createFileLogStorage, WINDOW_LOG_FILES, type LogStorage } from "./storage.js";

export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

/** One log line, after redaction. Written to disk as one JSON object per line. */
export interface LogEntry {
  /** ISO 8601, from the injected Clock. */
  time: string;
  level: LogLevel;
  /** Module path, e.g. "core.settings". */
  scope: string;
  message: string;
  fields?: Record<string, unknown>;
}

export interface AppInfo {
  /** Defaults to "ShowSteward". */
  name?: string;
  version: string;
  channel?: string;
  build?: string;
}

export interface DiagnosticsDeps {
  /** Folder for log files. null: memory only (the ring buffer). Ignored when `storage` is given. */
  logDir: string | null;
  clock: Clock;
  app: AppInfo;
  /** Lowest level kept. Default "info". Change later with setLevel. */
  minLevel?: LogLevel;
  /** Development: true prints each entry to the console; a function receives each entry. */
  echo?: boolean | ((entry: LogEntry) => void);
  /** Replaces the file storage (tests pass an in-memory fake). */
  storage?: LogStorage;
  /**
   * The window process's log (WINDOW_LOG_FILES in logDir), read for support bundles only. Default: those files when
   * logDir is given and `storage` is not; tests pass a fake, or null.
   */
  windowLog?: LogStorage | null;
  /** File rotation. Defaults: 1 MiB per file, 5 files. */
  rotation?: { maxFileBytes?: number; maxFiles?: number };
  /** Entries kept in memory for the in-app log view and as the fallback. Default 1000. */
  ringSize?: number;
  /** How long entries wait in the write buffer. Default 250 ms. Errors flush at once. */
  flushIntervalMs?: number;
  /** After a write failure, how long to wait before trying the disk again. Default 60 s. */
  retryAfterMs?: number;
  /** Root scope name. Default "core". */
  scope?: string;
  /** OS facts for the bundle. Default reads node:os (never host or user name). Tests pass a fixed object. */
  systemInfo?: () => Record<string, unknown>;
}

export interface SupportBundleInput {
  /** Settings as the caller sees them. Diagnostics never reads settings itself. */
  settingsSnapshot?: unknown;
  /** Anything else worth including (current scene, connection states, ...). Redacted like the rest. */
  extra?: Record<string, unknown>;
  /** Full path to write to (e.g. from a save dialog). Default: the log folder. */
  filePath?: string;
  /** false: build the text only, write nothing. Default true. */
  save?: boolean;
}

export interface SupportBundle {
  fileName: string;
  /** Where it was written, or null when not saved (memory-only, save: false, or the write failed). */
  path: string | null;
  /** The whole file as text, so the app can show it before the user sends it. */
  content: string;
  manifest: BundleManifest;
  /** Plain-English reason when saving failed. */
  saveError?: string;
}

export interface Diagnostics {
  /** The real Logger port. Never throws, never blocks on disk. */
  logger: Logger;
  setLevel(level: LogLevel): void;
  /** Scrub this exact value from every later log entry and bundle. Call it whenever a secret is loaded or saved. */
  registerSecret(value: string | null | undefined): void;
  /** Redact any value the same way logs are (for error text shown in the UI, for example). */
  redact(value: unknown): unknown;
  /** Newest entries in memory, oldest first. */
  recent(limit?: number): LogEntry[];
  /** Called for every entry written from now on. Returns an unsubscribe function. */
  subscribe(listener: (entry: LogEntry) => void): () => void;
  /** Register a named health check. Returns a function that removes it. */
  registerHealth(name: string, check: HealthCheck): () => void;
  health(): HealthReport[];
  createSupportBundle(input?: SupportBundleInput): Promise<SupportBundle>;
  /** Write everything buffered so far. Never rejects. */
  flush(): Promise<void>;
  /** Flush and stop the timer. Later entries still reach memory and subscribers, not disk. */
  close(): Promise<void>;
}

const MAX_LINE_BYTES = 32 * 1024;
const MAX_PENDING_LINES = 5000;

const describeError = (err: unknown): string => (err instanceof Error ? `${(err as NodeJS.ErrnoException).code ?? err.name}: ${err.message}` : String(err));

function defaultSystemInfo(): Record<string, unknown> {
  const mb = (bytes: number): number => Math.round(bytes / (1024 * 1024));
  return {
    platform: process.platform,
    arch: process.arch,
    osRelease: os.release(),
    osVersion: os.version(),
    node: process.versions.node,
    electron: process.versions.electron ?? null,
    chrome: process.versions.chrome ?? null,
    cpus: os.cpus().length,
    totalMemoryMB: mb(os.totalmem()),
    freeMemoryMB: mb(os.freemem()),
    processUptimeSeconds: Math.round(process.uptime()),
    locale: Intl.DateTimeFormat().resolvedOptions().locale,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

export function createDiagnostics(deps: DiagnosticsDeps): Diagnostics {
  const { clock } = deps;
  const productName = deps.app.name ?? "ShowSteward";
  const redactor = createRedactor();
  const ring = createRing<LogEntry>(deps.ringSize ?? 1000);
  const healthRegistry = createHealthRegistry((text) => redactor.string(text));
  const storage: LogStorage | null = deps.storage ?? (deps.logDir ? createFileLogStorage({ dir: deps.logDir, ...deps.rotation }) : null);
  const windowLog: LogStorage | null =
    deps.windowLog !== undefined ? deps.windowLog : !deps.storage && deps.logDir ? createFileLogStorage({ dir: deps.logDir, ...WINDOW_LOG_FILES }) : null;
  const flushIntervalMs = deps.flushIntervalMs ?? 250;
  const retryAfterMs = deps.retryAfterMs ?? 60_000;
  const echo =
    deps.echo === true
      ? (e: LogEntry) =>
          (e.level === "error" || e.level === "warn" ? console.error : console.log)(
            `${e.time} ${e.level.toUpperCase()} [${e.scope}] ${e.message}`,
            e.fields ?? "",
          )
      : typeof deps.echo === "function"
        ? deps.echo
        : null;

  let minLevel = LEVELS[deps.minLevel ?? "info"];
  let pending: string[] = [];
  let dropped = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chain: Promise<void> = Promise.resolve();
  let closed = false;
  let writeError: string | null = null;
  let retryAt = 0;

  healthRegistry.register("logs", () => {
    if (!storage) return { state: "degraded", reason: "Logs are kept in memory only (no log folder)." };
    if (writeError) return { state: "degraded", reason: `Can't write log files (${writeError}); keeping recent logs in memory only.` };
    return { state: "ok", reason: "Writing log files." };
  });

  function record(level: LogLevel, scope: string, message: unknown, fields: unknown): void {
    try {
      if (LEVELS[level] < minLevel) return;
      const entry: LogEntry = { time: clock.now().toISOString(), level, scope, message: redactor.string(String(message)) };
      if (fields !== undefined && fields !== null) {
        const value = redactor.value(fields);
        entry.fields = typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : { value };
      }
      let line = JSON.stringify(entry);
      if (Buffer.byteLength(line) > MAX_LINE_BYTES) {
        entry.message = entry.message.slice(0, 2000);
        entry.fields = { truncated: true, originalBytes: Buffer.byteLength(line) };
        line = JSON.stringify(entry);
      }
      ring.push(entry);
      if (echo) echo(entry);
      queue(line, level);
    } catch {
      // Logging must never throw into the caller.
    }
  }

  function queue(line: string, level: LogLevel): void {
    if (!storage || closed) return;
    if (writeError && clock.now().getTime() < retryAt) {
      dropped++; // the ring buffer still holds it
      return;
    }
    pending.push(line);
    if (pending.length > MAX_PENDING_LINES) {
      pending.shift();
      dropped++;
    }
    if (level === "error" || pending.length >= 200) schedule(0);
    else schedule(flushIntervalMs);
  }

  function schedule(ms: number): void {
    if (timer && ms > 0) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, ms);
    timer.unref?.();
  }

  async function writePending(): Promise<void> {
    if (!storage || pending.length === 0) return;
    const lines = pending;
    pending = [];
    if (dropped > 0) {
      const note: LogEntry = {
        time: clock.now().toISOString(),
        level: "warn",
        scope: "diagnostics",
        message: `${dropped} log entries were not written to disk`,
      };
      lines.unshift(JSON.stringify(note));
    }
    try {
      await storage.append(lines);
      dropped = 0;
      if (writeError) {
        writeError = null;
        record("info", "diagnostics", "Log files are being written again", undefined);
      }
    } catch (err) {
      const first = writeError === null;
      writeError = describeError(err);
      retryAt = clock.now().getTime() + retryAfterMs;
      dropped += lines.length;
      if (first) record("warn", "diagnostics", "Can't write log files; keeping recent logs in memory only", { error: err, folder: storage.location });
    }
  }

  function flush(): Promise<void> {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    chain = chain.then(writePending, writePending).catch(() => undefined);
    return chain;
  }

  const makeLogger = (scope: string): Logger => ({
    debug: (message, fields) => record("debug", scope, message, fields),
    info: (message, fields) => record("info", scope, message, fields),
    warn: (message, fields) => record("warn", scope, message, fields),
    error: (message, fields) => record("error", scope, message, fields),
    child: (name) => makeLogger(`${scope}.${name}`),
  });

  const appInfo = (): Record<string, unknown> => ({ name: productName, ...deps.app });

  return {
    logger: makeLogger(deps.scope ?? "core"),
    setLevel(level) {
      minLevel = LEVELS[level];
    },
    registerSecret: (value) => redactor.addSecret(value),
    redact: (value) => redactor.value(value),
    recent: (limit) => ring.items(limit),
    subscribe: (listener) => ring.subscribe(listener),
    registerHealth: (name, check) => healthRegistry.register(name, check),
    health: () => healthRegistry.list(),

    async createSupportBundle(input = {}) {
      await flush();
      let logs: readonly (string | object)[] = ring.items();
      let logSource: "files" | "memory" = "memory";
      if (storage && !writeError) {
        try {
          logs = await storage.readLines();
          logSource = "files";
        } catch {
          // fall back to memory
        }
      }
      // The window process's errors: its own files, read only. A line it is still writing comes in as unparsed.
      let windowLogs: readonly string[];
      try {
        windowLogs = windowLog ? await windowLog.readLines() : [];
      } catch (err) {
        windowLogs = [
          JSON.stringify({
            time: clock.now().toISOString(),
            level: "warn",
            scope: "diagnostics",
            message: `The window log could not be read (${describeError(err)})`,
          }),
        ];
      }
      let system: Record<string, unknown>;
      try {
        system = (deps.systemInfo ?? defaultSystemInfo)();
      } catch (err) {
        system = { error: describeError(err) };
      }
      const built = buildSupportBundle({
        now: clock.now(),
        productName,
        app: appInfo(),
        system,
        health: healthRegistry.list(),
        settingsSnapshot: input.settingsSnapshot,
        extra: input.extra,
        logs,
        logSource,
        windowLogs,
        redactor,
      });
      const result: SupportBundle = { ...built, path: null };
      if (input.save === false) return result;
      if (!storage && !input.filePath) {
        result.saveError = "There is no log folder to save the bundle in; save the text instead.";
        return result;
      }
      try {
        const target = storage ?? createFileLogStorage({ dir: "." });
        result.path = await target.writeBundle(built.fileName, built.content, input.filePath);
        record("info", "diagnostics", "Support bundle created", {
          path: result.path,
          logEntries: built.manifest.contents.find((c) => c.section === "logs")?.count,
        });
      } catch (err) {
        result.saveError = redactor.string(`Couldn't save the support bundle: ${describeError(err)}`);
      }
      return result;
    },

    flush,
    async close() {
      await flush();
      closed = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
