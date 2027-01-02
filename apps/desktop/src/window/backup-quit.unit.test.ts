import type { BackupsState } from "@showsteward/protocol";
import { describe, expect, it, vi } from "vitest";
import { backupPercent, backupQuitWords, createBackupQuitGate, letBackupFinish, type BackupQuitDeps } from "./backup-quit.js";

const running = (doneBytes: number, totalBytes: number): BackupsState["running"] => ({
  phase: "writing",
  doneBytes,
  totalBytes,
  slow: false,
  paused: false,
  by: "scheduled",
});
const stateWith = (run: BackupsState["running"], due = false): BackupsState => ({ running: run, due }) as BackupsState;

function fake(
  states: (BackupsState | null)[],
  answer: "wait" | "close",
): BackupQuitDeps & { asked: (number | null | "due")[]; sleeps: number; reads: number; begun: number } {
  const asked: (number | null | "due")[] = [];
  const deps = {
    asked,
    sleeps: 0,
    reads: 0,
    begun: 0,
    begin: () => {
      deps.begun++;
      return Promise.resolve();
    },
    state: () => {
      deps.reads++;
      return Promise.resolve(states.length > 1 ? states.shift()! : states[0]!);
    },
    ask: (about: number | null | "due") => {
      asked.push(about);
      return Promise.resolve(answer);
    },
    sleep: () => {
      deps.sleeps++;
      return Promise.resolve();
    },
  };
  return deps;
}

describe("quitting while a backup is being made (decision 67)", () => {
  it("asks nothing when no backup is being made, or the Core can't say", async () => {
    const idle = fake([stateWith(null)], "wait");
    expect(await letBackupFinish(idle)).toBeNull();
    expect(idle.asked).toEqual([]);
    const gone = fake([null], "wait");
    expect(await letBackupFinish(gone)).toBeNull();
    expect(gone.asked).toEqual([]);
  });

  it("Close now lets quitting go on at once, leaving the run to the Core's own stop (so it stays owed)", async () => {
    const deps = fake([stateWith(running(10, 100))], "close");
    expect(await letBackupFinish(deps)).toBe("close");
    expect(deps.reads).toBe(1);
    expect(deps.sleeps).toBe(0);
  });

  it("one that is due and can't be begun doesn't hold quitting up for ever", async () => {
    const cannot = fake([stateWith(null, true), stateWith(null, true)], "wait");
    cannot.begin = () => Promise.reject(new Error("no folder"));
    expect(await letBackupFinish(cannot)).toBe("wait");
  });

  it("asks once: a second Quit while the question is open joins it", async () => {
    const deps = fake([stateWith(running(1, 4)), stateWith(null)], "wait");
    let answer!: (a: "wait") => void;
    const ask = vi.spyOn(deps, "ask").mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const quit = createBackupQuitGate(deps);
    const both = Promise.all([quit(), quit()]);
    await vi.waitFor(() => expect(ask).toHaveBeenCalled());
    answer("wait");
    expect(await both).toEqual(["wait", "wait"]);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("says no share of a run that hasn't counted yet, and never that all of it is done", () => {
    expect(backupPercent(running(0, 0)!)).toBeNull();
    expect(backupQuitWords(null).detail).toMatch(/^It has just started\. /);
    expect(backupPercent(running(640, 640)!)).toBe(99);
  });
});
