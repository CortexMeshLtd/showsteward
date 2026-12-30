import { describe, expect, it } from "vitest";
import { RESTORABLE_AREAS, type HealthReport, type ProfilesResult, type ProfileStop, type SettingsBackup } from "@showsteward/protocol";
import { studioRouteOf, studioTitle } from "../studio/studio-routes.js";
import {
  backupPoints,
  checkChip,
  checksToast,
  currentPoint,
  filterNotices,
  healthFix,
  healthTotals,
  freeProfileName,
  importedText,
  importedTitle,
  licenceGroup,
  logText,
  onlyWords,
  orderedChecks,
  passedNames,
  switchAnswer,
  pointLine,
  profileLine,
  reasonWords,
  RIGHTS_DISCLAIMER,
  restoreSentence,
  shownChecks,
  versionLine,
  waitingWords,
  whenWords,
  withFix,
} from "./app-pages-format.js";
import { setClockStyle } from "../clock.js";
import { ADD_OVERLAY_FAILED, addOverlayOutcome, type ObsEnsureResult } from "../status/obs-format.js";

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
  it("opens the App pages from the sidebar, with their titles", () => {
    expect(["#general", "#import-export/backups", "#hotkeys", "#diagnostics", "#import-export", "#about", "#about/notices"].map(studioRouteOf)).toEqual([
      "general",
      "import-export",
      "hotkeys",
      "diagnostics",
      "import-export",
      "about",
      "about",
    ]);
    const none = { alertLabel: () => undefined, commandName: () => undefined };
    // Every page names itself in the title bar (decision 62, UX-032), with a path below a sidebar entry.
    const hashes = ["#general", "#import-export/backups", "#hotkeys", "#diagnostics", "#import-export", "#about", "#about/notices", "#assistants"];
    expect(hashes.map((h) => studioTitle(h, none))).toEqual([
      "Studio · General",
      "Studio · Backups and moving · Restore from a backup",
      "Studio · Hotkeys",
      "Studio · Diagnostics",
      "Studio · Backups and moving",
      "Studio · About and support",
      "Studio · About and support · Licences and notices",
      "Studio · AI assistants",
    ]);
  });

  it("shows the background service as a problem on Diagnostics when it is gone, and what the others last found as old", () => {
    const report: HealthReport = { overall: "ok", checks: [{ name: "database", state: "ok", reason: "", fix: null }], checkedAt: 0 } as unknown as HealthReport;
    expect(shownChecks(report, "connected")).toEqual([{ check: report.checks[0], old: false }]);
    for (const connection of ["connecting", "closed", "incompatible"] as const) {
      const shown = shownChecks(report, connection);
      expect(shown.map((c) => [c.check.name, c.check.state, c.old])).toEqual([
        ["background service", "failed", false],
        ["database", "ok", true],
      ]);
      expect(healthTotals({ checks: shown.map((c) => c.check) }).problems).toBe(1);
    }
    expect(shownChecks(null, "closed").map((c) => c.check.reason)).toEqual([
      "The background service has stopped. Open ShowSteward again to start it. Overlays stop showing new alerts until then.",
    ]);
    // Not known yet is not "gone".
    expect(shownChecks(null, null)).toEqual([]);
  });

  it("words backups by when they were taken, and groups the parts taken together", () => {
    const now = new Date(2026, 11, 18, 20, 0).getTime();
    expect(whenWords(new Date(2026, 11, 18, 19, 2).getTime(), now)).toBe("Today, 19:02");
    expect(whenWords(new Date(2026, 11, 17, 23, 40).getTime(), now)).toBe("Yesterday, 23:40");
    expect(whenWords(new Date(2026, 11, 15, 23, 12).getTime(), now)).toBe("Tuesday 15 December, 23:12");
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
    // Names keep their capitals in "Only …".
    expect(["Overlay theme", "OBS connection", "ShowSteward's own chat commands", "The panic button"].map(onlyWords)).toEqual([
      "Only overlay theme",
      "Only OBS connection",
      "Only ShowSteward's own chat commands",
      "Only the panic button",
    ]);
    // "Current": the newest point whose every part matches the settings now.
    expect(currentPoint(points)).toBe("c");
    expect(restoreSentence([{ kind: "removed", title: 'Command: "lurk"', detail: "" }], true)).toBe(
      "One thing made since then is removed. What you have now is backed up first, so you can come straight back. Some of it takes effect when ShowSteward next starts.",
    );
  });

  it("filters X-15's components by licence and words, and follows the clock and build date", () => {
    const items = [
      { title: "react", what: "The interface", licence: "MIT" },
      { title: "semver", what: "Versions", licence: "ISC" },
      { title: "sumchecker", what: "Checksums", licence: "Apache-2.0" },
      { title: "both", what: "Dual", licence: "(MIT OR Apache-2.0)" },
    ];
    expect(items.map((i) => licenceGroup(i.licence))).toEqual(["MIT", "ISC", "Apache", "Other"]);
    expect(filterNotices(items, "", "Apache").map((i) => i.title)).toEqual(["sumchecker"]);
    expect(filterNotices(items, "inter", "All").map((i) => i.title)).toEqual(["react"]);
    const about = { version: "2.0.3", system: "Windows", arch: "x64", electron: "45", chrome: "142", node: "22", installed: true };
    expect(versionLine({ ...about, builtAt: "2026-12-09T12:00:00.000Z" })).toBe("Version 2.0.3 for Windows · built 9 December 2026");
    expect(versionLine({ ...about, builtAt: null })).toBe("Version 2.0.3 for Windows");
    const at = new Date(2026, 11, 18, 19, 2).getTime();
    setClockStyle("12h");
    expect(whenWords(at, at)).toBe("Today, 7:02 pm");
    setClockStyle("24h");
    expect(whenWords(at, at)).toBe("Today, 19:02");
    expect(importedText({ imported: ["Updates"], skipped: 0, restart: false, animations: 2, files: 1, filesRefused: [] })).toBe(
      "1 part of your settings replaced, 2 animations added, 1 file added.",
    );
    expect(importedText({ imported: ["Updates"], skipped: 1, restart: false, animations: 0, files: 0, filesRefused: [] })).toBe(
      "1 part of your settings replaced; 1 that can't be brought to this PC was left out.",
    );
    // S-02: a set-up file comes in as a new profile; only the shared parts it replaced are counted.
    const asProfile = { imported: [], skipped: 0, restart: false, animations: 0, files: 0, filesRefused: [], profile: { id: "p-1", name: "Friday night" } };
    expect(importedTitle(asProfile)).toBe("Imported as a new profile: Friday night");
    expect(importedText(asProfile)).toBe("Switch to it in Backups and moving, Profiles, when you want to use it.");
    expect(importedText({ ...asProfile, imported: ["Updates"], files: 2, skipped: 1, filesRefused: ["Chime: too big"] })).toBe(
      "Switch to it in Backups and moving, Profiles, when you want to use it. 1 part of your settings replaced, 2 files added; 1 that can't be brought to this PC was left out. 1 file was not taken: Chime: too big",
    );
    expect(importedTitle({ profile: null })).toBe("Set-up imported");
    expect([1, 3].map(waitingWords)).toEqual([
      "1 of its steps does nothing until you have opened and checked it.",
      "3 of its steps do nothing until you have opened and checked them.",
    ]);
  });

  it("words S-02's profiles: the line under each, and a name no profile has", () => {
    expect(profileLine({ inUse: true, readable: true, summary: ["14 commands", "9 alerts", "Marquee overlay"] })).toBe(
      "In use · 14 commands, 9 alerts, Marquee overlay",
    );
    // Decision 77: the Core counts layout groups and games, when there are any.
    expect(profileLine({ inUse: false, readable: true, summary: ["6 commands", "2 layout groups", "1 game"] })).toBe("6 commands, 2 layout groups, 1 game");
    expect(profileLine({ inUse: false, readable: true, summary: [] })).toBe("No alerts or commands yet");
    expect(profileLine({ inUse: false, readable: false, summary: [] })).toMatch(/can't be found/);
    expect(freeProfileName(["Main"], "New profile")).toBe("New profile");
    expect(freeProfileName(["Main", "new profile", "New profile 2"], "New profile")).toBe("New profile 3");
    expect(reasonWords("pre-switch")).toBe("Taken before switching profile");
  });

  it("counts the health checks, words the log, and keeps decision 32's disclaimer word for word", () => {
    const report = {
      checkedAt: 0,
      checks: [
        { name: "obs", state: "ok", reason: "" },
        { name: "twitch", state: "degraded", reason: "" },
        { name: "overlay", state: "ok", reason: "" },
      ],
    } as unknown as HealthReport;
    expect(healthTotals(report)).toEqual({ passed: 2, notSetUp: 0, warnings: 1, problems: 0 });
    expect(checksToast(report)).toBe("All checks run again. 2 passed, 1 warning.");
    expect(logText({ time: "not a time", level: "warn", scope: "core.obs", message: "lost" })).toBe("not a time  obs  lost");
    expect(`${RIGHTS_DISCLAIMER.title} ${RIGHTS_DISCLAIMER.text}`).toBe(
      "What you put on stream is up to you. ShowSteward doesn't check the rights to the music, sounds, pictures, videos or fonts you add. Use things you made, or have permission to use on stream.",
    );
  });

  it("offers Fix only for what the Core can put right, and words adding the overlay as the OBS panel does", () => {
    const missing = { name: "overlay in OBS", state: "degraded", reason: "Not in the scene on air.", fix: "add-overlay" } as const;
    const onAir = { status: "connected", problem: null, currentScene: { name: "Just Chatting", uuid: "scene-1" } } as const;
    expect(healthFix(missing, onAir, null)).toEqual({
      kind: "add-overlay",
      scene: { name: "Just Chatting", uuid: "scene-1" },
      says: "Add the overlay to this scene",
    });
    expect(healthFix({ ...missing, state: "ok" }, onAir, null)).toBeNull();
    expect(healthFix(missing, { status: "waiting", problem: null, currentScene: null }, null)).toBeNull();
    expect(healthFix({ name: "overlay in OBS", state: "degraded", reason: "Another source has the name." }, onAir, null)).toBeNull();
    const stopped = { ...missing, reason: "OBS has stopped loading web pages.", fix: "restart-obs" } as const;
    expect(healthFix(stopped, onAir, null)).toEqual({ kind: "obs-restart", says: "Restart OBS" });
    expect(healthFix(stopped, { status: "waiting", problem: null, currentScene: null }, null)).toBeNull();

    const result = (over: Partial<ObsEnsureResult>): ObsEnsureResult => ({ ok: true, error: null, source: null, scenes: [], changed: true, ...over });
    expect(addOverlayOutcome(result({}), "Just Chatting")).toEqual({ ok: true, title: 'The overlay is now in "Just Chatting"' });
    expect(addOverlayOutcome(result({ changed: false }), "Just Chatting")).toEqual({ ok: true, title: 'The overlay is already in "Just Chatting"' });
    expect(addOverlayOutcome(result({ ok: false, error: "The overlay server is not running." }), "BRB")).toEqual({
      ok: false,
      problem: "The overlay server is not running.",
    });
    expect(ADD_OVERLAY_FAILED).toBe("ShowSteward could not add the overlay to OBS");
  });
});

