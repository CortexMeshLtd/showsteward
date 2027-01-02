/**
 * The bridge between a window's page and the Core, as the page sees it (`window.showsteward`).
 * The preload exposes it; the main process checks every name against the lists below and the
 * app contract, then forwards to the Core over the IPC client. Pages never see Electron's IPC,
 * the Core's endpoint, or any method not listed here.
 *
 * Shared by the main process, the preload (types only) and the page (types only).
 */
import type { AppContract, MethodName, MethodParamsInput, MethodResult, TextPercent, TopicName, TopicPayload } from "@showsteward/protocol";
import type { AppPagesBridge } from "./app-pages-api.js";
import type { GameFilesBridge } from "./game-files-api.js";
import type { LooksBridge } from "./looks-api.js";
import type { ModViewWindowsBridge } from "./modview-windows-api.js";
import type { MusicBridge } from "./music-api.js";
import type { PackagesBridge } from "./packages-api.js";
import type { LookPreviewBridge } from "./look-preview-api.js";
import type { ThemesBridge } from "./themes-api.js";
import type { WebPlayerBridge } from "./web-player-api.js";

/**
 * Methods a page may call. A new contract method is not offered to pages until it is added here.
 * Not listed: app.reportWindows, app.quitHeard, app.heartbeat and app.windowFault (the main process's own), rules.putBack and
 * commands.restoreGroup (the Core's own Undo).
 */
