/**
 * The overlay (roadmap 4.3 and 4.4, Core side): owns the OBS overlay's state (layout, widget
 * settings, audio levels), saves it in the `overlay-layout` settings area and publishes it to the
 * page; forwards public chat to the chat widget; and provides the "overlay.animation" action. The page itself is packages/player.
 *
 * Only on-stream content reaches the overlay feed (decision record 24).
 */
export {
  createOverlay,
  OVERLAY_NAME,
  type FoundWidget,
  type NewWidget,
  type OnOverlay,
  type Overlay,
  type OverlayDeps,
  type WidgetChanges,
} from "./overlay.js";
export { OverlayError, type OverlayErrorCode } from "./errors.js";
export {
  addAnimationStages,
  ANIMATION_STAGE_WIDGETS,
  DEFAULT_OVERLAY_SETTINGS,
  FORMER_OVERLAY_SETTINGS,
  layoutsFromOne,
  MAIN_LAYOUT,
  overlayLayoutArea,
  type OverlaySettings as SavedOverlay,
  type SavedLayout,
} from "./area.js";
export { createGameLayouts, type GameLayouts, type GameLayoutsDeps } from "./game-layouts.js";
// Decision 78: a game as a file.
export { createGameFiles, type GameFiles, type GameFilesDeps } from "./game-files.js";
export { nextNumberOf, withOwnNumbers } from "./numbers.js";
// Decision 77: the layouts of every group, for what is counted or kept wherever it is; Default's, where V1's pages go.
export { defaultGroupOf, everyLayout, groupInUse, groupOfLayout, groupRef, groupsAndGamesIn, groupsAndGamesWords, inDefaultGroup } from "./groups.js";
export { everything } from "./everything.js";
// A layout for each scene (decision record 47; S-O19 to S-O22).
export { hasStage, playerLayoutOf, playerStateOf, type ObsSceneRef, type SceneRef } from "./layouts.js";
export { overlayScenesArea } from "./scenes-area.js";
// Intermission V1's pages as layouts (decision record 59; W-27, S-49).
export {
  freeV1LayoutName,
  groupV1Scenes,
  layoutPrint,
  placeV1Layouts,
  sceneLayoutNow,
  unplaceV1Layouts,
  v1Widgets,
  wholeCanvas,
  type V1Box,
  type V1LayoutToMake,
  type V1PlaceGroup,
  type V1SceneBoxes,
} from "./v1-places.js";
export { createSceneLayouts, type SceneLayouts, type SceneLayoutsDeps } from "./scene-layouts.js";
// S-O02: the layout editor's changes and its chat test.
export { anchorOf, chatHighlightSpot, fitWidgets, homeBox, newWidgetBox, NEW_WIDGETS, placeWidgets } from "./layout-edit.js";
export { createOverlayLayoutHandlers, type OverlayLayoutHandlerDeps, type OverlayLayoutMethod } from "./layout-ipc.js";
export {
  ANIMATION_ACTION_NAME,
  ANIMATION_HIDE_ACTION_NAME,
  ANIMATION_HOLD_MAX_MS,
  buildAnimationPlay,
  countdownTo,
  createAnimationAction,
  type CardAsked,
  type FindCard,
  createAnimationHideAction,
  createHeldPlays,
  parseAnimationHideParams,
  type AnimationHideParams,
  type HeldPlay,
  type HeldPlays,
  findAnimation,
  parseAnimationParams,
  playingNow,
  playTag,
  sendAnimationTest,
  holdTestPlay,
  type TestHoldDeps,
  type AnimationActionDeps,
  type AnimationTestRequest,
  type AnimationTestSent,
  type FoundAnimation,
  type AnimationActionParams,
  type AnimationLines,
  type AnimationLookups,
  type AnimationPlay,
  type AnimationSound,
} from "./animation.js";
export {
  createSoundAction,
  DEFAULT_SOUND_MS,
  parseSoundParams,
  SOUND_ACTION_NAME,
  soundLengthMs,
  type SoundActionDeps,
  type SoundActionParams,
  type SoundChoice,
} from "./sound.js";
export { publishOrThrow, widgetEvent } from "./publish.js";
export { CHAT_REMOVAL_EVENTS, toChatLine } from "./chat.js";
export {
  createOverlayLatest,
  GOAL_WIDGET_TYPE,
  LATEST_WIDGET_TYPES,
  overlayLatestArea,
  parseOverlayLatest,
  withLatestValues,
  type OverlayLatest,
  type OverlayLatestDeps,
  type OverlayLatestTracker,
} from "./latest.js";
export { goalKey, withOwnGoals, type GoalsOnTop } from "./goal-counts.js";
export { WIDGET_EVENTS as OVERLAY_WIDGET_EVENTS, type ChatBadge, type ChatFragment as OverlayChatFragment, type ChatLinePayload } from "./feed-events.js";
export {
  createOverlayTheme,
  overlayThemeArea,
  parseOverlayThemeSettings,
  themeAnimations,
  themePlays,
  withPicks,
  withTheme,
  type OverlayTheme,
  type OverlayThemeDeps,
} from "./theme.js";
export {
  createCountdowns,
  COUNTDOWN_FINISHED_EVENT,
  COUNTDOWN_START_ACTION,
  COUNTDOWN_WIDGET_TYPE,
  type CountdownStartParams,
  type Countdowns,
  type CountdownsDeps,
} from "./countdowns.js";
export { overlayViewsArea, viewLabelOf, type OverlayViewLabels } from "./views-area.js";
export { createOverlayScreensHandlers, type OverlayScreensDeps, type OverlayScreensMethod } from "./screens-ipc.js";
// O-10, O-12 and O-13 (decision record 38): the event list, the emote wall and Top of the stream.
export {
  createOverlayEvents,
  eventListRowOf,
  EVENT_LIST_ALERT_WAIT_MS,
  overlayEventsArea,
  parseOverlayEvents,
  withEventListValues,
  type OverlayEvents,
  type OverlayEventsDeps,
  type OverlayEventsTracker,
  type StoredEvent,
} from "./event-list.js";
export {
  countForTops,
  createStreamTops,
  parseStreamTops,
  STREAM_TOPS_UNDO_MS,
  streamTopLeaders,
  streamTopsArea,
  streamTopVariables,
  withStreamTops,
  type StreamTops,
  type StreamTopsDeps,
  type StreamTopsTracker,
} from "./stream-tops.js";
// O-26 (decision record 58): end credits.
export { withEndCredits } from "./end-credits.js";
export {
  createWidgetShowAction,
  widgetShowProblem,
  WIDGET_SHOW_ACTION,
  WHOLE_OVERLAY,
  type ShowOutcome,
  type ShowTurn,
  type WidgetShowActionParams,
} from "./widget-show.js";
export {
  createEmoteWallAction,
  EMOTE_WALL_ACTION,
  EMOTE_WALL_WIDGET_TYPE,
  hiddenChatNames,
  withEmoteWallValues,
  type EmoteWallActionParams,
} from "./emote-wall.js";
export { createStreamWidgetsHandlers, type StreamWidgetsHandlerDeps, type StreamWidgetsMethod } from "./stream-widgets-ipc.js";
export {
  createOwnThemes,
  ownThemesArea,
  OwnThemeError,
  parseOwnThemesSettings,
  withThemeHtml,
  type BroughtAnimations,
  type BroughtLooks,
  type LooksForOnes,
  type OwnThemes,
  type OwnThemesDeps,
  type ThemeFolders,
  type ThemeHtmlStore,
  type ThemeLookFiles,
} from "./own-themes.js";
export { createOwnThemesHandlers, type OwnThemesMethod } from "./own-themes-ipc.js";
export { readThemeFile, themeFileBytes, THEME_FILE_REFUSALS, type ThemeFileContent, type ThemeFileRead } from "./theme-file.js";
// Decision 73: a theme shared as a web page.
export { defaultThemePageFile, lookPageBytes, readThemePage } from "./theme-page.js";
export { saveThemeAs } from "./theme-save.js";
export { createSmallerPicture, type MakeSmallerPicture } from "./smaller-picture.js";
