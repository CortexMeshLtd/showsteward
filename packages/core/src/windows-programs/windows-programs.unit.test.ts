import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { windowsProgram } from "./index.js";

/** The programs a piece of code starts by a bare name, with or without ".exe". A shell's (exec) is the first word. */
const bareNames = (code: string): string[] =>
  [...code.matchAll(/(?:(?:\b(?:spawn|execFile)\w*|(?<![.\w])run)\(\s*["'`]([\w.-]+)["'`]|(?<![.\w])exec(?:Sync|Async)?\(\s*["'`]([\w.-]+))/g)].map(
    (m) => (m[1] ?? m[2])!,
  );
/** Only ever started on a Mac or on Linux. */
const NOT_ON_WINDOWS = ["defaults", "mount", "osascript", "ps", "say"];

describe("Windows' own programs", () => {
  it("are named by their full path, whatever %SystemRoot% says", () => {
    expect(windowsProgram("powershell", { SystemRoot: "D:\\Windows" })).toBe("D:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
    expect(windowsProgram("tasklist", { SYSTEMROOT: "C:\\WINDOWS" })).toBe("C:\\WINDOWS\\System32\\tasklist.exe");
    for (const env of [{}, { SystemRoot: "" }, { SystemRoot: "Windows" }, { SystemRoot: "\\\\server\\share" }])
      expect(windowsProgram("reg", env)).toBe("C:\\Windows\\System32\\reg.exe");
  });

  // This shell may set NoDefaultCurrentDirectoryInExePath, which hides the fault, so the code is read instead.
  it("are started by their bare name nowhere in the Core", () => {
    const bad = 'run("tasklist", ["/NH"]); await execFileAsync("reg.exe"); spawnSync(\n  `powershell`, []); exec("taskkill /IM obs64.exe");';
    const fine = 'run(windowsProgram("reg", env), []); db.exec("COMMIT"); spawn("C:/Tools/lights.exe"); run("DELETE FROM words");';
    expect([bareNames(bad), bareNames(fine)]).toEqual([["tasklist", "reg.exe", "powershell", "taskkill"], []]);
    const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
    const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    expect(files.length).toBeGreaterThan(300);
    const bare = files.flatMap((f) =>
      bareNames(readFileSync(path.join(src, f), "utf8"))
        .filter((name) => !NOT_ON_WINDOWS.includes(name))
        .map((name) => `${f}: ${name}`),
    );
    expect(bare).toEqual([]);
  });
});
