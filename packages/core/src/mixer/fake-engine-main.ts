/**
 * The fake engine as a program, for tests of the whole app (the plan suite): Node runs it in place of showsteward-mixer.exe, with
 * the same environment (SHOWSTEWARD_MIXER_ENGINE and SHOWSTEWARD_MIXER_ENGINE_ARGS in app/main.ts). It never opens a microphone.
 *
 * Its first argument, where there is one, is a folder a test steers it through (tests/plan/support/mixer-engine.ts). Each of the two
 * files there has one writer, and is read again a few times a second:
 *
 *   asks.json   the test's: what happens on the pretend PC (FakeAsk), a list that only grows
 *   now.json    the program's: FakeNow, for the test, and for the next one started, as the PC goes on when an engine doesn't
 *
 * It ends when that folder goes: no test that was cut short leaves one running.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { MIXER_ENGINE_ENV, type MixerChoices } from "@showsteward/protocol";
import { fakePc, startFakeEngine, startFakeRestore, type FakeEngine, type FakePc } from "./fake-engine.js";

export interface FakeAsk {
  /** Programs opened, or whose slider was moved in Windows (0 to 1), by `exe`; null: closed. */
  open?: Record<string, number | null>;
  /** Something plugged in or out, or another list of open programs. */
  choices?: Partial<MixerChoices>;
  /** false: each engine started from now on ends at once. */
  starts?: boolean;
  /** The recording that goes on is over and plays, or its playing is over: neither ends by itself here. */
  sampleOver?: true;
}
export interface FakeNow {
  pid: number;
  /** How many asks have been done. */
  done: number;
  starts: boolean;
  open: Record<string, number>;
  choices: MixerChoices;
  /** It puts Windows' sliders back, and is no engine. */
  restoring: boolean;
  /** The newest `set`. */
  set: ReturnType<FakeEngine["set"]>;
  pages: Record<"mix" | "alerts" | "music", number>;
}

const LOOK_MS = 40;

const folder = process.argv[2] ?? null;
const read = <T>(name: string): T | null => {
  try {
    return JSON.parse(readFileSync(path.join(folder!, name), "utf8")) as T;
  } catch {
    return null; // not there, or being written: read at the next look
  }
};

const restore = process.env[MIXER_ENGINE_ENV.restore];
const before = folder === null ? null : read<FakeNow>("now.json");
const pc: FakePc = before ? { open: new Map(Object.entries(before.open)), choices: before.choices } : fakePc();
let done = before?.done ?? 0;
let starts = before?.starts ?? true;
let engine: FakeEngine | null = null;
let said = "";

/** True when something was asked. */
function take(): boolean {
  const asks = read<FakeAsk[]>("asks.json") ?? [];
  if (asks.length <= done) return false;
  for (const ask of asks.slice(done)) {
    for (const [exe, slider] of Object.entries(ask.open ?? {})) {
      if (slider === null) pc.open.delete(exe);
      else pc.open.set(exe, slider);
    }
    pc.choices = { ...pc.choices, ...ask.choices };
    starts = ask.starts ?? starts;
    if (ask.sampleOver) engine?.sampleOver();
  }
  done = asks.length;
  return true;
}
/** False when it could not be written, as the test is reading it: said at the next look. */
function say(): boolean {
  const pages = { mix: engine?.pages("mix") ?? 0, alerts: engine?.pages("alerts") ?? 0, music: engine?.pages("music") ?? 0 };
  const now: FakeNow = {
    pid: process.pid,
    done,
    starts,
    open: Object.fromEntries(pc.open),
    choices: pc.choices,
    restoring: restore !== undefined,
    set: engine?.set() ?? null,
    pages,
  };
  const text = JSON.stringify(now);
  if (text === said) return true;
  try {
    const part = path.join(folder!, `now.${process.pid}.part`);
    writeFileSync(part, text);
    renameSync(part, path.join(folder!, "now.json"));
    said = text;
    return true;
  } catch {
    return false;
  }
}
function end(code: number): void {
  if (folder !== null) for (let i = 0; i < 500 && !say(); i++);
  process.exit(code);
}

if (folder !== null) {
  take();
  if (!starts && restore === undefined) end(101);
  setInterval(() => {
    if (!existsSync(folder)) process.exit(0);
    if (take()) engine?.tell();
    say();
  }, LOOK_MS);
}
if (restore === undefined)
  startFakeEngine({ env: process.env, pc, ...(folder === null ? {} : { sampleMs: null }), onExit: end, onListening: (one) => (engine = one) });
else {
  const one = startFakeRestore(restore, pc, (exe) => void process.stdout.write(`${exe}\n`), end);
  process.stdin.on("end", () => one.end());
  process.stdin.resume();
}
