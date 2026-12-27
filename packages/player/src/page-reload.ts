/**
 * The overlay page reloads itself when the Core serves a newer page build.
 *
 * Why: OBS keeps a browser source's page running for as long as OBS is open. After ShowSteward is
 * updated, the page reconnects to the new Core but goes on running the old page code until someone
 * refreshes it by hand ("Refresh cache of current page"), so new features, and fixes such as test
 * alerts showing, never reach the stream.
 *
 * How: the page build script bakes a build id into the page and writes it beside it
 * (OVERLAY_PAGE_BUILD_FILE); the Core sends that file's id in every hello. When the two differ:
 *   - wait until nothing is on show or queued (no alert or animation playing), checking every
 *     `checkEveryMs`, but no longer than `maxWaitMs` (a lower third held on screen would otherwise
 *     keep the old code running for ever);
 *   - then reload once, to the same address with `build=<server build>` added, which also gets past
 *     any cached copy of the page.
 * No loops: a page whose address already carries `build=<that build>` has reloaded for it once
 * and does not again (if it is still old, something outside the page is wrong, and reloading
 * again would not help). A later, different build reloads once more. Same build, no build from the
 * Core, or no build of its own (a page not made by the build script): nothing happens.
 */
import type { TimerHandle, Timers } from "./ports.js";

export const PAGE_RELOAD = {
  /** How often to look again while something is on show. */
  checkEveryMs: 1000,
  /** The longest the reload waits for the page to be idle. */
  maxWaitMs: 60_000,
} as const;

/** The address parameter a reload adds: the build it reloaded for. */
export const BUILD_PARAM = "build";

/** Where to reload for the Core's build, or null when this address has already reloaded for it. */
export function buildReloadTarget(href: string, serverBuild: string): string | null {
  const url = new URL(href);
  if (url.searchParams.get(BUILD_PARAM) === serverBuild) return null;
  url.searchParams.set(BUILD_PARAM, serverBuild);
  return url.href;
}

export interface PageReloaderDeps {
  /** The build baked into this page, or null when it has none. */
  readonly ownBuild: string | null;
  readonly href: () => string;
  /** Load this address in place of the page (location.replace). */
  readonly reload: (target: string) => void;
  /** Something is on show or waiting (Player.busy). */
  readonly busy: () => boolean;
  readonly timers: Timers;
  readonly checkEveryMs?: number;
  readonly maxWaitMs?: number;
}

export interface PageReloader {
  /** The Core's build, from each hello. */
  serverBuild(build: string | null): void;
  /** Waiting for the page to be idle before reloading. */
  waiting(): boolean;
  stop(): void;
}

export function createPageReloader(deps: PageReloaderDeps): PageReloader {
  const { timers } = deps;
  const checkEveryMs = deps.checkEveryMs ?? PAGE_RELOAD.checkEveryMs;
  const maxWaitMs = deps.maxWaitMs ?? PAGE_RELOAD.maxWaitMs;
  let target: string | null = null;
  let waitingFor: string | null = null;
  let since = 0;
  let timer: TimerHandle | null = null;
  let finished = false;

  const cancel = () => {
    if (timer !== null) timers.clear(timer);
    timer = null;
    target = null;
    waitingFor = null;
  };

  const check = () => {
    timer = null;
    if (finished || target === null) return;
    if (deps.busy() && timers.now() - since < maxWaitMs) {
      timer = timers.set(check, checkEveryMs);
      return;
    }
    const to = target;
    finished = true;
    cancel();
    deps.reload(to);
  };

  return {
    serverBuild(build) {
      if (finished) return;
      if (deps.ownBuild === null || build === null || build === deps.ownBuild) return cancel();
      if (waitingFor === build) return; // already waiting for this one (a reconnect while waiting)
      const to = buildReloadTarget(deps.href(), build);
      cancel();
      if (to === null) return; // reloaded for this build once already: never loop
      target = to;
      waitingFor = build;
      since = timers.now();
      check();
    },
    waiting: () => waitingFor !== null,
    stop() {
      cancel();
      finished = true;
    },
  };
}
