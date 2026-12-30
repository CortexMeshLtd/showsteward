/**
 * Everything ShowSteward may do to the OBS program on this computer and to its files, as one set of ports
 * (`ObsComputer`): see whether it runs, where it is installed and which version, ask it to close, start it,
 * and read and write its WebSocket settings.
 *
 * There is one real one, `createRealObsComputer`, and only `obsComputerFrom` (environment.ts) makes it, for the
 * process entry. A Core built without one cannot see, close, start or write OBS at all, so no test can by accident.
 *
 * Windows:
 * - Running: `tasklist` (cheap; asked every few seconds while W-05 waits), and once for each OBS found, its program,
 *   arguments and whether its details can be read. Windows hides them from a program with fewer rights, so an OBS
 *   without them runs as administrator.
 * - Close: the main window's own close message (WM_CLOSE, .NET's CloseMainWindow), as its X button sends. Spike 0.1
 *   closed OBS 33 this way. Never a forced end: nothing here can do that. With a projector open, Windows may take that
 *   for the main window, so OBS may need asking again; while OBS asks the streamer something, its main window is
 *   switched off and nothing is sent ("busy").
 * - Installed: the usual folders, Steam's, and the folder the installer writes to the registry (only read).
 *
 * Mac: `ps`, AppleScript's "quit" (macOS asks the streamer once whether ShowSteward may), `open -a`.
 * Linux: only whether it runs.
 */
