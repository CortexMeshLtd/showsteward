/**
 * The real overlay player (@showsteward/player) for S-O04's whole-overlay preview: the same code
 * and the same styles the "ShowSteward Overlay" source in OBS runs, fed directly (no feed, no
 * sound) with applyState and emit.
 *
 * It runs inside a shadow root so the overlay page's styles (player.css, copied beside the window's
 * script by build-window.mjs) reach only the preview. Chromium does not take @font-face rules from a
 * shadow root, so the bundled Nunito the widgets use is loaded into the window under the same name
 * (text-fonts.ts loadFace). The stage is sized to the layout's canvas and scaled to fit its box, as
 * the page scales to the OBS source.
 *
 * The widget pages (S-O12, S-O14, S-O15) use it too, for a small canvas holding just their widget.
 */
import {
  applyStageTheme,
  browserFrames,
  browserTimers,
  builtInLibrary,
  createPlayer,
  domSurface,
  fitToViewport,
  type Player,
  type Stage,
} from "@showsteward/player";
import type { AnimationDocument } from "@showsteward/protocol";
import { loadFace } from "../animations/editor/text/text-fonts.js";

/** A built-in animation's document from this copy's player; undefined when no built-in has that id. */
export const builtInDocument = (id: string): AnimationDocument | undefined => builtInLibrary().get(id);

/**
 * Where build-window.mjs puts the overlay page's styles, from the window's page, and those that
 * follow this PC's "reduce motion" setting, which only the app's own windows do.
 */
const PLAYER_CSS = ["js/overlay/player.css", "js/overlay/reduced-motion.css"];

export interface PreviewPlayer {
  readonly player: Player;
  dispose(): void;
}

/** Starts the overlay player in `host` (an empty box with a size). */
export function mountPreview(host: HTMLElement): PreviewPlayer {
  const doc = host.ownerDocument;
  const win = doc.defaultView ?? window;
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  root.replaceChildren();
  loadFace({ kind: "built-in", id: "nunito" });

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
    timers: browserTimers(win),
    frames: browserFrames(win),
    surface: domSurface(element),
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
