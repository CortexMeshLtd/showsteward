/**
 * The closed frame an animation's HTML is drawn in when it isn't ShowSteward's own (decision 92): the streamer's, or a
 * stranger's out of a file. It is built, read and drawn by the same code as a widget's and an alert's own look (../look-frame),
 * so whatever they may hold it may, and nothing else.
 *
 * Nothing in it can run a script (../looks/closed-frame.ts), and it may ask for nothing but the media library's own files.
 * This page writes the words in it, and its clocks are this page's too.
 */
import type { LookState } from "@showsteward/protocol";
import { BASE_CSS, drawsTooMuch, readLook, withFiles } from "../look-frame/build.js";
import { playedCss } from "../look-frame/moments.js";
import { createView, type LookView } from "../look-frame/view.js";
import { closedFrameElement, openClosedFrame } from "../looks/closed-frame.js";
import { loadThemeFonts, pagePictures, type PageLook } from "../looks/page-look.js";
import type { ThemeHtml } from "../themes/theme-html.js";
import type { AssetResolver } from "./assets.js";

/** How far a card may stick out of its box and still be seen, px: its trim, a long name, a message under it. */
const ROOM = { x: 480, y: 240 };
/** The card's own page in the middle of that, which places what is in it as the page itself does for a theme's. */
const CARD_CSS = `html{position:relative;margin:${ROOM.y}px ${ROOM.x}px;width:calc(100% - ${2 * ROOM.x}px);height:calc(100% - ${2 * ROOM.y}px);contain:layout style;container-type:size}`;

export interface ClosedPageOptions {
  readonly played: "animation" | "alert";
  /** The media library's files its HTML and CSS name. */
  readonly files: readonly string[];
  readonly address: AssetResolver;
  readonly prepare?: (content: DocumentFragment) => void;
  readonly busy?: (on: boolean) => void;
}

export function createClosedPage(container: HTMLElement, { played, files, address, prepare, busy }: ClosedPageOptions): PageLook {
  const outside = container.ownerDocument;
  const frame = closedFrameElement(outside, "ss-closed");
  const [x, y] = played === "alert" ? [ROOM.x, ROOM.y] : [0, 0];
  Object.assign(frame.style, {
    ...{ position: "absolute", left: `${-x}px`, top: `${-y}px`, width: `calc(100% + ${2 * x}px)`, height: `calc(100% + ${2 * y}px)` },
    ...{ border: "0", pointerEvents: "none", colorScheme: "normal" },
  });
  const element = outside.createElement("div");
  element.className = "ss-drawn";
  Object.assign(element.style, { position: "absolute", inset: "0" });
  element.append(frame);
  container.append(element);

  /** Whole addresses: the frame's page has none of its own to go by. */
  const whole = (asset: string): string | null => {
    const url = address(asset);
    return url === null ? null : new URL(url, outside.baseURI).href;
  };
  const { protocol, origin } = new URL(whole("a.png") ?? "about:blank");
  const from = origin === "null" ? protocol : origin;
  const { doc, win } = openClosedFrame(frame, { pictures: from, media: from, fonts: from });
  const { documentElement: root, body } = doc;
  const places = new Map(files.map((name) => [name, whole(name)] as const).filter((place): place is readonly [string, string] => place[1] !== null));
  const sheet = (css: string): CSSStyleSheet => {
    const made = new win.CSSStyleSheet();
    made.replaceSync(css);
    return made;
  };
  let view: LookView | null = null;
  const fonts = (style: LookState["style"]): void => loadThemeFonts(doc, Object.values(style).join(), whole);

  return {
    element,
    root,
    view: () => view,
    use(html: ThemeHtml) {
      view?.moments?.rest();
      view?.end();
      const css = withFiles(html.css, places);
      doc.adoptedStyleSheets = [BASE_CSS + (played === "alert" ? CARD_CSS : "") + playedCss(played), css].map(sheet);
      const content = readLook(html.html, files, doc, { file: (name) => places.get(name) ?? null, css: (text) => withFiles(text, places) });
      // It was checked when it came in. This holds if the check missed something.
      if (drawsTooMuch(content, html.css)) content.replaceChildren();
      prepare?.(content);
      body.className = "";
      root.removeAttribute("style");
      view = createView({ root, body, animations: () => doc.getAnimations() }, content, {
        played: true,
        // Timers are this page's: the frame, which may run nothing, has none that go off.
        win: outside.defaultView!,
        pictures: pagePictures(doc),
        ...(busy ? { busy } : {}),
      });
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
    place: (name, placed) => void view?.place(name, placed),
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