describe("Diagnostics puts problems first and says Not set up apart from Pass (decision 62, UX-096, UX-097)", () => {
  type Check = HealthReport["checks"][number];
  const check = (name: string, state: Check["state"], off?: Check["off"]): Check => ({ name, state, reason: "", ...(off ? { off } : {}) });

  it("orders problems, warnings, not set up, then passed, keeping each group's own order", () => {
    const shown = [
      check("logs", "ok"),
      check("chat", "off"),
      check("rules", "failed"),
      check("music", "degraded"),
      check("OBS", "ok"),
      check("Plex", "degraded"),
    ].map((c) => ({ check: c, old: false }));
    expect(orderedChecks(shown).map((s) => s.check.name)).toEqual(["rules", "music", "Plex", "chat", "logs", "OBS"]);
    expect(healthTotals({ checks: shown.map((s) => s.check) })).toEqual({ passed: 2, notSetUp: 1, warnings: 2, problems: 1 });
    expect(checksToast({ checkedAt: 0, overall: "failed", checks: shown.map((s) => s.check) })).toBe(
      "All checks run again. 2 passed, 1 not set up, 2 warnings, 1 problem.",
    );
  });

  it("never shows Pass beside Fix, and words an off check exactly", () => {
    expect(withFix(check("overlay in OBS", "ok"), true).state).toBe("degraded");
    expect(withFix(check("overlay in OBS", "off", "waiting"), true).state).toBe("degraded");
    expect(withFix(check("overlay in OBS", "ok"), false).state).toBe("ok");
    expect(withFix(check("rules", "failed"), true).state).toBe("failed");
    // An off check offers no Fix of its own.
    expect(healthFix(check("OBS", "off", "closed"), null, null)).toBeNull();
    expect(
      [check("chat", "off"), check("OBS", "off", "closed"), check("chat", "off", "switched-off"), check("overlay in OBS", "off", "waiting")].map(checkChip),
    ).toEqual(["Not set up", "Closed", "Switched off", "Not checked"]);
    expect(checkChip(check("logs", "ok"))).toBe("Pass");
  });

  it("folds the passed checks into one line that names the first nine", () => {
    const names = ["logs", "settings", "overlay", "music", "media conversion", "alert queue", "counters", "commands", "OBS", "rules", "tray"];
    expect(passedNames(names.map((n) => check(n, "ok")))).toBe(
      "Logs, Settings, Overlay, Music, Media conversion, Alert queue, Counters, Commands, OBS and 2 more",
    );
    expect(passedNames([check("logs", "ok"), check("tray", "ok")])).toBe("Logs and Tray");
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

  it("stops at a no", async () => {
    let asked = 0;
    const result = await switchAnswer(
      () => (asked++, Promise.resolve(ask("live"))),
      () => Promise.resolve(false),
    );
    expect([result, asked]).toEqual([null, 1]);
  });
});