export const BRIDGE_METHODS = [
  "app.ping",
  "app.getStatus",
  "app.quit",
  "settings.get",
  "settings.set",
  // Twitch sign-in (task 2.1). Only state, codes and links cross; tokens never leave the Core.
  "twitch.getAuth",
  "twitch.signIn",
  "twitch.cancelSignIn",
  "twitch.signOut",
  // Live event connection state (task 2.2). The state only; event contents never cross.
  "twitch.getConnection",
  // X-01 "Try now": reconnect the live event connection at once.
  "twitch.retry",
  // OBS state and control (tasks 3.1, 3.5, 3.6). A password goes in through obs.configure and never comes back.
  "obs.getState",
  "obs.retry",
  "obs.configure",
  "obs.switchScene",
  "obs.setSourceVisible",
  "obs.setInputMuted",
  "obs.toggleInputMute",
  "obs.getSceneItems",
  "obs.getInputs",
  // ShowSteward's own source in OBS (task 3.3).
  "obs.planSources",
  "obs.ensureSources",
  "obs.removeSources",
  "obs.getServerGuide",
  // X-01 and X-13 "Open OBS" (only OBS's own program); S-05, X-05 and X-13: the check of ShowSteward's source.
  "obs.launch",
  "obs.getInstall",
  "obs.turnOnServer",
  "obs.restart",
  "obs.cancelServerSwitch",
  "obs.getServerSwitch",
  // S-05 "Made by ShowSteward" (decision record 20). Building itself (obsBuild.*) is offered to assistants only, for now.
  "obsBuilt.get",
  "obsBuilt.remove",
  // The setup wizard (W-01 to W-18).
  "setup.get",
  "setup.mark",
  "setup.setStatus",
  "setup.setMusic",
  "setup.restart",
  "obs.getSourceCheck",
  "obs.checkSources",
  // Decision record 38: an OBS source's filters (S-17), and recording: a press of the streamer's own and D-31's question.
  "obs.getSourceFilters",
  "obs.setRecording",
  "obs.getRecording",
  "obs.answerRecording",
  // Alerts (S-09, S-10, S-11). A test plays a sample on the overlay only: never sends chat or acts on OBS.
  // Changes arrive on settings.changed (area "rules").
  "alerts.test",
  "alerts.list",
  "alerts.catalogue",
  "alerts.get",
  "alerts.save",
  "alerts.setEnabled",
  "alerts.remove",
  "alerts.saveVariations",
  "alerts.reset",
  "alerts.tryAmount",
  "alerts.preview",
  // What each alert plays in a theme (decision 92, S-O84): the theme's own, or the streamer's pick there.
  "themeAlerts.list",
  "themeAlerts.pick",
  // Chat panel (tasks 2.4 and 2.4a). chat.send always sends from the streamer's own account.
  "chat.getState",
  "chat.getLog",
  "chat.send",
  // Moderating chat (D-06 to D-10): every action goes through the Core, with the channel account.
  "chat.moderate",
  "chat.getSettings",
  "chat.getChatters",
  "chat.getUser",
  // Decision record 38: AutoMod's held messages (D-29), pinning a message (D-30) and the chat highlight (D-30, S-O13).
  "automod.answer",
  "chat.pin",
  "chat.unpin",
  "chat.getPinned",
  "chatHighlight.show",
  "chatHighlight.hide",
  "chatHighlight.get",
  // Decision record 40: shield mode (D-34) and shared chat (D-35).
  "shield.get",
  "shield.set",
  // Decision record 45: the panic button (D-36 to D-39, S-33).
  "panic.get",
  "panic.press",
  "panic.undo",
  "panic.putBack",
  "panic.retry",
  "panic.setDropHeld",
  "panic.close",
  "panic.saveSettings",
  // Decision record 55: the running order (D-41 to D-43, S-37, S-38) and the pre-show check (S-39).
  "shows.get",
  "shows.create",
  "shows.save",
  "shows.remove",
  "shows.restore",
  "shows.pick",
  "shows.start",
  "shows.next",
  "shows.back",
  "shows.goTo",
  "shows.stay",
  "shows.retry",
  "shows.end",
  "shows.answer",
  "shows.try",
  "preshow.get",
  "preshow.check",
  "preshow.stop",
  "preshow.fix",
  "preshow.tick",
  "preshow.saveSettings",
  "preshow.listen",
  "schedule.get",
  "schedule.refresh",
  "schedule.week",
  "schedule.add",
  "schedule.change",
  "schedule.cancel",
  "schedule.remove",
  "schedule.setHoliday",
  "schedule.useDue",
  "schedule.putBack",
  "warnings.get",
  "warnings.saveSettings",
  "warnings.quiet",
  "warnings.moreTime",
  "warnings.switchTo",
  "warnings.adBack",
  "warnings.showOne",
  "warnings.hear",
  "raidWelcome.get",
  "raidWelcome.prepare",
  "raidWelcome.welcome",
  "raidWelcome.stopClip",
  "raidWelcome.retry",
  "raidWelcome.cancelShoutout",
  "raidWelcome.dismiss",
  "raidWelcome.saveSettings",
  "raidWelcome.checkSource",
  "raidWelcome.addSource",
  "raidWelcome.tryClip",
  // Wheels (S-44, O-25).
  "wheels.get",
  "wheels.create",
  "wheels.save",
  "wheels.setOn",
  "wheels.remove",
  "wheels.restore",
  "wheels.reset",
  "wheels.spin",
  "wheels.try",
  "recaps.get",
  "recaps.read",
  "recaps.saveSettings",
  "recaps.remove",
  "recaps.seen",
  "recaps.watch",
  "recaps.postToDiscord",
  "recaps.credits",
  // Decision record 58: regulars (D-48, S-46).
  "regulars.get",
  "regulars.list",
  "regulars.person",
  "regulars.setNote",
  "regulars.forget",
  "regulars.saveSettings",
  // Decision record 63: viewer roles (S-46, D-09).
  "regulars.saveRole",
  "regulars.deleteRole",
  "regulars.roleUse",
  "regulars.giveRole",
  // D-10 "have talked this stream", for the Chatters drawer and panel.
  "regulars.talkedThisStream",
  // Decision record 60: viewer points (S-50, S-13, D-09) and games (S-51).
  "points.get",
  "points.list",
  "points.viewer",
  "points.change",
  "points.save",
  "points.saveCurrency",
  "points.addCurrency",
  "points.removeCurrency",
  "points.reset",
  "points.undoReset",
  "games.get",
  "games.save",
  // Decision 68: the Coins raffle now (S-51, the dashboard's Run menu).
  "games.raffle",
  // Decision 68: giveaways (S-62, S-63, D-55 to D-57). Every change also arrives on giveaways.state. Not offered:
  // giveaways.saveCsv, which takes a file (the window process's saveGiveaways chooses it).
  "giveaways.get",
  "giveaways.save",
  "giveaways.remove",
  "giveaways.duplicate",
  "giveaways.saveSettings",
  "giveaways.run",
  "giveaways.try",
  "giveaways.pick",
  "giveaways.close",
  "giveaways.reopen",
  "giveaways.remind",
  "giveaways.addTime",
  "giveaways.cancel",
  "giveaways.draw",
  "giveaways.accept",
  "giveaways.redraw",
  "giveaways.end",
  "giveaways.dismiss",
  "giveaways.find",
  "giveaways.history",
  "giveaways.entrants",
  "giveaways.clearHistory",
  "giveaways.viewer",
  // S-47: Discord posts. The webhook's address goes in through discord.connect and never comes back.
  "discord.get",
  "discord.connect",
  "discord.test",
  "discord.disconnect",
  "discord.save",
  "discord.preview",
  // S-53 and S-54: Philips Hue lights and Home Assistant. The bridge's key and Home Assistant's tokens never come out of the Core.
  // Not offered: homeAssistant.signIn, whose answer is the sign-in page's address (the window process's signInHomeAssistant opens it).
  "hue.get",
  "hue.find",
  "hue.adult",
  "hue.pair",
  "hue.cancelPair",
  "hue.disconnect",
  "hue.refresh",
  "hue.noteSeen",
  "hue.try",
  "homeAssistant.get",
  "homeAssistant.find",
  "homeAssistant.check",
  "homeAssistant.cancelSignIn",
  "homeAssistant.moveTo",
  "homeAssistant.trust",
  "homeAssistant.disconnect",
  "homeAssistant.refresh",
  "homeAssistant.try",
  "homeAssistant.actions",
  // D-47: rehearsal.
  "rehearsal.get",
  "rehearsal.start",
  "rehearsal.end",
  "rehearsal.busy",
  "rehearsal.make",
  "rehearsal.done",
  // Decision record 54: chat filters, blocked words and family friendly (S-34 to S-36, D-40, W-26).
  "chatFilters.get",
  "chatFilters.save",
  "chatFilters.setFamily",
  "chatFilters.retryFamily",
  "chatFilters.try",
  "chatFilters.swearWords",
  "chatFilters.answer",
  "chatFilters.said",
  "chatFilters.setAutomod",
  "blockedWords.list",
  "blockedWords.add",
  "blockedWords.remove",
  "chat.getShared",
  "chat.setShowOthers",
  "chat.getSharedPicture",
  // D-05: Twitch's emotes, badges and cheermotes as data: URLs (gap fixes 2026-12-22).
  "chat.getPicture",
  // D-05: "Try the bot again" on the notice that the bot account could not send (2026-12-22).
  "chat.retryBot",
  // Chat commands and timed messages (tasks 6.1 and 6.4). They are rules, so changes arrive on
  // settings.changed (area "rules"); the settings every command shares on area "commands".
  "commands.list",
  "commands.save",
  "commands.remove",
  "commands.setEnabled",
  "commands.duplicate",
  "commands.saveSettings",
  "commands.saveGroup",
  "commands.setGroupEnabled",
  "commands.removeGroup",
  "commands.packs",
  "commands.addPacks",
  // Command pack files (S-12, S-25, W-10). Not offered: commandPacks.export and .inspect, which take a path; the
  // window process calls them after its own dialogs (window.showsteward.packages).
  "commandPacks.apply",
  "commandPacks.cancel",
  "timedMessages.save",
  "timedMessages.remove",
  "timedMessages.setEnabled",
  "timedMessages.postNow",
  // The rule editor (S-17). A test run plays on the overlay; chat lines go to the chat log only;
  // nothing reaches Twitch or OBS. Changes arrive on settings.changed (area "rules").
  "rules.list",
  "rules.get",
  "rules.save",
  "rules.remove",
  "rules.setEnabled",
  "rules.move",
  "rules.test",
  // D-22 "Run now": a command or rule played by hand, as the streamer's own press.
  "rules.runNow",
  "rules.export",
  "rules.import",
  "rules.catalogue",
  "rules.animationUsage",
  // S-A11: a reward or other rule plays an animation, or none; and "Test first", which plays one on
  // the overlay as a test and saves nothing.
  "rules.useAnimation",
  "rules.testAnimation",
  // S-A11: every channel point reward on Twitch (read only; nothing on Twitch changes).
  "rules.channelRewards",
  // Channel point rewards (S-14, S-15, X-12): list, make, change, switch, delete and recreate rewards on
  // Twitch, and accept or refund the redemptions waiting in the queue. Only the channel's own rewards.
  "rewards.list",
  "rewards.save",
  "rewards.setEnabled",
  "rewards.remove",
  "rewards.recreate",
  "rewards.move",
  "rewards.requests",
  "rewards.resolve",
  // S-17 "First time in your chat": how many viewers ShowSteward has seen in chat, and "Forget who
  // has chatted" (everyone counts as new again).
  "rules.seenChatters",
  "rules.forgetChatters",
  // Decision record 63 (S-17-web, S-17-run): a step's Test, a header value kept secret, and a program chosen in
  // this window's file dialog (programs.allow takes only such a path: file-grants.ts).
  "rules.testStep",
  "webRequests.keepSecret",
  "programs.allow",
  // Queues (S-18, D-20). The state also arrives on queues.state.
  "queues.getState",
  "queues.pause",
  "queues.resume",
  "queues.skip",
  "queues.clear",
  "queues.hold",
  "queues.release",
  "queues.approve",
  "queues.reject",
  "queues.replay",
  "queues.getSettings",
  "queues.saveSettings",
  "queues.resetSettings",
  // Alert audio (D-20): mute alert sounds, Alert sounds and Effect sounds volumes. Also on alertAudio.state.
  "alertAudio.get",
  "alertAudio.set",
  // Counters (S-27, S-28, D-27). Every change also arrives on counters.state.
  "counters.list",
  "counters.create",
  "counters.update",
  "counters.remove",
  "counters.change",
  "counters.place",
  // Decision record 63: the quote book (S-52). Every change also arrives on quotes.state. Not offered:
  // quotes.saveCsv, which takes a file (the window process's saveQuotes chooses it).
  "quotes.get",
  "quotes.list",
  "quotes.add",
  "quotes.edit",
  "quotes.remove",
  "quotes.closeGaps",
  "quotes.saveSettings",
  // Decision record 66 on the dashboard: Test's "A sound" (D-21, D-54).
  "sounds.test",
  // Decision record 66 in the Studio: Sounds (S-56 to S-59). Every change also arrives on sounds.state.
  "sounds.get",
  "sounds.save",
  "sounds.setOn",
  "sounds.remove",
  "sounds.duplicate",
  "sounds.sendReward",
  "sounds.saveSettings",
  "sounds.setPage",
  "sounds.sendPage",
  "sounds.dismissMoved",
  "sounds.checkName",
  "sounds.fileFacts",
  "sounds.starters",
  "sounds.addStarters",
  // Decision record 64 in the Studio: Mod view (S-55), and deleting a mod's note on a viewer (S-46-mods, D-09-mods).
  // Every change also arrives on modView.state.
  "modView.get",
  "modView.setOn",
  "modView.setMod",
  "modView.takeAway",
  "modView.readMods",
  "modView.retry",
  "modView.removeNote",
  "modView.restoreNote",
  // Decision record 64 on the dashboard: Undo on a mod's change (D-50, D-51), the clash question (D-51), a raid
  // suggestion's answer (D-52) and reading again the channels you mod for (D-53). MV-18's windowSession, windowCall
  // and reportWindows are the window process's own.
  "modView.undo",
  "modView.answerClash",
  "modView.answerRaid",
  "modView.answerUnmute",
  "modView.channels",
  // Decision record 38: stream info (D-23), the built-in commands (S-12, S-29), Twitch's creator goals (S-O16).
  "streamInfo.get",
  "streamInfo.save",
  "streamInfo.searchCategories",
  "builtinCommands.list",
  "builtinCommands.save",
  "builtinCommands.resolveClash",
  "twitchGoals.get",
  // Media library (S-A03, S-A04). assets.import takes a path: send only one the streamer
  // picked in a file dialog. A refused file and a file still in use are results, not errors.
  "assets.list",
  "assets.get",
  "assets.import",
  "assets.rename",
  "assets.setStreamSafety",
  "assets.remove",
  "assets.usage",
  // Import jobs (S-A04): files that need it are converted first; progress and outcomes arrive on
  // assets.imports. assets.importStart takes a path, like assets.import: only one from a file dialog.
  "assets.importStart",
  "assets.importCancel",
  "assets.importDismiss",
  "assets.importJobs",
  // The animations (S-O85, S-O86). Built-in documents never cross: the window's player builds them.
  "animations.list",
  "animations.get",
  "animations.open",
  "animations.save",
  "animations.duplicate",
  "animations.remove",
  // What its HTML editor keeps between visits (S-O87): a draft, and earlier versions.
  "animationHistory.get",
  "animationHistory.keepDraft",
  "animationHistory.version",
  // The menu on your own animations, and the folder one is in (decision 92).
  "animations.rename",
  "animations.move",
  // "Test in OBS": plays the Studio's document once on the overlay only, as a test.
  "animations.test",
  // Hides an animation that stays until hidden, a test or a rule's play.
  "animations.hide",
  // Animation packages (S-A13, S-A14). Not offered: animationPackages.export and .inspect, which take
  // a path; the window process calls them after its own dialogs (window.showsteward.packages).
  "animationPackages.plan",
  "animationPackages.document",
  "animationPackages.apply",
  "animationPackages.cancel",
  // AI assistants (S-26): switch on, connect (the new key comes back once), permissions, remove, undo.
  "assistants.get",
  "assistants.setEnabled",
  "assistants.add",
  "assistants.update",
  "assistants.remove",
  "assistants.undo",
  "assistants.addToApp",
  // "Ask me first": every window shows a question an assistant is waiting on; the first answer counts.
  "assistants.answer",
  // S-O36: HTML an assistant suggests, and the streamer's answer to it.
  "lookSuggestions.get",
  "lookSuggestions.use",
  "lookSuggestions.keep",
  "lookSuggestions.turnDown",
  // The Studio's App pages (S-02, S-23, X-14): health now, the recent log (redacted), settings backups
  // and restore. Not offered: diagnostics.saveBundle and settings.exportProfile, .inspectProfile and
  // .importProfile, which take a path; the window process calls them after its own dialogs
  // (window.showsteward.appPages).
  "diagnostics.getHealth",
  "diagnostics.recentLog",
  "settings.backups",
  "settings.previewRestore",
  "settings.restoreBackup",
  "settings.backupNow",
  // S-25's ticks: what the chosen parts hold, before the window process's save dialog.
  "settings.exportPlan",
  // The main window's shared states: D-21 test mode and test chat lines (both stay inside
  // ShowSteward), whether the channel is live, and X-06's start-up report and choice.
  "testMode.get",
  "testMode.set",
  "chat.testLines",
  "stream.getLive",
  // D-01, D-03 and D-14: the top bar's viewers, followers, subs, category and ad schedule, and the
  // Advertisements pop-over's Snooze and Run an ad now (each asks first, X-07).
  "streamStats.get",
  "ads.snooze",
  "ads.start",
  // D-11 to D-13: the raid drawer. Start and cancel are the ones the assistants use too.
  "raids.get",
  "raids.suggestions",
  "raids.search",
  "raids.favourite",
  "raids.start",
  "raids.cancel",
  "raids.preview",
  "settings.startupReport",
  "settings.startupChoice",
  // Overlay settings (S-O01 themes, S-O03 widget settings). Changes reach the overlay page at once.
  "overlayTheme.get",
  "overlayTheme.use",
  "overlayTheme.tweak",
  // Themes of the streamer's own (S-O06 to S-O11). inspect and import take a path, and are refused
  // for any file this window was not given (file-grants.ts). Not offered: overlayThemes.export and
  // makePage, which write a file; the window process calls them (window.showsteward.themes).
  "overlayThemes.list",
  "overlayThemes.exportCheck",
  "overlayThemes.create",
  "overlayThemes.save",
  "overlayThemes.discard",
  "overlayThemes.remove",
  "overlayThemes.inspect",
  "overlayThemes.import",
  "overlayThemes.undoImport",
  // A widget's HTML in a file of its own (S-O38; bridge/looks-api.ts). The two that read one take only a path this window was given.
  "widgetLooks.exportCheck",
  "widgetLooks.inspectFile",
  "widgetLooks.importFile",
  "overlayWidgets.list",
  "overlayWidgets.setProps",
  "overlayWidgets.setCountdown",
  // Decisions 72 and 76: widgets' own HTML and CSS, in the theme editor (S-O75 to S-O79, O-34). None of these changes what is
  // on stream: the theme's Save does. showPreview only draws, on a page of the preview's own that OBS is never sent
  // (window.showsteward.lookPreview).
  "widgetLooks.open",
  "widgetLooks.start",
  "widgetLooks.source",
  "widgetLooks.get",
  "widgetLooks.saveDraft",
  "widgetLooks.dropDraft",
  "widgetLooks.version",
  // S-O38: "Keep it" for HTML that came in a set-up file or a backup, said to exactly the hash that was drawn.
  "widgetLooks.accept",
  "widgetLooks.tryAgain",
  "widgetLooks.showPreview",
  // S-O62 to S-O71: whose HTML each alert has, and what is said of HTML that couldn't show an alert.
  "alertLooks.list",
  "alertLooks.seen",
  // A layout for each scene, each with its own source in OBS (decision records 47 and 61; S-O02,
  // S-O19 to S-O22, S-O27, S-O28, X-20). Changes arrive on overlayLayouts.state. In OBS these put a
  // layout's source into the scenes the streamer ticked, in place of another layout's; fix changes
  // only the one thing pressed; swapSources swaps the old shared source after they press Swap.
  "overlayLayouts.get",
  "overlayLayouts.create",
  "overlayLayouts.rename",
  "overlayLayouts.duplicate",
  "overlayLayouts.setDefault",
  "overlayLayouts.remove",
  "overlayLayouts.restore",
  "overlayLayouts.setScenes",
  "overlayLayouts.copyWidget",
  "overlayLayouts.putWidget",
  "overlayLayouts.swapSources",
  "overlayLayouts.laterSwap",
  "overlayLayouts.hideSwapLine",
  "overlayLayouts.fix",
  "overlayLayouts.setSceneLayout",
  "overlayLayouts.show",
  // Decision 77 (S-O81, S-O80, D-58): the groups of layouts at the top of Overlay layouts, and the games that use them.
  // Changes arrive on gameLayouts.state. `use` puts a game's layouts and theme on stream at once; OBS isn't touched.
  "layoutGroups.create",
  "layoutGroups.rename",
  "layoutGroups.duplicate",
  "layoutGroups.remove",
  "layoutGroups.restore",
  "gameLayouts.add",
  "gameLayouts.update",
  "gameLayouts.remove",
  "gameLayouts.restore",
  "gameLayouts.use",
  // Decision 78 (S-O82, S-O83): a game as a file. inspect and import are refused for any file this window was not given
  // (file-grants.ts). Not offered: gameLayouts.export, which names a file to write (game-files-api.ts).
  "gameLayouts.exportCheck",
  "gameLayouts.inspect",
  "gameLayouts.import",
  "gameLayouts.undoImport",
  // Decision 90: the layout open in the editor plays in OBS, without sound, while nothing is being streamed.
  "layoutDemo.show",
  "layoutDemo.setOn",
  // Decision 93: and as the page itself draws it.
  "layoutDemo.drawing",
  // S-O02 the overlay layout editor. Changes arrive on settings.changed (area "overlay-layout"); its chat test shows
  // sample lines on the overlay only.
  "overlayLayout.get",
  "overlayLayout.place",
  "overlayLayout.add",
  "overlayLayout.remove",
  "overlayLayout.reset",
  "overlayLayout.fitCanvas",
  "overlayLayout.unfitCanvas",
  "overlayPreview.sendChat",
  // S-O12 and S-O15: the event list's events and Top of the stream, with "Start again now" and its Undo.
  // Changes arrive on settings.changed (areas "overlay-events" and "stream-tops").
  "streamWidgets.state",
  "streamWidgets.resetTops",
  "streamWidgets.undoResetTops",
  // Decision record 39 (W-19 to W-25, S-25, S-30, X-17): settings from Firebot or Intermission V1.
  // settingsImport.read takes the paths of files the streamer chose: only ones from a file dialog
  // (file-grants.ts). Firebot is only read, through its own local connection; nothing is sent to it.
  "settingsImport.detect",
  "settingsImport.read",
  "settingsImport.apply",
  "settingsImport.last",
  "settingsImport.undo",
  // Decision record 59 (W-21, W-27, S-25, S-30, S-49): V1's videos and places. findV1 takes the path of
  // a folder the streamer chose in the window process's folder dialog, and only that one (file-grants.ts).
  // places reads OBS; place and hideV1 change scenes in OBS only when the streamer presses for it.
  "settingsImport.findV1",
  "settingsImport.places",
  "settingsImport.place",
  "settingsImport.hideV1",
  "settingsImport.undoPreview",
  // S-O17 and S-O18 "Test in OBS" (decision record 40): a sample poll, prediction or hype train on the overlay.
  "polls.testOnStream",
  // D-32 and D-33, the dashboard card: run a poll or prediction (decision record 40).
  "polls.get",
  "polls.start",
  "polls.end",
  "polls.hideOnStream",
  "predictions.start",
  "predictions.lock",
  "predictions.payOut",
  "predictions.cancel",
  // Read aloud (decision record 40: S-31, S-32, X-18, X-19). Everything also arrives on readAloud.state.
  // A take's samples come in as base64 chunks; Your voices and their recordings never leave this PC.
  "readAloud.get",
  "readAloud.saveSettings",
  "readAloud.lookAgain",
  "readAloud.cleanUp",
  "readAloud.say",
  "readAloud.skip",
  "readAloud.pause",
  "readAloud.keepUsualFor",
  "readAloud.dismiss",
  "readAloud.takeBegin",
  "readAloud.takeAppend",
  "readAloud.takeCheck",
  "readAloud.takeDiscard",
  "readAloud.voiceMake",
  "readAloud.voiceSave",
  "readAloud.voiceRename",
  "readAloud.voiceDelete",
  // D-19: the dashboard's Activity list (also on activity.log).
  "activity.get",
  // S-20 and S-28: global hotkeys (roadmap 11.2). Everything also arrives on hotkeys.state. Not offered:
  // hotkeys.report and hotkeys.press, which only the window process's main side sends.
  "hotkeys.get",
  "hotkeys.set",
  "hotkeys.add",
  "hotkeys.remove",
  "hotkeys.reset",
  "hotkeys.setMediaKeys",
  "hotkeys.capture",
  "hotkeys.retry",
  // What a hotkey or deck button can point at (S-20 "Add a hotkey for a command, effect or rule", S-22).
  "remote.choices",
  // S-21 Decks (roadmap 11.3): the web deck's switch, pairing a phone or tablet by QR code, the
  // paired devices and app keys (rename, revoke). Not offered: remote.run, which only the window
  // process's hotkeys and the Remote API's own clients use.
  "remote.get",
  "remote.setLan",
  "remote.addClient",
  "remote.updateClient",
  "remote.revoke",
  "remote.pairStart",
  "remote.pairStop",
  "remote.pairAnswer",
  // S-22: the web deck's layouts (roadmap 11.5).
  "deck.get",
  "deck.set",
  "deck.reset",
  "deck.live",
  // Music (milestone M9; music.ts in the protocol). Not here: webPlayer.report, linkOffer and receiver (the window process's own), and
  // musicLibrary.addFolder, musicLibrary.findMissing, music.playlistImport and music.playlistExport, whose paths come from the window process's dialogs (window.showsteward.music).
  "music.get",
  "music.control",
  "music.seek",
  "music.setVolume",
  "music.setMode",
  "music.play",
  "music.getQueue",
  "music.queueAdd",
  "music.queueMove",
  "music.queueRemove",
  "music.queueRestore",
  "music.queueClear",
  "music.queueSave",
  "music.getPlaylists",
  "music.getPlaylist",
  "music.playlistCreate",
  "music.playlistRename",
  "music.playlistDelete",
  "music.playlistRestore",
  "music.playlistAdd",
  "music.playlistRemove",
  "music.playlistMove",
  "music.getSettings",
  "music.setSettings",
  "music.exclude",
  "music.showCard",
  "music.getRouting",
  "music.repairSource",
  "music.testTone",
  "music.removeSource",
  "music.checkSource",
  "music.leaveOutScene",
  "music.setTracks",
  "music.excludeFromVods",
  "music.putInVods",
  // Decision 85: the pages in the Studio's menu (W-29, S-65).
  "features.get",
  "features.set",
  // Decision 81: the mixer (S-64, D-59). Every change also arrives on mixer.state.
  "mixer.get",
  "mixer.switch",
  "mixer.restart",
  "mixer.repair",
  "mixer.update",
  "mixer.add",
  "mixer.remove",
  "mixer.restore",
  "mixer.setScene",
  "mixer.setSplit",
  "mixer.setHeadphones",
  "mixer.choices",
  "mixer.sample",
  "musicLibrary.overview",
  "musicLibrary.songs",
  "musicLibrary.artists",
  "musicLibrary.artist",
  "musicLibrary.albums",
  "musicLibrary.album",
  "musicLibrary.search",
  "musicLibrary.favourites",
  "musicLibrary.setFavourite",
  "musicLibrary.excluded",
  "musicLibrary.sources",
  "musicLibrary.useFolder",
  "musicLibrary.removeFolder",
  "musicLibrary.folder",
  "musicLibrary.scan",
  "musicLibrary.setLabel",
  "musicLibrary.setNote",
  "musicLibrary.setStarter",
  "musicLibrary.missing",
  "musicLibrary.lookAgain",
  "musicLibrary.removeMissing",
  "plex.get",
  "plex.signIn",
  "plex.cancelSignIn",
  "plex.signOut",
  "plex.findServers",
  "plex.useServer",
  "plex.setLibraries",
  "plex.sync",
  "plex.retry",
  "plex.removeServer",
  "plex.setOptions",
  // Donations (milestone M10; donations.ts in the protocol).
  "donations.get",
  "donations.recent",
  "donations.set",
  "donations.setCurrency",
  "donations.test",
  "donations.replay",
  "donations.retry",
  "donations.disconnect",
  "donations.kofiLink",
  "donations.kofiNewLink",
  "donations.throneLink",
  "donations.throneNewLink",
  "donations.bmacLink",
  "donations.bmacNewLink",
  "donations.tiltifySignIn",
  "donations.tiltifyCancel",
  "donations.tiltifyCampaign",
  "donations.donorDriveConnect",
  "donations.streamElementsConnect",
  "donations.streamlabsSignIn",
  "donations.streamlabsCancel",
  // Decision record 65: Patreon and Fourthwall, and D-09 "Link to a patron or member".
  "donations.signIn",
  "donations.signInCancel",
  "donations.supporters",
  "donations.link",
  "otherApps.get",
  "otherApps.set",
  "otherApps.look",
  "webPlayer.get",
  "webPlayer.setOn",
  "webPlayer.addSite",
  "webPlayer.removeSite",
  // Decision record 67: scheduled backups (S-02, S-60, S-61) and a whole restore (X-21, X-22, W-28). Every change also
  // arrives on backups.state and backups.afterRestore. Not offered: backups.setFolder and backups.inspectPath, which take
  // a path; the window process calls them after its own folder or file dialog (window.showsteward.appPages).
  "backups.get",
  "backups.setSchedule",
  "backups.setPassword",
  "backups.clearPassword",
  "backups.runNow",
  "backups.stop",
  "backups.list",
  "backups.inspect",
  "backups.unlock",
  "backups.preview",
  "backups.restore",
  "backups.undoRestore",
  "backups.getAfterRestore",
  "backups.markAfterRestore",
  "backups.closeAfterRestore",
  // S-02 Profiles. Every change also arrives on profiles.state. An export or import of one takes a path, so it goes
  // through the window process's own dialogs (settings.exportProfile and settings.importProfile, not offered).
  "profiles.get",
  "profiles.create",
  "profiles.rename",
  "profiles.use",
  "profiles.remove",
] as const satisfies readonly MethodName<AppContract>[];
type BridgeMethodName = (typeof BRIDGE_METHODS)[number];

