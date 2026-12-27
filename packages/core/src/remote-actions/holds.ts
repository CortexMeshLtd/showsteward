/**
 * Held controls ("Hold to lower music"): who is holding what, and when each hold ends. A button let go on
 * a device that has gone never says so, so a hold belongs to one client and ends by itself:
 * - "let-go": the client let it go;
 * - "gone": the client's last feed closed (the phone left the Wi-Fi, the page was closed, the plugin
 *   stopped) or its key was revoked;
 * - "too-long": nobody has renewed it for HOLD_MAX_MS. A client that latches a hold sends `down` again
 *   now and then to keep it.
 *
 * Two clients may hold the same thing; each has its own begin and end. `end` is called exactly once.
 * A control that must be let go in time, or that acts only when it was let go rather than lost, reads
 * why it ended.
 */

/** The longest a hold lasts without being renewed. */
export const HOLD_MAX_MS = 10 * 60_000;

export type HoldEnd = "let-go" | "gone" | "too-long";

export interface Hold {
  begin(): void;
  end(why: HoldEnd): void;
}

export interface Holds {
  /** Starts a hold, or renews this client's own. True when it is new. */
  down(what: string, client: string, hold: Hold): boolean;
  /** The client let it go. False when it was not holding it. */
  up(what: string, client: string): boolean;
  /** The client has gone: everything it holds ends. */
  clientGone(client: string): void;
  /** Whether anyone is holding it. */
  held(what: string): boolean;
}

export interface HoldsDeps {
  maxMs?: number;
  /** Default: setTimeout, unref'd. */
  setTimer?: (fn: () => void, ms: number) => () => void;
}

export function createHolds(deps: HoldsDeps = {}): Holds {
  const maxMs = deps.maxMs ?? HOLD_MAX_MS;
  const setTimer =
    deps.setTimer ??
    ((fn: () => void, ms: number) => {
      const t = setTimeout(fn, ms);
      t.unref?.();
      return () => clearTimeout(t);
    });
  const held = new Map<string, { what: string; client: string; hold: Hold; cancel: () => void }>();
  const keyOf = (what: string, client: string): string => JSON.stringify([what, client]);

  function finish(key: string, why: HoldEnd): boolean {
    const entry = held.get(key);
    if (!entry) return false;
    held.delete(key);
    entry.cancel();
    entry.hold.end(why);
    return true;
  }

  return {
    down(what, client, hold) {
      const key = keyOf(what, client);
      const timer = (): (() => void) => setTimer(() => void finish(key, "too-long"), maxMs);
      const mine = held.get(key);
      if (mine) {
        mine.cancel();
        mine.cancel = timer();
        return false;
      }
      held.set(key, { what, client, hold, cancel: timer() });
      hold.begin();
      return true;
    },
    up: (what, client) => finish(keyOf(what, client), "let-go"),
    clientGone(client) {
      for (const [key, entry] of [...held]) if (entry.client === client) finish(key, "gone");
    },
    held: (what) => [...held.values()].some((entry) => entry.what === what),
  };
}
