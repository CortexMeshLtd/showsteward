/**
 * What is typed in an animation's HTML editor and not saved (S-O87), kept by the Core a moment after the last letter, so closing
 * the window, a crash or a power cut loses nothing. Only the newest matters: one on its way is followed by the one after it.
 */
import type { AnimationDraft } from "@showsteward/protocol";

const REST_MS = 600;
/** One that couldn't be kept (a full disk, ShowSteward starting again) is tried again by itself this much later. */
const AGAIN_MS = 5_000;

export interface DraftKeeper {
  /** Null: nothing is unsaved any more. */
  put(draft: AnimationDraft | null): void;
  /** What was put last isn't kept yet. */
  readonly waiting: () => boolean;
  /** Keeps it now. */
  readonly flush: () => Promise<true | string>;
  stop(): void;
}

export function createDraftKeeper(keep: (draft: AnimationDraft | null) => Promise<unknown>, whyNot: (err: unknown) => string): DraftKeeper {
  let next: { readonly draft: AnimationDraft | null } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sending: Promise<true | string> | null = null;
  let stopped = false;

  const send = async (): Promise<true | string> => {
    clearTimeout(timer);
    while (next) {
      const now = next;
      try {
        await keep(now.draft);
      } catch (err) {
        clearTimeout(timer);
        if (!stopped) timer = setTimeout(() => void flush(), AGAIN_MS);
        return whyNot(err);
      }
      if (next === now) next = null;
    }
    return true;
  };
  const flush = (): Promise<true | string> => (sending ??= send().finally(() => (sending = null)));
  return {
    put(draft) {
      next = { draft };
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), REST_MS);
    },
    waiting: () => next !== null,
    flush,
    stop() {
      stopped = true;
      clearTimeout(timer);
      // Left by closing the window or by a page that has gone: it is kept all the same.
      if (next) void flush();
    },
  };
}
