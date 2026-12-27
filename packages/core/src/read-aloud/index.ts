/**
 * Read aloud, ShowSteward's text-to-speech (decision record 40; S-31, S-32, X-18, X-19). See
 * read-aloud.ts for how a reading goes, text.ts for the clean-up, engines.ts for the voices.
 */
export { readAloudArea, READ_ALOUD_DEFAULTS } from "./area.js";
export {
  bundledClips,
  createLocalEngines,
  languageName,
  NO_MODEL_REASON,
  type EngineVoice,
  type LocalEnginesDeps,
  type SpeakRequest,
  type Speech,
  type SpeechEngines,
  type SystemEngine,
  type VoiceList,
} from "./engines.js";
export { firebotTtsToReadAloud, type FirebotTtsEffect } from "./firebot.js";
export { createReadAloudHandlers } from "./handlers.js";
export { createMacEngine, macVoices } from "./mac.js";
export { spellNumbers, numberWords } from "./numbers.js";
export { createOverlayMuteWatch, type OverlayMuteWatch } from "./obs-mute.js";
export { checkVoiceName, createOwnVoiceStore, OwnVoiceError, type OwnVoice, type OwnVoiceStore } from "./own-voices.js";
export { createPocketEngine, POCKET_FILES, POCKET_OPTIONS, type PocketEngine } from "./pocket.js";
export {
  createReadAloud,
  mapReadAloudSteps,
  nameFromVoiceId,
  NO_VOICES_REASON,
  OVERLAY_AWAY_REASON,
  readAloudSteps,
  readAloudUses,
  SKIP_WORDS,
  type ReadAloud,
  type ReadAloudDeps,
  type ReadAloudOverlay,
  type SayResult,
} from "./read-aloud.js";
export { checkTake, createTakes, frameLevels, TakeNotFoundError, trimSilence, type Takes } from "./takes.js";
export { cleanUp, cutAtWord, expectedSeconds, pieces, prepareSpeech, shortenRepeats, splitNames, type CleanUpOptions } from "./text.js";
export { createWindowsEngine, WINDOWS_VOICES_SCRIPT, windowsVoices } from "./windows.js";
export { decodeWav, encodeWav, fromPcm16, join, level, peakOf, resample, secondsOf, type Audio } from "./wav.js";
