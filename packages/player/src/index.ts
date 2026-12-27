/**
 * The overlay runtime: widget host, layout, feed client and audio graph. Runs in a browser (OBS
 * browser sources, in-app previews, the Studio stage), so it uses web APIs only: no Node, no
 * Electron. Nothing runs at import; call mountPlayer (browser) or createPlayer (any ports).
 */
export { mountPlayer, type MountOptions } from "./mount.js";
export { createPlayer, defaultRegistry, LAYOUT_FADE_MS, type Player, type PlayerDeps, type PlayerFeedOptions, type Stage } from "./player.js";
export { readPageOptions, reloadTarget, DEFAULT_OVERLAY, type PageOptions } from "./page-options.js";

export { createFeedClient, FEED_DEFAULTS, type FeedClient, type FeedClientDeps, type FeedConnection, type StatusFields } from "./feed/feed-client.js";
export { createEventBus, type EventBus, type EventHandler } from "./events/event-bus.js";
export { createFrameLoop, type FrameLoop, type FrameCallback } from "./frames/frame-loop.js";
export { resolveView, fitToViewport, type Fit, type PlacedWidget, type Placement, type ResolvedView, type Size } from "./layout/layout.js";
export {
  parsePlayerState,
  type PlayerState,
  type PlayerLayout,
  type PlayerWidget,
  type PlayerView,
  type PlayerRegion,
  type PlayerAudioState,
  type PlayerDuck,
} from "./state/player-state.js";

export { createWidgetRegistry, type WidgetRegistry } from "./widgets/registry.js";
export { createWidgetHost, describeError, type Surface, type WidgetHost, type WidgetHostDeps, type WidgetServices } from "./widgets/host.js";
export { textLabel, parseTextLabelProps, TEXT_CARD_SIZE, type TextLabelProps } from "./widgets/text-label.js";
export {
  chat,
  buildChatLine,
  emoteUrl,
  parseChatProps,
  BADGE_LABELS,
  CHAT_DEFAULTS,
  CHAT_FADE_OUT_MS,
  chatSizeIsOwn,
  type ChatLineOptions,
  type ChatProps,
} from "./widgets/chat.js";
export { OVERLAY_LOOKS, DEFAULT_LOOK, parseLook, type OverlayLook } from "./widgets/look.js";
export { image, parseImageProps, type ImageProps } from "./widgets/image.js";
export { countdown, formatTimeLeft, parseCountdownProps, type CountdownProps } from "./widgets/countdown.js";
export { goal, formatGoalAmount, parseGoalProps, type GoalProps } from "./widgets/goal.js";
export { latestFollower, latestDonation, type LatestProps } from "./widgets/latest.js";
// Decision 72: what a look is told, for the Studio's Values tab and the words beside a preview.
export { lookNow, type LookNow } from "./looks/values.js";
export { animationTime, cardSampleNow, playOn, type CardBox } from "./animation/card-sample.js";
export { cardTimes } from "./animation/card-look.js";
export { nowPlaying, NOW_PLAYING_MOVE_MS } from "./widgets/now-playing.js";
export { nextStream, parseNextStreamProps, type NextStreamProps } from "./widgets/next-stream.js";
export { endCredits, parseEndCreditsProps, type EndCreditsProps } from "./widgets/end-credits.js";
export { parseWheelProps, wheel, wheelGradient, wheelTones, type WheelProps } from "./widgets/wheel.js";
export { crewWords, gotAwayWords, heistCard, heistRows, parseHeistCardProps, type HeistCardProps } from "./widgets/heist-card.js";
export {
  agoWords,
  cardName,
  enteredWords,
  giveawayCard,
  howPieces,
  parseGiveawayCardProps,
  shuffleNames,
  shuffleStep,
  shuffleStepAt,
  SHUFFLE_STEPS,
  type GiveawayCardProps,
  type HowPiece,
} from "./widgets/giveaway-card.js";
export { leaderboard, nobodyWords, parseLeaderboardProps, type LeaderboardProps } from "./widgets/leaderboard.js";
export { chatHighlight, buildHighlightCard, parseChatHighlightProps, CHAT_HIGHLIGHT_MOVE_MS, type ChatHighlightProps } from "./widgets/chat-highlight.js";
export {
  eventList,
  eventListRows,
  parseEventListProps,
  EVENT_LIST_DEFAULTS,
  EVENT_LIST_ICONS,
  type EventListProps,
  type EventListRow,
} from "./widgets/event-list.js";
export { streamTops, parseStreamTopsProps, STREAM_TOPS_DEFAULTS, STREAM_TOP_ICONS, type StreamTopsProps, type StreamTopRow } from "./widgets/stream-tops.js";
export { poll, prediction, parsePollProps, parsePredictionProps, TWITCH_PREDICTION_COLOURS, type PollProps, type PredictionProps } from "./widgets/poll.js";
export { hypeTrain, parseHypeTrainProps, hypeLine, hypePercent, HYPE_LEVEL_UP_MS, type HypeTrainProps } from "./widgets/hype-train.js";
// Decision record 66: Sounds on the page (O-30, O-31).
export { sounds, parseSoundsProps, SOUNDS_SAMPLE_WORDS, type SoundsProps, type SoundsSample } from "./widgets/sounds.js";
export { createSoundsBoard, type SoundsBoard, type SoundAlertSpot, type SoundScreen, type SoundOnScreen } from "./sounds/board.js";
export { buildSoundAlert, parseSoundAlertSample, soundAlertNow, soundAlertPieces, type SoundAlertPiece, type SoundAlertShown } from "./sounds/small-alert.js";
export { SOUNDS_BUS, SOUNDS_GRACE_MS } from "./sounds/sounds-player.js";
export { clockWords, LIVE_CARD_MOVE_MS } from "./widgets/live-card.js";
export { emoteWall, emotesOf, parseEmoteWallProps, EMOTE_WALL_DEFAULTS, type EmoteWallProps, type WallEmote } from "./widgets/emote-wall.js";
export { readableNameColour, contrastRatio, FALLBACK_NAME_COLOURS, MIN_NAME_CONTRAST, SURFACE_BACKGROUND, type ChatSurface } from "./widgets/chat-colour.js";
export {
  WIDGET_EVENTS,
  CHAT_BADGES,
  CHAT_LIMITS,
  parseChatLine,
  parseChatDelete,
  parseChatClearUser,
  type ChatBadge,
  type ChatFragment,
  type ChatLine,
} from "./widgets/feed-events.js";
export type { RawProps, WidgetContext, WidgetDefinition, WidgetInstance } from "./widgets/types.js";

