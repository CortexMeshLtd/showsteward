/**
 * The toast rules from the Notifications mock-up (X-08), with no DOM:
 *   done     confirms something you did; goes after 3 s
 *   info     something happened; goes after 6 s
 *   warning  needs a look soon; stays 10 s
 *   problem  stays until acted on or dismissed
 *   Newest at the bottom, three at most; older ones fold into "N more" (problems fold last).
 *   Timers stop while the pointer is over the toasts.
 * Timers are injected, so tests drive them with a fake clock.
 */
import type { IconName } from "../icons/icons.js";

export type ToastKind = "done" | "info" | "warning" | "problem";

export const TOAST_LIFETIME_MS: Readonly<Record<ToastKind, number | null>> = {
  done: 3_000,
  info: 6_000,
  warning: 10_000,
  problem: null,
};

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastInput {
  kind: ToastKind;
  /** Shown and heard as given: a British word of ShowSteward's own is spelt by the caller (spelling.ts's spelt). */
  title: string;
  text?: string;
  /** In place of the kind's own. */
  icon?: IconName;
  action?: ToastAction;
  /** How long it stays when not the kind's usual time: an Undo that the screen promises for 10 s. Not for problems. */
  lifetimeMs?: number;
  /** Once it has gone: closed, timed out or its action pressed. */
  onClose?: () => void;
}

export interface Toast extends ToastInput {
  id: number;
}

export interface ToastState {
  /** Oldest first; the view shows them top to bottom. */
  visible: readonly Toast[];
  /** How many older toasts are folded away. */
  folded: number;
  expanded: boolean;
}

export interface Timers {
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
  now(): number;
}

export interface ToastQueueOptions {
  onChange: (state: ToastState) => void;
  maxVisible?: number;
  timers?: Timers;
  /**
   * How long a problem stays: by default until it is acted on or put away. A window where every corner is a control
   * in use (the dashboard, AUD-2) gives it a time, so it never sits over a panel for the rest of a stream.
   */
  problemLifetimeMs?: number | null;
}

export interface ToastQueue {
  push(input: ToastInput): number;
  dismiss(id: number): void;
  /** Stops every timer (pointer over the toasts). */
  pause(): void;
  resume(): void;
  /** Shows the folded ones too, until the next change that leaves three or fewer. */
  expand(): void;
  state(): ToastState;
}

const realTimers: Timers = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
};

interface Entry {
  toast: Toast;
  /** Time left when paused, or until `deadline` when running; null for problems. */
  remaining: number | null;
  deadline: number;
  handle: unknown;
}

export function createToastQueue(options: ToastQueueOptions): ToastQueue {
  const timers = options.timers ?? realTimers;
  const maxVisible = options.maxVisible ?? 3;
  const entries: Entry[] = [];
  let nextId = 1;
  let paused = false;
  let expanded = false;

  const start = (entry: Entry): void => {
    if (entry.remaining === null) return;
    entry.deadline = timers.now() + entry.remaining;
    entry.handle = timers.set(() => remove(entry.toast.id), entry.remaining);
  };
  const stop = (entry: Entry): void => {
    if (entry.remaining === null || entry.handle === undefined) return;
    timers.clear(entry.handle);
    entry.handle = undefined;
    entry.remaining = Math.max(0, entry.deadline - timers.now());
  };

  const state = (): ToastState => {
    const all = entries.map((e) => e.toast);
    if (expanded || all.length <= maxVisible) return { visible: all, folded: 0, expanded: expanded && all.length > maxVisible };
    // Fold the oldest non-problems first, so a problem stays in view while it can.
    const fold = new Set<Toast>();
    for (const t of all) if (fold.size < all.length - maxVisible && t.kind !== "problem") fold.add(t);
    for (const t of all) if (fold.size < all.length - maxVisible) fold.add(t);
    return { visible: all.filter((t) => !fold.has(t)), folded: fold.size, expanded: false };
  };
  const changed = (): void => {
    if (entries.length <= maxVisible) expanded = false;
    options.onChange(state());
  };

  function remove(id: number): void {
    const index = entries.findIndex((e) => e.toast.id === id);
    if (index < 0) return;
    const [entry] = entries.splice(index, 1);
    if (entry && entry.handle !== undefined) timers.clear(entry.handle);
    changed();
    entry?.toast.onClose?.();
  }

  return {
    push(input) {
      const toast: Toast = { ...input, id: nextId++ };
      const entry: Entry = {
        toast,
        remaining: input.kind === "problem" ? (options.problemLifetimeMs ?? null) : (input.lifetimeMs ?? TOAST_LIFETIME_MS[input.kind]),
        deadline: 0,
        handle: undefined,
      };
      entries.push(entry);
      if (!paused) start(entry);
      changed();
      return toast.id;
    },
    dismiss: remove,
    pause() {
      if (paused) return;
      paused = true;
      entries.forEach(stop);
    },
    resume() {
      if (!paused) return;
      paused = false;
      entries.forEach(start);
    },
    expand() {
      expanded = true;
      changed();
    },
    state,
  };
}
