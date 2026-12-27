/**
 * The small ports the player runs on. The browser versions are in browser.ts; tests pass fakes,
 * so nothing here needs a real browser.
 */

/** Whatever the platform's setTimeout returns (a number in browsers). */
export type TimerHandle = number | object;

/** Wall clock and one-shot timers. `now()` is milliseconds since the Unix epoch. */
export interface Timers {
  now(): number;
  /**
   * Milliseconds on a clock that only goes forward at the true rate, from any start: for timing
   * how long something has played. The wall clock jumps when the PC corrects it. Default: `now()`.
   */
  steady?(): number;
  set(run: () => void, ms: number): TimerHandle;
  clear(handle: TimerHandle): void;
}

/** requestAnimationFrame and cancelAnimationFrame. */
export interface FrameSource {
  request(onFrame: (time: number) => void): number;
  cancel(handle: number): void;
}

/** One WebSocket connection, as the feed client sees it. */
export interface FeedSocket {
  send(text: string): void;
  close(code?: number, reason?: string): void;
}

export interface FeedSocketHandlers {
  open(): void;
  /** A text frame as a string; anything else (binary) as some other value. */
  message(data: unknown): void;
  /** Called once, whether the socket closed cleanly, failed to connect or errored. */
  close(code: number, reason: string): void;
}

export type OpenSocket = (url: string, handlers: FeedSocketHandlers) => FeedSocket;

/** Whether the page is being shown (browser tab visible, OBS source active). */
export interface Visibility {
  visible(): boolean;
  subscribe(onChange: () => void): () => void;
}
