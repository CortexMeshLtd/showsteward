import { randomBytes } from "node:crypto";
import type { Logger, SecretStore } from "../ports/index.js";
import { createOsKeyringBackend, type KeyringBackend, type KeyringKind } from "./backend.js";

export interface SecretStoreDeps {
  /** Keychain service name: "ShowSteward" in production, "showsteward-dev-test" in tests. */
  service: string;
  logger: Logger;
  /** Defaults to `process.platform`. */
  platform?: NodeJS.Platform;
  /** Defaults to the OS keychain. Unit tests pass `createMemoryKeyringBackend()`. */
  backend?: KeyringBackend;
}

export type SecretErrorCode =
  | "unavailable" // no keychain, or it is locked / access was refused
  | "too-large" // the value exceeds what the keychain accepts even in chunks
  | "ambiguous" // another program wrote several matching entries
  | "invalid-name"
  | "invalid-value"
  | "corrupt" // a chunked value is missing parts
  | "failed"; // anything else from the OS

/** The only error this module throws. Its message and detail never contain the secret value. */
export class SecretStoreError extends Error {
  readonly code: SecretErrorCode;
  readonly operation: "get" | "set" | "delete";
  readonly secretName: string;
  /** The OS/library message with the value redacted, for diagnostics. */
  readonly detail: string;

  constructor(code: SecretErrorCode, operation: "get" | "set" | "delete", secretName: string, detail = "") {
    super(`Could not ${operation} secret "${secretName}": ${code}`);
    this.name = "SecretStoreError";
    this.code = code;
    this.operation = operation;
    this.secretName = secretName;
    this.detail = detail;
  }
}

export type SecretAvailability =
  { available: true; backend: KeyringKind } | { available: false; backend: KeyringKind; reason: SecretErrorCode; detail: string };

export interface OsSecretStore extends SecretStore {
  /**
   * Whether the keychain works right now (a read-only probe, not cached, so an unlocked keyring
   * is picked up). The UI warns when it is false: secrets are then not stored at all, never in plain text.
   */
  availability(): Promise<SecretAvailability>;
}

/** Names like "twitch.refreshToken". `#` is reserved for chunk entries. */
const NAME = /^[A-Za-z0-9._:-]{1,128}$/;

/**
 * Windows Credential Manager refuses values over 1280 UTF-16 characters (measured: 1280 ok,
 * 1281 fails with TooLong). Longer values (JWTs, private keys) are split across entries
 * `<name>#<gen>.<i>` and the main entry holds a header. A new generation is written before the
 * header moves to it, so a crash mid-write leaves the old value readable.
 */
const MAX_INLINE = 1000;
const MAX_CHUNKS = 64;
const HEADER = /^showsteward:chunked:v1:([0-9a-f]{8}):(\d{1,3})$/;
const PROBE_ACCOUNT = "showsteward.probe";

const chunkAccount = (name: string, gen: string, i: number): string => `${name}#${gen}.${i}`;

function split(value: string, size: number): string[] {
  const parts: string[] = [];
  for (let i = 0; i < value.length;) {
    let end = Math.min(i + size, value.length);
    const last = value.charCodeAt(end - 1);
    if (end < value.length && last >= 0xd800 && last <= 0xdbff) end--; // keep surrogate pairs together
    parts.push(value.slice(i, end));
    i = end;
  }
  return parts;
}

const prop = (e: unknown, key: "code" | "message"): string => {
  const v = (e as Record<string, unknown> | null)?.[key];
  return typeof v === "string" ? v : "";
};

