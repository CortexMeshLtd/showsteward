/**
 * The dashboard's Activity list (D-19 to D-22, D-25, D-28, D-31, X-18): what happened, in words,
 * newest first, kept on disk.
 */
export { ACTIVITY_FILE, ACTIVITY_SAVE_MS, createActivity, type Activity, type ActivityDeps, type ActivityFiles, type BuiltinNote } from "./activity.js";
export type { MusicSourceNote, RegularNote } from "./activity.js";
// Decision record 64: what mods did from the mod view (D-49 to D-52).
export { MOD_ECHO_MS, MOD_MERGE_MS, type ModEcho, type ModLine, type ModLineItem } from "./activity.js";
export { createMusicSourceWatch, type MusicSourceWatch } from "./music-sources.js";
export { describeCaught, describeEvent, describeFailures, describeReading, describeRecording, describeRun, durationWords, nameOf, words } from "./describe.js";
