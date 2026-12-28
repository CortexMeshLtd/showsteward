import type { WidgetContext, WidgetInstance } from "./types.js";

/**
 * For a widget that is all in its settings and the time of day: it is drawn again each time its words turn over. `wait`:
 * how many milliseconds until they do; null when they won't.
 */
export const onTheClock =
  <P>(wait: (props: P, now: number) => number | null) =>
  (ctx: WidgetContext, first: P): WidgetInstance<P> => {
    let cancel: (() => void) | null = null;
    const update = (props: P): void => {
      cancel?.();
      const ms = wait(props, ctx.now());
      cancel =
        ms === null
          ? null
          : ctx.later(() => {
              cancel = null;
              update(props);
              ctx.listsChanged();
            }, ms);
    };
    update(first);
    return { update };
  };
