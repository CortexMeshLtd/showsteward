/** How the music topics, and the donation services', are asked for again: after the background service comes back, or when somebody presses refresh. */
export const MUSIC_GETTERS = {
  "music.state": "music.get",
  "music.queue": "music.getQueue",
  "music.playlists": "music.getPlaylists",
  "music.settings": "music.getSettings",
  "music.routing": "music.getRouting",
  "music.sources": "musicLibrary.sources",
  "plex.state": "plex.get",
  "otherApps.state": "otherApps.get",
  "webPlayer.state": "webPlayer.get",
  "donations.state": "donations.get",
} as const;
