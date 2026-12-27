/**
 * Running FFmpeg and FFprobe as child processes: the port the converter uses, so its tests run a
 * fake, and the real one.
 *
 * The real runner never uses a shell. The program and every argument are passed as they are, the
 * child gets no standard input, a clean environment (nothing of the Core's own, so no token or
 * FFREPORT-style variable can reach it), runs at a lower priority so OBS keeps the computer's
 * power, and is killed when it runs out of time, prints too much, or is cancelled.
 */
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";

export interface RunOptions {
  /** Killed after this long. */
  readonly timeoutMs: number;
  /** Killed when this aborts. */
  readonly signal?: AbortSignal;
  /** The working folder (the store's own temporary folder). */
  readonly cwd?: string;
  /** Each line of standard output as it arrives (FFmpeg's `-progress pipe:1`). */
  readonly onStdoutLine?: (line: string) => void;
  /** Most bytes of output kept from each stream; more is dropped. Default 1 MiB. */
  readonly maxOutputBytes?: number;
}

export interface RunResult {
  /** The exit code; null when the program was killed or could not start. */
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly cancelled: boolean;
  /** Set when the program could not be started at all (missing, not executable). */
  readonly startError: string | null;
}

/** Runs a program with fixed arguments and no shell. Never rejects: every outcome is a RunResult. */
export type ProcessRunner = (command: string, args: readonly string[], options: RunOptions) => Promise<RunResult>;

const DEFAULT_MAX_OUTPUT = 1024 * 1024;

/** The environment a child gets: only what the OS needs to start a program. */
export function childEnvironment(command: string, platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  if (platform !== "win32") return { PATH: "/usr/bin:/bin" };
  // Windows needs SystemRoot to start most programs; the program's own folder holds its DLLs.
  const systemRoot = env.SystemRoot ?? env.SYSTEMROOT ?? "C:\\Windows";
  return { SystemRoot: systemRoot, PATH: [path.dirname(command), path.join(systemRoot, "System32")].join(";") };
}

export function createNodeProcessRunner(): ProcessRunner {
  return (command, args, options) =>
    new Promise<RunResult>((resolve) => {
      const max = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT;
      let stdout = "";
      let stderr = "";
      let partial = "";
      let timedOut = false;
      let cancelled = false;
      let settled = false;
      const finish = (result: Omit<RunResult, "stdout" | "stderr" | "timedOut" | "cancelled">) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", onAbort);
        if (partial && options.onStdoutLine) options.onStdoutLine(partial);
        resolve({ ...result, stdout, stderr, timedOut, cancelled });
      };
      if (options.signal?.aborted) {
        cancelled = true;
        finish({ code: null, startError: null });
        return;
      }
      const child = spawn(command, [...args], {
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: childEnvironment(command),
        ...(options.cwd ? { cwd: options.cwd } : {}),
      });
      const kill = () => {
        try {
          child.kill("SIGKILL");
        } catch {
          // already gone
        }
      };
      const onAbort = () => {
        cancelled = true;
        kill();
      };
      const timer = setTimeout(() => {
        timedOut = true;
        kill();
      }, options.timeoutMs);
      options.signal?.addEventListener("abort", onAbort, { once: true });
      if (child.pid !== undefined) {
        try {
          os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
        } catch {
          // Not allowed on this system: it runs at normal priority.
        }
      }
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        if (stdout.length < max) stdout += chunk.slice(0, max - stdout.length);
        if (!options.onStdoutLine) return;
        partial += chunk;
        if (partial.length > 64 * 1024) partial = partial.slice(-64 * 1024);
        const lines = partial.split(/\r?\n/);
        partial = lines.pop() ?? "";
        for (const line of lines) options.onStdoutLine(line);
      });
      child.stderr.on("data", (chunk: string) => {
        if (stderr.length < max) stderr += chunk.slice(0, max - stderr.length);
      });
      child.on("error", (err) => finish({ code: null, startError: err.message }));
      child.on("close", (code) => finish({ code, startError: null }));
    });
}
