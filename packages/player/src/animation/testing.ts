/**
 * Fakes for the animation tests (Node, no browser): a DOM with the few extra pieces the animation
 * player uses (SVG, canvas, media elements, sizes) and a Web Animations stand-in that records what
 * it was given. Not exported from the package.
 */
import { createEventBus } from "../events/event-bus.js";
import { createFrameLoop } from "../frames/frame-loop.js";
import { fakeDraw } from "../testing/drawn.js";
import { FakeDocument, FakeElement, fakeDomSurface } from "../testing/fake-dom.js";
import { fakeFrames, fakeTimers } from "../testing/fakes.js";
import { createWidgetHost } from "../widgets/host.js";
import { createWidgetRegistry } from "../widgets/registry.js";
import type { RawProps, WidgetDefinition } from "../widgets/types.js";
import type { AudioGraph } from "../audio/audio-graph.js";
import type { AlertCards } from "../looks/alert-cards.js";
import type { Animate, AnimationLike } from "./render.js";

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

export interface RecordedAnimation extends AnimationLike {
  readonly element: FakeAnimElement;
  readonly keyframes: Keyframe[];
  readonly options: KeyframeAnimationOptions;
  playing: boolean;
  cancelled: boolean;
}

/** A Web Animations stand-in: animations start playing (as element.animate does) and only record. */
export function fakeAnimator(): { animate: Animate; all: RecordedAnimation[]; live(): RecordedAnimation[] } {
  const all: RecordedAnimation[] = [];
  const animate: Animate = (element, keyframes, options) => {
    const a: RecordedAnimation = {
      element: element as unknown as FakeAnimElement,
      keyframes,
      options,
      currentTime: 0,
      playing: true,
      cancelled: false,
      play() {
        a.playing = true;
      },
      pause() {
        a.playing = false;
      },
      cancel() {
        a.cancelled = true;
        a.playing = false;
      },
    };
    all.push(a);
    return a;
  };
  return { animate, all, live: () => all.filter((a) => !a.cancelled) };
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
  const host = createWidgetHost({ registry, surface, services: { timers, frames, events, audio, cards }, report: (m) => reports.push(m), draw: drawn.draw });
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
