/**
 * Rehearsal (D-47): a settings area as it really is, and, while a rehearsal runs, a copy of it that the
 * pretend audience changes too. The copy is what is shown (on the overlay, in rules' words); it is never
 * saved, and it goes when the rehearsal ends. So nothing needs putting back, a crash leaves nothing behind,
 * and what real people did meanwhile (a real follow, a real donation) stays: it was saved, and made to the
 * copy as well, so it showed during the rehearsal too.
 *
 * Whether a change is pretend is the event's own mark (`meta.rehearsal` on the bus), never whether a
 * rehearsal runs as it arrives.
 */
import type { AreaDefinition, Settings } from "../settings/index.js";

/** The rehearsal switch, as a part that keeps something needs it (rehearsal.ts). */
export interface RehearsalSwitchView {
  active: () => boolean;
  subscribe: (listener: (active: boolean) => void) => () => void;
}

export interface PretendCopy<T> {
  /** What is shown: the rehearsal's copy while it has one, else what is saved. */
  shown: () => T;
  /**
   * Makes a change. A real one is saved, and made to the rehearsal's copy as well. A pretend one is made to
   * the copy only, and not at all when no rehearsal runs (it came too late). `make` returns the same value
   * for "no change".
   */
  change: (make: (value: T) => T, pretend: boolean) => Promise<void>;
  /** Told what is shown, after each change to it. */
  subscribe: (listener: (value: T) => void) => () => void;
  /** Tells the listeners again: something shown beside this changed. */
  refresh: () => void;
}

export interface PretendCopyDeps<T> {
  settings: Pick<Settings, "get" | "set" | "subscribe">;
  area: AreaDefinition<T>;
  /** Without it there is never a rehearsal, so a pretend change does nothing. */
  rehearsal?: RehearsalSwitchView;
  /** A listener that threw. */
  onError?: (err: unknown) => void;
}

export function createPretendCopy<T>(deps: PretendCopyDeps<T>): PretendCopy<T> {
  let copy: T | null = null;
  const listeners = new Set<(value: T) => void>();
  const real = (): T => deps.settings.get(deps.area);
  const shown = (): T => copy ?? real();
  const tell = (): void => {
    const value = shown();
    for (const listener of [...listeners]) {
      try {
        listener(value);
      } catch (err) {
        deps.onError?.(err);
      }
    }
  };
  // A rehearsal starting or ending: the copy starts afresh, or goes.
  deps.rehearsal?.subscribe(() => {
    if (copy === null) return;
    copy = null;
    tell();
  });

  return {
    shown,

    change(make, pretend) {
      if (pretend) {
        if (deps.rehearsal?.active() !== true) return Promise.resolve();
        const before = shown();
        const next = make(before);
        if (next !== before) {
          copy = next;
          tell();
        }
        return Promise.resolve();
      }
      const was = copy;
      if (copy !== null) copy = make(copy);
      const before = real();
      const next = make(before);
      if (next === before) {
        if (copy !== was) tell();
        return Promise.resolve();
      }
      // The settings tell every listener, with what is shown.
      return deps.settings.set(deps.area, next);
    },

    subscribe(listener) {
      listeners.add(listener);
      const stop = deps.settings.subscribe(deps.area, () => listener(shown()));
      return () => {
        stop();
        listeners.delete(listener);
      };
    },

    refresh: tell,
  };
}
