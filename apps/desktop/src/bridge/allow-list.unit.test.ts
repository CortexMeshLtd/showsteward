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
import { BRIDGE_METHODS, BRIDGE_TOPICS } from "./api.js";

describe("bridge allow-list", () => {
  it("offers pages only the listed contract methods and topics", () => {
    for (const name of BRIDGE_METHODS) expect(isBridgeMethod(name)).toBe(true);
    for (const name of BRIDGE_TOPICS) expect(isBridgeTopic(name)).toBe(true);

    // Twitch sign-in is offered: state, codes and links only (tokens are not in the contract at all).
    for (const name of ["twitch.getAuth", "twitch.signIn", "twitch.cancelSignIn", "twitch.signOut"]) expect(isBridgeMethod(name)).toBe(true);
    expect(isBridgeTopic("twitch.auth")).toBe(true);
    // OBS control and its state topic are offered (no password is ever in a result or the topic).
    for (const name of ["obs.getState", "obs.retry", "obs.configure", "obs.switchScene"]) expect(isBridgeMethod(name)).toBe(true);
    expect(isBridgeTopic("obs.state")).toBe(true);
    // S-03 to S-05 and the connection states (X-01, X-05, X-13).
    for (const name of ["twitch.retry", "obs.launch", "obs.getSourceCheck", "obs.checkSources"]) expect(isBridgeMethod(name)).toBe(true);
    expect(isBridgeTopic("obs.sources")).toBe(true);
    expect(isBridgeMethod("obs.restart")).toBe(true);
    expect(bridgeRequestTimeoutMs("obs.restart")).toBeGreaterThan(15_000);
    for (const name of ["obs.getSourceFilters", "obs.setRecording", "obs.getRecording", "obs.answerRecording"]) expect(isBridgeMethod(name)).toBe(true);
    expect(isBridgeTopic("obs.recording")).toBe(true);
    // Decision record 40's Read aloud (S-31, S-32): the first reading starts the speech engine, so it may take longer.
    for (const name of ["readAloud.get", "readAloud.say", "readAloud.takeAppend", "readAloud.voiceSave", "readAloud.voiceDelete"])
      expect(isBridgeMethod(name)).toBe(true);
    expect(bridgeRequestTimeoutMs("readAloud.say")).toBeGreaterThan(15_000);
    expect(isBridgeTopic("readAloud.state")).toBe(true);
    // D-19 to D-22: the Activity list and its topic, and "Run now" for a command or rule.
    expect(isBridgeMethod("activity.get") && isBridgeTopic("activity.log") && isBridgeMethod("rules.runNow")).toBe(true);
    // S-M17: pages see the web player and choose its sites; what it plays and how its sound is connected is the window process's.
    for (const name of ["webPlayer.get", "webPlayer.setOn", "webPlayer.addSite", "webPlayer.removeSite"]) expect(isBridgeMethod(name)).toBe(true);
    for (const name of ["webPlayer.report", "webPlayer.linkOffer", "webPlayer.receiver"]) expect(isBridgeMethod(name)).toBe(false);
    expect(isBridgeTopic("webPlayer.state")).toBe(true);
    expect(isBridgeTopic("webPlayer.links")).toBe(false);
    // Test in OBS plays on the overlay only.
    expect(isBridgeMethod("animations.test")).toBe(true);
    // S-A04 and S-A14 progress.
    expect(isBridgeTopic("assets.imports") && isBridgeTopic("animationPackages.importing")).toBe(true);
    // S-A11: choosing what plays an animation, and its test on the overlay.
    for (const name of ["themeAlerts.list", "themeAlerts.pick", "rules.useAnimation", "rules.testAnimation", "rules.channelRewards"])
      expect(isBridgeMethod(name)).toBe(true);
    // D-06 to D-10: moderating chat, the chat modes, chatters and a viewer's card, with time for Twitch's rate limit.
    for (const name of ["chat.moderate", "chat.getSettings", "chat.getChatters", "chat.getUser"] as const) {
      expect(isBridgeMethod(name)).toBe(true);
      if (name !== "chat.getSettings") expect(bridgeRequestTimeoutMs(name)).toBeGreaterThan(15_000);
    }
    expect(isBridgeTopic("chat.settings")).toBe(true);
    // D-29 and D-30: held messages, pins and the chat highlight; Twitch's answers can be held by its rate limit.
    for (const name of ["automod.answer", "chat.pin", "chat.unpin"] as const) {
      expect(isBridgeMethod(name)).toBe(true);
      expect(bridgeRequestTimeoutMs(name)).toBeGreaterThan(15_000);
    }
    for (const name of ["chat.getPinned", "chatHighlight.show", "chatHighlight.hide", "chatHighlight.get"]) expect(isBridgeMethod(name)).toBe(true);
    expect(isBridgeTopic("chat.pinned") && isBridgeTopic("chatHighlight.state") && isBridgeTopic("overlayLayouts.state")).toBe(true);
    // D-41: "Put it in them" changes every scene in OBS, for up to 45 seconds, and the line is looked at again after it.
    expect(bridgeRequestTimeoutMs("preshow.fix")).toBeGreaterThan(53_000);
    // D-34 and D-35: shield mode and shared chat; turning shield mode on can wait on Twitch's rate limit.
    for (const name of ["shield.get", "shield.set", "chat.getShared", "chat.setShowOthers", "chat.getSharedPicture", "chat.getPicture", "chat.retryBot"])
      expect(isBridgeMethod(name)).toBe(true);
    expect(bridgeRequestTimeoutMs("shield.set")).toBeGreaterThan(15_000);
    expect(isBridgeTopic("shield.state") && isBridgeTopic("chat.shared")).toBe(true);
    // S-17 "First time in your chat": the count, and forgetting who has chatted.
    expect(isBridgeMethod("rules.seenChatters") && isBridgeMethod("rules.forgetChatters")).toBe(true);
    // Renaming, moving and deleting your own animations.
    for (const name of ["animations.rename", "animations.remove", "animations.move"]) expect(isBridgeMethod(name)).toBe(true);
    // Decision 92: what the HTML editor keeps between visits. Its history is only ever asked for one animation at a time.
    for (const name of ["animationHistory.get", "animationHistory.keepDraft", "animationHistory.version"]) expect(isBridgeMethod(name)).toBe(true);
    // Hiding an animation that stays until hidden from the Studio.
    expect(isBridgeMethod("animations.hide")).toBe(true);
    // D-20: mute alert sounds and the two sound volumes.
    expect(isBridgeMethod("alertAudio.get") && isBridgeMethod("alertAudio.set") && isBridgeTopic("alertAudio.state")).toBe(true);
    // S-27, S-28, D-27: counters, and the list after every change.
    for (const name of ["counters.list", "counters.create", "counters.update", "counters.remove", "counters.change", "counters.place"])
      expect(isBridgeMethod(name)).toBe(true);
    expect(isBridgeTopic("counters.state")).toBe(true);
    // Decision record 38: D-23 stream info, S-12/S-29 built-in commands and S-O16's Twitch goals.
    for (const name of [
      "streamInfo.get",
      "streamInfo.save",
      "streamInfo.searchCategories",
      "builtinCommands.list",
      "builtinCommands.save",
      "builtinCommands.resolveClash",
      "twitchGoals.get",
    ])
      expect(isBridgeMethod(name)).toBe(true);
    expect(isBridgeTopic("builtinCommands.state") && isBridgeTopic("twitchGoals.state")).toBe(true);
    // S-26: AI assistants.
    expect(isBridgeMethod("assistants.add") && isBridgeMethod("assistants.addToApp") && isBridgeTopic("assistants.state")).toBe(true);
    // "Ask me first" is answered from any window.
    expect(isBridgeMethod("assistants.answer")).toBe(true);
    // D-11 to D-13: the raid drawer uses the same start and cancel as the assistants.
    for (const name of ["raids.get", "raids.suggestions", "raids.search", "raids.favourite", "raids.start", "raids.cancel"])
      expect(isBridgeMethod(name)).toBe(true);
    expect(isBridgeTopic("raids.state")).toBe(true);
    // D-01, D-03, D-14: the top bar's figures, and the Advertisements pop-over's Snooze and Run an ad now.
    for (const name of ["streamStats.get", "ads.snooze", "ads.start"]) expect(isBridgeMethod(name)).toBe(true);
    expect(isBridgeTopic("streamStats.state")).toBe(true);
    // S-O02: the overlay layout editor's changes, its drawing and its chat test; S-O12 and S-O15: the event list and the tops.
    for (const name of [
      "overlayLayout.get",
      "overlayLayout.place",
      "overlayLayout.add",
      "overlayLayout.remove",
      "layoutDemo.drawing",
      "overlayPreview.sendChat",
      "streamWidgets.state",
      "streamWidgets.resetTops",
      "streamWidgets.undoResetTops",
      // S-O17 and S-O18 "Test in OBS".
      "polls.testOnStream",
    ])
      expect(isBridgeMethod(name)).toBe(true);
    // Open windows hear when your own animations or sets change, from anywhere.
    expect(isBridgeTopic("animations.changed")).toBe(true);
    // Channel point rewards (S-14, S-15, X-12) and their waiting redemptions.
    for (const name of ["rewards.list", "rewards.save", "rewards.setEnabled", "rewards.remove", "rewards.recreate", "rewards.requests", "rewards.resolve"])
      expect(isBridgeMethod(name)).toBe(true);
    expect(isBridgeTopic("rewards.changed")).toBe(true);
    // D-21, X-06, X-08, X-09: test mode, test chat lines, live, the start-up report and notices.
    for (const name of ["testMode.set", "chat.testLines", "stream.getLive", "settings.startupReport", "settings.startupChoice"])
      expect(isBridgeMethod(name)).toBe(true);
    for (const name of ["testMode.state", "stream.live", "notifications.notice"]) expect(isBridgeTopic(name)).toBe(true);
    // S-20 and S-28: hotkeys; S-21 and S-22: decks. The window process's own report and presses, and running an action as a remote control, are not offered.
    for (const name of [
      "hotkeys.get",
      "hotkeys.set",
      "hotkeys.add",
      "hotkeys.remove",
      "hotkeys.reset",
      "hotkeys.setMediaKeys",
      "hotkeys.capture",
      "hotkeys.retry",
      "remote.choices",
      "remote.get",
      "remote.setLan",
      "remote.addClient",
      "remote.updateClient",
      "remote.revoke",
      "remote.pairStart",
      "remote.pairStop",
      "remote.pairAnswer",
      "deck.get",
      "deck.set",
      "deck.reset",
      "deck.live",
    ])
      expect(isBridgeMethod(name)).toBe(true);
    for (const name of ["hotkeys.state", "remote.state", "deck.state"]) expect(isBridgeTopic(name)).toBe(true);
    for (const name of ["hotkeys.report", "hotkeys.press", "remote.run"]) expect(appContract.isMethod(name) && !isBridgeMethod(name)).toBe(true);
    // In the contract but kept for the main process, or for the Core itself.
    for (const name of ["app.reportWindows", "app.quitHeard", "app.heartbeat", "app.windowFault", "rules.putBack", "commands.restoreGroup"])
      expect(appContract.isMethod(name) && !isBridgeMethod(name)).toBe(true);
    for (const name of ["app.stopping", "app.quitAsked"]) expect(appContract.isTopic(name) && !isBridgeTopic(name)).toBe(true);
    // Package methods that take a path: only the window process calls them, after its own dialogs.
    for (const name of ["animationPackages.export", "animationPackages.inspect"]) expect(appContract.isMethod(name) && !isBridgeMethod(name)).toBe(true);
    // The App pages: backups, restore and the log are offered; the methods that take a path are not.
    for (const name of ["diagnostics.getHealth", "diagnostics.recentLog", "settings.backups", "settings.restoreBackup", "settings.exportPlan"])
      expect(isBridgeMethod(name)).toBe(true);
    for (const name of ["diagnostics.saveBundle", "settings.exportProfile", "settings.inspectProfile", "settings.importProfile"])
      expect(appContract.isMethod(name) && !isBridgeMethod(name)).toBe(true);
    // Decision record 67: scheduled backups. The folder and a backup chosen by path come only from the window process's own dialogs.
    for (const name of ["backups.get", "backups.setSchedule", "backups.setPassword", "backups.clearPassword", "backups.runNow", "backups.stop"])
      expect(isBridgeMethod(name)).toBe(true);
    for (const name of BACKUPS_WINDOW_ONLY) expect(appContract.isMethod(name) && !isBridgeMethod(name)).toBe(true);
    expect(isBridgeTopic("backups.state")).toBe(true);
    expect(appContract.isTopic("backups.restartAsked") && !isBridgeTopic("backups.restartAsked")).toBe(true);
    // S-02 Profiles: the list and its changes are offered; a profile's file goes through the window process's dialogs.
    for (const name of ["profiles.get", "profiles.create", "profiles.rename", "profiles.use", "profiles.remove"]) expect(isBridgeMethod(name)).toBe(true);
    expect(isBridgeTopic("profiles.state")).toBe(true);
    expect(bridgeRequestTimeoutMs("profiles.use")).toBeGreaterThan(60_000);
    // Command pack files: adding and cancelling an opened file are offered; the file itself comes only from the window process's dialogs.
    for (const name of ["commandPacks.apply", "commandPacks.cancel"]) expect(isBridgeMethod(name)).toBe(true);
    for (const name of ["commandPacks.export", "commandPacks.inspect"]) expect(appContract.isMethod(name) && !isBridgeMethod(name)).toBe(true);
    expect(bridgeRequestTimeoutMs("commandPacks.apply")).toBeGreaterThan(60 * 60_000);
    // Overlay settings (S-O01, S-O03, S-O19 to S-O22, S-O27): themes, widget settings, layouts and their sources in OBS.
    for (const name of [
      "overlayTheme.use",
      "overlayWidgets.setProps",
      "overlayWidgets.setCountdown",
      "overlayLayouts.setScenes",
      "overlayLayouts.swapSources",
      "overlayLayouts.laterSwap",
      "overlayLayouts.hideSwapLine",
      "overlayLayouts.fix",
      "overlayLayouts.setSceneLayout",
    ])
      expect(isBridgeMethod(name)).toBe(true);
    // Decision record 73: what an export would be is offered; writing one is the window process's, which picks the file.
    expect(isBridgeMethod("overlayThemes.exportCheck")).toBe(true);
    for (const name of ["overlayThemes.export", "overlayThemes.makePage"]) expect(appContract.isMethod(name) && !isBridgeMethod(name)).toBe(true);
    // Decision record 76: "Don't save" in the theme editor.
    expect(isBridgeMethod("overlayThemes.discard")).toBe(true);
    // S-O38: a widget's HTML in a file of its own, the same way.
    for (const name of ["widgetLooks.exportCheck", "widgetLooks.inspectFile", "widgetLooks.importFile"]) expect(isBridgeMethod(name)).toBe(true);
    expect(appContract.isMethod("widgetLooks.export") && !isBridgeMethod("widgetLooks.export")).toBe(true);
    // Decision 78: a game as a file, the same way.
    for (const name of ["exportCheck", "inspect", "import", "undoImport"]) expect(isBridgeMethod(`gameLayouts.${name}`), name).toBe(true);
    expect(appContract.isMethod("gameLayouts.export") && !isBridgeMethod("gameLayouts.export")).toBe(true);
    // Decision records 72 and 76: widgets' HTML by hand (S-O75 to S-O79). What the screens don't ask for isn't offered.
    const offered = "open start source get saveDraft dropDraft version accept tryAgain showPreview".split(" ");
    for (const name of offered) expect(isBridgeMethod(`widgetLooks.${name}`), name).toBe(true);
    expect(appContract.isMethod("widgetLooks.list") && !isBridgeMethod("widgetLooks.list")).toBe(true);
    for (const name of ["widgetLooks.state", "widgetLooks.preview", "alertLooks.state"]) expect(isBridgeTopic(name)).toBe(true);
    for (const name of ["alertLooks.list", "alertLooks.seen"]) expect(isBridgeMethod(name)).toBe(true);
    // Decision record 39: bringing settings across. The list's text goes to the window process's save dialog only.
    for (const name of [
      "settingsImport.detect",
      "settingsImport.read",
      "settingsImport.apply",
      "settingsImport.last",
      "settingsImport.undo",
      // Decision record 59: V1's videos, its places in OBS, hiding its sources, and what taking it out does.
      "settingsImport.findV1",
      "settingsImport.places",
      "settingsImport.place",
      "settingsImport.hideV1",
      "settingsImport.undoPreview",
    ])
      expect(isBridgeMethod(name)).toBe(true);
    expect(appContract.isMethod("settingsImport.listText") && !isBridgeMethod("settingsImport.listText")).toBe(true);
    // Themes of the streamer's own (S-O06 to S-O11): export writes a file, so only the window process calls it.
    for (const name of [
      "overlayThemes.list",
      "overlayThemes.save",
      "overlayThemes.remove",
      "overlayThemes.inspect",
      "overlayThemes.import",
      "overlayThemes.undoImport",
    ])
      expect(isBridgeMethod(name)).toBe(true);
    expect(appContract.isMethod("overlayThemes.export") && !isBridgeMethod("overlayThemes.export")).toBe(true);
    // The mod view on the dashboard (decision record 64, D-50 to D-53). An MV-18 window's session and Twitch calls, and
    // which windows are open, are the window process's alone: never a page's.
    for (const name of [
      "modView.undo",
      "modView.answerClash",
      "modView.answerRaid",
      "modView.answerUnmute",
      "modView.channels",
      "modView.takeAway",
      "modView.removeNote",
      "modView.restoreNote",
    ])
      expect(isBridgeMethod(name)).toBe(true);
    for (const name of ["modView.windowSession", "modView.windowCall", "modView.reportWindows"])
      expect(appContract.isMethod(name) && !isBridgeMethod(name)).toBe(true);
    expect(isBridgeTopic("modView.state")).toBe(true);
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

  it("waits longer for requests that convert files, and the usual time for the rest", () => {
    // Longer than a 4K video takes to convert on a slow computer; the Core stops one at 3 hours.
    expect(bridgeRequestTimeoutMs("assets.import")).toBeGreaterThan(3 * 60 * 60_000);
    expect(bridgeRequestTimeoutMs("animationPackages.apply")).toBeGreaterThan(3 * 60 * 60_000);
    // The job path answers at once; everything else keeps the IPC client's 10 seconds.
    for (const name of ["assets.importStart", "assets.list", "animationPackages.cancel", "app.ping"] as const)
      expect(bridgeRequestTimeoutMs(name)).toBeUndefined();
    for (const name of BRIDGE_METHODS) {
      const ms = bridgeRequestTimeoutMs(name);
      if (ms !== undefined) expect(isBridgeMethod(name)).toBe(true);
    }
  });

  it("trusts only the app's own scheme", () => {
    expect(isTrustedPageUrl("showsteward://app/index.html")).toBe(true);
    for (const url of ["https://example.com/", "file:///C:/index.html", "showsteward://evil/index.html", "devtools://devtools/", "", undefined]) {
      expect(isTrustedPageUrl(url)).toBe(false);
    }
  });
});
