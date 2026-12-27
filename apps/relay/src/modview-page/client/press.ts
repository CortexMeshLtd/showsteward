/**
 * A press on the page, from the finger or button going down until just after it comes up (REL-01). A redraw replaces
 * every element, and a browser sends no click when the element pressed is replaced before it is let go, so in a busy
 * chat presses were lost without a word. Redraws wait while a press is on. The panic button, held for a second, has
 * its own (panic.ts).
 */

/** The click comes just after the press ends. A press that ends with none (let go elsewhere) is over after this. */
export const AFTER_PRESS_MS = 80;
/** A press whose end never came (the browser kept it) doesn't hold the page for ever. */
export const LONGEST_PRESS_MS = 10_000;

export interface Pressing {
  readonly active: boolean;
}

/** An element with this looks after its own hold. */
export const OWN_HOLD = "data-own-hold";

type Within = { closest?: (selector: string) => unknown } | null;
const within = (event: Event, selector: string): boolean => Boolean((event.target as Within)?.closest?.(selector));

/** Watches `page` for presses. `onEnd` is called once each time the last one ends, before the click is handed on. */
export function watchPresses(page: EventTarget, onEnd: () => void): Pressing {
  /** The pointers that are down, and " " for the space bar on a button. */
  const down = new Set<number | string>();
  let active = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const end = (): void => {
    clearTimeout(timer);
    down.clear();
    if (!active) return;
    active = false;
    onEnd();
  };
  const begin = (what: number | string): void => {
    down.add(what);
    active = true;
    clearTimeout(timer);
    timer = setTimeout(end, LONGEST_PRESS_MS);
  };
  const up = (what: number | string): void => {
    if (!down.delete(what) || down.size > 0) return;
    clearTimeout(timer);
    timer = setTimeout(end, AFTER_PRESS_MS);
  };
  const on = (type: string, listener: (event: Event) => void): void => page.addEventListener(type, listener, { capture: true, passive: true });

  on("pointerdown", (event) => {
    if (!within(event, `[${OWN_HOLD}]`)) begin((event as PointerEvent).pointerId);
  });
  on("pointerup", (event) => up((event as PointerEvent).pointerId));
  // A scroll or a drag took it over: no click follows.
  on("pointercancel", (event) => {
    if (down.has((event as PointerEvent).pointerId)) end();
  });
  on("keydown", (event) => {
    if ((event as KeyboardEvent).key === " " && within(event, "button") && !within(event, `[${OWN_HOLD}]`)) begin(" ");
  });
  on("keyup", (event) => {
    if ((event as KeyboardEvent).key === " ") up(" ");
  });
  on("click", end);
  on("blur", (event) => {
    if (event.target === page) end();
  });
  return {
    get active() {
      return active;
    },
  };
}