import { execFile, spawn } from "node:child_process";
import { access, mkdir, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { obsLocationsFromEnv, type ObsConfigFiles, type ObsLocations, type ObsProcessProbe, type RunText } from "../obs/index.js";
import { windowsProgram } from "../windows-programs/index.js";

/** An OBS that is running. */
export interface ObsProgram {
  pid: number;
  /** Null: the system would not say, as for an OBS that runs as administrator. */
  exe: string | null;
  /** The arguments it was started with that it should be started with again (`keptArguments`). */
  args: string[];
}

export type CloseAnswer =
  | "asked"
  /** It has no window to ask: it is in the notification area. */
  | "no-window"
  /** Another of its windows is open in front, so the main one takes no messages. */
  | "busy"
  /** It runs with more rights than ShowSteward. */
  | "not-allowed"
  | "failed";

/** OBS's files. `readText` says null for anything unreadable; `read` tells "missing" (null) from "could not read" (throws). */
export interface ObsFiles extends ObsConfigFiles {
  read(file: string): Promise<string | null>;
  write(file: string, text: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(file: string): Promise<void>;
  makeFolder(folder: string): Promise<void>;
  /** The file a link leads to; the same path when there is none, or it is no link. */
  follow(file: string): Promise<string>;
}

export interface ObsComputer {
  readonly platform: NodeJS.Platform;
  /** For %ProgramFiles% and the like. */
  readonly env: NodeJS.ProcessEnv;
  readonly locations: ObsLocations;
  readonly files: ObsFiles;
  /** For the OBS connection's diagnosis and the launcher. */
  readonly probe: ObsProcessProbe;
  /** Is OBS running? Cheap. null: could not tell, which is never "no". */
  running(): Promise<boolean | null>;
  /** Every OBS that is running. null: could not tell. */
  programs(): Promise<ObsProgram[] | null>;
  /** Where the system says OBS is installed, besides the usual places: programs, to be checked on disk. */
  places(): Promise<string[]>;
  exists(file: string): Promise<boolean>;
  /** An OBS program's version, such as "33.0.3"; null when it has none that can be read. */
  version(exe: string): Promise<string | null>;
  /** Asks one OBS to close, as its X button does. It may ask the streamer something first, or not close at all. */
  askToClose(program: ObsProgram): Promise<CloseAnswer>;
  /** Starts a program detached from ShowSteward. Rejects when it could not be started. */
  start(file: string, args: readonly string[], cwd: string | null): Promise<void>;
}

// ---------------------------------------------------------------- pure parts, tested on their own

/**
 * Is this OBS Studio's own program? Other programs have an obs64.exe inside them (Streamlabs Desktop's engine is one),
 * but not in OBS's bin\64bit folder.
 */
export const isObsProgram = (exe: string): boolean => /[\\/]bin[\\/]64bit[\\/]obs64\.exe$/i.test(exe);

const KEEP_ALONE = new Set([
  "--portable",
  "-p",
  "--multi",
  "-m",
  "--minimize-to-tray",
  "--studio-mode",
  "--always-on-top",
  "--disable-updater",
  "--disable-missing-files-check",
  "--allow-opengl",
  "--steam",
]);
const KEEP_WITH_VALUE = new Set(["--collection", "--profile", "--scene"]);

/**
 * Of the arguments OBS was started with, those that say which OBS it is and how it looks (OBS's launch parameters,
 * docs/v2/archive/research/02-obs.md). Left out on purpose: starting a stream or a recording, safe mode (its WebSocket server
 * stays off), and anything unknown, which could hold a password.
 */
export function keptArguments(commandLine: string): string[] {
  const words = [...commandLine.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2] ?? "");
  const kept: string[] = [];
  // The first is the program itself.
  for (let i = 1; i < words.length; i++) {
    const word = words[i]!;
    if (KEEP_ALONE.has(word)) kept.push(word);
    else if (KEEP_WITH_VALUE.has(word) && words[i + 1] !== undefined) kept.push(word, words[++i]!);
  }
  return kept;
}

/** The pids in `tasklist /NH /FO CSV` for obs64.exe. Its "no tasks" line is in the system's language, so it is only not a match. */
export const pidsFromTasklist = (csv: string): number[] => [...csv.matchAll(/^"obs64\.exe","(\d+)"/gim)].map((m) => Number(m[1]));

/** Reads WINDOWS_PROGRAMS: one line of JSON for each. */
export function parseWindowsPrograms(stdout: string): ObsProgram[] {
  return stdout
    .split(/\r?\n/)
    .flatMap((line) => {
      const at = line.indexOf("P:{");
      if (at < 0) return [];
      const row = JSON.parse(line.slice(at + 2)) as { pid: number; exe: string | null; line: string | null };
      return [{ pid: row.pid, exe: row.exe || null, args: row.line ? keptArguments(row.line) : [] }];
    })
    .filter((p) => p.exe === null || isObsProgram(p.exe));
}

/** `reg query ... /ve`: the value, whatever the system's language calls "(Default)". */
export const folderFromRegistry = (stdout: string): string | null => /REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m.exec(stdout)?.[1] ?? null;

/** "33.0.3" out of "33.0.3", "33.0.3.0" or "33.0.3-rc1". */
export const versionIn = (text: string): string | null => /\d+\.\d+(?:\.\d+)?/.exec(text)?.[0] ?? null;

/** `ps -axo pid=,comm=`: the full program path on a Mac, the bare name on Linux. */
export const parsePsPrograms = (platform: NodeJS.Platform, stdout: string): ObsProgram[] =>
  stdout.split("\n").flatMap((line) => {
    const row = /^\s*(\d+)\s+(.+?)\s*$/.exec(line);
    if (!row) return [];
    const exe = row[2]!;
    return (platform === "darwin" ? MAC_APP.test(exe) : exe === "obs" || exe.endsWith("/obs")) ? [{ pid: Number(row[1]), exe, args: [] }] : [];
  });

const MAC_APP = /^(.*\/OBS\.app)\/Contents\/MacOS\/OBS$/i;

// ---------------------------------------------------------------- the real one

const UTF8 = "[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false; ";
const WINDOWS_PROGRAMS =
  UTF8 +
  `Get-CimInstance Win32_Process -Filter "Name='obs64.exe'" -ErrorAction Stop | ` +
  "ForEach-Object { 'P:' + (@{ pid = $_.ProcessId; exe = $_.ExecutablePath; line = $_.CommandLine } | ConvertTo-Json -Compress) }; exit 0";
/** Nothing but this one process, and only while it is still OBS. */
const windowsClose = (pid: number): string =>
  `$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; ` +
  "if (-not $p -or $p.ProcessName -ne 'obs64') { 'asked' } " +
  "elseif ($p.MainWindowHandle -eq 0) { 'no-window' } " +
  "elseif ($p.CloseMainWindow()) { 'asked' } else { 'busy' }; exit 0";
/** The path goes in as base64, so no character in it can be taken for PowerShell. */
const windowsVersion = (exe: string): string =>
  `(Get-Item -LiteralPath ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(exe, "utf8").toString("base64")}')))).VersionInfo.ProductVersion; exit 0`;

const RUN_TIMEOUT_MS = 10_000;
const runText: RunText = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(file, [...args], { timeout: RUN_TIMEOUT_MS, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout) => {
      if (err) reject(new Error(`${file} failed`, { cause: err }));
      else resolve(stdout);
    });
  });
const timedOut = (err: unknown): boolean => (err as { cause?: { killed?: unknown } } | null)?.cause?.killed === true;

/**
 * AppleScript's "User canceled" (-128): the app got the request and put off its answer. OBS on a Mac was seen to close a
 * moment after `osascript` had failed, so this is not "could not ask".
 */
const putOff = (err: unknown): boolean => /\(-128\)/.test(String((err as { cause?: { message?: unknown } } | null)?.cause?.message));

const missing = (err: unknown): boolean => (err as NodeJS.ErrnoException | null)?.code === "ENOENT";
const orNull = async <T>(work: Promise<T>): Promise<T | null> => {
  try {
    return await work;
  } catch {
    return null;
  }
};

