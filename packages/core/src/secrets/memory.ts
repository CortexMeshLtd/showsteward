import { silentLogger } from "../ports/index.js";
import type { KeyringBackend } from "./backend.js";
import { createSecretStore, type OsSecretStore } from "./store.js";

export interface MemoryKeyringBackend extends KeyringBackend {
  /** Raw entries by account, so tests can inspect or damage them. */
  readonly entries: Map<string, string>;
  /** Make every call throw this until set back to null. */
  failWith: Error | null;
}

/**
 * An in-memory keychain. Like Windows Credential Manager it refuses values over
 * `maxLength` UTF-16 characters (1280 by default) with a `TooLong` error.
 */
export function createMemoryKeyringBackend(maxLength = 1280): MemoryKeyringBackend {
  const entries = new Map<string, string>();
  const backend: MemoryKeyringBackend = {
    kind: "memory",
    entries,
    failWith: null,
    get(account) {
      if (backend.failWith) return Promise.reject(backend.failWith);
      return Promise.resolve(entries.get(account) ?? null);
    },
    set(account, value) {
      if (backend.failWith) return Promise.reject(backend.failWith);
      if (value.length > maxLength) {
        return Promise.reject(Object.assign(new Error(`Value is longer than the platform limit of ${maxLength * 2} chars`), { code: "TooLong" }));
      }
      entries.set(account, value);
      return Promise.resolve();
    },
    delete(account) {
      if (backend.failWith) return Promise.reject(backend.failWith);
      return Promise.resolve(entries.delete(account));
    },
  };
  return backend;
}

/** A SecretStore that lives in memory, for other modules' tests. */
export function createMemorySecretStore(): OsSecretStore {
  return createSecretStore({ service: "memory", logger: silentLogger, backend: createMemoryKeyringBackend() });
}
