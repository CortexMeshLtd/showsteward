/**
 * The global setup of the plan suite (playwright.config.ts) and of the integration and end-to-end tests
 * (vitest.config.ts). Before the run: stops what earlier runs of this checkout left running (a run that was
 * interrupted, a worker that was killed), then starts this run, whose id every program the tests start carries.
 * After the run (the function it returns, or the runner's exit): stops anything of this run still running. A runner
 * killed outright does neither, so run-watch.ts, started beside it, does that once it has gone. See support/processes.ts.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkoutAt, endRun, type ProcessRow, startRun, sweep } from "./processes.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..", "..");

const say = (when: string, stopped: readonly ProcessRow[]): void => {
  if (stopped.length === 0) return;
  const names = stopped.map((row) => `${row.name} ${row.pid}`).join(", ");
  process.stderr.write(`[test processes] ${when}: stopped ${stopped.length} left running by a test run of this checkout (${names})\n`);
};

export default function guardRun(): () => void {
  const checkout = checkoutAt(REPO);
  say("before this run", sweep(checkout));
  const run = startRun(checkout);
  if (process.platform === "win32") {
    // Detached, so it is not ended with the runner (Node ends a killed runner's other children with it).
    const watch = spawn(process.execPath, ["--import", "tsx", path.join(HERE, "run-watch.ts"), run, REPO], {
      cwd: REPO,
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    watch.unref();
  }
  let ended = false;
  const end = (): void => {
    if (ended) return;
    ended = true;
    // Looked at again: a worktree's own Electron can be put in place during the run (the integration tests' first start).
    say("after this run", endRun(checkoutAt(REPO), run));
  };
  // A runner that exits without its teardown (stopped part-way) still stops what its run started.
  process.once("exit", end);
  return end;
}
