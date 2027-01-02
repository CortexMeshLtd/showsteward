import { describe, expect, it } from "vitest";
import { backupReason, logLines, toSettingsBackup } from "./index.js";

describe("App pages: wording", () => {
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

  it("the recent log is the newest lines first, and its warnings have the errors too", () => {
    const entry = (message: string, level: "info" | "warn" | "error") => ({ time: "2026-12-17T10:00:00.000Z", level, scope: "core", message });
    const entries = [entry("one", "info"), entry("two", "warn"), entry("three", "error"), entry("four", "info")];
    expect(logLines(entries, "warnings", 10).map((l) => l.message)).toEqual(["three", "two"]);
    expect(logLines(entries, "everything", 3).map((l) => l.message)).toEqual(["four", "three", "two"]);
  });
});
