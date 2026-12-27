/**
 * The now-playing widget (O-04, S-M11; milestone M9): the cover, the title, the artist and who asked,
 * on a card that slides in when a track changes and tucks away again, or stays.
 *
 * - The Core puts the track into the `playing` prop (core now-playing) with the time it tucks away, so a
 *   page that loads or reconnects mid-track shows it at once, and not at all once its time is up. No
 *   `playing` (paused, stopped, not for stream): nothing shows.
 * - The same track with something new (the artist came a moment later, a setting changed) is drawn again
 *   where it is. Another track: the old card leaves as the new one comes in (0.4 s each).
 * - It sits against the side of the canvas its box is nearer, and comes in from there.
 * - A title too long for the card waits a moment, scrolls to its end once, then shortens with an ellipsis.
 *   The scroll is a CSS transition; no animation frames.
 * - Clean draws a cover only when the track has one, as the approved design has no picture there; the
 *   others draw a note (Cosy a turning record) in its place.
 * - `theme` is drawn on the widget itself, so its card can be in another theme than the overlay (S-M11).
 * - Every string goes in as text.
 */
import {
  nowPlayingAt,
  parseNowPlayingWidgetProps,
  type NowPlayingAt,
  type NowPlayingOnStream,
  type NowPlayingWidgetProps,
  type Result,
} from "@showsteward/protocol";
import { applyStageTheme } from "../browser.js";
import { nowPlayingNow } from "../looks/kinds/now-playing.js";
import { buildMark } from "./icon.js";
import { el, testTag } from "./live-card.js";
import { applyLook, ownSize, parseLook, type OverlayLook } from "./look.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

/** How long the card takes to come in and to go. */
export const NOW_PLAYING_MOVE_MS = 400;
/** A long title: still for this long, then it scrolls, then its end stays for a moment. */
export const TITLE_WAIT_MS = 1_200;
const TITLE_HOLD_MS = 1_000;
/** The room round the card for its glow, at the usual size (player.css's 1.261em of 36.48px). */
const GLOW_PX = 46;
/** The slowest it scrolls, in em a second (a comfortable reading pace). */
const TITLE_EM_PER_S = 3;

interface Props extends NowPlayingWidgetProps {
  readonly look: OverlayLook;
}

export function parseNowPlayingProps(raw: RawProps): Result<Props> {
  const look = parseLook(raw);
  if (!look.ok) return look;
  const own = parseNowPlayingWidgetProps(raw);
  if (!own.ok) return own;
  return { ok: true, value: { ...own.value, look: own.value.theme?.look ?? look.value } };
}

function buildArt(doc: Document, playing: NowPlayingOnStream, look: OverlayLook): HTMLElement | null {
  if (!playing.art || (look === "clean" && !playing.artwork)) return null;
  const art = el(doc, "div", "ss-np__art");
  const drawing = (): Element => buildMark(doc, look === "cosy" ? "disc" : "music", "ss-np__note");
  if (playing.artwork) {
    const img = doc.createElement("img");
    img.className = "ss-np__cover";
    img.alt = "";
    img.decoding = "async";
    img.draggable = false;
    img.src = playing.artwork;
    img.addEventListener(
      "error",
      () => {
        if (look === "clean") art.remove();
        else img.replaceWith(drawing());
      },
      { once: true },
    );
    art.append(img);
  } else art.append(drawing());
  return art;
}

/** The card's markup. */
export function buildNowPlayingCard(doc: Document, playing: NowPlayingOnStream, look: OverlayLook): HTMLElement {
  const card = el(doc, "div", "ss-np__card");
  const art = buildArt(doc, playing, look);
  if (art) card.append(art);
  else card.classList.add("is-plain");
  const words = el(doc, "div", "ss-np__words");
  const label = el(doc, "div", "ss-np__label", "Now playing");
  if (playing.test) label.append(testTag(doc));
  const title = el(doc, "div", "ss-np__title");
  title.append(el(doc, "span", "ss-np__run", playing.title));
  words.append(label, title);
  if (playing.artist) words.append(el(doc, "div", "ss-np__artist", playing.artist));
  if (playing.requested) words.append(el(doc, "div", "ss-np__asked", playing.requested));
  card.append(words);
  if (look === "marquee" || look === "neon") {
    const bars = el(doc, "div", "ss-np__eq");
    bars.setAttribute("aria-hidden", "true");
    bars.append(doc.createElement("i"), doc.createElement("i"), doc.createElement("i"));
    card.append(bars);
  }
  return card;
}

