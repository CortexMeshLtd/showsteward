/**
 * Overlay server (task 1.6): loopback-only HTTP and WebSocket feed for OBS browser sources.
 * Host and Origin checks, static files with ranges and caching, and a feed that sends hello,
 * state and events and accepts only ready and status from pages.
 *
 * THE RULE: any program on this PC can read the feed and the mounted folders (web pages can't: access.ts), as a source in OBS with an
 * old address must still show the overlay. So the feed and the mounts carry only content meant to be shown on stream. Never publish to it, or mount a
 * folder holding: private donation messages, messages held for moderation, email addresses,
 * payment details, tokens, or anything else that should not appear on stream.
 * One exception, decided with milestone M9: the streamer's music is served by id (streams.ts, music-files.ts),
 * "Do not stream" tracks too, because the app's own Listen player loads it here. The address never
 * says where a track is, and the player never hands such a track to the page in OBS.
 *
 * What is more than that goes only to a page that says the page key, which is in every address ShowSteward gives out (page-key.ts): where
 * to send its sound, with the mixer's input key (decision 81); the ids of replays and readings, which are all it takes to load them; and
 * the music pages' whole channel. A page whose address has no key, or an old one, draws the overlay and gets none of these, and health()
 * says so when it stays.
 *
 * URL shapes: http://127.0.0.1:<port>/<mount>/<path>, ws://127.0.0.1:<port>/feed, and the
 * built-in check page at http://127.0.0.1:<port>/check/.
 */
export {
  createOverlayServer,
  DEFAULT_OVERLAY_PORT,
  DEFAULT_PORT_ATTEMPTS,
  type OverlayAddress,
  type OverlayMount,
  type OverlayServer,
  type OverlayServerDeps,
} from "./server.js";
export { OVERLAY_HOST } from "./access.js";
export type { AssetFile, AssetSource } from "./http.js";
export type { LookSource } from "./look-page.js";
export { contentTypeFor } from "./files.js";
export type { MusicFeed } from "./server.js";
export type { StreamAnswer, StreamSource } from "./streams.js";
export { parseRange, type RangeResult } from "./range.js";
export { MUSIC_FILE_ID, musicFileStream, type MusicFile, type ResolveMusicFile } from "./music-files.js";
export type { PageHandle, PageSocket } from "./hub.js";
export { CLOSE as PAGE_CLOSE } from "./hub.js";
export { OverlayServerError, type OverlayServerErrorCode } from "./errors.js";
export type { OverlayPageInfo } from "./hub.js";
export { createPageKey, PAGE_KEY_SECRET } from "./page-key.js";
export { readPageBuild } from "./page-build.js";
export { createDelivery, NOT_SHOWN_REASON, PAGE_WAIT_MS, type Delivery } from "./delivery.js";
