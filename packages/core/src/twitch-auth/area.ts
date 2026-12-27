/**
 * The `twitch` settings area: facts about each signed-in account that are not secret, so the UI
 * can say who is signed in before Twitch answers. Tokens are never here; they live in the secret
 * store (see store.ts), and the settings credential guard would refuse them anyway.
 */
import { TWITCH_SLOTS, type TwitchSlot } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

export interface TwitchAccountFacts {
  userId: string;
  login: string;
  displayName: string;
  /** What Twitch last said this session may do. */
  scopes: string[];
  /** When Twitch last confirmed the session, milliseconds since the Unix epoch. */
  validatedAt: number | null;
  /** Set when the session ended on Twitch's side: plain words for the streamer. The tokens are gone. */
  lapsed: string | null;
  /** When the account was signed in on this computer (S-03). Twitch does not say; null for sign-ins saved before this was kept. */
  signedInAt?: number | null;
  /** Get Users' broadcaster_type: "affiliate", "partner" or "" (neither). null when not known. */
  broadcasterType?: BroadcasterType | null;
}

export type BroadcasterType = "affiliate" | "partner" | "";
const BROADCASTER_TYPES: readonly string[] = ["affiliate", "partner", ""];

/** Grouped under `accounts` so later Twitch settings can sit beside it without a migration. */
export interface TwitchSettings {
  accounts: Record<TwitchSlot, TwitchAccountFacts | null>;
}

const text = (value: unknown, name: string, max: number): string => {
  if (typeof value !== "string" || value.length > max) throw new Error(`${name} must be text up to ${max} characters`);
  return value;
};

function parseFacts(data: unknown, slot: string): TwitchAccountFacts | null {
  if (data === null || data === undefined) return null;
  if (typeof data !== "object" || Array.isArray(data)) throw new Error(`${slot} must be an object or null`);
  const d = data as Record<string, unknown>;
  const scopes = d.scopes ?? [];
  if (!Array.isArray(scopes) || scopes.length > 200 || !scopes.every((s) => typeof s === "string" && s.length <= 100))
    throw new Error(`${slot}.scopes must be a list of scope names`);
  const validatedAt = d.validatedAt ?? null;
  if (validatedAt !== null && (!Number.isInteger(validatedAt) || (validatedAt as number) < 0)) throw new Error(`${slot}.validatedAt must be a time or null`);
  const lapsed = d.lapsed ?? null;
  const signedInAt = d.signedInAt ?? null;
  if (signedInAt !== null && (!Number.isInteger(signedInAt) || (signedInAt as number) < 0)) throw new Error(`${slot}.signedInAt must be a time or null`);
  const broadcasterType = d.broadcasterType ?? null;
  if (broadcasterType !== null && (typeof broadcasterType !== "string" || !BROADCASTER_TYPES.includes(broadcasterType)))
    throw new Error(`${slot}.broadcasterType must be "affiliate", "partner", "" or null`);
  return {
    signedInAt: signedInAt as number | null,
    broadcasterType: broadcasterType as BroadcasterType | null,
    userId: text(d.userId, `${slot}.userId`, 64),
    login: text(d.login, `${slot}.login`, 64),
    displayName: text(d.displayName ?? d.login, `${slot}.displayName`, 64),
    scopes: scopes as string[],
    validatedAt: validatedAt as number | null,
    lapsed: lapsed === null ? null : text(lapsed, `${slot}.lapsed`, 500),
  };
}

export const twitchArea = defineArea<TwitchSettings>({
  name: "twitch",
  version: 1,
  defaults: { accounts: { broadcaster: null, bot: null } },
  parse(data) {
    if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("twitch settings must be an object");
    const accounts = (data as { accounts?: unknown }).accounts ?? {};
    if (typeof accounts !== "object" || accounts === null || Array.isArray(accounts)) throw new Error("accounts must be an object");
    const out = {} as TwitchSettings["accounts"];
    for (const slot of TWITCH_SLOTS) out[slot] = parseFacts((accounts as Record<string, unknown>)[slot], `accounts.${slot}`);
    return { accounts: out };
  },
});
