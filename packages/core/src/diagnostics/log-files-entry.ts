/**
 * Entry point for the window process: `@showsteward/core/log-files`. The Core's redaction and its
 * rotating log files, without the rest of diagnostics (or settings and the keychain), so the window
 * process writes its own errors with the same rules (apps/desktop/src/window/faults.ts).
 */
export { createRedactor, type Redactor } from "./redact.js";
export { createFileLogStorage, WINDOW_LOG_FILES, type FileLogStorageOptions, type LogStorage } from "./storage.js";
