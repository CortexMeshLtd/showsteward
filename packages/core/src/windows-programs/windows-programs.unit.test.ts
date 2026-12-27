import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { windowsProgram } from "./index.js";

describe("Windows' own programs", () => {
  it("are named by their full path, whatever %SystemRoot% says", () => {
    expect(windowsProgram("powershell", { SystemRoot: "D:\\Windows" })).toBe("D:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
    expect(windowsProgram("tasklist", { SYSTEMROOT: "C:\\WINDOWS" })).toBe("C:\\WINDOWS\\System32\\tasklist.exe");
    for (const env of [{}, { SystemRoot: "" }, { SystemRoot: "Windows" }, { SystemRoot: "\\\\server\\share" }])
      expect(windowsProgram("reg", env)).toBe("C:\\Windows\\System32\\reg.exe");
  });

  // This shell may set NoDefaultCurrentDirectoryInExePath, which hides the fault, so the code is read instead.
  it("are started by their bare name nowhere in the Core", () => {
    const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
    const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    expect(files.length).toBeGreaterThan(300);
    const bare = files.filter((f) => /\b(?:spawn|spawnSync|execFile|execFileSync|run)\(\s*["'`][\w-]+\.exe["'`]/.test(readFileSync(path.join(src, f), "utf8")));
    expect(bare).toEqual([]);
  });
});
