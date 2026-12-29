/**
 * Whether the PC keeps what ShowSteward gives it to keep: sign-ins and keys go in the system's own store and nowhere else,
 * so while that can't be used they last only until ShowSteward closes. Diagnostics and Home say so ("kept sign-ins").
 *
 * It goes by what the store does: asked once as the Core starts, then every read and write tells. While it can't be used it
 * is asked again now and then, as a locked one may have been unlocked.
 */
import type { HealthStatus } from "../diagnostics/index.js";
import type { SecretStore } from "../ports/index.js";
import { SecretStoreError, type OsSecretStore } from "./store.js";

const AGAIN_MS = 60_000;

const WHERE: Partial<Record<NodeJS.Platform, string>> = { win32: "Windows Credential Manager", darwin: "Your Mac's keychain", linux: "Your keyring" };

export interface KeptSecrets {
  /** The same store, watched. */
  readonly store: SecretStore;
  /** Asks the store whether it works. Never throws. */
  check(): Promise<void>;
  health(): HealthStatus;
}

export function watchSecrets(inner: SecretStore, deps: { now: () => number; platform?: NodeJS.Platform }): KeptSecrets {
  let works = true;
  let askedAt = -Infinity;
  /** Only the store itself being out of reach counts: a value it won't take says nothing about the others. */
  const watched = async <T>(work: Promise<T>): Promise<T> => {
    try {
      const got = await work;
      works = true;
      return got;
    } catch (err) {
      if (err instanceof SecretStoreError && err.code === "unavailable") works = false;
      throw err;
    }
  };
  const check = async (): Promise<void> => {
    askedAt = deps.now();
    if ("availability" in inner) works = (await (inner as OsSecretStore).availability()).available;
  };
  return {
    store: {
      get: (name) => watched(inner.get(name)),
      set: (name, value) => watched(inner.set(name, value)),
      delete: (name) => watched(inner.delete(name)),
    },
    check,
    health() {
      if (works) return { state: "ok", reason: "Your sign-ins and keys are kept on this PC" };
      if (deps.now() - askedAt >= AGAIN_MS) void check();
      const where = WHERE[deps.platform ?? process.platform] ?? "The system's store for passwords";
      return {
        state: "degraded",
        reason: `${where} can't be used, so your sign-ins won't be kept: you sign in again each time ShowSteward starts. They are never written anywhere else.`,
      };
    },
  };
}