function mountNowPlaying(ctx: WidgetContext, initial: Props) {
  const doc = ctx.element.ownerDocument;
  const root = ctx.element;
  root.classList.add("ss-np");
  let props = initial;
  let card: HTMLElement | null = null;
  let shown: NowPlayingOnStream | null = null;
  /** The track that is tucking away, with none in its place. */
  let going: NowPlayingOnStream | null = null;
  let cancelLeave: (() => void) | null = null;
  const scroll = new Set<() => void>();
  const leaving = new Set<() => void>();

  /** Which side and edge of the canvas the box is nearer. */
  const settle = (): void => {
    const parent = root.parentElement;
    const width = parent?.clientWidth ?? 0;
    const height = parent?.clientHeight ?? 0;
    const x = width > 0 ? (root.offsetLeft + root.offsetWidth / 2) / width : 1;
    const y = height > 0 ? (root.offsetTop + root.offsetHeight / 2) / height : 1;
    const { side, edge } = props.at ?? nowPlayingAt(x, y);
    root.dataset.side = side;
    root.dataset.edge = edge;
    if (props.at) {
      // The Studio's preview of it has made its box as big as the card can be.
      root.dataset.boxed = "";
      root.style.setProperty("--ss-np-room", `${Math.round(root.offsetWidth - (2 * GLOW_PX * props.textSize) / 100)}px`);
      return;
    }
    // Bigger than usual, the card takes as much more room than its box, as far as the canvas goes.
    const size = props.textSize / 100;
    if (size > 1 && width > 0) {
      const space = x < 0.4 ? width - root.offsetLeft : x > 0.6 ? root.offsetLeft + root.offsetWidth : width;
      root.style.setProperty("--ss-np-room", `${Math.round(Math.min((root.offsetWidth - 2 * GLOW_PX) * size, space - 2 * GLOW_PX * size))}px`);
    } else root.style.removeProperty("--ss-np-room");
  };

  const style = (): void => {
    applyLook(root, props.look);
    if (props.theme) {
      applyStageTheme(root, props.theme);
      root.dataset.themed = "";
    } else if (root.dataset.themed !== undefined) {
      applyStageTheme(root, null);
      delete root.dataset.themed;
    }
    ownSize(root, props.textSize !== 100);
    root.style.setProperty("--ss-np-size", String(props.textSize / 100));
    settle();
  };

  const stopScroll = (): void => {
    for (const cancel of [...scroll]) cancel();
    scroll.clear();
  };
  const after = (ms: number, run: () => void): void => {
    const cancel = ctx.later(() => {
      scroll.delete(cancel);
      run();
    }, ms);
    scroll.add(cancel);
  };

  /** Scrolls a title that does not fit to its end, once, then leaves it shortened. */
  const scrollTitle = (on: HTMLElement, until: number | null): void => {
    const find = (node: Element, name: string): HTMLElement | null => {
      for (const child of Array.from(node.children)) {
        if (child.classList?.contains(name)) return child as HTMLElement;
        const inner = child.children ? find(child, name) : null;
        if (inner) return inner;
      }
      return null;
    };
    const title = find(on, "ss-np__title");
    const run = find(on, "ss-np__run");
    if (!title || !run) return;
    after(TITLE_WAIT_MS, () => {
      // Measured now and not before: the font has loaded by this time.
      const over = title.scrollWidth - title.clientWidth;
      if (!(over > 1)) return;
      const em = 36.48 * (props.textSize / 100);
      const natural = (over / (em * TITLE_EM_PER_S)) * 1000;
      // It has to have been read before the card goes.
      const left = until === null ? Infinity : until - ctx.now() - TITLE_HOLD_MS - NOW_PLAYING_MOVE_MS;
      const ms = Math.round(Math.max(600, Math.min(natural, left)));
      title.classList.add("is-scrolling");
      run.style.setProperty("transition", `transform ${ms}ms linear`);
      void run.offsetWidth; // laid out at its start, so the move is a transition
      run.style.setProperty("transform", `translateX(${-over}px)`);
      after(ms + TITLE_HOLD_MS, () => {
        run.style.removeProperty("transition");
        run.style.removeProperty("transform");
        title.classList.remove("is-scrolling");
        title.classList.add("is-short");
      });
    });
  };

  const goAway = (): void => {
    stopScroll();
    cancelLeave?.();
    cancelLeave = null;
    going = shown;
    shown = null;
    const old = card;
    card = null;
    if (!old) return;
    old.classList.remove("is-coming");
    old.classList.add("is-going");
    const cancel = ctx.later(() => {
      leaving.delete(cancel);
      old.remove();
      if (leaving.size > 0) return;
      going = null;
      ctx.listsChanged();
    }, NOW_PLAYING_MOVE_MS);
    leaving.add(cancel);
  };

  const draw = (animate: boolean): void => {
    const now = ctx.now();
    const playing = props.playing && (props.playing.until === null || props.playing.until > now) ? props.playing : null;
    if (!playing) {
      if (card) goAway();
      return;
    }
    if (card && shown?.id === playing.id) {
      // The same card with new words or settings: where it is, without moving. Its title has been read.
      const next = buildNowPlayingCard(doc, playing, props.look);
      card.replaceWith(next);
      card = next;
      stopScroll();
      if (shown.title !== playing.title) scrollTitle(card, playing.until);
    } else {
      if (card) goAway();
      card = buildNowPlayingCard(doc, playing, props.look);
      if (animate) card.classList.add("is-coming");
      root.append(card);
      scrollTitle(card, playing.until);
    }
    shown = playing;
    cancelLeave?.();
    going = null;
    const timeUp = (): void => {
      goAway();
      ctx.listsChanged();
    };
    cancelLeave = playing.until === null ? null : ctx.later(timeUp, playing.until - now);
  };

  style();
  draw(false);

  return {
    update(next: Props) {
      props = next;
      style();
      draw(true);
    },
    moved: settle,
    shows() {
      const playing = shown ?? going;
      const { side = "right", edge = "bottom" } = root.dataset as Partial<NowPlayingAt>;
      return playing && nowPlayingNow(playing, props.textSize, { side, edge, leaving: shown === null });
    },
    unmount() {
      stopScroll();
      cancelLeave?.();
      for (const cancel of [...leaving]) cancel();
      leaving.clear();
      root.replaceChildren();
    },
  };
}

export const nowPlaying: WidgetDefinition<Props> = {
  type: "now-playing",
  props: parseNowPlayingProps,
  mount: mountNowPlaying,
};