// Animations (roadmap 7.1): the document player, the animation-stage widget and the built-ins.
export {
  playAnimation,
  readTheme,
  fontFamilies,
  DUCK_LEVELS,
  FONT_WAIT_MS,
  SCRUB_SNIPPET_MS,
  type AnimationPlayback,
  type PlayAnimationOptions,
  type PlaybackState,
} from "./animation/player.js";
export {
  renderAnimation,
  domAnimate,
  pageAssets,
  plainFontFamily,
  FONT_FALLBACK,
  type Animate,
  type AnimationLike,
  type AssetResolver,
  type MediaCue,
  type Measured,
  type Rect,
  type Rendered,
  type RenderOptions,
  type TextFit,
} from "./animation/render.js";
export { layoutReport, verticalSafeArea, REACH_STEP_MS, type LayerReport, type LayoutReport } from "./animation/layout-report.js";
export { shownText } from "./animation/shown-text.js";
export {
  checkFlashing,
  flashAreaLimit,
  FLASH_LUMINANCE_STEP,
  RED_FLASH_STEP,
  MAX_FLASHES_PER_SECOND,
  type FlashCheck,
  type FlashFinding,
} from "./animation/flashing.js";
export {
  animationStage,
  buildNameTag,
  fitLength,
  parseAnimationStageProps,
  ANIMATION_MAX_WAITING,
  type AnimationStageOptions,
  type AnimationStageProps,
} from "./animation/stage-widget.js";
export { createAnimationLibrary, type AnimationLibrary } from "./animation/library.js";
export { ease, cssEasing, cubicBezier, EASING_SAMPLES } from "./animation/easing.js";
export {
  sampleTrack,
  sampleLayer,
  layerWindow,
  shownAt,
  arrivalEasing,
  FLASH_HOLD_MS,
  type LayerFrame,
  type LayerWindow,
  type TrackFrame,
  type Vec,
} from "./animation/sample.js";
export { fillText, isBlank, variablesIn, type Variables } from "./animation/text.js";
export { expandPreset, applyPreset, movementTrack, presetTracks, type RestState } from "./animation/presets.js";
export { createParticleSystem, DEFAULT_COUNTS, MAX_ALIVE, PARTICLE_STEP_MS, type Canvas2D, type ParticleSystem } from "./animation/particles.js";
export { ICON_PATHS, ICON_VIEWBOX, ICON_STROKE } from "./animation/icons.js";
export {
  builtInAnimations,
  builtInLibrary,
  marqueeAnimations,
  MARQUEE_EVENTS,
  MARQUEE_LOOK,
  templateDocument,
  videoTemplateLength,
  type TemplateOptions,
} from "./animation-packs/index.js";

export {
  createAudioGraph,
  DEFAULT_BUSES,
  DUCK_DEFAULTS,
  VOLUME_GLIDE_S,
  type AudioContextLike,
  type AudioGraph,
  type AudioGraphDeps,
  type AudioParamLike,
  type DuckHandle,
  type DuckRequest,
  type GainNodeLike,
} from "./audio/audio-graph.js";
export { waveformPeaks } from "./audio/waveform.js";
export { createLiveInput, musicQuality, type LiveInput, type LiveInputDeps, type LiveOutput } from "./audio/live-input.js";
export {
  schedule as duckSchedule,
  gainAt as duckGainAt,
  settlesAt as duckSettlesAt,
  MIN_RAMP_MS,
  type DuckSpan,
  type GainPoint,
} from "./audio/duck-envelope.js";

export {
  browserTimers,
  browserFrames,
  browserVisibility,
  openWebSocket,
  onFirstGesture,
  domStage,
  domSurface,
  applyStageTheme,
  applyOwnTheme,
} from "./browser.js";
export { OWN_CARD_LAYER, ownCardFace, parseOwnCard, restyleAlertCard, isThemedSetDocument, type OwnCardStyle } from "./animation/own-card.js";
export type { Timers, TimerHandle, FrameSource, FeedSocket, FeedSocketHandlers, OpenSocket, Visibility } from "./ports.js";
