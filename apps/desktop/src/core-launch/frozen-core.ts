/**
 * Finding the Core when it may be frozen: it holds its endpoint and answers nothing, so no window
 * can open and no other Core can start. Electron-free.
 */
import { listening, openCore, type CoreClient } from "./connect.js";
import { readCoreHint, type CoreHint, type INCOMPATIBLE } from "./ensure-core.js";
import { pidAlive } from "./launch-core.js";
import { createSilence } from "./silence.js";
import { FROZEN_MS, SLOW_START_MS } from "./watch-core.js";

const WAIT_MS = 250;
const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Ends the Core's process at once: a frozen one can't be asked, and on a Mac it would never see a signal it handles itself. */
export const endCore = (pid: number): void => void process.kill(pid, "SIGKILL");

/** The process that holds this endpoint, from core.json, or from core-starting.json while it starts (packages/core, app/core.ts). */
const holder = (hint: CoreHint | null, endpoint: string): number | null => (hint && hint.endpoint === endpoint && pidAlive(hint.pid) ? hint.pid : null);
export const pidIn = async (file: string, endpoint: string): Promise<number | null> => holder(await readCoreHint(file), endpoint);

export interface SlowStart {
  /** The process of the Core that is starting, or null. */
  pid: (endpoint: string) => Promise<number | null>;
  /** Asks the streamer whether to end it and start it again. False: wait longer. */
  startAgain: () => Promise<boolean>;
}

/**
 * As openCore. A started Core that says nothing for FROZEN_MS is ended first, and null returned, so
 * the caller starts another. Which process that is comes from core.json: a Core removes the file as
 * soon as it has the endpoint and writes it once it has started. One still starting may only be slow,
 * so it is ended only if the streamer says so, and then null is returned too.
 */
export async function openOrEndCore(
  endpoint: string,
  keyFile: string,
  readHint: () => Promise<CoreHint | null>,
  slow: SlowStart | null = null,
  frozenMs = FROZEN_MS,
  slowMs = SLOW_START_MS,
): Promise<CoreClient | typeof INCOMPATIBLE | null> {
  const started = async (): Promise<number | null> => holder(await readHint(), endpoint);
  const answer = await openCore(endpoint, keyFile, frozenMs);
  if (answer !== null || !(await listening(endpoint))) return answer;
  let pid = await started();
  if (pid === null) {
    const starting = (await slow?.pid(endpoint)) ?? null;
    if (!slow || starting === null) return null;
    // Waited for by its files: a frozen Core on Windows takes only a few connections.
    while (!(await slow.startAgain())) {
      const silence = createSilence(WAIT_MS);
      while (pidAlive(starting) && (await started()) === null && silence.pass() < slowMs) await delay(WAIT_MS);
      if (!pidAlive(starting)) return null;
      if ((await started()) !== null) break;
    }
    if ((await started()) !== null) return openOrEndCore(endpoint, keyFile, readHint, slow, frozenMs, slowMs);
    pid = starting;
  }
  if (pidAlive(pid)) endCore(pid);
  for (let i = 0; i < 100 && pidAlive(pid); i++) await delay(50);
  return null;
}
