/**
 * Browser versions of the player's ports. Thin on purpose: the logic they serve is tested with
 * fakes; these are checked in a real browser.
 */
import { ownFontAlias, ownFontStack, type PlayerTheme } from "@showsteward/protocol";
import { fitToViewport, type Placement, type Size } from "./layout/layout.js";
import { assetAddress, themeDrawn } from "./looks/drawings.js";
import { loadThemeFonts } from "./looks/page-look.js";
import type { Stage } from "./player.js";
import type { FrameSource, OpenSocket, Timers, Visibility } from "./ports.js";
import type { Surface } from "./widgets/host.js";
import { plainTheme } from "./widgets/look.js";

export function browserTimers(win: Window = window): Timers {
  return {
    now: () => Date.now(),
    steady: () => win.performance.now(),
    set: (run, ms) => win.setTimeout(run, ms),
    clear: (handle) => win.clearTimeout(handle as number),
  };
}

export function browserFrames(win: Window = window): FrameSource {
  return {
    request: (onFrame) => win.requestAnimationFrame(onFrame),
    cancel: (handle) => win.cancelAnimationFrame(handle),
  };
}

/** `key`: the page key (page-key.ts), said beside the address: a browser writes the address of a connection that fails to its console, and OBS that to its log. */
export const openWebSocket =
  (key: string | null): OpenSocket =>
  (url, handlers) => {
    const ws = key === null ? new WebSocket(url) : new WebSocket(url, key);
    let closed = false;
    ws.addEventListener("open", () => handlers.open());
    ws.addEventListener("message", (event: MessageEvent<unknown>) => handlers.message(event.data));
    ws.addEventListener("close", (event) => {
      if (closed) return;
      closed = true;
      handlers.close(event.code, event.reason);
    });
    // An error is always followed by close, which reconnects.
    return {
      send: (text) => ws.send(text),
      close: (code, reason) => ws.close(code, reason),
    };
  };

/**
 * Visible when the document is visible and, inside OBS, the source is visible. OBS sends
 * `obsSourceVisibleChanged` to its browser sources.
 */
export function browserVisibility(doc: Document = document, win: Window = window): Visibility {
  let obsVisible = true;
  return {
    visible: () => doc.visibilityState === "visible" && obsVisible,
    subscribe(onChange) {
      const onDoc = () => onChange();
      const onObs = (event: Event) => {
        const detail = (event as CustomEvent<{ visible?: unknown } | null>).detail;
        if (typeof detail?.visible === "boolean") obsVisible = detail.visible;
        onChange();
      };
      doc.addEventListener("visibilitychange", onDoc);
      win.addEventListener("obsSourceVisibleChanged", onObs);
      return () => {
        doc.removeEventListener("visibilitychange", onDoc);
        win.removeEventListener("obsSourceVisibleChanged", onObs);
      };
    },
  };
}

/**
 * Whether what OBS sends out has this source in it, told now and at each change. OBS sends `obsSourceActiveChanged`; until it has, yes.
 */
export function watchObsActive(onChange: (active: boolean) => void, win: Window = window): void {
  onChange(true);
  win.addEventListener("obsSourceActiveChanged", (event) => {
    const detail = (event as CustomEvent<{ active?: unknown } | null>).detail;
    if (typeof detail?.active === "boolean") onChange(detail.active);
  });
}

/**
 * Each time what OBS sends out begins to have this source in it. Its page is there long before that: OBS opens it with its scenes,
 * and keeps it open. The first time it is told so counts too.
 */
export function watchComesOnAir(onComes: () => void, win: Window = window): () => void {
  let on = false;
  const heard = (event: Event): void => {
    const active = (event as CustomEvent<{ active?: unknown } | null>).detail?.active;
    if (typeof active !== "boolean") return;
    const comes = active && !on;
    on = active;
    if (comes) onComes();
  };
  win.addEventListener("obsSourceActiveChanged", heard);
  return () => win.removeEventListener("obsSourceActiveChanged", heard);
}

/** Runs once on the first click, tap or key press. */
export function onFirstGesture(doc: Document = document): (run: () => void) => () => void {
  return (run) => {
    const types = ["pointerdown", "keydown"] as const;
    const stop = () => {
      for (const type of types) doc.removeEventListener(type, fire, true);
    };
    function fire() {
      stop();
      run();
    }
    for (const type of types) doc.addEventListener(type, fire, true);
    return stop;
  };
}

/** Font files already asked for, by document, alias and address. */
const fontsAsked = new WeakMap<Document, Set<string>>();

