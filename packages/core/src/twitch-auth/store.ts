/**
 * Each slot's tokens, as one secret-store entry (so a rotated refresh token and its access token
 * are always saved together). Never in settings, never logged. Everything loaded or saved is
 * registered for redaction first.
 */
import type { TwitchSlot } from "@showsteward/protocol";
import type { SecretStore } from "../ports/index.js";

export interface StoredSession {
  /** The client ID the tokens were issued to. Tokens from another ID cannot be refreshed with ours. */
  clientId: string;
  accessToken: string;
  refreshToken: string;
  /** When the access token runs out, milliseconds since the Unix epoch; null when Twitch did not say. */
  expiresAt: number | null;
  scopes: string[];
}

export const secretName = (slot: TwitchSlot): string => `twitch.${slot}.session`;

export interface SessionStore {
  load(slot: TwitchSlot): Promise<StoredSession | null>;
  save(slot: TwitchSlot, session: StoredSession): Promise<void>;
  remove(slot: TwitchSlot): Promise<void>;
}

function parse(text: string): StoredSession | null {
  try {
    const v = JSON.parse(text) as Record<string, unknown>;
    if (v.v !== 1 || typeof v.accessToken !== "string" || typeof v.refreshToken !== "string" || typeof v.clientId !== "string") return null;
    const expiresAt = typeof v.expiresAt === "number" ? v.expiresAt : null;
    const scopes = Array.isArray(v.scopes) ? v.scopes.filter((s): s is string => typeof s === "string") : [];
    return { clientId: v.clientId, accessToken: v.accessToken, refreshToken: v.refreshToken, expiresAt, scopes };
  } catch {
    return null;
  }
}

export function createSessionStore(secrets: SecretStore, registerSecret: (value: string) => void): SessionStore {
  return {
    async load(slot) {
      const text = await secrets.get(secretName(slot));
      if (text === null) return null;
      registerSecret(text);
      const session = parse(text);
      if (session) {
        registerSecret(session.accessToken);
        registerSecret(session.refreshToken);
      }
      return session;
    },
    async save(slot, session) {
      registerSecret(session.accessToken);
      registerSecret(session.refreshToken);
      const text = JSON.stringify({ v: 1, ...session });
      registerSecret(text);
      await secrets.set(secretName(slot), text);
    },
    async remove(slot) {
      await secrets.delete(secretName(slot));
    },
  };
}
