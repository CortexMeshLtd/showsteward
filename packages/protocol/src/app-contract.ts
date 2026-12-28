/**
 * The IPC methods and topics the Core offers its windows. Milestone 1 needs only
 * app status, settings and health; settings values are `unknown` here because the
 * settings module validates each area's document itself. A large subject has its own file in contract/, with its methods
 * and topics; a new one starts there.
 */
import { z } from "zod";
import { musicMethods, musicTopics } from "./contract/music.js";
import { donationsMethods, donationsTopics } from "./contract/donations.js";
import { lightsMethods, lightsTopics } from "./contract/lights.js";
import { viewerGamesMethods, viewerGamesTopics } from "./contract/viewer-games.js";
import { remoteMethods, remoteTopics } from "./contract/remote.js";
import { widgetLooksMethods, widgetLooksTopics } from "./contract/widget-looks.js";
import { alertLooksMethods, alertLooksTopics } from "./contract/alert-looks.js";
import { gameLayoutsMethods, gameLayoutsTopics } from "./contract/game-layouts.js";
import { layoutDemoMethods, layoutDemoTopics } from "./contract/layout-demo.js";
import { mixerMethods, mixerTopics } from "./contract/mixer.js";
import { featuresMethods, featuresTopics } from "./contract/features.js";
import { importUndoResultSchema } from "./look-arriving.js";
import { lookSuggestionsMethods, lookSuggestionsTopics } from "./contract/look-suggestions.js";
import {
  ALERTS_LIMITS,
  alertIdSchema,
  alertInputSchema,
  alertPreviewSchema,
  alertSampleSchema,
  alertSchema,
  alertsCatalogueSchema,
  alertsListSchema,
  alertTargetSchema,
  alertTestParamsSchema,
  alertTestResultSchema,
} from "./alerts.js";
import {
  assetImportParamsSchema,
  assetImportResultSchema,
  assetRemoveResultSchema,
  assetRenameParamsSchema,
  assetSchema,
  assetsListParamsSchema,
  assetsListSchema,
  assetStreamSafetyParamsSchema,
  assetTargetSchema,
  assetUsageSchema,
} from "./assets.js";
import { assetImportJobSchema, assetImportJobsSchema, assetImportJobTargetSchema, assetImportStartParamsSchema } from "./media-convert.js";
import {
  animationDocumentResultSchema,
  animationDuplicateParamsSchema,
  animationEntrySchema,
  animationOpenResultSchema,
  animationSaveParamsSchema,
  animationsListSchema,
  animationTargetSchema,
} from "./animation-library.js";
import { animationHideParamsSchema, animationHideResultSchema, animationTestParamsSchema, animationTestResultSchema } from "./animation-test.js";
import {
  animationRemoveResultSchema,
  animationRenameParamsSchema,
  animationSetCopyParamsSchema,
  animationSetCreateParamsSchema,
  animationSetRemoveParamsSchema,
  animationSetRemoveResultSchema,
  animationSetSchema,
  animationSetsListSchema,
  animationSetTargetSchema,
  animationSetUpdateParamsSchema,
} from "./animation-sets.js";
import { animationUsageParamsSchema, animationUsageSchema } from "./animation-usage.js";
import { windowFaultSchema } from "./window-fault.js";
import {
  alertUseAnimationParamsSchema,
  channelRewardsSchema,
  ruleTestAnimationParamsSchema,
  ruleTestAnimationResultSchema,
  ruleUseAnimationParamsSchema,
  ruleUseAnimationResultSchema,
} from "./animation-assign.js";
import {
  packageApplyParamsSchema,
  packageApplyResultSchema,
  packageCancelParamsSchema,
  packageDocumentParamsSchema,
  packageExportParamsSchema,
  packageExportResultSchema,
  packageInspectionSchema,
  packageInspectParamsSchema,
  packagePlanParamsSchema,
  packagePlanSchema,
} from "./animation-packages.js";
import { packageImportProgressSchema } from "./package-import-progress.js";
import { chatPanelLogChangeSchema, chatPanelLogSchema, chatSendParamsSchema, chatSendResultSchema, chatStateSchema } from "./chat.js";
import { automodAnswerParamsSchema, automodAnswerResultSchema } from "./automod.js";
import { chatPinParamsSchema, chatPinResultSchema, chatPinStateSchema } from "./chat-pin.js";
import {
  blockedWordsListSchema,
  CHAT_FILTER_LIMITS,
  chatCaughtSaidSchema,
  chatFilterAnswerParamsSchema,
  chatFilterResultSchema,
  chatFilterSaveSchema,
  chatFiltersStateSchema,
  chatFilterTryParamsSchema,
  chatFilterTryResultSchema,
  FAMILY_PARTS,
  familySetParamsSchema,
  swearLevelSchema,
} from "./chat-filters.js";
import {
  showAnswerParamsSchema,
  showCreateParamsSchema,
  showFromParamsSchema,
  showGoToParamsSchema,
  showIdParamsSchema,
  showMoveParamsSchema,
  showRestoreParamsSchema,
  showSaveParamsSchema,
  showThingIdSchema,
  showTryParamsSchema,
  showTryResultSchema,
  showsResultSchema,
  showsStateSchema,
} from "./shows.js";
import {
  preshowFixParamsSchema,
  preshowLevelSchema,
  preshowListenParamsSchema,
  preshowResultSchema,
  preshowSaveParamsSchema,
  preshowStateSchema,
  preshowTickParamsSchema,
} from "./preshow.js";
import {
  scheduleAddParamsSchema,
  scheduleCancelParamsSchema,
  scheduleChangeParamsSchema,
  scheduleHolidayParamsSchema,
  schedulePutBackParamsSchema,
  scheduleRemoveParamsSchema,
  scheduleResultSchema,
  scheduleStateSchema,
  scheduleUseDueParamsSchema,
  scheduleWeekParamsSchema,
  scheduleWeekSchema,
} from "./schedule.js";
import {
  warningsPressResultSchema,
  warningsSampleResultSchema,
  warningsSaveParamsSchema,
  warningsStateSchema,
  warningsSwitchParamsSchema,
  warningVoiceStateSchema,
} from "./warnings.js";
import {
  raidCancelShoutoutParamsSchema,
  raidPrepareParamsSchema,
  raidPrepareResultSchema,
  raidResultSchema,
  raidRetryParamsSchema,
  raidSaveSettingsParamsSchema,
  raidWelcomeParamsSchema,
  raidWelcomeStateSchema,
} from "./raid-welcome.js";
import {
  wheelCreateParamsSchema,
  wheelIdParamsSchema,
  wheelRestoreParamsSchema,
  wheelSaveParamsSchema,
  wheelSetOnParamsSchema,
  wheelSpinParamsSchema,
  wheelSpinResultSchema,
  wheelsResultSchema,
  wheelsStateSchema,
  wheelTryParamsSchema,
  wheelTryResultSchema,
} from "./wheels.js";
import {
  recapIdParamsSchema,
  recapPostParamsSchema,
  recapReadResultSchema,
  recapSettingsParamsSchema,
  recapsResultSchema,
  recapsStateSchema,
  recapWatchParamsSchema,
  recapWatchResultSchema,
} from "./recaps.js";
import { endCreditsOnStreamSchema } from "./end-credits.js";
import {
  regularsDeleteRoleParamsSchema,
  regularsForgetParamsSchema,
  regularsGetParamsSchema,
  regularsGiveRoleParamsSchema,
  regularsGetResultSchema,
  regularsListParamsSchema,
  regularsListSchema,
  regularsNoteParamsSchema,
  regularsResultSchema,
  regularsRoleUseSchema,
  regularsSaveRoleParamsSchema,
  regularsSaveSettingsParamsSchema,
  regularsStateSchema,
  regularsTalkedParamsSchema,
  regularsTalkedSchema,
} from "./regulars.js";
import {
  discordConnectParamsSchema,
  discordMessageSchema,
  discordPreviewParamsSchema,
  discordResultSchema,
  discordSaveParamsSchema,
  discordStateSchema,
  DISCORD_ACTION,
} from "./discord.js";
// Decision 68: giveaways.
import { rehearsalBusyParamsSchema, rehearsalMakeParamsSchema, rehearsalResultSchema, rehearsalStartParamsSchema, rehearsalStateSchema } from "./rehearsal.js";
import { panicDropHeldParamsSchema, panicPressParamsSchema, panicSettingsSchema, panicStateSchema, panicStepParamsSchema } from "./panic.js";
import { shieldModeSetParamsSchema, shieldModeSetResultSchema, shieldModeStateSchema } from "./shield-mode.js";
import { chatSetShowOthersParamsSchema, chatSharedPictureParamsSchema, chatSharedPictureResultSchema, chatSharedStateSchema } from "./shared-chat.js";
import { chatPictureRequestSchema, chatPictureResultSchema } from "./chat-pictures.js";
import { chatHighlightHideResultSchema, chatHighlightShowParamsSchema, chatHighlightShowResultSchema, chatHighlightStateSchema } from "./chat-highlight.js";
import {
  chatChattersResultSchema,
  chatModerateParamsSchema,
  chatModerateResultSchema,
  chatSettingsStateSchema,
  chatUserResultSchema,
  chatUserTargetSchema,
} from "./moderation.js";
import {
  chatCommandInputSchema,
  chatCommandSchema,
  commandGroupInputSchema,
  commandGroupRestoreSchema,
  commandGroupSchema,
  commandGroupSetEnabledSchema,
  commandGroupTargetSchema,
  commandsItemTargetSchema,
  commandsListSchema,
  commandsSetEnabledSchema,
  commandsSettingsInputSchema,
  commandsSettingsSchema,
  timedMessageInputSchema,
  timedMessagePostResultSchema,
  timedMessageSchema,
} from "./commands.js";
import { queueParams, queueReleaseResultSchema, queueSettingsPatchSchema, queueSettingsSchema, queueStateSchema } from "./queues.js";
import {
  rewardRecreateParamsSchema,
  rewardRequestsSchema,
  rewardResolveParamsSchema,
  rewardResolveResultSchema,
  rewardSaveParamsSchema,
  rewardSchema,
  rewardSetEnabledParamsSchema,
  rewardsPageSchema,
  rewardTargetSchema,
} from "./rewards.js";
import {
  RULE_LIMITS,
  ruleExportResultSchema,
  ruleIdSchema,
  ruleImportParamsSchema,
  ruleImportResultSchema,
  ruleKindSchema,
  ruleSampleSchema,
  readAtSchema,
  ruleSaveParamsSchema,
  rulesPutBackParamsSchema,
  rulesCatalogueSchema,
  ruleTargetSchema,
  ruleTestResultSchema,
  ruleViewSchema,
  triggerSchema,
} from "./rules.js";
import {
  programAllowParamsSchema,
  programAllowResultSchema,
  stepTestResultSchema,
  WEB_AND_PROGRAM_ACTIONS,
  webSecretParamsSchema,
  webSecretResultSchema,
} from "./web-and-programs.js";
import { alertAudioChangeSchema, alertAudioSchema } from "./alert-audio.js";
import {
  counterChangeSchema,
  counterCreateSchema,
  counterPlaceSchema,
  counterSchema,
  countersListSchema,
  counterTargetSchema,
  counterUpdateSchema,
} from "./counters.js";
// Decision record 66: Sounds (S-56 to S-59, D-54).
import {
  soundFileFactsSchema,
  soundMarksSchema,
  soundsAddStartersParamsSchema,
  soundsFileParamsSchema,
  soundsNameCheckSchema,
  soundsNameParamsSchema,
  soundsPageParamsSchema,
  soundsResultSchema,
  soundsSaveParamsSchema,
  soundsSaveSettingsParamsSchema,
  soundsStateSchema,
  soundStartersSchema,
  soundsSwitchParamsSchema,
  soundsTargetParamsSchema,
  soundsTestParamsSchema,
  soundsTestResultSchema,
} from "./sounds.js";
import {
  modViewChannelParamsSchema,
  modViewClashParamsSchema,
  modViewNoteParamsSchema,
  modViewRaidParamsSchema,
  modViewResultSchema,
  modViewSetModParamsSchema,
  modViewSetOnParamsSchema,
  modViewStateSchema,
  modViewUndoParamsSchema,
  modViewUnmuteParamsSchema,
  modViewUserParamsSchema,
  modViewWindowCallParamsSchema,
  modViewWindowCallResultSchema,
  modViewWindowSessionSchema,
} from "./modview.js";
// Decision record 63: the quote book (S-52).
import {
  quotesAddParamsSchema,
  quotesCsvResultSchema,
  quotesEditParamsSchema,
  quotesListParamsSchema,
  quotesListSchema,
  quotesRemoveParamsSchema,
  quotesResultSchema,
  quotesSaveSettingsParamsSchema,
  quotesStateSchema,
} from "./quotes.js";
import {
  assistantAddParamsSchema,
  assistantAddResultSchema,
  assistantAddToAppParamsSchema,
  assistantAnswerParamsSchema,
  assistantAnswerResultSchema,
  assistantInstallParamsSchema,
  assistantInstallResultSchema,
  assistantSchema,
  assistantsStateSchema,
  assistantTargetSchema,
  assistantUndoParamsSchema,
  assistantUndoResultSchema,
  assistantUpdateParamsSchema,
} from "./assistants.js";
import { adStartParamsSchema, adStartResultSchema, raidStartParamsSchema, raidStartResultSchema } from "./twitch-manage.js";
import {
  raidFavouriteParamsSchema,
  raidPreviewParamsSchema,
  raidPreviewResultSchema,
  raidSearchParamsSchema,
  raidSearchResultSchema,
  raidsStateSchema,
  raidSuggestionsSchema,
} from "./raids.js";
import { adSnoozeResultSchema, streamStatsSchema } from "./stream-stats.js";
import {
  exportChoiceSchema,
  exportPlanSchema,
  filePathParamsSchema,
  profileExportParamsSchema,
  profileExportResultSchema,
  profileImportResultSchema,
  profileImportParamsSchema,
  profileInspectionSchema,
  recentLogParamsSchema,
  recentLogSchema,
  restorePreviewSchema,
  restoreResultSchema,
  settingsBackupsSchema,
  settingsRestoreParamsSchema,
  supportBundleResultSchema,
} from "./app-pages.js";
import { defineContract, defineMethod, defineTopic, type Contract, type MethodHandlers } from "./contract.js";
import {
  backupAfterRestoreSchema,
  backupChosenSchema,
  backupInspectParamsSchema,
  backupInspectPathParamsSchema,
  backupListSchema,
  backupPasswordParamsSchema,
  backupPreviewSchema,
  backupRestartSchema,
  backupRestoreParamsSchema,
  backupRestoreResultSchema,
  backupRunNowResultSchema,
  backupScheduleParamsSchema,
  backupsStateSchema,
  backupTokenParamsSchema,
  backupUnlockParamsSchema,
  backupUnlockResultSchema,
  backupWalkMarkParamsSchema,
} from "./backups.js";
import {
  profileCreateParamsSchema,
  profileIdParamsSchema,
  profileRenameParamsSchema,
  profilesResultSchema,
  profilesStateSchema,
  profileUseParamsSchema,
} from "./profiles.js";
import {
  builtinClashParamsSchema,
  builtinCommandSaveParamsSchema,
  builtinCommandSchema,
  builtinCommandsListSchema,
  categorySearchParamsSchema,
  categorySearchResultSchema,
  streamInfoSaveParamsSchema,
  streamInfoSchema,
  twitchGoalsStateSchema,
} from "./stream-info.js";
import {
  obsConfigureSchema,
  obsEnsureSourcesResultSchema,
  obsEnsureSourcesSchema,
  obsLaunchResultSchema,
  obsSourceCheckSchema,
  obsRemoveSourcesResultSchema,
  obsServerGuideSchema,
  obsSourcesPlanSchema,
  obsInputSchema,
  obsInputTargetSchema,
  obsSceneItemSchema,
  obsSceneTargetSchema,
  obsSetInputMutedSchema,
  obsSetSourceVisibleSchema,
  obsWindowStateSchema,
} from "./obs.js";
import {
  obsAnswerRecordingResultSchema,
  obsAnswerRecordingSchema,
  obsFilterSchema,
  obsGetSourceFiltersSchema,
  obsRecordingStateSchema,
  obsSetRecordingSchema,
} from "./obs-control.js";
import {
  overlayCountdownParamsSchema,
  overlayThemeSettingsSchema,
  overlayThemeUseParamsSchema,
  overlayThemeTweakParamsSchema,
  overlayThemeUseResultSchema,
  overlayWidgetSetPropsParamsSchema,
  overlayWidgetsListSchema,
  overlayWidgetsParamsSchema,
} from "./overlay-screens.js";
import {
  overlayLayoutCreateParamsSchema,
  overlayLayoutCreateResultSchema,
  overlayLayoutDuplicateResultSchema,
  overlayLayoutRemoveResultSchema,
  overlayLayoutRenameParamsSchema,
  overlayLayoutRenameResultSchema,
  overlayLayoutFixParamsSchema,
  overlayLayoutFixResultSchema,
  overlaySceneLayoutParamsSchema,
  overlayLayoutRestoreParamsSchema,
  overlayLayoutScenesParamsSchema,
  overlayLayoutsStateResultSchema,
  overlayLayoutsGetParamsSchema,
  overlayLayoutsStateSchema,
  overlayLayoutTargetSchema,
  overlayScenesResultSchema,
  overlaySwapResultSchema,
  overlayWidgetCopyParamsSchema,
  overlayWidgetCopyResultSchema,
  overlayWidgetPutParamsSchema,
} from "./overlay-layouts.js";
import { playerWidgetSchema } from "./overlay-player.js";
import {
  ownThemeCreateParamsSchema,
  ownThemeExportCheckSchema,
  ownThemeExportParamsSchema,
  ownThemeExportResultSchema,
  ownThemeImportParamsSchema,
  ownThemeImportResultSchema,
  ownThemeInspectionSchema,
  ownThemeRemoveParamsSchema,
  ownThemeSaveParamsSchema,
  ownThemeSaveResultSchema,
  ownThemeSchema,
  ownThemesSettingsSchema,
  ownThemeTargetSchema,
  themePageMakeParamsSchema,
} from "./overlay-own-themes.js";
import { twitchAuthStateSchema, twitchConnectionStateSchema, twitchFeatureSchema, twitchSignInSchema, twitchSlotSchema, TWITCH_FEATURES } from "./twitch.js";
import { chatTestLinesResultSchema, noticeSchema, startupChoiceSchema, startupReportSchema, streamLiveSchema, testModeSchema } from "./shell-states.js";
import {
  overlayAddParamsSchema,
  overlayCanvasParamsSchema,
  overlayCanvasResultSchema,
  overlayCanvasUndoParamsSchema,
  overlayLayoutResultSchema,
  overlayPlaceParamsSchema,
  overlayPreviewChatParamsSchema,
  overlayPreviewSentSchema,
  overlayRemoveResultSchema,
  overlayWidgetResultSchema,
  overlayWidgetTargetSchema,
} from "./overlay-layout.js";
import { streamWidgetsStateSchema } from "./overlay-stream-widgets.js";
import {
  importRecordViewSchema,
  settingsImportApplySchema,
  settingsImportDetectSchema,
  settingsImportFindV1ParamsSchema,
  settingsImportFindV1Schema,
  settingsImportHideV1Schema,
  settingsImportLastSchema,
  settingsImportPlacedSchema,
  settingsImportPlaceSchema,
  settingsImportPlacesSchema,
  settingsImportUndoPreviewSchema,
  settingsImportListParamsSchema,
  settingsImportListSchema,
  settingsImportPreviewSchema,
  settingsImportReadSchema,
  settingsImportUndoSchema,
} from "./settings-import.js";
import {
  pollDraftSchema,
  pollEndParamsSchema,
  pollsHideParamsSchema,
  pollsResultSchema,
  pollsStateSchema,
  pollsTestParamsSchema,
  predictionDraftSchema,
  predictionPayOutParamsSchema,
} from "./polls.js";
import {
  readAloudCleanUpParamsSchema,
  readAloudCleanUpResultSchema,
  readAloudPauseSchema,
  readAloudSayParamsSchema,
  readAloudSayResultSchema,
  readAloudSettingsPatchSchema,
  readAloudStateSchema,
  readAloudTakeAppendParamsSchema,
  readAloudTakeBeginParamsSchema,
  readAloudVoiceMakeResultSchema,
  readAloudVoiceSaveParamsSchema,
  readAloudVoiceSchema,
  readAloudVoiceTargetSchema,
  takeCheckSchema,
  takeIdSchema,
  voiceIdSchema,
} from "./read-aloud.js";
import { addCommandPacksParamsSchema, addCommandPacksResultSchema, commandPacksSchema } from "./command-packs.js";
import {
  commandPackApplyResultSchema,
  commandPackExportParamsSchema,
  commandPackExportResultSchema,
  commandPackInspectionSchema,
  commandPackInspectParamsSchema,
  commandPackTargetSchema,
} from "./command-pack-files.js";
import { obsInstallSchema, obsServerSwitchSchema } from "./obs-setup.js";
import { setupMarkParamsSchema, setupMusicParamsSchema, setupStateSchema, setupStatusParamsSchema } from "./setup.js";
import {
  obsArrangeParamsSchema,
  obsArrangeResultSchema,
  obsBuildCheckSchema,
  obsBuildInfoSchema,
  obsBuildParamsSchema,
  obsBuildResultSchema,
  obsBuiltRemoveParamsSchema,
  obsBuiltRemoveResultSchema,
  obsBuiltStateSchema,
  obsBuiltUndoParamsSchema,
  obsChooseDeviceParamsSchema,
  obsChooseDeviceResultSchema,
  obsDevicesParamsSchema,
  obsDevicesResultSchema,
  obsSetTransitionParamsSchema,
  obsSetTransitionResultSchema,
} from "./obs-build.js";
import { activityChangeSchema, activityListSchema, ruleRunNowParamsSchema, ruleRunNowResultSchema } from "./activity.js";

