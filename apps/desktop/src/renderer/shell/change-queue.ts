/**
 * Changes to what the Core keeps, shown at once and sent one at a time. Each is made to what the Core
 * has by the time it is its turn, so two quick ones can't undo each other, and one that is refused
 * takes only itself back. Shared by the pages that save as they go (Panic button, Chat filters).
 */
import { failureText } from "../commands/commands-format.js";

export interface ChangeQueue<S> {
  /** What the Core has, now. */
  follow: (state: S) => void;
  /** What is on screen: the Core's state with the changes still on their way. Null before the first one. */
  now: () => S | null;
  /**
   * `apply` shows the change (making it twice must change nothing more); `send` makes it, and answers
   * with the Core's new state. Null once the Core has it, else why not. Never throws.
   */
  change: (apply: (state: S) => S, send: (state: S) => Promise<S>) => Promise<string | null>;
}

export function createChangeQueue<S>(show: (state: S) => void): ChangeQueue<S> {
  let core: S | null = null;
  let waiting: ((state: S) => S)[] = [];
  let last: Promise<unknown> = Promise.resolve();
  const now = (): S | null => {
    if (core === null) return null;
    let state: S = core;
    for (const apply of waiting) state = apply(state);
    return state;
  };
  const draw = (): void => {
    const state = now();
    if (state !== null) show(state);
  };
  return {
    follow(state) {
      core = state;
      draw();
    },
    now,
    change(apply, send) {
      // Its own function, so the same change made twice is taken off once at a time.
      const mine = (state: S): S => apply(state);
      waiting.push(mine);
      draw();
      const result = last.then(async () => {
        let problem: string | null = null;
        try {
          if (core !== null) core = await send(core);
        } catch (err) {
          problem = failureText(err, "save");
        }
        waiting = waiting.filter((w) => w !== mine);
        draw();
        return problem;
      });
      last = result;
      return result;
    },
  };
}
