/**
 * Words anybody may write any amount of, in a box of one size, such as a chat highlight's (LookFit). Where the look cuts them
 * off, its page has `.tight`, and as numbers for its CSS the sizes at which they fit: `--message-px` and `--name-px`, and in
 * `--message-lines` how many of its lines there is room for, should they not fit even at the smallest.
 *
 * It is measured in the look itself with `.tight` on, so it is right whatever a look puts round the words.
 */
import type { LookFit } from "@showsteward/protocol/widget-look-rules";
import type { LookPage } from "./view.js";

const TIGHT = "tight";
const SIZES = ["--message-px", "--name-px", "--message-lines"] as const;
/** More lines than any message has. */
const ALL_LINES = 999;

/** The largest whole number from `least` to `most` that fits; `least` when none does. */
export function largestThatFits(least: number, most: number, fits: (n: number) => boolean): number {
  let [low, high] = [least, Math.max(least, most)];
  while (low < high) {
    const half = Math.ceil((low + high) / 2);
    if (fits(half)) low = half;
    else high = half - 1;
  }
  return low;
}

/** Said by a picture that has taken the place of its words. Its own "load" came before it was on the page. */
export const PICTURE_IN = "ss-picture-in";

export interface Fitter {
  /** After the words are in, or the theme has changed. */
  fit(fit: LookFit | undefined): void;
  stop(): void;
}

export function createFitter({ root, body }: LookPage, words: readonly { readonly name: string; readonly node: Text }[], win: Window): Fitter {
  let wanted: LookFit | undefined;
  let stop: (() => void) | null = null;
  const holding = (name: string): HTMLElement | null => words.find((w) => w.name === name)?.node.parentElement ?? null;
  const set = (name: (typeof SIZES)[number], value: number): void => root.style.setProperty(name, String(value));
  const loose = (): void => {
    body.classList.remove(TIGHT);
    for (const name of SIZES) root.style.removeProperty(name);
  };

  /** Something of it is out of the page. By where it is laid out: a card on its way in is somewhere else for a moment. */
  const outside = (element: HTMLElement): boolean => {
    let [top, left] = [0, 0];
    for (let at: Element | null = element; at instanceof HTMLElement && root.contains(at); at = at.offsetParent) {
      top += at.offsetTop;
      left += at.offsetLeft;
    }
    return top < -1 || left < -1 || top + element.offsetHeight > root.clientHeight + 1 || left + element.offsetWidth > root.clientWidth + 1;
  };
  /**
   * How far a font's letters stand out under the last of their lines, as a share of their size: one made tall, on lines
   * that are close together. A box counts that as words cut off, and it is only the room over and under them.
   */
  const spillOf = (element: Element): number => {
    const { font, fontSize, lineHeight } = win.getComputedStyle(element);
    const pen = root.ownerDocument.createElement("canvas").getContext("2d");
    const [px, line] = [Number.parseFloat(fontSize), Number.parseFloat(lineHeight)];
    if (!pen || !px || !line) return 0;
    pen.font = font;
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: under } = pen.measureText("x");
    return Math.max(0, (up + under - line) / 2 / px);
  };
  const cutIn = (from: Element | null, how: "across" | "down", spill = 0): boolean => {
    for (let at = from; at && at !== root; at = at.parentElement) {
      // Words in a line have no box of their own to be cut off by.
      if (at.clientWidth === 0) continue;
      if (how === "across" ? at.scrollWidth > at.clientWidth + 1 : at.scrollHeight > at.clientHeight + 1 + spill) return true;
    }
    return false;
  };

  const measure = (): void => {
    if (!wanted) return;
    loose();
    const [main, beside] = [holding(wanted.words), holding(wanted.beside)];
    // Not laid out, as on a hidden page: it is asked again once it is.
    if (!main || !beside || root.clientWidth === 0 || root.clientHeight === 0) return;
    const size = (element: Element): number => Number.parseFloat(win.getComputedStyle(element).fontSize);
    const usual = { main: size(main), beside: size(beside) };
    const spill = spillOf(main);
    if (!cutIn(main, "down", spill * usual.main) && !cutIn(main, "across") && !cutIn(beside, "across") && !outside(main) && !outside(beside)) return;
    const least = { main: Math.min(wanted.leastPx, usual.main), beside: Math.min(wanted.leastPx, usual.beside) };
    body.classList.add(TIGHT);
    set("--message-lines", ALL_LINES);
    set("--message-px", least.main);
    /** Whole pixels, but for a size of the streamer's own that isn't. */
    const largest = (from: number, to: number, fits: (px: number) => boolean): number => (fits(to) ? to : largestThatFits(from, Math.ceil(to) - 1, fits));
    const most = largest(least.beside, usual.beside, (px) => {
      set("--name-px", px);
      return !cutIn(beside, "across") && !outside(beside);
    });
    const down = (from: Element | null, px: number): boolean => cutIn(from, "down", spill * px) || outside(main) || outside(beside);
    const px = largest(least.main, usual.main, (px) => {
      set("--message-px", px);
      // The short words keep their size beside these, as far as they can.
      set("--name-px", Math.min(most, Math.max(least.beside, (px * usual.beside) / usual.main)));
      return !down(main, px);
    });
    set("--message-px", px);
    set("--name-px", Math.min(most, Math.max(least.beside, (px * usual.beside) / usual.main)));
    if (!down(main, px)) return;
    // Its own box holds the lines that are left out, so only what is round it counts.
    const roomFor = (lines: number): boolean => {
      set("--message-lines", lines);
      return !down(main.parentElement, px);
    };
    set("--message-lines", largestThatFits(1, Math.ceil(root.clientHeight / px), roomFor));
  };

  /** What changes the room there is: its box, a picture that takes its place, or a font. */
  const listen = (): (() => void) => {
    const { ResizeObserver: Observer } = win as Window & typeof globalThis;
    const box = Observer ? new Observer(measure) : null;
    box?.observe(root);
    const { fonts } = root.ownerDocument;
    fonts?.addEventListener("loadingdone", measure);
    // Neither bubbles.
    for (const event of ["load", "error", PICTURE_IN]) body.addEventListener(event, measure, true);
    return () => {
      box?.disconnect();
      fonts?.removeEventListener("loadingdone", measure);
      for (const event of ["load", "error", PICTURE_IN]) body.removeEventListener(event, measure, true);
    };
  };

  return {
    fit(fit) {
      if (!fit && !wanted) return;
      wanted = fit;
      if (!fit) return loose();
      stop ??= listen();
      measure();
    },
    stop() {
      stop?.();
      stop = null;
      wanted = undefined;
    },
  };
}
