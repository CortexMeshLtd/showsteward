/**
 * Test runs: the window process appends each error nobody caught to the file SHOWSTEWARD_TEST_FAULTS
 * names (faults.ts), one JSON line each. The plan suite (tests/plan/support/app.ts) and the e2e tests
 * read it after each test and fail the test with the stacks, so an error never passes unseen and
 * never shows a box. Plain Node, no Electron: the suites import it from the build.
 */
import { readFileSync } from "node:fs";
import type { WindowFault } from "@showsteward/protocol";

/** One line of the file. */
export interface TestFault extends WindowFault {
  time: string;
}

/** The faults written after byte `from`, and where the next read starts. A line still being written is left for the next read. */
export function readFaultFile(file: string, from = 0): { faults: TestFault[]; next: number } {
  let bytes: Buffer;
  try {
    bytes = readFileSync(file);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { faults: [], next: from };
    throw err;
  }
  const end = bytes.lastIndexOf(0x0a) + 1;
  if (end <= from) return { faults: [], next: from };
  const faults = bytes
    .subarray(from, end)
    .toString("utf8")
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line): TestFault => {
      try {
        return JSON.parse(line) as TestFault;
      } catch {
        return { kind: "exception", name: "Unreadable line", message: line, stack: null, time: "" };
      }
    });
  return { faults, next: end };
}

/** The failure for a test during which these happened; null when there were none. */
export function faultFailure(faults: readonly TestFault[]): Error | null {
  if (faults.length === 0) return null;
  const each = faults.map(
    (f) =>
      `${f.kind === "exception" ? "Uncaught exception" : "Unhandled promise rejection"}${f.time ? ` at ${f.time}` : ""}:\n${f.stack ?? `${f.name}: ${f.message}`}`,
  );
  const error = new Error(
    `The window process had ${faults.length === 1 ? "an error" : `${faults.length} errors`} nobody caught (each would have been Electron's error box):\n\n${each.join("\n\n")}`,
  );
  error.stack = error.message; // the stacks that matter are the app's, above, not this one's
  return error;
}
