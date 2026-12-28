/**
 * A very small DOM for widget unit tests (the tests run in Node). It has only what the built-in
 * widgets use. Setting innerHTML or outerHTML, or calling insertAdjacentHTML, throws: widgets
 * must put feed text on screen as text. Not exported from the package.
 */
import { createEventBus, type EventBus } from "../events/event-bus.js";
import { createFrameLoop } from "../frames/frame-loop.js";
import type { PlacedWidget } from "../layout/layout.js";
import type { Draw } from "../looks/drawings.js";
import { createWidgetHost, type Surface } from "../widgets/host.js";
import { createWidgetRegistry } from "../widgets/registry.js";
import type { RawProps, WidgetDefinition } from "../widgets/types.js";
import { fakeFrames, fakeTimers } from "./fakes.js";

const noHtml = (): never => {
  throw new Error("widgets must not set HTML");
};

export class FakeText {
  parent: FakeElement | null = null;
  constructor(public data: string) {}
  get textContent(): string {
    return this.data;
  }
  remove(): void {
    this.parent?.detach(this);
  }
}

export type FakeChild = FakeElement | FakeText;

export class FakeElement {
  parent: FakeElement | null = null;
  readonly children: FakeChild[] = [];
  className = "";
  readonly dataset: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  readonly styles = new Map<string, string>();
  readonly listeners = new Map<string, (() => void)[]>();
  // <img> fields
  src = "";
  alt = "";
  title = "";
  decoding = "";
  draggable = true;
  hidden = false;

  constructor(
    readonly tagName: string,
    readonly ownerDocument: FakeDocument,
  ) {}

  readonly style = {
    setProperty: (name: string, value: string) => void this.styles.set(name, value),
    getPropertyValue: (name: string) => this.styles.get(name) ?? "",
    removeProperty: (name: string) => void this.styles.delete(name),
  };

  readonly classList = {
    add: (...names: string[]) => this.setClasses([...this.classes(), ...names]),
    remove: (...names: string[]) => this.setClasses(this.classes().filter((c) => !names.includes(c))),
    contains: (name: string) => this.classes().includes(name),
    toggle: (name: string, on?: boolean) => {
      const want = on ?? !this.classes().includes(name);
      if (want) this.classList.add(name);
      else this.classList.remove(name);
      return want;
    },
  };

  private classes(): string[] {
    return this.className.split(/\s+/).filter(Boolean);
  }
  private setClasses(names: string[]): void {
    this.className = [...new Set(names)].join(" ");
  }

  get textContent(): string {
    return this.children.map((c) => c.textContent).join("");
  }
  set textContent(value: string) {
    for (const child of this.children.splice(0)) child.parent = null;
    if (value !== "") this.append(new FakeText(value));
  }
  set innerHTML(_value: string) {
    noHtml();
  }
  set outerHTML(_value: string) {
    noHtml();
  }
  insertAdjacentHTML(): void {
    noHtml();
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  append(...nodes: (FakeChild | string)[]): void {
    for (const node of nodes) {
      const child = typeof node === "string" ? new FakeText(node) : node;
      child.remove();
      child.parent = this;
      this.children.push(child);
    }
  }
  prepend(...nodes: (FakeChild | string)[]): void {
    for (const node of [...nodes].reverse()) {
      const child = typeof node === "string" ? new FakeText(node) : node;
      child.remove();
      child.parent = this;
      this.children.unshift(child);
    }
  }
  insertBefore(node: FakeChild, before: FakeChild | null): void {
    node.remove();
    const index = before ? this.children.indexOf(before) : -1;
    this.children.splice(index < 0 ? this.children.length : index, 0, node);
    node.parent = this;
  }
  replaceChildren(...nodes: (FakeChild | string)[]): void {
    for (const child of this.children.splice(0)) child.parent = null;
    this.append(...nodes);
  }
  detach(child: FakeChild): void {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    child.parent = null;
  }
  remove(): void {
    this.parent?.detach(this);
  }
  replaceWith(node: FakeChild): void {
    const parent = this.parent;
    if (!parent) return;
    const index = parent.children.indexOf(this);
    node.remove();
    parent.children.splice(index, 1, node);
    node.parent = parent;
    this.parent = null;
  }
  addEventListener(type: string, listener: () => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  dispatch(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener();
  }

  /** Every element below this one, depth first. */
  all(): FakeElement[] {
    return this.children.flatMap((c) => (c instanceof FakeElement ? [c, ...c.all()] : []));
  }
  /** Elements below this one whose class list has `name`. */
  find(name: string): FakeElement[] {
    return this.all().filter((e) => e.classList.contains(name));
  }
  one(name: string): FakeElement | undefined {
    return this.find(name)[0];
  }
}

export class FakeDocument {
  readonly created: FakeElement[] = [];
  createElement(tag: string): FakeElement {
    const element = new FakeElement(tag.toLowerCase(), this);
    this.created.push(element);
    return element;
  }
  /** SVG icons: an element like any other here. */
  createElementNS(_namespace: string, tag: string): FakeElement {
    return this.createElement(tag);
  }
  createTextNode(text: string): FakeText {
    return new FakeText(text);
  }
}

/** Widget containers on a fake stage. */
export function fakeDomSurface(doc = new FakeDocument()): Surface & { stage: FakeElement; element(id: string): FakeElement | undefined } {
  const stage = doc.createElement("div");
  const asFake = (e: HTMLElement) => e as unknown as FakeElement;
  return {
    stage,
    element: (id) => stage.children.find((c): c is FakeElement => c instanceof FakeElement && c.dataset.widget === id),
    create(id, type) {
      const element = doc.createElement("div");
      element.dataset.widget = id;
      element.dataset.type = type;
      stage.append(element);
      return element as unknown as HTMLElement;
    },
    place(element, p) {
      asFake(element).style.setProperty("z-index", String(p.layer));
      asFake(element).hidden = !p.visible;
    },
    remove: (element) => asFake(element).remove(),
  };
}

/**
 * The widget host with fake timers, frames and DOM, for testing one widget type.
 * `draw`: what would draw the theme's HTML (drawn.ts); without it nothing does.
 * `emit(type, payload)` sends a feed event; `root(id)` is the widget's container.
 */
export function widgetHarness(definitions: readonly WidgetDefinition<unknown>[], draw?: Draw) {
  const timers = fakeTimers(0);
  const frameSource = fakeFrames();
  const frames = createFrameLoop(frameSource);
  const events: EventBus = createEventBus();
  const doc = new FakeDocument();
  const surface = fakeDomSurface(doc);
  const reports: string[] = [];
  const registry = createWidgetRegistry();
  for (const definition of definitions) registry.register(definition);
  const host = createWidgetHost({
    registry,
    surface,
    services: { timers, frames, events, audio: null },
    report: (m) => reports.push(m),
    ...(draw ? { draw } : {}),
  });
  let seq = 0;
  return {
    timers,
    frameSource,
    frames,
    doc,
    reports,
    host,
    place(id: string, type: string, props: RawProps = {}): void {
      const widget: PlacedWidget = { id, type, props, placement: { x: 0, y: 0, width: 800, height: 600, layer: 0, visible: true } };
      host.apply([widget]);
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
