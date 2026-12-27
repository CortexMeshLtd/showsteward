import type { LaunchItems } from "electron";
import { describe, expect, it } from "vitest";
import { windowsStartup } from "./startup-entry.js";

const PROGRAM = "C:\\Users\\me\\AppData\\Local\\Programs\\showsteward\\ShowSteward.exe";
const item = (over: Partial<LaunchItems> = {}): LaunchItems => ({ name: "ShowSteward", path: PROGRAM, args: [], scope: "user", enabled: true, ...over });
/** As Electron reads it under the app's id: `openAtLogin` is false although the entry is there. */
const read = (...launchItems: LaunchItems[]) => ({ openAtLogin: false, executableWillLaunchAtLogin: launchItems.length > 0, launchItems });

describe("Start with Windows, read back", () => {
  it("is on once its entry is there, whatever `openAtLogin` says, and off without it", () => {
    expect(windowsStartup(read(item()), PROGRAM)).toEqual({ on: true, offInSystem: false });
    expect(windowsStartup(read(item({ path: PROGRAM.toUpperCase() })), PROGRAM).on).toBe(true);
    expect(windowsStartup(read(), PROGRAM)).toEqual({ on: false, offInSystem: false });
  });

  it("knows when it is switched off in Windows, and takes no other program's entry, or an old copy's, for its own", () => {
    expect(windowsStartup(read(item({ enabled: false })), PROGRAM)).toEqual({ on: true, offInSystem: true });
    expect(windowsStartup(read(item({ name: "Another" }), item({ path: "D:\\Old\\ShowSteward.exe" })), PROGRAM).on).toBe(false);
  });
});