/**
 * Requests that can take far longer than the bridge's usual 10 seconds, and how long the main
 * process waits for them: adding a file converts it first (`assets.import`; a long video can take
 * many minutes, and the Core stops a conversion itself after at most 3 hours), and adding a shared
 * animation re-saves every file inside (`animationPackages.apply`). Screens use the job path
 * (`assets.importStart` and the `assets.imports` topic) where they can; these are the backstop.
 */
export const LONG_BRIDGE_REQUESTS: Readonly<Partial<Record<BridgeMethodName, number>>> = {
  // OBS has 15 seconds to close (RESTART_CLOSE_MS), and is then opened again.
  "obs.restart": 45_000,
  // S-M13: the Listen player may have to open first, then the tone plays; and every scene in OBS is read and added to.
  "music.testTone": 45_000,
  "music.repairSource": 45_000,
  "music.removeSource": 45_000,
  // Decision 81: switching on starts the engine and puts ShowSteward Mix in every scene before anything is muted; the
  // choices start the engine when it isn't running.
  "mixer.switch": 45_000,
  "mixer.restart": 45_000,
  "mixer.repair": 45_000,
  "mixer.setSplit": 45_000,
  "mixer.setHeadphones": 15_000,
  "mixer.choices": 15_000,
  // D-41: the same work from a line of the pre-show check (45 seconds, SLOW_FIX_MS), and then the line is looked at again (8).
  "preshow.fix": 60_000,
  "assets.import": 4 * 60 * 60_000,
  "animationPackages.apply": 8 * 60 * 60_000,
  // A command pack's pictures, videos and sounds are re-saved as they come in, as a shared animation's are.
  "commandPacks.apply": 8 * 60 * 60_000,
  // The same for a game's; before that its file is read and every widget's HTML in its theme checked.
  "gameLayouts.inspect": 2 * 60_000,
  "gameLayouts.import": 8 * 60 * 60_000,
  // HTML that showed nothing for an alert is looked at first, for a minute at most (Core widget-looks/not-shown.ts, LOOK_OVER_MS).
  "widgetLooks.tryAgain": 75_000,
  // Twitch's rate limit may hold a request for up to 15 seconds; a chatters list takes several pages.
  "chat.moderate": 45_000,
  "chat.getChatters": 45_000,
  "chat.getUser": 45_000,
  // S-55 (decision record 64): Twitch's list of mods comes in pages of 100, up to 500; switching the mod view on or off,
  // or retrying, waits for the relay.
  "modView.readMods": 45_000,
  "modView.setOn": 45_000,
  "modView.retry": 45_000,
  // Twitch's rate limit again; replacing a pin is two requests.
  "automod.answer": 45_000,
  "chat.pin": 45_000,
  "chat.unpin": 45_000,
  // Reading Firebot's viewers and a big Setup file, then bringing hundreds of rules in. From V1 (decision
  // record 59) apply also copies 20 videos into the media library and makes layouts in OBS; taking it
  // out removes them again; place and hideV1 go through every scene in OBS.
  "settingsImport.read": 3 * 60_000,
  "settingsImport.apply": 20 * 60_000,
  "settingsImport.undo": 10 * 60_000,
  "settingsImport.findV1": 60_000,
  "settingsImport.places": 2 * 60_000,
  "settingsImport.place": 10 * 60_000,
  "settingsImport.hideV1": 2 * 60_000,
  "settingsImport.undoPreview": 60_000,
  // D-34 and D-35: Twitch's rate limit again; a picture is fetched from Twitch's picture server first.
  "shield.set": 45_000,
  "chat.getSharedPicture": 45_000,
  // Twitch's badge or cheermote list may be read first, and a picture waits its turn behind others.
  "chat.getPicture": 45_000,
  // S-40, S-41: a change is read back from Twitch, and moving a weekly stream is several requests.
  "schedule.refresh": 45_000,
  "schedule.week": 45_000,
  "schedule.add": 90_000,
  "schedule.change": 3 * 60_000,
  "schedule.cancel": 90_000,
  "schedule.remove": 90_000,
  "schedule.setHoliday": 90_000,
  "schedule.useDue": 45_000,
  "schedule.putBack": 2 * 60_000,
  // D-45, S-42: making a voice can take a while on a slow PC; OBS may be slow to switch scene.
  "warnings.hear": 45_000,
  "warnings.switchTo": 45_000,
  "warnings.adBack": 45_000,
  // D-46, S-43: Twitch (their category and clips) and OBS (a source in every scene) can each take a while.
  "raidWelcome.prepare": 45_000,
  "raidWelcome.checkSource": 45_000,
  "raidWelcome.addSource": 90_000,
  "raidWelcome.tryClip": 45_000,
  // S-45: Watch on Twitch asks Twitch whether the past stream is still there; Post to Discord waits for Discord.
  "recaps.watch": 45_000,
  "recaps.postToDiscord": 60_000,
  // S-47: Discord is asked about the address, then a test is posted.
  "discord.connect": 45_000,
  "discord.test": 45_000,
  // S-53, S-54: looking on the network and asking Signify's finder; Home Assistant is asked several things in turn.
  "hue.find": 45_000,
  "hue.refresh": 45_000,
  "homeAssistant.find": 45_000,
  "homeAssistant.check": 45_000,
  "homeAssistant.moveTo": 45_000,
  "homeAssistant.trust": 45_000,
  "homeAssistant.disconnect": 45_000,
  "homeAssistant.refresh": 45_000,
  "homeAssistant.actions": 45_000,
  // D-47: starting notes what to put back first; ending puts it back, goal bars and all.
  "rehearsal.start": 30_000,
  "rehearsal.end": 30_000,
  // S-34, S-36, D-40: Twitch's rate limit again; the list of blocked words takes several pages.
  "chatFilters.answer": 45_000,
  "chatFilters.setAutomod": 45_000,
  "blockedWords.list": 45_000,
  "blockedWords.add": 45_000,
  "blockedWords.remove": 45_000,
  // Twitch's rate limit again, for the poll and prediction card (D-32, D-33).
  "polls.start": 45_000,
  "polls.end": 45_000,
  "predictions.start": 45_000,
  "predictions.lock": 45_000,
  "predictions.payOut": 45_000,
  "predictions.cancel": 45_000,
  // D-14: Twitch's rate limit again.
  "ads.start": 45_000,
  "ads.snooze": 45_000,
  // D-11 to D-13: several Twitch requests in a row (similar streams read up to five pages), each may wait for the rate limit.
  "raids.suggestions": 90_000,
  "raids.search": 45_000,
  "raids.start": 45_000,
  "raids.cancel": 45_000,
  "raids.preview": 45_000,
  // Read aloud: the first reading starts the speech engine (a few seconds), and a long line is made a piece at a time.
  "readAloud.say": 90_000,
  "readAloud.lookAgain": 30_000,
  "readAloud.voiceMake": 90_000,
  // Decision record 63: a web request gives up after at most 60 seconds; a program is waited for up to 300.
  "rules.testStep": 6 * 60_000,
  // DonorDrive allows one question every 15 seconds, and finding a page can take three. Tiltify is asked about the campaign first.
  "donations.donorDriveConnect": 2 * 60_000,
  "donations.tiltifyCampaign": 45_000,
  // Decision 65: the gateway is connected to, welcomes, and answers the subscribe; each step may take up to 15 seconds.
  "donations.streamElementsConnect": 60_000,
  // Decision record 65: disconnecting Patreon or Fourthwall first renews the sign-in through the relay (up to 25 seconds), then removes the webhook.
  "donations.disconnect": 60_000,
  // Decision record 67: Stop waits for the run to remove its own .partial; choosing, unlocking and previewing a backup
  // read the whole file (a locked one through scrypt); a restore first takes a whole backup of what is here.
  "backups.stop": 2 * 60_000,
  // S-02: switching profile stops a backup under way and cancels a giveaway first, then backs up the set-up.
  "profiles.use": 2 * 60_000,
  "backups.inspect": 10 * 60_000,
  "backups.unlock": 10 * 60_000,
  "backups.preview": 10 * 60_000,
  "backups.restore": 30 * 60_000,
  "backups.undoRestore": 30 * 60_000,
};