/** A settings area such as "app", "twitch", "obs", "rules", "layouts", "music". The settings module decides which exist. */
export const settingsAreaSchema = z
  .string()
  .max(32)
  .regex(/^[a-z][a-z0-9-]*$/, "settings area must be a lower-case word");

const noParams = z.object({});

/** Same values as the diagnostics module's HealthState. "off": not set up, switched off or waiting; grey, never a fault. */
export const healthStateSchema = z.enum(["ok", "off", "degraded", "failed"]);
export type HealthState = z.output<typeof healthStateSchema>;

/** Same values as the diagnostics module's HealthOff: why a check is "off". */
export const healthOffSchema = z.enum(["not-set-up", "switched-off", "closed", "waiting"]);
export type HealthOff = z.output<typeof healthOffSchema>;

/** Same values as the diagnostics module's HealthFixCode. */
export const healthFixSchema = z.enum(["add-overlay"]);

/** One named check. Same fields as one entry of the diagnostics module's `health()` list. */
export const healthCheckReportSchema = z.object({
  name: z.string().max(64),
  state: healthStateSchema,
  /** Short plain-English reason, already redacted by diagnostics. */
  reason: z.string().max(1000),
  /** Set while the Core can put the problem right itself. "add-overlay": obs.ensureSources for the scene on air. */
  fix: healthFixSchema.optional(),
  /** Set exactly when the state is "off": why. */
  off: healthOffSchema.optional(),
});
export type HealthCheckReport = z.output<typeof healthCheckReportSchema>;

export const healthReportSchema = z.object({
  /** The worst state among the checks; "ok" when there are none. "off" counts as "ok" here, so it is never the overall state. */
  overall: healthStateSchema,
  checks: z.array(healthCheckReportSchema).max(100),
  /** Milliseconds since the Unix epoch. */
  checkedAt: z.number().int().nonnegative(),
});
export type HealthReport = z.output<typeof healthReportSchema>;

/** The overlay server's bound address. OBS browser sources point at http://<host>:<port>/... */
export const overlayAddressSchema = z.object({
  host: z.string().max(64),
  port: z.number().int().min(1).max(65535),
  /** The port asked for (the setting). Differs from `port` when that one was taken. */
  requestedPort: z.number().int().min(0).max(65535),
  /** True when the server had to move to another port; OBS sources must be pointed at the new one. */
  moved: z.boolean(),
});
export type OverlayAddress = z.output<typeof overlayAddressSchema>;

export const appStatusSchema = z.object({
  protocolVersion: z.number().int().positive(),
  versions: z.object({
    app: z.string().max(64),
    node: z.string().max(64),
  }),
  uptimeSeconds: z.number().nonnegative(),
  windowsOpen: z.object({
    dashboard: z.boolean(),
    studio: z.boolean(),
  }),
  /** Where the overlay server listens, or null when it is not running (see diagnostics.health for why). */
  overlay: overlayAddressSchema.nullable(),
  /** The overlay's page is open and answering, in OBS or wherever else it was added (W-16 "Check OBS"). */
  overlayPage: z.boolean().optional(),
});
export type AppStatus = z.output<typeof appStatusSchema>;

const settingsDocument = z.object({ area: settingsAreaSchema, value: z.unknown() });

/**
 * The areas `settings.changed` tells the windows about: those a window follows there. The others
 * have topics of their own, or are the Core's own records, some of them long and saved every few
 * seconds (who has chatted, donations, what each rule did).
 */
export const WINDOW_SETTINGS_AREAS = [
  "app",
  // S-19: every window follows it at once.
  "appearance",
  "updates",
  "guidance",
  "notifications",
  "dashboard-layout",
  "scheduler",
  "rules",
  "commands",
  "builtin-commands",
  "counters",
  "assets",
  "media-import",
  "overlay-layout",
  "overlay-theme",
  "overlay-own-themes",
  "overlay-events",
  "stream-tops",
] as const;

