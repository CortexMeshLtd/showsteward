import { describe, expect, it } from "vitest";
import { backupReason, logLines, restoreChanges, settingsSummary, toSettingsBackup } from "./index.js";

describe("App pages: wording", () => {
  it("lists each rule a restore removes, puts back or brings back, and one line for any other part", () => {
    const now = {
      rules: [
        { id: "a", kind: "alert", name: "Follow", enabled: true },
        { id: "c", kind: "command", name: "lurk", enabled: true },
        { id: "d", kind: "command", name: "mods", enabled: false },
      ],
    };
    const then = {
      rules: [
        { id: "a", kind: "alert", name: "Follow", enabled: true },
        { id: "d", kind: "command", name: "mods", enabled: true },
        { id: "t", kind: "timer", name: "Socials", enabled: true },
      ],
    };
    expect(restoreChanges("rules", now, then).map((c) => [c.kind, c.title])).toEqual([
      ["removed", 'Command: "lurk"'],
      ["back", 'Command: "mods"'],
      ["returns", 'Timed message: "Socials"'],
    ]);
    expect(restoreChanges("rules", then, then)).toEqual([{ kind: "same", title: "Alerts, commands, timers and rules", detail: "Already as it was then" }]);
    expect(restoreChanges("scheduler", { a: 1 }, { a: 2 })).toEqual([{ kind: "back", title: "Taking turns", detail: "Goes back to how it was then" }]);
    // X-14's counts, in the mock-up's order.
    expect(settingsSummary("rules", now)).toEqual(["1 alert", "2 commands"]);
    expect(settingsSummary("counters", { counters: [{}, {}] })).toEqual(["2 counters"]);
    expect(settingsSummary("updates", { channel: "beta" })).toEqual([]);
  });

  it("lists only parts that can be put back, with why each backup was taken", () => {
    const info = (area: string, reason: string) => ({
      name: `${area}.20261217T101530123Z.${reason}.json`,
      area,
      stamp: "20261217T101530123Z",
      seq: 0,
      reason,
      time: 1,
    });
    expect(toSettingsBackup(info("obs", "rolling"))).toMatchObject({ label: "OBS connection", restart: true, reason: "rolling" });
    expect(toSettingsBackup(info("rules", "pre-migration-v2"))).toMatchObject({ reason: "pre-migration", restart: false });
    for (const never of ["twitch", "assistants", "windows", "assets"]) expect(toSettingsBackup(info(never, "rolling"))).toBeNull();
    expect(backupReason("something-new")).toBe("other");
  });

  it("the recent log is newest first, and warnings only unless everything is asked for", () => {
    const entry = (message: string, level: "info" | "warn" | "error") => ({ time: "2026-12-17T10:00:00.000Z", level, scope: "core", message });
    const entries = [entry("one", "info"), entry("two", "warn"), entry("three", "error"), entry("four", "info")];
    expect(logLines(entries, "warnings", 10).map((l) => l.message)).toEqual(["three", "two"]);
    expect(logLines(entries, "everything", 3).map((l) => l.message)).toEqual(["four", "three", "two"]);
  });
});
