/**
 * Finding or starting the Core, as a decision over injected steps so it can be tested alone.
 *
 * core.json is only a hint (a crash leaves it behind); a working connection is the proof. The
 * endpoint for a data root is fixed, so the hint is not even needed to find a running Core; it is
 * tried first in case a Core of another version wrote a different endpoint.
 *
 * A Core that answers is used only if it runs the same code as this window would start (see
 * stale-core.ts). One that does not is asked to quit, and a fresh one is started in its place.
 */
import { readFile } from "node:fs/promises";

/** The part of the Core's core.json the launcher uses. Only pid and endpoint are always there. */
export interface CoreHint {
  pid: number;
  endpoint: string;
  appVersion?: string;
  protocolVersion?: number;
}

/** The Core's first stdout line, parsed. */
export type CoreLaunchResult = { kind: "ready"; endpoint: string; pid: number } | { kind: "already-running"; endpoint: string };

/** connect()'s answer when a Core answers but speaks another protocol version. */
export const INCOMPATIBLE = Symbol("incompatible Core");

/** Is a Core that answered the one this window would start? */
export type CoreVerdict = { stale: false } | { stale: true; reason: string };

export interface EnsureCoreDeps<T> {
  /** ipcEndpoint({ dataRoot }): where this data root's Core listens. */
  endpoint: string;
  /** core.json, or null when it is missing or unreadable. */
  readHint(): Promise<CoreHint | null>;
  /** Connects and completes the handshake; null if nothing answers. */
  connect(endpoint: string): Promise<T | null | typeof INCOMPATIBLE>;
  /** Starts a Core and waits for its first status line. Rejects if it fails to start. */
  launch(): Promise<CoreLaunchResult>;
  /** Judges a Core that answered. Default: any Core that completes the handshake will do. */
  examine?(connection: T, hint: CoreHint | null): Promise<CoreVerdict>;
  /**
   * Asks a stale Core to quit and resolves once it has gone and its endpoint is free; closes the
   * connection, if there is one (null: the Core speaks another protocol). Rejects if it stays.
   * Without it a stale Core is an error.
   */
  stop?(target: { connection: T | null; hint: CoreHint | null; endpoint: string }): Promise<void>;
}

/**
 * found:     a Core was already running.
 * started:   this call started it.
 * joined:    another launcher started one at the same moment; this call's Core saw it and left.
 * restarted: a Core built from other code was running; this call stopped it and started this one.
 */
export interface EnsureCoreResult<T> {
  connection: T;
  endpoint: string;
  how: "found" | "started" | "joined" | "restarted";
}

export class CoreStartError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "CoreStartError";
  }
}

const STALE_CORE_STAYED =
  "ShowSteward's background service from before is still running and did not stop when asked. " +
  "Choose Quit from the ShowSteward icon in the system tray (or the menu bar on a Mac), then open ShowSteward again.";

export async function ensureCore<T>(deps: EnsureCoreDeps<T>): Promise<EnsureCoreResult<T>> {
  const hint = await deps.readHint();
  const candidates = [...new Set([hint?.endpoint, deps.endpoint].filter((e): e is string => Boolean(e)))];
  let replaced = false;
  for (const endpoint of candidates) {
    const answer = await deps.connect(endpoint);
    if (answer === null) continue;
    let verdict: CoreVerdict;
    if (answer === INCOMPATIBLE) {
      verdict = { stale: true, reason: "it speaks another protocol version" };
    } else {
      verdict = deps.examine ? await deps.examine(answer, hint) : { stale: false };
      if (!verdict.stale) return { connection: answer, endpoint, how: "found" };
    }
    if (!deps.stop) throw new CoreStartError(`ShowSteward's background service cannot be used: ${verdict.reason}.`);
    try {
      await deps.stop({ connection: answer === INCOMPATIBLE ? null : answer, hint, endpoint });
    } catch (err) {
      throw new CoreStartError(STALE_CORE_STAYED, { cause: err });
    }
    replaced = true;
  }

  let launched: CoreLaunchResult;
  try {
    launched = await deps.launch();
  } catch (err) {
    throw new CoreStartError(`ShowSteward's background service did not start: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
  }
  const connection = await deps.connect(launched.endpoint);
  if (connection === null || connection === INCOMPATIBLE) throw new CoreStartError("ShowSteward's background service started but does not answer.");
  const how = launched.kind === "ready" ? (replaced ? "restarted" : "started") : "joined";
  return { connection, endpoint: launched.endpoint, how };
}

/** Windows refuses a file for a moment while something else (an antivirus, or the Core replacing it) has it. */
const HELD = new Set(["EPERM", "EBUSY", "EACCES"]);
const HELD_WAITS_MS = [10, 20, 40, 80, 160, 320];

async function readHeld(file: string, read: (file: string) => Promise<string>): Promise<string> {
  for (const ms of HELD_WAITS_MS) {
    try {
      return await read(file);
    } catch (err) {
      if (!HELD.has((err as NodeJS.ErrnoException).code ?? "")) throw err;
      await new Promise((resolve) => setTimeout(resolve, ms));
    }
  }
  return read(file);
}

/** Reads core.json, again for a moment if something else has it; null if it is missing, unreadable or not the expected shape. */
export async function readCoreHint(file: string, read = (at: string): Promise<string> => readFile(at, "utf8")): Promise<CoreHint | null> {
  try {
    const data = JSON.parse(await readHeld(file, read)) as Partial<CoreHint> | null;
    if (typeof data?.endpoint !== "string" || !Number.isInteger(data.pid)) return null;
    const hint: CoreHint = { pid: data.pid!, endpoint: data.endpoint };
    if (typeof data.appVersion === "string") hint.appVersion = data.appVersion;
    if (Number.isInteger(data.protocolVersion)) hint.protocolVersion = data.protocolVersion!;
    return hint;
  } catch {
    return null;
  }
}
