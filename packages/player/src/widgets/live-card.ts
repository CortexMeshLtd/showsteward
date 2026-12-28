/**
 * The cards that come and go: the poll, the prediction, the hype train bar, the chat highlight, the giveaway, the heist and
 * now playing. When there is something to show, when it is another card, when it counts down and when it is gone are said
 * here; how it is drawn, and how it comes in and goes out, is the theme's HTML (../themes).
 *
 * - Something appears: its card comes in. It goes: the card stays for LIVE_CARD_MOVE_MS with `.going`, for its way out.
 * - Another in its place comes in as the old one goes out, which the page itself sees to (../look-frame/going.ts), or, with
 *   `atOnce`, with nothing left of the old one.
 * - The same thing with new numbers is the same card. Its bars slide to them by the theme's own CSS.
 * - A countdown is said again as its seconds change, on the widget's own timer: no animation frames.
 */
import type { DrawnTheme } from "@showsteward/protocol";
import { onShow, type CardNow } from "./on-show.js";
import type { WidgetContext } from "./types.js";

/** How long the card takes to come in and to go. */
export const LIVE_CARD_MOVE_MS = 400;

export interface LiveCardView<P> {
  /** What shows now, as a key: null when nothing does. */
  key(props: P, now: number): string | null;
  /** Milliseconds until it says something else by itself, or null. */
  nextTick(props: P, now: number): number | null;
  /** All it says. Never anything it doesn't show yet, such as who a draw will land on. */
  says(props: P, now: number, theme: DrawnTheme): CardNow;
  /** Another takes its place with nothing left of it. */
  readonly atOnce?: true;
  /** What it has on its way out, where that isn't `going`. */
  readonly going?: "leaving";
}

/** "1:12", "0:48", "12:05". Never below 0:00. */
export function clockWords(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** Until the shown seconds change: a countdown is redrawn on each new second. */
export function untilNextSecond(endsAt: number, now: number): number | null {
  const left = endsAt - now;
  if (left <= 0) return null;
  return left % 1000 || 1000;
}

/** "1,250". */
export const numberWords = (n: number): string => n.toLocaleString("en-GB");

export function mountLiveCard<P>(ctx: WidgetContext, initial: P, view: LiveCardView<P>) {
  let props = initial;
  let shown: string | null = null;
  let cancelTick: (() => void) | null = null;
  const told = onShow<P>(
    () => ctx.listsChanged(),
    (p, now) => view.says(p, now, ctx.theme()),
    view.going,
  );

  const draw = (): void => {
    cancelTick?.();
    cancelTick = null;
    const now = ctx.now();
    const key = view.key(props, now);
    if (key === null) {
      if (shown !== null) ctx.later(told.left(), LIVE_CARD_MOVE_MS);
      shown = null;
      return;
    }
    if (view.atOnce && key !== shown) told.drop();
    shown = key;
    told.drew(props, now, key);
    const wait = view.nextTick(props, now);
    if (wait !== null) cancelTick = ctx.later(draw, Math.max(1, wait));
  };
  draw();

  return {
    update(next: P) {
      props = next;
      draw();
    },
    shows: told.shows,
    /** A card is there, and not on its way out. */
    showing: () => shown !== null,
  };
}
