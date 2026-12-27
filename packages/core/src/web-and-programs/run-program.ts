/**
 * Running a Run a program step (decision record 63, S-17-run).
 *
 * - The program is started by itself with its arguments as a list (child_process.spawn, `shell: false`),
 *   never through a shell or a command prompt, so nothing in the arguments can start anything else.
 * - Only the event's numbers are put in, as digits (protocol programArguments), after the arguments are
 *   split, so they can't add an argument either.
 * - On Windows a .bat or .cmd file is refused: Windows can start one only through a command prompt
 *   (cmd.exe reads the whole line again, with its own rules for & | < > ^ %), and Node itself refuses to
 *   start one without a shell since its 2024 security fix (CVE-2024-27980). A streamer who needs a script
 *   chooses the program that runs it (python.exe, powershell.exe) and gives the script as an argument.
 * - A program runs only when the streamer chose it in the file dialog on this PC (`allowed`), and only
 *   with the arguments and folder it was chosen with (the fifth review, WEB5-2): a rule from a set-up
 *   file, a rule file or an assistant can never name one to run, nor give a chosen one other arguments.
 * - It gets this computer's environment without what is ShowSteward's own (WEB5-5): the Core runs as
 *   Node with ELECTRON_RUN_AS_NODE, which would start any Electron program (Firebot, Discord) as Node.
 * - "Wait for it to finish, at most N seconds": still running then, it is left running and the rule
 *   carries on. A program that can't be started, or ends with an error code, fails the step.
 * - Starting programs is handed to the Core by the process entry only (lesson 78): a Core built without
 *   a starter runs nothing.
 */
import path from "node:path";
import type { ChildProcess, SpawnOptions } from "node:child_process";
import { isBatchFile, programArguments, programArgumentsProblem, programName, type ProgramStep } from "@showsteward/protocol";
import { StepFailure } from "./web-request.js";
import type { Logger } from "../ports/index.js";

/** child_process.spawn, given by the process entry. */
export type ProgramStarter = (file: string, args: readonly string[], options: SpawnOptions) => ChildProcess;

export interface ProgramOutcome {
  /** "Finished in 2.1 s", "Started", "Still running after 30 seconds: left running". */
  words: string;
  ms: number;
  /** The program's name and arguments, as run. */
  ran: string;
}

export interface ProgramRunner {
  run(step: ProgramStep, variables: Readonly<Record<string, string>>, signal: AbortSignal): Promise<ProgramOutcome>;
  /** What stops the step working, in plain words, or null. */
  problem(step: ProgramStep): string | null;
}

export interface ProgramRunnerDeps {
  /** Null: this Core runs no programs (a Core built in a test). */
  starter: ProgramStarter | null;
  /** Whether the streamer chose this program on this PC: with these arguments and folder, with others, or not at all. */
  allowed(step: { program: string; args: string; startIn: string | null }): "yes" | "other-arguments" | "no";
  platform: NodeJS.Platform;
  now(): number;
  logger: Logger;
}

/** File paths as that system writes them, whichever one this runs on. */
export const pathsOf = (platform: NodeJS.Platform): path.PlatformPath => (platform === "win32" ? path.win32 : path.posix);

/** The refusal for a program that can't be run here, or null. Shared with programs.allow. */
export function programRefusal(file: string, platform: NodeJS.Platform): string | null {
  if (!pathsOf(platform).isAbsolute(file)) return "Choose the program with Choose, so ShowSteward knows where it is.";
  if (platform === "win32" && isBatchFile(file))
    return "ShowSteward can't run .bat or .cmd files: Windows starts them through a command prompt, which ShowSteward never uses. Choose the program itself.";
  return null;
}

/**
 * The environment a program is started with: this computer's, without ShowSteward's own values
 * (WEB5-5). ELECTRON_RUN_AS_NODE would make an Electron program start as plain Node; the
 * SHOWSTEWARD_ ones say where ShowSteward keeps its data and how it starts its windows.
 */
export function programEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(env)) {
    const upper = name.toUpperCase();
    if (upper === "ELECTRON_RUN_AS_NODE" || upper.startsWith("SHOWSTEWARD_")) continue;
    out[name] = value;
  }
  return out;
}

/** "2.1 s"; under a tenth of a second is "0.1 s", never "0.0 s". */
const seconds = (ms: number): string => `${Math.max(0.1, ms / 1000).toFixed(1)} s`;

/** "lightshow.exe --pattern sparkle --times 5", with spaced arguments in quotes. */
export const ranWords = (file: string, args: readonly string[]): string =>
  [programName(file), ...args.map((a) => (a === "" || /\s/.test(a) ? `"${a}"` : a))].join(" ").slice(0, 600);

