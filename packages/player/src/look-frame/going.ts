/**
 * The card before, going out as the next one comes in: a picture of the page as it was, under it, until its own way out is
 * over. A look without one has it go at once, as it always did.
 */
import type { LookPage } from "./view.js";

/** However long a look has it take. */
const AT_MOST_MS = 1_000;

const named = (animation: Animation): string | null => (animation as Partial<CSSAnimation>).animationName ?? null;
const endless = (animation: Animation): boolean => !Number.isFinite(Number(animation.effect?.getComputedTiming().endTime ?? 0));
/** Where in the page something animated is, the same in a copy of it. */
function placesIn(body: Element): (animation: Animation) => string | null {
  const all = [body, ...body.querySelectorAll("*")];
  return (animation) => {
    const { target, pseudoElement } = (animation.effect ?? {}) as Partial<KeyframeEffect>;
    const at = target ? all.indexOf(target) : -1;
    return at < 0 || named(animation) === null ? null : `${at} ${pseudoElement ?? ""} ${named(animation)}`;
  };
}

/** Call it while the page still shows the last card. */
export function goOut({ root, body, animations }: LookPage, win: Window): void {
  const old = body.cloneNode(true) as HTMLElement;
  // The numbers and colours it is drawn with are on the page, which is about to have the next card's.
  old.style.cssText = `${root.style.cssText};${body.style.cssText};position:absolute;top:0;left:0;z-index:-1`;
  old.setAttribute("aria-hidden", "true");
  for (const picture of old.querySelectorAll("img")) picture.decoding = "sync";
  const [was, is] = [placesIn(body), placesIn(old)];
  const times = new Map(animations().map((animation) => [was(animation), animation.currentTime]));
  root.append(old);
  // What turned goes on turning from where it was, and what had come in doesn't come in again.
  for (const animation of animations()) {
    const place = is(animation);
    if (place === null) continue;
    if (times.has(place)) animation.currentTime = times.get(place) ?? null;
    else if (!endless(animation)) animation.finish();
  }
  old.classList.remove("coming", "new");
  old.classList.add("going", "leaving");
  const way = animations().filter((animation) => is(animation) !== null && !endless(animation) && animation.playState !== "finished");
  if (way.length === 0) return old.remove();
  const ends = Math.max(...way.map((animation) => Number(animation.effect?.getComputedTiming().endTime ?? 0) - Number(animation.currentTime ?? 0)));
  win.setTimeout(() => old.remove(), Math.min(AT_MOST_MS, ends));
}

/** A bar of this card's starts where it is, and doesn't slide there from the last one's. */
export function settleBars(animations: () => Animation[]): void {
  for (const animation of animations()) if ("transitionProperty" in animation) animation.finish();
}
