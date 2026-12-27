/**
 * What the page keeps, and where. No cookies and no localStorage:
 * - this tab's sessionStorage: the Twitch access token, the relay's session, and the sign-in's state and nonce while
 *   Twitch has the tab; all gone when the tab closes;
 * - IndexedDB: the device's key pair, made once, its private half a CryptoKey that can't be read out
 *   (`extractable: false`), so only this browser can open the copy and its live frames.
 */
import { newKeyPair, publicKeyOf, type ModKeyPair } from "@showsteward/protocol/modview-crypto";
import { mvPagePendingSchema, mvSessionSchema, type MvPagePending, type MvSession } from "@showsteward/protocol/modview";

const KEYS = { token: "mv.token", session: "mv.session", pending: "mv.pending", fresh: "mv.fresh" } as const;

const read = (key: string): string | null => {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null): void => {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // A browser that keeps nothing (private windows in some): the page signs in again next time.
  }
};

export const token = {
  get: (): string | null => read(KEYS.token),
  set: (value: string | null): void => write(KEYS.token, value),
};

export const session = {
  get(): MvSession | null {
    const text = read(KEYS.session);
    if (text === null) return null;
    try {
      const parsed = mvSessionSchema.safeParse(JSON.parse(text));
      return parsed.success && parsed.data.expiresAt > Date.now() ? parsed.data : null;
    } catch {
      return null;
    }
  },
  set: (value: MvSession | null): void => write(KEYS.session, value === null ? null : JSON.stringify(value)),
};

/** While Twitch has the tab: the state and nonce we sent, and where the mod was going. */
const pendingSchema = mvPagePendingSchema;
export type Pending = MvPagePending;
export const pending = {
  get(): Pending | null {
    const text = read(KEYS.pending);
    if (text === null) return null;
    try {
      const parsed = pendingSchema.safeParse(JSON.parse(text));
      // A sign-in left for more than ten minutes is not the one coming back.
      return parsed.success && Date.now() - parsed.data.at < 10 * 60_000 ? parsed.data : null;
    } catch {
      return null;
    }
  },
  set: (value: Pending | null): void => write(KEYS.pending, value === null ? null : JSON.stringify(value)),
};

/** MV-01's "Welcome" is shown once, after the first sign-in in this browser. */
export const fresh = {
  get: (): boolean => read(KEYS.fresh) === "1",
  set: (value: boolean): void => write(KEYS.fresh, value ? "1" : null),
};

export const forgetAll = (): void => {
  for (const key of Object.values(KEYS)) write(key, null);
};

/** 22 random letters for state and nonce. */
export function randomWord(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "")
    .slice(0, 32);
}

// ---------------------------------------------------------------- the device's key pair, in IndexedDB

const DB = "showsteward-modview";
const STORE = "keys";
const DEVICE = "device";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB would not open."));
  });
}

function inStore<T>(db: IDBDatabase, mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = work(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result as T);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB failed."));
  });
}

/** The device's key pair: the one kept, or a new one (then `made` is true: this browser's first time, MV-01's Welcome). */
export async function deviceKey(): Promise<{ pair: ModKeyPair; made: boolean }> {
  const db = await openDb();
  try {
    const kept = await inStore<{ publicKey?: unknown; privateKey?: unknown } | undefined>(db, "readonly", (store) => store.get(DEVICE));
    if (kept && typeof kept.publicKey === "string" && kept.privateKey instanceof CryptoKey && (await publicKeyOf(kept.publicKey)) !== null) {
      return { pair: { publicKey: kept.publicKey, privateKey: kept.privateKey }, made: false };
    }
    const pair = await newKeyPair(false);
    await inStore(db, "readwrite", (store) => store.put({ publicKey: pair.publicKey, privateKey: pair.privateKey }, DEVICE));
    return { pair, made: true };
  } finally {
    db.close();
  }
}
