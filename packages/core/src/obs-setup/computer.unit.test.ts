/** The real ports' words and reading, with a `run` that starts nothing, and who is given the real ports. */
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createRealObsComputer, environmentForOthers, folderFromRegistry, isObsProgram, keptArguments, parsePsPrograms, type ObsComputer } from "./computer.js";
import { obsComputerFrom } from "./environment.js";

const TASKLIST = "C:\\Windows\\System32\\tasklist.exe";
const EXE = "C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe";

/** A Windows PC that answers as it was seen to (tasklist and reg on Windows 11); every command is kept. */
function windows(answers: (file: string, args: readonly string[]) => string) {
  const ran: string[] = [];
  const computer = createRealObsComputer({}, "win32", "C:\\Users\\s", (file, args) => {
    ran.push([file, ...args].join(" "));
    return Promise.resolve(answers(file, args));
  });
  return { computer, ran };
}
const line = (pid: number, exe: string | null, commandLine: string | null): string => `P:${JSON.stringify({ pid, exe, line: commandLine })}\r\n`;

describe("the OBS program on this computer", () => {
  it("tells OBS from other programs with an obs64.exe, and asks for its details once", async () => {
    let tasks = '"obs64.exe","1234","Console","1","352,260 K"\r\n';
    const pc = windows((file) => (file === TASKLIST ? tasks : line(1234, EXE, `"${EXE}" --profile "Games night"`)));
    expect(await pc.computer.running()).toBe(true);
    expect(await pc.computer.running()).toBe(true);
    expect(pc.ran.filter((r) => r.startsWith("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe "))).toHaveLength(1);
    expect(await pc.computer.programs()).toEqual([{ pid: 1234, exe: EXE, args: ["--profile", "Games night"] }]);
    tasks = "INFO: No tasks are running which match the specified criteria.\r\n";
    expect(await pc.computer.running()).toBe(false);

    const streamlabs = "C:\\Program Files\\Streamlabs Desktop\\resources\\obs-studio-node\\obs64.exe";
    expect(isObsProgram(streamlabs)).toBe(false);
    expect(await windows((file) => (file === TASKLIST ? '"obs64.exe","9","Console","1","1 K"' : line(9, streamlabs, streamlabs))).computer.running()).toBe(
      false,
    );
    const failing = createRealObsComputer({}, "win32", "C:\\Users\\s", () => Promise.reject(new Error("no")));
    expect(await failing.running()).toBeNull();
  });

  it("asks only the one OBS to close, never by force, and not one it has no rights to", async () => {
    const pc = windows(() => "asked\r\n");
    expect(await pc.computer.askToClose({ pid: 1234, exe: EXE, args: [] })).toBe("asked");
    expect(pc.ran).toHaveLength(1);
    expect(pc.ran[0]).toContain("Get-Process -Id 1234 ");
    expect(pc.ran[0]).toContain("CloseMainWindow()");
    expect(pc.ran[0]).not.toMatch(/Stop-Process|\.Kill|taskkill|-Force/i);
    expect(await pc.computer.askToClose({ pid: 1, exe: null, args: [] })).toBe("not-allowed");
    expect(pc.ran).toHaveLength(1);
    expect(await windows(() => "busy").computer.askToClose({ pid: 1, exe: EXE, args: [] })).toBe("busy");
  });

  it("takes OBS putting off its answer on a Mac for having been asked, and any other failure for not", async () => {
    const mac = (stderr: string): ObsComputer =>
      createRealObsComputer({}, "darwin", "/Users/s", () =>
        Promise.reject(new Error("osascript failed", { cause: new Error(`Command failed: osascript\n${stderr}`) })),
      );
    const program = { pid: 812, exe: "/Applications/OBS.app/Contents/MacOS/OBS", args: [] };
    expect(await mac("0:50: execution error: OBS got an error: User canceled. (-128)").askToClose(program)).toBe("asked");
    // macOS was told that ShowSteward may not control OBS.
    expect(await mac("0:50: execution error: Not authorized to send Apple events to OBS. (-1743)").askToClose(program)).toBe("failed");
  });

  it("starts OBS again with the arguments that say which OBS it is, and no others", () => {
    expect(keptArguments(`"${EXE}" --startstreaming --portable --safe-mode --websocket_password hunter2 --collection "My scenes"`)).toEqual([
      "--portable",
      "--collection",
      "My scenes",
    ]);
    expect(environmentForOthers({ PATH: "x", SHOWSTEWARD_DATA_DIR: "y", ELECTRON_RUN_AS_NODE: "1" })).toEqual({ PATH: "x" });
  });

  it("reads the installer's folder whatever Windows calls the default value, and the programs on a Mac", async () => {
    expect(folderFromRegistry("\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\OBS Studio\r\n    (Standard)    REG_SZ    D:\\OBS Studio\r\n\r\n")).toBe("D:\\OBS Studio");
    expect(await windows((_f, args) => (args.includes("/reg:64") ? "    (Default)    REG_SZ    D:\\OBS\r\n" : "")).computer.places()).toEqual([
      "D:\\OBS\\bin\\64bit\\obs64.exe",
    ]);
    expect(parsePsPrograms("darwin", "    1 /sbin/launchd\n  812 /Applications/OBS.app/Contents/MacOS/OBS\n")).toEqual([
      { pid: 812, exe: "/Applications/OBS.app/Contents/MacOS/OBS", args: [] },
    ]);
    expect(parsePsPrograms("linux", "  5 bash\n  6 obs\n  7 obsidian\n").map((p) => p.pid)).toEqual([6]);
  });
});

