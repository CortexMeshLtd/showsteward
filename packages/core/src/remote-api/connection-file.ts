/**
 * The connection file ShowSteward's own plugins connect with (decision 44; protocol local-apps.ts):
 * where to connect and the local key, in a place that doesn't depend on the data folder.
 *
 * - Written whole or not at all, and readable by this account only (0600; on Windows the folder,
 *   %LOCALAPPDATA%\ShowSteward, is already the user's own).
 * - The last ShowSteward started wins: it replaces the file. Each removes it only while it is its own.
 * - A crash leaves it behind: its pid has gone, so plugins ignore it, and the next start replaces it.
 */
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { LOCAL_CONNECTION_FILE, parseLocalConnection, type LocalConnection } from "@showsteward/protocol";
import { createNodeFileSystem } from "../settings/index.js";

const fs = createNodeFileSystem();

export async function writeConnectionFile(dir: string, connection: LocalConnection): Promise<void> {
  await fs.ensureDir(dir);
  await fs.writeAtomic(path.join(dir, LOCAL_CONNECTION_FILE), `${JSON.stringify(connection)}\n`, 0o600);
}

/** Removes the file if it is still the one written with this key. */
export async function removeConnectionFile(dir: string, key: string): Promise<void> {
  const file = path.join(dir, LOCAL_CONNECTION_FILE);
  const text = await readFile(file, "utf8").catch(() => null);
  if (text !== null && parseLocalConnection(text)?.key === key) await rm(file, { force: true });
}
