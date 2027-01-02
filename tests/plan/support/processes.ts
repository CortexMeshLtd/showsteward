/**
 * Every program a test run starts is stopped on every way out (lesson 249): by the test, by the run's end, and for a
 * run that was cut short by the watcher beside it (run-watch.ts) or the next run in the same checkout. Used by the plan
 * suite (support/app.ts, run-guard.ts) and by the integration and end-to-end tests that start Electron or the Core
 * (vitest.config.ts's globalSetup).
 *
 * How a run knows what is its own:
 *   - A run has an id, `<checkout key>.<runner pid>.<runner start ms>`. It is live while a process with that pid,
 *     started no later than that time, is running; the key is a hash of the checkout's folder, so a run of another
 *     worktree is never taken for one of this checkout's.
 *   - Every window program a test starts gets `--showsteward-test-run=<id>` on its command line, and the window
 *     program passes it on to the Core it starts and to windows the Core opens (apps/desktop/src/main.ts, development
 *     builds only). So each of them says which run started it, even after the test process that started it is gone.
 *   - Each launch also writes a pid file in its sandbox (`test-processes/<pid>.json`), and the run lists its sandboxes
 *     in `node_modules/.cache/showsteward-test-runs/<id>.txt`. From those a later run finds the window program, the
 *     Core (the sandbox's core.json) and Chromium's helper processes (their `--user-data-dir` is in the sandbox).
 *
 * Only on Windows does anything look for leftovers (Get-CimInstance, built in). It never stops: the installed
 * ShowSteward (ShowSteward.exe), an Electron program from another folder, a process of another checkout or of a run
 * still going, or a window program or Core with no run's mark (`pnpm dev`'s, which is meant to stay running).
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { electronUnder, mainCheckout } from "../../../tools/electron-program.mjs";
import { realNow } from "./limits.js";

export const TEST_RUN_ARG = "--showsteward-test-run=";
/** The environment variable a run's id is handed to its workers in (Playwright and Vitest workers inherit it). */
const RUN_ENV = "SHOWSTEWARD_TEST_RUN";

/** One process, as Windows lists it. `exe` and `commandLine` are read only for electron.exe, node.exe and workerd.exe. */
export interface ProcessRow {
  pid: number;
  ppid: number;
  /** When it started, ms since 1970. */
  created: number;
  name: string;
  exe: string | null;
  commandLine: string | null;
}

/** A checkout (the main one or a worktree) and the Electron programs its tests run. */
export interface Checkout {
  root: string;
  /** A short hash of the root: the first part of every run id of this checkout. */
  key: string;
  /** Its own electron.exe and, in a worktree, the main checkout's, which the plan suite uses (support/paths.ts). */
  electrons: readonly string[];
}

/** One launch, as its pid file has it. */
export interface LaunchRecord {
  run: string;
  pid: number;
  /** When the pid file was written, ms: the process had started by then. */
  at: number;
  /** The data folder its Core writes core.json in. */
  data: string;
}

// ---- Paths and command lines (Windows rules; the pure parts run anywhere) --------------------------------------

/** For comparing Windows paths: one separator, no trailing one, one case. */
export const samePath = (p: string): string =>
  path.win32
    .normalize(p)
    .replace(/[\\/]+$/, "")
    .toLowerCase();

/** Is `inner` the folder `outer` or inside it? */
const within = (inner: string, outer: string): boolean => {
  const a = samePath(inner);
  const b = samePath(outer);
  return a === b || a.startsWith(`${b}\\`);
};

/** A command line split into its arguments as Windows programs do (CommandLineToArgvW's quoting and backslashes). */
export function splitCommandLine(line: string): string[] {
  const args: string[] = [];
  let current = "";
  let started = false;
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (c === "\\") {
      let slashes = 0;
      while (line[i] === "\\") {
        slashes++;
        i++;
      }
      if (line[i] === '"') {
        current += "\\".repeat(Math.floor(slashes / 2));
        if (slashes % 2 === 1) current += '"';
        else quoted = !quoted;
      } else {
        current += "\\".repeat(slashes);
        i--;
      }
      started = true;
    } else if (c === '"') {
      quoted = !quoted;
      started = true;
    } else if ((c === " " || c === "\t") && !quoted) {
      if (started) args.push(current);
      current = "";
      started = false;
    } else {
      current += c;
      started = true;
    }
  }
  if (started) args.push(current);
  return args;
}

export const checkoutKey = (root: string): string => createHash("sha1").update(samePath(root)).digest("hex").slice(0, 10);

export const runArg = (run: string): string => `${TEST_RUN_ARG}${run}`;

