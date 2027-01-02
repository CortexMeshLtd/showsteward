import { describe, expect, it } from "vitest";
import { RESTORABLE_AREAS, type ProfilesResult, type ProfileStop, type SettingsBackup } from "@showsteward/protocol";
import { backupPoints, currentPoint, healthFix, freeProfileName, importedText, switchAnswer, pointLine, profileLine } from "./app-pages-format.js";

const backup = (
  name: string,
  area: string,
  label: string,
  time: number,
  reason: SettingsBackup["reason"] = "rolling",
  summary: string[] = [],
  current = false,
): SettingsBackup => ({ name, area, label, time, reason, restart: false, summary, current });

describe("the Studio's App pages: routes and wording", () => {
  it("groups the parts taken together, and knows which backup is what is set now", () => {
    const t = new Date(2026, 11, 18, 19, 2, 5).getTime();
    const points = backupPoints([
      backup("a", "rules", "Alerts, commands, timers and rules", t, "manual", ["15 alerts", "23 commands"], true),
      backup("b", "scheduler", "Taking turns", t + 2_000, "manual", [], false),
      backup("c", "rules", "Alerts, commands, timers and rules", t + 3_000, "rolling", ["14 alerts"], true),
    ]);
    expect(points.map((p) => [p.backups.length, p.reason])).toEqual([
      [2, "manual"],
      [1, "rolling"],
    ]);
    // X-14's line counts what each part holds, and names a part with nothing to count.
    expect(pointLine(points[0]!)).toBe("15 alerts · 23 commands · Taking turns");
    const many = Object.entries(RESTORABLE_AREAS).map(([area, { label }]) => backup(area, area, label, 0));
    expect(pointLine(backupPoints(many.reverse())[0]!)).toMatch(/^Alerts, commands, timers and rules · Settings every command shares · .* and \d\d more$/);
    // "Current": the newest point whose every part matches the settings now.
    expect(currentPoint(points)).toBe("c");
  });

  it("says what of a set-up file was left out or not taken", () => {
    expect(importedText({ imported: ["Updates"], skipped: 1, restart: false, animations: 0, files: 0, filesRefused: [] })).toBe(
      "1 part of your settings replaced; 1 that can't be brought to this PC was left out.",
    );
    const asProfile = { imported: [], skipped: 0, restart: false, animations: 0, files: 0, filesRefused: [], profile: { id: "p-1", name: "Friday night" } };
    expect(importedText({ ...asProfile, imported: ["Updates"], files: 2, skipped: 1, filesRefused: ["Chime: too big"] })).toBe(
      "Switch to it in Backups and moving, Profiles, when you want to use it. 1 part of your settings replaced, 2 files added; 1 that can't be brought to this PC was left out. 1 file was not taken: Chime: too big",
    );
  });

  it("offers a name no profile has, and says when a profile can't be read", () => {
    expect(freeProfileName(["Main", "new profile", "New profile 2"], "New profile")).toBe("New profile 3");
    expect(profileLine({ inUse: false, readable: false, summary: [] })).toMatch(/can't be found/);
  });

  it("offers Fix only while OBS can be asked, and only for what the Core can put right", () => {
    const missing = { name: "overlay in OBS", state: "degraded", reason: "Not in the scene on air.", fix: "add-overlay" } as const;
    const onAir = { status: "connected", problem: null, currentScene: { name: "Just Chatting", uuid: "scene-1" } } as const;
    const closed = { status: "waiting", problem: null, currentScene: null } as const;
    expect(healthFix(missing, closed, null)).toBeNull();
    expect(healthFix({ ...missing, state: "ok" }, onAir, null)).toBeNull();
    expect(healthFix({ name: "overlay in OBS", state: "degraded", reason: "Another source has the name." }, onAir, null)).toBeNull();
    expect(healthFix({ ...missing, reason: "OBS has stopped loading web pages.", fix: "restart-obs" }, closed, null)).toBeNull();
  });
});

describe("switching profile", () => {
  const ask = (...stops: ProfileStop[]): ProfilesResult => ({
    outcome: "ask",
    state: {} as ProfilesResult["state"],
    title: "Switch?",
    body: "",
    confirmLabel: "Switch now",
    stops,
  });
  const done: ProfilesResult = { outcome: "done", state: {} as ProfilesResult["state"], message: "Now using Main" };

  it("asks until there is an answer, however often something else starts, allowing only what each question named", async () => {
    // Bug: after three questions a yes did nothing and said nothing.
    const answers = [ask("live"), ask("live", "show"), ask("giveaway"), ask("heist"), done];
    const allowed: ProfileStop[][] = [];
    const result = await switchAnswer(
      (allow) => {
        allowed.push(allow);
        return Promise.resolve(answers.shift()!);
      },
      () => Promise.resolve(true),
    );
    expect(result).toBe(done);
    expect(allowed).toEqual([[], ["live"], ["live", "show"], ["giveaway"], ["heist"]]);
  });
});
