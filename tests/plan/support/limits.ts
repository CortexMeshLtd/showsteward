/** The two uses of a real timer the suite has, in one place: giving up, and looking again at what can't tell us it has changed. */

/** Kept from before a scenario puts a time of its own in their place (tests/features): a program's age and a limit are real. */
export const realNow = Date.now.bind(Date);
const realLimit = AbortSignal.timeout.bind(AbortSignal);

/** What the promise gives, or `otherwise` once `ms` have gone: a limit on how long it may take, never a wait. */
export async function within<T, U>(ms: number, promise: Promise<T>, otherwise: U): Promise<T | U> {
  let timer: NodeJS.Timeout | undefined;
  // eslint-disable-next-line showsteward/no-real-waiting -- a limit on something that may never answer (a program being closed): it ends the moment there is an answer
  const limit = new Promise<U>((resolve) => (timer = setTimeout(() => resolve(otherwise), ms)));
  try {
    return await Promise.race([promise, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** Looks again until it holds, for what has no event to wait for (a program of another's that ends). Gives whether it did within `ms`. */
export async function until(holds: () => boolean | Promise<boolean>, ms: number): Promise<boolean> {
  const over = realLimit(ms);
  while (!(await holds())) {
    if (over.aborted) return false;
    // eslint-disable-next-line showsteward/no-real-waiting -- the gap between two looks, not a wait for something to have happened
    await new Promise((next) => setTimeout(next, 50));
  }
  return true;
}
