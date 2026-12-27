/**
 * Started by run-guard.ts beside each run, detached, so it outlives the runner: on Windows a test runner that is
 * killed outright takes its workers with it at once (Node puts its children in a job that ends with it), so neither
 * runs any clean-up, while the app and its Core, which break away from that job, keep running. This waits for the
 * runner to go and then stops what its run left (support/processes.ts), instead of leaving it to the next run.
 * It ends with nothing to do when the run ends normally (its run file goes).
 *
 *   node --import tsx tests/plan/support/run-watch.ts <run id> <checkout folder>
 */
import { existsSync } from "node:fs";
import { alive, checkoutAt, runFileOf, runParts, sweep } from "./processes.js";

const [run = "", root = ""] = process.argv.slice(2);
const checkout = checkoutAt(root);
const runner = runParts(run, checkout);
if (!runner) process.exit(1);

const watch = setInterval(() => {
  if (!existsSync(runFileOf(checkout, run))) {
    clearInterval(watch); // the run ended and cleaned up after itself
  } else if (!alive(runner.pid)) {
    clearInterval(watch);
    sweep(checkoutAt(root));
  }
}, 2_000);