// The methods are three named objects and the contract's type is written from them (lesson 199): the whole
// contract inferred in one piece is longer than the compiler will write out (TS7056).
const appMethodsA = {
  "app.ping": defineMethod({
    params: noParams,
    /** The Core's clock, milliseconds since the Unix epoch. */
    result: z.object({ time: z.number() }),
  }),
  "app.getStatus": defineMethod({ params: noParams, result: appStatusSchema }),
  /**
   * "Are you still there?", asked every few seconds by the window process, which ends a Core that has
   * stopped answering (core-launch/watch-core.ts). `started`: it has finished starting and is not
   * stopping. Not offered to pages.
   */
  "app.heartbeat": defineMethod({ params: noParams, result: z.object({ pid: z.number().int().positive(), started: z.boolean() }) }),
  /** Core answers, then stops cleanly and its process exits 0. How the tray helper and shell quit (Windows has no SIGTERM). */
  "app.quit": defineMethod({ params: noParams, result: z.null() }),
  /**
   * The window process heard `app.quitAsked`, and calls app.quit once no window has unsaved work. Without this the
   * Core quits by itself. Not offered to pages.
   */
  "app.quitHeard": defineMethod({ params: noParams, result: z.null() }),
  /**
   * The window process says which windows it has open (task 1.8). The Core shows this in
   * app.getStatus while process `pid` is alive, so a window process that dies without saying
   * goodbye stops counting. Not offered to pages: only the window process's main side calls it.
   */
  "app.reportWindows": defineMethod({
    params: z.object({
      pid: z.number().int().positive(),
      dashboard: z.boolean(),
      studio: z.boolean(),
      /** With no window open, the process stays to hold the global hotkeys: the Core leaves it running. */
      hotkeys: z.boolean().optional(),
      /** The same, for what plays with every window closed: the web player, and the Listen player (`music.listenPlayer`). */
      sound: z.boolean().optional(),
      /** The same, for a mod view window (MV-18, decision record 64) still open after the dashboard and Studio closed. */
      modView: z.boolean().optional(),
      /** The same, for an extra window (D-61) that is still asking about its unsaved work after the dashboard closed. */
      extra: z.boolean().optional(),
    }),
    result: z.null(),
  }),
  "settings.get": defineMethod({ params: z.object({ area: settingsAreaSchema }), result: settingsDocument }),
  /** Returns the document as saved, after the settings module has validated it. */
  "settings.set": defineMethod({ params: settingsDocument, result: settingsDocument }),

  /** Twitch sign-in state for both account slots (task 2.1). Same as the `twitch.auth` topic. */
  "twitch.getAuth": defineMethod({ params: noParams, result: twitchAuthStateSchema }),
  /**
   * Starts a device-code sign-in for a slot and returns the code and link to show. The outcome
   * arrives on `twitch.auth`. On a signed-in slot it adds the features asked for and keeps the
   * existing session until the new one succeeds. The bot slot always asks only for "chat-send".
   */
  "twitch.signIn": defineMethod({
    params: z.object({
      slot: twitchSlotSchema,
      features: z.array(twitchFeatureSchema).max(TWITCH_FEATURES.length).optional(),
      /** S-03 "Use a different account": any Twitch account may approve; the one signed in keeps working until it does. */
      switchAccount: z.boolean().optional(),
    }),
    result: twitchSignInSchema,
  }),
  /** Stops a sign-in that is waiting for approval. A signed-in session is untouched. */
  "twitch.cancelSignIn": defineMethod({ params: z.object({ slot: twitchSlotSchema }), result: z.null() }),
  /** Signs the slot out and forgets its tokens. */
  "twitch.signOut": defineMethod({ params: z.object({ slot: twitchSlotSchema }), result: z.null() }),
  /** The live event connection to Twitch (task 2.2). Same as the `twitch.connection` topic. No event contents. */
  "twitch.getConnection": defineMethod({ params: noParams, result: twitchConnectionStateSchema }),
  /** X-01 "Try now": while the live event connection is waiting to reconnect, tries at once. Does nothing otherwise. */
  "twitch.retry": defineMethod({ params: noParams, result: z.null() }),

  // ---- The setup wizard (W-01 to W-25, decision record 53): only how far it has got. Each answers the new state,
  // which is also the `setup.state` topic. ----
  "setup.get": defineMethod({ params: noParams, result: setupStateSchema }),
  /** A step's Continue or Skip for now. "finish" done finishes setup. */
  "setup.mark": defineMethod({ params: setupMarkParamsSchema, result: setupStateSchema }),
  /** Get started and Continue setup ("open"); Skip setup for now and Finish later ("later"); the banner's close ("finished"). */
  "setup.setStatus": defineMethod({ params: setupStatusParamsSchema, result: setupStateSchema }),
  /** W-11's ticks. */
  "setup.setMusic": defineMethod({ params: setupMusicParamsSchema, result: setupStateSchema }),
  /** W-18 "Start again": every step to do again. What was set up is kept. */
  "setup.restart": defineMethod({ params: noParams, result: setupStateSchema }),

  // ---- OBS (tasks 3.1, 3.5, 3.6). Every method fails with a plain reason when OBS is closed or
  // switched off; no password is ever in a result. ----
  /** The OBS connection, scenes and health. Same as the `obs.state` topic. */
  "obs.getState": defineMethod({ params: noParams, result: obsWindowStateSchema }),
  /** Tries to connect now (the "Try again" button). Does nothing while connected. */
  "obs.retry": defineMethod({ params: noParams, result: z.null() }),
  /** Changes ShowSteward's OBS settings and reconnects. Returns the state, never the password. */
  "obs.configure": defineMethod({ params: obsConfigureSchema, result: obsWindowStateSchema }),
  "obs.switchScene": defineMethod({ params: obsSceneTargetSchema, result: z.null() }),
  "obs.setSourceVisible": defineMethod({ params: obsSetSourceVisibleSchema, result: z.null() }),
  "obs.setInputMuted": defineMethod({ params: obsSetInputMutedSchema, result: z.null() }),
  /** Returns whether the input is muted now. */
  "obs.toggleInputMute": defineMethod({ params: obsInputTargetSchema, result: z.object({ muted: z.boolean() }) }),
  /** The items in one scene, for choosing a source to show or hide. */
  "obs.getSceneItems": defineMethod({ params: obsSceneTargetSchema, result: z.object({ items: z.array(obsSceneItemSchema).max(2000) }) }),
  /** Every OBS input, for choosing one to mute. */
  "obs.getInputs": defineMethod({ params: noParams, result: z.object({ inputs: z.array(obsInputSchema).max(2000) }) }),

  "obs.planSources": defineMethod({ params: noParams, result: obsSourcesPlanSchema }),
  "obs.ensureSources": defineMethod({ params: obsEnsureSourcesSchema, result: obsEnsureSourcesResultSchema }),
  "obs.removeSources": defineMethod({ params: noParams, result: obsRemoveSourcesResultSchema }),
  "obs.getServerGuide": defineMethod({ params: noParams, result: obsServerGuideSchema }),
  /**
   * X-01 and X-13 "Open OBS": starts OBS on this computer, if ShowSteward can find it installed.
   * Never closes or restarts it. A result, not an error, when it cannot: `message` says why.
   */
  "obs.launch": defineMethod({ params: noParams, result: obsLaunchResultSchema }),
  /** W-05: whether OBS is on this computer, which version, and whether it is open. */
  "obs.getInstall": defineMethod({ params: noParams, result: obsInstallSchema }),
  /**
   * W-05 "Close OBS and we will switch it on": OBS is asked to close, its WebSocket server is switched on with a
   * password, and OBS opens again. Answers at once; `obs.serverSwitch` follows it. Refused while streaming or recording.
   */
  "obs.turnOnServer": defineMethod({ params: noParams, result: obsServerSwitchSchema }),
  /** Stops waiting for OBS to close, or puts a finished switch back to idle. Nothing already changed is undone. */
  "obs.cancelServerSwitch": defineMethod({ params: noParams, result: obsServerSwitchSchema }),
  /** Same as the `obs.serverSwitch` topic. */
  "obs.getServerSwitch": defineMethod({ params: noParams, result: obsServerSwitchSchema }),
  /** S-05, X-05 and X-13: the last check of ShowSteward's own source in OBS. Same as the `obs.sources` topic. */
  "obs.getSourceCheck": defineMethod({ params: noParams, result: obsSourceCheckSchema }),
  /** S-05 "Check again": checks ShowSteward's source in OBS now and returns the result (also published on `obs.sources`). */
  "obs.checkSources": defineMethod({ params: noParams, result: obsSourceCheckSchema }),
  // ---- More OBS control (decision record 38): filters for the rule editor, and recording (D-31). ----
  /** The filters on one OBS source, for choosing one to turn on or off (S-17). */
  "obs.getSourceFilters": defineMethod({ params: obsGetSourceFiltersSchema, result: z.object({ filters: z.array(obsFilterSchema).max(500) }) }),
  /** The streamer's own press (the dashboard, a deck button, a hotkey): starts or stops recording without asking. */
  "obs.setRecording": defineMethod({ params: obsSetRecordingSchema, result: z.null() }),
  /** D-31: questions from rules waiting for an answer, and recording activity. Same as the `obs.recording` topic. */
  "obs.getRecording": defineMethod({ params: noParams, result: obsRecordingStateSchema }),
  /** D-31 Allow or Not now. The first answer counts; a late one is a plain message, not an error. */
  "obs.answerRecording": defineMethod({ params: obsAnswerRecordingSchema, result: obsAnswerRecordingResultSchema }),

  // ---- Alerts (mock-ups S-09, S-10, S-11). Each alert is a rule of kind "alert". A save that
  // breaks a rule fails as bad_request with the Core's own plain words. Every change is announced
  // on `settings.changed` for the area "rules". ----
  /**
   * Plays a sample alert on the overlay only, marked as a test: one alert by id with an editable
   * sample (S-10 "Test in OBS", S-09 and S-11 "Test"), or, the older form, every alert for one
   * kind of Twitch event. Never sends chat, never acts on Twitch or OBS: an alert whose rule
   * would is not played, and the result says why.
   */
  "alerts.test": defineMethod({ params: alertTestParamsSchema, result: alertTestResultSchema }),
  /** S-09: every alert in order, with its animation, sound and variations, and the set they share. */
  "alerts.list": defineMethod({ params: noParams, result: alertsListSchema }),
  /** Alert types, the animations to pick from by group, alert sets, sounds and limits. */
  "alerts.catalogue": defineMethod({ params: noParams, result: alertsCatalogueSchema }),
  "alerts.get": defineMethod({ params: alertTargetSchema, result: alertSchema }),
  /** S-10. No id adds an alert of `type` (S-01 "Add an alert"); an id changes that one. Returns it as saved. `readAt`: see readAtSchema. */
  "alerts.save": defineMethod({ params: z.object({ alert: alertInputSchema, readAt: readAtSchema.optional() }), result: alertSchema }),
  "alerts.setEnabled": defineMethod({ params: z.object({ id: alertIdSchema, enabled: z.boolean() }), result: alertSchema }),
  /** Removes an alert (one added with S-01 "Add an alert", say). Its rule goes; nothing else changes. */
  "alerts.remove": defineMethod({ params: alertTargetSchema, result: z.null() }),
  /** S-11: the whole ordered list of variations; the first that fits is used. */
  "alerts.saveVariations": defineMethod({
    params: z.object({ id: alertIdSchema, variations: alertInputSchema.shape.variations.unwrap(), readAt: readAtSchema.optional() }),
    result: alertSchema,
  }),
  /** S-10 "Reset to built-in": the alert as ShowSteward first set it up for its type (stays on or off as it is). */
  "alerts.reset": defineMethod({ params: alertTargetSchema, result: alertSchema }),
  /** S-09 "Use one set for every alert": each alert's main animation becomes the set's one for it. A set of the streamer's own works the same. */
  "alerts.useSet": defineMethod({
    params: z.object({ set: z.string().max(32) }),
    result: z.object({ changed: z.number().int().min(0), skipped: z.array(z.object({ id: alertIdSchema, reason: z.string().max(300) })).max(1000) }),
  }),
  /** S-11 "Try an amount": which line an amount would use. Money is in the alert's currency. */
  "alerts.tryAmount": defineMethod({
    params: z.object({ id: alertIdSchema, amount: z.number().min(0).max(ALERTS_LIMITS.maxAmount) }),
    result: z.object({ variation: z.number().int().min(1).nullable(), message: z.string().max(300) }),
  }),
  /** S-10 "Play": what the alert would send to the overlay for a sample, for the window's own player. Plays nothing. */
  "alerts.preview": defineMethod({ params: z.object({ id: alertIdSchema, sample: alertSampleSchema.optional() }), result: alertPreviewSchema }),
  /** S-A11: the alert plays this animation from now on (main, or one variation); null puts back its built-in one. Returns it as saved. */
  "alerts.useAnimation": defineMethod({ params: alertUseAnimationParamsSchema, result: alertSchema }),
  // ---- Chat panel (tasks 2.4 and 2.4a). Reading chat needs no call: lines arrive on `chat.log`. ----
  /** Whether a typed message can be sent, who automatic messages come from, and any notice. Same as the `chat.state` topic. */
  "chat.getState": defineMethod({ params: noParams, result: chatStateSchema }),
  /** The newest chat lines, oldest first. The `chat.log` topic sends the same as its first message. */
  "chat.getLog": defineMethod({ params: noParams, result: chatPanelLogSchema }),
  /**
   * Sends a message the streamer typed. It always goes from their own account (decision record
   * 27), never the bot's. Never fails as a call: the result says plainly why a message was not
   * sent. The message also appears on `chat.log` at once, as sending, then sent or not sent.
   */
  "chat.send": defineMethod({ params: chatSendParamsSchema, result: chatSendResultSchema }),
  /**
   * An emote, a chat badge or a cheermote as Twitch draws it, as a data: URL: the Core fetches it from Twitch's
   * picture servers, because a window loads nothing from the internet. Null when it can't be had; never fails as a call.
   */
  "chat.getPicture": defineMethod({ params: chatPictureRequestSchema, result: chatPictureResultSchema }),
  // ---- Moderating chat (D-06 to D-10), through Helix with the channel account's sign-in. ----
  /** Delete, clear, timeout, ban, unban, warn, shoutout, VIP, moderator, announce or change chat modes. Never fails as a call: the result says why. */
  "chat.moderate": defineMethod({ params: chatModerateParamsSchema, result: chatModerateResultSchema }),
  /** The chat modes (slow, followers-only, ...). Same as the `chat.settings` topic. */
  "chat.getSettings": defineMethod({ params: noParams, result: chatSettingsStateSchema }),
  /** Everyone in chat now, from Twitch's Get Chatters (a few minutes behind). */
  "chat.getChatters": defineMethod({ params: noParams, result: chatChattersResultSchema }),
  /** A viewer's details for the user card (D-09): account age, follow, subscription, role, ban. */
  "chat.getUser": defineMethod({ params: z.object({ user: chatUserTargetSchema }), result: chatUserResultSchema }),
  // ---- AutoMod, pins and the chat highlight (D-29, D-30, O-11; decision record 38). ----
  /** D-29: Allow or Deny a message AutoMod holds. The held line on `chat.log` follows the answer. Never fails as a call. */
  "automod.answer": defineMethod({ params: automodAnswerParamsSchema, result: automodAnswerResultSchema }),
  /** D-30 "Pin message": pinned at the top of Twitch chat until unpinned or the stream ends. Replaces the one ShowSteward pinned. */
  "chat.pin": defineMethod({ params: chatPinParamsSchema, result: chatPinResultSchema }),
  /** D-30 "Unpin": takes the pin ShowSteward made off Twitch chat. */
  "chat.unpin": defineMethod({ params: noParams, result: chatPinResultSchema }),
  /** The message ShowSteward pinned. Same as the `chat.pinned` topic. */
  "chat.getPinned": defineMethod({ params: noParams, result: chatPinStateSchema }),
  /** D-30 "Show on stream": the message on the chat highlight card (O-11), replacing the one showing. Adds the spot the first time. */
  "chatHighlight.show": defineMethod({ params: chatHighlightShowParamsSchema, result: chatHighlightShowResultSchema }),
  /** D-30 "Hide", S-O13 "Hide it": takes the card off the overlay. */
  "chatHighlight.hide": defineMethod({ params: noParams, result: chatHighlightHideResultSchema }),
  /** The message on stream now. Same as the `chatHighlight.state` topic. */
  "chatHighlight.get": defineMethod({ params: noParams, result: chatHighlightStateSchema }),
  // ---- Shield mode and shared chat (D-34, D-35; decision record 40). ----
  /** D-34: whether shield mode is on, who turned it on and when. Same as the `shield.state` topic. */
  "shield.get": defineMethod({ params: noParams, result: shieldModeStateSchema }),
  /** D-34: turns shield mode on or off at once, with no check first (it is for emergencies). Never fails as a call. */
  "shield.set": defineMethod({ params: shieldModeSetParamsSchema, result: shieldModeSetResultSchema }),
  // ---- The panic button (D-36 to D-39, S-33; decision record 45; panic.ts). Every change also arrives on `panic.state`. ----
  "panic.get": defineMethod({ params: noParams, result: panicStateSchema }),
  /** Sets it off, once the button has been held (or clicked, when S-33 says so). Answers as soon as the steps have begun; already on, it changes nothing. */
  "panic.press": defineMethod({ params: panicPressParamsSchema, result: panicStateSchema }),
  /** Puts back what it changed, last step first, and lets go of what was held. Answers as soon as it has begun. */
  "panic.undo": defineMethod({ params: panicPressParamsSchema, result: panicStateSchema }),
  /** D-38 "Put back": one step only. Panic is over once nothing is left to put back. */
  "panic.putBack": defineMethod({ params: panicStepParamsSchema, result: panicStateSchema }),
  /** D-39 "Try again": the step again, or putting it back again after Undo. */
  "panic.retry": defineMethod({ params: panicStepParamsSchema, result: panicStateSchema }),
  /** "Drop everything held", for this panic. Nothing is dropped until Undo. */
  "panic.setDropHeld": defineMethod({ params: panicDropHeldParamsSchema, result: panicStateSchema }),
  /** Closes "Undone" on the bar, in every window. */
  "panic.close": defineMethod({ params: noParams, result: panicStateSchema }),
  /** S-33: all of its settings, saved as they change. */
  "panic.saveSettings": defineMethod({ params: z.object({ settings: panicSettingsSchema }), result: panicStateSchema }),
  // ---- The running order (D-41 to D-43, S-37, S-38; decision record 55; shows.ts). Every change also arrives on `shows.state`. ----
  "shows.get": defineMethod({ params: noParams, result: showsStateSchema }),
  /** S-37: a new show from a template, or a copy of one. `id` is the new one's. The first made is picked. */
  "shows.create": defineMethod({ params: showCreateParamsSchema, result: showsResultSchema }),
  /** S-37, S-38: the whole show as it is now. Refused when somebody else saved it since `rev`. */
  "shows.save": defineMethod({ params: showSaveParamsSchema, result: showsResultSchema }),
  /** Refused for the show that is running. */
  "shows.remove": defineMethod({ params: showIdParamsSchema, result: showsResultSchema }),
  /** Undo for a removed show. */
  "shows.restore": defineMethod({ params: showRestoreParamsSchema, result: showsResultSchema }),
  /** The one Start show starts. Refused while one runs. */
  "shows.pick": defineMethod({ params: showIdParamsSchema, result: showsResultSchema }),
  /** Runs the check, then starts the picked show, or asks first (D-43). Answers at once; the rest arrives on `shows.state`. */
  "shows.start": defineMethod({ params: showFromParamsSchema, result: showsResultSchema }),
  /** In the last part it ends the show. */
  "shows.next": defineMethod({ params: showMoveParamsSchema, result: showsResultSchema }),
  /** Does the earlier part again, without what can't be taken back. */
  "shows.back": defineMethod({ params: showMoveParamsSchema, result: showsResultSchema }),
  /** D-42: a part clicked in the list. */
  "shows.goTo": defineMethod({ params: showGoToParamsSchema, result: showsResultSchema }),
  /** "Stay here". */
  "shows.stay": defineMethod({ params: z.object({ on: z.boolean() }), result: showsResultSchema }),
  /** One thing of this part again. */
  "shows.retry": defineMethod({ params: z.object({ thing: showThingIdSchema }), result: showsResultSchema }),
  /** Asks first when there are parts left, or when the stream ends with it. */
  "shows.end": defineMethod({ params: showFromParamsSchema, result: showsResultSchema }),
  /** The answer to `asking`. One for a question that has gone changes nothing. */
  "shows.answer": defineMethod({ params: showAnswerParamsSchema, result: showsResultSchema }),
  /** S-38 "Try this part": chat messages and Twitch changes are listed, not sent. */
  "shows.try": defineMethod({ params: showTryParamsSchema, result: showTryResultSchema }),
  // ---- The pre-show check (D-41, D-43, S-39; decision record 55; preshow.ts). Every change also arrives on `preshow.state`. ----
  "preshow.get": defineMethod({ params: noParams, result: preshowStateSchema }),
  /** Looks at everything, for the picked show. Answers at once; the lines arrive on `preshow.state`. */
  "preshow.check": defineMethod({ params: noParams, result: preshowResultSchema }),
  /** Ends the check with what it has. */
  "preshow.stop": defineMethod({ params: noParams, result: preshowResultSchema }),
  /** A line's own button, when it says "core". The line is looked at again after it. */
  "preshow.fix": defineMethod({ params: preshowFixParamsSchema, result: preshowResultSchema }),
  "preshow.tick": defineMethod({ params: preshowTickParamsSchema, result: preshowResultSchema }),
  /** S-39: all of its settings, saved as they change. */
  "preshow.saveSettings": defineMethod({ params: preshowSaveParamsSchema, result: preshowResultSchema }),
  /** S-39's meter: `preshow.level` is sent while a window listens. */
  "preshow.listen": defineMethod({ params: preshowListenParamsSchema, result: preshowResultSchema }),
  // ---- The Twitch schedule (D-44, S-40, S-41; decision record 56; schedule.ts). Every change also arrives on `schedule.state`. ----
  "schedule.get": defineMethod({ params: noParams, result: scheduleStateSchema }),
  /** "Read again": from Twitch, now. */
  "schedule.refresh": defineMethod({ params: noParams, result: scheduleResultSchema }),
  /** The streams that begin in one week, Monday to Sunday. */
  "schedule.week": defineMethod({ params: scheduleWeekParamsSchema, result: scheduleWeekSchema }),
  "schedule.add": defineMethod({ params: scheduleAddParamsSchema, result: scheduleResultSchema }),
  /** A weekly stream at another time is refused with `asksToMove` until it is sent with `move`. */
  "schedule.change": defineMethod({ params: scheduleChangeParamsSchema, result: scheduleResultSchema }),
  /** Can't be undone: Twitch has no way back. */
  "schedule.cancel": defineMethod({ params: scheduleCancelParamsSchema, result: scheduleResultSchema }),
  /** A weekly stream goes from every week. */
  "schedule.remove": defineMethod({ params: scheduleRemoveParamsSchema, result: scheduleResultSchema }),
  "schedule.setHoliday": defineMethod({ params: scheduleHolidayParamsSchema, result: scheduleResultSchema }),
  /** D-41 "Use tonight's": the title and category of the stream that is due, on Twitch now. */
  "schedule.useDue": defineMethod({ params: scheduleUseDueParamsSchema, result: scheduleResultSchema }),
  /** A weekly stream that was lost while it was being moved: back on the schedule, or left off. */
  "schedule.putBack": defineMethod({ params: schedulePutBackParamsSchema, result: scheduleResultSchema }),
  // ---- Private warnings and the scene for ad breaks (D-45, S-42, S-48; decision record 58; warnings.ts). Every change also arrives on `warnings.state`. ----
  "warnings.get": defineMethod({ params: noParams, result: warningsStateSchema }),
  "warnings.saveSettings": defineMethod({ params: warningsSaveParamsSchema, result: warningsStateSchema }),
  /** "I'm being quiet": no more about the microphone for 30 minutes. */
  "warnings.quiet": defineMethod({ params: noParams, result: warningsPressResultSchema }),
  /** "5 more minutes" on the waiting scene that is up. */
  "warnings.moreTime": defineMethod({ params: noParams, result: warningsPressResultSchema }),
  /** "Switch to Gameplay": the waiting scene's way out, in OBS. */
  "warnings.switchTo": defineMethod({ params: warningsSwitchParamsSchema, result: warningsPressResultSchema }),
  /** S-48 "Go back now": back to the scene before the ads, before they end. */
  "warnings.adBack": defineMethod({ params: noParams, result: warningsPressResultSchema }),
  /** S-42 "Show me one": a Windows message as a warning sends it. */
  "warnings.showOne": defineMethod({ params: noParams, result: warningsSampleResultSchema }),
  /** S-42 "Hear it": the voice's words made on this PC, for the window to play on the Listen sound device. */
  "warnings.hear": defineMethod({ params: noParams, result: warningsSampleResultSchema }),
  // ---- Raid welcome (D-46, S-43, O-27; decision record 58; raid-welcome.ts). ----
  /** Same as the `raidWelcome.state` topic. */
  "raidWelcome.get": defineMethod({ params: noParams, result: raidWelcomeStateSchema }),
  /** D-46: what pressing Welcome them on this raid would do, with its ticks. Reads Twitch (their category and clips); changes nothing. */
  "raidWelcome.prepare": defineMethod({ params: raidPrepareParamsSchema, result: raidPrepareResultSchema }),
  /** D-46 "Welcome them": starts what is ticked, for this raid only. Answered once started; how it goes is in the state. Pressed twice, it does it once. */
  "raidWelcome.welcome": defineMethod({ params: raidWelcomeParamsSchema, result: raidResultSchema }),
  /** D-46 "Stop it": the clip goes. */
  "raidWelcome.stopClip": defineMethod({ params: noParams, result: raidResultSchema }),
  /** D-46 "Try again" on a step that failed. */
  "raidWelcome.retry": defineMethod({ params: raidRetryParamsSchema, result: raidResultSchema }),
  /** D-46 "Cancel" on a shoutout waiting its turn. */
  "raidWelcome.cancelShoutout": defineMethod({ params: raidCancelShoutoutParamsSchema, result: raidResultSchema }),
  /** Closes the finished welcome's panel. */
  "raidWelcome.dismiss": defineMethod({ params: noParams, result: raidWelcomeStateSchema }),
  /** S-43: every setting at once. */
  "raidWelcome.saveSettings": defineMethod({ params: raidSaveSettingsParamsSchema, result: raidWelcomeStateSchema }),
  /** S-43: asks OBS again whether "ShowSteward Clip" is in every scene. */
  "raidWelcome.checkSource": defineMethod({ params: noParams, result: raidWelcomeStateSchema }),
  /** S-43 "Add it to OBS": "ShowSteward Clip" in every scene, hidden until a clip plays. */
  "raidWelcome.addSource": defineMethod({ params: noParams, result: raidResultSchema }),
  /** S-43 "Try it": one of your own clips through the source. */
  "raidWelcome.tryClip": defineMethod({ params: noParams, result: raidResultSchema }),
  // ---- Wheels (S-44, O-25; decision record 58; wheels.ts). Every change also arrives on `wheels.state`. ----
  "wheels.get": defineMethod({ params: noParams, result: wheelsStateSchema }),
  "wheels.create": defineMethod({ params: wheelCreateParamsSchema, result: wheelsResultSchema }),
  /** The whole wheel, with the revision it was changed from: an older one is refused with `changedElsewhere`. */
  "wheels.save": defineMethod({ params: wheelSaveParamsSchema, result: wheelsResultSchema }),
  /** "All your wheels": switched off, nothing spins it. */
  "wheels.setOn": defineMethod({ params: wheelSetOnParamsSchema, result: wheelsResultSchema }),
  "wheels.remove": defineMethod({ params: wheelIdParamsSchema, result: wheelsResultSchema }),
  /** Undo for Delete. */
  "wheels.restore": defineMethod({ params: wheelRestoreParamsSchema, result: wheelsResultSchema }),
  /** Puts back every choice that was taken off. */
  "wheels.reset": defineMethod({ params: wheelIdParamsSchema, result: wheelsResultSchema }),
  /** "Spin on stream" and the Run menu: a spin of the streamer's own. It waits its turn, like an alert. */
  "wheels.spin": defineMethod({ params: wheelSpinParamsSchema, result: wheelSpinResultSchema }),
  /** S-44 "Try a spin": only in the Studio. */
  "wheels.try": defineMethod({ params: wheelTryParamsSchema, result: wheelTryResultSchema }),
  /**
   * D-10 "31 have talked this stream" (regulars.ts): who has sent a message in the stream live now, with how many, from
   * the Viewers records. Here, not with the other `regulars.*` methods, as appMethodsA is the shortest (lesson 203).
   */
  "regulars.talkedThisStream": defineMethod({ params: regularsTalkedParamsSchema, result: regularsTalkedSchema }),
  // [73 assistants] gap fixes 2026-12-22: what an assistant's Undo needs (S-26).
  /** Whether an OBS input is muted now. */
  "obs.getInputMuted": defineMethod({ params: obsInputTargetSchema, result: z.object({ muted: z.boolean() }) }),
  /** Undo for deleting a set of the streamer's own: the set back with its id, once its animations are back. */
  "animationSets.restore": defineMethod({ params: z.object({ set: animationSetSchema }), result: animationSetSchema }),
  /** S-13 Duplicate (AUD5-3): a copy made from the saved command, so it runs as the first does. */
  "commands.duplicate": defineMethod({ params: commandsItemTargetSchema, result: chatCommandSchema }),
  // ---- Command groups (S-12 "Commands in groups"). The groups come with `commands.list`; a change is announced on `settings.changed` for "commands". ----
  /** Makes a group (no id) or changes one; `commands`, when given, is every command in it. */
  "commands.saveGroup": defineMethod({ params: commandGroupInputSchema, result: commandGroupSchema }),
  /** Off: none of its commands run; their own switches are left as they are. */
  "commands.setGroupEnabled": defineMethod({ params: commandGroupSetEnabledSchema, result: commandGroupSchema }),
  /** Its commands leave it, keeping who can use them and their cooldowns as they are now. */
  "commands.removeGroup": defineMethod({ params: commandGroupTargetSchema, result: z.null() }),
  /**
   * The Core's own Undo for an assistant that deleted a group (S-26): the group comes back with its id, so its commands'
   * own records point at it again. Refused when that id or name is taken, or there are 20 groups. Not offered to pages.
   */
  "commands.restoreGroup": defineMethod({ params: commandGroupRestoreSchema, result: commandGroupSchema }),
  // ---- Building in OBS (decision record 20, roadmap 3.7; obs-build.ts). Only what ShowSteward made is changed or removed
  // without the streamer's yes; what it makes is recorded and listed on S-05. ----
  /** What OBS offers for building: its canvas, transitions and the kinds of source it can make. */
  "obsBuild.info": defineMethod({ params: noParams, result: obsBuildInfoSchema }),
  /** OBS's list of webcams, microphones, screens, windows or games, read from a source of that kind already in OBS. Changes nothing. */
  "obsBuild.devices": defineMethod({ params: obsDevicesParamsSchema, result: obsDevicesResultSchema }),
  /** What a build would do that needs the streamer's yes (their own scenes, files and addresses), and what stops it. Changes nothing. */
  "obsBuild.check": defineMethod({ params: obsBuildParamsSchema, result: obsBuildCheckSchema }),
  /** Makes the scenes and sources, places and orders them, sets the transition, and records it all for S-05. */
  "obsBuild.build": defineMethod({ params: obsBuildParamsSchema, result: obsBuildResultSchema }),
  /** The device, screen or window of a source ShowSteward made; it is shown once chosen. */
  "obsBuild.chooseDevice": defineMethod({ params: obsChooseDeviceParamsSchema, result: obsChooseDeviceResultSchema }),
  /** Places, sizes, orders or shows a source in a scene ShowSteward made (one of the streamer's only with `ownScenes`). */
  "obsBuild.arrange": defineMethod({ params: obsArrangeParamsSchema, result: obsArrangeResultSchema }),
  /** OBS's transition between scenes, and how long it takes. */
  "obsBuild.setTransition": defineMethod({ params: obsSetTransitionParamsSchema, result: obsSetTransitionResultSchema }),
  /** S-05 "Made by ShowSteward", checked against OBS when it is connected. */
  "obsBuilt.get": defineMethod({ params: noParams, result: obsBuiltStateSchema }),
  /** S-05 Remove: one line. Changed since it was made: left as it is, with how, until `anyway`. */
  "obsBuilt.remove": defineMethod({ params: obsBuiltRemoveParamsSchema, result: obsBuiltRemoveResultSchema }),
  /** S-26 Undo of a build: everything it made, and the transition as it was. Changed since: as for remove. */
  "obsBuilt.undo": defineMethod({ params: obsBuiltUndoParamsSchema, result: obsBuiltRemoveResultSchema }),
  // Decision record 66: Sounds (S-56 to S-59, D-54).
  /** S-56: every sound, the settings, the list page, the one-time note of moved commands and the layouts' Sounds widgets. */
  "sounds.get": defineMethod({ params: noParams, result: soundsStateSchema }),
  /** S-57: adds a sound (no id) or saves a change to one, as it is made. The reward goes to Twitch with `sounds.sendReward`. */
  "sounds.save": defineMethod({ params: soundsSaveParamsSchema, result: soundsResultSchema }),
  /** S-56's switch on a row: its reward, if it has one, is paused on Twitch while it is off. */
  "sounds.setOn": defineMethod({ params: soundsSwitchParamsSchema, result: soundsResultSchema }),
  /** S-56 Delete: its reward is deleted from Twitch too; the file stays in the media library. */
  "sounds.remove": defineMethod({ params: soundsTargetParamsSchema, result: soundsResultSchema }),
  /** S-56 Duplicate: "#bonk-2", switched off, with no reward. */
  "sounds.duplicate": defineMethod({ params: soundsTargetParamsSchema, result: soundsResultSchema }),
  /** S-57 Done: makes, changes or deletes the sound's reward on Twitch as saved, and says how it went. */
  "sounds.sendReward": defineMethod({ params: soundsTargetParamsSchema, result: soundsResultSchema }),
  /** S-58: the settings every sound shares. */
  "sounds.saveSettings": defineMethod({ params: soundsSaveSettingsParamsSchema, result: soundsResultSchema }),
  /** S-58 "A page listing your sounds": switched on or off (only once the relay is online). */
  "sounds.setPage": defineMethod({ params: soundsPageParamsSchema, result: soundsResultSchema }),
  /** S-58 "Try now": sends the list page's list to the relay again. */
  "sounds.sendPage": defineMethod({ params: noParams, result: soundsResultSchema }),
  /** S-56-moved Got it, on Sounds or on Commands. */
  "sounds.dismissMoved": defineMethod({ params: noParams, result: soundsResultSchema }),
  /** S-57, as the name is typed: why it can't be used, or null. */
  "sounds.checkName": defineMethod({ params: soundsNameParamsSchema, result: soundsNameCheckSchema }),
  /** S-57: what a file from the media library would be as a sound, its limits and a name made from it. */
  "sounds.fileFacts": defineMethod({ params: soundsFileParamsSchema, result: soundFileFactsSchema }),
  /** S-59: the starter sounds, with which are added and the names that would clash. */
  "sounds.starters": defineMethod({ params: noParams, result: soundStartersSchema }),
  /** S-59 Add: each becomes an ordinary sound, free, played by #, the wait from Settings, the small alert on, no reward. */
  "sounds.addStarters": defineMethod({ params: soundsAddStartersParamsSchema, result: soundsResultSchema }),
  /** S-56 and S-57 Test, D-21 "A sound": plays at once on the overlay, skipping the queue and the wait, and is never counted. */
  "sounds.test": defineMethod({ params: soundsTestParamsSchema, result: soundsTestResultSchema }),
  // ---- S-02 Profiles (packages/core/src/profiles). Here, as appMethodsA is the shortest (lesson 203). ----
  /** S-02: the profiles, the one in use and what each holds. Same as the `profiles.state` topic. */
  "profiles.get": defineMethod({ params: noParams, result: profilesStateSchema }),
  /** S-02 "New profile": copies the set-up in use under a new name and switches to the copy (nothing changes on stream). */
  "profiles.create": defineMethod({ params: profileCreateParamsSchema, result: profilesResultSchema }),
  /** S-02 "Rename". */
  "profiles.rename": defineMethod({ params: profileRenameParamsSchema, result: profilesResultSchema }),
  /**
   * S-02: use another profile. "ask" when live, or while a running order, a giveaway, a heist or a backup runs: the
   * window asks, and on yes calls again with `allow`. A backup of the set-up in use is taken first.
   */
  "profiles.use": defineMethod({ params: profileUseParamsSchema, result: profilesResultSchema }),
  /** S-02 "Delete" (the window asks first). The profile in use can't be deleted. */
  "profiles.remove": defineMethod({ params: profileIdParamsSchema, result: profilesResultSchema }),
  // ---- Command pack files (.showsteward-pack; packages/core/src/command-pack-files). Here, as appMethodsA is the
  // shortest (lesson 203). export and inspect take a path: only the window's main process calls them, with the path
  // from its own save or open dialog; pages are not offered them. ----
  /** S-12 Export a pack: writes the ticked commands with what they play. A refusal is a result, with the reason. */
  "commandPacks.export": defineMethod({ params: commandPackExportParamsSchema, result: commandPackExportResultSchema }),
  /** Import a pack file, step 1: checks a file and keeps a private copy of it; nothing is added yet. A refused file is a result, with the reason. */
  "commandPacks.inspect": defineMethod({ params: commandPackInspectParamsSchema, result: commandPackInspectionSchema }),
  /** Import a pack file, step 2: adds the commands you don't have yet, with what they play. All or nothing. */
  "commandPacks.apply": defineMethod({ params: commandPackTargetSchema, result: commandPackApplyResultSchema }),
  /** Import a pack file, Cancel: forgets an opened file. */
  "commandPacks.cancel": defineMethod({ params: commandPackTargetSchema, result: z.null() }),
  // ---- Stage 9A. Here, as appMethodsA is the shortest (lesson 203). ----
  /**
   * Pause or resume Read aloud (the dashboard, a deck or hotkey, the mod view). Paused, nothing is read; a reading cut off
   * by it is read again from the start once resumed, and readings wait meanwhile. Returns whether it is paused now.
   */
  "readAloud.pause": defineMethod({ params: readAloudPauseSchema, result: readAloudPauseSchema }),
  /**
   * D-09-mods Undo: puts back the mod's note the streamer just deleted (modView.removeNote), as it was. Only what this
   * copy of ShowSteward deleted since it started, and refused when that mod has written another note since.
   */
  "modView.restoreNote": defineMethod({ params: modViewNoteParamsSchema, result: modViewResultSchema }),
};

