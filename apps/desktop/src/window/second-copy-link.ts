/**
 * X-13 (UX-098): the local channel between the copy of the window program that is running and a
 * second copy that was opened. Electron-free, so it is tested with real sockets.
 *
 * The copy that is running listens on windowEndpoint() (a named pipe on Windows, a socket file
 * elsewhere: never a network port) and answers each ask once its own event loop has handled it, so
 * an answer means it is alive and has acted. It also writes window.json (its process and the
 * channel), so a second copy can end it when it does not answer. A second copy asks, and waits.
 */
import { rmSync } from "node:fs";
import { chmod, lstat, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { stuckProcess, type WindowHint } from "./second-copy.js";

/** hello: the first ask (Electron has already passed on what was asked for). front: Bring it to the front. */
export type SecondCopyAsk = "hello" | "front";

const MAX_LINE = 256;

export interface WindowAnswerHost {
  close(): void;
}

/**
 * The socket's folder, which is the Core's too: the Core refuses to start in one others can open (core, ipc/server.ts),
 * and this process is often the first to make it. Beta 8 left it readable by others, so one like that is closed
 * again. One that others could write in, or that isn't this user's, is left for the Core to refuse.
 */
async function privateFolder(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const info = await lstat(dir);
  if (info.isDirectory() && info.uid === process.getuid?.() && (info.mode & 0o077) !== 0 && (info.mode & 0o022) === 0) await chmod(dir, 0o700);
}

/**
 * Listens for second copies. `answer` acts on an ask; the reply goes once it has run. `silent`
 * (development test runs only) leaves every ask unanswered, as a stuck copy would.
 */
export async function startWindowAnswer(options: {
  endpoint: string;
  hintFile: string;
  answer: (ask: SecondCopyAsk) => void;
  silent?: () => boolean;
  log?: (message: string) => void;
}): Promise<WindowAnswerHost> {
  const server = net.createServer((socket) => {
    let text = "";
    socket.setEncoding("utf8");
    socket.on("error", () => socket.destroy());
    socket.on("data", (chunk: string) => {
      text += chunk;
      if (text.length > MAX_LINE) {
        socket.destroy();
        return;
      }
      const end = text.indexOf("\n");
      if (end < 0) return;
      const ask = text.slice(0, end).trim();
      text = "";
      if (ask !== "hello" && ask !== "front") {
        socket.destroy();
        return;
      }
      if (options.silent?.()) return;
      try {
        options.answer(ask);
      } catch (err) {
        options.log?.(`Second copy: ${err instanceof Error ? err.message : String(err)}`);
      }
      socket.end(`${JSON.stringify({ pid: process.pid })}\n`);
    });
  });
  const isPipe = options.endpoint.startsWith("\\\\");
  await new Promise<void>((resolve, reject) => {
    const listen = (retry: boolean): void => {
      server.once("error", (err: NodeJS.ErrnoException) => {
        // A socket file left by a copy that crashed: this copy holds the single-instance lock, so it is nobody's.
        if (retry && !isPipe && err.code === "EADDRINUSE") {
          rmSync(options.endpoint, { force: true });
          listen(false);
        } else reject(err);
      });
      server.listen(options.endpoint, () => resolve());
    };
    if (!isPipe) void privateFolder(path.dirname(options.endpoint)).then(() => listen(true), reject);
    else listen(true);
  });
  const hint: WindowHint = { pid: process.pid, endpoint: options.endpoint };
  const temp = `${options.hintFile}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(hint)}\n`)
    .then(() => rename(temp, options.hintFile))
    .catch((err: unknown) => options.log?.(`window.json not written: ${err instanceof Error ? err.message : String(err)}`));
  server.unref();
  return {
    close: () => {
      server.close();
      if (!isPipe) rmSync(options.endpoint, { force: true });
    },
  };
}

/**
 * Asks the copy that is running. Resolves true when it answered within `timeoutMs`, false when it did
 * not (or nothing listens). `late` hears an answer that comes after the timeout: the copy came back.
 */
export function askRunningCopy(endpoint: string, ask: SecondCopyAsk, timeoutMs: number, late?: () => void): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    let socket: net.Socket | null = null;
    let again: ReturnType<typeof setTimeout> | undefined;
    const settle = (answered: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(again);
      resolve(answered);
    };
    const connect = (): void => {
      const mine = net.createConnection(endpoint);
      socket = mine;
      mine.setEncoding("utf8");
      let text = "";
      let connected = false;
      mine.on("connect", () => {
        connected = true;
        mine.write(`${ask}\n`);
      });
      mine.on("data", (chunk: string) => {
        text += chunk;
        if (!text.includes("\n")) return;
        mine.destroy();
        if (settled) late?.();
        else settle(true);
      });
      // Nothing listening yet (a copy in its first moments): try again until the time is up.
      mine.on("error", () => {
        if (!connected && !settled) again = setTimeout(connect, RETRY_MS);
      });
      mine.on("close", () => {
        if (connected) settle(false);
      });
    };
    connect();
    const timer = setTimeout(() => {
      settle(false);
      // Still heard if it comes, but nothing waits on it.
      socket?.unref();
    }, timeoutMs);
  });
}

const RETRY_MS = 200;

/** The stuck copy's process, from its window.json, or null. */
export async function readStuckProcess(hintFile: string, endpoint: string): Promise<number | null> {
  try {
    return stuckProcess(JSON.parse(await readFile(hintFile, "utf8")), endpoint, process.pid);
  } catch {
    return null;
  }
}
