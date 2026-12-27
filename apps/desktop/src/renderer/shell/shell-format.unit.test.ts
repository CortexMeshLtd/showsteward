import { describe, expect, it } from "vitest";
import type { AlertLookState, HealthReport, LookListState, ObsWindowState, StartupReport, TwitchAuthState } from "@showsteward/protocol";
import { healthFix } from "../app-pages/app-pages-format.js";
import { connectionRows, isNewerVersion, startupDone, startupLook } from "./shell-format.js";

const report = (checks: HealthReport["checks"]): HealthReport => ({ overall: "ok", checks, checkedAt: 0 });

describe("D-04 connection rows", () => {
  it("groups the health checks, shows each row's worst, and offers Diagnostics' Fix where there is one", () => {
    const obs = { status: "connected", problem: null, currentScene: { name: "Main", uuid: "s1" }, version: { obs: "33.0.3" } } as unknown as ObsWindowState;
    const auth = {
      broadcaster: { status: "signed-in", account: { displayName: "comedymonkey" } },
      bot: { status: "signed-out" },
    } as unknown as TwitchAuthState;
    const rows = connectionRows(
      report([
        { name: "twitch", state: "ok", reason: "Signed in" },
        { name: "chat", state: "ok", reason: "Joined" },
        { name: "OBS", state: "ok", reason: "Connected" },
        { name: "overlay in OBS", state: "degraded", reason: "The overlay is not in this scene.", fix: "add-overlay" },
        { name: "overlay", state: "ok", reason: "Running" },
        { name: "settings", state: "failed", reason: "Settings could not be saved." },
      ]),
      obs,
      auth,
    );
    expect(rows.map((r) => [r.key, r.tone, r.text])).toEqual([
      ["twitch", "good", "Signed in as comedymonkey"],
      ["obs", "warn", "The overlay is not in this scene."],
      ["overlays", "good", "The overlay server is running"],
      ["app", "bad", "Settings could not be saved."],
    ]);
    expect(rows[1]?.fix).toEqual({
      check: "overlay in OBS",
      what: { kind: "add-overlay", scene: { name: "Main", uuid: "s1" }, says: "Add the overlay to this scene" },
    });
    expect(rows[3]?.fix).toBeNull();
  });

  it("has a row for a widget whose HTML failed, which goes to its place in the theme editor (O-34)", () => {
    const home = { theme: "own-mine", place: { kind: "type", type: "goal" } };
    const looks = {
      looks: [{ id: "look-1", type: "goal", name: "Goal bar", home, fault: { kind: "slow" }, usedBy: [{ layout: "main", widget: "goal" }] }],
    } as unknown as LookListState;
    const checks: HealthReport["checks"] = [
      { name: "settings", state: "ok", reason: "Saved" },
      { name: "widget HTML", state: "degraded", reason: "Goal bar was slowing your stream, so the built-in HTML is showing." },
    ];
    const rows = connectionRows(report(checks), null, null, null, { looks });
    expect(rows.map((r) => [r.key, r.title, r.tone, r.button])).toEqual([
      ["look-1", "Goal bar went back to the built-in HTML", "warn", "See why"],
      ["app", "ShowSteward", "good", undefined],
    ]);
    expect(rows[0]!.fix!.what).toEqual({ kind: "open-studio", route: "#overlay-themes/own-mine/goal/html", says: "See why" });
    expect(healthFix(checks[1]!, null, null, { looks })).toMatchObject({ route: "#overlay-themes/own-mine/goal/html" });
    // With nothing known of the HTML it is still said, under ShowSteward, and leads to the themes.
    expect(connectionRows(report(checks), null, null).map((r) => [r.key, r.tone])).toEqual([["app", "warn"]]);
    expect(healthFix(checks[1]!, null, null)).toMatchObject({ route: "#overlay-themes" });
  });

  it("has a row for an alert whose HTML couldn't show all of it: to that HTML, or to the alert once it has gone (S-O71)", () => {
    const home = { theme: "own-mine", place: { kind: "alert", alert: "rule-raid", variation: 2 } };
    const fault = { id: "play-1", alert: "rule-raid", look: "look-1", home, how: "slow", test: false };
    const checks: HealthReport["checks"] = [{ name: "widget HTML", state: "degraded", reason: "BlockByBlockBea's raid was shown in full." }];
    const to = (faults: unknown[]) => {
      const alertLooks = { faults } as unknown as AlertLookState;
      expect(healthFix(checks[0]!, null, null, { alertLooks })).toMatchObject({ kind: "open-studio" });
      return connectionRows(report(checks), null, null, null, { alertLooks }).map((r) => [r.title, r.text, r.fix?.what]);
    };
    const row = (route: string) => [
      ["Your HTML couldn't show all of an alert", "The alert was still seen in full", { kind: "open-studio", route, says: "See why" }],
    ];
    expect(to([fault])).toEqual(row("#overlay-themes/own-mine/alert/rule-raid/2/html"));
    expect(to([{ ...fault, home: null }])).toEqual(row("#alerts/rule-raid"));
  });

  it("says OBS's version and which of ShowSteward's sources are connected when all is well (decision record 61)", () => {
    const obs = { status: "connected", version: { obs: "33.0.3" } } as unknown as ObsWindowState;
    const line = (checks: HealthReport["checks"], music: "connected" | "missing" | null) =>
      connectionRows(report(checks), obs, null, music).find((r) => r.key === "obs")?.text;
    const both = [
      { name: "OBS", state: "ok", reason: "Connected" },
      { name: "overlay in OBS", state: "ok", reason: "In the scene" },
    ] as const;
    expect(line([...both], "connected")).toBe("33.0.3 · overlay and music sources connected");
    expect(line([...both], "missing")).toBe("33.0.3 · overlay connected");
    expect(line([both[0]], "connected")).toBe("33.0.3 · music source connected");
    expect(line([both[0]], null)).toBe("Connected · OBS 33.0.3");
  });
});

