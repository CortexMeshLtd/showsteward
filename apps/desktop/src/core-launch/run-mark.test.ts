/**
 * Test support only (a .test.ts file, so it is never packaged): for the integration and end-to-end tests that start
 * the window program or the Core.
 *
 * Every program a test starts carries the test run's mark (`--showsteward-test-run=<id>`, the id Vitest's global
 * setup gives in SHOWSTEWARD_TEST_RUN), which the window program passes on to the Core and to windows the Core opens
 * (main.ts). Whatever a test leaves running, the run's end or the next run stops by that mark
 * (tests/plan/support/processes.ts, lesson 249).
 */
import { execFileSync } from "node:child_process";

/** The arguments that mark a program as this test run's; none outside a run. */
export function testRunArgs(): string[] {
  const run = process.env.SHOWSTEWARD_TEST_RUN;
  return run && /^[\w.-]+$/.test(run) ? [`--showsteward-test-run=${run}`] : [];
}

/** Ends a process a test started and everything it started: on Windows ending a parent leaves its children running. */
export function stopTestTree(pid: number | undefined): void {
  if (!pid) return;
  try {
    if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore", timeout: 15_000 });
    else process.kill(pid, "SIGKILL");
  } catch {
    // already gone
  }
}