describe("who is given the real OBS program", () => {
  const temporary = path.resolve("/tmp-here");
  const given = (env: NodeJS.ProcessEnv): string => {
    const named = (name: string): ObsComputer => ({ name }) as unknown as ObsComputer;
    const computer = obsComputerFrom(env, { real: () => named("real"), standIn: (folder) => named(`stand-in ${path.basename(folder)}`), temporary });
    return (computer as { name?: string } | null)?.name ?? "none";
  };
  const test = { SHOWSTEWARD_DATA_DIR: path.join(temporary, "run", "data"), SHOWSTEWARD_SECRET_STORE: "memory" };

  it("gives it to the app, and never to anything that looks like a test", () => {
    expect(given({})).toBe("real");
    expect(given({ SHOWSTEWARD_DATA_DIR: path.resolve("/home/me/dev-data"), SHOWSTEWARD_SECRET_STORE: "dev" })).toBe("real");
    for (const env of [
      { SHOWSTEWARD_OBS_PROGRAM: "off" },
      { SHOWSTEWARD_OBS: "off" },
      { SHOWSTEWARD_SECRET_STORE: "memory" },
      { SHOWSTEWARD_DATA_DIR: test.SHOWSTEWARD_DATA_DIR },
      { VITEST: "true" },
      test,
    ])
      expect(given(env), JSON.stringify(env)).toBe("none");
  });

  it("takes a stand-in only in the temporary folder, for a throwaway copy; anything else gives none, not the real one", () => {
    const folder = path.join(temporary, "run", "obs");
    expect(given({ ...test, SHOWSTEWARD_OBS_PROGRAM: folder })).toBe("stand-in obs");
    expect(given({ SHOWSTEWARD_OBS_PROGRAM: folder })).toBe("none");
    expect(given({ ...test, SHOWSTEWARD_OBS_PROGRAM: path.resolve("/somewhere-else/obs") })).toBe("none");
    expect(given({ ...test, SHOWSTEWARD_OBS_PROGRAM: "obs" })).toBe("none");
    // And the real function, as this very test run is asked to give it.
    expect(obsComputerFrom(process.env)).toBeNull();
  });
});
