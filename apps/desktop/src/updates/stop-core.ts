/**
 * Stopping the Core before an update replaces its files, and waiting until it has really gone.
 * Electron-free; the waiting is over injected checks so it is tested alone.
 */

export interface StopCoreDeps {
  /** The Core's pid, or null if it is not known. Read before asking it to quit. */
  readPid(): Promise<number | null>;
  /** Sends app.quit. A rejection (the Core already gone) is not an error here. */
  requestQuit(): Promise<unknown>;
  isAlive(pid: number): boolean;
  /** Does anything still answer on the Core's endpoint? */
  isListening(): Promise<boolean>;
  /** Default 15 s: the Core gives itself 5 s to stop and the tray helper 2 s. */
  timeoutMs?: number;
  pollMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/**
 * Resolves once the Core's process has exited and nothing listens on its endpoint. The Core
 * stops the tray helper (and waits for it) before it exits, so neither holds a program file after
 * this. Rejects if the Core is still there after the timeout.
 */
export async function stopCoreAndWait(deps: StopCoreDeps): Promise<void> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = deps.now ?? Date.now;
  const pid = await deps.readPid();
  await deps.requestQuit().catch(() => undefined);
  const deadline = now() + (deps.timeoutMs ?? 15_000);
  for (;;) {
    const gone = (pid === null || !deps.isAlive(pid)) && !(await deps.isListening());
    if (gone) return;
    if (now() > deadline) throw new Error("the background service did not stop in time");
    await sleep(deps.pollMs ?? 200);
  }
}
