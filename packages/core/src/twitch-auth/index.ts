/**
 * Twitch sign-in and tokens (task 2.1): device code sign-in with a public client ID, two account
 * slots (streamer and bot), tokens only in the secret store, single-flight refresh, hourly
 * validation, and permissions per feature. Later Twitch clients take the TwitchTokenProvider.
 */
export {
  createTwitchAuth,
  REASONS as TWITCH_AUTH_REASONS,
  TwitchAuthError,
  VALIDATE_INTERVAL_MS,
  VALIDATE_RETRY_MS,
  type SignInFailure,
  type SignInOutcome,
  type StartedSignIn,
  type TwitchAuth,
  type TwitchAuthDeps,
  type TwitchAuthErrorCode,
  type TwitchTokenProvider,
} from "./auth.js";
export { twitchArea, type TwitchAccountFacts, type TwitchSettings } from "./area.js";
export { NO_CLIENT_ID_REASON, resolveTwitchClientId, SHIPPED_TWITCH_CLIENT_ID, TWITCH_CLIENT_ID_ENV } from "./client-id.js";
export { createFetchHttpClient } from "./http.js";
export { CORE_FEATURES, FEATURE_SCOPES, SLOT_FEATURES, featuresFor, scopesFor } from "./scopes.js";
