/**
 * Plex (milestone M9, S-M08 and S-M09): sign-in by a code on Plex's own website, servers, music
 * libraries read into the shared library, and playing their tracks through the overlay server without
 * the player ever learning the server's address or the token.
 */
export { createPlex, type Plex, type PlexDeps } from "./plex.js";
export { plexArea, type PlexSettings } from "./area.js";
export { PlexPlaylistError } from "./playlists.js";
export { MUSIC_PLEX_MOUNT } from "./streaming.js";
export { leavePlayer } from "./leave-player.js";
export { plexSourceStatuses } from "./source-status.js";
export { plexFrom } from "./environment.js";