/** The runner's pid and start time in a run id, or null for one that is not of this checkout. */
export function runParts(run: string, checkout: Pick<Checkout, "key">): { pid: number; started: number } | null {
  const match = /^([0-9a-f]{10})\.(\d+)\.(\d+)$/.exec(run);
  if (!match || match[1] !== checkout.key) return null;
  return { pid: Number(match[2]), started: Number(match[3]) };
}

/** Is the run going on: its runner still running (the same process: started no later than the run)? */
export function runIsLive(run: string, checkout: Pick<Checkout, "key">, byPid: ReadonlyMap<number, ProcessRow>): boolean {
  const parts = runParts(run, checkout);
  if (!parts) return false;
  const runner = byPid.get(parts.pid);
  return !!runner && runner.created <= parts.started + 1_000;
}

const isElectronOf = (row: ProcessRow, checkout: Checkout): boolean =>
  row.name.toLowerCase() === "electron.exe" && !!row.exe && checkout.electrons.some((exe) => samePath(exe) === samePath(row.exe!));
const isNode = (row: ProcessRow): boolean => row.name.toLowerCase() === "node.exe" && !!row.exe && path.win32.basename(row.exe).toLowerCase() === "node.exe";

/**
 * The run of this checkout that started this process, read from its mark; null when it has none, or it is not one
 * of this checkout's Electron programs (or Node, for a Core run from source).
 */
export function markedRun(row: ProcessRow, checkout: Checkout): string | null {
  if (!row.commandLine || !(isElectronOf(row, checkout) || isNode(row))) return null;
  for (const arg of splitCommandLine(row.commandLine)) {
    if (!arg.startsWith(TEST_RUN_ARG)) continue;
    const run = arg.slice(TEST_RUN_ARG.length);
    return runParts(run, checkout) ? run : null;
  }
  return null;
}

/** This checkout's Core: its Electron program (or Node) running the Core's entry from this checkout. */
export function isCoreOf(row: ProcessRow, checkout: Checkout): boolean {
  if (!row.commandLine || !(isElectronOf(row, checkout) || isNode(row))) return false;
  const entries = [
    path.win32.join(checkout.root, "packages", "core", "dist", "app", "main.js"),
    path.win32.join(checkout.root, "packages", "core", "src", "app", "main.ts"),
  ].map(samePath);
  return splitCommandLine(row.commandLine).some((arg) => entries.includes(samePath(arg)));
}

/** This checkout's window program: its Electron program given this checkout's apps/desktop, not one of Chromium's helpers. */
export function isWindowOf(row: ProcessRow, checkout: Checkout): boolean {
  if (!row.commandLine || !isElectronOf(row, checkout)) return false;
  const args = splitCommandLine(row.commandLine);
  const app = samePath(path.win32.join(checkout.root, "apps", "desktop"));
  return !args.some((arg) => arg.startsWith("--type=")) && args.some((arg) => samePath(arg) === app);
}

/** One of Chromium's helpers (GPU, network, renderer) of a window program whose data folder is `data`. */
export function isHelperFor(row: ProcessRow, checkout: Checkout, data: string): boolean {
  if (!row.commandLine || !isElectronOf(row, checkout)) return false;
  const args = splitCommandLine(row.commandLine);
  const dir = args.find((arg) => arg.startsWith("--user-data-dir="))?.slice("--user-data-dir=".length);
  return args.some((arg) => arg.startsWith("--type=")) && !!dir && within(dir, data);
}

/** Cloudflare's runtime from this checkout's packages (the relay the plan and the relay's tests run). */
export const isWorkerdOf = (row: ProcessRow, checkout: Checkout): boolean =>
  row.name.toLowerCase() === "workerd.exe" && !!row.exe && within(row.exe, path.win32.join(checkout.root, "node_modules"));

/** What a dead run left: its launches' Core pids, read from their core.json files. */
export interface DeadLaunch extends LaunchRecord {
  corePids: readonly number[];
}

/**
 * The processes to stop: everything marked by a run of this checkout that has ended; what the pid files of ended
 * runs name, if it is still that process; and this checkout's workerd whose parent has gone. Pure.
 */
export function leftovers(rows: readonly ProcessRow[], checkout: Checkout, launches: readonly DeadLaunch[]): ProcessRow[] {
  const byPid = new Map(rows.map((row) => [row.pid, row]));
  const stop = new Map<number, ProcessRow>();
  for (const row of rows) {
    const run = markedRun(row, checkout);
    if (run && !runIsLive(run, checkout, byPid)) stop.set(row.pid, row);
    const parent = byPid.get(row.ppid);
    if (isWorkerdOf(row, checkout) && (!parent || parent.created > row.created)) stop.set(row.pid, row);
  }
  for (const launch of launches) {
    const parts = runParts(launch.run, checkout);
    if (!parts || runIsLive(launch.run, checkout, byPid)) continue;
    // Started during that run, and before its pid file was written: the same process, not a later one given its pid.
    const during = (row: ProcessRow): boolean => row.created >= parts.started - 1_000;
    const window = byPid.get(launch.pid);
    if (window && during(window) && window.created <= launch.at + 1_000 && isWindowOf(window, checkout)) stop.set(window.pid, window);
    for (const pid of launch.corePids) {
      const core = byPid.get(pid);
      if (core && during(core) && isCoreOf(core, checkout)) stop.set(core.pid, core);
    }
    for (const row of rows) if (during(row) && isHelperFor(row, checkout, launch.data)) stop.set(row.pid, row);
  }
  return [...stop.values()];
}

