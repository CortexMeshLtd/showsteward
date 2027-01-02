import { describe, expect, it } from "vitest";
import {
  type Checkout,
  checkoutKey,
  type DeadLaunch,
  isCoreOf,
  isWindowOf,
  leftovers,
  markedRun,
  type ProcessRow,
  runArg,
  splitCommandLine,
  stillRunning,
  treesOf,
} from "./processes.js";

const MAIN = "E:\\Work\\ShowSteward";
const ROOT = `${MAIN}\\.claude\\worktrees\\agent-a1`;
const OTHER = `${MAIN}\\.claude\\worktrees\\agent-a12`;
const OWN_ELECTRON = `${ROOT}\\node_modules\\.pnpm\\electron@45.8.1\\node_modules\\electron\\dist\\electron.exe`;
const SHARED_ELECTRON = `${MAIN}\\node_modules\\.pnpm\\electron@45.8.1\\node_modules\\electron\\dist\\electron.exe`;
const checkout: Checkout = { root: ROOT, key: checkoutKey(ROOT), electrons: [OWN_ELECTRON, SHARED_ELECTRON] };

const T = 1_766_400_000_000; // the run's start
const RUNNER = 500;
const run = `${checkout.key}.${RUNNER}.${T}`;
const otherRun = `${checkoutKey(OTHER)}.${RUNNER}.${T}`;

let nextPid = 1_000;
const row = (fields: Partial<ProcessRow> & Pick<ProcessRow, "name">): ProcessRow => ({
  pid: nextPid++,
  ppid: 4,
  created: T + 5_000,
  exe: null,
  commandLine: null,
  ...fields,
});
const q = (arg: string): string => `"${arg}"`;
const electron = (args: string[], exe = SHARED_ELECTRON, fields: Partial<ProcessRow> = {}): ProcessRow =>
  row({ name: "electron.exe", exe, commandLine: [q(exe), ...args.map(q)].join(" "), ...fields });
const windowOf = (root: string, mark: string | null, exe = SHARED_ELECTRON, fields: Partial<ProcessRow> = {}): ProcessRow =>
  electron([`${root.toLowerCase()}\\apps\\desktop`, "--disable-renderer-backgrounding", ...(mark ? [runArg(mark)] : [])], exe, fields);
const coreOf = (root: string, mark: string | null, fields: Partial<ProcessRow> = {}): ProcessRow =>
  electron([`${root}\\packages\\core\\dist\\app\\main.js`, ...(mark ? [runArg(mark)] : [])], SHARED_ELECTRON, fields);
/** The run's runner, still going. */
const runner = (): ProcessRow => row({ pid: RUNNER, name: "node.exe", exe: "C:\\Program Files\\nodejs\\node.exe", created: T - 2_000 });

describe("splitting a Windows command line", () => {
  it("keeps quoted spaces, and reads backslashes before a quote as Windows does", () => {
    expect(splitCommandLine(`"C:\\Program Files\\a.exe"  b "c d" e\\\\"f g" h\\"i x\\y\\`)).toEqual([
      "C:\\Program Files\\a.exe",
      "b",
      "c d",
      "e\\f g",
      'h"i',
      "x\\y\\",
    ]);
  });
});

