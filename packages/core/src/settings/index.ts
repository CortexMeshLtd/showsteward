/** Settings: versioned JSON documents per area, migrations, atomic writes, rolling backups, profile export and import (task 1.3). */
export { defineArea, encodeDocument, interpret, type AreaDefinition, type Migration, type SettingsDocument } from "./area.js";
export { CHANNEL_ID, MAX_CHANNELS_ASIDE, parseChannelHeld, switchChannel, whoseBook, type ChannelHeld } from "./channel-books.js";
export { KeptUnsavedError, SettingsError, unsavedWords, type SettingsErrorCode } from "./errors.js";
export { createMemoryFileSystem, createNodeFileSystem, type MemoryFileSystem, type SettingsFileSystem } from "./fs.js";
export { findCredentialKeys } from "./guard.js";
export { partsName } from "./parts.js";
export { useEvenUnsaved, useThenSay } from "./kept.js";
export { createJournal, type Journal, type JournalDeps } from "./journal.js";
export { createKeptFile, type KeptFile } from "./kept-file.js";
export { PROFILE_EXTENSION, PROFILE_FORMAT, PROFILE_FORMAT_VERSION, type ProfileDocument } from "./profile.js";
export { KEEP_DAYS, KEEP_RECENT, parseBackupName, type BackupInfo } from "./backups.js";
export { areaChange, setTogether, type AreaChange } from "./together.js";
export { READ_RETRY_MS, retryWait, SAVE_RETRY_MS } from "./store.js";
export { createSettings, type AreaRef, type AreaStatus, type ImportResult, type ProfileInspection, type Settings, type SettingsDeps } from "./store.js";
