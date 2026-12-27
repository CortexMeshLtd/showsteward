/**
 * Browser versions of the player's ports. Thin on purpose: the logic they serve is tested with
 * fakes; these are checked in a real browser.
 */
import { builtInFont, OWN_THEME_PARTS, ownFontAlias, ownThemeCssVars, type PlayerTheme } from "@showsteward/protocol";
import { fitToViewport, type Placement, type Size } from "./layout/layout.js";
import type { Stage } from "./player.js";
import type { FrameSource, OpenSocket, Timers, Visibility } from "./ports.js";
import type { Surface } from "./widgets/host.js";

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

/**
 * S-O01: the theme's accent and font on the stage element. player.css reads `--ss-theme-accent`
 * (each look's own accent when it is not set) and `data-font` (a font list of the page's own).
 */
export function applyStageTheme(element: HTMLElement, theme: PlayerTheme | null): void {
  if (theme?.accent) element.style.setProperty("--ss-theme-accent", theme.accent);
  else element.style.removeProperty("--ss-theme-accent");
  if (theme && theme.font !== "theme") element.dataset.font = theme.font;
  else delete element.dataset.font;
  if (theme) element.dataset.theme = theme.look;
  else delete element.dataset.theme;
  applyOwnTheme(element, theme?.own ?? null);
}

/** The custom properties an own theme set last time, so a change or a switch back clears them. */
const ownProperties = new WeakMap<HTMLElement, readonly string[]>();
/** Font files already asked for, by alias and address. */
const fontsAsked = new Set<string>();

function loadFontFile(doc: Document, alias: string, url: string, descriptors: FontFaceDescriptors = {}): void {
  const key = `${alias} ${url}`;
  if (fontsAsked.has(key) || typeof FontFace === "undefined" || !doc.fonts) return;
  fontsAsked.add(key);
  const face = new FontFace(alias, `url("${url}")`, descriptors);
  doc.fonts.add(face);
  // A file that will not load leaves the next font in the part's list (Nunito), and is asked for
  // again the next time the theme is put on.
  face.load().catch(() => {
    fontsAsked.delete(key);
    doc.fonts.delete(face);
  });
}

/**
 * Decision 37: a theme of the streamer's own. Its parts' styles go on the stage as the custom
 * properties player.css reads under `[data-own-theme]` (the same ones the window's previews use,
 * from ownThemeCssVars); its picture and font come from /assets/<id> on this page's own server.
 */
export function applyOwnTheme(element: HTMLElement, own: PlayerTheme["own"] | null): void {
  for (const name of ownProperties.get(element) ?? []) element.style.removeProperty(name);
  if (!own) {
    ownProperties.delete(element);
    delete element.dataset.ownTheme;
    return;
  }
  const assetUrl = (id: string): string => `/assets/${encodeURIComponent(id)}`;
  const vars = ownThemeCssVars(own, { px: (n) => `${n}px`, asset: assetUrl });
  for (const [name, value] of Object.entries(vars)) element.style.setProperty(name, value);
  ownProperties.set(element, Object.keys(vars));
  element.dataset.ownTheme = "";
  const doc = element.ownerDocument;
  if (own.font) loadFontFile(doc, ownFontAlias(own.font.asset), assetUrl(own.font.asset));
  if (OWN_THEME_PARTS.some((p) => own.parts[p].font === "bungee")) {
    const bungee = builtInFont("bungee");
    if (bungee?.asset) loadFontFile(doc, "ss-builtin-bungee", assetUrl(bungee.asset), { weight: "400", style: "normal" });
  }
}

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
  const themed = new WeakMap<HTMLElement, HTMLElement>();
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
    remove(element) {
      themed.get(element)?.remove();
      element.remove();
    },
    theme(element, theme) {
      // In a stage of its own, so the theme's rules and colours start again from there.
      let own = themed.get(element);
      if (!own) {
        if (theme === null) return;
        own = stage.ownerDocument.createElement("div");
        element.before(own);
        // Keeps a look's frame that is already in it, which append would load again.
        if ("moveBefore" in own) (own as HTMLElement & { moveBefore(node: Node, child: Node | null): void }).moveBefore(element, null);
        else (own as HTMLElement).append(element);
        themed.set(element, own);
      }
      own.className = theme ? "ss-stage" : "";
      applyStageTheme(own, theme);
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
