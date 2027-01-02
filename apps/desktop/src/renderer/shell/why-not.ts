import { keptIn } from "@showsteward/protocol";
import type { ToastInput } from "@showsteward/ui";

/**
 * Why a request came to nothing: the Core's own words for a change that is in use and couldn't be saved (decision 108), else
 * `noAnswer`, as a request that fails without saying why got none.
 */
export const whyNot = (err: unknown, noAnswer: string): string => (keptUnsaved(err) ? err.message : noAnswer);

/** The change is in use though it couldn't be saved, so what a page showed at once stays shown. */
export const keptUnsaved = (err: unknown): err is Error => err instanceof Error && keptIn(err.message) !== null;

/** The windows' toasts: those words, whichever page passes them on, in place of a title that says nothing changed. */
export function keptToast(input: ToastInput): ToastInput {
  const kept = keptIn(input.text) ?? keptIn(input.title);
  return kept ? { ...input, kind: "problem", ...kept } : input;
}
