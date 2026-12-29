/**
 * Draws a theme's HTML on the overlay page itself (decision 91): every widget and alert that has none of the streamer's own
 * over it. It is a page of its own in a shadow root, so nothing of the overlay's styles reaches it and a theme can use any
 * name it likes, and it is drawn by the same view as a look in a closed frame (../look-frame/view.ts).
 *
 * It is only ever given ShowSteward's own HTML (../themes): a streamer's, which may be anybody's, stays in its frame.
 */
import type { LookPiece, LookPlay, LookState, LookType } from "@showsteward/protocol";
import { themeFontAlias, themeFontsIn } from "@showsteward/protocol";
import { BASE_CSS, readLook } from "../look-frame/build.js";
import { PICTURE_IN } from "../look-frame/fit-box.js";
import { playedCss } from "../look-frame/moments.js";
import { afterPicture, PICTURE_CSS, pictureClass, standIn, type FramePictures } from "../look-frame/pictures.js";
import { createView, type LookView } from "../look-frame/view.js";
import type { ThemeHtml } from "../themes/theme-html.js";

/** Around the page: it fills its widget, and inherits nothing from the overlay. */
const HOST_CSS = ":host{all:initial;display:block;position:absolute;inset:0}html{display:block;container-type:size}.ss-piece{display:contents}";
/**
 * In ShowSteward's own windows, for someone who has turned animations off on this PC (--ss-calm, the desktop app's preview-player.ts): what
 * comes and goes does so at once, and nothing else moves. Never in OBS: what viewers see is the streamer's choice.
 */
const CALM_CSS =
  "@container style(--ss-calm:1){*,::before,::after{animation-duration:1ms!important;animation-delay:0s!important;animation-iteration-count:1!important;transition-duration:1ms!important}}";

/** The page may ask for a picture itself, from the Core's own server. Until it is in, and if it never comes, its words are there. */
export function pagePictures(doc: Document): FramePictures {
  const words = (piece: Exclude<LookPiece, string>): Node => {
    if (!piece.badge) return doc.createTextNode(piece.text);
    const mark = doc.createElement("span");
    mark.className = pictureClass(piece);
    mark.textContent = piece.text;
    return mark;
  };
  return {
    node(piece) {
      if (typeof piece === "string") return doc.createTextNode(piece);
      const { picture, text, after } = piece;
      if (piece.emoji || (piece.alone && picture === undefined)) return standIn(doc, piece);
      if (picture === undefined) return words(piece);
      if (piece.alone) {
        const img = doc.createElement("img");
        img.className = pictureClass(piece);
        img.alt = text;
        img.decoding = "async";
        img.draggable = false;
        img.addEventListener("error", () => img.replaceWith(standIn(doc, piece)), { once: true });
        img.src = picture;
        return img;
      }
      const holder = doc.createElement("span");
      holder.className = "ss-piece";
      holder.append(words(piece));
      const img = doc.createElement("img");
      img.className = pictureClass(piece);
      // A cheer's amount is written beside its picture, so it isn't said twice.
      img.alt = after !== undefined && text.endsWith(after) && text.length > after.length ? text.slice(0, -after.length) : text;
      img.decoding = "async";
      const show = (): void => {
        holder.replaceChildren(img, ...afterPicture(doc, after));
        holder.dispatchEvent(new Event(PICTURE_IN));
      };
      img.addEventListener("load", show, { once: true });
      img.addEventListener("error", () => holder.replaceWith(words(piece)), { once: true });
      img.src = picture;
      if (img.complete && img.naturalWidth > 0) show();
      return holder;
    },
    add: () => undefined,
    missing: () => undefined,
    forget: () => undefined,
  };
}

/** Fonts of ShowSteward's own already asked for on a page. */
const asked = new WeakMap<Document, Set<string>>();
/** Loads the fonts named in a list, once each. `addressOf`: null for one that can't be had. */
export function loadThemeFonts(
  doc: Document,
  list: string,
  addressOf: (asset: string) => string | null = (asset) => `/assets/${encodeURIComponent(asset)}`,
): void {
  // The page's own: one of another page's isn't always taken.
  const { FontFace } = (doc.defaultView ?? {}) as Partial<typeof globalThis>;
  let known = asked.get(doc);
  if (!known) asked.set(doc, (known = new Set()));
  for (const font of themeFontsIn(list)) {
    if (known.has(font.id) || !FontFace) continue;
    known.add(font.id);
    for (const { asset, weight, style, range } of font.files) {
      const address = addressOf(asset);
      if (address === null) continue;
      // The browser fetches each only when there are letters on the page for it to draw.
      doc.fonts.add(new FontFace(themeFontAlias(font.id), `url("${address}")`, { weight, style, display: "block", ...(range ? { unicodeRange: range } : {}) }));
    }
  }
}

