/**
 * For the plan suite (tests/plan/support/obs-program.ts): an OBS program that is only a folder of files the test writes.
 * It has no rules of its own. What the test says in `program.json` is what there is; what ShowSteward asks for is
 * added to `asked.jsonl`, and nothing happens until the test changes `program.json`. OBS's settings are real files,
 * inside the folder and nowhere else.
 */
import { appendFile } from "node:fs/promises";
import path from "node:path";
import { createNodeObsFiles, type CloseAnswer, type ObsComputer, type ObsFiles, type ObsProgram } from "./computer.js";

/** What `program.json` holds. */
export interface StandInProgram {
  /** The program, where it is installed; null: nowhere the system knows of. */
  installed: string | null;
  version: string | null;
  running: ObsProgram[];
  /** What asking it to close answers. */
  close: CloseAnswer;
  /** Starting it fails. */
  startFails?: boolean;
}

export function createStandInObsComputer(folder: string): ObsComputer {
  const inside = (file: string): string => {
    const rest = path.relative(folder, path.resolve(file));
    if (rest === "" || rest.startsWith("..") || path.isAbsolute(rest)) throw new Error("the stand-in OBS has no files outside its folder");
    return file;
  };
  const real = createNodeObsFiles();
  const files: ObsFiles = {
    read: async (file) => real.read(inside(file)),
    readText: async (file) => real.readText(inside(file)),
    listDir: async (dir) => real.listDir(inside(dir)),
    write: async (file, text) => real.write(inside(file), text),
    rename: async (from, to) => real.rename(inside(from), inside(to)),
    remove: async (file) => real.remove(inside(file)),
    makeFolder: async (dir) => real.makeFolder(inside(dir)),
    follow: (file) => Promise.resolve(inside(file)),
  };
  const program = async (): Promise<StandInProgram> => JSON.parse((await real.read(path.join(folder, "program.json"))) ?? "null") as StandInProgram;
  const asked = (what: object): Promise<void> => appendFile(path.join(folder, "asked.jsonl"), `${JSON.stringify(what)}\n`);
  return {
    platform: process.platform,
    env: {},
    locations: {
      platform: process.platform === "win32" || process.platform === "darwin" ? process.platform : "linux",
      home: folder,
      appData: path.join(folder, "AppData", "Roaming"),
      localAppData: path.join(folder, "AppData", "Local"),
      xdgConfigHome: path.join(folder, ".config"),
    },
    files,
    probe: async () => {
      const { running } = await program();
      return { running: running.length > 0, programs: running.flatMap(({ exe, args }) => (exe ? [{ exe, args }] : [])) };
    },
    running: async () => (await program()).running.length > 0,
    programs: async () => (await program()).running,
    places: async () => {
      const { installed } = await program();
      return installed ? [installed] : [];
    },
    exists: async (file) => {
      const { installed, running } = await program();
      return file === installed || running.some((p) => p.exe === file);
    },
    version: async () => (await program()).version,
    askToClose: async ({ pid }) => {
      const { close } = await program();
      await asked({ do: "close", pid });
      return close;
    },
    start: async (file, args, cwd) => {
      await asked({ do: "start", file, args, cwd });
      if ((await program()).startFails) throw new Error("the stand-in OBS did not start");
    },
  };
}
