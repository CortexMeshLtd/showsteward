/**
 * Whose media session Windows shows for ShowSteward: the web player's panel, or another page of the app
 * (the Listen player, a sound tried in the Studio). Electron-free; media-watch.ts feeds it.
 *
 * Windows gets one session for the whole window process, under one id, and it changes hands. So a key
 * meant for the site could stop something else. Measured with Electron 45 and Windows' own list:
 * - A page takes the session when it starts playing with nothing of its own playing yet.
 * - It keeps it when it pauses, even while another page plays on.
 * - It loses it when another page starts, or when it closes or loads a new page; the one before has it then.
 * - A page that is muted, or plays only a short sound or a live stream, never takes it.
 */

/** "unsure": another page had it last, but only the panel plays now. Playing, the session is then the panel's. */
export type SessionHolder = "panel" | "unsure" | "other";

/** A page that was never heard this long after it started has no sound, and no session. */
export const HEARD_WITHIN_MS = 2_000;
/** Windows' list is this far behind at most. */
export const SETTLE_MS = 2_000;

interface Page {
  playing: number;
  heard: boolean;
  startedAt: number;
  pausedAt: number;
}

export interface SessionHolders {
  /** An element on a page started, or stopped. `muted`: the whole page is, so it takes no session. */
  started(page: number, muted: boolean): void;
  stopped(page: number): void;
  heard(page: number): void;
  /** The page closed, or shows another document. */
  left(page: number): void;
  /** Whose it is. Looked at again a little later: time alone can settle it. */
  holder(panel: number): SessionHolder;
}

export function createSessionHolders(now: () => number = Date.now): SessionHolders {
  const pages = new Map<number, Page>();
  /** Who took it, the last one last. */
  let order: number[] = [];
  const drop = (id: number): void => void (order = order.filter((p) => p !== id));

  return {
    started(id, muted) {
      const page = pages.get(id) ?? { playing: 0, heard: false, startedAt: 0, pausedAt: 0 };
      pages.set(id, page);
      if (page.playing++ > 0 || muted) return;
      page.startedAt = now();
      page.heard = false;
      drop(id);
      order.push(id);
    },
    stopped(id) {
      const page = pages.get(id);
      if (!page || page.playing === 0) return;
      if (--page.playing === 0) page.pausedAt = now();
    },
    heard(id) {
      const page = pages.get(id);
      if (page) page.heard = true;
    },
    left(id) {
      pages.delete(id);
      drop(id);
    },
    holder(panel) {
      const at = now();
      const others = order.filter((id) => id !== panel).map((id) => ({ id, ...pages.get(id)! }));
      const silent = others.filter((p) => !p.heard && at - p.startedAt >= HEARD_WITHIN_MS);
      for (const p of silent) drop(p.id);
      if (order.at(-1) === panel) return "panel";
      const left = others.filter((p) => !silent.includes(p));
      return order.includes(panel) && left.every((p) => p.playing === 0 && at - p.pausedAt >= SETTLE_MS) ? "unsure" : "other";
    },
  };
}
