/**
 * Fakes for the animation tests (Node, no browser): a DOM with the few extra pieces the animation
 * player uses (SVG, canvas, media elements, sizes) and a stand-in for the page that draws its HTML, which
 * keeps what it was told. Not exported from the package.
 */
import type { LookPlay, LookState } from "@showsteward/protocol";
import { createEventBus } from "../events/event-bus.js";
import { createFrameLoop } from "../frames/frame-loop.js";
import { fakeDraw } from "../testing/drawn.js";
import { FakeDocument, FakeElement, fakeDomSurface, FakeText } from "../testing/fake-dom.js";
import { fakeFrames, fakeTimers } from "../testing/fakes.js";
import { createWidgetHost } from "../widgets/host.js";
import { createWidgetRegistry } from "../widgets/registry.js";
import type { RawProps, WidgetDefinition } from "../widgets/types.js";
import type { AudioGraph } from "../audio/audio-graph.js";
import type { AlertCards } from "../looks/alert-cards.js";
import type { Looks } from "../looks/looks.js";
import type { ThemeHtml } from "../themes/theme-html.js";
import type { DrawPage } from "./html-page.js";

export class FakeCanvasContext {
  readonly calls: string[] = [];
  globalAlpha = 1;
  fillStyle: string | CanvasGradient | CanvasPattern = "#000";
  strokeStyle: string | CanvasGradient | CanvasPattern = "#000";
  lineWidth = 1;
  lineCap: CanvasLineCap = "butt";
  private log = (name: string) => () => void this.calls.push(name);
  setTransform = this.log("setTransform");
  clearRect = this.log("clearRect");
  fillRect = this.log("fillRect");
  beginPath = this.log("beginPath");
  closePath = this.log("closePath");
  moveTo = this.log("moveTo");
  lineTo = this.log("lineTo");
  bezierCurveTo = this.log("bezierCurveTo");
  arc = this.log("arc");
  fill = this.log("fill");
  stroke = this.log("stroke");
  save = this.log("save");
  restore = this.log("restore");
  translate = this.log("translate");
  rotate = this.log("rotate");
}

