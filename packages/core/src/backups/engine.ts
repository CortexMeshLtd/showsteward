/** The scheduled backups engine (decision 67): the file, the lock, keep-N, the schedule and the folder. */
export {
  BACKUP_MAX_ENTRIES,
  BackupError,
  backupFileName,
  estimateBytes,
  formatBytes,
  noRoomFor,
  openBackup,
  parseBackupFileName,
  parseManifest,
  peekBackup,
  writeBackupFile,
  type BackupErrorCode,
  type BackupManifest,
  type BackupProgress,
  type BackupSource,
  type BackupSourceFile,
  type BackupSourceText,
  type BackupTestHooks,
  type OpenedBackup,
  type OpenProblem,
  type WriteBackupOptions,
  type WrittenBackup,
} from "./format.js";
export {
  createSealer,
  isLockedHead,
  passwordOpens,
  readSealHeader,
  SEAL_PIECE_BYTES,
  SEAL_SCRYPT,
  SealError,
  sealedBytes,
  unsealFile,
  type ScryptCost,
  type SealOptions,
  type SealProblem,
} from "./seal.js";
export { choosePrunes, pruneOwn, sameFolder, sha256File, type PruneResult } from "./prune.js";
export { gapMs, lastDueAt, needsAttention, nextDueAt, owedAtStart } from "./when.js";
export { BACKUP_FOLDER_NAME, backupPlacesFrom, findNewest, folderNote, freeBytes, isNetworkPath, usualPlaces } from "./folder.js";
export type { BackupPlaces } from "./folder.js";
