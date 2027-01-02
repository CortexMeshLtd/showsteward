import { appContract, BACKUPS_WINDOW_ONLY } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  bridgeRequestTimeoutMs,
  isBridgeMethod,
  isBridgeTopic,
  isCompactSwitch,
  isTrustedPageUrl,
  isUpdateAction,
  isWindowRoute,
  isWindowTarget,
} from "./allow-list.js";

describe("bridge allow-list", () => {
  // What pages may ask for is shown by the scenarios of each page. These are what they may not.
  it("keeps from the pages what is the window process's or the Core's own, and whatever isn't in the contract", () => {
    for (const name of [
      // The methods that take a path: only the window process calls them, after its own dialogs.
      "animationPackages.export",
      "animationPackages.inspect",
      "commandPacks.export",
      "commandPacks.inspect",
      "diagnostics.saveBundle",
      "gameLayouts.export",
      "overlayThemes.export",
      "overlayThemes.makePage",
      "settings.exportProfile",
      "settings.importProfile",
      "settings.inspectProfile",
      "settingsImport.listText",
      "widgetLooks.export",
      ...BACKUPS_WINDOW_ONLY,
      // What the window process tells the Core, and the Core's own.
      "app.heartbeat",
      "app.quitHeard",
      "app.reportWindows",
      "app.windowFault",
      "commands.restoreGroup",
      "hotkeys.press",
      "hotkeys.report",
      "rules.putBack",
      "webPlayer.linkOffer",
      "webPlayer.receiver",
      "webPlayer.report",
      "widgetLooks.list",
      // Running an action as a remote control.
      "remote.run",
      // A mod view window's session and its Twitch calls.
      "modView.reportWindows",
      "modView.windowCall",
      "modView.windowSession",
    ])
      expect(appContract.isMethod(name) && !isBridgeMethod(name), name).toBe(true);
    for (const name of ["app.quitAsked", "app.stopping", "backups.restartAsked", "webPlayer.links"])
      expect(appContract.isTopic(name) && !isBridgeTopic(name), name).toBe(true);
    // Not in the contract at all, or not a name.
    for (const bad of ["twitch.deleteEverything", "toString", "__proto__", "showsteward:request", "", 42, null, { method: "app.ping" }]) {
      expect(isBridgeMethod(bad)).toBe(false);
      expect(isBridgeTopic(bad)).toBe(false);
    }
    expect(isBridgeMethod("settings.changed")).toBe(false); // a topic is not a method
  });

  it("lets pages ask the updater only to check, install, pause, resume or wait, and open only the app's two windows at a plain route, and switch compact mode only on or off", () => {
    for (const action of ["check", "install", "pause", "resume", "later"]) expect(isUpdateAction(action)).toBe(true);
    for (const bad of ["quitAndInstall", "setFeedURL", "download", "toString", "", null, 1]) expect(isUpdateAction(bad)).toBe(false);

    expect(isWindowTarget("dashboard") && isWindowTarget("studio")).toBe(true);
    for (const bad of ["devtools", "toString", "", null]) expect(isWindowTarget(bad)).toBe(false);
    for (const route of [undefined, "#overlay-themes/animations/base", "#alerts/alert-cheer/variations", "#music/folders/local%2F3fa9c2"])
      expect(isWindowRoute(route)).toBe(true);
    for (const bad of ["animations", "#", "#../x", "#a?b=1", "#Alerts", "javascript:alert(1)", `#${"a".repeat(100)}`, "#a%2", "#a%zz", "#a%2e%2e", null, 3])
      expect(isWindowRoute(bad), String(bad)).toBe(false);
    // D-03: compact mode is only on or off.
    expect(isCompactSwitch(true) && isCompactSwitch(false)).toBe(true);
    for (const bad of ["true", 1, 0, null, undefined, {}]) expect(isCompactSwitch(bad)).toBe(false);
  });

  it("waits longer for what takes OBS, Twitch or a big file its time, and the usual time for the rest", () => {
    // Given up on after 10 seconds, a page would say these failed while they still go on.
    for (const name of [
      "obs.restart",
      "preshow.fix",
      "profiles.use",
      "chat.moderate",
      "automod.answer",
      "chat.pin",
      "shield.set",
      "readAloud.say",
      "commandPacks.apply",
    ] as const)
      expect(bridgeRequestTimeoutMs(name), name).toBeGreaterThan(15_000);
    // Longer than a 4K video takes to convert on a slow computer; the Core stops one at 3 hours.
    expect(bridgeRequestTimeoutMs("assets.import")).toBeGreaterThan(3 * 60 * 60_000);
    expect(bridgeRequestTimeoutMs("animationPackages.apply")).toBeGreaterThan(3 * 60 * 60_000);
    // The job path answers at once; everything else keeps the IPC client's 10 seconds.
    for (const name of ["assets.importStart", "assets.list", "animationPackages.cancel", "app.ping"] as const)
      expect(bridgeRequestTimeoutMs(name)).toBeUndefined();
  });

  it("trusts only the app's own scheme", () => {
    expect(isTrustedPageUrl("showsteward://app/index.html")).toBe(true);
    for (const url of ["https://example.com/", "file:///C:/index.html", "showsteward://evil/index.html", "devtools://devtools/", "", undefined]) {
      expect(isTrustedPageUrl(url)).toBe(false);
    }
  });
});
