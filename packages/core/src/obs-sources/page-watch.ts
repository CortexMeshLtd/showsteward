/**
 * Notices an overlay page that never loaded, and has OBS load it again, once.
 *
 * A browser source shows ShowSteward's own address. When OBS opens before ShowSteward nothing
 * answers there, so the source keeps the browser's error page, which has none of ShowSteward's
 * code in it and so never tries again: no alert would show that stream. So when OBS is connected,
 * the overlay server is up and no page has said it is ready for PAGE_AWAY_MS, OBS is asked to
 * refresh ShowSteward's sources (ViewSources.refreshPages).
 *
 * Once for each time OBS connects, never in a loop: a page that does not come back after that has
 * another problem, which the "overlay in OBS" health check reports (`away`).
 *
 * When OBS has asked for nothing at all since that refresh, its own browser has stopped: no source of any kind loads,
 * another refresh does nothing, and only closing OBS and opening it again helps (`stalled`; seen on a Mac, OBS 33.0.3).
 *
 * A page connecting or leaving has no event of its own, so the pages are looked at every couple of
 * seconds (a look at a list in memory; OBS is asked nothing).
 */
import type { Obs } from "../obs/index.js";
import { systemSchedule, type Logger, type Schedule } from "../ports/index.js";

/** How long no page may be ready before the sources are refreshed. */
export const PAGE_AWAY_MS = 10_000;
const LOOK_EVERY_MS = 2_000;
/** A refresh OBS refused (it may still be starting) is asked again this often at most. */
const MAX_TRIES = 3;

export interface PageWatchDeps {
  obs: Pick<Obs, "state">;
  /** The overlay server is running. */
  serving: () => boolean;
  /** The overlay's page is connected and ready. */
  pageReady: () => boolean;
  /** Refreshes ShowSteward's sources in OBS. Returns how many: 0 when OBS has none yet. */
  refresh: () => Promise<number>;
  /** How many times OBS has asked the overlay server for anything (OverlayServer.obsAsked). */
  asked: () => number;
  /** Called when `away` or `stalled` changes. */
  onChange?: () => void;
  /** What the log calls the page. Default "overlay". */
  noun?: string;
  logger: Logger;
  schedule?: Schedule;
}

export interface PageWatch {
  start(): void;
  stop(): void;
  /** No page is ready although OBS is connected, the overlay server runs and the refresh has been tried. */
  away(): boolean;
  /** Away, and OBS has asked for nothing since it was told to refresh: OBS's own browser has stopped. */
  stalled(): boolean;
}

export function createPageWatch(deps: PageWatchDeps): PageWatch {
  const log = deps.logger.child("obs-sources");
  const schedule = deps.schedule ?? systemSchedule;
  let cancel: (() => void) | null = null;
  let running = false;
  /** Looks in a row with no page (a count, not times, so the clock being put right changes nothing). */
  let empty = 0;
  let isAway = false;
  let isStalled = false;
  /** What `asked` said just before the refresh; null until OBS has taken one. */
  let askedBefore: number | null = null;
  let refreshed = false;
  let tries = 0;

  function setAway(next: boolean): void {
    const stalled = next && askedBefore !== null && deps.asked() === askedBefore;
    if (isAway === next && isStalled === stalled) return;
    if (stalled && !isStalled) log.warn("OBS has asked for no page since the refresh: its own browser has stopped", { page: deps.noun ?? "overlay" });
    isAway = next;
    isStalled = stalled;
    deps.onChange?.();
  }

  async function refresh(): Promise<void> {
    tries++;
    const before = deps.asked();
    try {
      const count = await deps.refresh();
      // None of ShowSteward's sources is in OBS: one added later loads by itself.
      if (count === 0) return;
      refreshed = true;
      askedBefore = before;
      log.info(`no ${deps.noun ?? "overlay"} page had loaded, so OBS was asked to refresh ShowSteward's sources`, { sources: count });
    } catch (err) {
      log.warn("OBS did not refresh ShowSteward's sources", { error: err });
    }
  }

  function look(): void {
    const connected = deps.obs.state().status === "connected";
    if (!connected) {
      refreshed = false;
      askedBefore = null;
      tries = 0;
    }
    if (!connected || !deps.serving() || deps.pageReady()) {
      empty = 0;
      setAway(false);
      return;
    }
    empty++;
    if (empty * LOOK_EVERY_MS < PAGE_AWAY_MS) return;
    if (refreshed || tries >= MAX_TRIES) return setAway(true);
    empty = 0; // and wait as long again for the page
    void refresh();
  }

  function next(): void {
    cancel = schedule(() => {
      look();
      if (running) next();
    }, LOOK_EVERY_MS);
  }

  return {
    start() {
      if (running) return;
      running = true;
      next();
    },
    stop() {
      running = false;
      cancel?.();
      cancel = null;
    },
    away: () => isAway,
    stalled: () => isStalled,
  };
}
