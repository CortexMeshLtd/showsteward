/** Connecting the window process to the Core. Electron-free. */
import net from "node:net";
import { createIpcClient, type IpcClient } from "@showsteward/core/ipc-client";
import { appContract, type AppContract } from "@showsteward/protocol";
import { INCOMPATIBLE } from "./ensure-core.js";
import { createSilence } from "./silence.js";

export type CoreClient = IpcClient<AppContract>;

/**
 * Does anything listen on the endpoint? Answers at once when nothing does (no retry loop). Windows gives up
 * after 30 seconds (ETIMEDOUT) on one that holds it and takes no more connections: a frozen Core asked often.
 */
export function listening(endpoint: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection(endpoint);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", (err: NodeJS.ErrnoException) => resolve(err.code === "ETIMEDOUT"));
  });
}

/**
 * A connected client (handshake done), INCOMPATIBLE if the Core answers in another protocol
 * version or is from before both ends proved themselves (`keyFile`: ipcKeyFile), or null if no Core answers within the timeout (time the PC slept is not counted). The
 * client keeps reconnecting by itself afterwards if the Core goes away.
 */
export async function openCore(endpoint: string, keyFile: string, timeoutMs = 5_000): Promise<CoreClient | typeof INCOMPATIBLE | null> {
  if (!(await listening(endpoint))) return null;
  // One connection for the whole wait: a frozen Core on Windows holds only a few more.
  const client = createIpcClient({ contract: appContract, endpoint, keyFile, helloTimeoutMs: Math.max(5_000, timeoutMs) });
  const state = await new Promise<"connected" | "incompatible" | "none">((resolve) => {
    const every = timeoutMs / 10;
    const silence = createSilence(every);
    const timer = setInterval(() => {
      if (silence.pass() >= timeoutMs) done("none");
    }, every);
    const stop = client.onStateChange((state) => {
      if (state === "connected" || state === "incompatible") done(state);
      else if (state === "closed") done("none");
    });
    function done(result: "connected" | "incompatible" | "none"): void {
      clearInterval(timer);
      stop();
      resolve(result);
    }
    if (client.state === "connected") done("connected");
  });
  if (state === "connected") return client;
  client.close();
  return state === "incompatible" ? INCOMPATIBLE : null;
}

/** As openCore, with a Core of another protocol version counted as no Core. */
export async function connectCore(endpoint: string, keyFile: string, timeoutMs = 5_000): Promise<CoreClient | null> {
  const answer = await openCore(endpoint, keyFile, timeoutMs);
  return answer === INCOMPATIBLE ? null : answer;
}

/** The process of the Core on this connection, as it says itself; null if it doesn't say (it is stopping, or another version). */
export const pidOf = (client: Pick<CoreClient, "request">): Promise<number | null> =>
  client.request("app.heartbeat", {}, { timeoutMs: 2_000 }).then(
    (beat) => beat.pid,
    () => null,
  );

/**
 * Sends app.quit to a Core that speaks another protocol version, by greeting it in its own
 * version (from its core.json). app.quit takes and returns nothing in every version so far. One from
 * before both ends proved themselves is asked too; whatever answers there is told nothing else.
 */
export async function requestQuitInVersion(endpoint: string, keyFile: string, protocolVersion: number): Promise<void> {
  const client = createIpcClient({ contract: appContract, endpoint, keyFile, older: true, protocolVersion, backoff: { maxDelayMs: 200 } });
  try {
    await client.request("app.quit", {}, { timeoutMs: 2_000 });
  } finally {
    client.close();
  }
}
