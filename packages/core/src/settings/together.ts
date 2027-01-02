/** Settings areas that only make sense together, changed in one step: a theme and its HTML (decision 76). */
import { KeptUnsavedError, SettingsError } from "./errors.js";
import type { AreaRef, Settings } from "./store.js";

/** One area's part of it. Made with `areaChange`. */
export interface AreaChange {
  /** Changes it in memory at once. `putBack` gives what was there before, where nobody has changed it since. */
  apply(settings: Settings): { readonly saved: Promise<void>; readonly putBack: () => Promise<void> };
}

export const areaChange = <T>(area: AreaRef<T>, next: (now: T) => T): AreaChange => ({
  apply(settings) {
    const before = settings.get(area);
    const saved = settings.set(area, next(before));
    const after = settings.get(area);
    return {
      saved,
      // The very value: one refused straight away was never there.
      putBack: async () => {
        if (after !== before && settings.get(area) === after) await settings.set(area, before);
      },
    };
  },
});

/**
 * All of them or none: when one can't be kept, those that were are put back, and this fails with the first reason. Nothing
 * waits until every one is changed in memory, so what they were worked out from is still so.
 */
export async function setTogether(settings: Settings, changes: readonly AreaChange[]): Promise<void> {
  const made = changes.map((change) => change.apply(settings));
  const failed = (await Promise.allSettled(made.map((m) => m.saved))).find((r) => r.status === "rejected");
  if (!failed) return;
  for (const { putBack } of made) await putBack().catch(() => undefined);
  const why: unknown = failed.reason;
  // Not kept, as others are.
  if (why instanceof KeptUnsavedError) throw new SettingsError("write-failed", `${why.message} Nothing was changed.`, why.details, why);
  throw why;
}