const appMethodsB = {
  /**
   * An error nobody caught in the window process, which carried on (window-fault.ts). The Core logs it and names it in
   * Diagnostics. Here, not with the other `app.*` methods, as appMethodsB is the shortest (lesson 203). Not offered to
   * pages: only the window process's main side calls it.
   */
  "app.windowFault": defineMethod({ params: windowFaultSchema, result: z.null() }),
  // ---- Recaps (S-45; decision record 58; recaps.ts). Every change also arrives on `recaps.state`. ----
  /** Same as the `recaps.state` topic. */
  "recaps.get": defineMethod({ params: noParams, result: recapsStateSchema }),
  /** One recap whole; null when there is none with that id. */
  "recaps.read": defineMethod({ params: recapIdParamsSchema, result: recapReadResultSchema }),
  "recaps.saveSettings": defineMethod({ params: recapSettingsParamsSchema, result: recapsResultSchema }),
  "recaps.remove": defineMethod({ params: recapIdParamsSchema, result: recapsResultSchema }),
  /** "Your recap is ready" opened or closed: it goes from every window. */
  "recaps.seen": defineMethod({ params: recapIdParamsSchema, result: recapsResultSchema }),
  /** Watch on Twitch: the past stream at that moment, once Twitch says it is still there. */
  "recaps.watch": defineMethod({ params: recapWatchParamsSchema, result: recapWatchResultSchema }),
  /** Post to Discord, by hand. */
  "recaps.postToDiscord": defineMethod({ params: recapPostParamsSchema, result: recapsResultSchema }),
  /** The end credits' page (S-O24): this stream's people; null before the first stream. */
  "recaps.credits": defineMethod({ params: noParams, result: z.object({ credits: endCreditsOnStreamSchema.nullable() }) }),
  // ---- Regulars (D-48, S-46; decision record 58; regulars.ts). Every change also arrives on `regulars.state`. ----
  "regulars.get": defineMethod({ params: noParams, result: regularsStateSchema }),
  /** S-46: the people with a note, or who are regulars, that match. */
  "regulars.list": defineMethod({ params: regularsListParamsSchema, result: regularsListSchema }),
  /** D-48: one person's card. */
  "regulars.person": defineMethod({ params: regularsGetParamsSchema, result: regularsGetResultSchema }),
  /** D-48: the note, saved as it is typed; "" takes it away. Answers once it is on disk. */
  "regulars.setNote": defineMethod({ params: regularsNoteParamsSchema, result: regularsResultSchema }),
  /** S-46 "Delete everything about them": the note, the dates and the count, and their lines in Activity. */
  "regulars.forget": defineMethod({ params: regularsForgetParamsSchema, result: regularsResultSchema }),
  "regulars.saveSettings": defineMethod({ params: regularsSaveSettingsParamsSchema, result: regularsResultSchema }),
  /** S-46 "Your roles" (decision record 63): makes a role, or renames or recolours one. Two roles can't share a name. */
  "regulars.saveRole": defineMethod({ params: regularsSaveRoleParamsSchema, result: regularsResultSchema }),
  /** S-46 "Delete the role": off everyone who has it, and out of every command's Who can use it and every rule's check. */
  "regulars.deleteRole": defineMethod({ params: regularsDeleteRoleParamsSchema, result: regularsResultSchema }),
  /** What deleting a role changes, for S-46's question. */
  "regulars.roleUse": defineMethod({ params: regularsDeleteRoleParamsSchema, result: regularsRoleUseSchema }),
  /** D-09 "Add a role", a role's ×, and S-46 "Change their roles": gives or takes one role. Answers once it is on disk. */
  "regulars.giveRole": defineMethod({ params: regularsGiveRoleParamsSchema, result: regularsResultSchema }),
  // ---- Discord posts (S-47; decision record 58; discord.ts). Every change also arrives on `discord.state`. ----
  "discord.get": defineMethod({ params: noParams, result: discordStateSchema }),
  /** Checks the pasted address with Discord, keeps it in the secure store, and posts a test. */
  "discord.connect": defineMethod({ params: discordConnectParamsSchema, result: discordResultSchema }),
  "discord.test": defineMethod({ params: noParams, result: discordResultSchema }),
  /** Forgets the address and what waits to be posted; the switches and words stay. */
  "discord.disconnect": defineMethod({ params: noParams, result: discordStateSchema }),
  /** A post's switch or words, or who is pinged; only what is named changes. */
  "discord.save": defineMethod({ params: discordSaveParamsSchema, result: discordStateSchema }),
  /** A post as it would look now, with an example where tonight's isn't known. */
  "discord.preview": defineMethod({ params: discordPreviewParamsSchema, result: discordMessageSchema }),
  // ---- Rehearsal (D-47; decision record 58; rehearsal.ts). ----
  /** Same as the `rehearsal.state` topic. */
  "rehearsal.get": defineMethod({ params: noParams, result: rehearsalStateSchema }),
  /** "Start rehearsing": with the show the running order has picked, or none (the Test menu). Refused while live. */
  "rehearsal.start": defineMethod({ params: rehearsalStartParamsSchema, result: rehearsalResultSchema }),
  /** "End rehearsal": the show stops, and what the pretend audience did to counts, goals and the latest follower goes. */
  "rehearsal.end": defineMethod({ params: noParams, result: rehearsalResultSchema }),
  /** How busy the pretend audience is: Quiet, Normal, Busy or Stop. */
  "rehearsal.busy": defineMethod({ params: rehearsalBusyParamsSchema, result: rehearsalResultSchema }),
  /** "Make it happen now" and "Something goes wrong". */
  "rehearsal.make": defineMethod({ params: rehearsalMakeParamsSchema, result: rehearsalResultSchema }),
  /** "Done" on the summary. */
  "rehearsal.done": defineMethod({ params: noParams, result: rehearsalResultSchema }),
  // ---- Chat filters, blocked words and family friendly (S-34 to S-36, D-40, W-26; decision record 54; chat-filters.ts). ----
  /** Same as the `chatFilters.state` topic. */
  "chatFilters.get": defineMethod({ params: noParams, result: chatFiltersStateSchema }),
  /** S-34, S-35: only what is named changes, from the next message on. */
  "chatFilters.save": defineMethod({ params: chatFilterSaveSchema, result: chatFiltersStateSchema }),
  /** S-34's switch, and W-26. Answers once it is on or off here; Twitch's two parts follow on the topic. */
  "chatFilters.setFamily": defineMethod({ params: familySetParamsSchema, result: chatFiltersStateSchema }),
  /** "Try again" or "Put it back on" beside one of the lines under the switch. */
  "chatFilters.retryFamily": defineMethod({ params: z.object({ part: z.enum(FAMILY_PARTS) }), result: chatFiltersStateSchema }),
  /** "Try a message": which filter would catch it. Nothing is sent or counted. */
  "chatFilters.try": defineMethod({ params: chatFilterTryParamsSchema, result: chatFilterTryResultSchema }),
  /** S-35 "Show the words": every word of a level, A to Z. */
  "chatFilters.swearWords": defineMethod({
    params: z.object({ level: swearLevelSchema }),
    result: z.object({ words: z.array(z.string().max(100)).max(2000) }),
  }),
  /** D-40's buttons, in chat and in Activity. Never fails as a call. */
  "chatFilters.answer": defineMethod({ params: chatFilterAnswerParamsSchema, result: chatFilterResultSchema }),
  /** D-40 "Show it" in Activity, whose list never holds what a message said. Kept in memory only, for a day at most. */
  "chatFilters.said": defineMethod({ params: z.object({ messageId: z.string().min(1).max(64) }), result: chatCaughtSaidSchema }),
  /** S-34 "AutoMod": Twitch's own level, 0 (off) to 4. Never fails as a call. */
  "chatFilters.setAutomod": defineMethod({ params: z.object({ level: z.number().int().min(0).max(4) }), result: chatFilterResultSchema }),
  /** S-36: the channel's blocked words on Twitch. */
  "blockedWords.list": defineMethod({ params: noParams, result: blockedWordsListSchema }),
  "blockedWords.add": defineMethod({ params: z.object({ text: z.string().max(CHAT_FILTER_LIMITS.maxBlockedWord * 2) }), result: chatFilterResultSchema }),
  "blockedWords.remove": defineMethod({ params: z.object({ id: z.string().min(1).max(64) }), result: chatFilterResultSchema }),
  /** D-35: Twitch's shared chat now: the other channels, and "Show other channels". Same as the `chat.shared` topic. */
  "chat.getShared": defineMethod({ params: noParams, result: chatSharedStateSchema }),
  /** D-35 "Show other channels": their messages in the chat panel and the overlay's chat box, or not. Answers the new state. */
  "chat.setShowOthers": defineMethod({ params: chatSetShowOthersParamsSchema, result: chatSharedStateSchema }),
  /** D-35: another channel's Twitch picture as a data: URL (fetched once, then kept while the Core runs). */
  "chat.getSharedPicture": defineMethod({ params: chatSharedPictureParamsSchema, result: chatSharedPictureResultSchema }),

  // ---- Chat commands and timed messages (tasks 6.1 and 6.4). A save that breaks a rule fails as
  // bad_request with the Core's own plain words. Every change is announced on `settings.changed`
  // for the area "commands". ----
  /** Both lists, the placeholders each may use, and the limits. */
  "commands.list": defineMethod({ params: noParams, result: commandsListSchema }),
  /** No id adds a command; an id replaces that command. Returns the command as saved. `readAt`: see readAtSchema. */
  "commands.save": defineMethod({ params: z.object({ command: chatCommandInputSchema, readAt: readAtSchema.optional() }), result: chatCommandSchema }),
  "commands.remove": defineMethod({ params: commandsItemTargetSchema, result: z.null() }),
  "commands.setEnabled": defineMethod({ params: commandsSetEnabledSchema, result: chatCommandSchema }),
  /** W-10 and S-12 "Add from a pack": the packs, and which of their words are already taken. */
  "commands.packs": defineMethod({ params: noParams, result: commandPacksSchema }),
  /** Adds the packs' commands; a word already taken is left alone, and a command without its link is added switched off. */
  "commands.addPacks": defineMethod({ params: addCommandPacksParamsSchema, result: addCommandPacksResultSchema }),
  /** No id adds a timed message; an id replaces that one. Returns it as saved. */
  "timedMessages.save": defineMethod({ params: z.object({ timedMessage: timedMessageInputSchema }), result: timedMessageSchema }),
  "timedMessages.remove": defineMethod({ params: commandsItemTargetSchema, result: z.null() }),
  "timedMessages.setEnabled": defineMethod({ params: commandsSetEnabledSchema, result: timedMessageSchema }),
  /** V1 "Post it now" (S-16): posts the timed message's next message at once, skipping its live and chat-lines checks. */
  "timedMessages.postNow": defineMethod({ params: commandsItemTargetSchema, result: timedMessagePostResultSchema }),
  /** The settings every command shares (V1): a cooldown between any two commands, and one per viewer. */
  "commands.saveSettings": defineMethod({ params: z.object({ settings: commandsSettingsInputSchema }), result: commandsSettingsSchema }),

  // ---- Rules (S-16 "Your rules", S-17 rule editor; roadmap 5.1, 5.5). Alerts, commands and timed
  // messages are rules too, so these also open them in the rule editor. A save that breaks a rule
  // fails as bad_request with the Core's own plain words. Every change is announced on
  // `settings.changed` for the area "rules". ----
  /** Every rule in order, or one kind, with how often each ran and any problem with its actions. */
  "rules.list": defineMethod({
    params: z.object({ kind: ruleKindSchema.optional() }),
    result: z.object({ rules: z.array(ruleViewSchema).max(RULE_LIMITS.maxRules) }),
  }),
  "rules.get": defineMethod({ params: ruleTargetSchema, result: ruleViewSchema }),
  /** No id adds the rule (at the end); an id replaces that rule. Returns it as saved. `readAt`: see readAtSchema. */
  "rules.save": defineMethod({ params: ruleSaveParamsSchema, result: ruleViewSchema }),
  /** Undoing an assistant's change to several rules: all of them in one save, or none. Not offered to pages. */
  "rules.putBack": defineMethod({ params: rulesPutBackParamsSchema, result: z.null() }),
  "rules.remove": defineMethod({ params: ruleTargetSchema, result: z.null() }),
  "rules.setEnabled": defineMethod({ params: z.object({ id: ruleIdSchema, enabled: z.boolean() }), result: ruleViewSchema }),
  /** Moves one rule to a position (0 is first). Rules run in this order. */
  "rules.move": defineMethod({ params: z.object({ id: ruleIdSchema, toIndex: z.number().int().min(0).max(RULE_LIMITS.maxRules) }), result: z.null() }),
  /**
   * S-17 "Test this rule": runs it with sample data as a test run and answers once it has
   * finished (or after two minutes). Plays on the overlay; chat lines go to Activity only; nothing
   * is sent to Twitch, OBS or another service.
   */
  "rules.test": defineMethod({ params: z.object({ id: ruleIdSchema, sample: ruleSampleSchema.optional() }), result: ruleTestResultSchema }),
  /**
   * D-22 "Run now": plays a command or rule now, as the streamer's own press (manual.fired, from the
   * dashboard). Its checks are skipped; in test mode it runs as a test. A rule that is off or gone
   * is refused in the result, with the reason.
   */
  "rules.runNow": defineMethod({ params: ruleRunNowParamsSchema, result: ruleRunNowResultSchema }),
  /** Every rule, or the given ones, as one rule file. */
  "rules.export": defineMethod({ params: z.object({ ids: z.array(ruleIdSchema).max(RULE_LIMITS.maxRules).optional() }), result: ruleExportResultSchema }),
  /** Reads a rule file. Nothing changes unless the whole file is good. */
  "rules.import": defineMethod({ params: ruleImportParamsSchema, result: ruleImportResultSchema }),
  /** Kinds, installed actions, event types for triggers, and limits, for the rule editor. */
  "rules.catalogue": defineMethod({ params: noParams, result: rulesCatalogueSchema }),
  /**
   * Who plays which animation (S-A01 and S-A05 "Used by"), and, for one animation, every alert,
   * command and reward with what it plays now and how that animation would fit it: variables that
   * would be blank (S-A10) and an amount or message it would not show (S-A11).
   */
  "rules.animationUsage": defineMethod({ params: animationUsageParamsSchema, result: animationUsageSchema }),
  /** S-A11: a reward or other rule (not an alert or command) plays this animation, or none. */
  "rules.useAnimation": defineMethod({ params: ruleUseAnimationParamsSchema, result: ruleUseAnimationResultSchema }),
  /** S-A11 "Test first": plays an animation once on the overlay as a test, as a rule would play it. Saves nothing. */
  "rules.testAnimation": defineMethod({ params: ruleTestAnimationParamsSchema, result: ruleTestAnimationResultSchema }),
  /** S-A11: every channel point reward on Twitch, including ones made on Twitch or by another app, and what ShowSteward may do with each. */
  "rules.channelRewards": defineMethod({ params: noParams, result: channelRewardsSchema }),
  /** S-17 "First time in your chat": how many viewers ShowSteward has seen in your chat (it keeps their Twitch ids only). */
  "rules.seenChatters": defineMethod({ params: noParams, result: z.object({ count: z.number().int().nonnegative() }) }),
  /** S-17 "Forget who has chatted": everyone counts as a first-time chatter again. Returns how many were forgotten. */
  "rules.forgetChatters": defineMethod({ params: noParams, result: z.object({ forgotten: z.number().int().nonnegative() }) }),
  /**
   * S-17-web and S-17-run "Test" (decision record 63): sends the web request, or runs the program, now and for real, with the
   * sample data of Test this rule for the trigger it names (the first by default). Saves nothing. Never fails as a call.
   * S-17-discord "Test" (decision record 34): posts the step to Discord now, for real; refused while a rehearsal runs.
   */
  "rules.testStep": defineMethod({
    params: z.object({
      triggers: z.array(triggerSchema).max(RULE_LIMITS.maxTriggers),
      sample: ruleSampleSchema.optional(),
      action: z.enum([...WEB_AND_PROGRAM_ACTIONS, DISCORD_ACTION] as const),
      params: z.record(z.string(), z.unknown()),
    }),
    result: stepTestResultSchema,
  }),
  /** S-17-web's lock: keeps a header value in this PC's password store. The step keeps only the reference and its last four letters. */
  "webRequests.keepSecret": defineMethod({ params: webSecretParamsSchema, result: webSecretResultSchema }),
  /**
   * S-17-run "Choose": a rule on this PC may run the program the streamer chose in the file dialog. Refused (bad_request, with
   * the reason) for a .bat or .cmd file. The window process passes on only a path chosen in its own dialog.
   */
  "programs.allow": defineMethod({ params: programAllowParamsSchema, result: programAllowResultSchema }),

  // ---- Channel point rewards (S-14, S-15, X-12; roadmap 2.7; rewards.ts). Changes reach Twitch
  // at once; a refusal fails as bad_request with plain words. Each change is announced on
  // `rewards.changed`. ----
  /** S-14: every custom reward on the channel, with what each does in ShowSteward; or why there are none (X-12). */
  "rewards.list": defineMethod({ params: noParams, result: rewardsPageSchema }),
  /** S-15 "Save to Twitch": makes a reward (no id) or changes one ShowSteward made, and what it does here. */
  "rewards.save": defineMethod({ params: rewardSaveParamsSchema, result: rewardSchema }),
  /** S-14's On switch: shown to viewers or hidden. Only rewards ShowSteward made. */
  "rewards.setEnabled": defineMethod({ params: rewardSetEnabledParamsSchema, result: rewardSchema }),
  /** S-15 "Delete": removes a reward ShowSteward made from Twitch, and its rule here. */
  "rewards.remove": defineMethod({ params: rewardTargetSchema, result: z.null() }),
  /** S-14 "Recreate in ShowSteward": a copy ShowSteward can manage of a reward made elsewhere. */
  "rewards.recreate": defineMethod({ params: rewardRecreateParamsSchema, result: rewardSchema }),
  /** Reward requests: redemptions of rewards ShowSteward made that wait to be accepted or refunded. */
  "rewards.requests": defineMethod({ params: noParams, result: rewardRequestsSchema }),
  /** Accept ("fulfilled") or refund ("canceled") waiting redemptions of one reward. */
  "rewards.resolve": defineMethod({ params: rewardResolveParamsSchema, result: rewardResolveResultSchema }),

  // ---- Queues (S-18, D-20; roadmap 5.4). Same as the `queues.state` topic after each change. ----
  "queues.getState": defineMethod({ params: noParams, result: queueStateSchema }),
  /** Pauses one lane, or every lane. Waiting plays keep waiting. */
  "queues.pause": defineMethod({ params: queueParams.lane, result: z.null() }),
  "queues.resume": defineMethod({ params: queueParams.lane, result: z.null() }),
  /** Stops what is playing in a lane, or one play (playing or waiting) by id. Returns how many. */
  "queues.skip": defineMethod({ params: queueParams.skip, result: z.object({ skipped: z.number().int().nonnegative() }) }),
  /**
   * Drops what is waiting in one lane, or every lane, and the rules and held chat commands waiting behind it, but for what a
   * viewer paid real money for (decision record 70). Returns how many were cleared, and how many were kept.
   */
  "queues.clear": defineMethod({
    params: queueParams.lane,
    result: z.object({ cleared: z.number().int().nonnegative(), kept: z.number().int().nonnegative() }),
  }),
  /** Holds one lane, or every lane: everything waits, counted by event type, until released. */
  "queues.hold": defineMethod({ params: queueParams.lane, result: z.null() }),
  /** Ends a hold: what was held plays ("play") or is dropped for one catch-up ("summary"). Returns what was held. */
  "queues.release": defineMethod({ params: queueParams.release, result: queueReleaseResultSchema }),
  "queues.approve": defineMethod({ params: queueParams.job, result: z.object({ ok: z.boolean() }) }),
  "queues.reject": defineMethod({ params: queueParams.job, result: z.object({ ok: z.boolean() }) }),
  /** D-19/D-20 "Replay": runs a recent play's rule again with the same event. It looks like the real alert (no Test tag) but sends nothing outside a second time; `test: false` runs it for real. */
  "queues.replay": defineMethod({
    params: queueParams.replay,
    result: z.discriminatedUnion("ok", [
      z.object({ ok: z.literal(true), runId: z.string().max(64) }),
      z.object({ ok: z.literal(false), reason: z.string().max(600) }),
    ]),
  }),
  "queues.getSettings": defineMethod({ params: noParams, result: queueSettingsSchema }),
  /** Fields left out keep their saved value. Returns the settings as saved. */
  "queues.saveSettings": defineMethod({ params: z.object({ settings: queueSettingsPatchSchema }), result: queueSettingsSchema }),
  /** S-18 "Reset to recommended". */
  "queues.resetSettings": defineMethod({ params: noParams, result: queueSettingsSchema }),

  // ---- Media assets (roadmap 7.2; S-A03, S-A04, S-A09). Pictures, videos and sounds that
  // animations and alerts use by id; the overlay serves each at /assets/<id>. ----
  /** S-A03: built-in files first, then the streamer's own, newest first; with what they use on disk. */
  "assets.list": defineMethod({ params: assetsListParamsSchema, result: assetsListSchema }),
  "assets.get": defineMethod({ params: assetTargetSchema, result: assetSchema }),
  /** S-A04: copies in a file the streamer picked, after checking what it really is. A refusal is a result, with the reason. */
  "assets.import": defineMethod({ params: assetImportParamsSchema, result: assetImportResultSchema }),
  /** The streamer's own files only. Returns the asset as saved. */
  "assets.rename": defineMethod({ params: assetRenameParamsSchema, result: assetSchema }),
  /** S-A04's "Stream-safe / Not checked / Do not stream" label, for the streamer's own files. */
  "assets.setStreamSafety": defineMethod({ params: assetStreamSafetyParamsSchema, result: assetSchema }),
  /** The streamer's own files only, and only once nothing uses it; otherwise the result says what does. */
  "assets.remove": defineMethod({ params: assetTargetSchema, result: assetRemoveResultSchema }),
  /** S-A03 "Used in": the alerts, rules and animations that use it. */
  "assets.usage": defineMethod({ params: assetTargetSchema, result: assetUsageSchema }),
  /**
   * S-A04: adds a file as a job and answers at once. The job converts the file first when OBS
   * cannot play it well (MOV, GIF, 4K video, FLAC...). Its progress and outcome arrive on
   * `assets.imports`. Jobs run one at a time, in the order they were started.
   */
  "assets.importStart": defineMethod({ params: assetImportStartParamsSchema, result: z.object({ job: assetImportJobSchema }) }),
  /** S-A04 "Cancel this file": stops a waiting or converting job; nothing from it is added. False when it had already finished. */
  "assets.importCancel": defineMethod({ params: assetImportJobTargetSchema, result: z.object({ cancelled: z.boolean() }) }),
  /** S-A04 "Dismiss": takes a finished job off the list. A job still working is cancelled first. */
  "assets.importDismiss": defineMethod({ params: assetImportJobTargetSchema, result: z.null() }),
  /** The import jobs. Same as the `assets.imports` topic. */
  "assets.importJobs": defineMethod({ params: noParams, result: assetImportJobsSchema }),
  // ---- The animation library (S-A01; roadmap 7.4). The Core keeps the streamer's own animations
  // ("Mine"); built-in documents come from the player. A document that breaks a rule fails as
  // bad_request with the schema's own plain words. ----
  /** Every animation, built-in and the streamer's own, with what uses each one, and the alert sets. */
  "animations.list": defineMethod({ params: noParams, result: animationsListSchema }),
  /** One of the streamer's own animations, the whole document. */
  "animations.get": defineMethod({ params: animationTargetSchema, result: animationDocumentResultSchema }),
  /** The same with its version, for an editor: `animations.save` with it as `madeFrom` never saves over a newer one. Null when it is gone. */
  "animations.open": defineMethod({ params: animationTargetSchema, result: animationOpenResultSchema }),
  /** Adds or replaces one of the streamer's own animations by its id. Built-in ids are refused. Returns its library entry. */
  "animations.save": defineMethod({ params: animationSaveParamsSchema, result: animationEntrySchema }),
  /** S-A01 "Duplicate and edit": copies an animation into Mine under a new id and name. Returns the copy's entry. */
  "animations.duplicate": defineMethod({ params: animationDuplicateParamsSchema, result: animationEntrySchema }),
  /**
   * S-A01 "Delete": removes one of the streamer's own animations. First, everything that plays it
   * moves off it (alerts back to their built-in animation, a variation to its alert's main one;
   * commands, rewards and other rules stop playing it) and sets of the streamer's own leave that
   * alert empty; the result says what changed.
   */
  "animations.remove": defineMethod({ params: animationTargetSchema, result: animationRemoveResultSchema }),
  /** S-A01 "Rename": one of the streamer's own animations gets a new name. Returns its library entry. */
  "animations.rename": defineMethod({ params: animationRenameParamsSchema, result: animationEntrySchema }),
  // ---- Alert sets of the streamer's own (S-A01 "Your sets", S-A15, S-A16; animation-sets.ts). ----
  "animationSets.list": defineMethod({ params: noParams, result: animationSetsListSchema }),
  "animationSets.get": defineMethod({ params: animationSetTargetSchema, result: animationSetSchema }),
  /** S-A15: a new set, with a new animation for each alert it covers (a card in its look, or blank). */
  "animationSets.create": defineMethod({ params: animationSetCreateParamsSchema, result: animationSetSchema }),
  /** S-A16: a new name or look, or other animations for some of its alerts. */
  "animationSets.update": defineMethod({ params: animationSetUpdateParamsSchema, result: animationSetSchema }),
  /** S-A01 "Copy to Mine": a built-in set's animations, copied as one set of the streamer's own. Sends the set's built-in documents. */
  "animationSets.copyBuiltIn": defineMethod({ params: animationSetCopyParamsSchema, result: animationSetSchema }),
  /** S-A16 "Delete set": the set goes; its animations go too only with withAnimations, each as animations.remove does. */
  "animationSets.remove": defineMethod({ params: animationSetRemoveParamsSchema, result: animationSetRemoveResultSchema }),
  /**
   * S-A12 "Send to OBS as a test": plays a document, saved or not, once on the overlay, at once,
   * ahead of anything waiting, marked as a test (never sent to Twitch, never counted). A document
   * that breaks a rule, or is too big to send, fails as bad_request with plain words. The result
   * says how many overlay pages got it: 0 means no overlay page is open.
   */
  "animations.test": defineMethod({ params: animationTestParamsSchema, result: animationTestResultSchema }),
  /** Hides every play of an animation that stays until hidden (S-A02 Lower third): rule plays and Studio tests. */
  "animations.hide": defineMethod({ params: animationHideParamsSchema, result: animationHideResultSchema }),
  // ---- Animation packages (roadmap 7.5; S-A13 Export, S-A14 Import): one .showsteward-anim file.
  // export and inspect take a path: only the window's main process calls them, with the path from
  // its own save or open dialog; pages are not offered them. ----
  /** S-A13: what exporting one of the streamer's own animations would include, and the form's starting values. */
  "animationPackages.plan": defineMethod({ params: packagePlanParamsSchema, result: packagePlanSchema }),
  /** S-A13 "Export file": writes the file. A refusal is a result, with the reason. */
  "animationPackages.export": defineMethod({ params: packageExportParamsSchema, result: packageExportResultSchema }),
  /** S-A14, step 1: checks a file and keeps a private copy of it; nothing is added yet. A refused file is a result, with the reason. */
  "animationPackages.inspect": defineMethod({ params: packageInspectParamsSchema, result: packageInspectionSchema }),
  /** S-A14: one animation of an opened file, for its preview. */
  "animationPackages.document": defineMethod({ params: packageDocumentParamsSchema, result: animationDocumentResultSchema }),
  /** S-A14 "Add to library", step 2: adds the opened file's media and animations with the streamer's choices. */
  "animationPackages.apply": defineMethod({ params: packageApplyParamsSchema, result: packageApplyResultSchema }),
  /** S-A14 "Cancel": forgets an opened file; while it is being added, stops that and takes away anything already added. */
  "animationPackages.cancel": defineMethod({ params: packageCancelParamsSchema, result: z.null() }),

  // ---- Alert audio (D-20, S-A09): mute alert sounds, and the Alert sounds and Effect sounds
  // volumes, 0 to 100. Kept with the overlay's audio, so it survives restarts and reaches the page.
  // Same as the `alertAudio.state` topic after each change. ----
  "alertAudio.get": defineMethod({ params: noParams, result: alertAudioSchema }),
  /** Changes only the fields sent; returns the whole state. */
  "alertAudio.set": defineMethod({ params: alertAudioChangeSchema, result: alertAudioSchema }),

  // ---- Counters (S-27, S-28, D-27; decision records 31 and 36). Every change also goes out on
  // `counters.state`. Tests never change a count. ----
  /** S-27: every counter with its count, chat command, last change and place on stream. */
  "counters.list": defineMethod({ params: noParams, result: countersListSchema }),
  /** S-27 "New counter": shows on stream in the first free place unless `onStream` is false. */
  "counters.create": defineMethod({ params: counterCreateSchema, result: counterSchema }),
  /** S-28: name, text on stream, step, lowest value, start each stream at, chat. Not the count. */
  "counters.update": defineMethod({ params: counterUpdateSchema, result: counterSchema }),
  /** S-28 "Delete": the count, its command and its widget on stream go. */
  "counters.remove": defineMethod({ params: counterTargetSchema, result: z.null() }),
  /** − and +, a typed number, Reset (to the lowest value). Recorded as a change from the window. */
  "counters.change": defineMethod({ params: counterChangeSchema, result: counterSchema }),
  /** "Show on stream" on or off, and where, how it lines up and its number size. */
  "counters.place": defineMethod({ params: counterPlaceSchema, result: counterSchema }),

  // ---- The quote book (S-52; decision record 63; quotes.ts). Every change also arrives on `quotes.state`. ----
  "quotes.get": defineMethod({ params: noParams, result: quotesStateSchema }),
  /** S-52's list: the quotes that match, in the order asked for. */
  "quotes.list": defineMethod({ params: quotesListParamsSchema, result: quotesListSchema }),
  /** S-52 "Add a quote": it takes the next number, added by you. Listed in Activity. */
  "quotes.add": defineMethod({ params: quotesAddParamsSchema, result: quotesResultSchema }),
  /** A quote changed in its row: only the fields sent. Its number stays. */
  "quotes.edit": defineMethod({ params: quotesEditParamsSchema, result: quotesResultSchema }),
  /** Deletes one: its number becomes a gap. Listed in Activity. */
  "quotes.remove": defineMethod({ params: quotesRemoveParamsSchema, result: quotesResultSchema }),
  /** "Close the gaps": numbers them 1 to the count, in the same order. The page asks first. */
  "quotes.closeGaps": defineMethod({ params: noParams, result: quotesResultSchema }),
  /** The switch, who can, the wait, the other names and what it says. */
  "quotes.saveSettings": defineMethod({ params: quotesSaveSettingsParamsSchema, result: quotesResultSchema }),
  /** S-52 "Save as CSV": every quote, to the file the window process chose. Not offered to pages. */
  "quotes.saveCsv": defineMethod({ params: filePathParamsSchema, result: quotesCsvResultSchema }),

  // ---- AI assistants (S-26; decision records 12, 19 and 20). The Core keeps a digest of each key,
  // never the key: assistants.add returns it once. Changes also arrive on `assistants.state`. ----
  /** S-26: whether assistants may connect, each assistant, and what they have done. */
  "assistants.get": defineMethod({ params: noParams, result: assistantsStateSchema }),
  /** "Allow assistants to connect": starts or stops the loopback endpoint. */
  "assistants.setEnabled": defineMethod({ params: z.object({ enabled: z.boolean() }), result: assistantsStateSchema }),
  /** "Connect an assistant": a new assistant with its own key, returned this once. */
  "assistants.add": defineMethod({ params: assistantAddParamsSchema, result: assistantAddResultSchema }),
  /** Permissions, name and the two switches. Fields left out stay as they are. */
  "assistants.update": defineMethod({ params: assistantUpdateParamsSchema, result: assistantSchema }),
  /** "Remove": its key stops working at once. */
  "assistants.remove": defineMethod({ params: assistantTargetSchema, result: z.null() }),
  /** "Undo" on a change in the activity list. */
  "assistants.undo": defineMethod({ params: assistantUndoParamsSchema, result: assistantUndoResultSchema }),
  /** "Add to Claude Desktop": writes ShowSteward into Claude Desktop's config file, keeping everything else in it. */
  "assistants.addToClaudeDesktop": defineMethod({ params: assistantInstallParamsSchema, result: assistantInstallResultSchema }),
  // S-26 "Add to VS Code" and "Add to Devin Desktop" (and Claude Desktop): ShowSteward into that app's MCP settings file.
  "assistants.addToApp": defineMethod({ params: assistantAddToAppParamsSchema, result: assistantInstallResultSchema }),
  /** "Ask me first": the streamer's answer to a question an assistant's call is waiting on (any open window). */
  "assistants.answer": defineMethod({ params: assistantAnswerParamsSchema, result: assistantAnswerResultSchema }),

  // ---- Ads and raids on Twitch (twitch-manage.ts). The AI assistants' tools use them now; the raid
  // and ad screens (D-11 to D-14) are to use the same methods. Moderation is chat.moderate and
  // channel point rewards are rewards.*. ----
  "ads.start": defineMethod({ params: adStartParamsSchema, result: adStartResultSchema }),
  /** D-14 "Snooze the next ad": Twitch pushes the next automatic ad back 5 minutes. Fails with Twitch's reason in plain words. */
  "ads.snooze": defineMethod({ params: noParams, result: adSnoozeResultSchema }),
  /** D-01, D-03, D-14: viewers, followers, subs, the category and the ad schedule. Same as the `streamStats.state` topic. */
  "streamStats.get": defineMethod({ params: noParams, result: streamStatsSchema }),
  /** Starts Twitch's raid countdown to another channel. The `raids.state` topic then shows it (D-13). */
  "raids.start": defineMethod({ params: raidStartParamsSchema, result: raidStartResultSchema }),
  "raids.cancel": defineMethod({ params: noParams, result: z.null() }),
  /** D-11 to D-13 (raids.ts): the raid in progress, favourites and raids sent. Same as the `raids.state` topic. */
  "raids.get": defineMethod({ params: noParams, result: raidsStateSchema }),
  /** D-11: you, the live channels you follow, similar streams, and your favourites and raided channels that are live. */
  "raids.suggestions": defineMethod({ params: noParams, result: raidSuggestionsSchema }),
  /** D-12 "Search Twitch": live channels only. */
  "raids.search": defineMethod({ params: raidSearchParamsSchema, result: raidSearchResultSchema }),
  /** The star on a card: adds or takes away a favourite. */
  "raids.favourite": defineMethod({ params: raidFavouriteParamsSchema, result: raidsStateSchema }),
  /** A card's stream preview, fetched by the Core from Twitch's picture server. */
  "raids.preview": defineMethod({ params: raidPreviewParamsSchema, result: raidPreviewResultSchema }),

  // ---- Decision record 38: stream info (D-23), the built-in chat commands (S-12, S-29) and
  // Twitch's creator goals (S-O16); stream-info/. A refusal from Twitch fails with its plain reason. ----
  /** D-23 opens with what Twitch has now: title, category, language, tags, content labels, branded content. */
  "streamInfo.get": defineMethod({ params: noParams, result: streamInfoSchema }),
  /** D-23 "Save": sends the fields given to Twitch at once. Returns what Twitch has afterwards. */
  "streamInfo.save": defineMethod({ params: streamInfoSaveParamsSchema, result: streamInfoSchema }),
  /** D-23 "Category": Twitch's categories matching the words typed. */
  "streamInfo.searchCategories": defineMethod({ params: categorySearchParamsSchema, result: categorySearchResultSchema }),
  /** S-12 "Built in" and S-29: !title, !game, !clip and !marker. Same as the `builtinCommands.state` topic. */
  "builtinCommands.list": defineMethod({ params: noParams, result: builtinCommandsListSchema }),
  /** S-29: the fields given change; works the moment it is saved. */
  "builtinCommands.save": defineMethod({ params: builtinCommandSaveParamsSchema, result: builtinCommandSchema }),
  /** S-12 "Two commands can't share a name": keep the built-in (the other is switched off) or yours. */
  "builtinCommands.resolveClash": defineMethod({ params: builtinClashParamsSchema, result: builtinCommandsListSchema }),
  /** S-O16: the goals running on Twitch now, and whether ShowSteward may read them. Same as the `twitchGoals.state` topic. */
  "twitchGoals.get": defineMethod({ params: noParams, result: twitchGoalsStateSchema }),
  /**
   * The chat panel's "Try the bot again" on the notice that the bot account could not send: the next automatic message
   * goes from the bot. If it fails again, the notice comes back with Twitch's new reason. Returns the chat state after.
   * Here, not with the other `chat.*` methods, as appMethodsB is the shortest (lesson 203).
   */
  "chat.retryBot": defineMethod({ params: noParams, result: chatStateSchema }),

  // ---- Scheduled backups (decision 67; S-02, S-60, S-61, X-21, X-22, W-28). The folder and the password are
  // changed only through these, never with settings.set (lessons 110 and 212). ----
  /** S-02 and S-60: the schedule, the last run, the next and any problem. Same as the `backups.state` topic. */
  "backups.get": defineMethod({ params: noParams, result: backupsStateSchema }),
  /** S-60: switch on or off, when, and how many to keep. Switching on needs a folder chosen first. */
  "backups.setSchedule": defineMethod({ params: backupScheduleParamsSchema, result: backupsStateSchema }),
  /** S-60 "Choose a folder": window process only, the path comes from its own folder dialog. */
  "backups.setFolder": defineMethod({ params: filePathParamsSchema, result: backupsStateSchema }),
  /** S-61: locks new backups with this password, kept in the system's secure store. */
  "backups.setPassword": defineMethod({ params: backupPasswordParamsSchema, result: backupsStateSchema }),
  /** S-61 "Turn the password off": new backups are not locked; the stored password is removed at once. */
  "backups.clearPassword": defineMethod({ params: noParams, result: backupsStateSchema }),
  /** S-02 "Back up now" and "Try again". */
  "backups.runNow": defineMethod({ params: noParams, result: backupRunNowResultSchema }),
  /** S-02 "Stop": the run removes its own .partial and leaves the earlier backups alone. */
  "backups.stop": defineMethod({ params: noParams, result: backupsStateSchema }),
  /** X-21 and W-28 step 1: the backups in the scheduled folder (names and sizes only), and on a new PC the newest found in the usual places. */
  "backups.list": defineMethod({ params: noParams, result: backupListSchema }),
  /** X-21 step 1: a backup in the scheduled folder, by name. Nothing changes. */
  "backups.inspect": defineMethod({ params: backupInspectParamsSchema, result: backupChosenSchema }),
  /** X-21 and W-28 "Choose a file": window process only, the path comes from its own file dialog. Nothing changes. */
  "backups.inspectPath": defineMethod({ params: backupInspectPathParamsSchema, result: backupChosenSchema }),
  /** X-21 and W-28 step 2: the password of a locked backup, always typed. */
  "backups.unlock": defineMethod({ params: backupUnlockParamsSchema, result: backupUnlockResultSchema }),
  /** X-21 and W-28: the whole file checked, and what comes back. Nothing changes. */
  "backups.preview": defineMethod({ params: backupTokenParamsSchema, result: backupPreviewSchema }),
  /** X-21 and W-28 "Replace everything": a whole backup of what is here first, then ShowSteward starts again with the backup in place. */
  "backups.restore": defineMethod({ params: backupRestoreParamsSchema, result: backupRestoreResultSchema }),
  /** X-22 and X-14 "Undo": puts back the whole backup taken before the last restore, the same way. */
  "backups.undoRestore": defineMethod({ params: noParams, result: backupRestoreResultSchema }),
  /** X-22: the walk-through after a restore. Same as the `backups.afterRestore` topic. */
  "backups.getAfterRestore": defineMethod({ params: noParams, result: backupAfterRestoreSchema }),
  /** X-22: a sign-in or step done, or left for later. */
  "backups.markAfterRestore": defineMethod({ params: backupWalkMarkParamsSchema, result: backupAfterRestoreSchema }),
  /** X-22 "Close": the walk-through goes from Home. */
  "backups.closeAfterRestore": defineMethod({ params: noParams, result: backupAfterRestoreSchema }),
};

