/** Closing in time (REL-07): one part that doesn't answer never uses up the time of the parts after it. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { silentLogger } from "../ports/index.js";
import { CLOSING_MS, createClosing, PUT_BACK_MS } from "./closing.js";
import { createSteps } from "./steps.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("puts OBS back while a light bridge doesn't answer, and gets to the last step in time with a wheel that waits", async () => {
  const start = performance.now();
  const at: Record<string, number> = {};
  const did = (what: string) => () => void (at[what] = performance.now() - start);
  const never = () => new Promise<void>(() => undefined);
  const late: string[] = [];
  const steps = createSteps({ logger: silentLogger, clock: { now: () => new Date(0) }, registerHealth: () => undefined });
  const closing = createClosing(steps, (what) => late.push(what));
  const done = (async () => {
    await Promise.all([closing.step("Lights", never, PUT_BACK_MS), closing.step("OBS", did("obs"), PUT_BACK_MS)]);
    await closing.step("Wheels", never);
    // Past the deadline a step still runs; one that is quick is done as ever, and one that isn't is not waited for.
    await closing.step("Chat", did("chat"));
    await closing.step("Twitch", never);
    did("last")();
  })();
  await vi.advanceTimersByTimeAsync(CLOSING_MS + 50);
  await done;
  expect(at.obs).toBeLessThan(10);
  expect(at.chat).toBeDefined();
  expect(at.last).toBeLessThan(CLOSING_MS + 50);
  expect(late).toEqual(["Lights", "Wheels", "Twitch"]);
});
