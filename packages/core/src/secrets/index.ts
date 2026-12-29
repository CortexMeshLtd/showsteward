/** Secrets: tokens kept in the OS keychain, never in settings files or logs (task 1.4). */
export { createOsKeyringBackend, type KeyringBackend, type KeyringKind } from "./backend.js";
export { watchSecrets, type KeptSecrets } from "./kept.js";
export { createMemoryKeyringBackend, createMemorySecretStore, type MemoryKeyringBackend } from "./memory.js";
export { createSecretStore, SecretStoreError, type OsSecretStore, type SecretAvailability, type SecretErrorCode, type SecretStoreDeps } from "./store.js";
