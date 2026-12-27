import type * as KeyringLib from "@napi-rs/keyring";

/**
 * The tiny adapter between the secret store and an OS keychain library. Unit tests use the
 * in-memory one (memory.ts); only the integration test loads the real library.
 */
export interface KeyringBackend {
  /** Which store this is, for the UI. */
  readonly kind: KeyringKind;
  get(account: string): Promise<string | null>;
  set(account: string, value: string): Promise<void>;
  /** True if something was deleted, false if there was nothing. */
  delete(account: string): Promise<boolean>;
}

export type KeyringKind = "windows-credential-manager" | "macos-keychain" | "linux-secret-service" | "memory" | "other";

export function keyringKindFor(platform: NodeJS.Platform): KeyringKind {
  if (platform === "win32") return "windows-credential-manager";
  if (platform === "darwin") return "macos-keychain";
  if (platform === "linux") return "linux-secret-service";
  return "other";
}

type KeyringModule = typeof KeyringLib;

/**
 * OS keychain through `@napi-rs/keyring`, loaded on first use (no native code at import time).
 * On Linux the Secret Service store is requested explicitly, so a machine without a keyring
 * fails loudly (see `availability()`) instead of falling back to something weaker.
 */
export function createOsKeyringBackend(service: string, platform: NodeJS.Platform): KeyringBackend {
  let lib: Promise<KeyringModule> | null = null;
  const options = platform === "linux" ? { linux: { store: "secret-service" as const } } : undefined;
  const entry = async (account: string) => {
    lib ??= import("@napi-rs/keyring");
    const { AsyncEntry } = await lib;
    return new AsyncEntry(service, account, options);
  };
  return {
    kind: keyringKindFor(platform),
    get: async (account) => (await entry(account)).getPassword(),
    set: async (account, value) => (await entry(account)).setPassword(value),
    delete: async (account) => (await entry(account)).deletePassword(),
  };
}
