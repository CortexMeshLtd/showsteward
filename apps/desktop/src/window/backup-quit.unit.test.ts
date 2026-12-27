import type { BackupsState } from "@showsteward/protocol";
import { describe, expect, it, vi } from "vitest";
import { backupPercent, backupQuitWords, createBackupQuitGate, letBackupFinish, type BackupQuitDeps } from "./backup-quit.js";

const running = (doneBytes: number, totalBytes: number): BackupsState["running"] => ({
  phase: "writing",
  doneBytes,
  totalBytes,
  slow: false,
  by: "scheduled",
});
const stateWith = (run: BackupsState["running"]): BackupsState => ({ running: run }) as BackupsState;

function fake(states: (BackupsState | null)[], answer: "wait" | "close"): BackupQuitDeps & { asked: (number | null)[]; sleeps: number; reads: number } {
  const asked: (number | null)[] = [];
  const deps = {
    asked,
    sleeps: 0,
    reads: 0,
    state: () => {
      deps.reads++;
      return Promise.resolve(states.length > 1 ? states.shift()! : states[0]!);
    },
    ask: (percent: number | null) => {
      asked.push(percent);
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

  it("Wait for it waits until the run has ended, then lets quitting go on, without stopping it", async () => {
    const deps = fake([stateWith(running(48, 100)), stateWith(running(70, 100)), stateWith(running(99, 100)), stateWith(null)], "wait");
    expect(await letBackupFinish(deps)).toBe("wait");
    expect(deps.asked).toEqual([48]);
    expect(deps.reads).toBe(4);
    expect(deps.sleeps).toBe(3);
  });

  it("Close now lets quitting go on at once, leaving the run to the Core's own stop (so it stays owed)", async () => {
    const deps = fake([stateWith(running(10, 100))], "close");
    expect(await letBackupFinish(deps)).toBe("close");
    expect(deps.reads).toBe(1);
    expect(deps.sleeps).toBe(0);
  });

  it("asks once: a second Quit while the question is open joins it", async () => {
    let answer!: (a: "wait" | "close") => void;
    const deps = fake([stateWith(running(1, 4)), stateWith(null)], "wait");
    const ask = vi.fn(() => new Promise<"wait" | "close">((resolve) => (answer = resolve)));
    deps.ask = ask;
    const gate = createBackupQuitGate(deps);
    const first = gate();
    const second = gate();
    expect(second).toBe(first);
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    answer("wait");
    expect(await first).toBe("wait");
  });

  it("words the question with how far the run is", () => {
    expect(backupPercent(running(0, 0)!)).toBeNull();
    expect(backupPercent(running(640, 640)!)).toBe(99);
    expect(backupQuitWords(48).detail).toMatch(/^It is 48% done\. /);
    expect(backupQuitWords(null).detail).toMatch(/^It has just started\. /);
    expect(backupQuitWords(48).detail).toContain("If you close now, it is made the next time ShowSteward starts.");
  });
});
