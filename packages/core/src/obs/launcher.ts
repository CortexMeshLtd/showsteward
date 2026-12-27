/**
 * "Open OBS" (X-01 "OBS not found", X-13 "Fix it"): starts OBS Studio on this computer when the
 * streamer asks. Never closes or restarts OBS (../obs-setup does, when asked to switch its remote control on), and
 * never starts anything but OBS's own program. The real ports are ObsComputer's (../obs-setup/computer.ts).
 *
 * - Windows: the program is found where a running OBS was last seen (the process probe), or in the
 *   default install folder under Program Files, in Steam's, or where OBS's installer says. OBS must start with its working folder set to the
 *   folder holding obs64.exe (https://obsproject.com/kb/launch-parameters: "make sure to also set
 *   a working directory ... which must point to the folder where obs64.exe is located").
 * - macOS: `open -a OBS`, as OBS's launch-parameters page shows; macOS finds the app itself.
 * - Linux: `obs` on the PATH.
 *
 * Already open: says so and starts nothing (a second OBS would ask about running twice).
 */
import path from "node:path";
import type { ObsLaunchResult } from "@showsteward/protocol";
import type { Logger } from "../ports/index.js";
import type { ObsProcessProbe } from "./process-probe.js";

export interface ObsLauncherDeps {
  platform: NodeJS.Platform;
  /** For %ProgramFiles% and %ProgramW6432%. */
  env: NodeJS.ProcessEnv;
  probe: ObsProcessProbe | null;
  /** True when the file exists. */
  exists: (file: string) => Promise<boolean>;
  /** Other places the system says OBS is installed: programs, checked on disk before use. */
  places?: () => Promise<string[]>;
  /** Starts a program detached from ShowSteward. Rejects when it could not be started. */
  start: (file: string, args: readonly string[], cwd: string | null) => Promise<void>;
  logger: Logger;
}

export interface ObsLauncher {
  launch(): Promise<ObsLaunchResult>;
}

const NOT_FOUND =
  "ShowSteward could not find OBS on this computer. Open it yourself from the Start menu or your desktop. ShowSteward connects as soon as it is running.";
const FAILED = "OBS did not start. Open it yourself; ShowSteward connects as soon as it is running.";
const ALREADY = "OBS is already open. ShowSteward connects to it by itself.";

/** Where Windows installs keep obs64.exe: first those `seen`, then OBS's own installer's folder and Steam's (checked on disk before use). */
export function windowsObsCandidates(env: NodeJS.ProcessEnv, seen: readonly string[]): string[] {
  const p = path.win32;
  const roots = [env.ProgramW6432, env.ProgramFiles, "C:\\Program Files"].filter((r): r is string => typeof r === "string" && r.trim() !== "");
  const steam = env["ProgramFiles(x86)"]?.trim();
  const found = [
    ...seen.filter((exe) => /obs(64|32)?\.exe$/i.test(exe)),
    ...roots.map((root) => p.join(root, "obs-studio", "bin", "64bit", "obs64.exe")),
    ...(steam ? [p.join(steam, "Steam", "steamapps", "common", "OBS Studio", "bin", "64bit", "obs64.exe")] : []),
  ];
  return [...new Set(found)];
}

export function createObsLauncher(deps: ObsLauncherDeps): ObsLauncher {
  const log = deps.logger.child("obs-launch");
  let lastSeen: string[] = [];

  return {
    async launch() {
      const info = deps.probe ? await deps.probe().catch(() => null) : null;
      if (info?.running) {
        lastSeen = info.programs.map((p) => p.exe);
        return { ok: true, outcome: "already-open", message: ALREADY };
      }
      try {
        if (deps.platform === "win32") {
          const places = (await deps.places?.().catch(() => [])) ?? [];
          for (const exe of windowsObsCandidates(deps.env, [...lastSeen, ...places])) {
            if (!(await deps.exists(exe))) continue;
            await deps.start(exe, [], path.win32.dirname(exe));
            log.info("OBS started, as asked");
            return { ok: true, outcome: "started", message: null };
          }
          return { ok: false, outcome: "not-found", message: NOT_FOUND };
        }
        await deps.start(deps.platform === "darwin" ? "open" : "obs", deps.platform === "darwin" ? ["-a", "OBS"] : [], null);
        log.info("OBS started, as asked");
        return { ok: true, outcome: "started", message: null };
      } catch (err) {
        log.warn("could not start OBS", { error: err });
        const missing = (err as { code?: unknown } | null)?.code === "ENOENT" || (err as { notFound?: unknown } | null)?.notFound === true;
        return missing ? { ok: false, outcome: "not-found", message: NOT_FOUND } : { ok: false, outcome: "failed", message: FAILED };
      }
    },
  };
}
