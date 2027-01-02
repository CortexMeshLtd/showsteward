/**
 * The composition root: creates every Core module from its ports and wires them together.
 * Nothing runs until start(). Modules that belong together are made by a group in parts/ (lights, donations, music,
 * viewer games, remote control); this file makes what the groups share, and calls them in order. Something new goes in its
 * group, or a new one, with its settings area in areas.ts, its requests in the group's `handlers`, each state a window
 * follows once in `topics` (state-topics.ts), and what undoes it in `cleanups`. core-order.int.test.ts holds the order
 * everything starts and stops in.
 */
import { assembleFeatures } from "./parts/features.js";
import { assembleGameLayouts } from "./parts/game-layouts.js";
import { assembleThemeAlerts } from "./parts/theme-alerts.js";
import { assembleLayoutDemo } from "./parts/layout-demo.js";
import { assembleRemote } from "./parts/remote.js";
import { assembleViewerGames } from "./parts/viewer-games.js";
import { assembleCharities, assembleDonations } from "./parts/donations.js";
import { assembleAnimationHistory } from "./parts/animation-history.js";
import { assembleMixer } from "./parts/mixer.js";
import { assembleMusic, assembleMusicSound } from "./parts/music.js";
import { assembleLights } from "./parts/lights.js";
import { assembleWidgetLooks } from "./parts/widget-looks.js";
import type { Shared } from "./parts/shared.js";
import type { CoreDeps } from "./core-deps.js";
import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  ACTIVITY_LIMITS,
  ANIMATION_FEED_EVENTS,
  animationUsage,
  appContract,
  catalogueEntryFor,
  CATCH_UP_EVENT,
  combineEventCatalogues,
  eventCatalogue,
  giveawayCancelWords,
  obsEventCatalogue,
  overlayEventCatalogue,
  PROTOCOL_VERSION,
  panicIsOn,
  panicIsSetOff,
  READ_ALOUD_ACTION,
  RELAY_ONLINE,
  soundsWidgetOf,
  widgetPlaceWords,
  remoteActionCallSchema,
  OVERLAY_WIDGET_EVENTS,
  OVERLAY_WIDGET_SOURCE,
  type AnimationDocument,
  type AnimationLane,
  type AppContract,
  type AppMethodHandlers,
  MUSIC_FILES_MOUNT,
  OVERLAY_CHAT_PICTURES_MOUNT,
  MUSIC_PAGE_MOUNT,
  MUSIC_SOURCE_NAME,
  type HealthReport,
  layoutNumberOf,
  layoutOfScene,
  layoutOverlayName,
  LOOK_PREVIEW_OVERLAY,
  type OverlayLayoutsState,
  type OverlayThemeSettings,
  type PlayerState,
  type ObsSourceCheck,
  type StreamEvent,
  WINDOW_SETTINGS_AREAS,
} from "@showsteward/protocol";
import { createDiagnostics, type LogLevel } from "../diagnostics/index.js";
import { createDispatcher, createIpcServer, ipcEndpoint, ipcKeyFile, IpcMethodError, IpcServerError } from "../ipc/index.js";
import {
  createOverlayServer,
  createPageKey,
  musicFileStream,
  readPageBuild,
  type OverlayAddress,
  type OverlayMount,
  type OverlayServer,
} from "../overlay-server/index.js";
import { createEventSub, createNodeWebSocketConnect, DEFAULT_SUBSCRIPTIONS, onListening } from "../eventsub/index.js";
import { createHelixClient } from "../helix/index.js";
import { systemClock, systemSchedule, type Logger } from "../ports/index.js";
import { createSecretStore, watchSecrets } from "../secrets/index.js";
import { createWebAndPrograms, createWebAndProgramsHandlers } from "../web-and-programs/index.js";
import { STEP_PLACES } from "./step-places.js";
import { createNodeFileSystem, createSettings } from "../settings/index.js";
import { createTray, liveHeading, trayStatusFrom, type Tray } from "../tray/index.js";
import { createFetchHttpClient, createTwitchAuth, resolveTwitchClientId } from "../twitch-auth/index.js";
import { baseOf, GIFT_PICTURES_MOUNT, relayReady, donationsArea, withCharityGoals } from "../donations/index.js";
import { MUSIC_PLEX_MOUNT } from "../plex/index.js";
import {
  actionChildren,
  actionNamesIn,
  createActionRegistry,
  createEngine,
  createEventBus,
  createRuleStats,
  createRuleStore,
  commandTrigger,
  createSeenChatters,
  ENGINE_EVENTS,
  streamStartOf,
  type ActionNode,
  rulesArea,
} from "../engine/index.js";
import { createScheduler, schedulerArea } from "../scheduler/index.js";
import { createChat, createChatSendAction } from "../chat/index.js";
import { createChannelMemory, createTwitchEvents } from "../twitch-events/index.js";
import {
  ANIMATION_ACTION_NAME,
  createCountdowns,
  createOverlay,
  createSceneLayouts,
  DEFAULT_OVERLAY_SETTINGS,
  FORMER_OVERLAY_SETTINGS,
  everyLayout,
  overlayLayoutArea,
  overlayThemeArea,
  overlayScenesArea,
  createOverlayLatest,
  createOverlayScreensHandlers,
  createOverlayTheme,
  createOverlayLayoutHandlers,
  createEmoteWallAction,
  createWidgetShowAction,
  createOverlayEvents,
  createStreamTops,
  createStreamWidgetsHandlers,
  createOwnThemes,
  createOwnThemesHandlers,
  createSmallerPicture,
  defaultThemePageFile,
  findAnimation,
  OVERLAY_NAME,
  hiddenChatNames,
  SOUND_ACTION_NAME,
  withEmoteWallValues,
  withEventListValues,
  withLatestValues,
  withStreamTops,
  withTheme,
  type AnimationLookups,
} from "../overlay/index.js";
import { createCatchUp } from "../catch-up/index.js";
import { createActivity, createMusicSourceWatch } from "../activity/index.js";
import { counterVariables, createCounterPlacer, createCounters, createCounterShowAction, startCounterChat, withCounterValues } from "../counters/index.js";
import { countersView, createCountersHandlers } from "../counters-ipc/index.js";
// Decision record 63: the quote book (S-52).
import { createQuotes, createQuotesHandlers, QUOTE_WORD, quoteSettingsArea } from "../quotes/index.js";
import { createSounds, createSoundsHandlers, createSoundsPageClient } from "../sounds/index.js";
import { createModViewHandlers, createModViewLink, createModViewTwitch, createStandInTwitch } from "../modview/index.js";
import { createModDesk, createSwitchedOn } from "../modview/index.js";
import { createObsLauncher, createObs, createWsSocketFactory, losingFrames, obsLocationsFromEnv, type ObsState } from "../obs/index.js";
import {
  createObsRestores,
  createPretendObs,
  createRecordingControl,
  createReplays,
  type ReplayProbe,
  OBS_OFF_REASON,
  obsWindowState,
  registerObsActions,
  registerObsSourceActions,
  setStreaming,
  startObsEvents,
  startObsStateFeed,
} from "../obs-actions/index.js";
import { createRewardOrder, createRewards } from "../rewards/index.js";
import { registerTwitchActions } from "../twitch-actions/index.js";
import {
  createBuiltinCommands,
  createStreamInfo,
  createStreamInfoHandlers,
  createTwitchGoals,
  registerStreamInfoActions,
  withTwitchGoals,
} from "../stream-info/index.js";
import { appArea, coreAreasFor, overlayArea } from "./areas.js";
import {
  createObsControlHandlers,
  createObsHandlers,
  createObsSourceHandlers,
  createSettingsHandlers,
  createStatusHandlers,
  createTwitchConnectionHandlers,
  createTwitchHandlers,
} from "./handlers.js";
import { createFollowerCheck } from "./follower-check.js";
import { obsHealthWhileOnAir, settingsHealth, toHealthReport } from "./health.js";
import { createClosing, PUT_BACK_MS } from "./closing.js";
import { createSteps } from "./steps.js";
import { usualLimits } from "./test-limits.js";
import { followTopics, partTopic, snapshotsOf, stateTopic, type StateTopic } from "./state-topics.js";
import { createChatHandlers, createChatPanelFeed } from "../chat-ipc/index.js";
import { createModeration } from "../moderation/index.js";
import { createAutomod } from "../automod/index.js";
import { createBlockedTerms } from "../blocked-terms/index.js";
import { chatFiltersArea, createChatFilters, createChatFiltersHandlers, sitesIn } from "../chat-filters/index.js";
import { createHypeTrainBar, createPollActions, createPolls, createPollsHandlers } from "../polls/index.js";
import { createChatPins } from "../chat-pin/index.js";
import { createShieldMode } from "../shield-mode/index.js";
import { createPanic, heldBackByPanic, panicArea } from "../panic/index.js";
import { createPreshow, createPreshowHandlers } from "../preshow/index.js";
import { createShows, createShowsHandlers, registerShowActions, showsArea } from "../shows/index.js";
import { createScheduleHandlers, createTwitchSchedule } from "../schedule/index.js";
import { createRehearsal } from "../rehearsal/index.js";
import { createWarnings, createWarningsHandlers } from "../warnings/index.js";
import { firstPart } from "../shows/index.js";
import { clipSourceMemory, createClipSource, createRaidWelcome, createRaidWelcomeHandlers, registerRaidWelcomeAction } from "../raid-welcome/index.js";
import { alertsWaitOf, createWheels, createWheelsHandlers, followWheelRename, wheelsArea } from "../wheels/index.js";
import { createRecaps, createRecapsHandlers } from "../recaps/index.js";
import { withEndCredits } from "../overlay/index.js";
import { createRegulars, createRegularsHandlers, dropRoleFromRules, roleUsedBy } from "../regulars/index.js";
// Decision record 20, roadmap 3.7: building in OBS (S-05 "Made by ShowSteward", S-26).
import { createObsBuilder, createObsBuildHandlers } from "../obs-build/index.js";
import { POINTS_COMMANDS, GAME_WORDS } from "@showsteward/protocol";
// Decision 68: giveaways and the Coins raffle.
import { GIVEAWAY_MOD_WORD, OBS_RECORDING_ASK_MS, WARNING_PRETEND_MS, warningKey } from "@showsteward/protocol";
import { BUILT_IN_ANIMATIONS, instantOf, mondayOf, nextWeekly, wallTime, type ScheduleForm, type ScheduleStream } from "@showsteward/protocol";
import { builtInLibrary } from "@showsteward/player";
import { createDiscord, createDiscordHandlers, DISCORD_API, type ScheduleChange } from "../discord/index.js";

import { createRehearsalHandlers, createRehearsalKeeper, createRehearsalListing, createRehearsalRun, rehearsalHold } from "../rehearsal/index.js";
import { BACKUP_SIGN_INS, type BackupSignIn } from "@showsteward/protocol";
import { applyRestoreAtStart, createBackups, createBackupsHandlers, signedInNow, type ApplyResult } from "../backups/index.js";
import { overlayEventsArea, overlayLatestArea, streamTopsArea } from "../overlay/index.js";
import { twitchGoalsArea } from "../stream-info/index.js";
import { ruleWords } from "../commands/index.js";
import { createPictureFetcher, createSharedChat } from "../shared-chat/index.js";
import { CHAT_PICTURE_URL, createChatPictures, overlayChatPictureSource } from "../chat-pictures/index.js";
import { createChatHighlight } from "../chat-highlight/index.js";
import { createOnStream } from "../on-stream/index.js";
import {
  COMMAND_PLACEHOLDERS,
  COMMAND_REPLY_ACTION,
  channelVariables as channelVariablesOf,
  createCommands,
  createCommandWords,
  NEXT_MESSAGE_ACTION,
} from "../commands/index.js";
import { createCommandsHandlers } from "../commands-ipc/index.js";
import { createCommandPacks } from "../command-packs/index.js";
import { createObsSetup } from "../obs-setup/index.js";
import { createSettingsImporter, createSettingsImportHandlers } from "../settings-import/index.js";
import { createStreamStatus, streamStatusArea } from "../stream-status/index.js";
import { createStarterRules, showsAlert, starterRulesArea } from "../starter-rules/index.js";
import { builtInCatalogue, createAlerts } from "../alerts/index.js";
import { createAlertsHandlers } from "../alerts-ipc/index.js";
import { createAnimationLibrary } from "../animations/index.js";
import { createAnimationsHandlers, createAnimationTestHandler } from "../animations-ipc/index.js";
import { createAnimationPackages } from "../animation-packages/index.js";
import { createAnimationPackagesHandlers } from "../animation-packages-ipc/index.js";
import { createCommandPackFiles } from "../command-pack-files/index.js";
import { createAnimationUseHandlers, createChannelRewardsHandler, createRulesHandlers, createSeenChattersHandlers, rewardRuleFor } from "../rules-ipc/index.js";
import { createQueuesHandlers } from "../queues-ipc/index.js";
import { createAlertAudio, createAlertAudioHandlers } from "../alert-audio/index.js";
import {
  createLayoutSources,
  createObsSources,
  createPageWatch,
  createOverlayOnAirCheck,
  createSourceKeeper,
  createV1Sources,
  createViewSources,
  OVERLAY_ON_AIR_CHECK,
  OVERLAY_SOURCE_NAME,
  settingsSceneMemory,
  settingsSourceMemory,
  type MadeMemory,
  type ObsSources,
} from "../obs-sources/index.js";
import {
  createLocalEngines,
  createOverlayMuteWatch,
  createOwnVoiceStore,
  createReadAloud,
  createReadAloudHandlers,
  readAloudArea,
  type ReadAloudOverlay,
} from "../read-aloud/index.js";
import { BUILT_IN_ASSETS, createAssetStore, defaultBuiltInAssetsDir, overlayAssetUsage, ruleAssetUsage, showAssetUsage } from "../assets/index.js";
import { createAssetsHandlers } from "../assets-ipc/index.js";
import {
  createImportHandlers,
  createImportQueue,
  createConversionGate,
  createMediaConverter,
  createNodeProcessRunner,
  defaultFfmpegDir,
  detectContainer,
  ffmpegIn,
  mediaImportArea,
} from "../media-convert/index.js";
import { BACKGROUND_ARG, createGoLiveOpener, createQuitAsker, createWindowLauncher, createWindowsRegistry, START_AGAIN_AFTER_MS } from "./shell.js";
import { assistantLaunch, createAssistants, createDownload, createMicReader } from "../assistants/index.js";
import { createAppPagesHandlers } from "../app-pages/index.js";
import { createNotifications, createStartupReport, sampleChatLines } from "../notifications/index.js";
import { createTwitchManageHandlers } from "../twitch-manage/index.js";
import { createRaids, createRaidsHandlers } from "../raids/index.js";
import { createStreamStats } from "../stream-stats/index.js";
import { createAdBreaks } from "../ad-breaks/index.js";
import { type CallCore } from "../remote-actions/index.js";
import { createProfiles, profilesArea } from "../profiles/index.js";

/** The ready file's name in the data root. See CoreReadyFile. */
export const READY_FILE = "core.json";

/**
 * The same pid and endpoint while the Core starts, and only then: a window that gets no answer from one that
 * froze on the way can say so and knows which process to end (apps/desktop, core-launch/frozen-core.ts).
 */
export const STARTING_FILE = "core-starting.json";

/**
 * Written to `<dataRoot>/core.json` once the Core is serving, removed on a clean stop.
 * Only a hint for the shell (which pid, which endpoint, which overlay port). A crash leaves it
 * behind until the next Core starts, so never trust it alone: the IPC endpoint is the real single-instance lock. Connect to
 * `endpoint` (or check `pid` is alive) before believing it.
 */
export interface CoreReadyFile {
  pid: number;
  endpoint: string;
  /** ISO 8601. */
  startedAt: string;
  appVersion: string;
  protocolVersion: number;
  /** null when the overlay server could not start. */
  overlayPort: number | null;
}

export type { CoreDeps };

/** "already-running": another Core holds this data root. Nothing was opened; just exit. */
export type CoreStartResult = "started" | "already-running";

export interface Core {
  readonly endpoint: string;
  /** What a client of the endpoint proves itself with (../ipc/key.ts). */
  readonly keyFile: string;
  readonly logger: Logger;
  start(): Promise<CoreStartResult>;
  /** Where the overlay server listens, or null when it is not running. */
  overlayAddress(): OverlayAddress | null;
  /**
   * Saves everything, stops the overlay server, removes core.json and disconnects windows. Safe to
   * call more than once. `failed`: it stops because of an error, not because it was asked to; the
   * windows are not told to close, so the window process can start the Core again.
   */
  stop(options?: { failed?: boolean }): Promise<void>;
  /** An error nobody caught (an unhandled promise rejection): logged and shown in Diagnostics; the Core carries on. */
  strayError(err: unknown): void;
  /** The process ends now, though stop() hasn't finished (main.ts): starts the window process that starts ShowSteward again, if one was to be. */
  stopCutShort(): void;
}

/** What a rule says in chat: its own words, and a command's or a timed message's list of them. */
function chatTexts(node: ActionNode): string[] {
  if (node.type === "action" && ["chat.send", COMMAND_REPLY_ACTION, NEXT_MESSAGE_ACTION].includes(node.action))
    return Object.values(node.params ?? {})
      .flat()
      .filter((v) => typeof v === "string");
  return actionChildren(node).flatMap(chatTexts);
}