export function createNodeObsFiles(): ObsFiles {
  const read = async (file: string): Promise<string | null> => {
    try {
      return await readFile(file, "utf8");
    } catch (err) {
      if (missing(err)) return null;
      throw err;
    }
  };
  return {
    read,
    readText: (file) => orNull(read(file)),
    listDir: async (folder) => (await orNull(readdir(folder))) ?? [],
    write: (file, text) => writeFile(file, text, { encoding: "utf8", mode: 0o600 }),
    rename,
    remove: (file) => rm(file, { force: true }),
    makeFolder: async (folder) => void (await mkdir(folder, { recursive: true })),
    follow: async (file) => (await orNull(realpath(file))) ?? file,
  };
}

/** A program started for the streamer gets their own environment, without what ShowSteward set for itself. */
export const environmentForOthers = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(env).filter(([name]) => !/^(SHOWSTEWARD_|ELECTRON_)/i.test(name)));

/** The real ports. `run` is for the unit tests, which never start a program. */
export function createRealObsComputer(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: string, run: RunText = runText): ObsComputer {
  const powershell = (script: string): Promise<string> =>
    run(windowsProgram("powershell", env), ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script]);
  const windows = platform === "win32";
  const mac = platform === "darwin";
  /** Which obs64.exe are OBS Studio, by pid, so the cheap check need not ask again. */
  let known = new Map<number, boolean>();

  async function programs(): Promise<ObsProgram[] | null> {
    try {
      if (windows) return parseWindowsPrograms(await powershell(WINDOWS_PROGRAMS));
      return parsePsPrograms(platform, await run("ps", ["-axo", "pid=,comm="]));
    } catch {
      return null;
    }
  }

  async function running(): Promise<boolean | null> {
    if (!windows) return (await programs())?.some(() => true) ?? null;
    const csv = await orNull(run(windowsProgram("tasklist", env), ["/NH", "/FO", "CSV", "/FI", "IMAGENAME eq obs64.exe"]));
    if (csv === null) return null;
    const pids = pidsFromTasklist(csv);
    if (pids.some((pid) => !known.has(pid))) {
      const found = await programs();
      if (found === null) return null;
      known = new Map(pids.map((pid) => [pid, found.some((p) => p.pid === pid)]));
    }
    return pids.some((pid) => known.get(pid) === true);
  }

  return {
    platform,
    env,
    locations: obsLocationsFromEnv(env, platform, home),
    files: createNodeObsFiles(),
    probe: async () => {
      const found = await programs();
      return found && { running: found.length > 0, programs: found.flatMap(({ exe, args }) => (exe === null ? [] : [{ exe, args }])) };
    },
    running,
    programs,
    async places() {
      if (mac) return ["/Applications/OBS.app/Contents/MacOS/OBS", path.posix.join(home, "Applications/OBS.app/Contents/MacOS/OBS")];
      if (!windows) return [];
      const folders = await Promise.all(
        ["/reg:32", "/reg:64"].map(async (view) =>
          folderFromRegistry((await orNull(run(windowsProgram("reg", env), ["query", "HKLM\\SOFTWARE\\OBS Studio", "/ve", view]))) ?? ""),
        ),
      );
      return [...new Set(folders.flatMap((f) => (f ? [path.win32.join(f, "bin", "64bit", "obs64.exe")] : [])))];
    },
    exists: async (file) => (await orNull(access(file).then(() => true))) === true,
    async version(exe) {
      const app = MAC_APP.exec(exe)?.[1];
      const text = windows
        ? await orNull(powershell(windowsVersion(exe)))
        : mac && app
          ? await orNull(run("defaults", ["read", `${app}/Contents/Info`, "CFBundleShortVersionString"]))
          : null;
      return versionIn(text ?? "");
    },
    async askToClose({ pid, exe }) {
      if (windows) {
        if (exe === null) return "not-allowed";
        const answer = (await orNull(powershell(windowsClose(pid))))?.trim();
        return answer === "asked" || answer === "no-window" || answer === "busy" ? answer : "failed";
      }
      if (!mac) return "failed";
      try {
        await run("osascript", ["-e", 'tell application id "com.obsproject.obs-studio" to quit']);
        return "asked";
      } catch (err) {
        // It waits for OBS, which may be asking the streamer something.
        return timedOut(err) || putOff(err) ? "asked" : "failed";
      }
    },
    start: (file, args, cwd) =>
      new Promise<void>((resolve, reject) => {
        const options = { env: environmentForOthers(env) };
        if (file === "open") {
          // It waits for macOS to say whether it found the app.
          execFile(file, [...args], { ...options, timeout: RUN_TIMEOUT_MS }, (err) =>
            err ? reject(Object.assign(new Error("open failed"), { notFound: true })) : resolve(),
          );
          return;
        }
        const child = spawn(file, [...args], { ...options, cwd: cwd ?? undefined, detached: true, stdio: "ignore", windowsHide: false });
        child.once("error", reject);
        child.once("spawn", () => {
          child.unref();
          resolve();
        });
      }),
  };
}