/** Topics a page may subscribe to. Not listed: app.stopping and app.quitAsked (the main process acts on them). */
export const BRIDGE_TOPICS = [
  "settings.changed",
  "diagnostics.health",
  "twitch.auth",
  "twitch.connection",
  "obs.state",
  "obs.sources",
  "obs.recording",
  "chat.state",
  "chat.log",
  "chat.settings",
  // D-30: the message ShowSteward pinned, and the chat highlight on stream.
  "chat.pinned",
  // D-09: somebody was timed out or banned while their card is open.
  "chat.userChanged",
  "chatHighlight.state",
  "overlayLayouts.state",
  "gameLayouts.state",
  "layoutDemo.state",
  "widgetLooks.state",
  "widgetLooks.preview",
  "alertLooks.state",
  // D-34 and D-35: shield mode, and shared chat with "Show other channels".
  "shield.state",
  "panic.state",
  "shows.state",
  "preshow.state",
  "preshow.level",
  "schedule.state",
  "warnings.state",
  "warnings.voice",
  "raidWelcome.state",
  "wheels.state",
  "recaps.state",
  "regulars.state",
  // Decision record 60: viewer points and games.
  "points.state",
  "games.state",
  // Decision 68: giveaways (S-62, S-63, D-55 to D-57).
  "giveaways.state",
  "discord.state",
  "hue.state",
  "homeAssistant.state",
  "rehearsal.state",
  "chatFilters.state",
  "chat.shared",
  "queues.state",
  "alertAudio.state",
  "counters.state",
  "quotes.state",
  // Decision record 66: the marks beside chat messages that named a sound (D-05, D-54).
  "sounds.marks",
  // Decision record 66: Sounds in the Studio (S-56 to S-59).
  "sounds.state",
  // Decision record 64: the mod view (S-55, D-49 to D-53).
  "modView.state",
  "assets.imports",
  // S-A14 "Add to library" while it re-saves the files inside.
  "animationPackages.importing",
  // S-26: assistants, the endpoint and the activity list (no keys).
  "assistants.state",
  // S-O37: the suggested HTML that waits for the streamer's answer.
  "lookSuggestions.state",
  // Your own animations or sets changed (any window, an AI assistant, an import): open windows load them again.
  "animations.changed",
  "themeAlerts.changed",
  // Channel point rewards or their waiting redemptions changed: open windows load them again.
  "rewards.changed",
  // D-21 test mode, whether the channel is live, and X-08's notices (already routed by the preferences).
  "testMode.state",
  "stream.live",
  "notifications.notice",
  // D-01, D-03, D-14: viewers, followers, subs, the category and the ad schedule.
  "streamStats.state",
  // D-11 to D-13: the raid in progress, favourites and raids sent.
  "raids.state",
  // Decision record 38: the built-in commands and Twitch's creator goals after every change.
  "builtinCommands.state",
  "twitchGoals.state",
  // D-32 and D-33: the poll and prediction running now (decision record 40).
  "polls.state",
  // Read aloud (S-31, X-18, X-19): voices, settings, the reading now and skipped readings.
  "readAloud.state",
  // D-19: the Activity list, then each entry added.
  "activity.log",
  // S-20 and S-28: hotkeys after every change.
  "hotkeys.state",
  // S-21: the web deck's listener, devices and pairing; S-22, S-27 and S-28: the deck layouts.
  "remote.state",
  "deck.state",
  "music.state",
  "music.queue",
  "music.playlists",
  "music.settings",
  "music.routing",
  "music.sources",
  "music.libraryChanged",
  // Decision 81. The levels come about 12 times a second, and only while a page that shows them follows them.
  "mixer.state",
  "mixer.levels",
  "plex.state",
  "setup.state",
  "features.state",
  "obs.serverSwitch",
  "donations.state",
  "otherApps.state",
  "webPlayer.state",
  // Decision record 67. Not listed: backups.restartAsked (the window process restarts the Core).
  "backups.state",
  "backups.afterRestore",
  "profiles.state",
] as const satisfies readonly TopicName<AppContract>[];

