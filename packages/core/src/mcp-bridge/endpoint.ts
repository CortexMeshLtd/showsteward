/**
 * Finds the Core's MCP endpoint: `<data folder>/assistants.json`, written while "Allow assistants
 * to connect" is on (../assistants). Only its port is used, and the address is always
 * 127.0.0.1, so a changed file cannot send the key anywhere else. A file left by a copy that did
 * not close properly is passed over: its port may be another program's by now, and the key would
 * go to that.
 */
import path from "node:path";

/** The same name as the assistants module's ENDPOINT_FILE (the bridge imports nothing from the Core). */
export const ENDPOINT_FILE_NAME = "assistants.json";

/** Whether a process is running: one this user may not signal (EPERM) still is. */
export function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

export async function endpointUrl(
  dataDir: string,
  read: (file: string) => Promise<string>,
  running: (pid: number) => boolean = isRunning,
): Promise<string | null> {
  let text: string;
  try {
    text = await read(path.join(dataDir, ENDPOINT_FILE_NAME));
  } catch {
    return null;
  }
  try {
    const { port, pid } = JSON.parse(text) as { port?: unknown; pid?: unknown };
    // 0 and below mean a group of processes to kill(), not one program.
    if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0 || !running(pid)) return null;
    return typeof port === "number" && Number.isInteger(port) && port > 0 && port < 65536 ? `http://127.0.0.1:${port}/mcp` : null;
  } catch {
    return null;
  }
}
