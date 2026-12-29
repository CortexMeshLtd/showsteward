// Read before every test file (vitest.config.ts): vi.waitFor waits up to 5 seconds when it isn't told how long, as
// expect.poll does. Vitest has no setting for it, and its own second is too short on a busy computer. It still ends the
// moment the thing has happened, and still fails when it never does.
import { vi } from "vitest";

const { waitFor } = vi;
// Unit test files share their workers, so this is read again in one that has it already.
if (waitFor.name !== "waitForOnCi") {
  vi.waitFor = function waitForOnCi(callback, options) {
    return waitFor(callback, typeof options === "number" ? options : { timeout: 5_000, ...options });
  };
}
