/**
 * ShowSteward's MCP bridge: the program an AI assistant starts as a command (S-26's setup line).
 * It relays the assistant's JSON-RPC messages between stdin/stdout and the Core's loopback MCP
 * endpoint (relay.ts). It imports nothing but Node's own modules, so it starts fast and runs from
 * dist/ with plain Node, or inside the installed app with ELECTRON_RUN_AS_NODE=1.
 *
 *   node packages/core/dist/mcp-bridge/main.js            (development)
 *   ShowSteward.exe <app>/.../core/dist/mcp-bridge/main.js (installed; ELECTRON_RUN_AS_NODE=1)
 *
 * Environment:
 *   SHOWSTEWARD_ASSISTANT_KEY   the assistant's key (only from the environment, so it stays out of process lists)
 *   SHOWSTEWARD_DATA_DIR        ShowSteward's data folder (default: where the installed app keeps it)
 *
 * stdout carries MCP messages only; anything else goes to stderr.
 */
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runRelay } from "./relay.js";
import { endpointUrl } from "./endpoint.js";
import { holdPresence } from "./presence.js";

const log = (line: string): void => {
  process.stderr.write(`showsteward-mcp: ${line}\n`);
};
process.stdout.on("error", () => process.exit(0));

/** Where the installed app keeps its data (the same rule as the Core's app/data-root.ts). */
function defaultDataDir(): string {
  if (process.platform === "win32") return path.win32.join(process.env.APPDATA ?? path.win32.join(os.homedir(), "AppData", "Roaming"), "ShowSteward");
  if (process.platform === "darwin") return path.posix.join(os.homedir(), "Library", "Application Support", "ShowSteward");
  return path.posix.join(process.env.XDG_CONFIG_HOME || path.posix.join(os.homedir(), ".config"), "ShowSteward");
}

const key = process.env.SHOWSTEWARD_ASSISTANT_KEY || "";
const dataDir = process.env.SHOWSTEWARD_DATA_DIR ? path.resolve(process.env.SHOWSTEWARD_DATA_DIR) : defaultDataDir();
if (!key) log("no key: set SHOWSTEWARD_ASSISTANT_KEY to the key ShowSteward gave this assistant (Studio, Connections, AI assistants).");

const endpoint = () => endpointUrl(dataDir, (file) => readFile(file, "utf8"));
// S-26 "Connected now", for as long as the assistant app runs this bridge.
const presence = holdPresence({ key, endpoint, fetch: globalThis.fetch, log });
await runRelay({ input: process.stdin, output: process.stdout, log, key, endpoint, fetch: globalThis.fetch });
presence.stop();
process.exit(0);
