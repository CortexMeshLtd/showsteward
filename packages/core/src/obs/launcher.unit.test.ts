import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createObsLauncher, windowsObsCandidates, type ObsLauncherDeps } from "./launcher.js";

function launcher(over: Partial<ObsLauncherDeps>, files: string[] = []) {
  const started: { file: string; args: readonly string[]; cwd: string | null }[] = [];
  const l = createObsLauncher({
    platform: "win32",
    env: { ProgramFiles: "C:\\Program Files" },
    probe: () => Promise.resolve({ running: false, programs: [] }),
    exists: (file) => Promise.resolve(files.includes(file)),
    start: (file, args, cwd) => {
      started.push({ file, args, cwd });
      return Promise.resolve();
    },
    logger: silentLogger,
    ...over,
  });
  return { l, started };
}

describe("Open OBS (X-01, X-13)", () => {
  it("starts OBS's own program from its folder on Windows, says when it is already open, and starts nothing it cannot find", async () => {
    const exe = "C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe";
    const found = launcher({}, [exe]);
    expect(await found.l.launch()).toEqual({ ok: true, outcome: "started", message: null });
    expect(found.started).toEqual([{ file: exe, args: [], cwd: "C:\\Program Files\\obs-studio\\bin\\64bit" }]);

    const open = launcher({ probe: () => Promise.resolve({ running: true, programs: [{ exe, args: [] }] }) }, [exe]);
    expect(await open.l.launch()).toMatchObject({ ok: true, outcome: "already-open" });
    expect(open.started).toEqual([]);

    const none = launcher({});
    expect(await none.l.launch()).toMatchObject({ ok: false, outcome: "not-found", message: expect.stringMatching(/could not find OBS/) as unknown });
    expect(none.started).toEqual([]);

    // Installed somewhere else, as OBS's installer or Steam has it.
    const elsewhere = "D:\\OBS\\bin\\64bit\\obs64.exe";
    const steam = "C:\\Program Files (x86)\\Steam\\steamapps\\common\\OBS Studio\\bin\\64bit\\obs64.exe";
    const other = launcher({ places: () => Promise.resolve([elsewhere]) }, [elsewhere, steam]);
    expect(await other.l.launch()).toMatchObject({ outcome: "started" });
    expect(other.started[0]?.file).toBe(elsewhere);
    const fromSteam = launcher({ env: { "ProgramFiles(x86)": "C:\\Program Files (x86)" } }, [steam]);
    expect(await fromSteam.l.launch()).toMatchObject({ outcome: "started" });

    // Only OBS programs from the probe are ever candidates.
    expect(windowsObsCandidates({}, ["D:\\Tools\\obs\\bin\\64bit\\obs64.exe", "C:\\Windows\\notepad.exe"])).toEqual([
      "D:\\Tools\\obs\\bin\\64bit\\obs64.exe",
      "C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe",
    ]);
  });

  it("asks macOS to open the OBS app, and reports a failure in plain words", async () => {
    const mac = launcher({ platform: "darwin" });
    expect(await mac.l.launch()).toMatchObject({ ok: true, outcome: "started" });
    expect(mac.started).toEqual([{ file: "open", args: ["-a", "OBS"], cwd: null }]);

    const missing = launcher({ platform: "darwin", start: () => Promise.reject(Object.assign(new Error("no app"), { notFound: true })) });
    expect(await missing.l.launch()).toMatchObject({ ok: false, outcome: "not-found" });
    const broken = launcher({ platform: "linux", start: () => Promise.reject(new Error("EACCES")) });
    expect(await broken.l.launch()).toMatchObject({ ok: false, outcome: "failed", message: expect.stringMatching(/^OBS did not start/) as unknown });
  });
});
