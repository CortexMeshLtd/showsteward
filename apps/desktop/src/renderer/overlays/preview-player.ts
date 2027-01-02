/**
 * The real overlay player (@showsteward/player) in the app's own windows: the same code and the same styles the
 * "ShowSteward Overlay" source in OBS runs, fed directly (no feed, no sound) with applyState and emit.
 *
 * It runs inside a shadow root so the overlay page's styles (player.css, copied beside the window's
 * script by build-window.mjs) reach only the preview. The widgets are drawn in the theme's HTML, as on
 * the page, which loads the fonts it uses into the window itself. The stage is sized to the layout's
 * canvas and scaled to fit its box, as the page scales to the OBS source.
 *
 * The widget pages (S-O12, S-O14, S-O15) have one that plays (`mountPreview`), for a small canvas holding just their
 * widget. Overlay layouts (S-O02, decision 93) has a whole layout standing still (`mountStill`).
 */
import {
  applyStageTheme,
  browserFrames,
  browserTimers,
  builtInLibrary,
  createPlayer,
  domSurface,
  drawOnPage,
  drawStill,
  FITTED,
  fitToViewport,
  type Player,
  type PlayerDeps,
  type Stage,
} from "@showsteward/player";
import type { AnimationDocument } from "@showsteward/protocol";
import { stillClock } from "./still-clock.js";

/** A built-in animation's document from this copy's player; undefined when no built-in has that id. */
export const builtInDocument = (id: string): AnimationDocument | undefined => builtInLibrary().get(id);

/**
 * Where build-window.mjs puts the overlay page's styles, from the window's page, and those that
 * follow this PC's "reduce motion" setting, which only the app's own windows do.
 */
const PLAYER_CSS = ["js/overlay/player.css", "js/overlay/reduced-motion.css"];

/**
 * What a theme's HTML goes by on a PC with animations turned off (looks/page-look.ts), there from the first moment: the linked
 * sheets come in after the widgets have started, and End credits looks once, as they begin.
 */
const CALM_STYLE = "@media (prefers-reduced-motion: reduce) { .ss-stage { --ss-calm: 1; } }";

export interface PreviewPlayer {
  readonly player: Player;
  dispose(): void;
}

/** Starts the overlay player in `host` (an empty box with a size). */
export const mountPreview = (host: HTMLElement): PreviewPlayer => mountIn(host, (win) => ({ timers: browserTimers(win), draw: drawOnPage }));

/** The place in a widget's box for something this window draws in it: the streamer's own HTML (still-overlay.tsx). */
export const slotOf = (widget: string): string => `w-${widget}`;

/** Everything as it is a while after it came. */
const STILL_STYLE = `
[data-moving] { opacity: 0; }
[data-covered] > :not(slot) { opacity: 0 !important; }
`;

export interface StillPlayer extends PreviewPlayer {
  /** What time it is on it: that of the samples it shows. */
  readonly setNow: (at: number) => void;
  /** Time goes on, for the alerts "Play" shows, or stands still. */
  readonly run: (on: boolean) => void;
  /** The widget being moved isn't drawn: its box shows where it goes. */
  moving(widget: string | null): void;
  /** These are drawn by what is in their slot. */
  cover(widgets: ReadonlySet<string>): void;
}

/** The same player with a whole layout that stands still. `tooLong`: a widget has more words than its box has room for, or no longer has. */
export function mountStill(host: HTMLElement, tooLong: (widget: string, is: boolean) => void): StillPlayer {
  let clock!: ReturnType<typeof stillClock>;
  const boxes = new Map<string, HTMLElement>();
  let moved: string | null = null;
  let covered: ReadonlySet<string> = new Set();
  const mark = (): void => {
    for (const [id, box] of boxes) {
      box.toggleAttribute("data-moving", id === moved);
      box.toggleAttribute("data-covered", covered.has(id));
    }
  };
  const made = mountIn(
    host,
    (win) => ({ timers: (clock = stillClock(browserTimers(win))), draw: drawStill }),
    (surface) => ({
      ...surface,
      create(id, type) {
        const box = surface.create(id, type);
        const slot = box.ownerDocument.createElement("slot");
        slot.name = slotOf(id);
        box.append(slot);
        box.addEventListener(FITTED, (event) => tooLong(id, (event as CustomEvent<boolean>).detail));
        boxes.set(id, box);
        mark();
        return box;
      },
      remove(box) {
        for (const [id, one] of boxes) {
          if (one !== box) continue;
          boxes.delete(id);
          tooLong(id, false);
        }
        surface.remove(box);
      },
    }),
    STILL_STYLE,
  );
  return {
    ...made,
    setNow: clock.setNow,
    run: clock.run,
    moving(widget) {
      moved = widget;
      mark();
    },
    cover(widgets) {
      covered = widgets;
      mark();
    },
  };
}

function mountIn(
  host: HTMLElement,
  ports: (win: Window) => Pick<PlayerDeps, "timers" | "draw">,
  surface: (dom: PlayerDeps["surface"]) => PlayerDeps["surface"] = (dom) => dom,
  style = "",
): PreviewPlayer {
  const doc = host.ownerDocument;
  const win = doc.defaultView ?? window;
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  root.replaceChildren();

  const styles = PLAYER_CSS.map((file) => {
    const link = doc.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL(file, doc.baseURI).href;
    return link;
  });
  const frame = doc.createElement("div");
  for (const [name, value] of [
    ["position", "absolute"],
    ["inset", "0"],
    ["overflow", "hidden"],
    ["pointer-events", "none"],
  ])
    frame.style.setProperty(name!, value!);
  const element = doc.createElement("div");
  element.className = "ss-stage";
  frame.append(element);
  // Not a <style>: the window's page allows none.
  const more = new win.CSSStyleSheet();
  more.replaceSync(CALM_STYLE + style);
  root.adoptedStyleSheets = [more];
  root.append(...styles, frame);

  let region = { width: 1920, height: 1080 };
  const fit = (): void => {
    const { scale, offsetX, offsetY } = fitToViewport(region, { width: host.clientWidth, height: host.clientHeight });
    element.style.setProperty("width", `${region.width}px`);
    element.style.setProperty("height", `${region.height}px`);
    element.style.setProperty("transform", `translate(${offsetX}px, ${offsetY}px) scale(${scale})`);
  };
  const resized = new ResizeObserver(fit);
  resized.observe(host);
  fit();
  const stage: Stage = {
    show(next) {
      if (next.width === region.width && next.height === region.height) return;
      region = { width: next.width, height: next.height };
      fit();
    },
    // The theme's accent and font, or a theme of the streamer's own (decision 37), as on the page.
    theme(theme) {
      applyStageTheme(element, theme);
    },
  };

  const player = createPlayer({
    ...ports(win),
    frames: browserFrames(win),
    surface: surface(domSurface(element)),
    stage,
    audio: null,
    feed: null,
    view: null,
  });
  return {
    player,
    dispose() {
      resized.disconnect();
      player.dispose();
      root.replaceChildren();
    },
  };
}