describe("X-06 and X-09 wording", () => {
  it("suggests the backup when a part was put back, and leaves out chips for parts that were damaged", () => {
    const damaged: StartupReport = {
      settled: false,
      areas: [
        {
          area: "rules",
          label: "Alerts, commands, timers and rules",
          state: "restored",
          reason: "the file was cut short or garbled",
          backupAt: 5,
          keptAs: "rules.x.corrupt.json",
        },
        { area: "twitch", label: "Twitch", state: "reset", reason: "the file was garbled", backupAt: null, keptAs: null },
      ],
    };
    const look = startupLook(damaged);
    expect(look).toMatchObject({ restored: true, backupAt: 5, parts: "Alerts, commands, timers and rules and Twitch", resetParts: "Twitch" });
    expect(look.unaffected).toEqual(["Animations and sounds"]);
    expect(look.details).toContain("damaged copy saved as rules.x.corrupt.json");
    // What Continue says comes from the Core's answer: after a backup was chosen in the Studio, nothing was started fresh.
    expect(startupDone("fresh", damaged)).toBe("Those settings start fresh");
    expect(startupDone("keep", damaged)).toBe("Your settings were put back from the backup");
    expect(startupDone("fresh", { settled: true, areas: [] })).toContain("Nothing to change");
  });

  it("knows a newer version, in semantic-version order", () => {
    expect(isNewerVersion("2.1.0", "2.0.4")).toBe(true);
    expect(isNewerVersion("2.0.10", "2.0.9")).toBe(true);
    expect(isNewerVersion("2.0.4", "2.0.4")).toBe(false);
    expect(isNewerVersion("2.0.4", "2.1.0-beta.1")).toBe(false);
    expect(isNewerVersion("2.1.0", "2.1.0-beta.2")).toBe(true);
    expect(isNewerVersion("2.1.0-beta.10", "2.1.0-beta.2")).toBe(true);
    expect(isNewerVersion("2.1.0-beta.1", "2.1.0")).toBe(false);
    expect(isNewerVersion("2.0.4", null)).toBe(false); // first run: nothing to tell
  });
});