export function createProgramRunner(deps: ProgramRunnerDeps): ProgramRunner {
  const log = deps.logger.child("run-program");

  function problem(step: ProgramStep): string | null {
    if (step.program === null || !step.program.trim()) return "Choose the program to run.";
    const refused = programRefusal(step.program, deps.platform);
    if (refused) return refused;
    const args = programArgumentsProblem(step.args);
    if (args) return args;
    const allowed = deps.allowed({ program: step.program, args: step.args, startIn: step.startIn });
    if (allowed === "no") return "Choose the program again: ShowSteward runs only a program you chose on this PC.";
    if (allowed === "other-arguments")
      return "Choose the program again to run it with these arguments and this folder: ShowSteward runs a program only with the ones it was chosen with on this PC.";
    return null;
  }

  /** A Mac app is a folder: `open` starts it, waiting for it with -W. */
  function command(file: string, args: readonly string[], wait: boolean): { file: string; args: string[] } {
    if (deps.platform === "darwin" && /\.app\/?$/i.test(file)) return { file: "/usr/bin/open", args: [...(wait ? ["-W"] : []), "-a", file, "--args", ...args] };
    return { file, args: [...args] };
  }

  async function run(step: ProgramStep, variables: Readonly<Record<string, string>>, signal: AbortSignal): Promise<ProgramOutcome> {
    if (!deps.starter) throw new StepFailure("Running programs is switched off in this copy of ShowSteward.", "off");
    const bad = problem(step);
    if (bad) throw new StepFailure(bad, "not-ready");
    const file = step.program!;
    const args = programArguments(step.args, variables);
    const ran = ranWords(file, args);
    const how = command(file, args, step.wait);
    const started = deps.now();
    let child: ChildProcess;
    try {
      child = deps.starter(how.file, how.args, {
        cwd: step.startIn ?? path.dirname(file),
        shell: false,
        windowsHide: true,
        windowsVerbatimArguments: false,
        detached: !step.wait,
        stdio: "ignore",
        env: programEnvironment(process.env),
      });
    } catch (err) {
      throw failed(err, file);
    }
    // Heard from the start, so an exit is never missed.
    const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
      child.once("exit", (code, sig) => resolve({ code, signal: sig })),
    );
    // Started, or not: Node says which on the next turn.
    await new Promise<void>((resolve, reject) => {
      child.once("spawn", () => resolve());
      child.once("error", (err) => reject(failed(err, file)));
    });
    if (!step.wait) {
      child.unref();
      log.info("program started", { program: programName(file) });
      return { words: "Started", ms: Math.max(0, deps.now() - started), ran };
    }
    const limitMs = step.waitSeconds * 1000;
    const ended = await new Promise<{ code: number | null; signal: NodeJS.Signals | null } | "still running" | "stopped">((resolve) => {
      const timer = setTimeout(() => resolve("still running"), limitMs);
      const onAbort = (): void => {
        clearTimeout(timer);
        resolve("stopped");
      };
      signal.addEventListener("abort", onAbort, { once: true });
      void exited.then((end) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        resolve(end);
      });
    });
    const ms = Math.max(0, deps.now() - started);
    if (ended === "still running" || ended === "stopped") {
      // Left running: it is the streamer's program, and may be meant to stay.
      child.unref();
      log.info("program left running", { program: programName(file), seconds: step.waitSeconds });
      return { words: `Still running after ${step.waitSeconds} second${step.waitSeconds === 1 ? "" : "s"}: left running`, ms, ran };
    }
    if (ended.code !== 0) {
      const why = ended.code === null ? `It was stopped (${ended.signal ?? "by the system"}).` : `It ended with error code ${ended.code}.`;
      log.warn("program ended with an error", { program: programName(file), code: ended.code, signal: ended.signal });
      throw new StepFailure(why, `exit-${ended.code ?? ended.signal ?? "signal"}`);
    }
    log.info("program finished", { program: programName(file), ms });
    return { words: `Finished in ${seconds(ms)}`, ms, ran };
  }

  function failed(err: unknown, file: string): StepFailure {
    const code = (err as { code?: unknown } | null)?.code;
    const c = typeof code === "string" ? code : err instanceof Error ? err.name : "unknown";
    log.warn("program could not start", { program: programName(file), code: c });
    if (c === "ENOENT") return new StepFailure(`ShowSteward couldn't find the program: ${file}`, c);
    if (c === "EACCES" || c === "EPERM") return new StepFailure(`This computer wouldn't let ShowSteward start ${programName(file)} (${c}).`, c);
    if (c === "EINVAL") return new StepFailure(`${programName(file)} can't be started as a program (${c}). Choose the program itself.`, c);
    return new StepFailure(`ShowSteward couldn't start ${programName(file)} (${c}).`, c);
  }

  return { run, problem };
}