describe("which processes a run may stop", () => {
  it("knows its own window program and Core by their files and its mark, in any case and quoting", () => {
    const window = windowOf(ROOT, run);
    expect(isWindowOf(window, checkout)).toBe(true);
    expect(markedRun(window, checkout)).toBe(run);
    expect(isCoreOf(coreOf(ROOT.toUpperCase(), run), checkout)).toBe(true);
    // The Core from source, under Node (packages/core's own integration test).
    const node = row({
      name: "node.exe",
      exe: "C:\\Program Files\\nodejs\\node.exe",
      commandLine: `node --import tsx ${ROOT}\\packages\\core\\src\\app\\main.ts ${runArg(run)}`,
    });
    expect(isCoreOf(node, checkout)).toBe(true);
    expect(markedRun(node, checkout)).toBe(run);
  });

  it("never takes another worktree's, the main checkout's, the installed app or another Electron program for its own", () => {
    // Another worktree whose folder starts with this one's name, with its own run's mark.
    expect(isWindowOf(windowOf(OTHER, otherRun), checkout)).toBe(false);
    expect(markedRun(windowOf(OTHER, otherRun), checkout)).toBeNull();
    expect(isCoreOf(coreOf(OTHER, otherRun), checkout)).toBe(false);
    // The main checkout, whose folder holds this worktree's.
    expect(isWindowOf(windowOf(MAIN, null), checkout)).toBe(false);
    expect(isCoreOf(coreOf(MAIN, null), checkout)).toBe(false);
    // The installed ShowSteward, even given this checkout's folder and mark.
    const installed = "C:\\Users\\someone\\AppData\\Local\\Programs\\ShowSteward\\ShowSteward.exe";
    const shipped = row({ name: "ShowSteward.exe", exe: installed, commandLine: `${q(installed)} ${ROOT}\\apps\\desktop ${runArg(run)}` });
    expect(isWindowOf(shipped, checkout)).toBe(false);
    expect(markedRun(shipped, checkout)).toBeNull();
    // An electron.exe from another folder (Intermission's, another app's), however it was started.
    const elsewhere = windowOf(ROOT, run, `${MAIN}\\legacy\\v1\\node_modules\\electron\\dist\\electron.exe`);
    expect(isWindowOf(elsewhere, checkout)).toBe(false);
    expect(markedRun(elsewhere, checkout)).toBeNull();
  });

  it("stops what a run that has ended left, and nothing of a run still going", () => {
    const left = [windowOf(ROOT, run), coreOf(ROOT, run), windowOf(ROOT, run, OWN_ELECTRON)];
    expect(leftovers(left, checkout, []).map((p) => p.pid)).toEqual(left.map((p) => p.pid));
    expect(leftovers([runner(), ...left], checkout, [])).toEqual([]);
    // The runner's pid now belongs to a process started after the run began: the run has ended.
    const reused = { ...runner(), created: T + 60_000 };
    expect(leftovers([reused, ...left], checkout, [])).toHaveLength(3);
  });

  it("never stops a window program or Core without a run's mark (pnpm dev's Core is meant to keep running), nor OBS or an editor", () => {
    const dev = [windowOf(ROOT, null), coreOf(ROOT, null, { ppid: 99_999 })];
    const others = [
      row({ name: "obs64.exe", exe: "C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe", commandLine: "obs64.exe" }),
      row({ name: "Cursor.exe", exe: "C:\\Users\\someone\\AppData\\Local\\Programs\\cursor\\Cursor.exe", commandLine: `Cursor.exe ${ROOT}` }),
      windowOf(OTHER, otherRun),
      coreOf(OTHER, otherRun),
    ];
    expect(leftovers([...dev, ...others], checkout, [])).toEqual([]);
  });

  it("stops what an ended run's pid files name, only while it is still the same process", () => {
    const data = "C:\\Temp\\showsteward-plan-abc\\data";
    const window = windowOf(ROOT, null, SHARED_ELECTRON, { created: T + 1_000 });
    const core = coreOf(ROOT, null, { created: T + 3_000 });
    const gpu = electron(["--type=gpu-process", `--user-data-dir=${data}`]);
    const otherGpu = electron(["--type=gpu-process", "--user-data-dir=C:\\Temp\\showsteward-plan-xyz\\data"]);
    const launch: DeadLaunch = { run, pid: window.pid, at: T + 2_000, data, corePids: [core.pid] };
    expect(leftovers([window, core, gpu, otherGpu], checkout, [launch]).map((p) => p.pid)).toEqual([window.pid, core.pid, gpu.pid]);
    // Both pids since given to other programs: one started after the pid file was written, one not a Core.
    const later = { ...window, created: T + 10_000 };
    const notCore = windowOf(ROOT, null, SHARED_ELECTRON, { pid: core.pid, created: T + 3_000 });
    expect(leftovers([later, notCore], checkout, [launch])).toEqual([]);
    // A run still going keeps its own.
    expect(leftovers([runner(), window, core, gpu], checkout, [launch])).toEqual([]);
  });

  it("stops this checkout's workerd once the test process that started it has gone, never another checkout's", () => {
    const parent = row({ name: "node.exe", exe: "C:\\Program Files\\nodejs\\node.exe", created: T });
    const exe = (root: string): string =>
      `${root}\\node_modules\\.pnpm\\@cloudflare+workerd-windows-64@1\\node_modules\\@cloudflare\\workerd-windows-64\\bin\\workerd.exe`;
    const orphan = row({ name: "workerd.exe", exe: exe(ROOT), ppid: 77_777 });
    const running = row({ name: "workerd.exe", exe: exe(ROOT), ppid: parent.pid });
    const theirs = row({ name: "workerd.exe", exe: exe(OTHER), ppid: 77_777 });
    expect(leftovers([parent, orphan, running, theirs], checkout, []).map((p) => p.pid)).toEqual([orphan.pid]);
  });
});

describe("ending what a copy of the app started", () => {
  const LATER = T + 60_000;

  it("leaves another program alone that was given the pid of one that has ended", () => {
    const mine = coreOf(ROOT, run, { pid: 7_001 });
    const anothers = windowOf(ROOT, run, SHARED_ELECTRON, { pid: 7_002, created: LATER });
    const started = [mine, anothers].map(({ pid }) => ({ pid, by: T + 10_000 }));
    expect(stillRunning([mine, anothers], started)).toEqual([mine]);
    // Windows would not say when it started: not known to be the same one.
    expect(stillRunning([{ ...mine, created: 0 }], started)).toEqual([]);
  });

  it("ends what each started, a parent first, and not the child of an earlier program with that pid", () => {
    const window = windowOf(ROOT, run, SHARED_ELECTRON, { pid: 7_010, created: LATER });
    const page = electron(["--type=renderer"], SHARED_ELECTRON, { ppid: 7_010, created: LATER + 1 });
    const helper = row({ name: "node.exe", ppid: page.pid, created: LATER + 2 });
    const orphan = row({ name: "electron.exe", ppid: 7_010, created: T });
    expect(treesOf([orphan, helper, page, window], [window])).toEqual([window, page, helper]);
  });
});
