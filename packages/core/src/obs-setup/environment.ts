/**
 * Which OBS program the process entry gives the Core (SHOWSTEWARD_OBS_PROGRAM). The real one can be closed, started
 * and have its settings written, so a test must never get it: "off" gives none, a folder gives the plan suite's
 * stand-in, and a copy that looks like a test (secrets in memory, its data in the temporary folder, or started from a
 * test run) gets none even when somebody forgot to say so.
 */
import os from "node:os";
import path from "node:path";
import { createRealObsComputer, type ObsComputer } from "./computer.js";
import { createStandInObsComputer } from "./stand-in.js";

const within = (folder: string, file: string): boolean => {
  const rest = path.relative(path.resolve(folder), path.resolve(file));
  return rest !== "" && !rest.startsWith("..") && !path.isAbsolute(rest);
};

export function obsComputerFrom(
  env: NodeJS.ProcessEnv,
  make: { real: () => ObsComputer; standIn: (folder: string) => ObsComputer; temporary: string } = {
    real: () => createRealObsComputer(env, process.platform, os.homedir()),
    standIn: createStandInObsComputer,
    temporary: os.tmpdir(),
  },
): ObsComputer | null {
  const asked = env.SHOWSTEWARD_OBS_PROGRAM;
  const throwaway = !!env.SHOWSTEWARD_DATA_DIR && within(make.temporary, env.SHOWSTEWARD_DATA_DIR);
  const inMemory = env.SHOWSTEWARD_SECRET_STORE === "memory";
  if (asked) return asked !== "off" && throwaway && inMemory && path.isAbsolute(asked) && within(make.temporary, asked) ? make.standIn(asked) : null;
  if (env.SHOWSTEWARD_OBS === "off" || throwaway || inMemory || env.VITEST || env.PLAYWRIGHT_TEST || env.TEST_WORKER_INDEX) return null;
  return make.real();
}
