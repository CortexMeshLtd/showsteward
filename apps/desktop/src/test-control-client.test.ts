/**
 * The end-to-end tests' end of test-control.ts, and what they ask of the processes they start. Not a test file itself: Vitest
 * runs only `*.unit.test.ts`, `*.int.test.ts` and `*.e2e.test.ts`, and the `.test.` in its name keeps it out of the packed app.
 */
import type { ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { expect, vi } from "vitest";

export const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
/** Once that process has gone. */
export const gone = (pid: number, what: string): Promise<void> =>
  vi.waitFor(() => expect(alive(pid), `${what} has stopped`).toBe(false), { timeout: 10_000, interval: 50 });
/** Once it has ended by itself, with this code. */
export const ended = (child: ChildProcess, code: number, words: () => string): Promise<void> =>
  vi.waitFor(() => expect(child.exitCode, words()).toBe(code), { timeout: 20_000, interval: 50 });

/** A place for the socket: a named pipe on Windows. */
export const controlPath = (folder: string): string =>
  process.platform === "win32" ? `\\\\.\\pipe\\showsteward-e2e-${randomUUID()}` : join(folder, "control.sock");

export interface ConsoleEvent {
  event: "console";
  window: string;
  level: string;
  message: string;
  source: string;
}

/** The test's end of src/test-control.ts: a local socket the app connects to. */
export class Control {
  private socket: Socket | null = null;
  private next = 1;
  private readonly pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  readonly console: ConsoleEvent[] = [];
  /** The app has connected. */
  ready = false;
  readonly server: Server;

  constructor(readonly path: string) {
    this.server = createServer((socket) => {
      this.socket = socket;
      createInterface({ input: socket }).on("line", (line) => {
        const msg = JSON.parse(line) as { event?: string; id?: number; ok?: boolean; value?: unknown; error?: string };
        if (msg.event === "ready") return void (this.ready = true);
        if (msg.event === "console") return void this.console.push(msg as ConsoleEvent);
        const waiting = this.pending.get(msg.id!);
        this.pending.delete(msg.id!);
        if (msg.ok) waiting?.resolve(msg.value);
        else waiting?.reject(new Error(msg.error));
      });
    });
  }

  listen(): Promise<void> {
    return new Promise((resolve) => this.server.listen(this.path, resolve));
  }

  send<T>(command: Record<string, unknown>, timeoutMs = 20_000): Promise<T> {
    const socket = this.socket;
    if (!socket) return Promise.reject(new Error("the app has not connected"));
    return new Promise<T>((resolve, reject) => {
      const id = this.next++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`no answer to ${JSON.stringify(command).slice(0, 120)}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => (clearTimeout(timer), resolve(v as T)),
        reject: (e) => (clearTimeout(timer), reject(e)),
      });
      socket.write(`${JSON.stringify({ id, ...command })}\n`);
    });
  }

  /** Runs script in the Studio page and gives back its (JSON) value. */
  eval<T>(js: string): Promise<T> {
    return this.send<T>({ op: "eval", window: "studio", js });
  }

  /** Waits until script in the Studio page gives something truthy, and gives that back. */
  waitFor<T>(js: string, what: string, timeout = 15_000): Promise<T> {
    return vi.waitFor(
      async () => {
        const value = await this.eval<T>(js);
        if (!value) throw new Error(`still waiting for ${what}`);
        return value;
      },
      { timeout, interval: 100 },
    );
  }

  async capture(file: string): Promise<void> {
    await writeFile(file, Buffer.from(await this.send<string>({ op: "capture", window: "studio" }), "base64"));
  }

  close(): void {
    this.socket?.destroy();
    this.server.close();
  }
}