const sheets = new WeakMap<Window, Map<string, CSSStyleSheet>>();
/** One sheet for each theme's CSS, however many widgets it is on. */
function sheetOf(win: Window & typeof globalThis, css: string): CSSStyleSheet {
  let made = sheets.get(win);
  if (!made) sheets.set(win, (made = new Map<string, CSSStyleSheet>()));
  let sheet = made.get(css);
  if (!sheet) {
    sheet = new win.CSSStyleSheet();
    sheet.replaceSync(css);
    made.set(css, sheet);
  }
  return sheet;
}

export interface PageLook {
  readonly element: HTMLElement;
  /** The page inside it. */
  readonly root: HTMLElement;
  /** What it is drawn by, once it has any HTML. */
  view(): LookView | null;
  /** Another theme's HTML. What was said is said again in it, and none of it is new. */
  use(html: ThemeHtml): void;
  show(state: LookState, quiet?: boolean): void;
  style(style: LookState["style"]): void;
  vars(vars: LookState["vars"]): void;
  /** An element of the widget's own, such as a video, where the HTML has this value, whichever HTML that is by now. Null takes it away. */
  place(name: string, element: HTMLElement | null): void;
  play(play: LookPlay): void;
  seek(at: number, held: boolean): void;
  leave(): void;
  readonly rest: () => void;
  remove(): void;
}

export interface PageLookOptions {
  /** One that is played moment by moment, and which of them it is. */
  readonly played?: LookType | "animation" | undefined;
  /** For a page that isn't the overlay's (../theme-page, the Studio): CSS before the theme's, and where fonts and pictures come from. */
  readonly css?: string;
  readonly fonts?: (list: string) => void;
  readonly pictures?: FramePictures;
  /** For what is in its HTML beside a look's own values, before any of it is on the page. */
  readonly prepare?: (content: DocumentFragment) => void;
  /** Round a change that comes by itself. */
  readonly busy?: (on: boolean) => void;
}

export function createPageLook(container: HTMLElement, { played, css = "", fonts: load, pictures, prepare, busy }: PageLookOptions = {}): PageLook {
  const doc = container.ownerDocument;
  const win = doc.defaultView as Window & typeof globalThis;
  const element = doc.createElement("div");
  element.className = "ss-drawn";
  const shadow = element.attachShadow({ mode: "open" });
  const root = doc.createElement("html");
  const body = doc.createElement("body");
  root.append(body);
  shadow.append(root);
  container.append(element);
  let view: LookView | null = null;
  let used: ThemeHtml | null = null;
  const live = new Map<string, HTMLElement>();
  const loadFonts = load ?? ((list) => loadThemeFonts(doc, list));
  const fonts = (style: LookState["style"]): void => loadFonts(Object.values(style).join());

  return {
    element,
    root,
    view: () => view,
    use(html) {
      if (used === html) return;
      used = html;
      const last = view?.last();
      view?.moments?.rest();
      view?.end();
      shadow.adoptedStyleSheets = [HOST_CSS + BASE_CSS + PICTURE_CSS + CALM_CSS + (played ? playedCss(played) : "") + css, html.css].map((sheet) =>
        sheetOf(win, sheet),
      );
      body.className = "";
      root.removeAttribute("style");
      const content = readLook(html.html, [], doc);
      prepare?.(content);
      view = createView({ root, body, animations: () => shadow.getAnimations() }, content, {
        played: played !== undefined,
        ...(busy ? { busy } : {}),
        win,
        pictures: pictures ?? pagePictures(doc),
      });
      for (const [name, placed] of live) view.place(name, placed);
      if (!last || played) return;
      // Where it had got to is from when it was said: the widget says it afresh straight after this.
      const { start: _start, lists, ...rest } = last;
      const untold = Object.fromEntries(Object.entries(lists).map(([name, items]) => [name, items.map(({ turn: _turn, ...item }) => item)]));
      view.show({ ...rest, lists: untold, pulse: [] }, true);
    },
    show(state, quiet) {
      fonts(state.style);
      view?.show(state, quiet);
    },
    style(style) {
      fonts(style);
      view?.style(style);
    },
    vars: (vars) => view?.vars(vars),
    place(name, placed) {
      if (placed) live.set(name, placed);
      else {
        // It may be in HTML that has no place for it.
        live.get(name)?.remove();
        live.delete(name);
      }
      view?.place(name, placed);
    },
    play(play) {
      fonts(play.state.style);
      view?.play(play);
    },
    seek: (at, held) => view?.moments?.seek(at, held),
    leave: () => view?.moments?.leave(),
    rest: () => view?.rest(),
    remove() {
      view?.moments?.rest();
      view?.end();
      element.remove();
    },
  };
}