function classify(e: unknown): SecretErrorCode {
  const code = prop(e, "code");
  const message = prop(e, "message");
  if (code === "NoStorageAccess" || /no storage access|couldn't access|locked|org\.freedesktop|dbus/i.test(message)) return "unavailable";
  if (code === "TooLong" || /longer than/i.test(message)) return "too-large";
  if (code === "Ambiguous" || /ambiguous|matched by/i.test(message)) return "ambiguous";
  if (code === "BadEncoding") return "corrupt";
  if (code === "Invalid") return "invalid-name";
  return "failed";
}

function redact(e: unknown, secrets: readonly string[]): string {
  let text = prop(e, "message") || "unknown error";
  for (const s of secrets) if (s.length > 0) text = text.split(s).join("[redacted]");
  return text.slice(0, 300);
}

export function createSecretStore(deps: SecretStoreDeps): OsSecretStore {
  const platform = deps.platform ?? process.platform;
  const backend = deps.backend ?? createOsKeyringBackend(deps.service, platform);
  const log = deps.logger.child("secrets");

  /** Runs one backend call; anything it throws becomes a SecretStoreError without the value in it. */
  async function call<T>(op: "get" | "set" | "delete", name: string, run: () => Promise<T>, secrets: readonly string[] = []): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if (e instanceof SecretStoreError) throw e;
      const code = classify(e);
      log.warn("secret store operation failed", { operation: op, name, code });
      throw new SecretStoreError(code, op, name, redact(e, secrets));
    }
  }

  const checkName = (op: "get" | "set" | "delete", name: string): void => {
    if (!NAME.test(name)) throw new SecretStoreError("invalid-name", op, String(name).slice(0, 64));
  };

  const readHeader = (head: string | null): { gen: string; count: number } | null => {
    const m = head === null ? null : HEADER.exec(head);
    return m ? { gen: m[1]!, count: Number(m[2]) } : null;
  };

  const deleteChunks = async (name: string, chunks: { gen: string; count: number }): Promise<void> => {
    for (let i = 0; i < chunks.count; i++) {
      try {
        await backend.delete(chunkAccount(name, chunks.gen, i));
      } catch {
        log.warn("could not delete an old secret chunk", { name });
      }
    }
  };

  return {
    async get(name) {
      checkName("get", name);
      return call("get", name, async () => {
        const head = await backend.get(name);
        const chunks = readHeader(head);
        if (!chunks) return head;
        const parts: string[] = [];
        for (let i = 0; i < chunks.count; i++) {
          const part = await backend.get(chunkAccount(name, chunks.gen, i));
          if (part === null) throw new SecretStoreError("corrupt", "get", name, "a chunk is missing");
          parts.push(part);
        }
        return parts.join("");
      });
    },

    async set(name, value) {
      checkName("set", name);
      if (typeof value !== "string") throw new SecretStoreError("invalid-value", "set", name, "not a string");
      const parts = split(value, MAX_INLINE);
      if (parts.length > MAX_CHUNKS) throw new SecretStoreError("too-large", "set", name, `over ${MAX_INLINE * MAX_CHUNKS} characters`);
      await call(
        "set",
        name,
        async () => {
          const previous = readHeader(await backend.get(name));
          if (parts.length <= 1) {
            await backend.set(name, value);
          } else {
            const gen = randomBytes(4).toString("hex");
            for (const [i, part] of parts.entries()) await backend.set(chunkAccount(name, gen, i), part);
            await backend.set(name, `showsteward:chunked:v1:${gen}:${parts.length}`);
          }
          if (previous) await deleteChunks(name, previous);
        },
        [value, ...parts],
      );
      log.debug("secret stored", { name });
    },

    async delete(name) {
      checkName("delete", name);
      await call("delete", name, async () => {
        const chunks = readHeader(await backend.get(name));
        if (chunks) await deleteChunks(name, chunks);
        await backend.delete(name);
      });
      log.debug("secret deleted", { name });
    },

    async availability() {
      try {
        await backend.get(PROBE_ACCOUNT);
        return { available: true, backend: backend.kind };
      } catch (e) {
        const reason = classify(e);
        log.warn("keychain unavailable", { backend: backend.kind, reason });
        return { available: false, backend: backend.kind, reason, detail: redact(e, []) };
      }
    },
  };
}
