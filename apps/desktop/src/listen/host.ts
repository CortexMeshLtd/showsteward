/**
 * "Listen in ShowSteward" (S-M13): the streamer hears the music from a hidden page in the window process,
 * so it plays on with every window closed, as the hotkeys do. Electron-free; the window is listen-window.ts.
 *
 * - Follows the Core's `music.listenPlayer`: an address means have it open, null means none. The Core asks
 *   for it only while this way of listening is chosen and music plays, or did a moment ago.
 * - While one is wanted the process stays running with no window open (`holding`).
 * - A page that crashed or would not load is opened again after a moment, a few times; the Core says what
 *   is wrong if it never connects.
 */
import type { MusicListenPlayer } from "@showsteward/protocol";

export interface ListenWindow {
  close(): void;
}

export interface ListenHostDeps {
  core: { subscribe(topic: "music.listenPlayer", listener: (wanted: MusicListenPlayer) => void): () => void };
  /** Opens the hidden page. `onGone`: it crashed or did not load. */
  open: (page: string, onGone: (why: string) => void) => ListenWindow;
  /** Told when the process starts or stops being needed for this. */
  onHolding: (holding: boolean) => void;
  log?: (message: string, error?: unknown) => void;
  setTimer?: (fn: () => void, ms: number) => () => void;
}

export interface ListenHost {
  holding(): boolean;
  /** Resolves once the Core has said whether one is wanted. */
  ready(): Promise<void>;
  stop(): void;
}

const REOPEN_MS = 1_000;
const MAX_REOPENS = 5;

export function startListenHost(deps: ListenHostDeps): ListenHost {
  const setTimer =
    deps.setTimer ??
    ((fn: () => void, ms: number) => {
      const t = setTimeout(fn, ms);
      return () => clearTimeout(t);
    });
  let page: string | null = null;
  let win: ListenWindow | null = null;
  let reopens = 0;
  let cancel: (() => void) | null = null;
  let stopped = false;
  let markReady: () => void = () => undefined;
  const readyPromise = new Promise<void>((resolve) => (markReady = resolve));

  function close(): void {
    cancel?.();
    cancel = null;
    win?.close();
    win = null;
  }

  function open(address: string): void {
    const mine = deps.open(address, (why) => {
      if (win !== mine || stopped) return;
      deps.log?.(`The Listen player stopped: ${why}`);
      close();
      if (reopens >= MAX_REOPENS) return;
      reopens++;
      cancel = setTimer(() => {
        cancel = null;
        if (page !== null && !stopped) open(page);
      }, REOPEN_MS);
    });
    win = mine;
  }

  const unsubscribe = deps.core.subscribe("music.listenPlayer", (wanted) => {
    if (stopped) return;
    if (wanted.page !== page) {
      const was = page !== null;
      page = wanted.page;
      reopens = 0;
      close();
      if (page !== null) open(page);
      if (was !== (page !== null)) deps.onHolding(page !== null);
    }
    markReady();
  });

  return {
    holding: () => page !== null,
    ready: () => readyPromise,
    stop() {
      stopped = true;
      unsubscribe();
      page = null;
      close();
    },
  };
}
