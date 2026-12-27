/**
 * Helix client (task 2.2): typed requests to Twitch's API for either account slot, with the
 * Client-Id and bearer token added, one token renewal on a 401, rate-limit waiting within a bound,
 * pagination, and plain typed errors. Feature endpoints (chat, moderation, rewards, ads, raids)
 * are added by the tasks that need them, on top of `request` and `paginate`.
 */
export {
  createHelixClient,
  DEFAULT_MAX_RATE_WAIT_MS,
  HELIX_BASE_URL,
  RESERVED_POINTS,
  type HelixClient,
  type HelixDeps,
  type HelixPage,
  type HelixRequest,
  type HelixResponse,
} from "./client.js";
export { FEATURE_NAMES, TwitchApiError, UNSURE_MESSAGE, type TwitchApiErrorCode } from "./errors.js";
