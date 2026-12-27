/**
 * How the plugin finds ShowSteward on this PC, with nothing to paste (decision 44): while it runs,
 * ShowSteward writes a connection file (protocol local-apps.ts) with its Remote API's port and a key
 * made fresh at each start. The file's place doesn't depend on ShowSteward's data folder:
 * %LOCALAPPDATA%\ShowSteward on Windows, ~/Library/Application Support/ShowSteward on a Mac.
 * SHOWSTEWARD_CONNECTION_DIR overrides it, as it does for the app (tests and throwaway copies).
 */
import { CONNECTION_DIR_ENV, LOCAL_CONNECTION_FILE, parseLocalConnection, type LocalConnection } from "@showsteward/protocol";
import path from "node:path";

export interface EndpointDeps {
  env: Record<string, string | undefined>;
  platform: string;
  home: string;
  readFile(file: string): Promise<string>;
  /** Whether a process is running. */
  isRunning(pid: number): boolean;
}

/** The folder ShowSteward writes its connection file to (the same rule as the Core's app/data-root.ts). */
export function connectionFolder(deps: Pick<EndpointDeps, "env" | "platform" | "home">): string {
  const override = deps.env[CONNECTION_DIR_ENV];
  if (override) return path.resolve(override);
  if (deps.platform === "win32") return path.join(deps.env.LOCALAPPDATA || path.join(deps.home, "AppData", "Local"), "ShowSteward");
  if (deps.platform === "darwin") return path.join(deps.home, "Library", "Application Support", "ShowSteward");
  return path.join(deps.env.XDG_CONFIG_HOME || path.join(deps.home, ".config"), "ShowSteward");
}

/** Where ShowSteward is and its key, or null when it isn't running: no file, a broken one, or one left by a copy that has gone. */
export async function readConnection(deps: EndpointDeps): Promise<LocalConnection | null> {
  const text = await deps.readFile(path.join(connectionFolder(deps), LOCAL_CONNECTION_FILE)).catch(() => null);
  const connection = text === null ? null : parseLocalConnection(text);
  return connection && deps.isRunning(connection.pid) ? connection : null;
}
