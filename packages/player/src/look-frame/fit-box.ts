/**
 * Words anybody may write any amount of, in a box of one size, such as a chat highlight's (LookFit). Where the look cuts them
 * off, its page has `.tight`, and as numbers for its CSS the sizes at which they fit: `--message-px` and `--name-px`, and in
 * `--message-lines` how many of its lines there is room for, should they not fit even at the smallest.
 *
 * A Text widget's words have a size the streamer chose, so its CSS is told only the share of it they fit at (`share`): `--text-fit`,
 * from 1 down. Too many even at the smallest have `.too-long`, and `--text-lines`. HTML that uses none of these is left as it is.
 *
 * It is measured in the look itself with `.tight` on, so it is right whatever a look puts round the words.
 */
import type { LookFit } from "@showsteward/protocol/widget-look-rules";
import type { LookPage } from "./view.js";

const TIGHT = "tight";
const TOO_LONG = "too-long";
const SIZES = ["--message-px", "--name-px", "--message-lines", "--text-fit", "--text-lines"] as const;
/** The share is in thousandths: a whole number is looked for. */
const WHOLE = 1_000;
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

/** Said on the page whenever words may have become too long for their box, or no longer are. It gets out of a shadow root. */
export const FITTED = "ss-fitted";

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
    body.classList.remove(TIGHT, TOO_LONG);
    for (const name of SIZES) root.style.removeProperty(name);
  };

  const zoomOf = (element: Element): number => {
    let zoom = 1;
    for (let at: Element | null = element; at && at !== root; at = at.parentElement) zoom *= Number.parseFloat(win.getComputedStyle(at).zoom) || 1;
    return zoom;
  };
  /** Something of it is out of the page. By where it is laid out: a card on its way in is somewhere else for a moment. */
  const outside = (element: HTMLElement): boolean => {
    let [top, left] = [0, 0];
    for (let at: Element | null = element; at instanceof HTMLElement && root.contains(at); at = at.offsetParent) {
      // An element's own numbers leave out what it is zoomed by.
      const zoom = zoomOf(at);
      top += at.offsetTop * zoom;
      left += at.offsetLeft * zoom;
    }
    const zoom = zoomOf(element);
    return top < -1 || left < -1 || top + element.offsetHeight * zoom > root.clientHeight + 1 || left + element.offsetWidth * zoom > root.clientWidth + 1;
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
  const cutIn = (from: Element | null, how: "across" | "down", spill = 0, until: Element = root): boolean => {
    for (let at = from; at && at !== until; at = at.parentElement) {
      // Words in a line have no box of their own to be cut off by.
      if (at.clientWidth === 0) continue;
      if (how === "across" ? at.scrollWidth > at.clientWidth + 1 : at.scrollHeight > at.clientHeight + 1 + spill) return true;
    }
    return false;
  };

  /** The words at the largest share of their size that fits. */
  const shares = (words: string, beside: string, leastPx: number): void => {
    const [main, label] = [holding(words), holding(beside)];
    if (!main || root.clientWidth === 0 || root.clientHeight === 0) return;
    const usual = Number.parseFloat(win.getComputedStyle(main).fontSize) * zoomOf(main);
    const spill = spillOf(main) * Number.parseFloat(win.getComputedStyle(main).fontSize);
    const drawn = [main, ...(label?.textContent ? [label] : [])];
    for (let at = main.parentElement; at && at !== body && at !== root; at = at.parentElement) drawn.push(at);
    // The page's own padding is only room for a glow round the card, so what is in it is still seen.
    const isCut = (from: Element | null, share: number): boolean =>
      cutIn(from, "down", spill * share, body) || cutIn(from, "across", 0, body) || drawn.some(outside);
    if (!isCut(main, 1)) return;
    const fits = (share: number): boolean => {
      set("--text-fit", share / WHOLE);
      return !isCut(main, share / WHOLE);
    };
    const share = largestThatFits(Math.ceil(Math.min(1, leastPx / usual) * WHOLE), WHOLE, fits);
    if (fits(share)) return;
    body.classList.add(TOO_LONG);
    set(
      "--text-lines",
      largestThatFits(1, Math.ceil(root.clientHeight / leastPx) + 1, (lines) => {
        set("--text-lines", lines);
        return !isCut(main.parentElement, share / WHOLE);
      }),
    );
  };

  const say = (): void =>
    void body.dispatchEvent(new CustomEvent<boolean>(FITTED, { bubbles: true, composed: true, detail: body.classList.contains(TOO_LONG) }));

  const measure = (): void => {
    if (!wanted) return;
    loose();
    if (wanted.share) {
      shares(wanted.words, wanted.beside, wanted.leastPx);
      say();
      return;
    }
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
      const said = wanted?.share;
      wanted = fit;
      if (!fit) {
        loose();
        if (said) say();
        return;
      }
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