export type BridgeMethod = (typeof BRIDGE_METHODS)[number];
export type BridgeTopic = (typeof BRIDGE_TOPICS)[number];

/** The connection from the window process to the Core. "connecting" also means "lost; reconnecting". */
export type ConnectionState = "connecting" | "connected" | "incompatible" | "closed";

/**
 * Updating (task 1.11). The updater lives in the window process, not the Core (it needs
 * Electron), so pages reach it through these extra channels rather than the app contract.
 * The channel and automatic checks are Core settings (area "updates", via settings.get/set).
 */
export type UpdateChannel = "stable" | "beta";

/** Why updating is switched off in this copy. */
export type UpdatesOffReason =
  /** Run from source (pnpm dev): there is nothing installed to update. */
  | "development"
  /** This build was made without an update feed (UPDATE_FEED_URL in electron-builder.config.mjs). */
  | "no-feed"
  /** A Mac build without a Developer ID signature: macOS will not let it replace itself. */
  | "unsigned-mac"
  /** SHOWSTEWARD_UPDATE_URL is not a usable address. */
  | "bad-feed";

export type UpdateState =
  | { kind: "off"; reason: UpdatesOffReason }
  /** Not checked yet in this window's life. */
  | { kind: "idle" }
  | { kind: "checking" }
  /** checkedAt: milliseconds since the Unix epoch. */
  | { kind: "up-to-date"; checkedAt: number }
  /** A newer version is out, and this copy doesn't install it (UpdateSnapshot.tellsOnly). */
  | { kind: "out"; version: string }
  /** percent: 0 to 100. */
  | { kind: "downloading"; version: string; percent: number }
  /** X-09 Pause: the download stopped at `percent` until resumed. */
  | { kind: "paused"; version: string; percent: number }
  /** Downloaded and checked; installs when the user restarts ShowSteward, or when they quit it if they chose that. */
  | { kind: "ready"; version: string }
  /** Stopping the background service, then handing over to the installer. */
  | { kind: "installing"; version: string }
  /** verify: the download isn't signed by us, or isn't the version promised. */
  | { kind: "error"; during: "check" | "download" | "verify" | "install"; at: number };

