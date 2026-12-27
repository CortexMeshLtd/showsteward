/** The web player (S-M17): its sites, its turns with the music player, and where its sound goes. */
export { WEB_PRESETS, webPlayerArea, type WebPlayerSettings } from "./area.js";
export { createWebPlayerHandlers } from "./ipc.js";
export type { SoundReceiver } from "./sound-link.js";
export type { SiteLabels, TurnTaking, WebControl, WebMediaSession, WebMediaSessions, WebSource } from "./types.js";
export { createWebPlayer, type WebPlayer, type WebPlayerDeps } from "./web-player.js";
