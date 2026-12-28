/**
 * Words on one line that may be too long for it: `class="ss-scrolls"` on the element round them. They stand still for a
 * moment, scroll to their end once, and are then shortened with an ellipsis. Ones that fit stay as they are. It starts when
 * the card comes in and when the words change, and is over before the card goes where that is known (LookState.staysMs).
 * Not for what is inside a list.
 */
export const SCROLL = {
  waitMs: 1_200,
  /** Its end stays for this long. */
  holdMs: 1_000,
  /** The slowest, in em a second: a comfortable reading pace. And never so fast that it is only a flash. */
  emPerSecond: 3,
  leastMs: 600,
  /** The card's own way out. */
  outMs: 400,
  shortMs: 300,
} as const;

/** How long the scroll takes. `leftMs`: from its start until the card has gone; null: it stays. */
export function scrollMs(overPx: number, emPx: number, leftMs: number | null): number {
  const natural = (overPx / (emPx * SCROLL.emPerSecond)) * 1_000;
  return Math.round(Math.max(SCROLL.leastMs, Math.min(natural, leftMs === null ? Infinity : leftMs - SCROLL.holdMs - SCROLL.outMs)));
}

export interface Scrolls {
  /** After the words are in. `came`: another card. */
  said(came: boolean, staysMs: number | undefined): void;
  stop(): void;
}

export function createScrolls(body: HTMLElement, win: Window): Scrolls {
  const all = [...body.querySelectorAll<HTMLElement>(".ss-scrolls")].map((line) => {
    const words = body.ownerDocument.createElement("span");
    words.append(...line.childNodes);
    line.append(words);
    return { line, words, said: null as string | null, stop: () => undefined as void };
  });
  const start = (one: (typeof all)[number], staysMs: number | undefined): void => {
    const { line, words } = one;
    const running: Animation[] = [];
    const plain = (): void => {
      line.style.removeProperty("text-overflow");
      words.style.removeProperty("display");
    };
    // Measured after the wait and not before: by then the font is there.
    let timer = win.setTimeout(() => {
      const over = line.scrollWidth - line.clientWidth;
      if (over <= 1) return;
      const ms = scrollMs(over, Number.parseFloat(win.getComputedStyle(line).fontSize), staysMs === undefined ? null : staysMs - SCROLL.waitMs);
      line.style.textOverflow = "clip";
      words.style.display = "inline-block";
      running.push(words.animate([{ transform: "none" }, { transform: `translateX(${-over}px)` }], { duration: ms, fill: "forwards" }));
      timer = win.setTimeout(() => {
        for (const animation of running) animation.cancel();
        plain();
        running.push(words.animate([{ opacity: 0 }, {}], { duration: SCROLL.shortMs, easing: "ease-out" }));
      }, ms + SCROLL.holdMs);
    }, SCROLL.waitMs);
    one.stop = () => {
      win.clearTimeout(timer);
      for (const animation of running) animation.cancel();
      plain();
    };
  };
  return {
    said(came, staysMs) {
      for (const one of all) {
        const now = one.words.textContent ?? "";
        if (!came && now === one.said) continue;
        one.said = now;
        one.stop();
        if (now !== "") start(one, staysMs);
      }
    },
    stop() {
      for (const one of all) {
        one.said = null;
        one.stop();
      }
    },
  };
}