function loadFontFile(doc: Document, alias: string, url: string): void {
  let asked = fontsAsked.get(doc);
  if (!asked) fontsAsked.set(doc, (asked = new Set()));
  const key = `${alias} ${url}`;
  if (asked.has(key) || typeof FontFace === "undefined" || !doc.fonts) return;
  asked.add(key);
  const face = new FontFace(alias, `url("${url}")`);
  doc.fonts.add(face);
  // A file that will not load leaves the next font in the part's list (Nunito), and is asked for
  // again the next time the theme is put on.
  face.load().catch(() => {
    asked.delete(key);
    doc.fonts.delete(face);
  });
}

/**
 * The theme's colours and font on the stage, or on a widget that is in a theme of its own, for the animations that use them
 * (S-A05 "Match my theme") and for the emote wall. Everything else is drawn from the theme's HTML, which has settings of its
 * own (looks/drawings.ts).
 */
export function applyStageTheme(element: HTMLElement, theme: PlayerTheme | null): void {
  const { parts, font } = themeDrawn(theme ?? plainTheme(undefined));
  const { alerts } = parts;
  const colours: Record<(typeof STAGE_COLOURS)[number], string> = {
    "--ss-font": ownFontStack(alerts.font, font),
    "--ss-accent": alerts.borderWidth > 0 ? alerts.borderColour : alerts.accent,
    "--ss-accent-2": alerts.accent,
    "--ss-card-fg": alerts.text,
    "--ss-card": alerts.colour,
  };
  for (const [name, value] of Object.entries(colours)) element.style.setProperty(name, value);
  const doc = element.ownerDocument;
  loadThemeFonts(doc, colours["--ss-font"]);
  // The theme's own font file, under the name every part that is in it asks for.
  if (theme?.own?.font) loadFontFile(doc, ownFontAlias(theme.own.font.asset), assetAddress(theme.own.font.asset));
}

const STAGE_COLOURS = ["--ss-font", "--ss-accent", "--ss-accent-2", "--ss-card-fg", "--ss-card"] as const;

/** The canvas element: sized to the view's region, scaled and centred in the page. */
export function domStage(root: HTMLElement, win: Window = window): Stage & { readonly element: HTMLElement; dispose(): void } {
  const element = root.ownerDocument.createElement("div");
  element.className = "ss-stage";
  root.append(element);
  let region: Size = { width: 1920, height: 1080 };

  const fit = () => {
    const { scale, offsetX, offsetY } = fitToViewport(region, { width: win.innerWidth, height: win.innerHeight });
    element.style.setProperty("width", `${region.width}px`);
    element.style.setProperty("height", `${region.height}px`);
    element.style.setProperty("transform", `translate(${offsetX}px, ${offsetY}px) scale(${scale})`);
  };
  win.addEventListener("resize", fit);
  fit();

  return {
    element,
    show(next) {
      if (next.width === region.width && next.height === region.height) return;
      region = { width: next.width, height: next.height };
      fit();
    },
    theme(theme) {
      applyStageTheme(element, theme);
    },
    hide(hidden) {
      // Opacity covers everything inside, whatever it says for itself, and measures stay right.
      if (hidden) element.style.setProperty("opacity", "0");
      else element.style.removeProperty("opacity");
    },
    dispose() {
      win.removeEventListener("resize", fit);
      element.remove();
    },
  };
}

/** Widget containers: absolutely placed children of the stage. */
export function domSurface(stage: HTMLElement): Surface {
  return {
    create(id, type) {
      const element = stage.ownerDocument.createElement("div");
      element.className = "ss-widget";
      element.dataset.widget = id;
      element.dataset.type = type;
      stage.append(element);
      return element;
    },
    place(element, p: Placement) {
      element.style.setProperty("left", `${p.x}px`);
      element.style.setProperty("top", `${p.y}px`);
      element.style.setProperty("width", `${p.width}px`);
      element.style.setProperty("height", `${p.height}px`);
      element.style.setProperty("z-index", String(p.layer));
      element.hidden = !p.visible;
    },
    theme(element, theme) {
      if (theme) applyStageTheme(element, theme);
      else for (const name of STAGE_COLOURS) element.style.removeProperty(name);
    },
    remove(element) {
      element.remove();
    },
    fade(element, to, ms) {
      const { style } = element;
      if (to === "done") {
        style.removeProperty("transition");
        style.removeProperty("opacity");
        return;
      }
      if (to === "hide") {
        style.setProperty("transition", "none");
        style.setProperty("opacity", "0");
        void element.offsetWidth; // drawn as nothing first, so the fade in starts from there
        return;
      }
      style.setProperty("transition", `opacity ${ms}ms ease`);
      style.setProperty("opacity", to === "out" ? "0" : "1");
    },
  };
}
