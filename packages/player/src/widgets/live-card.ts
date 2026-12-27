/**
 * What the Poll, Prediction and Hype train bar widgets share (O-17 to O-19, decision record 40):
 * one card that shows only while the Core puts something in the widget's live prop.
 *
 * - The card slides in (0.4 s) when something appears, and slides away when it goes; the old card
 *   stays for its exit, as the chat highlight's does. CSS only (player.css), no animation frames.
 * - The same thing with new numbers is drawn again where it is, without moving; its bars slide from
 *   the old share to the new one (player.css's transition, off with reduced motion).
 * - Counting down ("1:12 left") redraws once a second, on the widget's own timer.
 * - Every string goes in as text.
 */
import { applyLook, type OverlayLook } from "./look.js";
import { onShow, type CardNow } from "./on-show.js";
import type { WidgetContext } from "./types.js";

/** How long the card takes to come in and to go. */
export const LIVE_CARD_MOVE_MS = 400;

export interface LiveCardProps {
  readonly look: OverlayLook;
  readonly textSize: number;
}

export interface LiveCardView<P extends LiveCardProps> {
  /** The widget's class: "ss-poll", "ss-pred", "ss-hype". */
  readonly className: string;
  /** What shows, as a key: null when nothing does. The same key is redrawn in place. */
  key(props: P): string | null;
  /** The card for what shows now. */
  build(doc: Document, props: P, now: number): HTMLElement;
  /** Milliseconds until the card needs drawing again (a countdown), or null. */
  nextTick(props: P, now: number): number | null;
  /** What a look of the streamer's own is told: all that the card built from the same says, and nothing more. `root`: the widget, drawn, for its colours. */
  look(props: P, now: number, root?: HTMLElement): CardNow;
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

/** A child element with a class, and text when given. */
export function el(doc: Document, tag: string, className: string, text?: string): HTMLElement {
  const e = doc.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** The small "Test" tag, for a sample from "Test in OBS". */
export function testTag(doc: Document): HTMLElement {
  return el(doc, "span", "ss-live__test", "Test");
}

/** The card's bars (.ss-live__fill), in order. Walks children, so the tests' small DOM has it too. */
function fillsOf(card: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  const walk = (node: { children?: ArrayLike<unknown> }): void => {
    for (const child of Array.from(node.children ?? []) as HTMLElement[]) {
      if (child.classList?.contains("ss-live__fill")) out.push(child);
      walk(child);
    }
  };
  walk(card);
  return out;
}

export function mountLiveCard<P extends LiveCardProps>(ctx: WidgetContext, initial: P, view: LiveCardView<P>) {
  const doc = ctx.element.ownerDocument;
  const root = ctx.element;
  root.classList.add("ss-live", view.className);
  let props = initial;
  let card: HTMLElement | null = null;
  let shown: string | null = null;
  let cancelTick: (() => void) | null = null;
  const leaving = new Set<() => void>();
  const told = onShow<P>(
    () => ctx.listsChanged(),
    (p, now) => view.look(p, now, root),
  );

  const style = (): void => {
    applyLook(root, props.look);
    root.style.setProperty("--ss-live-size", String(props.textSize / 100));
  };

  const goAway = (old: HTMLElement, gone: () => void): void => {
    old.classList.remove("is-coming");
    old.classList.add("is-going");
    const cancel = ctx.later(() => {
      leaving.delete(cancel);
      old.remove();
      gone();
    }, LIVE_CARD_MOVE_MS);
    leaving.add(cancel);
  };

  const tick = (): void => {
    cancelTick?.();
    cancelTick = null;
    if (!card) return;
    const wait = view.nextTick(props, ctx.now());
    if (wait === null) return;
    cancelTick = ctx.later(() => {
      cancelTick = null;
      draw(false);
    }, wait);
  };

  const draw = (animate: boolean): void => {
    const key = view.key(props);
    const now = ctx.now();
    if (key !== null && key === shown && card) {
      const next = view.build(doc, props, now);
      const before = fillsOf(card).map((f) => f.style.getPropertyValue("--ss-live-p"));
      const after = fillsOf(next);
      // A new hype train level starts its bar again: that one jumps (its level pops instead).
      const slide = before.length === after.length && !next.classList.contains("is-up");
      const target = after.map((f) => f.style.getPropertyValue("--ss-live-p"));
      if (slide) after.forEach((f, i) => f.style.setProperty("--ss-live-p", before[i] ?? ""));
      card.replaceWith(next);
      card = next;
      if (slide && target.some((t, i) => t !== before[i])) {
        // Laid out at the old widths first, so the change to the new ones is a transition.
        void (next as { offsetWidth?: number }).offsetWidth;
        after.forEach((f, i) => f.style.setProperty("--ss-live-p", target[i] ?? ""));
      }
      told.drew(props, now, key);
      tick();
      return;
    }
    const old = card;
    card = null;
    shown = key;
    if (key !== null) {
      card = view.build(doc, props, now);
      if (animate) card.classList.add("is-coming");
      if (old) goAway(old, () => undefined);
      root.append(card);
      told.drew(props, now, key);
    } else if (old) goAway(old, told.left());
    tick();
  };

  style();
  draw(false);

  return {
    update(next: P) {
      props = next;
      style();
      draw(true);
    },
    unmount() {
      cancelTick?.();
      for (const cancel of [...leaving]) cancel();
      leaving.clear();
      root.replaceChildren();
    },
    shows: told.shows,
  };
}