const appMethodsC = {
  // ---- The Studio's App pages (S-02 General, S-23 Diagnostics, S-25 Import and export, X-14
  // Restore from backup; app-pages.ts). Methods that take a path are for the window process only,
  // with the path from its own dialog; pages are not offered them. ----
  /** S-23 "Run checks again": the health checks now. Same as the `diagnostics.health` topic. */
  "diagnostics.getHealth": defineMethod({ params: noParams, result: healthReportSchema }),
  /** S-23 "Recent log": the newest lines kept in memory, warnings and problems only or everything. */
  "diagnostics.recentLog": defineMethod({ params: recentLogParamsSchema, result: recentLogSchema }),
  /** S-23 "Create bundle": writes the support bundle (secrets removed) to the path chosen. Window process only. */
  "diagnostics.saveBundle": defineMethod({ params: filePathParamsSchema, result: supportBundleResultSchema }),
  /** X-14: the backups of the settings that can be put back, newest first. */
  "settings.backups": defineMethod({ params: noParams, result: settingsBackupsSchema }),
  /** X-14 "What changes if you restore …": nothing changes yet. */
  "settings.previewRestore": defineMethod({ params: settingsRestoreParamsSchema, result: restorePreviewSchema }),
  /** X-14 "Restore": what is there now is backed up first; changes arrive on `settings.changed`. */
  "settings.restoreBackup": defineMethod({ params: settingsRestoreParamsSchema, result: restoreResultSchema }),
  /** X-14 "Back up now". */
  "settings.backupNow": defineMethod({ params: noParams, result: z.object({ made: z.number().int().nonnegative() }) }),
  /** S-25 before "Export": what the ticked parts hold, counted, and the size of the files they use. */
  "settings.exportPlan": defineMethod({ params: exportChoiceSchema, result: exportPlanSchema }),
  /** S-25 "Export": the ticked parts of a profile (`profile`, else the one in use) in one .showsteward-profile file (a zip when it carries animations or files). Window process only. */
  "settings.exportProfile": defineMethod({ params: profileExportParamsSchema, result: profileExportResultSchema }),
  /** S-25 "Import a profile", step 1: checks the file; nothing changes. Window process only. */
  "settings.inspectProfile": defineMethod({ params: filePathParamsSchema, result: profileInspectionSchema }),
  /** S-25 "Import a profile", step 2: a backup first, then its set-up as a new profile (S-02); the shared settings in it, when ticked, replace yours. Window process only. */
  "settings.importProfile": defineMethod({ params: profileImportParamsSchema, result: profileImportResultSchema }),

  // ---- The main window's shared states (D-21, X-06; shell-states.ts). ----
  /** D-21: whether test mode is on. Same as the `testMode.state` topic. Off each time ShowSteward starts. */
  "testMode.get": defineMethod({ params: noParams, result: testModeSchema }),
  /** D-21 "Test mode": every rule runs as a test (plays on the overlay; nothing is sent to Twitch, OBS or another service). */
  "testMode.set": defineMethod({ params: testModeSchema, result: testModeSchema }),
  /** D-21 "Chat lines": a few sample chat messages, marked as tests, in the chat log. Commands in them run as tests. */
  "chat.testLines": defineMethod({ params: noParams, result: chatTestLinesResultSchema }),
  /** Whether the channel is live. Same as the `stream.live` topic. */
  "stream.getLive": defineMethod({ params: noParams, result: streamLiveSchema }),
  /** X-06: parts of the settings that could not be read at start-up, and whether the streamer has chosen what to do. */
  "settings.startupReport": defineMethod({ params: noParams, result: startupReportSchema }),
  /** X-06 "Continue": keep what was put back, or start those parts fresh (what is there now is backed up first). */
  "settings.startupChoice": defineMethod({ params: startupChoiceSchema, result: startupReportSchema }),
  // ---- Overlay settings screens (S-O01 themes, S-O03 widget settings;
  // overlay-screens.ts). Changes reach the overlay page at once; theme changes are also on
  // `settings.changed` (area "overlay-theme"), widget changes on area "overlay-layout". ----
  /** S-O01: the theme in use and each theme's accent and font. */
  "overlayTheme.get": defineMethod({ params: noParams, result: overlayThemeSettingsSchema }),
  /** S-O01 "Use this theme": everything ShowSteward draws follows it; alerts on a built-in themed set move to its set. */
  "overlayTheme.use": defineMethod({ params: overlayThemeUseParamsSchema, result: overlayThemeUseResultSchema }),
  /** S-O01's accent dots, Custom colour and Font, kept with that theme. Returns the settings as saved. */
  "overlayTheme.tweak": defineMethod({ params: overlayThemeTweakParamsSchema, result: overlayThemeSettingsSchema }),
  // ---- Themes of the streamer's own (decision 37; overlay-own-themes.ts). Changes are also on
  // `settings.changed` (area "overlay-own-themes"). ----
  /** S-O01 "Your themes", newest first. */
  "overlayThemes.list": defineMethod({ params: noParams, result: ownThemesSettingsSchema }),
  /** S-O08 "Create and edit": a copy of a built-in theme or one of theirs, or one from scratch. */
  "overlayThemes.create": defineMethod({ params: ownThemeCreateParamsSchema, result: ownThemeSchema }),
  /** S-O75 Save: the whole theme, its style and the HTML that changed, together or not at all. Reaches OBS at once when it is the theme in use. */
  "overlayThemes.save": defineMethod({ params: ownThemeSaveParamsSchema, result: ownThemeSaveResultSchema }),
  /** "Don't save": throws away the HTML started and not saved in this theme. Nothing on stream changes, and with nothing to throw away nothing happens. */
  "overlayThemes.discard": defineMethod({ params: ownThemeTargetSchema, result: z.object({}) }),
  /** S-O11: deletes it, with its picture and font; one in use switches the overlay to `switchTo` (Clean when not given) first. */
  "overlayThemes.remove": defineMethod({ params: ownThemeRemoveParamsSchema, result: overlayThemeSettingsSchema }),
  /** S-O09, S-O45, S-O46: checks a theme page or theme file the streamer chose (a path from the file dialog or a drop only) and says what is inside, or why it can't be added. Adds nothing. Asked again, it reads the file again ("Check again"). */
  "overlayThemes.inspect": defineMethod({ params: z.object({ path: z.string().min(1).max(4096) }), result: ownThemeInspectionSchema }),
  /** S-O09 "Add theme": checks the file again and adds it; the picture and font are re-saved through the media library. */
  "overlayThemes.import": defineMethod({ params: ownThemeImportParamsSchema, result: ownThemeImportResultSchema }),
  /** "Undo" after adding a theme's file: takes the last one back, with the looks that came in it. `id` is the theme it added or replaced. */
  "overlayThemes.undoImport": defineMethod({ params: ownThemeTargetSchema, result: importUndoResultSchema }),
  /** S-O43: what a theme page or file of this theme would be: whether it fits in a page, and the kind to start on. Writes nothing. */
  "overlayThemes.exportCheck": defineMethod({ params: ownThemeTargetSchema, result: ownThemeExportCheckSchema }),
  /** S-O47: writes a starting theme page to change by hand. The window process names the paths; pages are not offered it. */
  "overlayThemes.makePage": defineMethod({ params: themePageMakeParamsSchema, result: ownThemeExportResultSchema }),
  /** S-O10, S-O44: writes the theme as a web page or as one file. The window process names the path; pages are not offered it. */
  "overlayThemes.export": defineMethod({ params: ownThemeExportParamsSchema, result: ownThemeExportResultSchema }),
  /** S-O03: every widget of one layout with its own settings, and the theme for the preview. */
  "overlayWidgets.list": defineMethod({ params: overlayWidgetsParamsSchema, result: overlayWidgetsListSchema }),
  /** S-O03: a widget's whole settings, or with `merge` only the changed ones, checked by the player's rules for its type. Returns the widget as saved. */
  "overlayWidgets.setProps": defineMethod({ params: overlayWidgetSetPropsParamsSchema, result: playerWidgetSchema }),
  /** S-O03 "Start" and "Stop" on a countdown: it runs from now for so many seconds, or stops. */
  "overlayWidgets.setCountdown": defineMethod({ params: overlayCountdownParamsSchema, result: playerWidgetSchema }),
  // ---- A layout for each scene, each with its own address and source in OBS (decision records 47 and 61; S-O02, S-O19 to S-O22, S-O27, S-O28, X-20; overlay-layouts.ts).
  // Each change is on the `overlayLayouts.state` topic. A name that is taken, or a layout that has
  // gone, fails as bad_request with plain words. ----
  /** Every layout, every scene and which is showing: as the `overlayLayouts.state` topic for the layout group in use, or those of another group (decision 77). */
  "overlayLayouts.get": defineMethod({ params: overlayLayoutsGetParamsSchema, result: overlayLayoutsStateSchema }),
  /** S-O19 "Create layout": with just Alerts, as a copy or empty, on the scenes ticked; its own source goes into them. */
  "overlayLayouts.create": defineMethod({ params: overlayLayoutCreateParamsSchema, result: overlayLayoutCreateResultSchema }),
  /** S-O28: its source in OBS is renamed too, unless the streamer renamed it there. Its address stays. */
  "overlayLayouts.rename": defineMethod({ params: overlayLayoutRenameParamsSchema, result: overlayLayoutRenameResultSchema }),
  /** S-O02 "Duplicate": "Breaks copy", next to it, on no scene yet. */
  "overlayLayouts.duplicate": defineMethod({ params: overlayLayoutTargetSchema, result: overlayLayoutDuplicateResultSchema }),
  /** S-O02 "Make this the default". */
  "overlayLayouts.setDefault": defineMethod({ params: overlayLayoutTargetSchema, result: overlayLayoutsStateResultSchema }),
  /** S-O28 "Delete": its scenes get the default layout's source, then its own is deleted from OBS. The default can't be deleted. The result is what Undo needs. */
  "overlayLayouts.remove": defineMethod({ params: overlayLayoutTargetSchema, result: overlayLayoutRemoveResultSchema }),
  /** Undo of a delete: the layout comes back with its scenes, unless one has been given another layout since. */
  "overlayLayouts.restore": defineMethod({ params: overlayLayoutRestoreParamsSchema, result: overlayLayoutsStateResultSchema }),
  /** S-O20 Save: every scene the layout shows on. Its source goes into each, in place of another layout's or on top; while OBS is closed, when it next connects. */
  "overlayLayouts.setScenes": defineMethod({ params: overlayLayoutScenesParamsSchema, result: overlayScenesResultSchema }),
  /** S-O21: one widget's settings, place or both into other layouts, once. What runs (a countdown's end, a goal's amount) is not a setting and stays. */
  "overlayLayouts.copyWidget": defineMethod({ params: overlayWidgetCopyParamsSchema, result: overlayWidgetCopyResultSchema }),
  /** Undo and Redo of a copy, one layout at a time. */
  "overlayLayouts.putWidget": defineMethod({ params: overlayWidgetPutParamsSchema, result: overlayLayoutResultSchema }),
  "overlayLayouts.show": defineMethod({ params: noParams, result: overlayLayoutsStateResultSchema }),
  /** S-O22 "Swap them in OBS": each scene's old source swapped for its layout's own, in the same place; then the old sources out of OBS. */
  "overlayLayouts.swapSources": defineMethod({ params: noParams, result: overlaySwapResultSchema }),
  /** S-O22 "Not now": the old address keeps working, and a line at the top of Overlay layouts offers the swap. */
  "overlayLayouts.laterSwap": defineMethod({ params: noParams, result: overlayLayoutsStateResultSchema }),
  /** S-O22 "Hide this" on that line. Layout options still offers the swap. */
  "overlayLayouts.hideSwapLine": defineMethod({ params: noParams, result: overlayLayoutsStateResultSchema }),
  /** S-O27 and X-20: Show it, Put it back, Leave it out, Unmute it, Reload it, Take it out, Keep both. Changes only that one thing in OBS. */
  "overlayLayouts.fix": defineMethod({ params: overlayLayoutFixParamsSchema, result: overlayLayoutFixResultSchema }),
  /** X-20 "Give it a layout" (that layout's source goes in) and "Leave it without" (null: remembered, nobody is asked again). */
  "overlayLayouts.setSceneLayout": defineMethod({ params: overlaySceneLayoutParamsSchema, result: overlayScenesResultSchema }),
  // ---- The overlay layout editor (S-O02) and whole-overlay preview (S-O04); overlay-layout.ts. A
  // change that would break the layout fails as bad_request with plain words. Every change is
  // announced on `settings.changed` for the area "overlay-layout". ----
  /** One layout as saved: canvas and widgets (with place, order, shown, locked, anchor and settings). */
  "overlayLayout.get": defineMethod({ params: overlayLayoutTargetSchema, result: overlayLayoutResultSchema }),
  /** Moves, sizes, orders, shows, hides or locks widgets, all at once. */
  "overlayLayout.place": defineMethod({ params: overlayPlaceParamsSchema, result: overlayLayoutResultSchema }),
  /** "Add widget": in the middle of the canvas, in front, unless a place is given (Undo brings a removed one back as it was). */
  "overlayLayout.add": defineMethod({ params: overlayAddParamsSchema, result: overlayWidgetResultSchema }),
  /** "Remove": takes it out of this layout; the result is what Undo needs. */
  "overlayLayout.remove": defineMethod({ params: overlayWidgetTargetSchema, result: overlayRemoveResultSchema }),
  /** "Reset position": its usual place and size for its kind. */
  "overlayLayout.reset": defineMethod({ params: overlayWidgetTargetSchema, result: overlayWidgetResultSchema }),
  /** Fits every layout to a new canvas size (OBS's): each widget keeps its distance from its anchor; whole-canvas stages fill it. */
  "overlayLayout.fitCanvas": defineMethod({ params: overlayCanvasParamsSchema, result: overlayCanvasResultSchema }),
  /** Undo of a fit: the canvas and every layout's places as they were. */
  "overlayLayout.unfitCanvas": defineMethod({ params: overlayCanvasUndoParamsSchema, result: overlayLayoutResultSchema }),
  /** S-O04 "Send this test to OBS" for "Chat burst": sample lines on the overlay's chat. Nothing reaches Twitch. */
  "overlayPreview.sendChat": defineMethod({ params: overlayPreviewChatParamsSchema, result: overlayPreviewSentSchema }),
  // ---- The widgets that follow the stream (decision record 38; overlay-stream-widgets.ts). Changes
  // are also on `settings.changed` for the areas "overlay-events" and "stream-tops". ----
  /** S-O12 and S-O15: the real event list (newest first) and this stream's tops. */
  "streamWidgets.state": defineMethod({ params: noParams, result: streamWidgetsStateSchema }),
  /** S-O15 "Start again now": every top goes back to "Be the first", on stream as well. */
  "streamWidgets.resetTops": defineMethod({ params: noParams, result: streamWidgetsStateSchema }),
  /** The toast's Undo after "Start again now": the tops as they were. bad_request when there is nothing to put back. */
  "streamWidgets.undoResetTops": defineMethod({ params: noParams, result: streamWidgetsStateSchema }),

  // ---- Bringing settings across from Firebot or Intermission V1 (W-19 to W-25, S-30, X-17; decision
  // record 39; settings-import.ts). Nothing in the other app is changed, and nothing comes into
  // ShowSteward before settingsImport.apply. Changes arrive on `settings.changed` for the areas they touch. ----
  /** W-19, W-20, W-21: whether Firebot is open (its local connection answers) and whether V1's settings file is on this PC. */
  "settingsImport.detect": defineMethod({ params: noParams, result: settingsImportDetectSchema }),
  /**
   * W-20 and W-21 "Read them": reads what was chosen and returns the check list (W-22 to W-24). A
   * path is one the streamer chose or dropped; the window process refuses any other.
   */
  "settingsImport.read": defineMethod({ params: settingsImportReadSchema, result: settingsImportPreviewSchema }),
  /** W-24 "Bring it all across": everything that can come across, with the choices. From the Studio, a backup is taken first. */
  "settingsImport.apply": defineMethod({ params: settingsImportApplySchema, result: importRecordViewSchema }),
  /** S-25 "Last time" and W-16: what the last import brought across. */
  "settingsImport.last": defineMethod({ params: noParams, result: settingsImportLastSchema }),
  /** "Take it all out again": removes what the last import added and puts back what it changed. */
  "settingsImport.undo": defineMethod({ params: noParams, result: settingsImportUndoSchema }),
  /** "Save the list" (W-22, W-25): the whole list as text, for the window process to save. */
  "settingsImport.listText": defineMethod({ params: settingsImportListParamsSchema, result: settingsImportListSchema }),
  /** W-21 "Choose V1's folder": whether V1's command videos are in a folder the streamer chose. Nothing is copied. */
  "settingsImport.findV1": defineMethod({ params: settingsImportFindV1ParamsSchema, result: settingsImportFindV1Schema }),
  /** W-27 and S-49: where V1's pages sat in OBS, read now through the OBS connection. Nothing changes. */
  "settingsImport.places": defineMethod({ params: noParams, result: settingsImportPlacesSchema }),
  /** S-25 "Place them": makes the layouts for V1's places after an import that left them for later. */
  "settingsImport.place": defineMethod({ params: settingsImportPlaceSchema, result: settingsImportPlacedSchema }),
  /** W-25 "Hide these in OBS": hides V1's sources in OBS (not deleted). "Take it all out again" shows them again. */
  "settingsImport.hideV1": defineMethod({ params: noParams, result: settingsImportHideV1Schema }),
  /** S-30 "Take it all out again", before the yes: what will be taken out or put back, and what is kept because it changed since. */
  "settingsImport.undoPreview": defineMethod({ params: noParams, result: settingsImportUndoPreviewSchema }),
  // ---- Polls and predictions (decision record 40, D-32, D-33; polls.ts). Each never fails as a
  // call: the result says what happened. The state is also on the `polls.state` topic. ----
  /** The poll and prediction running now (or the last of each), recent questions, and whether the channel can run them. */
  "polls.get": defineMethod({ params: noParams, result: pollsStateSchema }),
  /** D-32 "Start poll". */
  "polls.start": defineMethod({ params: pollDraftSchema, result: pollsResultSchema }),
  /** D-32 "End now", or "End and take it out of chat". */
  "polls.end": defineMethod({ params: pollEndParamsSchema, result: pollsResultSchema }),
  /** D-32 "Hide it on stream": the overlay stops showing it; it still runs on Twitch. */
  "polls.hideOnStream": defineMethod({ params: pollsHideParamsSchema, result: pollsResultSchema }),
  /** S-O17 and S-O18 "Test in OBS": a sample poll, prediction or hype train on the overlay. Nothing happens on Twitch. */
  "polls.testOnStream": defineMethod({ params: pollsTestParamsSchema, result: pollsResultSchema }),
  /** D-33 "Start prediction". */
  "predictions.start": defineMethod({ params: predictionDraftSchema, result: pollsResultSchema }),
  /** D-33 "Lock now". */
  "predictions.lock": defineMethod({ params: noParams, result: pollsResultSchema }),
  /** D-33 '"Yes, first try" won', after the check: pays out to the people who chose it. */
  "predictions.payOut": defineMethod({ params: predictionPayOutParamsSchema, result: pollsResultSchema }),
  /** D-33 "Cancel and give points back", after the check. */
  "predictions.cancel": defineMethod({ params: noParams, result: pollsResultSchema }),
  // ---- Read aloud (decision record 40; S-31, S-32, X-18, X-19; read-aloud.ts). Everything
  // S-31 shows is on the `readAloud.state` topic after each change. Your voices never leave this PC. ----
  /** S-31: settings, voices in their three groups, Used by, gone voices, the overlay and skipped readings. */
  "readAloud.get": defineMethod({ params: noParams, result: readAloudStateSchema }),
  /** Fields left out keep their saved value. Returns the whole state. */
  "readAloud.saveSettings": defineMethod({ params: z.object({ settings: readAloudSettingsPatchSchema }), result: readAloudStateSchema }),
  /** S-31 and X-18 "Look again": looks for voices again (Windows' or the Mac's, and the ones that come with ShowSteward). */
  "readAloud.lookAgain": defineMethod({ params: noParams, result: readAloudStateSchema }),
  /** S-31 "Try it" and the steps' "Read as:": the text as it would be read, after the clean-up. Makes no sound. */
  "readAloud.cleanUp": defineMethod({ params: readAloudCleanUpParamsSchema, result: readAloudCleanUpResultSchema }),
  /** Test, Listen ("here": the window plays /assets/<asset> once) and Test in OBS ("obs": a test reading on stream). Never fails as a call. */
  "readAloud.say": defineMethod({ params: readAloudSayParamsSchema, result: readAloudSayResultSchema }),
  /** "Skip what is being read aloud": stops the reading on stream now. Returns how many were stopped (0 or 1). */
  "readAloud.skip": defineMethod({ params: noParams, result: z.object({ skipped: z.number().int().nonnegative() }) }),
  /** X-18 "Keep Stuart Bell for both": the steps that used a gone voice read with the usual voice from now on; the card goes. */
  "readAloud.keepUsualFor": defineMethod({ params: z.object({ voice: voiceIdSchema }), result: readAloudStateSchema }),
  /** X-18 "Choose for each" (after opening the steps) and X-19 "Leave it muted": that card is not shown again. */
  "readAloud.dismiss": defineMethod({
    params: z.discriminatedUnion("card", [
      z.object({ card: z.literal("gone"), voice: voiceIdSchema }),
      z.object({ card: z.literal("muted") }),
      // X-19's "Not for this scene": kept in the Read aloud settings, so it lasts.
      z.object({ card: z.literal("not-in-scene"), scene: z.string().min(1).max(200) }),
    ]),
    result: readAloudStateSchema,
  }),
  /** S-32 Record: a new take at the microphone's sample rate. Any take not finished within 10 minutes is thrown away. */
  "readAloud.takeBegin": defineMethod({ params: readAloudTakeBeginParamsSchema, result: z.object({ take: takeIdSchema }) }),
  /** Adds samples to a take, in order; at most 40 seconds in all. Returns the take's length so far. */
  "readAloud.takeAppend": defineMethod({ params: readAloudTakeAppendParamsSchema, result: z.object({ seconds: z.number().nonnegative() }) }),
  /** S-32 after Stop: loud enough, long enough, not too noisy. */
  "readAloud.takeCheck": defineMethod({ params: z.object({ take: takeIdSchema }), result: takeCheckSchema }),
  /** S-32 Redo and Cancel: the take is thrown away. */
  "readAloud.takeDiscard": defineMethod({ params: z.object({ take: takeIdSchema }), result: z.null() }),
  /** S-32 "Use this recording": makes a draft voice from the take, on this PC. A refusal is a result, with the reason. */
  "readAloud.voiceMake": defineMethod({ params: z.object({ take: takeIdSchema }), result: readAloudVoiceMakeResultSchema }),
  /** S-32 "Save this voice": the draft joins Your voices, with its recording kept beside it. The name can't match another of your voices. */
  "readAloud.voiceSave": defineMethod({ params: readAloudVoiceSaveParamsSchema, result: readAloudVoiceSchema }),
  /** S-31 Rename, for Your voices. */
  "readAloud.voiceRename": defineMethod({ params: readAloudVoiceSaveParamsSchema, result: readAloudVoiceSchema }),
  /** S-31 Delete (after asking): the voice and its recording go; steps using it read with the usual voice. A draft is thrown away. */
  "readAloud.voiceDelete": defineMethod({ params: readAloudVoiceTargetSchema, result: z.null() }),

  // ---- The dashboard's Activity panel (D-19 to D-22, D-25, D-28; activity.ts). Kept on disk; new
  // entries arrive on the `activity.log` topic. ----
  /** Every entry kept, newest first. */
  "activity.get": defineMethod({ params: noParams, result: activityListSchema }),

  // ---- The mod view (decision record 64; S-55, D-49 to D-53, MV-18). ----
  /** S-55, D-49 to D-53: the switch, the relay, Twitch's mods with each one's level, who is here, clashes, raid suggestions, the channels you mod for. */
  "modView.get": defineMethod({ params: noParams, result: modViewStateSchema }),
  /** S-55's switch. Off: every mod page closes and everything the relay held for the channel goes. Refused until the relay is online. */
  "modView.setOn": defineMethod({ params: modViewSetOnParamsSchema, result: modViewResultSchema }),
  /** S-55: a mod's switch, level, ticks (Adjust) and the panic button's "Let them". Saved as ticked; an open page sees it at once. */
  "modView.setMod": defineMethod({ params: modViewSetModParamsSchema, result: modViewResultSchema }),
  /** S-55, D-49: Take away. Their pages close at once and anything they send is refused. */
  "modView.takeAway": defineMethod({ params: modViewUserParamsSchema, result: modViewResultSchema }),
  /** S-55 "Read the list again": Twitch's list of moderators, read now. */
  "modView.readMods": defineMethod({ params: noParams, result: modViewResultSchema }),
  /** S-55 "Try now": connect to the relay again now. */
  "modView.retry": defineMethod({ params: noParams, result: modViewResultSchema }),
  /** D-50, D-51: Undo on a mod's change. Refused, with why, when the thing has changed again since (lesson 98). */
  "modView.undo": defineMethod({ params: modViewUndoParamsSchema, result: modViewResultSchema }),
  /** D-51: Keep yours, Use theirs or Not now. */
  "modView.answerClash": defineMethod({ params: modViewClashParamsSchema, result: modViewResultSchema }),
  /** D-52: No thanks (the mod is told), or raided (after the raid box). Only the streamer starts a raid. */
  "modView.answerRaid": defineMethod({ params: modViewRaidParamsSchema, result: modViewResultSchema }),
  /** MV-20: a mod's question to unmute a microphone, answered. */
  "modView.answerUnmute": defineMethod({ params: modViewUnmuteParamsSchema, result: modViewResultSchema }),
  /** D-53: read again the channels that gave you the mod view. */
  "modView.channels": defineMethod({ params: noParams, result: modViewResultSchema }),
  /** D-09-mods: delete one mod's note on a viewer. */
  "modView.removeNote": defineMethod({ params: modViewNoteParamsSchema, result: modViewResultSchema }),
  /** MV-18: a session at the relay for one channel's window, made with this ShowSteward's own Twitch sign-in. Window process only. */
  "modView.windowSession": defineMethod({ params: modViewChannelParamsSchema, result: modViewWindowSessionSchema }),
  /** MV-18: what that window's page does on Twitch, as this streamer, in that channel (MODVIEW_WINDOW_CALLS only). Window process only. */
  "modView.windowCall": defineMethod({ params: modViewWindowCallParamsSchema, result: modViewWindowCallResultSchema }),
  /** MV-18, D-53: the channels whose windows are open now, for the Modding chip. Window process only. */
  "modView.reportWindows": defineMethod({ params: z.object({ open: z.array(z.string().regex(/^[a-z0-9_]{1,25}$/)).max(100) }), result: z.null() }),
};

