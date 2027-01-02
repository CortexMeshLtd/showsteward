import { KeptUnsavedError, unsavedWords } from "./errors.js";

/**
 * A change that the disk wouldn't take is in use all the same (decision 108), so whatever follows from it follows, and what
 * there is to say about that comes last: `then` is given the words, or null when it was saved.
 */
export async function useEvenUnsaved<T>(saving: Promise<unknown>, then: (unsaved: string | null) => T | Promise<T>): Promise<T> {
  let unsaved: string | null = null;
  try {
    await saving;
  } catch (err) {
    unsaved = unsavedWords(err);
    if (unsaved === null) throw err;
  }
  return then(unsaved);
}

/** The same for one whose caller is told by the error itself. */
export async function useThenSay<T>(saving: Promise<unknown>, then: () => T | Promise<T>): Promise<T> {
  let failed: KeptUnsavedError | null = null;
  try {
    await saving;
  } catch (err) {
    if (!(err instanceof KeptUnsavedError)) throw err;
    failed = err;
  }
  const done = await then();
  if (failed !== null) throw failed;
  return done;
}
