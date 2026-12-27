/**
 * The key of the Core's pipe: 32 random bytes in `ipc.key` in the data folder, which only this account of the computer can read. Both
 * ends prove that they have it before anything else is said (proof.ts), and neither ever sends it. The Core makes it, once it has the
 * endpoint and so is the only one; a window reads it each time it connects. It is no setting: no backup, set-up file or support bundle
 * has it, and a data folder that comes back without it is given it, or a new one, by the Core.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export const IPC_KEY_FILE = "ipc.key";
export const ipcKeyFile = (dataRoot: string): string => path.join(dataRoot, IPC_KEY_FILE);

const KEY = /^[A-Za-z0-9_-]{43}$/;

/** Null: it isn't there, or isn't a key. */
export function readIpcKey(file: string): string | null {
  try {
    const text = readFileSync(file, "utf8").trim();
    return KEY.test(text) ? text : null;
  } catch {
    return null;
  }
}

/** For the Core that has the endpoint. `key`: the one it uses already, written again when the file no longer has it. */
export async function keepIpcKey(file: string, key?: string): Promise<string> {
  // Windows refuses a file for a moment while something else has it, an antivirus say.
  for (let left = 5; ; left--) {
    const had = readIpcKey(file);
    if (had !== null && (key === undefined || had === key)) return had;
    const next = key ?? randomBytes(32).toString("base64url");
    const part = `${file}.${process.pid}.part`;
    try {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(part, `${next}\n`, { mode: 0o600 });
      await rename(part, file);
      return next;
    } catch (err) {
      await rm(part, { force: true }).catch(() => undefined);
      if (left <= 0) throw err;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
}
