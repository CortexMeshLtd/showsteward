/**
 * The Plex sign-in, as two entries in the secret store: this copy's client identifier (kept for good,
 * so Plex lists one device however often it is signed in) and the session: the account's token, the
 * device key that renews it (device-key.ts), and the server in use with its own token and addresses.
 * The key is kept in the same entry as the token, so one is never saved without the other, and signing
 * out removes both. Never in settings, never logged; everything read or saved is registered for
 * redaction first.
 */
import { randomUUID } from "node:crypto";
import type { SecretStore } from "../ports/index.js";
import { isRow, numberOf, textOf, type PlexConnection } from "./api.js";
import { readDeviceKey, type DeviceKey } from "./device-key.js";

export interface SessionServer {
  /** The short id used everywhere else. */
  id: string;
  machineId: string;
  token: string;
  connections: PlexConnection[];
}

export interface PlexSession {
  token: string;
  server: SessionServer | null;
  /** The device key plex.tv has, or is about to be given. null: a sign-in of the older kind, made before ShowSteward had one. */
  key: DeviceKey | null;
  /** When `token` came from plex.tv as a short-lived sign-in (ms). null: an older kind of token, not renewed yet. */
  renewedAt: number | null;
}

export interface PlexSecrets {
  clientId(): Promise<string>;
  load(): Promise<PlexSession | null>;
  save(session: PlexSession): Promise<void>;
  remove(): Promise<void>;
}

const CLIENT = "plex.client";
const SESSION = "plex.session";
const KINDS: readonly string[] = ["home", "outside", "relay"];

function parse(text: string): PlexSession | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRow(v) || v.v !== 1 || !textOf(v.token, 5000)) return null;
  const s = v.server;
  const server =
    isRow(s) && textOf(s.id) && textOf(s.machineId) && textOf(s.token, 5000) && Array.isArray(s.connections)
      ? {
          id: textOf(s.id),
          machineId: textOf(s.machineId),
          token: textOf(s.token, 5000),
          connections: s.connections.filter((c): c is PlexConnection => isRow(c) && typeof c.uri === "string" && KINDS.includes(String(c.kind))),
        }
      : null;
  return { token: textOf(v.token, 5000), server, key: readDeviceKey(v.key), renewedAt: numberOf(v.renewedAt) };
}

export function createPlexSecrets(secrets: SecretStore, registerSecret: (value: string) => void): PlexSecrets {
  const register = (session: PlexSession): void => {
    registerSecret(session.token);
    if (session.key) registerSecret(session.key.d);
    if (!session.server) return;
    registerSecret(session.server.token);
    registerSecret(session.server.machineId);
  };
  // One write at a time, in the order asked: a save on its way never lands after the sign-out that followed it.
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const next = last.then(run, run);
    last = next.catch(() => undefined);
    return next;
  };
  return {
    async clientId() {
      const saved = await secrets.get(CLIENT);
      if (saved) {
        registerSecret(saved);
        return saved;
      }
      const made = randomUUID();
      registerSecret(made);
      await secrets.set(CLIENT, made);
      return made;
    },
    load: () =>
      inTurn(async () => {
        const text = await secrets.get(SESSION);
        if (text === null) return null;
        registerSecret(text);
        const session = parse(text);
        if (session) register(session);
        return session;
      }),
    save: (session) =>
      inTurn(async () => {
        register(session);
        const text = JSON.stringify({ v: 1, ...session });
        registerSecret(text);
        await secrets.set(SESSION, text);
      }),
    remove: () => inTurn(() => secrets.delete(SESSION)),
  };
}