// ---- This computer -----------------------------------------------------------------------------------------------

/** This checkout: its own electron.exe and, in a worktree, the main checkout's (tools/electron-program.mjs), either of which its tests run. */
export function checkoutAt(root: string): Checkout {
  const main = mainCheckout(root);
  const electrons = [electronUnder(path.join(root, "apps", "desktop")), main ? electronUnder(path.join(main, "apps", "desktop")) : null]
    .filter((found): found is { exe: string; version: string } => !!found)
    .map((found) => found.exe);
  return { root: path.resolve(root), key: checkoutKey(root), electrons };
}

const LIST_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$named = @('electron.exe', 'node.exe', 'workerd.exe')
$rows = @(Get-CimInstance Win32_Process | ForEach-Object {
  $full = $named -contains $_.Name.ToLowerInvariant()
  [pscustomobject]@{
    pid = [int]$_.ProcessId
    ppid = [int]$_.ParentProcessId
    created = $(if ($_.CreationDate) { ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } else { 0 })
    name = [string]$_.Name
    exe = $(if ($full) { $_.ExecutablePath } else { $null })
    commandLine = $(if ($full) { $_.CommandLine } else { $null })
  }
})
ConvertTo-Json -InputObject $rows -Compress -Depth 2
`;

/** Every process on this computer (Windows only; elsewhere none). One call to PowerShell, about a second. */
export function listProcesses(): ProcessRow[] {
  if (process.platform !== "win32") return [];
  const encoded = Buffer.from(LIST_SCRIPT, "utf16le").toString("base64");
  const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 60_000,
  });
  const parsed = JSON.parse(out.trim() || "[]") as ProcessRow | ProcessRow[];
  return Array.isArray(parsed) ? parsed : [parsed];
}

/** A process a test started, or was told of: its pid, and a time by which it was running already. */
export interface Started {
  pid: number;
  /** ms since 1970. What runs under that pid and started later is another program: Windows soon gives a pid out again. */
  by: number;
}

/** Those of `started` that still run: the same process, never a later one given its pid. Pure. */
export const stillRunning = (rows: readonly ProcessRow[], started: readonly Started[]): ProcessRow[] =>
  rows.filter((row) => row.created > 0 && started.some((s) => s.pid === row.pid && row.created <= s.by));

/**
 * These processes and all they started, a parent before its children (on Windows ending a parent leaves its children running).
 * One that started before its "parent" is a child of whatever had that pid earlier, and is left alone. Pure.
 */
export function treesOf(rows: readonly ProcessRow[], roots: readonly ProcessRow[]): ProcessRow[] {
  const found = new Map(roots.map((row) => [row.pid, row]));
  for (const parent of found.values())
    for (const row of rows) if (row.ppid === parent.pid && row.created >= parent.created && row.pid !== parent.pid) found.set(row.pid, row);
  return [...found.values()];
}

function end(pid: number): void {
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // already gone
  }
}

/** Those of `started` that still run, asked of Windows (about a second). Elsewhere: those whose pid is in use. */
export const runningOf = (started: readonly Started[]): Started[] => {
  const inUse = started.filter(({ pid }) => alive(pid));
  if (process.platform !== "win32" || inUse.length === 0) return inUse;
  const rows = stillRunning(listProcesses(), inUse);
  return inUse.filter(({ pid }) => rows.some((row) => row.pid === pid));
};

/** Ends those of `started` that still run, with everything they started. At once, for exit handlers too, which cannot wait. */
export function stopStarted(started: readonly Started[]): void {
  const inUse = started.filter(({ pid }) => alive(pid));
  if (inUse.length === 0) return;
  if (process.platform !== "win32") return inUse.forEach(({ pid }) => end(pid));
  const rows = listProcesses();
  for (const row of treesOf(rows, stillRunning(rows, inUse))) end(row.pid);
}

export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The pid in a JSON file's `pid` field (core.json, core-starting.json), or null. */
export function pidInFile(file: string): number | null {
  try {
    const pid = (JSON.parse(readFileSync(file, "utf8")) as { pid?: unknown }).pid;
    return typeof pid === "number" && Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

const CORE_FILES = ["core.json", "core-starting.json"];
/** The Core pids a data folder names: the running one (core.json) and one part-way through starting. */
export const corePidsIn = (data: string): number[] => coresIn(data).map(({ pid }) => pid);
/** The same, each running by the time its file was written: one that crashed leaves its file, and its pid goes to another program. */
export const coresIn = (data: string): Started[] =>
  CORE_FILES.flatMap((name) => {
    const file = path.join(data, name);
    const pid = pidInFile(file);
    const by = statSync(file, { throwIfNoEntry: false })?.mtimeMs;
    return pid !== null && by !== undefined ? [{ pid, by }] : [];
  });

// ---- Runs ----------------------------------------------------------------------------------------------------------

const registryOf = (checkout: Checkout): string => path.join(checkout.root, "node_modules", ".cache", "showsteward-test-runs");
/** The file that lists a run's sandboxes; it is there until the run has ended and been cleaned up. */
export const runFileOf = (checkout: Checkout, run: string): string => path.join(registryOf(checkout), `${run}.txt`);

/** Starts a run in this process (the test runner's): later launches in it and in its workers carry its id. */
export function startRun(checkout: Checkout): string {
  const run = `${checkout.key}.${process.pid}.${Date.now()}`;
  mkdirSync(registryOf(checkout), { recursive: true });
  writeFileSync(runFileOf(checkout, run), "");
  process.env[RUN_ENV] = run;
  return run;
}

/** The run this process belongs to: the runner's (from the environment), or, with none, one of its own. */
export function currentRun(checkout: Checkout): string {
  const given = process.env[RUN_ENV];
  return given && runParts(given, checkout) ? given : startRun(checkout);
}

/** Writes the pid file of a launch in its sandbox, and lists the sandbox under the run. Returns the pid file. */
export function recordLaunch(checkout: Checkout, run: string, launch: { sandbox: string; data: string; pid: number }): string {
  const dir = path.join(launch.sandbox, "test-processes");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${launch.pid}.json`);
  const record: LaunchRecord = { run, pid: launch.pid, at: realNow(), data: launch.data };
  writeFileSync(file, `${JSON.stringify(record)}\n`);
  mkdirSync(registryOf(checkout), { recursive: true });
  appendFileSync(runFileOf(checkout, run), `${launch.sandbox}\n`);
  return file;
}

