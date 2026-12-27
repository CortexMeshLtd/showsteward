/**
 * The page key (PAGE_KEY_PARAM in the protocol): what tells a page ShowSteward gave the address of from any other program on this PC.
 * Kept in the secret store, so a source in OBS and an address pasted elsewhere go on working after a restart.
 *
 * One key for one port. When the overlay server gets another port, something else had the old one, and OBS has asked that for the page
 * with the key in the address: so the new port has a new key. Every address has changed by then anyway.
 */
import { randomBytes } from "node:crypto";
import { PAGE_KEY } from "@showsteward/protocol";
import type { Logger, SecretStore } from "../ports/index.js";

export const PAGE_KEY_SECRET = "overlay.pageKey";

export interface PageKeyDeps {
  readonly secrets: Pick<SecretStore, "get" | "set">;
  /** So the log and a support bundle never hold it. */
  readonly registerSecret: (value: string) => void;
  readonly logger: Logger;
}

interface Kept {
  readonly port: number;
  readonly key: string;
}

function parse(raw: string | null): Kept | null {
  if (raw === null) return null;
  try {
    const { port, key } = JSON.parse(raw) as { port?: unknown; key?: unknown };
    return typeof port === "number" && typeof key === "string" && PAGE_KEY.test(key) ? { port, key } : null;
  } catch {
    return null;
  }
}

/** Reads the kept key. What it returns gives the key for a port, made now if there is none. Never throws: without the store, the key lasts this run. */
export async function createPageKey(deps: PageKeyDeps): Promise<(port: number) => string> {
  let kept: Kept | null = null;
  let store = true;
  try {
    kept = parse(await deps.secrets.get(PAGE_KEY_SECRET));
  } catch (err) {
    store = false; // what it holds may still be right: not written over
    deps.logger.warn("The overlay's page key could not be read, so this run has one of its own", { error: err });
  }
  if (kept) deps.registerSecret(kept.key);
  return (port) => {
    if (kept?.port === port) return kept.key;
    const key = randomBytes(32).toString("base64url");
    deps.registerSecret(key);
    kept = { port, key };
    if (store)
      deps.secrets
        .set(PAGE_KEY_SECRET, JSON.stringify(kept))
        .catch((err: unknown) => deps.logger.warn("The overlay's page key could not be kept, so the next start has a new one", { error: err }));
    return key;
  };
}
