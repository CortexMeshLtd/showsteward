/**
 * Twitch events (task 2.3): EventSub notifications become ShowSteward's typed events on the
 * engine's bus: follows, subs, resubs, gifts (one alert per gift, not per recipient), cheers,
 * raids in and out, channel point redemptions, Hype Trains (with level-ups), ad breaks, bans and
 * timeouts, chat messages and chat removals.
 */
export {
  createTwitchEvents,
  FAILURE_WINDOW_MS,
  TWITCH_EVENT_SOURCE,
  type DropReason as TwitchEventDropReason,
  type TwitchEvents,
  type TwitchEventsDeps,
  type TwitchEventsStats,
} from "./twitch-events.js";
export {
  cheerWords,
  mapTwitchEvent,
  NOTICE_HANDLING,
  readOtherChannelLine,
  type OtherChannelLine,
  SUPPORTED_EVENTSUB_TYPES,
  type ChatFragment,
  type ChatMessageDisplay,
  type ChatMessagePayload,
  type GiftedSubSignal,
  type GiftNotice,
  type GiftSignal,
  type MapContext,
  type MappedEvent,
  type MappedOutput,
  type MapResult,
  type TwitchEventPayloads,
  type TwitchEventType,
} from "./map.js";
export { createGiftMatcher, GIFT_MATCH_WINDOW_MS, SINGLE_GIFT_WAIT_MS, type GiftMatcher, type GiftMatcherDeps } from "./gifts.js";
export { createHypeTrainLevels, type HypeTrainLevels } from "./hype-train.js";
export { createChannelMemory, RULE_CHANGE_WINDOW_MS, type ChannelMemory, type ChannelSnapshot } from "./channel-memory.js";
