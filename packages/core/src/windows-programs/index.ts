/**
 * Where Windows' own programs are. ShowSteward never starts one by its name alone: Windows then looks in the current
 * folder before its own, and a program is opened from whatever folder a file was double-clicked in (Downloads, say), so
 * a "powershell.exe" left there would be run instead.
 */
import path from "node:path";

/** Each of Windows' programs ShowSteward starts, under %SystemRoot%\System32. */
const PLACES = {
  powershell: ["WindowsPowerShell", "v1.0", "powershell.exe"],
  reg: ["reg.exe"],
  tasklist: ["tasklist.exe"],
} as const;
export type WindowsProgram = keyof typeof PLACES;

/** The program's full path. `env`: where %SystemRoot% is read; without a full path there, C:\Windows. */
export function windowsProgram(name: WindowsProgram, env: NodeJS.ProcessEnv = process.env): string {
  // A copied environment is a plain object, so its names no longer match in any case as Windows' do.
  const root = Object.entries(env).find(([key]) => key.toLowerCase() === "systemroot")?.[1];
  return path.win32.join(root && /^[a-z]:[\\/]/i.test(root) ? root : "C:\\Windows", "System32", ...PLACES[name]);
}
