/** The music methods windows call (music.ts in the protocol). */
export { createMusicActions, MUSIC_ACTIONS } from "./actions.js";
export { moveDuckSetting } from "./duck-setting.js";
export { createMusicPlayback, type MusicPlayback, type MusicPlaybackDeps } from "./playback.js";
export { createMusicLibraryHandlers, sourcesView, type MusicLibraryHandlersDeps } from "./library.js";