const appTopics = {
  /** Decision 67: the scheduled backups' state (S-02, S-60). */
  "backups.state": defineTopic({ payload: backupsStateSchema }),
  /** Decision 67, X-22: the walk-through after a restore. */
  "backups.afterRestore": defineTopic({ payload: backupAfterRestoreSchema }),
  /** Decision 67: a restore is staged; the window process restarts the Core to put it in place. */
  "backups.restartAsked": defineTopic({ payload: backupRestartSchema }),
  "settings.changed": defineTopic({ payload: z.object({ area: z.enum(WINDOW_SETTINGS_AREAS), value: z.unknown() }) }),
  "diagnostics.health": defineTopic({ payload: healthReportSchema }),
  /** The Core is about to stop (app.quit or tray Quit). Window processes close their windows and exit. */
  "app.stopping": defineTopic({ payload: z.object({}) }),
  /** "Quit" was chosen in the tray while a window is open: the window process settles unsaved work, then calls app.quit. */
  "app.quitAsked": defineTopic({ payload: z.object({}) }),

  /** Twitch sign-in state; the current state arrives first on subscribe. */
  "twitch.auth": defineTopic({ payload: twitchAuthStateSchema }),
  /** The live event connection's state; the current state arrives first on subscribe. Never event contents. */
  "twitch.connection": defineTopic({ payload: twitchConnectionStateSchema }),

  /**
   * The OBS connection, scenes and health; the current state arrives first on subscribe. Sent
   * when something a window shows changes, at most about once a second. Health figures alone
   * (CPU, bitrate, durations) do not cause a message: ask obs.getState for fresh figures.
   */
  "obs.state": defineTopic({ payload: obsWindowStateSchema }),
  /** ShowSteward's own source in OBS, checked each time OBS connects and when scenes or sources change (S-05, X-05, X-13); the current check arrives first on subscribe. */
  "obs.sources": defineTopic({ payload: obsSourceCheckSchema }),
  /** D-31: recording questions from rules and recording activity; the current state arrives first on subscribe. */
  "obs.recording": defineTopic({ payload: obsRecordingStateSchema }),
  /** W-05: how switching OBS's WebSocket server on is going; arrives first on subscribe. */
  "obs.serverSwitch": defineTopic({ payload: obsServerSwitchSchema }),
  /** How far the setup wizard has got; arrives first on subscribe. */
  "setup.state": defineTopic({ payload: setupStateSchema }),

  /** Chat sending state; the current state arrives first on subscribe. */
  "chat.state": defineTopic({ payload: chatStateSchema }),
  /** Chat lines: the newest lines first on subscribe (`replace: true`), then lines added or changed. */
  "chat.log": defineTopic({ payload: chatPanelLogChangeSchema }),
  /** The chat modes; the current state arrives first on subscribe, then each change (EventSub channel.chat_settings.update). */
  "chat.settings": defineTopic({ payload: chatSettingsStateSchema }),
  /** D-30: the message ShowSteward pinned; the current state arrives first on subscribe. Twitch sends no pin events, so only ShowSteward's own pin is known. */
  "chat.pinned": defineTopic({ payload: chatPinStateSchema }),
  /** D-30, S-O13: the chat highlight on stream now; the current state arrives first on subscribe. */
  "chatHighlight.state": defineTopic({ payload: chatHighlightStateSchema }),
  /** Every layout, every scene and which is showing (decision record 47). */
  "overlayLayouts.state": defineTopic({ payload: overlayLayoutsStateSchema }),
  /** D-34: shield mode, after every change (here, on Twitch, by a mod); the current state arrives first on subscribe. */
  "shield.state": defineTopic({ payload: shieldModeStateSchema }),
  /** The panic button, after every change: each step as it lands, what is held, its settings; the current state arrives first on subscribe. */
  "panic.state": defineTopic({ payload: panicStateSchema }),
  /** The running order: the shows, the one that runs, and the question that waits; the current state arrives first on subscribe. */
  "shows.state": defineTopic({ payload: showsStateSchema }),
  /** The pre-show check, line by line as it looks; the current state arrives first on subscribe. */
  "preshow.state": defineTopic({ payload: preshowStateSchema }),
  /** The microphone's level while something listens, a few times a second. */
  "preshow.level": defineTopic({ payload: preshowLevelSchema }),
  /** The Twitch schedule: what is next and due, a holiday, and what may be changed; the current state arrives first on subscribe. */
  "schedule.state": defineTopic({ payload: scheduleStateSchema }),
  /** D-45, S-42, S-48: the warnings on now, their settings and the ad break scene; the current state arrives first on subscribe. */
  "warnings.state": defineTopic({ payload: warningsStateSchema }),
  /** D-45: the voice to play in one window, once. */
  "warnings.voice": defineTopic({ payload: warningVoiceStateSchema }),
  /** D-46, S-43: the raids with a Welcome them button, the welcome going on, the settings and the clip's source; the current state arrives first on subscribe. */
  "raidWelcome.state": defineTopic({ payload: raidWelcomeStateSchema }),
  /** S-44: the wheels, the one spinning and those waiting; the current state arrives first on subscribe. */
  "wheels.state": defineTopic({ payload: wheelsStateSchema }),
  /** S-45, and "Your recap is ready" in the dashboard and on Home: the list, the message and the settings; the current state arrives first on subscribe. */
  "recaps.state": defineTopic({ payload: recapsStateSchema }),
  /** Regulars: the settings, how many there are, and a number that goes up with every change; the current state arrives first on subscribe. */
  "regulars.state": defineTopic({ payload: regularsStateSchema }),
  /** S-47: the webhook (its name and last four letters only), the posts and what waits; the current state arrives first on subscribe. */
  "discord.state": defineTopic({ payload: discordStateSchema }),
  /** D-47: whether a rehearsal runs, how busy, what was not sent, and the last one's summary; the current state arrives first on subscribe. */
  "rehearsal.state": defineTopic({ payload: rehearsalStateSchema }),
  /** S-34 to S-36, D-40: the filters, family friendly, AutoMod's level and what was caught, after every change; the current state arrives first on subscribe. */
  "chatFilters.state": defineTopic({ payload: chatFiltersStateSchema }),
  /** D-35: shared chat starting, changing and ending, and "Show other channels"; the current state arrives first on subscribe. */
  "chat.shared": defineTopic({ payload: chatSharedStateSchema }),
  /** D-32, D-33: the poll and prediction, with live counts; the current state arrives first on subscribe. */
  "polls.state": defineTopic({ payload: pollsStateSchema }),

  /** The lanes: what is playing and waiting, and recent outcomes; the current state arrives first on subscribe. */
  "queues.state": defineTopic({ payload: queueStateSchema }),

  /** S-A04: every import job with its progress and outcome; the current list arrives first on subscribe. At most about four messages a second while converting. */
  "assets.imports": defineTopic({ payload: assetImportJobsSchema }),
  /** S-A14 "Add to library" while it works: which file is being re-saved and how far; the current state arrives first on subscribe. */
  "animationPackages.importing": defineTopic({ payload: packageImportProgressSchema }),

  /** D-20: alert sounds muted, and the two sound volumes; the current state arrives first on subscribe. */
  "alertAudio.state": defineTopic({ payload: alertAudioSchema }),

  /** S-27, S-28, D-27: every counter after any change (a count, a setting, its place on stream); the current list arrives first on subscribe. */
  "counters.state": defineTopic({ payload: countersListSchema }),

  /** S-56 to S-58 (decision record 66): the same as sounds.get after every change; the current state arrives first on subscribe. */
  "sounds.state": defineTopic({ payload: soundsStateSchema }),
  /** D-54: the chat marks for messages that named a sound, newest last; the current marks arrive first on subscribe. */
  "sounds.marks": defineTopic({ payload: soundMarksSchema }),

  /** S-52: the quote book's settings, its numbers and a number that goes up with every change; the current state arrives first on subscribe. */
  "quotes.state": defineTopic({ payload: quotesStateSchema }),

  /** S-26: the same as assistants.get after every change and every assistant call; the current state arrives first on subscribe. */
  "assistants.state": defineTopic({ payload: assistantsStateSchema }),

  /**
   * The streamer's own animations or alert sets changed: saved, copied, renamed, added, imported or
   * removed, by any window or an AI assistant. Nothing arrives on subscribe. Windows ask
   * animations.list (and what depends on it: alerts.catalogue, assets.list) again.
   */
  "animations.changed": defineTopic({ payload: z.object({}) }),

  /**
   * Channel point rewards or their waiting redemptions changed: a reward saved, switched, deleted
   * or recreated, or a redemption arrived, was accepted or refunded. Nothing arrives on subscribe.
   * Windows ask rewards.list or rewards.requests again. `redemption`: only redemptions changed.
   */
  "rewards.changed": defineTopic({ payload: z.object({ redemption: z.literal(true).optional() }) }),
  /** D-21: test mode on or off; the current state arrives first on subscribe. */
  "testMode.state": defineTopic({ payload: testModeSchema }),
  /** Whether the channel is live; the current state arrives first on subscribe. */
  "stream.live": defineTopic({ payload: streamLiveSchema }),
  /** D-01, D-03, D-14: viewers, followers, subs, the category and the ad schedule after every change; the current state arrives first on subscribe. */
  "streamStats.state": defineTopic({ payload: streamStatsSchema }),
  /** D-11 to D-13: the raid in progress, favourites and raids sent, for the signed-in channel; the current state arrives first on subscribe. */
  "raids.state": defineTopic({ payload: raidsStateSchema }),
  /** X-08: something to tell the streamer, already routed by their notification preferences. Nothing arrives on subscribe. */
  "notifications.notice": defineTopic({ payload: noticeSchema }),
  /** The built-in commands after every change: settings, uses, or a clash with a command of your own (decision record 38). */
  "builtinCommands.state": defineTopic({ payload: builtinCommandsListSchema }),
  /** Twitch's creator goals after every change (decision record 38). */
  "twitchGoals.state": defineTopic({ payload: twitchGoalsStateSchema }),

  /** S-31, X-18, X-19 and the dashboard: Read aloud after any change (voices, settings, reading now, waiting, skipped); the current state arrives first on subscribe. */
  "readAloud.state": defineTopic({ payload: readAloudStateSchema }),

  /** D-19: every entry kept on subscribe (`replace: true`, newest first), then each entry added. */
  "activity.log": defineTopic({ payload: activityChangeSchema }),
  /** S-55, D-49 to D-53 (decision record 64): the same as modView.get after every change; the current state arrives first on subscribe. */
  "modView.state": defineTopic({ payload: modViewStateSchema }),
  /** S-02 Profiles: the same as profiles.get after every change; the current state arrives first on subscribe. */
  "profiles.state": defineTopic({ payload: profilesStateSchema }),
};