export interface UpdateSnapshot {
  /** This copy's version. */
  current: string;
  channel: UpdateChannel;
  state: UpdateState;
  /** X-09: the channel is live, so ShowSteward will not restart to update until it is not. */
  live: boolean;
  /** X-09 "When I next quit" was chosen for the ready update. */
  deferred: boolean;
  /** An unsigned Windows copy: it can't tell whether an update is genuine, so it says one is out and installs nothing. */
  tellsOnly?: boolean;
}

/** What a page may ask the updater to do: check, restart and install, pause or resume a download, or install when ShowSteward next quits. */
export const UPDATE_ACTIONS = ["check", "install", "pause", "resume", "later"] as const;
export type UpdateAction = (typeof UPDATE_ACTIONS)[number];

/**
 * The Dashboard and the Studio (architecture section 1); the extra windows are asked for by their own id (openExtra). Like the updater, opening a window is the window
 * process's job, so it has channels of its own rather than contract methods.
 */
export const WINDOW_TARGETS = ["dashboard", "studio"] as const;
export type WindowTarget = (typeof WINDOW_TARGETS)[number];

/**
 * A page's route: its location hash, "#overlay-themes/animations" or "#alerts/alert-cheer". Lower-case words only, and
 * escapes such as %2F, so a music folder's page ("#music/folders/local%2F…") can be opened from Activity.
 */