export class FakeAnimElement extends FakeElement {
  namespace: string | null = null;
  clientWidth = 0;
  clientHeight = 0;
  /** Text measures charWidth px a character when the document sets it (layout tests); else 0, unmeasured. */
  get scrollWidth(): number {
    const doc = this.ownerDocument as FakeAnimDocument;
    return doc.charWidth * this.textContent.length;
  }
  readonly offsetHeight = 0;
  readonly offsetWidth = 0;
  width = 0;
  height = 0;
  // media
  currentTime = 0;
  duration = Number.NaN;
  volume = 1;
  muted = false;
  loop = false;
  playsInline = false;
  preload = "";
  paused = true;
  readonly context = new FakeCanvasContext();
  play(): Promise<void> {
    this.paused = false;
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
  }
  getContext(): FakeCanvasContext {
    return this.context;
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  load(): void {
    this.currentTime = 0;
  }
  removeEventListener(type: string, listener: () => void): void {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((l) => l !== listener),
    );
  }
  get parentElement(): FakeElement | null {
    return this.parent;
  }
  /** Simple selectors only: ".class" and ".class[data-key="value"]". */
  querySelectorAll(selector: string): FakeElement[] {
    const m = /^\.([\w-]+)(?:\[data-([\w-]+)="([^"]*)"\])?$/.exec(selector);
    if (!m) throw new Error(`The fake DOM does not read the selector ${selector}`);
    const [, name, key, value] = m;
    return this.all().filter((e) => e.classList.contains(name!) && (key === undefined || e.dataset[key] === value));
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

export class FakeAnimDocument extends FakeDocument {
  charWidth = 0;
  override createElement(tag: string): FakeAnimElement {
    const element = new FakeAnimElement(tag.toLowerCase(), this);
    this.created.push(element);
    return element;
  }
  override createElementNS(namespace: string, tag: string): FakeAnimElement {
    const element = this.createElement(tag);
    element.namespace = namespace;
    return element;
  }
}

/** An element of a page's HTML: what it says of itself is read both ways, as a browser has it. */
class FakePageElement extends FakeAnimElement {
  readonly said: { readonly name: string; readonly value: string }[] = [];
  hasAttribute(name: string): boolean {
    return this.said.some((a) => a.name === name);
  }
  toggleAttribute(name: string, on: boolean): void {
    const at = this.said.findIndex((a) => a.name === name);
    if (on && at < 0) this.said.push({ name, value: "" });
    else if (!on && at >= 0) this.said.splice(at, 1);
  }
  override querySelectorAll(selector: string): FakeElement[] {
    const attribute = /^\[([\w-]+)\]$/.exec(selector)?.[1];
    return this.all().filter((e) => (attribute ? e instanceof FakePageElement && e.hasAttribute(attribute) : e.tagName === selector));
  }
}

/** One page of HTML as the player had it drawn, and what it was told. */
export interface DrawnPage {
  readonly html: ThemeHtml;
  readonly played: "animation" | "alert";
  readonly closed: boolean;
  /** The element it is drawn in. */
  readonly box: FakeElement;
  readonly plays: LookPlay[];
  readonly said: LookState[];
  left: number;
  removed: boolean;
  /** The words that can be seen, an element's each. */
  words(): string[];
}

/**
 * Stands in for the page's drawing of an animation's HTML, which needs a browser: it keeps what the page is told, and reads
 * the HTML far enough to say which words are in it. Nothing is laid out, and no CSS runs.
 */
export function fakePages(): { readonly draw: DrawPage; readonly all: DrawnPage[]; live(): DrawnPage[]; last(): DrawnPage } {
  const all: DrawnPage[] = [];
  const draw: DrawPage = (container, { html, played, closed, prepare }) => {
    const box = container as unknown as FakeElement;
    const doc = box.ownerDocument;
    const element = doc.createElement("div");
    const root = new FakePageElement("html", doc);
    element.append(root);
    box.append(element);
    let open: FakeElement = root;
    for (const [, close, name, attributes = "", text] of html.html.matchAll(/<!--[^]*?(?:-->|$)|<(\/?)([a-z][\w-]*)([^>]*)>|([^<]+)/gi)) {
      if (text !== undefined) open.append(text);
      else if (name === undefined)
        continue; // What was said beside it.
      else if (close) open = open.parent ?? root;
      else {
        const made = new FakePageElement(name.toLowerCase(), doc);
        for (const [, attribute, value = ""] of attributes.matchAll(/([\w-]+)(?:\s*=\s*"([^"]*)")?/g)) {
          made.said.push({ name: attribute!, value });
          if (attribute!.startsWith("data-")) made.dataset[attribute!.slice(5)] = value;
        }
        Object.defineProperty(made, "attributes", { value: made.said });
        open.append(made);
        if (!/\/$/.test(attributes) && !/^(?:img|br|hr|input)$/.test(made.tagName)) open = made;
      }
    }
    const texts = (from: FakeElement): FakeText[] => from.children.flatMap((c) => (c instanceof FakeText ? [c] : texts(c)));
    const content = root as unknown as { ownerDocument: unknown };
    Object.assign(doc, {
      createTreeWalker: () => {
        const left = texts(root);
        return { nextNode: () => left.shift() ?? null };
      },
    });
    prepare(content as unknown as DocumentFragment);
    const seen = (e: FakeElement | null): boolean => e === null || (!(e instanceof FakePageElement && e.hasAttribute("data-blank")) && seen(e.parent));
    const page: DrawnPage = {
      ...{ html, played, closed, box, plays: [], said: [], left: 0, removed: false },
      words: () =>
        texts(root)
          .filter((t) => seen(t.parent))
          .map((t) =>
            t.data
              .replace(/\{([\w-]+)\}/g, (_, name: string) => page.said.at(-1)?.texts[name] ?? "")
              .replace(/\s+/g, " ")
              .trim(),
          )
          .filter(Boolean),
    };
    all.push(page);
    return {
      element: element as unknown as HTMLElement,
      root: root as unknown as HTMLElement,
      view: () => null,
      ...{ use: () => undefined, style: () => undefined, seek: () => undefined, rest: () => undefined, vars: () => undefined, place: () => undefined },
      show: (state) => void page.said.push(state),
      play(play) {
        page.plays.push(play);
        page.said.push(play.state);
      },
      leave: () => void page.left++,
      remove() {
        page.removed = true;
        element.remove();
      },
    };
  };
  const live = () => all.filter((p) => !p.removed);
  return { draw, all, live, last: () => live().at(-1)! };
}

/** A container element, sized like a widget box. */
export function fakeContainer(width = 1920, height = 1080, doc = new FakeAnimDocument()): FakeAnimElement {
  const element = doc.createElement("div");
  element.clientWidth = width;
  element.clientHeight = height;
  return element;
}

/** The widget host with the animation DOM, fake timers and fake frames; no audio unless one is given. */
export function animationWidgetHarness(
  definitions: readonly WidgetDefinition<unknown>[],
  options: {
    audio?: (timers: ReturnType<typeof fakeTimers>) => AudioGraph;
    /** Draws alerts' own looks (decision 72). */
    cards?: (timers: ReturnType<typeof fakeTimers>) => AlertCards;
    /** Lays the streamer's own HTML over the theme's (decision 72). */
    looks?: (timers: ReturnType<typeof fakeTimers>) => Looks;
  } = {},
) {
  const timers = fakeTimers(0);
  const frameSource = fakeFrames();
  const frames = createFrameLoop(frameSource);
  const events = createEventBus();
  const doc = new FakeAnimDocument();
  const surface = fakeDomSurface(doc);
  const reports: string[] = [];
  const registry = createWidgetRegistry();
  for (const definition of definitions) registry.register(definition);
  const audio = options.audio?.(timers) ?? null;
  const cards = options.cards?.(timers) ?? null;
  const drawn = fakeDraw();
  const looks = options.looks?.(timers);
  const host = createWidgetHost({
    ...{ registry, surface, services: { timers, frames, events, audio, cards }, report: (m: string) => void reports.push(m), draw: drawn.draw },
    ...(looks ? { cover: (...a: Parameters<Looks["cover"]>) => looks.cover(...a) } : {}),
  });
  let seq = 0;
  return {
    /** What the theme's HTML is told, by the element it is drawn in. */
    drawn,
    doc,
    audio,
    cards,
    timers,
    frameSource,
    frames,
    reports,
    host,
    place(id: string, type: string, props: RawProps = {}): void {
      host.apply([{ id, type, props, placement: { x: 0, y: 0, width: 1920, height: 1080, layer: 0, visible: true } }]);
    },
    emit(type: string, payload: unknown): void {
      events.emit({ id: `e${++seq}`, type, timestamp: timers.now(), source: "overlay", payload });
    },
    root(id: string): FakeElement {
      const element = surface.element(id);
      if (!element) throw new Error(`no widget ${id}`);
      return element;
    },
  };
}