export function createCore(deps: CoreDeps): Core {
  const clock = deps.clock ?? systemClock;
  const limits = deps.limits ?? usualLimits;
  const endpoint = deps.endpoint ?? ipcEndpoint({ dataRoot: deps.dataRoot });
  const keyFile = ipcKeyFile(deps.dataRoot);
  const readyFile = path.join(deps.dataRoot, READY_FILE);
  const startingFile = path.join(deps.dataRoot, STARTING_FILE);
  /** A folder made for the stream: only what the user puts here for overlays. Never a broad user folder. */
  const mediaDir = path.join(deps.dataRoot, "media");
  const fs = createNodeFileSystem();
  const diagnostics = createDiagnostics({
    logDir: path.join(deps.dataRoot, "logs"),
    clock,
    app: deps.app,
    echo: deps.echoLogs ?? false,
  });
  const logger = diagnostics.logger;
  const areas = coreAreasFor(deps.app.version);
  const settings = createSettings({ root: path.join(deps.dataRoot, "settings"), clock, logger, areas, fs });
  // For the modules that need tokens (twitch, later integrations). Creating it touches nothing:
  // the keychain library loads on first use. Never exposed over IPC.
  const kept = watchSecrets(deps.secrets ?? createSecretStore({ service: deps.secretService ?? "ShowSteward", logger }), { now: () => clock.now().getTime() });
  const secrets = kept.store;
  const http = deps.http ?? createFetchHttpClient();
  const twitch = createTwitchAuth({
    clientId: deps.twitchClientId === undefined ? resolveTwitchClientId({}) : deps.twitchClientId,
    secrets,
    settings,
    http,
    clock,
    logger,
    registerSecret: (value) => diagnostics.registerSecret(value),
  });
  // Live events from Twitch (task 2.2). Runs only while the channel account is signed in. Events
  // stay in the Core: nothing here reaches the overlay server.
  // While rehearsing (D-47), nothing is written to Twitch: the switch is made further down, and only asked once a request is made.
  const helix = createHelixClient({
    tokens: twitch,
    http,
    clock,
    logger,
    holdWrite: rehearsalHold({ active: () => rehearsal.active(), notSent: (what) => rehearsal.notSent(what) }),
  });
  const eventSub = createEventSub({ auth: twitch, helix, connect: deps.connectWebSocket ?? createNodeWebSocketConnect(), clock, logger });
  // The subscriptions every channel needs, whatever is switched on. Other modules declare what only they need themselves.
  for (const declaration of DEFAULT_SUBSCRIPTIONS) eventSub.declare(declaration);

  let phase: "idle" | "starting" | "running" | "stopping" | "stopped" = "idle";
  let settingsOpen = false;
  /** The settings are open and are the right profile's: windows may be told states. */
  let statesReady = false;
  let settingsWereRead = (): void => undefined;
  const settingsRead = new Promise<void>((resolve) => (settingsWereRead = resolve));
  let startedAt: Date | null = null;
  let starting: Promise<CoreStartResult> | null = null;
  let stopping: Promise<void> | null = null;
  let healthTimer: ReturnType<typeof setInterval> | null = null;
  let lastHealth = "";
  /** Created in start(), because its port comes from settings. */
  let overlay: OverlayServer | null = null;
  let overlayError: string | null = null;
  // A cleanup may return a promise: stopping waits for it.
  const cleanups: (() => unknown)[] = [];
  const windows = createWindowsRegistry({ logger });
  const windowLauncher = createWindowLauncher({
    command: deps.windowCommand,
    logger,
    clock,
    ...(deps.launchWindowForTests ? { launch: deps.launchWindowForTests } : {}),
  });
  /** Once this Core has stopped, a window process is started, which starts it again. */
  let startAgainAfterStop = false;
  const requestQuit = (): void => {
    if (deps.onQuitRequested) deps.onQuitRequested();
    else void stopCore();
  };
  // Nothing open is left with unsaved work thrown away: the windows ask first.
  const quitAsker = createQuitAsker({
    windowOpen: () => {
      const open = windows.current();
      return open.dashboard || open.studio;
    },
    tell: () => server.publish("app.quitAsked", {}),
    quit: requestQuit,
    // Decision 67: a backup being made, or due, is asked about with no window open too.
    backupToAsk: () => backups.running() || backups.state().due,
    windowProcess: () => windows.running(),
    startAsker: () => windowLauncher.open("quit-backup"),
  });
  const tray: Tray | null = deps.trayHelper
    ? createTray({
        // With every window closed, the helper is who notices that this program has frozen, and starts the window program.
        helper: deps.windowCommand
          ? { ...deps.trayHelper, args: [...(deps.trayHelper.args ?? []), "watch", deps.windowCommand.command, ...deps.windowCommand.args, BACKGROUND_ARG] }
          : deps.trayHelper,
        logger,
        onOpen: () => windowLauncher.open(),
        onQuit: quitAsker.ask,
        onSessionEnding: () => saveNow(),
        // D-26: "Open Studio", "Compact mode" (D-03's strip), and "Pause alerts" / "Resume alerts" (the Alerts lane, as D-20's Pause).
        onStudio: () => windowLauncher.open("studio"),
        onCompact: () => windowLauncher.open("compact"),
        onPanic: (on) => void (on ? panic.press("tray") : panic.undo("tray")),
        onPauseAlerts: (paused) => (paused ? scheduler.pause("alerts") : scheduler.resume("alerts")),
        onPauseMusic: (paused) => {
          if (paused) music.pause();
          else music.play().catch((err: unknown) => logger.warn("Music could not be played from the tray", { error: err }));
        },
        spawn: deps.spawnTrayHelper,
        clock,
      })
    : null;
  // D-21 test mode: every rule runs as a test while it is on. Off each time the Core starts.
  let testModeOn = false;

  const steps = createSteps({ logger, clock, registerHealth: (name, check) => diagnostics.registerHealth(name, check), heard: deps.wiringForTests });
  // The rule engine (tasks 5.1 to 5.3): events in, rules matched, actions run. Twitch events reach
  // it with task 2.3. Modules add their event types to the catalogue and their actions to the
  // registry: OBS's are added below.
  const catalogue = combineEventCatalogues(eventCatalogue, obsEventCatalogue, overlayEventCatalogue);
  const bus = createEventBus({ clock, logger, catalogue });
  const actions = createActionRegistry();
  const shared: Shared = {
    deps,
    settings,
    secrets,
    clock,
    logger,
    diagnostics,
    bus,
    actions,
    steps,
    cleanups,
    publish: (topic, payload) => server.publish(topic, payload),
  };
  diagnostics.registerHealth(
    "settings",
    settingsHealth(
      settings,
      () => settingsOpen,
      () => [...animationLibrary.problems(), ...themeAlerts.problems(), ...activity.problems(), ...assistants.problems()],
    ),
  );
  diagnostics.registerHealth("kept sign-ins", () => kept.health());
  diagnostics.registerHealth("overlay", () => {
    if (overlay) return overlay.health();
    if (overlayError) return { state: "failed", reason: overlayError };
    return { state: "degraded", reason: "The overlay server is starting." };
  });
  if (tray) diagnostics.registerHealth("tray", () => tray.health());
  diagnostics.registerHealth("twitch", () => twitch.health());
  diagnostics.registerHealth("live events", () => eventSub.health());
  const musicParts = assembleMusic(shared, {
    tray,
    serving: () => phase === "starting" || phase === "running",
    rules: () => rules,
    cardNotOnStream: () => overlayLayout.notOnStream("now-playing"),
    playlists: async () => (await callCore("music.getPlaylists", {})).playlists,
  });
  const { music, musicLibrary, musicPlayback, musicFolders, musicArtwork, musicActions, nowPlaying, plex, songOnStream } = musicParts;
  // D-47 (decision record 58): while it is true, nothing goes to Twitch or Discord and nothing is kept.
  const rehearsal = createRehearsal();
  // What a rehearsal asks OBS for, so what OBS then says happened carries its mark (D-47).
  const pretendObs = createPretendObs(clock);
  // Decision 90: the scenes the layout editor's demo goes to, which no rule hears of.
  const demoScenes = createPretendObs(clock);
  const charities = assembleCharities(shared, { twitch, eventSub, helix });
  const { charityCampaigns, donationCurrency } = charities;
  const rules = createRuleStore({ settings, clock, logger });
  // The dashboard's Activity list (D-19): what happened, in words, newest first, kept in
  // <data>/activity.json. Fed below by the bus, the engine, Read aloud, recording and the built-in
  // chat commands.
  const activity = createActivity({
    dataRoot: deps.dataRoot,
    fs,
    clock,
    logger,
    ruleName: (id) => rules.list().find((r) => r.id === id)?.name ?? null,
    commandName: (id) => {
      const rule = rules.list().find((r) => r.id === id);
      const command = rule ? commandTrigger(rule) : undefined;
      return command ? `!${command.name}` : null;
    },
    actionLabel: (name) => actions.list().find((a) => a.name === name)?.label ?? null,
    rehearsing: () => rehearsal.active(),
  });
  // The media library (roadmap 7.2): the streamer's own pictures, videos and sounds in <data>/media/assets,
  // and the built-in ones. A file an alert or rule uses cannot be removed. Served at /assets/<id>.
  // Files OBS cannot play well (MOV, GIF, 4K video, FLAC...) are converted on import by the bundled
  // LGPL FFmpeg; without it they are refused with the reason, as before.
  const programs = deps.converterForTests ?? { paths: ffmpegIn(deps.ffmpegDir ?? defaultFfmpegDir()), run: createNodeProcessRunner() };
  const converter = createMediaConverter({ ...programs, clock, logger });
  diagnostics.registerHealth("media conversion", () => {
    const status = converter.status();
    return status.available ? { state: "ok" } : { state: "degraded", reason: status.reason ?? "" };
  });
  // One conversion at a time, and videos wait while live when asked, whoever adds the file.
  const conversions = createConversionGate({ converter, waitWhileLive: () => settings.get(mediaImportArea).waitWhileLive, logger });
  const assets = createAssetStore({
    settings,
    mediaDir,
    builtInDir: deps.builtInAssetsDir ?? defaultBuiltInAssetsDir(),
    usage: [ruleAssetUsage(() => rules.list()), showAssetUsage(() => settings.get(showsArea).shows)],
    converter: conversions,
    clock,
    logger,
  });
  // S-A04: files are added as jobs, one at a time, with progress and cancel; video conversions wait while live when asked.
  const imports = createImportQueue({
    store: assets,
    converterStatus: () => converter.status(),
    waitWhileLive: () => settings.get(mediaImportArea).waitWhileLive,
    clock,
    logger,
  });
  // How often each rule ran (S-13, S-16, S-17). Test runs are not counted.
  const ruleStats = createRuleStats({ settings, ruleIds: () => rules.list().map((r) => r.id), clock, logger });
  const broadcasterId = (): string | null => {
    const b = twitch.state().broadcaster;
    return b.status === "signed-in" ? (b.account?.userId ?? null) : null;
  };
  // "First time in your chat" (S-17): the Twitch ids of everyone ShowSteward has seen chat in the
  // channel. The streamer, their bot account and well-known chat bots never count.
  const seenChatters = createSeenChatters({
    settings,
    logger,
    channel: broadcasterId,
    lastStream: () => settings.get(streamStatusArea).last,
    botAccount: () => {
      const bot = twitch.state().bot;
      return bot.status === "signed-in" ? (bot.account?.userId ?? null) : null;
    },
  });
  // The scheduler (S-18 Queues): each on-stream action waits its turn in a lane (alerts, full-screen
  // effects, sounds, chat messages), not the whole rule. It starts with S-18's recommended settings;
  // the saved ones are applied once settings are open.
  const scheduler = createScheduler({
    clock,
    logger,
    // Decision 66: a sound's play has no rule; Replay puts the sound back in the queue.
    rerun: (ruleId, event, options) =>
      ruleId.startsWith("sound-") ? sounds.replay(ruleId, event, { tag: options.test && options.replay !== true }) : engine.runRule(ruleId, event, options),
    rehearsing: () => rehearsal.active(),
    duckForAlerts: () => music.state().settings.duck,
    startsWaiting: () => engine.startsWaiting(),
  });
  diagnostics.registerHealth("alert queue", () => scheduler.health());
  // Sending chat messages, from the streamer's account or the bot account (decision record 27).
  const chat = createChat({ auth: twitch, helix, bus, clock, logger, rehearsal, coverAutomatic: (text) => chatFilters.cover.reply(text) });
  // A test run's chat line goes to the chat log as a test entry (Activity), never to Twitch.
  const onTestMessage = (message: { parts: readonly string[]; from: "broadcaster" | "bot" | null }): void => {
    chat.showTest(message.parts, message.from);
    // S-12 "Reply shown in Activity", S-17 "posts the chat line to Activity only".
    activity.noteTestReply(message.parts.join(" "));
  };
  actions.register(createChatSendAction(chat, { onTestMessage, requestPlay: scheduler.request }));
  // A reply no rule sends (a counter's "!deaths", the built-in !title): its turn in Chat messages, like every other automatic one.
  // `typed`: the line as the streamer wrote it, before the details went in (ChatSendRequest).
  // `rehearsing`: whether what asked for it was pretend (D-47). Whoever asks says so: a rehearsal running now makes nothing pretend (lesson 138).
  const replyInChat = async (
    from: { id: string; name: string },
    text: string,
    replyTo: string | null,
    typed: string | undefined,
    rehearsing: boolean,
  ): Promise<void> => {
    const answer = await scheduler.request({
      lane: "chat",
      rule: { ...from, kind: "command" },
      event: { id: randomUUID(), type: ENGINE_EVENTS.chatCommand, timestamp: clock.now().getTime(), source: "showsteward", payload: {} },
      runId: randomUUID(),
      test: false,
      ...(rehearsing ? { rehearsal: true } : {}),
      label: `${from.name} · chat`,
      // No rule sent it, so there is none to run again (lesson 147).
      noReplay: "A reply in chat can't be sent again from here.",
    });
    try {
      // Said either way: a real viewer's reply isn't pretend because a rehearsal has started since.
      const sent = answer.ok ? await chat.send({ text, kind: "automatic", typed: typed ?? "", replyTo, rehearsal: rehearsing }) : answer;
      if (!sent.ok) logger.info("a chat reply was not sent", { from: from.id, reason: sent.reason });
    } finally {
      if (answer.ok) answer.grant.release();
    }
  };
  // "Shout out a channel" and "Mark a reward as done" (S-17), with the channel account's sign-in.
  registerTwitchActions(actions, { helix, broadcasterId });
  // Decision record 38: stream info (D-23), and "Set the stream title", "Set the category", "Make a
  // clip" and "Add a stream marker" (S-17). The channel memory lets "The title or category changes"
  // say what it was before, and keeps a rule from being started again by its own change.
  const channelMemory = createChannelMemory();
  const streamInfo = createStreamInfo({
    helix,
    broadcasterId,
    hasFeature: (feature) => twitch.hasFeature("broadcaster", feature),
    // In a rehearsal a clip or a marker isn't refused for want of a stream: it is held back and listed (rehearsal/twitch-writes.ts).
    live: () => streamStatus.state().state === "live" || rehearsal.active(),
    memory: channelMemory,
    clock,
    logger,
  });
  registerStreamInfoActions(actions, streamInfo);
  // Twitch's creator goals, for goal bars that follow them (S-O16) and rules (S-17).
  // The last goal of each kind to end is kept in settings, for bars that keep it (survives a restart).
  const twitchGoals = createTwitchGoals({ helix, broadcasterId, permitted: () => twitch.hasFeature("broadcaster", "goals"), bus, settings, clock, logger });
  diagnostics.registerHealth("chat", () => chat.health());
  // The chat panel in the window: chat lines with how Twitch draws them, and the sending state.
  // D-05 "first message": the rule engine judges it (made further down; only asked once chat runs).
  const chatPanel = createChatPanelFeed({ chat, bus, logger, firstTime: (messageId) => engine.firstTimeChat(messageId) });
  // Moderating chat from the chat panel (D-06 to D-10), with the channel account's sign-in.
  const moderation = createModeration({ helix, auth: twitch, eventSub, clock, logger, pretend: chat.lines });
  // AutoMod's held messages in the chat panel (D-29): Allow and Deny, with the channel account's sign-in.
  const automod = createAutomod({ helix, auth: twitch, eventSub, chat, clock, logger });
  // The channel's blocked words on Twitch (S-36): never read aloud (S-31), and covered on stream (O-23).
  const blockedTerms = createBlockedTerms({
    helix,
    broadcasterId,
    permitted: () => twitch.hasFeature("broadcaster", "blocked-terms"),
    onChange: () => chatFilters.blockedWordsChanged(),
    clock,
    logger,
    store: { fs, dir: deps.dataRoot, file: path.join(deps.dataRoot, "blocked-terms.json") },
  });
  /** Sites in what the streamer's own commands and timed messages say: theirs, so viewers may link to them. Worked out again when a rule changes. */
  let ownSites: string[] | null = null;
  // Decision record 54: the chat filters, family friendly, and swear words covered on stream (S-34 to S-36, D-40, O-23).
  const chatFilters = createChatFilters({
    settings,
    helix,
    blockedTerms,
    channelId: broadcasterId,
    hasFeature: (feature) => twitch.hasFeature("broadcaster", feature),
    usualSites: () => {
      ownSites ??= sitesIn(rules.list().flatMap((rule) => (rule.enabled ? chatTexts(rule.actions) : [])));
      const login = twitch.state().broadcaster.account?.login;
      return [...new Set(["youtube.com", "youtu.be", "clips.twitch.tv", ...(login ? [`twitch.tv/${login.toLowerCase()}`] : []), ...ownSites])];
    },
    permitCommand: () => {
      const permit = builtinCommands.list().commands.find((c) => c.id === "permit");
      const clash = permit?.clashes[0];
      return { on: permit?.enabled ?? false, clash: clash ? { word: clash.word, ruleName: clash.ruleName } : null };
    },
    panel: {
      add: ({ caught, text, user, display }) => {
        if (display) chatPanel.rememberDisplay(caught.messageId, display);
        chat.caught.addCaught({ caught, text, user });
      },
      update: (caught) => chat.caught.updateCaught(caught),
      allowed: (messageId, by) => chat.caught.linkAllowed(messageId, by),
      forget: (before) => chat.caught.forgetCaught(before),
      allowedByHand: (messageId, userId, text) => chat.caught.allowedByHand(messageId, userId, text),
    },
    moderate: (params, options) => moderation.moderate(params, options),
    // Only what Twitch sent is checked (`filterChat`), never the pretend audience's lines, so this is always real.
    say: (text, typed) => replyInChat({ id: "chat-filters", name: "Chat filters" }, text, null, typed, false),
    note: (caught) => activity.noteCaught(caught),
    noteFlood: () => activity.noteFlood(),
    clock,
    logger,
  });
  // O-23 "Cover swear words": the one way out to the overlay page, for its state, events and a rule run's words.
  const onStream = createOnStream({ cover: chatFilters.cover, hiddenNames: () => hiddenChatNames(overlayLayout.saved()) });
  function toOverlay(event: StreamEvent, name: string = OVERLAY_NAME) {
    if (!overlay) return null;
    const sent = onStream.event(event);
    if (!sent) return { ok: true, value: 0 } as const;
    if (name !== OVERLAY_NAME) return overlay.publishEvent(sent, name);
    layoutDemo.makeWay(sent);
    // Decision 61: alerts, effects and sounds only to the layout of the scene on air; anything else to every page.
    let pages = 0;
    for (const page of overlayLayout.routeOf(sent)) {
      const result = overlay.publishEvent(sent, page);
      if (!result.ok) return result;
      pages += result.value;
    }
    return { ok: true, value: pages } as const;
  }
  // D-30 "Pin message": the pin ShowSteward made (Twitch sends no event for pins), and "Pin a chat message" for rules.
  const chatPins = createChatPins({ helix, auth: twitch, chatPanel, chat, bus, clock, logger });
  actions.register(chatPins.action);
  // D-34: shield mode from the chat panel, the panic button and "Shield mode on or off" (rules, decks, hotkeys).
  const shieldMode = createShieldMode({ helix, auth: twitch, eventSub, notice: (key, text, at) => chat.lines.addNotice(key, text, at), clock, logger });
  actions.register(shieldMode.action);
  // What the overlay page shows: layout, widgets, alerts and chat lines. It publishes through the
  // overlay server once that is running; before then there is no page to tell.
  // Named counters (decision record 31): kept in settings, changed by rule actions, shown by the counter widget.
  // A rehearsal's counts are shown while it runs and never saved (D-47).
  const counters = createCounters({ settings, logger, clock, rehearsal });
  counters.registerActions(actions);
  diagnostics.registerHealth("counters", () => counters.health());
  // The streamer's own animations, which the overlay action, alerts and "Used by" look up by id.
  // None until the animations store is plugged in here: (id) => animationStore.get(id).
  // The streamer's own animations (the library is created further down; this is only called once the Core runs).
  const userAnimations = (id: string): AnimationDocument | undefined => {
    try {
      return animationLibrary.get(id);
    } catch {
      return undefined;
    }
  };
  // An alert's sound may be one of the streamer's own files in the media library.
  // What an alert plays is the theme's (decision 92; themeAlerts is created further down).
  const animationLookups: AnimationLookups = {
    soundFiles: (asset) => assets.soundFile(asset),
    userAnimations,
    themeAnimation: (slot, key) => themeAlerts.plays(slot, key),
  };
  // D-20: mute alert sounds and the Alert sounds / Effect sounds volumes, kept with the overlay's
  // audio (so the page gets them), with "Mute alert sounds" and "Set ... volume" actions for decks and rules.
  const alertAudio = createAlertAudio({ settings, logger });
  actions.register(alertAudio.muteAction);
  actions.register(alertAudio.volumeAction);
  // D-28: hold alerts, then let them play in one catch-up alert (O-09) or one by one. "Hold alerts" and
  // "Let held alerts play" are rule actions now (a rule can hold on the BRB scene), and are there for
  // hotkeys and deck buttons when those come (M11).
  const catchUp = createCatchUp({
    scheduler,
    // D-28, decision 66: "Catch up in one" drops the held sounds, giving their points back (made further down).
    dropHeld: () => sounds.dropHeld(),
    publish: (input) => bus.publish(input),
    catchUpAlertOn: () =>
      rules.list().some((r) => r.enabled && r.triggers.some((t) => t.event === CATCH_UP_EVENT) && actionNamesIn(r.actions).includes(ANIMATION_ACTION_NAME)),
    logger,
  });
  actions.register(catchUp.holdAction);
  actions.register(catchUp.releaseAction);
  const overlayLayout = createOverlay({
    settings,
    bus,
    // Decision 72: a widget with a look of its own is told the look's address, and never its HTML.
    publishState: (name, state) => {
      widgetLooks.changed();
      return overlay?.publishState(name, widgetLooks.withLooks(layoutDemo.fill(withLiveValues(state))));
    },
    // With no overlay server there is no page to show it.
    publishEvent: (event, name) => toOverlay(event, name) ?? { ok: true, value: 0 },
    words: onStream.words,
    // Music dips only while an animation with a sound plays (architecture section 4).
    // An alert's own sound is silent while alert sounds are muted, so the music stays up then.
    // "Lower music during alerts" has been asked already, for the Alerts lane (the scheduler).
    duck: (key, playsWhenMuted) => {
      if (playsWhenMuted || !alertAudio.state().muted) music.duck(key, { always: true });
    },
    restore: (key) => music.restore(key),
    requestPlay: scheduler.request,
    lookups: animationLookups,
    // Decision 72: an alert may be drawn with a look of the streamer's own.
    card: (asked) => widgetLooks.cardFor(asked),
    // "Play a sound on its own" lasts as long as the sound.
    soundLength: (asset) => assets.soundFile(asset)?.durationMs ?? BUILT_IN_ASSETS.find((a) => a.id === asset)?.durationMs ?? null,
    clock,
    logger,
  });
  // Decisions 72 and 76: widgets' own HTML and CSS (S-O31 to S-O38, S-O75 to S-O79, O-34).
  const widgetLooks = assembleWidgetLooks(shared, {
    rules,
    alerts: () => alerts,
    alertCatalogue: { ...builtInCatalogue, ...animationLookups },
    overlayLayout,
    assets,
    pages: () => overlay?.pages() ?? [],
    previews: () => overlay?.previews() ?? [],
    live: (state) => withLiveValues(state),
    card: () => musicPlayback.settings().card,
    publishPreview: (state, chat) => {
      overlay?.publishState(LOOK_PREVIEW_OVERLAY, state);
      overlay?.publishPreviewChat(chat.lines, chat.again);
    },
    channelNames: () => {
      const twitchNow = twitch.state().broadcaster;
      return twitchNow.status === "signed-in" && twitchNow.account ? [twitchNow.account.login, twitchNow.account.displayName] : [];
    },
    answered: (done) => assistants.lookAnswered(done),
  });
  // A picture or video an overlay widget shows is "used" (S-A03) and cannot be removed.
  // Every group's (decision 77): what is only in a game's layouts is used, whichever game is picked.
  assets.addUsageSource(overlayAssetUsage(() => everyLayout(overlayLayout.saved())));
  // O-07: the latest follower and donation, and goal bars with a target of their own (S-O16), with "Goal reached" for rules.
  // D-35: other channels' messages in Twitch's shared chat, for the chat panel and the overlay's chat box only (never events).
  const sharedChat = createSharedChat({
    helix,
    auth: twitch,
    eventSub,
    // "Show other channels" is kept for the next start (sharedChatArea).
    settings,
    // Decision 68: another channel's viewer can enter a giveaway with S-62's "Let viewers from the other channels enter" on.
    lines: {
      addOther: (message) => {
        chat.lines.addOther(message);
        if (message.user)
          giveaways.heardOther({
            messageId: message.messageId,
            user: { id: message.user.id, login: message.user.login, name: message.user.displayName || message.user.login },
            text: message.text,
          });
      },
      addNotice: (key, text, at) => chat.lines.addNotice(key, text, at),
    },
    rememberDisplay: (messageId, display) => chatPanel.rememberDisplay(messageId, display),
    overlay: { show: (line) => overlayLayout.showOtherChannelLine(line), remove: (ids) => overlayLayout.removeChatLines(ids) },
    ...(deps.fetchPicture ? { fetchPicture: deps.fetchPicture } : deps.http ? {} : { fetchPicture: createPictureFetcher() }),
    clock,
    logger,
  });
  // D-05 and D-35: Twitch's emotes, badges and cheermotes for the chat panel, as data: URLs. The default fetcher
  // may also reach the server Twitch's cheermotes are on, for this module only.
  const chatPictures = createChatPictures({
    helix,
    channel: broadcasterId,
    watchChannel: (listener) => twitch.subscribe(() => listener()),
    ...(deps.fetchPicture ? { fetchPicture: deps.fetchPicture } : deps.http ? {} : { fetchPicture: createPictureFetcher(fetch, CHAT_PICTURE_URL) }),
    clock,
    logger,
  });
  const overlayLatest = createOverlayLatest({ settings, bus, overlay: overlayLayout, counters, rehearsal, clock, logger });
  // S-O01: one theme for everything drawn on stream, the alerts included.
  const overlayTheme = createOverlayTheme({
    settings,
    alertsIn: (theme) => themeAlerts.alertsIn(theme),
    logger,
    ownThemes: () => ownThemes.list(),
  });
  // Decision 37: themes of the streamer's own (S-O06 to S-O11). Their picture and font are media
  // library files; the library lists the theme as a use, so they cannot go from under it.
  const ownThemes = createOwnThemes({
    settings,
    theme: overlayTheme,
    assets,
    clock,
    logger,
    looks: widgetLooks.themeLooks,
    folders: () => themeFolders,
    // Decision 73: a theme as a web page, and the smaller copy of its picture when that is too big for one.
    themePage: () => readFile(deps.themePageFile ?? defaultThemePageFile(), "utf8"),
    smallerPicture: createSmallerPicture({ ...programs, logger }),
  });
  assets.addUsageSource(() => ownThemes.assetUses());
  cleanups.push(() => ownThemes.stop());
  // O-07 and S-O03: countdowns started from a rule or the widget settings, and "reached zero" for rules.
  const countdowns = createCountdowns({ overlay: overlayLayout, bus, clock, schedule: systemSchedule, logger });
  actions.register(countdowns.startAction);
  // O-10, O-12 and O-13 (decision record 38): the event list's events, joining as their alerts
  // start, and Top of the stream (also {top_cheerer}, {top_gifter} and {top_donation}).
  // A rehearsal's pretend audience joins copies of these, shown while it runs and never saved (D-47).
  const overlayEvents = createOverlayEvents({ settings, bus, queue: scheduler, rehearsal, clock, schedule: systemSchedule, logger });
  const streamTops = createStreamTops({ settings, bus, rehearsal, clock, logger });
  // D-32, D-33, O-17, O-18 and O-19 (decision record 40): Twitch polls and predictions, their
  // widgets and rule actions, and the hype train bar.
  const polls = createPolls({
    helix,
    auth: twitch,
    eventSub,
    settings,
    findWidget: (type) => overlayLayout.find((w) => w.type === type)?.widget,
    clock,
    schedule: systemSchedule,
    logger,
  });
  for (const action of createPollActions(polls)) actions.register(action);
  const hypeTrainBar = createHypeTrainBar({ bus, clock, schedule: systemSchedule, logger });
  /**
   * The overlay state as the page gets it: counters' numbers, the latest follower and donation, the event list, the tops and the theme filled in.
   * `theme`: another than the one in use, for a drawing of it.
   */
  function withLiveValues(state: PlayerState, theme = overlayTheme.get()): PlayerState {
    // A counter a rehearsal shows or hides (D-47).
    const whole = withLiveWidgets(counterPlacer.withPretend(state), theme);
    if (!state.oldViews) return onStream.state(whole);
    // S-O22: the old view sources go on showing what they did, with today's numbers, until they are swapped.
    const oldViews = Object.fromEntries(
      Object.entries(state.oldViews).map(([name, view]) => [
        name,
        { ...view, widgets: withLiveWidgets({ layout: { canvas: state.layout.canvas, widgets: view.widgets } }, theme).layout.widgets },
      ]),
    );
    return onStream.state({ ...whole, oldViews });
  }
  function withLiveWidgets(state: PlayerState, theme: OverlayThemeSettings): PlayerState {
    // O-26: this stream's people (a rehearsal's while one runs), and the next stream for the last card.
    const credited = withEndCredits(twitchSchedule.withNextStream(state), recaps.credits(), twitchSchedule.nextOnStream());
    const live = withLatestValues(withCounterValues(credited, counters.list()), overlayLatest.values(), overlayLatest.goalsOnTop(), counters.list());
    // Nothing is drawn or heard until it is shown again, whatever else the state says.
    if (state.hidden) return state;
    const withTops = withStreamTops(withEventListValues(live, overlayEvents.values()), streamTops.values(), onStream.words.name);
    const themed = withTheme(
      hypeTrainBar.withHypeTrain(
        polls.withPolls(
          chatHighlight.withHighlight(
            withCharityGoals(
              withTwitchGoals(
                withEmoteWallValues(withTops, () => hiddenChatNames(overlayLayout.saved())),
                twitchGoals,
              ),
              charityCampaigns,
            ),
          ),
        ),
      ),
      theme,
      ownThemes.list(),
    );
    // [60 points] The Leaderboard's board and the Heist card's heist (O-28, O-29).
    // Decision 68: the Giveaway card's giveaway (O-32).
    return giveaways.withGiveaway(
      points.withBoards(games.withHeist(wheels.withWheel(nowPlaying.withNowPlaying(themed, theme, ownThemes.list(), onStream.words.name)))),
    );
  }
  // D-30 "Show on stream" (O-11): one chat message on the overlay's chat highlight spot, and its rule actions.
  const chatHighlight = createChatHighlight({ overlay: overlayLayout, chatPanel, bus, clock, schedule: systemSchedule, logger });
  actions.register(chatHighlight.showAction);
  actions.register(chatHighlight.hideAction);
  actions.register(overlayLayout.animationAction);
  // S-O14: "Emote wall on or off" for deck buttons, hotkeys and rules.
  actions.register(createEmoteWallAction(overlayLayout));
  // Decision record 48: "Show or hide a widget", or the whole overlay.
  actions.register(createWidgetShowAction(overlayLayout));
  actions.register(overlayLayout.animationHideAction);
  // "Play a sound on its own" (S-17): through the overlay page, in the Sounds lane.
  actions.register(overlayLayout.soundAction);
  // "Show on stream" (S-28, D-27): a counter's widget in the overlay layout, and "counter.show" for rules, hotkeys and deck buttons.
  const counterPlacer = createCounterPlacer(overlayLayout, { rehearsal, onPretend: () => republish() });
  actions.register(
    createCounterShowAction({
      resolve: (ref) => {
        const found = counters.get(ref);
        if (!found) throw new Error(`There is no counter called "${ref.slice(0, 40)}". Check the name on the Counters screen.`);
        return found;
      },
      isShown: (id) => counterPlacer.onStreamNow(id),
      show: async (id, on, pretend) => {
        // A rehearsal's is only shown, and gone with it (D-47).
        if (pretend) counterPlacer.pretend(id, on);
        else await counterPlacer.place(id, { show: on });
      },
    }),
  );
  let overlayLayoutStarted = false;
  const republish = (): void => {
    if (overlayLayoutStarted) overlayLayout.republish();
  };
  diagnostics.registerHealth("overlay layout", () => overlayLayout.health());
  // Twitch's raw notifications become ShowSteward events on the bus (task 2.3).
  const twitchEvents = createTwitchEvents({
    eventSub,
    bus,
    clock,
    logger,
    channelUserId: broadcasterId,
    isOwnMessage: (id, sender) => chat.isOwnMessage(id, sender),
    filterChat: (message, at) => chatFilters.check(message, at),
    channelMemory,
  });
  diagnostics.registerHealth("alerts from Twitch", () => twitchEvents.health());
  // S-02 "Open the dashboard when I go live".
  const openOnLive = createGoLiveOpener({
    enabled: () => settingsOpen && settings.get(appArea).openDashboardOnLive,
    dashboardOpen: () => (deps.windowsOpen ?? (() => windows.current()))().dashboard,
    open: () => windowLauncher.open(),
    logger,
  });
  // Whether the channel is live: asks Twitch at start, sign-in and reconnect; stream.online/offline keep it current.
  const streamStatus = createStreamStatus({
    auth: twitch,
    eventSub,
    helix,
    bus,
    setLive: (live) => {
      engine.setLive(live);
      scheduler.setLive(live);
      // Unknown (null) counts as not live: conversions are not held back on a guess.
      imports.setLive(live === true);
      conversions.setLive(live === true);
      openOnLive(live);
    },
    memory: {
      load: () => settings.get(streamStatusArea).last,
      save: (last) =>
        void settings.set(streamStatusArea, { last }).catch((err: unknown) => logger.warn("could not save when the stream was last live", { error: err })),
    },
    title: () => channelMemory.current()?.title ?? null,
    clock,
    logger,
  });
  diagnostics.registerHealth("stream", () => streamStatus.health());
  // D-01, D-03, D-14, D-18: viewers, followers, subs, the category and Twitch's ad schedule for the
  // top bar, and D-14's snooze. Offline, the category is read as stream info reads it.
  const streamStats = createStreamStats({
    auth: twitch,
    eventSub,
    helix,
    live: streamStatus,
    category: async () => (await streamInfo.category())?.name ?? null,
    clock,
    logger,
  });
  // Decision record 48: "An ad break is about to start" and "An ad break ends", for rules.
  const adBreaks = createAdBreaks({
    bus,
    rules,
    stats: streamStats,
    clockAhead: () => eventSub.clockAhead(),
    rehearsal,
    clock,
    schedule: systemSchedule,
    logger,
  });
  // {game} and {uptime} for chat replies and timed messages.
  const channelVariables = () =>
    channelVariablesOf({
      game: () => channelMemory.current()?.category?.name ?? null,
      liveSince: () => {
        const state = streamStatus.state();
        return state.state === "live" ? state.startedAt : null;
      },
      clock,
    });
  // "Followers" may use a command (S-13): Twitch's Get Channel Followers with the permission the
  // channel account already gives for follow alerts. Undefined when it cannot tell.
  const askFollows = async (userId: string): Promise<boolean | undefined> => {
    const id = broadcasterId();
    if (!id) return undefined;
    try {
      const { body } = await helix.request<{ data?: unknown[] } | null>("broadcaster", {
        path: "channels/followers",
        query: { broadcaster_id: id, user_id: userId },
        feature: "alerts",
        // Viewers set these off, as many as a flood brings: the last of the allowance is for shield mode, panic and chat.
        background: true,
      });
      return Array.isArray(body?.data) ? body.data.length > 0 : undefined;
    } catch (err) {
      logger.debug("could not ask Twitch whether a viewer follows", { error: err instanceof Error ? err.message : String(err) });
      return undefined;
    }
  };
  const followerCheck = createFollowerCheck({ ask: askFollows, channel: broadcasterId, clock });
  // The rule engine (tasks 5.1 to 5.3): runs every rule; each on-stream action asks the scheduler for its turn.
  const engine = createEngine({
    bus,
    rules,
    actions,
    clock,
    logger,
    stats: ruleStats,
    followerCheck,
    chatterRecord: seenChatters,
    // {game}, {uptime}, {song}, {song_artist}, {next_stream}, every counter's {counter_<id>}, and {top_cheerer}, {top_gifter} and {top_donation}.
    variables: () => {
      const song = songOnStream();
      return {
        ...channelVariables(),
        song: song?.title ?? "",
        song_artist: song?.artist ?? "",
        ...twitchSchedule.variables(),
        ...counterVariables(counters.list()),
        ...streamTops.variables(),
      };
    },
    // "The OBS scene" check: OBS is set up further down; only asked once rules run.
    obsScene: () => {
      const state = obs?.state();
      return state?.status === "connected" ? (state.currentScene?.name ?? null) : null;
    },
    testMode: () => testModeOn,
    holding: () => scheduler.holding(),
    showsAlert,
    // Decision 66: a sound's reward plays its sound, not the Channel reward alert (Sounds is made further down).
    playsInstead: (event) => sounds.playsInstead(event),
    rehearsal: { active: () => rehearsal.active(), listInstead: createRehearsalListing(rehearsal) },
    // [60 points] S-13 "Costs points": viewer points are made further down; only asked once rules run.
    points: { balance: (userId, currency) => points.balance(userId, currency), short: (price, event) => points.short(price, event) },
    // [63 viewers] S-13 and S-17 "Or anyone with": the streamer's own roles, kept in Viewers (made further down).
    ownRoles: { of: (userId) => regulars.rolesOf(userId), name: (id) => regulars.roleName(id) },
    // S-12 "Commands in groups": a command whose group is off doesn't run (the commands module is made just below).
    heldOff: (rule) => commands.groupOff(rule),
    // Decision 69: while the panic button is on, chat commands wait, and rules don't undo what it did.
    isCommand: (word) => commandWords.owner(word) !== null,
    commandHeld: () => panic.refresh(),
    holdBack: (definition, params, event) => (panicIsOn(panic.state()) ? heldBackByPanic(definition.name, params, event) : null),
  });
  // Every word viewers can type that does something, whoever has it (commands, rules, counters, built-ins).
  const commandWords = createCommandWords({
    rules: () => rules.list(),
    counters: () => counters.list(),
    builtins: () => builtinCommands.list().commands,
    wheels: () => settings.get(wheelsArea).wheels,
    // S-52: !quote and its other names, while the quote book's switch is on.
    quotes: () => {
      const q = settings.get(quoteSettingsArea);
      return q.on ? [QUOTE_WORD, ...q.aliases] : [];
    },
    // [60 points] Viewer points' commands and the games (made further down; only asked once they run).
    points: () =>
      points.on()
        ? points
            .state()
            .currencies.map((c) => ({ id: c.id, name: c.name, words: POINTS_COMMANDS.filter((k) => c.commands[k].on).map((k) => c.commands[k].word) }))
        : [],
    games: () => {
      const g = games.state().settings;
      return [
        ...(g.slots.on ? [{ id: "slots", name: "Slots", words: [GAME_WORDS.slots] }] : []),
        ...(g.heist.on ? [{ id: "heist", name: "Heist", words: [GAME_WORDS.heist] }] : []),
        ...(g.duel.on ? [{ id: "duel", name: "Duel", words: [GAME_WORDS.duel, GAME_WORDS.accept] }] : []),
        ...(g.raffle.on ? [{ id: "raffle", name: "Raffle", words: [GAME_WORDS.raffle, GAME_WORDS.join] }] : []),
      ];
    },
    // Decision 68: !join, !giveaway and !raffle are always kept for giveaways and the Coins raffle; each saved giveaway's own word too.
    giveaways: () => [
      { id: "giveaways", name: "Giveaways", words: [GAME_WORDS.join, GIVEAWAY_MOD_WORD, GAME_WORDS.raffle] },
      ...giveaways
        .state()
        .saved.filter((g) => g.enter.command.on)
        .map((g) => ({ id: g.id, name: g.name, words: [g.enter.command.word] })),
    ],
  });
  // Chat commands and timed messages (tasks 6.1, 6.4, decision record 4): rules of kind "command"
  // and "timer" in the rule store, shown through the Commands screens' simple form.
  const commands = createCommands({
    settings,
    rules,
    words: commandWords,
    engine,
    stats: ruleStats,
    bus,
    chat,
    clock,
    logger,
    onTestMessage,
    requestPlay: scheduler.request,
    // "Play an animation" may name one of the streamer's own (S-13, S-A11).
    animationExists: (id) => findAnimation(id, animationLookups) !== undefined,
    // S-13 "Sound" may be one of the streamer's own files in the media library.
    soundFileExists: (asset) => assets.soundFile(asset) !== undefined,
    // [60 points] S-13 "Costs points" in one of the streamer's currencies.
    priceCurrency: (id) => points.currency(id) !== null,
  });
  commands.registerActions(actions);
  // W-10 and S-12 "Add from a pack".
  const commandPacks = createCommandPacks({ commands, words: commandWords, logger });
  let commandsStarted = false;
  // The built-in !title, !game, !clip, !marker, !song, !permit and !schedule (decision records 38, 54 and 56, S-12, S-29, S-M12, S-35, S-40); started with the engine.
  const builtinCommands = createBuiltinCommands({
    settings,
    rules,
    words: commandWords,
    info: streamInfo,
    bus,
    reply: (text, replyTo, pretend, typed) => replyInChat({ id: "builtin-commands", name: "Built-in command" }, text, replyTo, typed, pretend),
    liveSince: () => {
      const state = streamStatus.state();
      return state.state === "live" ? state.startedAt : null;
    },
    channelVariables,
    song: songOnStream,
    schedule: () => twitchSchedule.forChat(),
    followerCheck,
    links: { on: () => settings.get(chatFiltersArea).links.on, permit: (name, by) => chatFilters.permit(name, by) },
    noteChange: (note) => activity.noteBuiltin(note),
    // [63 viewers] S-29 !watchtime, !firstseen and !messages: the asker's own dates and counts in Viewers (made further down).
    viewerFacts: (userId) => regulars.facts(userId),
    // [63 viewers] S-29 "Or anyone with": the streamer's own roles, as custom commands use them.
    ownRoles: { of: (userId) => regulars.rolesOf(userId), name: (id) => regulars.roleName(id) },
    clock,
    logger,
  });
  // The quote book (S-52, decision record 63): !quote in chat, and its page. A quote goes to chat only.
  const quotes = createQuotes({
    settings,
    bus,
    reply: (text, replyTo, pretend, typed) => replyInChat({ id: "quotes", name: "Quotes" }, text, replyTo, typed, pretend),
    game: () => channelVariables().game,
    streamer: () => {
      const b = twitch.state().broadcaster;
      return b.status === "signed-in" && b.account ? { id: b.account.userId, login: b.account.login, displayName: b.account.displayName } : null;
    },
    words: commandWords,
    followerCheck,
    // Each channel has its own book (lesson 41); "Or anyone with" under Who can add (decision record 63).
    watchChannel: (listener) => twitch.subscribe(() => listener()),
    rolesOf: (userId) => regulars.rolesOf(userId),
    // QUOTE5-3: what a filter that is on would catch from a viewer is not kept.
    caught: (text) => {
      const found = chatFilters.tryMessage(text);
      return found.filter !== null && !found.off;
    },
    note: (line) => activity.noteQuote(line),
    writeFile: (file, text) => fs.writeAtomic(file, text),
    clock,
    logger,
  });
  /** SP-01: the signed-in channel's picture address on Twitch (null: none), by channel id. Only the latest channel is kept. */
  const streamerPictures = new Map<string, string | null>();
  // Sounds (S-56 to S-59, O-30, O-31, D-54; decision record 66): #name in chat plays a sound in its turn with the alerts.
  const sounds = createSounds({
    settings,
    bus,
    requestPlay: scheduler.request,
    placeOf: (eventId) =>
      scheduler
        .state()
        .lanes.find((l) => l.id === "alerts")
        ?.queued.find((q) => q.eventId === eventId)?.position ?? null,
    publish: (type, payload) =>
      toOverlay({ id: randomUUID(), type, timestamp: clock.now().getTime(), source: OVERLAY_WIDGET_SOURCE, payload }) ?? { ok: true, value: 0 },
    cannotShow: () => overlayLayout.cannotShow("sounds"),
    // Its Test plays at once, so it doesn't wait for the panic button's Undo as a sound in the queue does (CODE-06).
    notOnStream: () => overlayLayout.notOnStream("sounds"),
    layouts: () => {
      const saved = overlayLayout.saved();
      const onAir = overlayLayout.onAirLayout();
      return saved.layouts.map((layout) => {
        const widget = soundsWidgetOf(layout.widgets);
        return {
          id: layout.id,
          name: layout.name.slice(0, 100),
          widget: widget ? widgetPlaceWords(widget, saved.canvas).slice(0, 40) : null,
          onAir: layout.id === onAir,
        };
      });
    },
    asset: async (id) => {
      const [asset, kept] = await Promise.all([assets.get(id).catch(() => null), assets.resolve(id)]);
      // Another program may have deleted the file itself: the library lists it all the same.
      const there = kept !== null && (await stat(kept.file).catch(() => null)) !== null;
      return there ? asset : null;
    },
    hasAudio: async (id) => {
      const found = await assets.resolve(id);
      if (!found) return null;
      const probed = await probeFile(found.file);
      return probed ? probed.audio !== null : null;
    },
    points: {
      on: () => points.on(),
      currency: (id) => points.currency(id),
      take: (who, currency, amount) => points.take(who, currency, amount),
      bookOwner: () => points.bookOwner(),
      refund: (paid) => games.refundPrice(paid),
      short: (price, event) => points.short(price, event),
    },
    live: () => (streamStatus.state().state === "unknown" ? null : streamStatus.state().state === "live"),
    streamer: () => {
      const b = twitch.state().broadcaster;
      return b.status === "signed-in" && b.account ? { login: b.account.login, displayName: b.account.displayName } : null;
    },
    watchChannel: (listener) => twitch.subscribe(() => listener()),
    // SP-01: the channel's picture address, from Get Users, asked once per channel signed in (a failure is asked again).
    streamerPicture: async () => {
      const b = twitch.state().broadcaster;
      if (b.status !== "signed-in" || !b.account) return null;
      const id = b.account.userId;
      const known = streamerPictures.get(id);
      if (known !== undefined) return known;
      const { body } = await helix.request<{ data?: { id?: unknown; profile_image_url?: unknown }[] } | null>("broadcaster", {
        path: "users",
        query: { id: [id] },
      });
      const row = body?.data?.find((r) => r.id === id);
      const address = typeof row?.profile_image_url === "string" && row.profile_image_url !== "" ? row.profile_image_url : null;
      streamerPictures.clear();
      streamerPictures.set(id, address);
      return address;
    },
    reply: (text, replyTo, pretend, typed) => replyInChat({ id: "sounds", name: "Sounds" }, text, replyTo, typed, pretend),
    // "Lower the music while a sound plays" (S-58): the same dip as alerts; the music stays up while alert sounds are muted.
    duck: (key) => {
      if (!alertAudio.state().muted) music.duck(key, { always: true });
    },
    restore: (key) => music.restore(key),
    note: (line) => activity.noteSound(line),
    rewards: {
      make: async ({ title, cost, paused }) =>
        (
          await rewards.handlers["rewards.save"]({
            reward: {
              title,
              cost,
              prompt: "",
              colour: "#9147FF",
              userInput: false,
              enabled: true,
              paused,
              cooldownSeconds: null,
              maxPerStream: null,
              maxPerUserPerStream: null,
              skipQueue: false,
            },
          })
        ).id,
      change: async (id, change) => {
        const page = await rewards.handlers["rewards.list"]({});
        const was = page.status === "ready" ? page.rewards.find((r) => r.id === id) : undefined;
        if (!was)
          throw new Error(
            page.status === "ready"
              ? "Twitch no longer has this sound's reward. Switch the reward off and on to make it again."
              : (page.message ?? "Twitch couldn't be asked just now."),
          );
        await rewards.handlers["rewards.save"]({
          id,
          reward: {
            title: change.title ?? was.title,
            cost: change.cost ?? was.cost,
            prompt: was.prompt,
            colour: was.colour,
            userInput: was.userInput,
            enabled: was.enabled,
            paused: change.paused ?? was.paused,
            cooldownSeconds: was.cooldownSeconds,
            maxPerStream: was.maxPerStream,
            maxPerUserPerStream: was.maxPerUserPerStream,
            skipQueue: false,
          },
        });
      },
      remove: async (id) => {
        await rewards.handlers["rewards.remove"]({ id });
      },
      used: (id) => rewardRuleFor(rules.list(), id) !== undefined,
      resolve: async (rewardId, redemptionId, status) => {
        await rewards.handlers["rewards.resolve"]({ rewardId, ids: [redemptionId], status });
      },
    },
    // SP-01 on the relay: sent only once the relay is online (decision 66).
    page: createSoundsPageClient({
      relay: deps.relay ?? "off",
      secrets,
      registerSecret: (value) => diagnostics.registerSecret(value),
      twitchToken: () => twitch.getAccessToken("broadcaster"),
      logger,
    }),
    // The list page goes through ShowSteward's relay, as Ko-fi does: greyed until it is online (a test relay counts).
    pageOnline: () => relayReady(deps.relay ?? "off", deps.relayOnline ?? RELAY_ONLINE.soundsPage),
    commands: { list: () => commands.listCommands(), remove: (id) => commands.removeCommand(id) },
    words: commandWords,
    clock,
    logger,
  });
  // Lesson 25: a sound's file is "used" (S-A03), so it can't be deleted from under it.
  assets.addUsageSource(() => sounds.usage().map((u) => ({ asset: u.asset, where: "sound" as const, id: u.id, name: u.name })));
  let streamInfoAskedFor: string | null = null;
  /** The last channel signed in, so another one's chat and Hype Train leave the overlay. */
  let overlayChannel: string | null = null;
  /** The channel whose blocked terms were last read, once the permission is there. */
  let blockedTermsAskedFor: string | null = null;
  diagnostics.registerHealth("commands", () => commands.health());
  const starterRules = createStarterRules({ settings, rules, engine, clock, logger });
  // The Alerts screens (S-09 to S-11): alert rules through the alert editor's form.
  // Its picker's "Mine" tab lists the streamer's own animations (S-10, S-A11); alerts may play them.
  const mineEntries = () =>
    animationLibrary
      .list()
      .animations.filter((a) => !a.builtIn)
      .flatMap((a) => {
        const doc = userAnimations(a.id);
        return doc ? [catalogueEntryFor(doc)] : [];
      });
  const alerts = createAlerts({
    rules,
    engine,
    clock,
    logger,
    catalogue: { ...builtInCatalogue, userAnimations, themeAnimation: animationLookups.themeAnimation },
    soundFiles: { list: () => assets.soundFiles(), get: (asset) => assets.soundFile(asset) },
    mine: mineEntries,
    keepNamed: (steps) => themeAlerts.keepNamed(steps),
    currency: donationCurrency,
    // Decision record 60: a big win's test names the game's own currency. (Points and games are made further
    // down; this is only asked once the Core runs.)
    pointsName: (type) => {
      const id = games.state().settings[type === "slots-jackpot" ? "slots" : "heist"].currency;
      return (points.currency(id) ?? points.state().currencies[0])?.name;
    },
  });
  // The animation library (S-A01): the streamer's own animation documents, one file each.
  const animationLibrary = createAnimationLibrary({
    dir: path.join(deps.dataRoot, "animations"),
    fs,
    rules,
    plays: (rule, params) => themeAlerts.stepPlays(rule, params),
    picks: () => themeAlerts.pickUses(),
    isTheme: (id) => settingsOpen && ownThemes.list().some((t) => t.id === id),
    clock,
    logger,
  });
  // A picture, video or sound one of your own animations uses is "used" (S-A03) and cannot be removed.
  assets.addUsageSource(() => animationLibrary.assetUses());
  // Sharing (S-A13, S-A14): one .showsteward-anim file. Files being checked wait in the media
  // library's own folder under ".import-" names, which the media library clears at start-up.
  const animationPackages = createAnimationPackages({
    library: animationLibrary,
    assets,
    converterStatus: () => converter.status(),
    stagingDir: path.join(mediaDir, "assets"),
    channelName: () => {
      const b = twitch.state().broadcaster;
      return b.status === "signed-in" ? (b.account?.displayName ?? null) : null;
    },
    clock,
    logger,
  });
  // Decision 92: what each theme's alerts play, and the animations in its folder.
  const { themeAlerts, themeFolders, ...themeAnimations } = assembleThemeAlerts(shared, {
    rules,
    alerts,
    library: animationLibrary,
    packages: animationPackages,
    lookups: animationLookups,
    backup: (before) => backups.keepBefore(before),
    fs,
  });
  // Command packs (S-12 Share as a pack and Import a pack file, S-25, W-10): one .showsteward-pack file, read as strictly as
  // an animation file, its animations and files added through the same import. Its copies wait in the same folder.
  const commandPackFiles = createCommandPackFiles({
    commands,
    words: commandWords,
    actions,
    animations: animationLibrary,
    packages: animationPackages,
    stagingDir: path.join(mediaDir, "assets"),
    leftovers: {
      file: path.join(deps.dataRoot, "pack-import.json"),
      fs,
      assets,
      rules,
      canTell: () =>
        commandsStarted &&
        themeAlerts.problems().length === 0 &&
        ["rules", showsArea, overlayThemeArea].every((area) => !["unreadable", "too-new"].includes(settings.status(area).state)),
      animationUsed: (id) => JSON.stringify([settings.get(overlayThemeArea).picks, settings.get(showsArea).shows]).includes(JSON.stringify(id)),
    },
    clock,
    logger,
  });
  let engineStarted = false;
  diagnostics.registerHealth("rules", () => engine.health());
  // OBS (tasks 3.1, 3.5, 3.6): reads OBS's own settings and talks to 127.0.0.1 only. The OBS program and its files are
  // only ever reached through `obsComputer`, which the process entry gives; W-05 is the one place that writes (obs-setup).
  const obsComputer = deps.obsComputer ?? null;
  const obs = deps.obs
    ? createObs({
        settings,
        secrets,
        clock,
        logger,
        registerSecret: (value) => diagnostics.registerSecret(value),
        socket: deps.obsSocketForTests ?? createWsSocketFactory(),
        configFiles: obsComputer?.files ?? { readText: () => Promise.resolve(null), listDir: () => Promise.resolve([]) },
        locations: obsComputer?.locations ?? obsLocationsFromEnv(process.env, process.platform, os.homedir()),
        processProbe: obsComputer?.probe ?? null,
        mixed: {
          has: (input) => mixer.isReplaced(input),
          muted: (input) => mixer.replacedMuted(input),
          silentIn: (input, scene) => mixer.replacedSilentIn(input, scene),
          mute: (input, muted) => mixer.muteReplaced(input, muted),
        },
      })
    : null;
  // OBS closed is grey while offline and a warning while live or rehearsing (decision 62, UX-006; lesson 74: amber, not red).
  if (obs) diagnostics.registerHealth("OBS", () => obsHealthWhileOnAir(obs.health(), streamStatus.state().state === "live" || rehearsal.active()));
  // ShowSteward's own source in OBS (task 3.3). pageUrl throws when no overlay page is mounted.
  const overlayPageUrl = (): string | null => {
    try {
      return overlay?.pageUrl("overlay") ?? null;
    } catch {
      return null;
    }
  };
  /** Decision 61: a layout's own address, `/overlay/<number>`. */
  const layoutPageUrl = (number: number): string | null => {
    try {
      return overlay?.pageUrl("overlay", String(number)) ?? null;
    } catch {
      return null;
    }
  };
  /** The overlay's pages: the old single one, or a layout's own. */
  const isOverlayPage = (name: string): boolean => name === OVERLAY_NAME || layoutNumberOf(name) !== null;
  const sharedMemory = settingsSourceMemory(settings, logger);
  // The old single source (before the swap, S-O22). The rest of Core uses sceneLayouts.sources, which is every layout's source after it.
  const oldSource = obs ? createObsSources({ obs, overlayUrl: overlayPageUrl, logger, memory: sharedMemory }) : null;
  // Decision 61: a browser source for each layout, and the sources ShowSteward made, so one renamed in OBS is still its own.
  const madeMemory = ((): MadeMemory => {
    let cache: { uuid: string; number: number }[] | null = null;
    settings.onReplaced(() => void (cache = null));
    const now = () => cache ?? settings.get(overlayScenesArea).made;
    const save = (next: { uuid: string; number: number }[]): void => {
      cache = next.slice(-500);
      settings
        .update(overlayScenesArea, (s) => ({ ...s, made: cache ?? s.made }))
        .catch((err: unknown) => logger.warn("could not remember an overlay source", { error: err }));
    };
    return {
      list: now,
      add: (uuid, number) => save([...now().filter((m) => m.uuid !== uuid), { uuid, number }]),
      forget: (uuid) => save(now().filter((m) => m.uuid !== uuid)),
    };
  })();
  const layoutSources = obs
    ? createLayoutSources({
        obs,
        addressOf: layoutPageUrl,
        made: madeMemory,
        asleep: (parent, item) => settings.get(overlayScenesArea).asleep.some((a) => a.parent === parent && a.item === item),
        sharedUuids: () => sharedMemory.list(),
        logger,
      })
    : null;
  /** ShowSteward's source in OBS as the rest of Core sees it: the old one before the swap, every layout's after it (scene-layouts.ts). */
  const obsSources: ObsSources | null =
    obs && oldSource
      ? { plan: (o) => sources().plan(o), onAir: (o) => sources().onAir(o), ensure: (o) => sources().ensure(o), remove: () => sources().remove() }
      : null;
  const sources = (): ObsSources => sceneLayouts.sources ?? oldSource!;
  // Is the overlay in the scene on air? Read again when OBS says something changed; S-23 offers Fix when not.
  const onAirChanged = (): void => {
    if (phase === "starting" || phase === "running") overlayMute?.look();
    if (phase !== "running") return;
    publishHealthIfChanged();
    // X-19: the scene on air, and whether the overlay is in it.
    readAloud.refresh();
  };
  const overlayOnAir =
    obs && obsSources
      ? createOverlayOnAirCheck({
          obs,
          sources: obsSources,
          overlayReady: () => overlayPageUrl() !== null,
          pageAway: () => pageWatch?.away() ?? false,
          pageStalled: () => pageWatch?.stalled() ?? false,
          canRestart: () => obsSetup.canRestart(),
          onChange: onAirChanged,
          logger,
        })
      : null;
  if (overlayOnAir) diagnostics.registerHealth(OVERLAY_ON_AIR_CHECK, () => overlayOnAir.health());
  // S-05, X-05, X-13: the scenes the overlay was in, and its address after the overlay server moved. Published on obs.sources.
  let publishSourceCheck: (check: ObsSourceCheck) => void = () => undefined;
  // S-O22: the sources views had in OBS before layouts. The keeper repairs their address too, until they are swapped.
  const viewSources = obs ? createViewSources({ obs, pageUrl: overlayPageUrl, logger }) : null;
  // OBS opened before ShowSteward: its browser sources show an error page that never tries again, so they are refreshed once.
  // Decision record 47: the layout each scene shows, and the overlay in the scenes that have one. Published on overlayLayouts.state.
  let publishLayouts: (state: OverlayLayoutsState) => void = () => undefined;
  // Decision 77: every group's layouts, scenes and sources, which that state has only the group in use of.
  let refreshGameLayouts: () => void = () => undefined;
  let lastPerLayout: boolean | null = null;
  /** The overlay's page is open somewhere: in OBS or in a browser. */
  const overlayPageOpen = (): boolean => overlay?.pages().some((page) => page.ready && page.overlay !== null && isOverlayPage(page.overlay)) ?? false;
  /** OBS itself has loaded the overlay's page. Any other page, the streamer's own browser included, says nothing about that. */
  const overlayPageReady = (): boolean =>
    overlay?.pages().some((page) => page.ready && page.obs && page.overlay !== null && isOverlayPage(page.overlay)) ?? false;
  /** OBS itself has loaded this layout's page (S-O27 "Answering"). */
  const layoutAnswering = (number: number): boolean =>
    overlay?.pages().some((page) => page.ready && page.obs && page.overlay === layoutOverlayName(number)) ?? false;
  const pageWatch =
    obs && viewSources
      ? createPageWatch({
          obs,
          serving: () => overlayPageUrl() !== null,
          pageReady: overlayPageReady,
          asked: () => overlay?.obsAsked() ?? 0,
          // Decision 61: each layout's own source too.
          refresh: async () => (await viewSources.refreshPages()) + ((await layoutSources?.refreshAll().catch(() => 0)) ?? 0),
          onChange: onAirChanged,
          logger,
        })
      : null;
  const sourceKeeper =
    obs && obsSources
      ? createSourceKeeper({
          obs,
          sources: obsSources,
          scenes: settingsSceneMemory(settings, logger),
          clock,
          logger,
          publish: (check) => {
            publishSourceCheck(check);
            sceneLayouts.checked(check);
          },
          // X-13: the views' old sources and the layouts' own are pointed at the new address too.
          views: {
            repairMoved: async () => {
              await viewSources?.repairMoved();
              await layoutSources?.repairMoved();
            },
          },
        })
      : null;
  const sceneLayouts = createSceneLayouts({
    settings,
    overlay: overlayLayout,
    obs,
    sources: oldSource,
    layoutSources,
    keeper: sourceKeeper && { state: () => sourceKeeper.state(), checkNow: () => sourceKeeper.checkNow() },
    views: viewSources,
    pageUrl: overlayPageUrl,
    layoutUrl: layoutPageUrl,
    answering: layoutAnswering,
    clock: () => clock.now().getTime(),
    publish: (state) => {
      // The swap done, or the overlay moved over by itself: the check of ShowSteward's source in OBS is read again,
      // so nothing still says the old single source is missing (Home, the Studio sidebar's count).
      if (lastPerLayout !== null && state.perLayout !== lastPerLayout) sourceKeeper?.recheck();
      lastPerLayout = state.perLayout;
      publishLayouts(state);
      layoutDemo.look();
    },
    looked: () => {
      refreshGameLayouts();
      layoutDemo.look();
    },
    newId: randomUUID,
    logger,
  });
  const gameLayouts = assembleGameLayouts(shared, { overlayLayout, sceneLayouts, overlayTheme, ownThemes, assets, counters, rules, fs });
  // Decision record 39: settings brought across from Firebot or Intermission V1 (W-19 to W-25, S-30).
  // Decision record 59: from V1, its command videos, a theme of the streamer's own with its alerts,
  // and a layout for each set of scenes that showed V1's pages in OBS (W-27, S-49).
  const settingsImporter = createSettingsImporter({
    settings,
    rules,
    commands,
    counters,
    builtins: builtinCommands,
    words: commandWords,
    alerts,
    clock,
    logger,
    firebotUrl: deps.settingsImport?.firebotUrl ?? null,
    v1ConfigFile: deps.settingsImport?.v1ConfigFile ?? null,
    v1ProgramDir: deps.settingsImport?.v1ProgramDir ?? null,
    v1: {
      assets,
      library: animationLibrary,
      themeAlerts,
      builtInSources: (set) => BUILT_IN_ANIMATIONS.flatMap((a) => (a.set === set ? (builtInLibrary().get(a.id) ?? []) : [])),
      ownThemes,
      overlayTheme,
      overlay: overlayLayout,
      obs,
      v1Sources: obs ? createV1Sources({ obs, logger }) : null,
      obsSources,
      layoutScenes: sceneLayouts,
      keeper: sourceKeeper,
      sceneMemory: obs ? settingsSceneMemory(settings, logger) : null,
      tempDir: mediaDir,
    },
    // Quotes and points brought across go with the signed-in channel (lesson 41).
    channel: broadcasterId,
    // Balances and viewer records kept in memory are saved before an import reads them (PTS5-14, VIEW5-1).
    flushPoints: () => points.flush(),
    flushViewers: () => regulars.flush(),
    profiles: () => {
      const { inUse, profiles: all } = settings.get(profilesArea);
      return { current: inUse, names: new Map(all.map((p) => [p.id, p.name])) };
    },
  });
  const musicSound = assembleMusicSound(shared, {
    parts: musicParts,
    obs,
    overlay: () => overlay,
    windowProcess: () => windows.running(),
    startWindowProcess: () => windowLauncher.open("background"),
    mixer: () => mixer,
  });
  const { musicOutputs, musicObsSource, musicChannel, musicFile } = musicSound;
  const animationHistory = assembleAnimationHistory(shared, { library: animationLibrary, assets, fs });
  // Decision 81: the mixer.
  const mixerParts = assembleMixer(shared, {
    obs,
    music,
    otherApps: musicParts.otherApps,
    hasMusic: () => musicPlayback.state().hasMusic,
    musicOutputs,
    musicObsSource,
    onMusicSource: (listener) => musicSound.onSource(listener),
    alertAudio,
    overlay: () => overlay,
    note: (line) => activity.noteMixer(line),
  });
  const { mixer } = mixerParts;
  // X-01 and X-13 "Open OBS": only OBS's own program, only when asked.
  const obsLauncher = obs && obsComputer ? createObsLauncher({ ...obsComputer, logger }) : null;
  // W-05: whether OBS is installed, and its WebSocket server switched on when asked (decision record 53).
  const obsSetup = createObsSetup({
    obs,
    launcher: obsLauncher,
    computer: obs ? obsComputer : null,
    live: () => streamStatus.state().state === "live",
    registerSecret: (value) => diagnostics.registerSecret(value),
    clock,
    logger,
  });
  // How far setup has got, and the Studio's menu (decision 85).
  const featureParts = assembleFeatures(shared);
  // OBS for rules: its actions are registered even without OBS, so a rule that uses one fails with a plain reason.
  const obsRestores = createObsRestores(obs, logger, { settings, clock });
  registerObsActions(actions, obs, obsRestores, pretendObs);
  // AI assistants (S-26; decision records 12, 19, 20): the loopback MCP endpoint, off until switched on.
  // Its tools call the Core's own methods through the same checks as the windows (dispatch, below).
  const windowsOpenNow = deps.windowsOpen ?? (() => windows.current());
  // Decision record 38: filters, text, files, media and volume as rule actions (and, with M11, deck
  // buttons and hotkeys); recording, which asks first when a rule starts or stops it (D-31); chapters;
  // and instant replay on the overlay's effects lane (O-14), served by the overlay server itself.
  registerObsSourceActions(actions, obs, systemSchedule, obsRestores, onStream.words);
  const recording = createRecordingControl({
    obs,
    pretend: pretendObs,
    clock,
    logger,
    newId: randomUUID,
    windowOpen: () => {
      const open = windowsOpenNow();
      return open.dashboard || open.studio;
    },
    // With every window closed to the tray, the dashboard opens on the question.
    openWindow: () => windowLauncher.open(),
    eventLabel: (type) => catalogue.label(type) ?? undefined,
    askMs: () => limits("recordingQuestionMs", OBS_RECORDING_ASK_MS),
  });
  actions.register(recording.recordAction);
  actions.register(recording.chapterAction);
  const replays = createReplays({
    obs,
    publish: (event) => toOverlay(event) ?? { ok: false, error: "the overlay is not running" },
    newId: randomUUID,
    now: () => clock.now().getTime(),
    requestPlay: scheduler.request,
    duck: (key) => music.duck(key, { always: true }),
    restore: (key) => music.restore(key),
    probe: deps.replayProbeForTests ?? probeReplay,
    note: (line) => recording.note(line),
    cannotShow: () => overlayLayout.cannotShow("effects"),
  });
  actions.register(replays.action);
  // Read aloud (decision record 40; S-31, S-32, X-18, X-19): readings made on this PC and played by
  // the overlay in the alerts lane, served like instant replay under one-off ids. Your voices are
  // kept in <data>/voices and never exported.
  const readAloudTemp = path.join(deps.dataRoot, "read-aloud-temp");
  const ttsMode = deps.tts ?? "off";
  const speechEngines =
    typeof ttsMode === "object"
      ? ttsMode
      : createLocalEngines({
          modelsDir: ttsMode === "local" ? (deps.ttsModelsDir ?? (process.env.SHOWSTEWARD_TTS_MODELS || null)) : null,
          voicesDir: ttsMode === "local" ? (deps.ttsVoicesDir ?? (process.env.SHOWSTEWARD_TTS_VOICES || null)) : null,
          tempDir: readAloudTemp,
          logger,
          ...(ttsMode === "off" ? { system: null } : {}),
        });
  /** The overlay source's name in OBS: the one found in the scene on air, else ShowSteward's usual name. */
  const overlaySourceName = (): string => {
    const answer = overlayOnAir?.answer();
    return answer?.status === "on-air" || answer?.status === "hidden" ? answer.sourceName : OVERLAY_SOURCE_NAME;
  };
  const overlayMute = obs ? createOverlayMuteWatch({ obs, sourceName: overlaySourceName, onChange: () => readAloud.refresh(), logger }) : null;
  const readAloudOverlay = (): ReadAloudOverlay => {
    const answer = overlayOnAir?.answer() ?? null;
    const onAir =
      answer && answer.status !== "not-connected" && answer.status !== "unknown"
        ? { scene: answer.sceneName, hasOverlay: answer.status === "on-air" || answer.status === "hidden", hidden: answer.status === "hidden" }
        : null;
    return {
      connected: overlayPageOpen(),
      muted: overlayMute?.muted() ?? null,
      onAir,
    };
  };
  /** The private warnings' voice line (S-42) names Read aloud's usual voice: told when it changes. */
  const readAloudChanged = new Set<() => void>();
  const readAloud = createReadAloud({
    settings,
    rules,
    engines: speechEngines,
    voices: createOwnVoiceStore({ dir: path.join(deps.dataRoot, "voices"), now: () => clock.now().getTime(), logger }),
    tempDir: readAloudTemp,
    requestPlay: scheduler.request,
    holding: () => scheduler.holding("alerts"),
    alertOutcome: (runId) => scheduler.runOutcome(runId, "alerts"),
    publish: (event) => toOverlay(event) ?? { ok: false, error: "the overlay is not running" },
    words: onStream.words,
    overlay: readAloudOverlay,
    cannotShow: () => overlayLayout.cannotShow("sounds"),
    notOnStream: () => notOnStream("sounds"),
    // Read aloud has its own switch for this, checked before it asks.
    duck: (key) => music.duck(key, { always: true }),
    restore: (key) => music.restore(key),
    // S-31 "Blocked words are never read": the channel's blocked words on Twitch, and the swear words
    // covered on stream while they are (decision records 34, 35 and 54).
    blockedWords: () => chatFilters.cover.words() ?? blockedTerms.words(),
    now: () => clock.now().getTime(),
    logger,
    onChange: (state) => {
      if (phase === "starting" || phase === "running") server.publish("readAloud.state", state);
      // X-18 "What Activity shows": each skipped reading.
      activity.noteReadings(state.activity);
      for (const listener of readAloudChanged) listener();
    },
  });
  actions.register(readAloud.action);
  actions.register(readAloud.skipAction);
  // Decision record 63 (S-17-web, S-17-run): Web request and Run a program.
  const webAndPrograms = createWebAndPrograms({
    settings,
    secrets,
    web: deps.webRequests ?? "off",
    starter: deps.programs ?? null,
    ...(deps.networkForTests ? { addressesOf: deps.networkForTests.addressesOf } : {}),
    platform: process.platform,
    registerSecret: (value) => diagnostics.registerSecret(value),
    now: () => clock.now().getTime(),
    logger,
    places: STEP_PLACES,
    notSent: (what) => rehearsal.notSent(what),
  });
  actions.register(webAndPrograms.webAction);
  actions.register(webAndPrograms.programAction);
  actions.register(musicActions.control);
  actions.register(musicActions.play);
  diagnostics.registerHealth("read aloud", () => readAloud.health());
  /** A saved replay's length and video codec, read by FFprobe when ShowSteward has it; null otherwise. */
  async function probeReplay(file: string): Promise<ReplayProbe | null> {
    const probed = await probeFile(file);
    return probed ? { durationMs: probed.durationMs, videoCodec: probed.video?.codec ?? null } : null;
  }
  /** A file's length and streams, read by FFprobe when ShowSteward has it; null otherwise. */
  async function probeFile(file: string): Promise<Awaited<ReturnType<typeof converter.probe>> | null> {
    if (!converter.status().available) return null;
    const handle = await open(file, "r");
    let head: Buffer;
    try {
      const buffer = Buffer.alloc(4096);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      head = buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
    const container = detectContainer(head);
    if (!container) return null;
    return converter.probe(file, container);
  }
  // Decision record 20, roadmap 3.7: scenes and sources built in OBS, through Overlay layouts and the music for their own sources.
  const obsBuilder = obs
    ? createObsBuilder({
        obs,
        settings,
        logger,
        clock,
        overlayLayouts: async () => {
          const state = await callCore("overlayLayouts.get", {});
          return { layouts: state.layouts.map(({ id, name }) => ({ id, name })), defaultLayout: state.defaultLayout };
        },
        placeOverlay: async (scene, layout) => {
          try {
            return (await callCore("overlayLayouts.setSceneLayout", { scene, layout })).problem;
          } catch (err) {
            return err instanceof Error ? err.message : "The overlay was not added.";
          }
        },
        leaveOverlay: async (scene) => {
          await callCore("overlayLayouts.setSceneLayout", { scene, layout: null }).catch(() => undefined);
        },
        placeMusic: async (sceneName) => {
          try {
            const done = await callCore("music.repairSource", { scenes: [sceneName] });
            return done.ok ? null : (done.message ?? "The music was not added.");
          } catch (err) {
            return err instanceof Error ? err.message : "The music was not added.";
          }
        },
        fileExists: async (file) => (await stat(file).catch(() => null))?.isFile() ?? false,
      })
    : null;
  const assistants = createAssistants({
    settings,
    secrets,
    fs,
    dispatch: (method, params) => dispatch(method, params),
    dataRoot: deps.dataRoot,
    clock,
    logger,
    appVersion: deps.app.version,
    launch: assistantLaunch(deps.dataRoot),
    windowOpen: () => {
      const open = windowsOpenNow();
      return open.dashboard || open.studio;
    },
    // "Ask me first": with every window closed to the tray, the dashboard opens to ask.
    openWindow: () => windowLauncher.open(),
    live: () => streamStatus.state().state === "live",
    // Decision 87: a microphone that is silent isn't heard by an assistant's change of scene without the streamer's yes.
    mics: createMicReader({ obs, mixer }),
    // Decision record 19: the one runner hotkeys and decks use, from the API, under the assistant's name.
    actions: {
      run: (call, app) => remoteRunner.run(remoteActionCallSchema.parse(call), "api", app, `assistant:${app}`),
      state: () => remoteState(),
      choices: () => remoteChoices(),
    },
    // Decisions 72 and 76: what the "Suggest HTML for widgets and alerts" tools reach.
    looks: widgetLooks.forAssistants,
    undoSuggested: widgetLooks.undoSuggested,
    // Decision 79: as a Web request step, never from a Core a test builds or the plan suite's.
    ...(deps.webRequests === "on" ? { download: createDownload() } : {}),
    noteSuggested: (text) => activity.noteAssistant(text),
    ...(deps.assistants?.port !== undefined ? { port: deps.assistants.port } : {}),
    ...(deps.assistants?.claudeDesktopConfig !== undefined ? { claudeDesktopConfig: deps.assistants.claudeDesktopConfig } : {}),
    ...(deps.assistants?.appConfigs !== undefined ? { appConfigs: deps.assistants.appConfigs } : {}),
    ...(deps.assistants?.approvalWaitMs !== undefined ? { approvalWaitMs: deps.assistants.approvalWaitMs } : {}),
  });
  let assistantsStarted = false;
  diagnostics.registerHealth("assistants", () => assistants.health());
  // Remote control (roadmap 11.1 and 11.2): the one runner for the action list, used by global
  // hotkeys and the Remote API (decks, the Stream Deck plugin), through the same checks as the windows.
  const callCore: CallCore = async (method, params) => {
    const outcome = await dispatch(method, params);
    if (!outcome.ok) throw new Error(outcome.error.message);
    return outcome.result as never;
  };
  /** "!hype" for a command, the rule's name otherwise. */
  const ruleRunName = (rule: { name: string; triggers: Parameters<typeof commandTrigger>[0]["triggers"] }): string => {
    const command = commandTrigger(rule);
    return command ? `!${command.name}` : rule.name;
  };
  // The panic button (D-36 to D-39, S-33; decision record 45).
  const panic = createPanic({
    settings,
    parts: {
      alerts: {
        stop() {
          const stopped = scheduler.panicStop();
          // Whatever the rules they came from would still do is over too.
          engine.cancelAll();
          scheduler.panicHold();
          return stopped;
        },
        hold: () => scheduler.panicHold(),
        letGo(drop) {
          const let_ = scheduler.panicLetGo({ drop });
          if (drop && let_.held > 0) engine.cancelAll();
          return let_;
        },
        held: () => scheduler.panicHeld(),
      },
      commands: {
        hold: () => engine.holdCommands(),
        letGo: (drop) => engine.letCommandsGo({ drop }),
        held: () => engine.commandsHeld(),
      },
      overlay: { setHidden: (hidden) => overlayLayout.setPanicHidden(hidden) },
      music,
      obs,
      chatModes: moderation,
      shield: shieldMode,
      timers: { setPaused: (paused) => commands.setTimersPaused(paused) },
      chat,
      twitchConnected: () => broadcasterId() !== null,
      channel: () => {
        const { account } = twitch.state().broadcaster;
        return broadcasterId() !== null && account ? { id: account.userId, name: account.displayName || account.login } : null;
      },
      time: (at) => new Date(at).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: settings.get(appArea).clock === "12h" }),
    },
    note: (line) => activity.notePanic(line),
    clock,
    logger,
  });
  // The pre-show check and the running order (D-41 to D-43, S-37 to S-39; decision record 55).
  const preshow = createPreshow({
    settings,
    parts: {
      obs,
      rule: (id) => rules.get(id) ?? undefined,
      twitch: {
        state: () => twitch.state(),
        read: () => streamInfo.get(),
        shown: () => channelMemory.current(),
        titleLastTime: () => streamStatus.titleLastTime(),
        events: () => eventSub.state(),
      },
      panic: {
        on: () => panicIsOn(panic.state()),
        scene: () => settings.get(panicArea).steps.flatMap((step) => (step.kind === "scene" && step.on ? (step.scene ?? []) : []))[0] ?? null,
      },
      overlay: {
        hiddenBy: () => overlayLayout.hiddenBy(),
        show: () => void overlayLayout.turnWhole("on", null),
        notOnStream: () => notOnStream("alerts"),
        withAlerts: (names) => {
          const state = sceneLayouts.state();
          // Decision 61: after the swap, a scene with no layout of its own has no overlay. It is kept: the check
          // says the overlay isn't in it (D-41: each scene of the show has its layout's source), and Put it there
          // gives it the default layout. Only a layout without Alerts misses nothing.
          const layoutOf = (name: string) => {
            const scene = state.scenes.find((s) => s.name === name);
            return scene ? layoutOfScene(state, scene) : state.perLayout ? null : state.defaultLayout;
          };
          return names.filter((name) => {
            const id = layoutOf(name);
            return id === null || state.layouts.find((layout) => layout.id === id)?.alerts !== false;
          });
        },
        sources: async (fresh) => (fresh ? await sourceKeeper?.checkNow() : sourceKeeper?.state()) ?? null,
        lastSources: () => sourceKeeper?.state() ?? null,
        pageOpen: overlayPageReady,
        reload: async () => ((await viewSources?.refreshPages()) ?? 0) + ((await layoutSources?.refreshAll().catch(() => 0)) ?? 0),
        addTo: async (names) => {
          const done = await obsSources?.ensure({ scenes: names.map((sceneName) => ({ sceneName })) });
          if (!done || done.ok) return null;
          return done.error ?? done.source?.message ?? done.scenes.find((scene) => scene.message !== null)?.message ?? "The overlay couldn't be added in OBS.";
        },
      },
      alerts: {
        lane: () => scheduler.state().lanes.find((lane) => lane.id === "alerts") ?? null,
        resume: () => void scheduler.resume("alerts"),
        letPlay: () => void catchUp.release("queues-setting"),
        startedBy: (event) => rules.list().some((rule) => rule.enabled && rule.triggers.some((trigger) => trigger.event === event)),
        volume: () => alertAudio.state().alertVolume,
        muted: () => alertAudio.state().muted,
        unmute: () => alertAudio.set({ muted: false }),
      },
      music: {
        has: () => musicPlayback.state().hasMusic,
        sentToStream: () => musicPlayback.state().sendToStream,
        fromWeb: () => musicPlayback.state().playingFrom === "web",
        send: () => music.setSendToStream(true),
        anyForStream: () => musicLibrary.standing().some((track) => track.label === "stream" && track.why === null && !track.excluded),
        async problemWith(params) {
          const step = musicActions.play.parse(params);
          const problem = musicActions.play.problem?.(step) ?? null;
          if (problem !== null || !("playlist" in step)) return problem;
          const tracks = await musicPlayback.playlistTracks(step.playlist);
          const name = musicPlayback.playlistNames().find((p) => p.id === step.playlist)?.name ?? "";
          if (tracks.length === 0) return `The playlist "${name}" is empty.`;
          return tracks.some((track) => musicPlayback.label(track) === "stream" && musicPlayback.whyNot(track) === null && !musicPlayback.excluded(track))
            ? null
            : `Nothing in the playlist "${name}" can be played on stream.`;
        },
        version: musicParts.toPlayVersion,
        routing: () => musicOutputs.routing(),
        hiddenScenes: () => musicObsSource?.state().hiddenScenes ?? [],
        sourceName: () => musicObsSource?.state().name ?? MUSIC_SOURCE_NAME,
        repair: async (scenes) => {
          const { ok, message } = await musicOutputs.repair(scenes);
          return ok ? null : (message ?? "The music couldn't be put right in OBS.");
        },
      },
      donations: () => donations.state().services,
      mixer: {
        carrying: () => mixer.carrying(),
        sound: (kind) => mixer.state().channels.find((channel) => channel.kind === kind) ?? null,
        programsReplaced: () => mixer.programsReplaced() && !mixer.state().channels.some((channel) => channel.kind === "app" || channel.kind === "rest"),
        unmute: (id) => mixer.update({ id, change: { muted: false } }),
        listen: (listener) => mixer.onInputs(listener),
        subscribe: (listener) => mixer.subscribe(listener),
      },
    },
    stream: streamStatus,
    clock,
    logger,
  });
  const shows = createShows({
    settings,
    engine,
    registry: actions,
    rule: (id) => rules.get(id) ?? undefined,
    playlist: (id) => musicPlayback.playlistNames().find((p) => p.id === id)?.name,
    obs,
    setStreaming: (on) => setStreaming(obs, on),
    panic,
    check: (show) => preshow.run(show, { starting: true }),
    startedAnyway: (showId) => preshow.startedAnyway(showId),
    // A rehearsal (D-47) never starts or ends the stream.
    testMode: () => testModeOn || rehearsal.active(),
    viewers: () => streamStats.state().viewers,
    windowOpen: () => {
      const open = windowsOpenNow();
      return open.dashboard || open.studio;
    },
    openWindow: () => windowLauncher.open(),
    note: (text) => activity.noteShow(text),
    clock,
    logger,
    // Decision record 55: "The show starts", "A part of the show starts" and "The show ends", for rules.
    bus,
    rehearsing: () => rehearsal.active(),
  });
  registerShowActions(actions, shows);
  // Decision 90: the layout open in the editor plays in OBS, without sound, while nothing is being streamed.
  const layoutDemo = assembleLayoutDemo(shared, {
    overlayLayout,
    sceneLayouts,
    obs,
    quiet: demoScenes,
    live: { now: () => streamStatus.state().state === "live", subscribe: (listener) => streamStatus.subscribe(() => listener()) },
    panic: { on: () => panicIsOn(panic.state()), subscribe: (listener) => panic.subscribe(() => listener()) },
    rehearsal,
    alerts,
    catalogue: { ...builtInCatalogue, ...animationLookups },
    card: (asked) => widgetLooks.cardFor(asked),
    nowPlaying: () => musicPlayback.settings().card,
    toPage: (event, page) => toOverlay(event, page),
    // Decision 93: and as Overlay layouts itself draws it, in any theme.
    drawing: {
      theme: () => overlayTheme.get().theme,
      ownThemes: () => ownThemes.list(),
      mainIn: (theme) => themeAlerts.mainIn(theme),
      live: (state, theme) => withLiveValues(state, { ...overlayTheme.get(), theme }),
      looks: widgetLooks.inTheme.looks,
      alertLook: widgetLooks.inTheme.alert,
    },
  });
  // Private warnings and the scene for ad breaks (D-45, S-42, S-48).
  const warnings = createWarnings({
    pretendMs: () => limits("pretendSilenceMs", WARNING_PRETEND_MS),
    settings,
    obs,
    pretendObs,
    microphone: preshow.microphone,
    stream: streamStatus,
    adBreak: adBreaks,
    mixer: { stopped: () => mixer.state().running === "stopped", subscribe: (listener) => mixer.subscribe(() => listener()) },
    panic: { on: () => panicIsOn(panic.state()), subscribe: (listener) => panic.subscribe(() => listener()) },
    rehearsal,
    show: {
      part: () => {
        const running = shows.state().running;
        const part = running
          ? settings
              .get(showsArea)
              .shows.find((s) => s.id === running.show)
              ?.parts.find((p) => p.id === running.part)
          : undefined;
        if (!running || !part) return null;
        const scene = firstPart({ parts: [part] }, (id) => rules.get(id) ?? undefined)?.scene ?? null;
        return { id: part.id, scene, endsAt: part.minutes === null ? null : running.partStartedAt + part.minutes * 60_000 };
      },
      subscribe: (listener) => shows.subscribe(() => listener()),
    },
    say: (text) => readAloud.say({ text, voice: null, speed: null, where: "here" }),
    voiceName: () => readAloud.state().usualVoice?.name ?? null,
    // Only a device chosen for ShowSteward to play to: never the default one, nor OBS monitoring (WARN4-1).
    listenDevice: () => {
      const music = musicPlayback.settings();
      return music.listenBy === "app" ? (music.listenDevice?.name ?? null) : null;
    },
    voiceChanged: (listener) => {
      readAloudChanged.add(listener);
      const offMusic = musicPlayback.onSettingsChange(() => listener());
      return () => {
        readAloudChanged.delete(listener);
        offMusic();
      };
    },
    voiceWindow: () => {
      const open = windowsOpenNow();
      return open.dashboard ? "dashboard" : open.studio ? "studio" : null;
    },
    message: (title, text, about) => void notifications.warn(title, text, about),
    onVoice: (voice) => {
      if (phase === "starting" || phase === "running") server.publish("warnings.voice", { voice });
    },
    onChange: (state) => {
      notifications.warningsOn(new Set(state.on.map(warningKey)));
      if (phase === "starting" || phase === "running") server.publish("warnings.state", state);
    },
    clock,
    schedule: systemSchedule,
    logger,
  });
  const startWarnings = (): (() => void) => {
    warnings.start();
    return () => warnings.stop();
  };
  // Raid welcome (D-46, S-43, O-27): the shoutout, hello, clip and open chat wait for one press.
  const raidWelcome = createRaidWelcome({
    settings,
    // S-45: the raid's moment in the recap says "You welcomed them". Recaps are made further down.
    onWelcomed: (raid) => recaps.welcomed(raid),
    bus,
    helix,
    eventSub,
    channel: () => {
      const { account } = twitch.state().broadcaster;
      return broadcasterId() !== null && account ? { id: account.userId, login: account.login, name: account.displayName || account.login } : null;
    },
    watchChannel: (listener) => twitch.subscribe(() => listener()),
    live: () => streamStatus.state().state === "live",
    chat,
    chatModes: moderation,
    // The clip's pause has its own name, so its end never resumes the streamer's pause (RAID4-16).
    alerts: {
      hold: () => scheduler.pause("alerts", "raid-clip"),
      letGo: () => scheduler.resume("alerts", "raid-clip"),
      playing: () => (scheduler.state().lanes.find((lane) => lane.id === "alerts")?.running.length ?? 0) > 0,
    },
    music: { duck: (reason, options) => music.duck(reason, options), restore: (reason) => music.restore(reason) },
    panic: { on: () => panicIsOn(panic.state()), subscribe: (listener) => panic.subscribe(() => listener()) },
    rehearsal,
    // What goes on stream with the clip is covered as the rest is (O-23, RAID4-10).
    cover: { text: (words) => chatFilters.cover.text(words), name: (name) => chatFilters.cover.name(name) },
    clipSource: obs ? createClipSource({ obs, memory: clipSourceMemory(settings, logger), logger }) : null,
    ...(obs
      ? {
          onObs: (listener: () => void) => {
            let was = obs.state().status;
            return obs.subscribe((now) => {
              if (now.status === was) return;
              was = now.status;
              listener();
            });
          },
        }
      : {}),
    accent: () => {
      const theme = overlayTheme.get();
      return theme.tweaks[theme.theme]?.accent ?? null;
    },
    time: (at) => new Date(at).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: settings.get(appArea).clock === "12h" }),
    note: (text, ok) => activity.noteRaid({ text, ok }),
    clock,
    schedule: systemSchedule,
    logger,
  });
  registerRaidWelcomeAction(actions, raidWelcome);
  const startRaidWelcome = (): (() => void) => {
    raidWelcome.start();
    return () => void raidWelcome.stop();
  };
  // Wheels (S-44, O-25): spun in the Alerts lane, drawn by the Wheel widget, "The wheel lands" for rules.
  const wheels = createWheels({
    random: deps.chanceForTests?.random,
    settings,
    requestPlay: scheduler.request,
    cannotShow: () => overlayLayout.cannotShow("wheel"),
    pageOpen: overlayPageReady,
    alertsWait: () => alertsWaitOf(scheduler.state().lanes.find((l) => l.id === "alerts")),
    // A redemption that couldn't spin: its points back, through the rewards module, for a reward ShowSteward made (WHEEL4-2).
    refund: async ({ rewardId, redemptionId }) => {
      const page = await rewards.handlers["rewards.list"]({});
      if (page.status !== "ready") return { kind: "failed", reason: page.message ?? "Twitch couldn't be asked just now." };
      if (!page.rewards.find((r) => r.id === rewardId)?.madeHere) return { kind: "not-ours" };
      const { done } = await rewards.handlers["rewards.resolve"]({ rewardId, ids: [redemptionId], status: "canceled" });
      return done > 0 ? { kind: "refunded" } : { kind: "done-already" };
    },
    note: (line) => activity.noteWheel(line),
    renamed: (from, wheel) => void followWheelRename({ rules, settings, logger }, from, wheel.id),
    // A pretend spin's line is only listed, so what is said is always real.
    say: (wheel, text, replyTo, typed) => replyInChat({ id: `wheel:${wheel.id}`, name: wheel.name }, text, replyTo, typed, false),
    bus,
    rehearsal,
    streamer: () => {
      const b = twitch.state().broadcaster;
      return b.status === "signed-in" && b.account ? { id: b.account.userId, login: b.account.login, displayName: b.account.displayName } : null;
    },
    watchChannel: (listener) => twitch.subscribe(() => listener()),
    words: commandWords,
    followerCheck,
    clock,
    schedule: systemSchedule,
    logger,
  });
  actions.register(wheels.action);
  // Its stop gives back the points of paid spins still waiting, so closing waits for it (WHEEL4-2).
  const startWheels = (): (() => Promise<void>) => {
    wheels.start();
    return () => wheels.stop();
  };
  // S-45 and O-26: what each stream was, and who is in its end credits.
  const recaps = createRecaps({
    settings,
    // S-45's Post to Discord, by hand (S-47), and what is on its way. Discord is made further down; this is only called later.
    discord: {
      ready: () => discord.state().hook !== null,
      autoPosts: () => discord.state().posts.recap.on,
      postRecap: (recap, recapId) => {
        const sent = discord.postRecap(recap, { byHand: true, recapId });
        return sent.ok ? Promise.resolve() : Promise.reject(new Error(sent.reason));
      },
      waiting: () => discord.recapsWaiting(),
    },
    bus,
    stream: streamStatus,
    viewers: () => streamStats.state().viewers,
    title: () => channelMemory.current()?.title ?? null,
    category: () => streamStats.state().category,
    shows,
    music: {
      now: () => {
        const playing = musicPlayback.state();
        if (playing.status !== "playing" || !playing.onStream || !playing.track) return null;
        const { provider, id, title, artist } = playing.track;
        return { key: `${provider}:${id}`, title, artist };
      },
      subscribe: (listener) => music.subscribe(listener),
    },
    markers: { add: (note) => streamInfo.addMarker(note, { own: true }), onMarker: (listener) => streamInfo.onMarker(listener) },
    // S-01's last stream line: alerts that played on stream, and the streamer's own commands used.
    plays: {
      onAlert: (listener) =>
        scheduler.onOutcome((o) => {
          if (o.lane === "alerts" && o.outcome === "played" && !o.test && o.alert === true) listener();
        }),
      onCommand: (listener) =>
        engine.subscribe((a) => {
          if (a.type === "fired" && a.rule.kind === "command" && !a.test && a.replay !== true && a.rehearsal !== true) listener();
        }),
    },
    // The same people Regulars leaves out: the streamer, their bot account and the well-known chat bots.
    neverCounted: (person) => seenChatters.neverFirstTime(person) !== null,
    note: (text) => activity.noteDiscord(text),
    helix,
    rehearsal,
    notify: (title, text) => tray?.notify(title, text, false),
    publicName: (name) => onStream.words.name(name),
    clock,
    schedule: systemSchedule,
    logger,
  });
  const startRecaps = (): (() => void) => {
    recaps.start();
    return () => recaps.stop();
  };
  // Regulars (D-48, S-46): who chats, when they were last here, and the streamer's notes. Only on this PC.
  const regulars = createRegulars({
    settings,
    logger,
    clock,
    channel: broadcasterId,
    stream: () => {
      const last = settings.get(streamStatusArea).last;
      return streamStatus.state().state === "live" && last !== null && last.channel === broadcasterId() ? last.since : null;
    },
    neverCounted: (person) => seenChatters.neverFirstTime(person) !== null,
    knownBefore: (userId) => seenChatters.seen(userId),
    // Decision 68: "Delete everything about them" takes them out of giveaway History too (lesson 155).
    forgetChatter: (userId) => {
      seenChatters.forgetOne(userId);
      void giveaways.forgetViewer(userId);
    },
    // S-46 "Won a giveaway".
    giveawayWinners: () => giveaways.winnerIds(),
    watchChannel: (listener) => twitch.subscribe(() => listener()),
    rehearsal,
    activity,
    // [63 viewers] Watch time from Twitch's list of who is in chat, the one viewer points use; roles in commands and rules.
    chatters: () => moderation.chattersToCount(),
    roleUsedBy: (roleId) => {
      const used = roleUsedBy(rules.list(), roleId);
      const commands = [...used.commands, ...builtinCommands.usesRole(roleId), ...(quotes.usesRole(roleId) ? ["!quote add"] : [])];
      return { ...used, commands };
    },
    dropRole: async (roleId) => {
      await dropRoleFromRules(rules, roleId);
      await builtinCommands.dropRole(roleId);
      await quotes.dropRole(roleId);
    },
  });
  const viewerGames = assembleViewerGames(shared, {
    files: fs,
    twitch,
    helix,
    broadcasterId,
    rehearsal,
    activity,
    engine,
    scheduler,
    chat,
    chatPins,
    moderation,
    replyInChat,
    overlayLayout,
    streamStatus,
    followerCheck,
    commands,
    commandWords,
    sounds,
    alerts,
    wheels,
    regulars,
    rewards: () => rewards,
    donationCurrency,
  });
  const { points, games, giveaways } = viewerGames;
  /** S-47: a stream added, moved or cancelled from ShowSteward, for Discord. Twitch has taken the change by the time it is told. */
  const scheduleToDiscord = {
    startOf(form: ScheduleForm): number {
      const zone = twitchSchedule.state().zone;
      return form.weekly ? nextWeekly(form.weekday, form.time, zone, clock.now().getTime()) : instantOf(form.date, form.time, zone);
    },
    tell(change: ScheduleChange, s: { title: string; category: { name: string } | null; weekly: boolean }, startsAt: number | null): void {
      discord.scheduleChanged({ change, title: s.title, category: s.category?.name ?? "", startsAt, weekly: s.weekly });
    },
    /** Only a new day or time is a move: a new title alone isn't posted. */
    moved(was: ScheduleStream, form: ScheduleForm): boolean {
      if (was.weekly !== form.weekly) return true;
      if (!form.weekly) return instantOf(form.date, form.time, twitchSchedule.state().zone) !== was.startsAt;
      const at = wallTime(was.startsAt, twitchSchedule.state().zone);
      return at.weekday !== form.weekday || at.time !== form.time;
    },
  };
  // Discord posts (S-47). Told of each stream, clip, schedule change and recap; nothing waits for it.
  const discord = createDiscord({
    settings,
    secrets,
    registerSecret: (value) => diagnostics.registerSecret(value),
    http: deps.discordHttp ?? createFetchHttpClient({ timeoutMs: 15_000 }),
    base: baseOf(deps.discord ?? "off", DISCORD_API),
    rehearsal,
    channel: () => {
      const b = twitch.state().broadcaster;
      if (b.status !== "signed-in" || !b.account) return null;
      const shown = channelMemory.current();
      return { name: b.account.displayName, login: b.account.login, title: shown?.title ?? "", category: shown?.category?.name ?? "" };
    },
    liveNow: async () => {
      const id = broadcasterId();
      if (!id) return null;
      const { body } = await helix.request<{ data?: { user_id?: unknown; title?: unknown; game_name?: unknown; thumbnail_url?: unknown }[] } | null>(
        "broadcaster",
        {
          path: "streams",
          query: { user_id: id },
        },
      );
      const row = body?.data?.find((r) => r.user_id === id);
      if (!row) return null;
      const text = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
      return { title: text(row.title, 300), category: text(row.game_name, 200), picture: text(row.thumbnail_url, 500) || null };
    },
    stream: () => {
      // Not known yet (just started, or signed in a moment ago) is not "not live": the post that you went live waits (DISC4-4).
      if (streamStatus.state().state === "unknown") return "checking";
      const last = settings.get(streamStatusArea).last;
      return streamStatus.state().state === "live" && last && last.endedAt === null ? { channel: last.channel, since: last.since } : null;
    },
    note: (text) => activity.noteDiscord(text),
    // S-45: the recap says when Discord took its post, so it isn't posted twice by itself.
    recapPosted: (recapId, at) => recaps.posted(recapId, at),
    clock,
    logger,
  });
  // Decision record 34 (S-17-discord): the Post to Discord step, in rules and commands.
  actions.register(discord.stepAction);
  // Rehearsal (D-47): the running order with a pretend audience. What it changes is shown and never saved;
  // the keeper puts back only what an older ShowSteward took down before it closed in one.
  const lights = assembleLights(shared);
  const { hue, homeAssistant } = lights;
  const rehearsalRun = createRehearsalRun({
    rehearsal,
    bus,
    stopPretend: () => {
      // What the rehearsal set going that still waits in the queues, held or kept for the next stream too, is left
      // out first, so each says it was left from the rehearsal rather than "its rule was stopped" (D-47).
      const left = scheduler.endRehearsal();
      void engine.endRehearsal();
      // Decision 68: a giveaway or a Coins raffle the rehearsal ran ends with it (lesson 139).
      void giveaways.endRehearsal().catch((err: unknown) => logger.warn("the rehearsal's giveaway didn't end well", { error: String(err) }));
      games.endRehearsal();
      return left;
    },
    pretendWarning: (kind) => warnings.pretend(kind),
    settings,
    keeper: createRehearsalKeeper({
      settings,
      areas: [overlayLatestArea, overlayEventsArea, streamTopsArea, twitchGoalsArea],
      overlay: overlayLayout,
      logger,
    }),
    shows,
    live: () => {
      if (streamStatus.state().state === "live") return true;
      const state = obs?.state();
      return state?.status === "connected" && state.readings?.streaming === true;
    },
    onLive: (listener) => {
      const stops = [streamStatus.subscribe(listener), ...(obs ? [obs.subscribe(listener)] : [])];
      return () => stops.forEach((stop) => stop());
    },
    alerts: scheduler,
    commands: () => [
      ...rules
        .list()
        .filter((r) => r.enabled && r.kind === "command")
        .flatMap((r) => ruleWords(r).map((w) => `!${w}`)),
      ...counters
        .list()
        .filter((c) => c.chat.enabled)
        .map((c) => `!${c.chat.command}`),
      // The wheels' commands too, so a rehearsal tries !spin, its wait and its "who" (WHEEL4-8).
      ...wheels.commands(),
      // S-52: !quote, which keeps nothing a pretend viewer adds.
      ...quotes.commands(),
    ],
    currency: donationCurrency,
    note: (text) => activity.noteShow(text),
    clock,
    logger,
    random: deps.chanceForTests?.random,
  });
  // The Twitch schedule (D-44, S-40, S-41, O-24; decision record 56).
  const twitchSchedule = createTwitchSchedule({
    helix,
    broadcasterId,
    hasFeature: (feature) => twitch.hasFeature("broadcaster", feature),
    broadcasterType: () => twitch.state().broadcaster.broadcasterType ?? null,
    settings,
    live: () => {
      const { state } = streamStatus.state();
      return state === "unknown" ? null : state === "live";
    },
    lastStream: (channel) => {
      const { last } = settings.get(streamStatusArea);
      return last?.channel === channel ? last.since : null;
    },
    channel: () => channelMemory.current(),
    streamInfo,
    shows: { ids: () => shows.state().shows.map(({ show }) => show.id), pickDue: (id) => shows.pickDue(id) },
    zone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    clock,
    logger,
  });
  /** Why a play asked for now could not be seen. One the panic button holds is played after its Undo. */
  const notOnStream = (what: "alerts" | "effects" | "sounds"): string | null => overlayLayout.notOnStream(what, scheduler.panicHeld() !== null);
  const remote = assembleRemote(shared, {
    mixer,
    obs,
    rehearsing: () => rehearsal.active(),
    serving: () => phase === "starting" || phase === "running",
    windowLauncher,
    rules,
    ruleRunName,
    activity,
    counters,
    animationLibrary,
    animationLookups,
    catchUp,
    overlayLayout,
    streamStats,
    engine,
    callCore,
    panic,
    shows,
    warnings,
    wheels,
    games,
    giveaways,
    music: musicParts,
  });
  const { remoteRunner, remoteChoices, remoteState, hotkeys, deck } = remote;
  // X-08: notices routed by the streamer's preferences; system ones go through the tray while no window is open.
  const streamLive = () => {
    const state = streamStatus.state();
    return state.state === "live" ? { live: true, startedAt: state.startedAt } : { live: state.state === "offline" ? false : null, startedAt: null };
  };
  const notifications = createNotifications({
    settings,
    bus,
    live: () => streamLive().live === true,
    windowOpen: () => {
      const open = windowsOpenNow();
      return open.dashboard || open.studio;
    },
    queues: () => scheduler.state(),
    publish: (notice) => server.publish("notifications.notice", notice),
    system: (notice) => tray?.notify(notice.title, notice.text, notice.sound),
    systemGone: (title) => tray?.notifyGone(title),
    clock,
    logger,
  });
  // X-06: settings that could not be read at start-up, and the streamer's choice about them.
  const startupReport = createStartupReport({
    settings,
    logger,
    onFresh: async (areas) => {
      if (areas.includes(rulesArea.name)) await starterRules.install({ afresh: true });
    },
  });
  let liveTimer: ReturnType<typeof setInterval> | null = null;
  let testLineSerial = 0;
  const healthReport = (): HealthReport => toHealthReport(deps.healthForTests?.(diagnostics.health()) ?? diagnostics.health(), clock.now());
  const overlayAddress = (): OverlayAddress | null => overlay?.address() ?? null;

  /** Saves everything that is kept in memory for a while. Each part on its own: one that fails leaves the others. */
  const saveAll = async (): Promise<void> => {
    await musicParts.savePlace();
    await Promise.all([
      steps.stop("Counters", () => counters.stop()),
      steps.stop("Rule counts", () => ruleStats.flush()),
      steps.stop("Who has chatted", () => seenChatters.flush()),
      steps.stop("Regulars", () => regulars.flush()),
      steps.stop("Viewer points", () => points.flush()),
      steps.stop("Activity", () => activity.flush()),
      steps.stop("Recaps", () => recaps.flush()),
      steps.stop("Assistants' activity", () => assistants.flush()),
    ]);
    await steps.stop("Settings", () => settings.flush());
  };

  /** The Core stopped after an error, or for a restore, with no window process to start it again: one is started, once. */
  let startAgainOnceStopped = false;
  const startAgainNow = (): void => {
    if (!startAgainOnceStopped) return;
    startAgainOnceStopped = false;
    windowLauncher.open("background");
  };

  /** Windows is signing out or shutting down (REL-21): what is saved after a while is saved now. Nothing is stopped, as it may yet be called off. */
  const saveNow = async (): Promise<void> => {
    if (phase !== "running") return;
    await Promise.all([
      // While OBS is still there: opened tomorrow without ShowSteward, it has to have the microphone.
      steps.stop("The mixer", () => mixer.sessionEnding()),
      steps.stop("Rule counts", () => ruleStats.flush()),
      steps.stop("Who has chatted", () => seenChatters.flush()),
      steps.stop("Regulars", () => regulars.flush()),
      steps.stop("Viewer points", () => points.flush()),
      steps.stop("Activity", () => activity.flush()),
      steps.stop("Recaps", () => recaps.flush()),
      steps.stop("Assistants' activity", () => assistants.flush()),
    ]);
    await steps.stop("Settings", () => settings.flush());
  };

  const stopCore = (options: { failed?: boolean } = {}): Promise<void> => {
    stopping ??= (async () => {
      await starting?.catch(() => undefined); // a stop during start-up waits for it
      // A start that failed after settings opened leaves modules running ("starting"): they are stopped too.
      if (phase !== "running" && !(phase === "starting" && settingsOpen)) {
        phase = "stopped";
        return;
      }
      // After an error, a window process starts the Core again; with every window closed there is none to do it.
      const startAgain =
        !windows.running() &&
        (startAgainAfterStop || (options.failed === true && phase === "running" && clock.now().getTime() - startedAt!.getTime() >= START_AGAIN_AFTER_MS));
      startAgainOnceStopped = startAgain;
      phase = "stopping";
      tray?.stopping();
      // Window processes close their windows and exit; the event goes out before the server closes.
      // Not after an error: the window process then starts the Core again.
      if (!options.failed) server.publish("app.stopping", {});
      const { step } = createClosing(steps, (what) => logger.warn(`${what} took too long to stop; carrying on without it`));
      // Saved first, as closing can take longer than the process is given (main.ts), and again at the end.
      await saveAll();
      if (healthTimer) clearInterval(healthTimer);
      if (liveTimer) clearInterval(liveTimer);
      // First, while the alerts and the settings still work: what arrives from here on is collected at the next start.
      await step("Donations", () => donationParts.stop());
      await step("Notifications", () => notifications.stop());
      await step("The tray icon", () => tray?.stop());
      // Before the engine cancels its step: what a part had under way is then kept as cut short, and offered at the next start.
      await step("The running order", () => shows.stop());
      // Before the parts its rules use close: a step cut off now still has them, and says it was stopped, not that it failed.
      if (engineStarted) await step("The rule engine", () => engine.stop());
      // At the same time, and before anything else can use up the time (REL-07):
      await Promise.all([
        // What the room can hear: the streamer's own microphone is unmuted in OBS, and then the mixer's engine stops.
        step("The mixer", () => mixer.stop(), PUT_BACK_MS),
        // LIGHT5-1: lights a step was to put back later go back now, before the cleanups below close the links to them
        // (each module also does it first in its own stop, and leaves what it couldn't reach for the next start).
        step("Lights to put back", () => lights.putBack(), PUT_BACK_MS),
        // Cancelled runs may still be putting things back in OBS (a source shown for a time); then the filters and
        // sources a rule was to put back later go back.
        (async () => {
          await step("Running rules", () => engine.settled(), PUT_BACK_MS / 2);
          await step("Things to put back in OBS", () => obsRestores.flush(PUT_BACK_MS / 2), PUT_BACK_MS / 2);
        })(),
      ]);
      for (const cleanup of cleanups.splice(0)) await step("A part of ShowSteward", cleanup);
      if (commandsStarted) await step("Commands", () => commands.stop());
      await step("The panic button", () => panic.stop());
      await step("The alert queue", () => scheduler.stop());
      await step("Media imports", () => imports.stop());
      // Ends the Windows voices helper and lets the speech model go.
      await step("Read aloud", () => readAloud.stop());
      // Again, for what the parts above left to put back as they stopped.
      await step("Things to put back in OBS", () => obsRestores.flush());
      await step("OBS", () => obs?.stop());
      if (overlayLayoutStarted) await step("The overlay layout", () => overlayLayout.stop());
      await step("Alerts from Twitch", () => twitchEvents.stop());
      await step("Chat filters", () => chatFilters.stop());
      await step("Chat", () => chat.stop());
      await step("Moderation", () => moderation.stop());
      await step("AutoMod", () => automod.stop());
      await step("Shield mode", () => shieldMode.stop());
      await step("Shared chat", () => sharedChat.stop());
      await step("Chat pictures", () => chatPictures.stop());
      await step("Ad breaks", () => adBreaks.stop());
      await step("Stream numbers", () => streamStats.stop());
      await step("Live events", () => eventSub.stop());
      await step("Stream status", () => streamStatus.stop());
      await step("Twitch", () => twitch.stop());
      if (assistantsStarted) await step("AI assistants", () => assistants.stop());
      await step("Hotkeys", () => remote.stopHotkeys());
      if (remote.apiStarted()) await step("Remote controls", () => remote.stopApi());
      await step("Plex", () => plex.stop());
      await step("Your music folders", () => musicFolders.stop());
      await step("The music library", () => musicLibrary.close());
      await step("The overlay server", () => overlay?.stop());
      // Together: a pack's animations and files wait in the animation imports' line.
      await step("Imports", () => Promise.all([commandPackFiles.stop(), animationPackages.stop(), gameLayouts.files.stop()]));
      await saveAll();
      await steps.stop("Your alerts in your themes", () => themeAlerts.stop());
      await steps.stop("Animations", () => animationLibrary.stop());
      await steps.stop("Rule counts", () => ruleStats.stop());
      await steps.stop("Who has chatted", () => seenChatters.stop());
      await steps.stop("Activity", () => activity.stop());
      await steps.stop("Settings", () => settings.flush());
      await steps.stop("core.json", () => Promise.all([readyFile, startingFile].map((file) => rm(file, { force: true }))));
      // Last: while it listens, no other Core can open these files (it is the single-instance lock).
      await steps.stop("The connection to windows", () => server.close());
      startAgainNow();
      logger.info("Core stopped");
      await diagnostics.close();
      phase = "stopped";
    })();
    return stopping;
  };

  const donationParts = assembleDonations(shared, {
    charities,
    rules,
    engine,
    scheduler,
    regulars,
    activity,
    alertsNotOnStream: () => notOnStream("alerts"),
    stream: streamStatus,
    internetWorks: () => eventSub.state().state === "connected",
    twitchToken: () =>
      typeof deps.relay === "object" && deps.relayTwitchToken ? Promise.resolve(deps.relayTwitchToken) : twitch.getAccessToken("broadcaster"),
  });
  const { donations } = donationParts;
  // Channel point rewards (S-14, S-15, X-12): Twitch's Channel Points API with the channel account,
  // and each reward's rule in step with S-15's "What happens".
  const rewardOrder = createRewardOrder({ settings, logger });
  const rewards = createRewards({
    helix,
    broadcasterId,
    rules,
    order: rewardOrder,
    stats: ruleStats,
    lookups: animationLookups,
    // Decision 66: a sound's reward says "Plays the sound #name".
    soundFor: (rewardId) => sounds.soundFor(rewardId),
    clock,
    logger,
  });

  // The mod view's desk (decision record 64): what each mod's action and question does, through the same methods as the
  // windows. The link (`modView`) takes it as its desk.
  const modDesk = createModDesk({
    call: callCore,
    activity,
    wheels,
    games,
    giveaways,
    points,
    quotes,
    regulars,
    chatFilters,
    rules: (id) => {
      const rule = rules.get(id);
      return rule ? { id: rule.id, name: ruleRunName(rule), actions: rule.actions } : null;
    },
    show: () => shows.now(),
    deck: () => deck.get(),
    runner: remoteRunner,
    chat: {
      entries: () => chatPanel.log().entries,
      subscribe: (listener) => chatPanel.start({ state: () => undefined, log: listener }),
    },
    mixer,
    streamer: () => {
      const { account } = twitch.state().broadcaster;
      return account ? { login: account.login, name: account.displayName || account.login } : null;
    },
    live: () => streamStatus.state().state === "live",
    watch: [
      { views: ["stream"], subscribe: (listener) => polls.subscribe(() => listener()) },
      { views: ["live"], subscribe: (listener) => shows.subscribe(() => listener()) },
      { views: ["live", "activity"], subscribe: (listener) => scheduler.subscribe(() => listener()) },
      { views: ["live"], subscribe: (listener) => counters.subscribe(() => listener()) },
      { views: ["live"], subscribe: (listener) => panic.subscribe(() => listener()) },
      // Read aloud paused or resumed from the dashboard, a deck or another mod (MV-08).
      {
        views: ["live"],
        subscribe: (listener) => {
          readAloudChanged.add(listener);
          return () => void readAloudChanged.delete(listener);
        },
      },
      { views: ["rewards", "home"], subscribe: (listener) => rewards.subscribe(() => listener()) },
      { views: ["chat"], subscribe: (listener) => shieldMode.subscribe(() => listener()) },
    ],
    clock,
    logger,
  });
  deps.modDeskForTests?.(modDesk);
  // The mod view's link (decision record 64): who may ask (Twitch's list of mods and S-55's choices), the relay, the
  // pages, held changes and copies. Twitch for it goes through a port: the streamer's own sign-in, or in a test copy
  // the relay's Twitch stand-in (SHOWSTEWARD_MODVIEW_TWITCH).
  const modViewTwitch = deps.modViewTwitch
    ? createStandInTwitch({ url: deps.modViewTwitch, clock, logger })
    : createModViewTwitch({ auth: twitch, http, clock, logger, eventSub });
  const modView = createModViewLink({
    settings,
    secrets,
    registerSecret: (value) => diagnostics.registerSecret(value),
    desk: modDesk,
    twitch: modViewTwitch,
    relay: deps.relay ?? "off",
    relayOnline: deps.relayOnline ?? RELAY_ONLINE.modView,
    live: () => {
      const status = streamStatus.state();
      if (status.state !== "live") return null;
      const stats = streamStats.state();
      return { since: status.startedAt, category: stats.category ?? "", viewers: stats.viewers ?? 0 };
    },
    subscribeLive: (listener) => streamStatus.subscribe(() => listener()),
    switchedOn: createSwitchedOn({ settings, features: featureParts.features, twitch }),
    clock,
    logger,
  });

  /** An animation sent as a test. One the layout on stream has no place for is refused in plain words (decision record 47), not sent and lost. */
  const publishTest = (event: StreamEvent) => {
    const lane = event.type === ANIMATION_FEED_EVENTS.play ? (event.payload as { lane?: AnimationLane }).lane : undefined;
    const problem = lane && overlayLayout.notOnStream(lane);
    if (problem) throw new Error(problem);
    return toOverlay(event) ?? undefined;
  };
  /** The same for a replay: a play that would show on the overlay is not started again while it can't be seen there. */
  const cannotReplay = (jobId: string): string | null => {
    const source = scheduler.sourceOf(jobId);
    if (source?.ruleId.startsWith("sound-")) return notOnStream("sounds");
    const rule = source && rules.get(source.ruleId);
    if (!rule) return null;
    const names = actionNamesIn(rule.actions);
    if ((source.lane === "alerts" || source.lane === "effects") && names.includes(ANIMATION_ACTION_NAME)) return notOnStream(source.lane);
    return names.some((name) => name === SOUND_ACTION_NAME || name === READ_ALOUD_ACTION) ? notOnStream("sounds") : null;
  };
  // Decision 67: scheduled backups to a folder the streamer picks, and whole restores. The password is in the secure store.
  const backupSignIns = (): BackupSignIn[] => {
    const area = <T>(name: string): T | null => {
      try {
        return settings.get<T>(name);
      } catch {
        return null;
      }
    };
    const used = new Set<string>();
    if (twitch.state().broadcaster.account) used.add("twitch");
    if (area<{ found?: boolean }>("obs")?.found) used.add("obs");
    if (area<{ account?: unknown }>("plex")?.account) used.add("plex");
    for (const service of donations.state().services) if (service.status !== "off") used.add(service.provider);
    if (area<{ hook?: unknown }>("discord")?.hook) used.add("discord");
    if (area<{ bridge?: unknown }>("hue")?.bridge) used.add("hue");
    if (area<{ address?: unknown }>("home-assistant")?.address) used.add("home-assistant");
    return BACKUP_SIGN_INS.filter((name) => used.has(name));
  };
  /** X-22: the services signed in now, each by its own state (backups/signed-in.ts). */
  const backupSignedInNow = async (): Promise<BackupSignIn[]> =>
    signedInNow({
      twitch: twitch.state(),
      plex: plex.state(),
      donations: donations.state(),
      discord: discord.state(),
      discordAddressKept: await discord.addressKept(),
      hue: hue.state(),
      homeAssistant: homeAssistant.state(),
    });
  const backups = createBackups({
    dataRoot: deps.dataRoot,
    settings,
    areas,
    secrets,
    registerSecret: (value) => diagnostics.registerSecret(value),
    clock,
    logger,
    appVersion: deps.app.version,
    channel: () => twitch.state().broadcaster.account?.login ?? "",
    // Stream status is the one place that decides "live" (lesson 156); a rehearsal is not a stream, but runs wait for it too.
    onAir: () => (streamStatus.state().state === "live" ? "live" : rehearsal.active() ? "rehearsal" : null),
    droppingFrames: () => losingFrames(obs?.state().warnings ?? []),
    signIns: backupSignIns,
    publishState: (state) => server.publish("backups.state", state),
    publishAfterRestore: (walk) => server.publish("backups.afterRestore", walk),
    publishRestart: (reason) => {
      if (windows.running()) return server.publish("backups.restartAsked", { reason });
      // With every window closed there is no window process to stop and start the Core: it closes, and starts one that does (REL-19).
      logger.info("no window process is running, so ShowSteward closes and starts again by itself to finish a restore", { reason });
      startAgainAfterStop = true;
      requestQuit();
    },
    note: (line) => activity.noteBackup(line),
    toast: (title, text) => void notifications.notify("connection", "warning", title, text),
    ...(deps.backupPlaces !== undefined ? { places: deps.backupPlaces } : {}),
  });
  /** A restore staged before the last stop, put in place before the settings were opened (startOnce). */
  let restoreApplied: ApplyResult | null = null;
  // S-02 Profiles: the set-up in use and the others kept beside it. Using another asks first while live, or while a
  // running order, a giveaway, a heist or a backup runs, and stops only what the yes allowed.
  const profiles = createProfiles({
    settings,
    clock,
    logger,
    running: {
      live: () => streamLive().live === true,
      rehearsing: () => rehearsal.active(),
      show: () => {
        const now = shows.state();
        const id = now.running?.show ?? (now.starting ? now.picked : null);
        if (id === null) return null;
        return now.shows.find((entry) => entry.show.id === id)?.show.name ?? "under way";
      },
      giveaway: () => {
        const now = giveaways.isOpen() ? giveaways.state().now : null;
        return now ? { name: now.name, cancel: giveawayCancelWords(now).body } : null;
      },
      heist: () => games.heistRunning(),
      backup: () => backups.running(),
      // Each puts its parts in one after another, into whichever set-up is in use by then.
      importing: () => settingsImporter.busy() || commandPackFiles.importing() || animationPackages.importing() || gameLayouts.files.importing(),
    },
    stops: {
      show: () => shows.endForProfile(),
      giveaway: async () => {
        if (!giveaways.isOpen()) return;
        const done = await giveaways.cancel();
        if (!done.ok) throw new Error(`The giveaway was not cancelled: ${done.reason}`);
      },
      heist: () => games.callOffHeist(),
      backup: async () => {
        await backups.stopRun();
      },
    },
    // How often each rule ran is saved a while after; everything else in a set-up is in the settings at once.
    flush: () => ruleStats.flush(),
  });
  // The files a profile not in use plays or shows can't be deleted from under it (lesson 25).
  assets.addUsageSource(() => (settingsOpen ? profiles.assetUses() : []));
  // And the animations they play, or that one of their themes picks: they count as used ("Friday night (profile not in
  // use)") and can't be deleted.
  animationLibrary.addProfileUses(() => (settingsOpen ? profiles.animationUses() : []));
  diagnostics.registerHealth("whole copies to a folder", () =>
    settingsOpen ? backups.health() : { state: "off", off: "waiting", reason: "Waiting for the settings to be read." },
  );
  const twitchManage = createTwitchManageHandlers({ helix, broadcasterId, logger });
  // D-11 to D-13: raiding out. Starting and cancelling go through it, for the drawer and the assistants alike.
  const raids = createRaids({
    settings,
    helix,
    channel: () => {
      const { account } = twitch.state().broadcaster;
      return broadcasterId() !== null && account ? { id: account.userId, login: account.login, name: account.displayName || account.login } : null;
    },
    watchChannel: (listener) => twitch.subscribe(() => listener()),
    manage: { start: (params) => twitchManage["raids.start"](params), cancel: () => twitchManage["raids.cancel"]() },
    bus,
    rehearsal,
    clock,
    schedule: systemSchedule,
    logger,
    ...(deps.fetchPicture ? { fetchPicture: deps.fetchPicture } : deps.http ? {} : { fetchPicture: createPictureFetcher() }),
  });
  const handlers: AppMethodHandlers = {
    ...createStatusHandlers({
      clock,
      appVersion: deps.app.version,
      startedAt: () => startedAt,
      running: () => phase === "running",
      windowsOpen: deps.windowsOpen ?? (() => windows.current()),
      overlay: overlayAddress,
      overlayPage: overlayPageOpen,
      quit: () => {
        logger.info("Quit requested over IPC");
        requestQuit();
      },
      quitHeard: quitAsker.heard,
      reportWindows: (report) => {
        windows.report(report);
        musicOutputs.changed();
      },
      windowFault: (fault) => steps.windowFault(fault),
    }),
    ...createSettingsHandlers(settings),
    ...createTwitchHandlers(twitch),
    ...createTwitchConnectionHandlers(eventSub),
    ...createStreamInfoHandlers({ info: streamInfo, builtins: builtinCommands, goals: twitchGoals }),
    ...createObsHandlers(obs, obsRestores),
    ...createObsControlHandlers(obs, recording),
    ...createChatHandlers(chat, chatPanel),
    "chat.moderate": (params) => moderation.moderate(params),
    "chat.getSettings": () => moderation.settings(),
    "chat.getChatters": () => moderation.chatters(),
    "chat.getUser": ({ user }) => moderation.user(user),
    "automod.answer": (params) => automod.answer(params),
    "chat.pin": ({ messageId }) => chatPins.pin(messageId),
    "chat.unpin": () => chatPins.unpin(),
    "chat.getPinned": () => chatPins.state(),
    "chatHighlight.show": ({ messageId }) => chatHighlight.show(messageId),
    "chatHighlight.hide": () => ({ hidden: chatHighlight.hide() }),
    "chatHighlight.get": () => chatHighlight.state(),
    "shield.get": () => shieldMode.state(),
    "shield.set": ({ on }) => shieldMode.set(on),
    "panic.get": () => panic.state(),
    "panic.press": ({ from }) => panic.press(from),
    "panic.undo": ({ from }) => panic.undo(from),
    "panic.putBack": ({ id }) => panic.putBack(id),
    "panic.retry": ({ id }) => panic.retry(id),
    "panic.setDropHeld": ({ on }) => panic.setDropHeld(on),
    "panic.close": () => panic.close(),
    "panic.saveSettings": ({ settings: next }) => panic.saveSettings(next),
    ...createChatFiltersHandlers(chatFilters),
    ...createShowsHandlers(shows),
    ...createPreshowHandlers(preshow),
    ...createScheduleHandlers(twitchSchedule),
    ...createWarningsHandlers(warnings),
    ...createRaidWelcomeHandlers(raidWelcome),
    ...createWheelsHandlers(wheels),
    ...createRecapsHandlers(recaps),
    ...createRegularsHandlers(regulars),
    ...viewerGames.handlers,
    ...createDiscordHandlers(discord),
    // S-47: these three take the place of the schedule's own, above, and tell Discord once Twitch has the change.
    "schedule.add": async ({ form }) => {
      const result = await twitchSchedule.add(form);
      if (result.ok) scheduleToDiscord.tell("added", form, scheduleToDiscord.startOf(form));
      return result;
    },
    "schedule.change": async ({ was, form, move }) => {
      const result = await twitchSchedule.change(was, form, move);
      if (result.ok && scheduleToDiscord.moved(was, form)) scheduleToDiscord.tell("moved", form, scheduleToDiscord.startOf(form));
      return result;
    },
    "schedule.cancel": async ({ id, startsAt }) => {
      const result = await twitchSchedule.cancel(id, startsAt);
      // The cancelled stream's title is on its week, which the cancel has just read back.
      if (result.ok)
        void twitchSchedule
          .week(mondayOf(wallTime(startsAt, result.state.zone).date))
          .then((week) => {
            const stream = week.streams.find((s) => s.id === id && s.startsAt === startsAt);
            // One week is cancelled, of a weekly stream too (Twitch cancels only the next one): Discord is told that day, not the series (DISC4-1).
            if (stream) scheduleToDiscord.tell("cancelled", { ...stream, weekly: false }, startsAt);
          })
          .catch(() => logger.warn("could not tell Discord of a cancelled stream"));
      return result;
    },
    "schedule.remove": async ({ was }) => {
      const result = await twitchSchedule.remove(was);
      if (result.ok) scheduleToDiscord.tell("removed", was, was.startsAt);
      return result;
    },
    ...lights.handlers,
    ...widgetLooks.handlers,
    ...createRehearsalHandlers(rehearsalRun),
    "chat.getShared": () => sharedChat.state(),
    "chat.setShowOthers": ({ show }) => sharedChat.setShowOthers(show),
    "chat.getSharedPicture": async ({ id }) => ({ picture: await sharedChat.picture(id) }),
    "chat.getPicture": (request) => chatPictures.get(request),
    ...createCommandsHandlers(commands, (steps) => actions.check(steps)),
    ...commandPacks.handlers,
    ...obsSetup.handlers,
    ...featureParts.handlers,
    ...createObsSourceHandlers(obsSources, obs, sourceKeeper, obsLauncher, overlayPageReady),
    ...createObsBuildHandlers(obsBuilder),
    // S-O01 and S-O03: the overlay theme, and each widget's settings.
    ...createOverlayScreensHandlers({
      overlay: overlayLayout,
      theme: overlayTheme,
      countdowns,
      clock,
      logger,
    }),
    ...createOwnThemesHandlers(ownThemes),
    // S-O02's layout tabs and S-O19 to S-O22: a layout for each scene (decision record 47).
    ...sceneLayouts.handlers,
    // S-O80, S-O81 and D-58: layout groups and game layouts (decision 77).
    ...gameLayouts.handlers,
    ...layoutDemo.handlers,
    ...createAlertsHandlers({ alerts, starterRules, notOnStream: () => notOnStream("alerts"), pageOpen: overlayPageOpen }),
    ...createAnimationsHandlers(animationLibrary, themeAlerts),
    ...animationHistory.handlers,
    // S-A12 "Send to OBS as a test": the Studio's document, saved or not, once on the overlay page.
    // animations.hide: a held one (S-A02 Lower third) leaves, a test or a rule's play.
    ...createAnimationTestHandler({
      publish: (event) => publishTest(event),
      newId: randomUUID,
      now: () => clock.now().getTime(),
      held: overlayLayout.heldPlays,
    }),
    ...musicParts.handlers,
    ...musicSound.handlers,
    ...mixerParts.handlers,
    ...donationParts.handlers,
    // D-32, D-33, S-O17 and S-O18 (decision record 40): polls, predictions and the widgets' tests.
    ...createPollsHandlers({
      state: () => polls.state(),
      startPoll: (draft) => polls.startPoll(draft),
      endPoll: (removeFromChat) => polls.endPoll(removeFromChat),
      hideOnStream: (kind, hidden) => polls.hideOnStream(kind, hidden),
      test: (widget) => (widget === "hype-train" ? hypeTrainBar.test() : polls.test(widget)),
      startPrediction: (draft) => polls.startPrediction(draft),
      lockPrediction: () => polls.lockPrediction(),
      payOut: (outcomeId) => polls.payOut(outcomeId),
      cancelPrediction: () => polls.cancelPrediction(),
    }),
    // S-O12 and S-O15: the event list's events, the tops, and "Start again now".
    ...createStreamWidgetsHandlers({ events: overlayEvents, tops: streamTops }),
    // S-O02: the layout editor's changes, and its chat test on the overlay page.
    ...createOverlayLayoutHandlers({
      overlay: overlayLayout,
      publish: (event) => toOverlay(event) ?? undefined,
      newId: randomUUID,
      now: () => clock.now().getTime(),
      logger,
    }),
    ...createAnimationPackagesHandlers(animationPackages),
    ...commandPackFiles.handlers,
    ...createRulesHandlers({ rules, engine, actions, stats: ruleStats, words: commandWords, catalogue, clock }),
    ...createQueuesHandlers({ scheduler, settings, logger, catchUp, engine, cannotReplay }),
    ...createAlertAudioHandlers(alertAudio, logger),
    // S-31, S-32, X-18, X-19: Read aloud.
    ...createReadAloudHandlers(readAloud, logger),
    // Decision record 63: a Web request or Run a program step's Test, a secret header value, a program chosen.
    ...createWebAndProgramsHandlers({
      webAndPrograms,
      discordStep: (params, variables) => discord.testStep(params, variables),
      catalogue,
      clock,
      newId: randomUUID,
      logger,
    }),
    // S-27, S-28, D-27: counters, their chat command and their place on stream.
    ...createCountersHandlers({
      counters,
      placer: counterPlacer,
      prefix: () => "!",
      words: commandWords,
      logger,
    }),
    // S-52: the quote book.
    ...createQuotesHandlers(quotes),
    ...createSoundsHandlers(sounds),
    // Decision record 64: the mod view (S-55, D-49 to D-53, MV-18).
    ...createModViewHandlers(modView),
    // [67 backups] decision 67: scheduled backups and whole restores (S-02, S-60, S-61, X-21, X-22, W-28).
    ...createBackupsHandlers(backups),
    ...createAssetsHandlers(assets),
    // S-A05, S-A10, S-A11: who uses an animation, and how it would fit each alert, command and reward.
    "rules.animationUsage": ({ animation }) =>
      animationUsage(
        rules.list(),
        animation,
        animation === undefined ? undefined : findAnimation(animation, animationLookups)?.entry,
        COMMAND_PLACEHOLDERS,
        (rule, params) => themeAlerts.stepPlays(rule.id, params),
      ),
    // S-A11: what plays an animation, for rules with no form of their own, and its "Test first".
    ...createAnimationUseHandlers({
      rules,
      alerts,
      lookups: animationLookups,
      catalogue,
      publish: (event) => publishTest(event) ?? { ok: false, error: "the overlay is not running" },
      newId: randomUUID,
      clock,
      held: overlayLayout.heldPlays,
    }),
    // S-A11: every channel point reward on Twitch, also ones made on Twitch or by another app (read only).
    ...createChannelRewardsHandler({ helix, broadcasterId, rules, order: rewardOrder, logger }),
    // S-14, S-15, X-12: channel point rewards made, changed and deleted on Twitch, and their waiting redemptions.
    ...rewards.handlers,
    // Ads and raids on Twitch (the AI assistants' tools use them; moderation is chat.moderate, rewards are rewards.*).
    ...twitchManage,
    // After it: raids.start and raids.cancel go through the raids module, so D-13 shows a raid an assistant started too.
    ...createRaidsHandlers(raids),
    // D-14: an ad started here (or by an assistant) starts the top bar's break countdown and Twitch's cooldown.
    "ads.start": async (params) => {
      const result = await twitchManage["ads.start"](params);
      streamStats.noteAdStarted(result);
      return result;
    },
    "ads.snooze": () => streamStats.snooze(),
    "streamStats.get": () => streamStats.state(),
    ...createSeenChattersHandlers({ seen: seenChatters }),
    // After the store's own: assets.import goes through the import queue, so it converts too.
    ...createImportHandlers(imports),
    // W-19 to W-25, S-25, S-30, X-17: settings from Firebot or Intermission V1.
    ...createSettingsImportHandlers(settingsImporter),
    // S-26: AI assistants.
    ...assistants.handlers,
    // Roadmap 11.1 and 11.2: global hotkeys (S-20, S-28) and the Remote API.
    ...remote.handlers,
    // S-02 Profiles.
    "profiles.get": () => profiles.state(),
    "profiles.create": ({ name }) => profiles.create(name),
    "profiles.rename": ({ id, name }) => profiles.rename(id, name),
    "profiles.use": ({ id, allow }) => profiles.use(id, allow),
    "profiles.remove": ({ id }) => profiles.remove(id),
    // S-02, S-23, S-25, X-14: backups and restore, profile files, the recent log, the support bundle.
    ...createAppPagesHandlers({
      settings,
      profiles,
      diagnostics,
      health: healthReport,
      clock,
      logger,
      library: animationLibrary,
      assets,
      // Files from a set-up file wait in the media folder (same drive as where they end up), in a dot folder it never serves.
      tempDir: mediaDir,
    }),
    // ---- The main window's shared states (D-21, X-06, X-09) ----
    "testMode.get": () => ({ on: testModeOn }),
    "testMode.set": ({ on }) => {
      if (on !== testModeOn) {
        testModeOn = on;
        logger.info(on ? "Test mode on: rules run as tests" : "Test mode off");
        server.publish("testMode.state", { on });
      }
      return { on: testModeOn };
    },
    "chat.testLines": () => {
      const lines = sampleChatLines(++testLineSerial);
      let added = 0;
      for (const line of lines) if (bus.publish(line, { test: true }).ok) added++;
      return { added };
    },
    "stream.getLive": () => streamLive(),
    // D-19: the Activity list.
    "activity.get": () => ({ entries: activity.list(), limit: ACTIVITY_LIMITS.maxEntries }),
    "settings.startupReport": () => startupReport.report(),
    "settings.startupChoice": async ({ choice }) => {
      try {
        return await startupReport.choose(choice);
      } catch (err) {
        throw new IpcMethodError("internal", err instanceof Error ? err.message : "ShowSteward could not start those settings fresh.");
      }
    },
  };
  // The Core's methods as the IPC server answers them, for the assistants' tools.
  const dispatch = createDispatcher({ contract: appContract, handlers, logger });

  /** Every topic with a current state: what a window gets as it subscribes, and each change after that. */
  const topics: StateTopic[] = [
    partTopic("twitch.auth", twitch),
    partTopic("twitch.connection", eventSub),
    partTopic("obs.recording", recording),
    stateTopic(
      "chat.settings",
      () => moderation.settings(),
      (say) => moderation.subscribeSettings(say),
    ),
    partTopic("chat.pinned", chatPins),
    partTopic("chatHighlight.state", chatHighlight),
    partTopic("shield.state", shieldMode),
    partTopic("panic.state", panic),
    partTopic("shows.state", shows),
    partTopic("preshow.state", preshow),
    partTopic("raidWelcome.state", raidWelcome),
    partTopic("wheels.state", wheels),
    partTopic("recaps.state", recaps),
    partTopic("regulars.state", regulars),
    ...viewerGames.topics,
    partTopic("discord.state", discord),
    ...lights.topics,
    ...widgetLooks.topics,
    partTopic("rehearsal.state", rehearsalRun),
    partTopic("schedule.state", twitchSchedule),
    partTopic("chatFilters.state", chatFilters),
    partTopic("chat.shared", sharedChat),
    partTopic("queues.state", scheduler),
    partTopic("alertAudio.state", alertAudio),
    stateTopic(
      "activity.log",
      () => ({ replace: true, entries: activity.list() }),
      (say) => activity.subscribe((added, replace) => say({ replace, entries: added })),
    ),
    partTopic("quotes.state", quotes),
    partTopic("sounds.state", sounds),
    stateTopic(
      "sounds.marks",
      () => sounds.marks(),
      (say) => sounds.subscribeMarks(say),
    ),
    partTopic("modView.state", modView),
    partTopic("profiles.state", profiles), // S-02
    partTopic("assets.imports", imports),
    stateTopic(
      "animationPackages.importing",
      () => animationPackages.progress(),
      (say) => animationPackages.subscribe(say),
    ),
    partTopic("assistants.state", assistants),
    stateTopic(
      "stream.live",
      () => streamLive(),
      (say) => streamStatus.subscribe(() => say(streamLive())),
    ),
    partTopic("streamStats.state", streamStats),
    partTopic("raids.state", raids),
    stateTopic(
      "twitchGoals.state",
      () => twitchGoals.state(),
      (say) => twitchGoals.subscribe(() => say(twitchGoals.state())),
    ),
    ...musicParts.topics,
    ...musicSound.topics,
    ...mixerParts.topics,
    ...donationParts.topics,
    ...featureParts.topics,
    partTopic("obs.serverSwitch", obsSetup),
    partTopic("polls.state", polls),
    // Published by their own parts, which do more than pass a state on.
    stateTopic("diagnostics.health", healthReport, null),
    stateTopic("obs.state", () => obsWindowState(obs), null),
    stateTopic(
      "obs.sources",
      () => sourceKeeper?.state() ?? { checkedAt: null, connected: false, overlay: null, inScenes: [], missing: [], repaired: null, error: OBS_OFF_REASON },
      null,
    ),
    stateTopic("chat.state", () => chatPanel.state(), null),
    stateTopic("chat.log", () => chatPanel.logSnapshot(), null),
    stateTopic("overlayLayouts.state", () => sceneLayouts.state(), null),
    ...gameLayouts.topics,
    ...layoutDemo.topics,
    stateTopic("warnings.state", () => warnings.state(), null),
    stateTopic("warnings.voice", () => ({ voice: warnings.voice() }), null),
    stateTopic("readAloud.state", () => readAloud.state(), null),
    stateTopic("counters.state", () => countersView(counters, counterPlacer, "!"), null),
    stateTopic("backups.state", () => backups.state(), null),
    stateTopic("backups.afterRestore", () => backups.afterRestore(), null),
    ...remote.topics,
    stateTopic("testMode.state", () => ({ on: testModeOn }), null),
    stateTopic("builtinCommands.state", () => builtinCommands.list(), null),
  ];
  for (const { name } of topics) deps.wiringForTests?.("topic", name);

  const server = createIpcServer<AppContract>({
    contract: appContract,
    handlers,
    endpoint,
    keyFile,
    logger,
    onPublish: (topic) => {
      remote.heard(topic);
    },
    snapshots: snapshotsOf(topics, () => statesReady),
    // It listens before the settings are read. Asked in that moment for the update channel, it said that it couldn't tell, and
    // the window looked for updates in the wrong place until it was next opened. What is asked of the Core itself can't wait.
    answerAfter: (method) => (statesReady || /^(?:app|diagnostics)\./.test(method) ? null : settingsRead),
    onFollowed: { "mixer.levels": (followed) => mixerParts.followLevels(followed), "layoutDemo.state": (followed) => layoutDemo.follow(followed) },
  });

  const publishHealthIfChanged = (): void => {
    const report = healthReport();
    const key = JSON.stringify([report.overall, report.checks]);
    if (key === lastHealth) return;
    lastHealth = key;
    server.publish("diagnostics.health", report);
    tray?.setStatus(trayStatusFrom(report, overlayAddress()));
  };

  /**
   * Decision record 47: a new install's layout has every widget; one from before that keeps the layout it
   * had, also when nothing on it was ever changed and so nothing was ever saved. Saved either way: by the
   * next start other settings have been saved, and it must not turn into the other one then.
   */
  async function seedOverlay(): Promise<void> {
    if (settings.status(overlayLayoutArea).state !== "defaults") return;
    const before = settings.areaNames().some((name) => settings.status(name).state !== "defaults");
    await settings.set(overlayLayoutArea, before ? FORMER_OVERLAY_SETTINGS : DEFAULT_OVERLAY_SETTINGS);
  }

  /** Never throws: without overlays the rest of the Core is still useful, and health says why. */
  async function startOverlay(): Promise<void> {
    try {
      await mkdir(mediaDir, { recursive: true });
      const pageKey = await createPageKey({ secrets, registerSecret: (value) => diagnostics.registerSecret(value), logger });
      const mounts: OverlayMount[] = [{ name: "media", dir: mediaDir }];
      if (deps.overlayPagesDir) mounts.push({ name: "pages", dir: path.resolve(deps.overlayPagesDir) });
      const pageDir = deps.overlayPageDir ? path.resolve(deps.overlayPageDir) : null;
      if (pageDir) mounts.push({ name: "overlay", dir: pageDir, keyed: true });
      const musicPageDir = deps.musicPageDir ? path.resolve(deps.musicPageDir) : null;
      if (musicPageDir) mounts.push({ name: MUSIC_PAGE_MOUNT, dir: musicPageDir, keyed: true });
      const created = createOverlayServer({
        mounts,
        port: deps.overlayPort ?? settings.get(overlayArea).port,
        pageKey,
        logger,
        clock,
        // A saved replay (O-14) is served under its own random id; everything else is the media library.
        // A reading (Read aloud) likewise; everything else is the media library.
        assets: {
          resolve: (id) => (id.startsWith("replay-") ? replays.resolve(id) : id.startsWith("tts-") ? readAloud.resolve(id) : assets.resolve(id)),
        },
        // A page that was away learns what stays on screen now, and whether this is a new run (after a crash).
        run: randomUUID(),
        // S-M01 to S-M07: album pictures, by key.
        byId: { "music-art": musicArtwork },
        // Music by id: files on this computer, and Plex's. O-03: Twitch's badge and cheermote pictures for the
        // overlay's chat, the ones the chat panel has, for your channel and those in the shared chat now.
        streams: {
          [MUSIC_FILES_MOUNT]: musicFileStream((id) => musicFile(id)),
          [MUSIC_PLEX_MOUNT]: plex.stream,
          // Decision 110: the pictures of wishlist gifts.
          [GIFT_PICTURES_MOUNT]: donationParts.pictures.source,
          [OVERLAY_CHAT_PICTURES_MOUNT]: overlayChatPictureSource({
            pictures: chatPictures,
            channel: broadcasterId,
            sharedChannel: (id) => sharedChat.state().channels.some((c) => c.id === id),
            logger,
          }),
        },
        musicFeed: musicChannel,
        // Decision 81: where the overlay's and the music's pages send their sound while the mixer has it.
        ...mixerParts.pages,
        onReady: (name) => overlayLayout.stillOnScreen(name),
        // S-O27: whether each layout's source answers.
        onPages: () => sceneLayouts.pagesChanged(),
        looks: widgetLooks.source,
        onLooks: widgetLooks.heard,
        // Each page is told the page build served, so one left running old code in OBS reloads itself.
        ...(pageDir ? { pageBuild: () => readPageBuild(pageDir) } : {}),
      });
      await created.start();
      overlay = created;
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code;
      overlayError =
        code === "port-unavailable"
          ? "The overlay server could not find a free port, so OBS cannot load overlays. Choose another port in the overlay settings."
          : "The overlay server could not start, so OBS cannot load overlays.";
      logger.error("Overlay server did not start", { error: err });
    }
  }

  async function startOnce(): Promise<CoreStartResult> {
    // The endpoint doubles as the single-instance lock: claim it before touching any file.
    try {
      await server.listen();
    } catch (err) {
      phase = "stopped";
      if (err instanceof IpcServerError && err.code === "in-use") return "already-running";
      throw err;
    }
    // One left by a Core that crashed: from here on the file names this one, and only once it has started.
    await rm(readyFile, { force: true }).catch(() => undefined);
    await fs.writeAtomic(startingFile, `${JSON.stringify({ pid: process.pid, endpoint })}\n`).catch(() => undefined); // a hint too
    logger.info("Core starting", { version: deps.app.version, pid: process.pid });
    // Decision 67: a whole restore staged before the last stop goes in place before anything reads the settings, the
    // animations or the music library. It never throws: a failure puts everything back and is said after the settings open.
    restoreApplied = await applyRestoreAtStart({ dataRoot: deps.dataRoot, areas, logger, clock }).catch((err: unknown) => {
      logger.error("a staged restore could not be looked at", { error: err });
      return null;
    });
    try {
      await settings.open();
    } catch (err) {
      logger.error("Core could not open settings", { error: err });
      await rm(startingFile, { force: true }).catch(() => undefined);
      await server.close();
      await diagnostics.close();
      phase = "stopped";
      throw err;
    }
    settingsOpen = true;
    // Not waited for: a keyring that is locked can take its time to say so.
    void kept.check();
    cleanups.push(...followTopics(topics, (topic, payload) => server.publish(topic, payload)));
    // Before setup starts: a restore from setup (W-28) marks it finished, so the rest of the wizard is skipped.
    await steps.start("Whole copies to a folder", () => backups.afterOpen(restoreApplied));
    // S-02 Profiles: before any part reads the set-up, a switch that didn't finish puts back the profile it came from.
    cleanups.push(() => profiles.stop());
    await steps.start("Profiles", () => profiles.start());
    // Before anything is added: starter alerts already offered mean this copy has been used.
    cleanups.push(() => obsSetup.stop(), settingsImporter.start());
    await featureParts.start(settings.get(starterRulesArea).offered.length > 0);
    // A window that connected before now has been told nothing yet.
    statesReady = true;
    settingsWereRead();
    server.sendStates();
    await steps.start("The overlay's first layout", seedOverlay);
    // From here each part starts on its own (steps.ts): one that fails is named in Diagnostics and the rest opens without it.
    await steps.start("The media library", () => assets.open());
    await steps.start("Your animations", () => animationLibrary.open());
    await animationHistory.start();
    await musicParts.start(obs);
    // "Take it all out again" from V1 while OBS was closed: the overlay comes out and V1's sources show again when it connects.
    if (obs) {
      let obsWas = obs.state().status;
      cleanups.push(
        obs.subscribe((state) => {
          if (state.status === "connected" && obsWas !== "connected") void settingsImporter.obsConnected();
          obsWas = state.status;
        }),
      );
    }
    // D-19: the kept Activity list first, then everything that adds to it.
    await steps.start("Activity", () => activity.load());
    cleanups.push(
      bus.subscribe((event, meta) => {
        // What a chat filter did is listed once, as the filter's own line (D-40).
        if (!chatFilters.heard(event)) activity.noteEvent(event, meta);
      }),
    );
    cleanups.push(engine.subscribe((run) => activity.noteRun(run)));
    if (deps.rulesForTests) cleanups.push(engine.subscribe(deps.rulesForTests));
    // Rules waiting their turn are in no lane, so the queue hears of them here ("Clear" takes them too).
    let startsWaiting = 0;
    cleanups.push(
      engine.subscribe(() =>
        queueMicrotask(() => {
          if (engine.startsWaiting() === startsWaiting || phase === "stopping" || phase === "stopped") return;
          startsWaiting = engine.startsWaiting();
          server.publish("queues.state", scheduler.state());
        }),
      ),
    );
    // D-01: a Plex server or a music folder that goes away and comes back. After the kept list, so a drop-out
    // listed before a restart is not listed again, and its return is.
    const musicSourceWatch = createMusicSourceWatch((note) => activity.noteMusicSource(note), clock.now().getTime());
    cleanups.push(
      plex.subscribe((state) => musicSourceWatch.plex(state)),
      musicLibrary.onSources(() => musicSourceWatch.sources(musicLibrary.sources())),
    );
    musicSourceWatch.plex(plex.state());
    musicSourceWatch.sources(musicLibrary.sources());
    await steps.start("The alert queue", () => scheduler.configure(settings.get(schedulerArea)));
    cleanups.push(settings.subscribe(schedulerArea, (value) => scheduler.configure(value)));
    // Before any alert can arrive and before the overlay is drawn: a panic from before a restart still holds both.
    cleanups.push(
      shows.subscribe(() => {
        twitchSchedule.changed();
      }),
      preshow.onLevel((level) => server.publish("preshow.level", level)),
    );
    await steps.start("Warnings", () => void cleanups.push(startWarnings()));
    cleanups.push();
    await steps.start("Raid welcome", () => void cleanups.push(startRaidWelcome()));
    cleanups.push(
      wheels.subscribe(() => {
        // The Wheel widget's spin.
        republish();
        hotkeys.refresh();
      }),
    );
    await steps.start("Wheels", () => void cleanups.push(startWheels()));
    cleanups.push(recaps.onCredits(republish));
    await steps.start("Recaps", () => void cleanups.push(startRecaps()));
    // Before the rule engine starts: "here before ShowSteward kept dates" asks the list of who has chatted before the engine adds them.
    await steps.start("Regulars", () => void cleanups.push(regulars.start()));
    cleanups.push(
      bus.subscribe((event, meta) => regulars.heard(event, meta), { types: ["chat.message", "twitch.ban"] }),
      () => void regulars.stop(), // saved by saveAll first; this stops it and saves anything since
    );
    cleanups.push(
      bus.subscribe((event) => server.publish("chat.userChanged", { userId: (event.payload as { user: { id: string } }).user.id }), { types: ["twitch.ban"] }),
    );
    await viewerGames.start(republish);
    cleanups.push(
      // The recap goes to Discord once, 10 minutes after the stream (S-45, S-47); the recaps page knows whether it can.
      recaps.onFinished((recap, recapId) => {
        const answer = discord.postRecap(recap, { recapId });
        // A refusal is said, not dropped (RECAP4-9); not when Discord isn't set up or the recap's switch is off.
        const s = discord.state();
        if (!answer.ok && s.hook !== null && s.posts.recap.on) activity.noteDiscord(`The recap wasn't posted to Discord. ${answer.reason}`);
      }),
      discord.subscribe(() => recaps.discordChanged()),
    );
    await steps.start("Discord", () => void cleanups.push(discord.start()));
    cleanups.push(
      bus.subscribe((_event, meta) => discord.streamStarted(meta), { types: ["stream.started"] }),
      streamInfo.onClip((clip) => discord.clipMade(clip)),
    );
    await lights.start();
    cleanups.push(
      // Puts back one left from before; the returned stop ends one running, before the running order stops.
    );
    await steps.start("Rehearsal", () => void cleanups.push(rehearsalRun.start()));
    cleanups.push(
      panic.subscribe((state) => {
        tray?.setPanic(panicIsSetOff(state));
      }),
    );
    // Decision record 63, the fifth review (WEB5-3, WEB5-8): header values saved as they were are kept secret, and what no step uses
    // is let go. It never throws, and nothing waits for it.
    void webAndPrograms.tidy({ keepUnused: backups.afterRestore().canUndo !== null });
    await steps.start("The pre-show check", () => void cleanups.push(preshow.start()));
    await steps.start("The panic button", () => panic.start());
    cleanups.push(
      scheduler.subscribe(() => panic.refresh()),
      twitch.subscribe(() => panic.refresh()),
    );
    if (obs) cleanups.push(obs.subscribe(() => panic.refresh()));
    // Counters: a count, a setting or a place on stream changed. The overlay changes for other reasons too, so only a different list goes out.
    let lastCounters = "";
    const publishCounters = (): void => {
      const list = countersView(counters, counterPlacer, "!");
      const key = JSON.stringify(list);
      if (key === lastCounters) return;
      lastCounters = key;
      server.publish("counters.state", list);
    };
    cleanups.push(counters.subscribe(publishCounters));
    cleanups.push(
      // D-54: the marks' places follow the alert queue.
      scheduler.subscribe(() => sounds.queueChanged()),
    );
    cleanups.push(
      overlayLayout.subscribe(publishCounters),
      overlayLayout.subscribe(() => sounds.layoutsChanged()),
    );
    cleanups.push(
      settings.subscribe(mediaImportArea, () => {
        imports.recheck();
        conversions.recheck();
      }),
    );
    // Any change to your own animations, from any window or an AI assistant, so open windows show it.
    cleanups.push(animationLibrary.subscribe(() => server.publish("animations.changed", {})));
    // Rewards changed, or a redemption arrived or finished: open windows ask again.
    cleanups.push(rewards.subscribe((change) => server.publish("rewards.changed", change)));
    await steps.start("Channel point rewards", () => {
      const redemptions = ["channel.channel_points_custom_reward_redemption.add", "channel.channel_points_custom_reward_redemption.update"];
      cleanups.push(onListening(eventSub, redemptions, () => rewards.reread()));
      cleanups.push(rewards.watch(bus));
    });
    await steps.start("The mod view's desk", () => {
      modDesk.start();
      cleanups.push(() => modDesk.stop());
    });
    await steps.start("The mod view", async () => {
      await modView.start();
      cleanups.push(() => modView.stop());
    });
    void converter.version().then(
      (version) => logger.info("media converter", { version: version ?? "not available" }),
      (err: unknown) => logger.warn("the media converter did not answer", { error: err }),
    );
    await steps.start("Starter rules", () => starterRules.install());
    // Decision record 40: a Hype Train alert from before no longer plays on each new level.
    await alerts.dropHypeTrainLevelUps().catch((err: unknown) => logger.warn("Hype Train alerts were not updated", { error: err }));
    // Decision 92: alerts from before a theme owned them are moved into it, in the background, after a backup.
    await steps.start("Your alerts in your themes", () => themeAnimations.start());
    // "£20 and over" follows "Your currency", one change after another.
    let variationsIn = alerts.useCurrency();
    await variationsIn;
    cleanups.push(settings.subscribe(donationsArea, () => void (variationsIn = variationsIn.then(() => alerts.useCurrency()))));
    engineStarted = await steps.start("The rule engine", () => engine.start());
    // Each counter's own chat command (!deaths, !deaths +, !deaths -, !deaths 20) and "Start each stream at".
    await steps.start("Counter commands", () =>
      cleanups.push(
        startCounterChat({
          counters,
          bus,
          reply: (text, replyTo, pretend, typed) => replyInChat({ id: "counters", name: "Counter" }, text, replyTo, typed, pretend),
          followerCheck,
          clock,
          logger,
        }),
      ),
    );
    // The built-in !title, !game, !clip and !marker (decision record 38, S-12, S-29).
    await steps.start("Built-in commands", () => cleanups.push(builtinCommands.start()));
    // S-52: !quote and the quote book's state.
    await steps.start("Quote book", () => cleanups.push(quotes.start()));
    // Decision 66: #name in chat, the sounds' rewards and the list page.
    await steps.start("Sounds", () => cleanups.push(sounds.start()));
    cleanups.push(
      builtinCommands.subscribe(() => {
        server.publish("builtinCommands.state", builtinCommands.list());
        chatFilters.changed();
      }),
      // !permit works, and can share a name, only while the Links filter is on.
      settings.subscribe(chatFiltersArea, () => server.publish("builtinCommands.state", builtinCommands.list())),
    );
    await steps.start("Twitch goals", () => {
      cleanups.push(twitchGoals.start());
      cleanups.push(onListening(eventSub, ["channel.goal.begin", "channel.goal.progress", "channel.goal.end"], () => void twitchGoals.refresh()));
    });
    // Twitch's blocked words, read again every few minutes (Twitch sends no event when one is added).
    await steps.start("Blocked words", () => cleanups.push(blockedTerms.start()));
    commandsStarted = await steps.start("Commands and timed messages", () => commands.start());
    // A command pack's import that was cut short last time (lesson 7), before anything can use what it left.
    await steps.start("Command pack imports", () => commandPackFiles.recover());
    // And a game's (decision 78).
    await steps.start("Game imports", () => gameLayouts.files.recover());
    // S-56-moved: once, commands whose only step played a sound become sounds.
    if (commandsStarted) await steps.start("Commands that only played a sound", () => sounds.moveCommands());
    if (obs) {
      // OBS to windows (at most once a second, only when something shown changed) and to rules (events on the bus).
      await steps.start("What OBS is doing", () => {
        cleanups.push(
          startObsStateFeed({
            obs,
            clock,
            publish: (state) => {
              server.publish("obs.state", state);
              notifications.observeObs(state);
            },
          }),
        );
        cleanups.push(startObsEvents({ obs, bus, pretend: pretendObs, demo: demoScenes, logger }));
      });
    }
    if (overlayOnAir) {
      cleanups.push(() => overlayOnAir.stop());
      await steps.start("The overlay check in OBS", () => overlayOnAir.start());
    }
    if (pageWatch) {
      cleanups.push(() => pageWatch.stop());
      await steps.start("The overlay page check", () => pageWatch.start());
    }
    if (sourceKeeper) {
      publishSourceCheck = (check) => server.publish("obs.sources", check);
      cleanups.push(() => sourceKeeper.stop());
      await steps.start("The OBS source check", () => sourceKeeper.start());
    }
    // Not waited for: connecting can take a while.
    obsRestores.start();
    if (obs) void steps.start("The OBS connection", () => obs.start());

    const applyLogLevel = (level: LogLevel): void => diagnostics.setLevel(level);
    applyLogLevel(settings.get(appArea).logLevel);
    cleanups.push(settings.subscribe(appArea, (value) => applyLogLevel(value.logLevel)));
    for (const area of WINDOW_SETTINGS_AREAS) cleanups.push(settings.subscribe(area, (value) => server.publish("settings.changed", { area, value })));

    await startOverlay();
    await musicSound.start();
    // After the overlay server, whose port the engine is told, and the music's own source.
    await mixerParts.start();
    // Read aloud: Your voices and old readings cleared now; voices are looked for once the Core is serving (below).
    await steps.start("Read aloud", () => readAloud.start({ look: false }));
    if (overlayMute) {
      cleanups.push(() => overlayMute.stop());
      await steps.start("The mute check", () => overlayMute.start());
    }
    // X-19: an overlay page connecting or leaving has no event of its own; the state is compared every 2 s and sent when it changed.
    const readAloudTimer = setInterval(() => readAloud.refresh(), 2_000);
    readAloudTimer.unref();
    cleanups.push(() => clearInterval(readAloudTimer));
    cleanups.push(rules.subscribe(() => readAloud.refresh()));
    cleanups.push(settings.subscribe(readAloudArea, () => readAloud.refresh()));
    // The overlay page's address is known now: a source found only by its name and address can be recognised.
    await steps.start("The overlay check in OBS", () => {
      overlayOnAir?.recheck();
      sourceKeeper?.recheck();
    });
    cleanups.push(
      recording.subscribe((state) => {
        // D-31 "What Activity shows afterwards".
        activity.noteRecording(state.activity);
      }),
      () => recording.dropAll(),
    );
    assistantsStarted = await steps.start("AI assistants", () => assistants.start());
    await remote.start();
    overlayLayoutStarted = await steps.start("The overlay layout", () => overlayLayout.start());
    await widgetLooks.start();
    publishLayouts = (state) => server.publish("overlayLayouts.state", state);
    cleanups.push(() => sceneLayouts.stop());
    await steps.start("The overlay's layouts for each scene", () => sceneLayouts.start());
    refreshGameLayouts = gameLayouts.refresh;
    gameLayouts.start();
    layoutDemo.start();
    cleanups.push(counters.subscribe(republish));
    cleanups.push(overlayLatest.subscribe(republish), () => overlayLatest.stop());
    cleanups.push(overlayTheme.subscribe(republish), ownThemes.subscribe(republish));
    cleanups.push(() => countdowns.stop());
    cleanups.push(
      chatHighlight.subscribe(() => {
        republish();
      }),
    );
    cleanups.push(overlayEvents.subscribe(republish), () => overlayEvents.stop());
    cleanups.push(streamTops.subscribe(republish), () => streamTops.stop());
    cleanups.push(twitchGoals.subscribe(republish));
    cleanups.push(
      twitchSchedule.subscribe(() => {
        republish();
      }),
    );
    cleanups.push(
      polls.subscribe(() => {
        republish();
      }),
      hypeTrainBar.subscribe(republish),
    );
    // O-04 and S-M10 (part G).
    await musicParts.startOnStream(republish);
    // The made-up track in the Studio's preview follows "Show artwork" and the rest of the card's settings (S-M11).
    cleanups.push(musicPlayback.onSettingsChange(() => widgetLooks.changed()));
    await steps.start("Latest follower and the like", () => overlayLatest.start());
    await steps.start("Countdowns", () => countdowns.start());
    await steps.start("The chat message on stream", () => cleanups.push(chatHighlight.start()));
    await steps.start("The event list on stream", () => overlayEvents.start());
    await steps.start("The stream's top viewers", () => streamTops.start());
    await steps.start("Polls", () => cleanups.push(polls.start()));
    await steps.start("The Hype Train bar", () => cleanups.push(hypeTrainBar.start()));

    // Loads saved Twitch sessions; checking them with Twitch carries on in the background.
    cleanups.push(
      twitch.subscribe((state) => {
        if (phase === "running") publishHealthIfChanged();
        // Decision record 38: what the channel shows now, and its creator goals, once per sign-in.
        const signedIn = state.broadcaster.status === "signed-in" ? (state.broadcaster.account?.userId ?? null) : null;
        // Nothing tells a Hype Train's end while signed out.
        if (!signedIn) hypeTrainBar.clear();
        if (signedIn && signedIn !== overlayChannel) {
          if (overlayChannel !== null) {
            // {game}, and the category a new quote keeps, are never the channel's before.
            channelMemory.clear();
            hypeTrainBar.clear();
            chatHighlight.hide();
            overlayLayout.clearChat();
          }
          overlayChannel = signedIn;
        }
        if (signedIn !== streamInfoAskedFor) {
          streamInfoAskedFor = signedIn;
          if (signedIn) void Promise.all([streamInfo.refresh(), twitchGoals.refresh()]);
        }
        // Twitch's blocked words: read again when the channel or the permission changes.
        const termsFor = signedIn && state.broadcaster.granted.includes("blocked-terms") ? signedIn : null;
        if (termsFor !== blockedTermsAskedFor) {
          blockedTermsAskedFor = termsFor;
          void blockedTerms.refresh();
        }
        chatFilters.twitchChanged();
        twitchSchedule.changed();
      }),
    );
    await steps.start("Twitch sign-in", () => twitch.start());
    // Before chat.start(), so the panel hears each message's drawing details from the first one.
    await steps.start("The chat panel", () =>
      cleanups.push(chatPanel.start({ state: (state) => server.publish("chat.state", state), log: (change) => server.publish("chat.log", change) })),
    );
    await steps.start("Chat", () => chat.start());
    // A bot set aside because of a chat mode is tried again once that mode is off, so its notice never names a mode that has ended.
    cleanups.push(moderation.subscribeSettings((state) => chat.modesChanged(state.modes)));
    // Twitch's channel.moderator.add, which the mod view follows while it is on: a bot set aside that is now a moderator is tried again.
    cleanups.push(
      eventSub.onNotification((notification) => {
        if (notification.type === "channel.moderator.add" && typeof notification.event.user_id === "string") chat.moderatorAdded(notification.event.user_id);
      }),
    );
    await steps.start("Moderation", () => moderation.start());
    await steps.start("AutoMod", () => automod.start());
    await steps.start("Pinned messages", () => cleanups.push(chatPins.start()));
    await viewerGames.startGiveaways();
    await steps.start("Shield mode", () => shieldMode.start());
    await steps.start("Shared chat", () => sharedChat.start());
    cleanups.push(
      // O-23: what is on stream now changes with it (alerts and animations on screen do it themselves).
      chatFilters.cover.subscribe(() => {
        if (!overlayLayoutStarted) return;
        republish();
        for (const payload of onStream.changedLines()) {
          const change = { id: randomUUID(), type: OVERLAY_WIDGET_EVENTS.chatChange, timestamp: clock.now().getTime(), source: OVERLAY_WIDGET_SOURCE, payload };
          for (const page of overlayLayout.routeOf(change)) overlay?.publishEvent(change, page);
        }
      }),
      rules.subscribe(() => {
        ownSites = null;
        chatFilters.changed();
      }),
      bus.subscribe(
        (event, meta) => {
          if (!meta.test && streamStartOf(event).newStream) chatFilters.newStream();
        },
        { types: ["stream.started"] },
      ),
    );
    await steps.start("Chat filters", () => chatFilters.start());
    await steps.start("Alerts from Twitch", () => twitchEvents.start());
    // Connects once the channel account is signed in, and follows sign-in changes from then on.
    cleanups.push(
      eventSub.subscribe((state) => {
        notifications.observeTwitch(state);
        if (phase === "running") publishHealthIfChanged();
      }),
    );
    // Live: to the windows (stream.live) and the tray's heading and dot (D-26), which counts the minutes.
    const showLive = (): void => {
      const now = streamLive();
      tray?.setLive(liveHeading(now.startedAt, clock.now().getTime()));
    };
    cleanups.push(
      streamStatus.subscribe(() => {
        // Twitch takes a pin down when the stream ends.
        if (streamStatus.state().state === "offline") chatPins.streamEnded();
        // X-19 "Leave it muted" lasts until the stream next goes live.
        readAloud.setLive(streamStatus.state().state === "live");
        showLive();
        twitchSchedule.changed();
      }),
    );
    await steps.start("Raids", () => raids.start());
    cleanups.push(() => raids.stop());
    liveTimer = setInterval(showLive, 30_000);
    liveTimer.unref();
    // D-26 "Pause alerts" follows the Alerts lane; X-08 hears alerts that start waiting for approval.
    cleanups.push(
      scheduler.subscribe((state) => {
        tray?.setAlertsPaused(state.lanes.find((lane) => lane.id === "alerts")?.paused === true);
        notifications.observeQueues(state);
      }),
    );
    // D-26 "Pause music" follows the player.
    const showMusic = (): void => {
      const { track, status } = music.state().nowPlaying;
      tray?.setMusic(track ? { playing: status === "playing", title: track.metadata.title } : null);
    };
    cleanups.push(music.subscribe(showMusic));
    showMusic();
    await steps.start("Notifications", () => notifications.start());
    // Everything that shows or counts a donation is listening by now, and the stream's start has not been told yet.
    cleanups.push(
      donations.subscribe(() => {
        // A goal bar may follow a charity campaign.
        republish();
      }),
    );
    await donationParts.start();
    await steps.start("The running order", () => {
      shows.start();
      // What says whether the stream is on: OBS, as it starts and stops and each time it is read, and Twitch.
      cleanups.push(
        bus.subscribe((event, meta) => void (meta.test || shows.stream.obsChanged(event.type === "obs.stream.started")), {
          types: ["obs.stream.started", "obs.stream.stopped"],
        }),
        streamStatus.subscribe(({ state }) => shows.stream.twitch(state === "unknown" ? null : state === "live")),
      );
      const obsSaid = (state: ObsState): void => {
        if (state.status !== "connected") shows.stream.obsReading(null);
        else if (state.readings) shows.stream.obsReading(state.readings.streaming);
      };
      if (obs) cleanups.push(obs.subscribe(obsSaid));
    });
    await steps.start("Stream status", () => streamStatus.start());
    await steps.start("Stream numbers", () => streamStats.start());
    await steps.start("Ad breaks", () => adBreaks.start());
    // What the channel shows is read again as the stream starts: an update missed while Twitch's connection was down.
    cleanups.push(bus.subscribe((_event, meta) => void (meta.test || streamInfo.refresh()), { types: ["stream.started"] }));
    await steps.start("The Twitch schedule", () => cleanups.push(twitchSchedule.start()));
    cleanups.push(bus.subscribe(() => twitchSchedule.changed(), { types: ["twitch.channel.updated"] }));
    await steps.start("Live events from Twitch", () => eventSub.start());
    // [67 backups] After stream status: a run never starts while live or rehearsing, and "after each stream" follows stream.ended.
    await steps.start("Whole copies to a folder", () => {
      cleanups.push(
        backups.start(),
        () => backups.stop(),
        bus.subscribe((_event, meta) => void (meta.test || backups.streamEnded()), { types: ["stream.ended"] }),
        streamStatus.subscribe(() => backups.onAirChanged()),
        rehearsal.subscribe(() => backups.onAirChanged()),
      );
      // X-22 ticks each service the restored backup used once it is signed in again, wherever that was done.
      const tickSignIns = (): void => {
        if (backups.afterRestore().restore === null) return;
        void backupSignedInNow()
          .then((names) => backups.signedIn(names))
          .catch(() => undefined);
      };
      cleanups.push(
        twitch.subscribe(tickSignIns),
        plex.subscribe(tickSignIns),
        donations.subscribe(tickSignIns),
        discord.subscribe(tickSignIns),
        hue.subscribe(tickSignIns),
        homeAssistant.subscribe(tickSignIns),
      );
      tickSignIns();
    });

    const initial = healthReport();
    lastHealth = JSON.stringify([initial.overall, initial.checks]);
    if (tray) {
      await steps.start("The tray icon", () => {
        tray.setStatus(trayStatusFrom(initial, overlayAddress()));
        showLive();
        tray.setAlertsPaused(scheduler.state().lanes.find((lane) => lane.id === "alerts")?.paused === true);
        return tray.start();
      });
    }
    healthTimer = setInterval(publishHealthIfChanged, deps.healthIntervalMs ?? 5_000);
    healthTimer.unref();

    startedAt = clock.now();
    const ready: CoreReadyFile = {
      pid: process.pid,
      endpoint,
      startedAt: startedAt.toISOString(),
      appVersion: deps.app.version,
      protocolVersion: PROTOCOL_VERSION,
      overlayPort: overlayAddress()?.port ?? null,
    };
    // A hint only (see CoreReadyFile); failing to write it does not stop the Core.
    await fs.writeAtomic(readyFile, `${JSON.stringify(ready, null, 2)}\n`).catch((err: unknown) => logger.warn("could not write core.json", { error: err }));
    await rm(startingFile, { force: true }).catch(() => undefined);

    phase = "running";
    logger.info("Core started", { endpoint, overlayPort: ready.overlayPort });
    // Looking for voices starts PowerShell (Windows) or say (Mac): after the Core is serving, so it never slows the start.
    void readAloud.lookAgain().catch((err: unknown) => logger.warn("Read aloud could not look for voices", { error: err }));
    return "started";
  }

  return {
    endpoint,
    keyFile,
    logger,
    overlayAddress,

    start() {
      if (phase !== "idle") return Promise.reject(new Error(`Core.start() called while ${phase}`));
      phase = "starting";
      starting = startOnce().catch(async (err: unknown) => {
        // Failed after settings opened: stop what did start, then report it. A stop already waiting does this itself.
        if (phase === "starting" && settingsOpen && !stopping) {
          logger.error("Core start-up failed; stopping what had started", { error: err });
          starting = null;
          await stopCore().catch(() => undefined); // the start-up error is the one to report
        }
        throw err;
      });
      return starting;
    },

    stop: stopCore,
    strayError: (err) => steps.strayError(err),
    stopCutShort: startAgainNow,
  };
}
