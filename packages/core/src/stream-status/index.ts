/**
 * Stream status: whether the signed-in channel is live. Asks Helix at start, at sign-in and when
 * the live event connection comes back; EventSub's stream.online and stream.offline keep it
 * current. Each real change sets the engine's live state and publishes stream.started or
 * stream.ended once.
 */
export { isNewStream, SAME_START_MS, streamStatusArea, type LastStream } from "./last-stream.js";
export {
  CHECK_RETRY_DELAYS_MS,
  CONFIRM_AFTER_MS,
  createStreamStatus,
  STREAM_STATUS_SOURCE,
  STREAM_STATUS_SUBSCRIPTIONS,
  type StreamStatus,
  type StreamStatusDeps,
  type StreamStatusState,
  type StreamUnknownReason,
} from "./stream-status.js";