export const WINDOW_ROUTE = /^#[a-z0-9](?:[a-z0-9/_-]|%[0-9A-F]{2}){0,95}$/;

/**
 * Choosing files to add to the media library (S-A04, S-10 "Choose a file…"). Like opening a
 * window, the file dialog is the window process's job. A page never names a file itself:
 * `assets.import` is refused for any path this window was not given by the file dialog or by a
 * file dropped on it (see file-grants.ts).
 *
 *   media   everything the media library takes (and "All files", so a refusal can say why)
 *   image   pictures and moving pictures
 *   video   videos
 *   sound   sounds
 *   font    font files ("Add a font…")
 *   firebot-setup   a Firebot Setup file (W-20 "Choose file…"; read by settingsImport.read, not added to the library)
 *   firebot-quotes  Firebot's quotes export, a CSV file (W-20)
 *   v1-config       Intermission V1's settings file, when it is not where V1 keeps it (W-21 "Use a different file")
 *   v1-folder       a folder: V1's own, with its command videos (W-21 "Choose V1's folder"; read by settingsImport.findV1 and read)
 *   theme           a ShowSteward theme file or theme page (S-O09 "Import a theme…")
 *   look            a widget's HTML in a file of its own (S-O38; read by widgetLooks.inspectFile and importFile)
 *   game            a game's layouts and theme (S-O83 "Import a game…"; read by gameLayouts.inspect and import)
 *   heard-program   a program the mixer is to hear (S-64 "Browse for a program…"): only its file's name is used, and it is never run
 */
export const FILE_PICK_KINDS = [
  "media",
  "image",
  "video",
  "sound",
  "font",
  "firebot-setup",
  "firebot-quotes",
  "v1-config",
  "v1-folder",
  "theme",
  "look",
  "game",
  // Decision record 63 (S-17-run): the program a step runs, and the folder it starts in.
  "program",
  "program-folder",
  // Decision 81 (S-64).
  "heard-program",
] as const;
export type FilePickKind = (typeof FILE_PICK_KINDS)[number];
/** The kinds that add to the media library (the rest are read by the settings importer). */
export type MediaPickKind = Exclude<
  FilePickKind,
  "firebot-setup" | "firebot-quotes" | "v1-config" | "v1-folder" | "theme" | "look" | "game" | "program" | "program-folder" | "heard-program"