/**
 * A subject's methods and topics are in a file of their own in contract/, and joined here. The rest are still in three
 * objects by length, as TypeScript can't write out the type of a longer one (lessons 199 and 203): move a subject when you
 * next work on it, and put a new subject straight into its own file.
 */
type AppSpec = {
  readonly methods: typeof appMethodsA &
    typeof appMethodsB &
    typeof appMethodsC &
    typeof musicMethods &
    typeof donationsMethods &
    typeof lightsMethods &
    typeof viewerGamesMethods &
    typeof remoteMethods &
    typeof widgetLooksMethods &
    typeof lookSuggestionsMethods &
    typeof alertLooksMethods &
    typeof gameLayoutsMethods &
    typeof layoutDemoMethods &
    typeof mixerMethods &
    typeof featuresMethods;
  readonly topics: typeof appTopics &
    typeof musicTopics &
    typeof donationsTopics &
    typeof lightsTopics &
    typeof viewerGamesTopics &
    typeof remoteTopics &
    typeof widgetLooksTopics &
    typeof lookSuggestionsTopics &
    typeof alertLooksTopics &
    typeof gameLayoutsTopics &
    typeof layoutDemoTopics &
    typeof mixerTopics &
    typeof featuresTopics;
};

export const appContract: Contract<AppSpec> = defineContract<AppSpec>({
  methods: {
    ...appMethodsA,
    ...appMethodsB,
    ...appMethodsC,
    ...musicMethods,
    ...donationsMethods,
    ...lightsMethods,
    ...viewerGamesMethods,
    ...remoteMethods,
    ...widgetLooksMethods,
    ...lookSuggestionsMethods,
    ...alertLooksMethods,
    ...gameLayoutsMethods,
    ...layoutDemoMethods,
    ...mixerMethods,
    ...featuresMethods,
  },
  topics: {
    ...appTopics,
    ...musicTopics,
    ...donationsTopics,
    ...lightsTopics,
    ...viewerGamesTopics,
    ...remoteTopics,
    ...widgetLooksTopics,
    ...lookSuggestionsTopics,
    ...alertLooksTopics,
    ...gameLayoutsTopics,
    ...layoutDemoTopics,
    ...mixerTopics,
    ...featuresTopics,
  },
});

export type AppContract = (typeof appContract)["spec"];
/** What the Core's IPC server implements. */
export type AppMethodHandlers = MethodHandlers<AppContract>;
