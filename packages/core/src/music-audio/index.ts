/**
 * Everything that makes the music heard (milestone M9, part B): the channel the music page connects on,
 * "ShowSteward Music" in OBS, the app's own Listen player, and the test tone.
 */
export { createMusicChannel, type ListenOutput, type MusicChannel, type MusicChannelDeps } from "./channel.js";
export { createMusicObsSource, type MusicEverywhere, type MusicObsSource, type MusicObsSourceDeps, type MusicObsState } from "./obs-source.js";
export { createMusicOutputs, LISTEN_STAYS_MS, type MusicOutputs, type MusicOutputsDeps } from "./outputs.js";
export { createMusicAudioHandlers } from "./handlers.js";