>;

/** A file the streamer chose: its full path (for `assets.import`), its own name and, if known, its size in bytes. */
export interface PickedFile {
  readonly path: string;
  readonly name: string;
  readonly bytes?: number | null;
  /** When it last changed (W-20's "Made today at 19:02"), if known. */
  readonly modifiedAt?: number | null;
}

/** The Electron IPC channels between preload and main. Fixed names; pages cannot pick a channel. */
export const BRIDGE_CHANNELS = {
  request: "showsteward:request",
  subscribe: "showsteward:subscribe",
  unsubscribe: "showsteward:unsubscribe",
  event: "showsteward:event",
  connection: "showsteward:connection",
  connectionChanged: "showsteward:connection-changed",
  updates: "showsteward:updates",
  updatesAction: "showsteward:updates-action",
  updatesChanged: "showsteward:updates-changed",
  windowsOpen: "showsteward:windows-open",
  windowsRoute: "showsteward:windows-route",
  windowsCompact: "showsteward:windows-compact",
  windowsSetCompact: "showsteward:windows-set-compact",
  windowsCompactChanged: "showsteward:windows-compact-changed",
  windowsOpenExtra: "showsteward:windows-open-extra",
  windowsExtras: "showsteward:windows-extras",
  windowsExtrasChanged: "showsteward:windows-extras-changed",
  windowsSettle: "showsteward:windows-settle",
  windowsSettled: "showsteward:windows-settled",
  windowsTextSize: "showsteward:windows-text-size",
  filesPick: "showsteward:files-pick",
  filesDropped: "showsteward:files-dropped",
} as const;
export type BridgeChannel = (typeof BRIDGE_CHANNELS)[keyof typeof BRIDGE_CHANNELS];

/**
 * What a page says when ShowSteward is about to stop and asks about unsaved work: it is there; it is
 * asking the streamer; nothing is unsaved any more; the streamer keeps editing.
 */
export type SettleAnswer = "here" | "asking" | "settled" | "kept";

/** How main answers a request (errors as data: Electron would otherwise mangle the message). */
export type BridgeResponse = { ok: true; result: unknown } | { ok: false; error: { code: string; message: string } };

/** An error from `request`, with the Core's (or the bridge's) error code. */
export interface BridgeError extends Error {
  code: string;
}

export interface ShowStewardBridge {
  request<M extends BridgeMethod>(method: M, params: MethodParamsInput<AppContract, M>): Promise<MethodResult<AppContract, M>>;
  /** Returns an unsubscribe function. A topic's current state (where it has one) arrives first. */
  subscribe<T extends BridgeTopic>(topic: T, listener: (payload: TopicPayload<AppContract, T>) => void): () => void;
  connectionState(): Promise<ConnectionState>;
  /** Returns an unsubscribe function. */
  onConnectionChange(listener: (state: ConnectionState) => void): () => void;
  readonly updates: {
    snapshot(): Promise<UpdateSnapshot>;
    /** Resolves once the window process has taken the request (not when the check or install ends). */
    run(action: UpdateAction): Promise<void>;
    /** Returns an unsubscribe function. */
    onChange(listener: (snapshot: UpdateSnapshot) => void): () => void;
  };
  readonly windows: {
    /**
     * Shows one of the app's windows, opening it if it is closed, at `route` if given (a WINDOW_ROUTE).
     * Resolves once the window process has taken the request.
     */
    open(target: WindowTarget, route?: string): Promise<void>;
    /** The window process asks this page to show a route (its window was opened again at one). Returns an unsubscribe function. */
    onRoute(listener: (route: string) => void): () => void;
    /**
     * D-03: whether this window is the dashboard's compact strip (small, always on top). Always
     * false in the Studio.
     */
    compact(): Promise<boolean>;
    /**
     * D-03: turns the dashboard into the compact strip (true) or back into the full window (false).
     * Only the dashboard may ask. Resolves once the window has changed.
     */
    setCompact(on: boolean): Promise<void>;
    /** D-03: the window went into or out of compact mode (from this page or elsewhere). Returns an unsubscribe function. */
    onCompactChange(listener: (on: boolean) => void): () => void;
    /**
     * D-60: opens one of the streamer's extra windows (its id in the `dashboard-layout` area, saved before this is
     * asked), or brings it to the front; `editing`: it opens ready to be named and given panels. Only the dashboard may
     * ask, and an id that is not one of the windows is refused.
     */
    openExtra(id: string, editing?: boolean): Promise<void>;
    /** D-60: the ids of the extra windows that are open now; none for any page but the dashboard. */
    extras(): Promise<readonly string[]>;
    /** D-60: an extra window opened or closed. Only the dashboard hears it. Returns an unsubscribe function. */
    onExtrasChange(listener: (open: readonly string[]) => void): () => void;
    /**
     * ShowSteward is about to restart or quit: the page settles its unsaved work, and answers false when the
     * streamer keeps editing. It calls `asking` when it puts a question, so that its window comes forward.
     * One listener per page. Returns an unsubscribe function.
     */
    onSettle(listener: (asking: () => void) => Promise<boolean>): () => void;
    /**
     * S-19 Text size: draws this window at `percent` of its usual size (Chromium's zoom, as Ctrl and + would), or,
     * with "auto", at the size for its width, now and as it is made wider or narrower (window/text-size.ts). A value
     * outside 50 to 300 is ignored.
     */
    setTextSize(percent: TextPercent): void;
  };
  readonly files: {
    /**
     * Opens the system's file dialog over this window (several files may be chosen). Resolves with
     * what the streamer chose, or [] if they cancelled. Only one dialog at a time per window.
     */
    pick(kind: FilePickKind): Promise<PickedFile[]>;
    /**
     * Files dropped on the page (from a drop event's dataTransfer.files). Resolves with the ones
     * that are files on this computer; anything else (a picture dragged from a web page) is left out.
     */
    dropped(files: readonly File[]): Promise<PickedFile[]>;
  };
  /** Animation packages: the window process's open and save dialogs (bridge/packages-api.ts). */
  readonly packages: PackagesBridge;
  /** Exporting a theme of the streamer's own, and making one by hand: the window process picks the file (bridge/themes-api.ts). */
  readonly themes: ThemesBridge;
  /** S-O75: pictures of widgets with HTML of their own, painted by the overlay's own page (bridge/look-preview-api.ts). */
  readonly lookPreview: LookPreviewBridge;
  /** S-O38: saving a widget's HTML as a file of its own (bridge/looks-api.ts). */
  readonly looks: LooksBridge;
  /** S-O82: saving a game as a file (bridge/game-files-api.ts). */
  readonly gameFiles: GameFilesBridge;
  /** Music folders, missing files and playlist files: the window process's dialogs (bridge/music-api.ts). */
  readonly music: MusicBridge;
  /** S-M17: the web player's panel over this page (bridge/web-player-api.ts). */
  readonly webPlayer: WebPlayerBridge;
  /** The Studio's App pages: dialogs, folders, links, notices and the login item (bridge/app-pages-api.ts). */
  readonly appPages: AppPagesBridge;
  /** MV-18: the windows the streamer mods other channels in (bridge/modview-windows-api.ts). */
  readonly modViewWindows: ModViewWindowsBridge;
}
