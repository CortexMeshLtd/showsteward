/**
 * Rehearsal (D-47; decision record 58): the show practised with a pretend audience. While it runs, nothing leaves
 * the PC for Twitch or Discord, and what it counts is kept apart and thrown away at the end.
 *
 * Every part of decision record 58 asks `active()` before it sends, posts or keeps anything. Events the pretend
 * audience makes are published with `rehearsal: true` (engine/bus.ts PublishOptions) once rehearsal is built.
 */
export interface Rehearsal {
  /** True while a rehearsal runs. */
  active(): boolean;
  /** Told when a rehearsal starts or ends. */
  subscribe(listener: (active: boolean) => void): () => void;
  /**
   * A part that would have sent something while rehearsing lists it here instead, in words a streamer
   * reads: "A Discord post: you went live". Ignored when no rehearsal runs.
   */
  notSent(what: string): void;
}

/** The switch itself: the rehearsal runner (run.ts) turns it on and off and hears what was not sent. */
export interface RehearsalSwitch extends Rehearsal {
  set(on: boolean): void;
  /** Told of each thing not sent, while one runs. */
  onNotSent(listener: (what: string) => void): () => void;
}

/**
 * The switch every part asks. Made early in the Core, before the parts that ask it; the runner, made
 * once the running order and the alert queue are there, works it.
 */
export function createRehearsal(onError: (err: unknown) => void = () => undefined): RehearsalSwitch {
  let on = false;
  const listeners = new Set<(active: boolean) => void>();
  const notSentListeners = new Set<(what: string) => void>();
  const tell = <T>(set: Set<(value: T) => void>, value: T): void => {
    for (const listener of [...set]) {
      try {
        listener(value);
      } catch (err) {
        onError(err);
      }
    }
  };
  return {
    active: () => on,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    notSent(what) {
      if (on) tell(notSentListeners, what);
    },
    set(next) {
      if (next === on) return;
      on = next;
      tell(listeners, on);
    },
    onNotSent(listener) {
      notSentListeners.add(listener);
      return () => void notSentListeners.delete(listener);
    },
  };
}