/** The launch has been stopped: its pid file goes. */
export function forgetLaunch(file: string): void {
  rmSync(file, { force: true });
}

function launchesOf(checkout: Checkout, run: string): DeadLaunch[] {
  let sandboxes: string[];
  try {
    sandboxes = readFileSync(runFileOf(checkout, run), "utf8").split(/\r?\n/).filter(Boolean);
  } catch {
    return [];
  }
  const launches: DeadLaunch[] = [];
  for (const sandbox of new Set(sandboxes)) {
    const dir = path.join(sandbox, "test-processes");
    let files: string[];
    try {
      files = readdirSync(dir).filter((name) => name.endsWith(".json"));
    } catch {
      continue; // removed with its sandbox: stopped already
    }
    for (const name of files) {
      try {
        const record = JSON.parse(readFileSync(path.join(dir, name), "utf8")) as LaunchRecord;
        launches.push({ ...record, corePids: corePidsIn(record.data) });
      } catch {
        // half written: the process it names was still starting, and its mark finds it
      }
    }
  }
  return launches;
}

/**
 * Stops what runs of this checkout that have ended left running, `ending` (this process's own run, at its end)
 * included, and forgets those runs. Windows only; elsewhere each launch's own clean-up is all there is.
 */
export function sweep(checkout: Checkout, options: { ending?: string } = {}): ProcessRow[] {
  if (process.platform !== "win32") return [];
  const registry = registryOf(checkout);
  let rows = listProcesses();
  // A run that is ending is treated as ended: its runner is this process, still alive.
  if (options.ending) {
    const parts = runParts(options.ending, checkout);
    if (parts) rows = rows.map((row) => (row.pid === parts.pid ? { ...row, created: Number.MAX_SAFE_INTEGER } : row));
  }
  const byPid = new Map(rows.map((row) => [row.pid, row]));
  const ended: string[] = [];
  try {
    for (const name of readdirSync(registry)) {
      const run = name.replace(/\.txt$/, "");
      if (name.endsWith(".txt") && !runIsLive(run, checkout, byPid)) ended.push(run);
    }
  } catch {
    // no runs recorded yet
  }
  const stop = leftovers(
    rows,
    checkout,
    ended.flatMap((run) => launchesOf(checkout, run)),
  );
  for (const row of treesOf(rows, stop)) end(row.pid);
  for (const run of ended) rmSync(runFileOf(checkout, run), { force: true });
  return stop;
}

/** Ends this process's own run, if it started one: stops anything of it still running. */
export function endRun(checkout: Checkout, run: string): ProcessRow[] {
  return sweep(checkout, { ending: run });
}
