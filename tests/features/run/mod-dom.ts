/**
 * The little of a browser's page that the mod view's own script draws on (apps/relay/src/modview-page/client): elements with their
 * words, attributes and listeners. It lays nothing out, so sizes and colours are not to be seen here.
 */
type Listener = (event: PageEvent) => void;
export interface PageEvent {
  type: string;
  target: unknown;
  currentTarget: unknown;
  key?: string;
  pointerId?: number;
  preventDefault(): void;
  stopPropagation(): void;
}
/** Anything that can be listened to: the window as well. */
export class Heard {
  readonly listeners: { type: string; listener: Listener; first: boolean }[] = [];
  addEventListener(type: string, listener: Listener, options?: { capture?: boolean } | boolean): void {
    this.listeners.push({ type, listener, first: typeof options === "object" ? options.capture === true : options === true });
  }
  hears(event: PageEvent, first: boolean): void {
    for (const each of [...this.listeners]) {
      if (each.type !== event.type || each.first !== first) continue;
      event.currentTarget = this;
      each.listener(event);
    }
  }
}

export class PageNode extends Heard {
  parentNode: PageNode | null = null;
  childNodes: PageNode[] = [];
  appendChild(child: PageNode): PageNode {
    if (child.parentNode) child.parentNode.childNodes = child.parentNode.childNodes.filter((one) => one !== child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  replaceChildren(): void {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
  }
  get textContent(): string {
    return this.childNodes.map((child) => child.textContent).join("");
  }
  set textContent(text: string) {
    this.replaceChildren();
    this.appendChild(new PageText(text));
  }
  contains(node: PageNode | null): boolean {
    for (let each = node; each; each = each.parentNode) if (each === this) return true;
    return false;
  }
  /** Each element in it, as they stand. */
  *all(): Generator<PageElement> {
    for (const child of this.childNodes) {
      if (child instanceof PageElement) yield child;
      yield* child.all();
    }
  }
  querySelectorAll(selector: string): PageElement[] {
    return [...this.all()].filter((element) => element.matches(selector));
  }
  querySelector(selector: string): PageElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}
class PageText extends PageNode {
  constructor(private readonly text: string) {
    super();
  }
  override get textContent(): string {
    return this.text;
  }
}

const inAttribute = (name: string): string => `data-${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
export class PageElement extends PageNode {
  readonly tagName: string;
  readonly attributes = new Map<string, string>();
  readonly styles = new Map<string, string>();
  readonly style = { setProperty: (name: string, value: string): void => void this.styles.set(name, value) };
  /** The box's own, once somebody typed in it. */
  value = "";
  hidden = false;
  innerHTML = "";
  scrollTop = 0;
  readonly scrollHeight = 0;
  readonly clientHeight = 0;
  selectionStart: number | null = null;
  selectionEnd: number | null = null;
  readonly dataset = new Proxy(
    {},
    {
      get: (_, name: string) => this.attributes.get(inAttribute(name)),
      set: (_, name: string, value: string) => (this.attributes.set(inAttribute(name), value), true),
    },
  );
  constructor(
    tag: string,
    private readonly page: PageDocument,
  ) {
    super();
    this.tagName = tag.toUpperCase();
  }
  get className(): string {
    return this.attributes.get("class") ?? "";
  }
  set className(name: string) {
    this.attributes.set("class", name);
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  toggleAttribute(name: string, on: boolean): void {
    if (on) this.attributes.set(name, "");
    else this.attributes.delete(name);
  }
  get disabled(): boolean {
    return this.attributes.has("disabled");
  }
  set disabled(on: boolean) {
    this.toggleAttribute("disabled", on);
  }
  /** "button", "[data-key]", ".toast" or `button[data-key="chat.box"]`. */
  matches(selector: string): boolean {
    const [, tag = "", rest = ""] = /^([a-z]*)(.*)$/s.exec(selector)!;
    if (tag && this.tagName !== tag.toUpperCase()) return false;
    const parts = rest.match(/\.[\w-]+|\[[\w-]+(?:="[^"]*")?\]/g) ?? [];
    if (parts.join("") !== rest) throw new Error(`mod-dom.ts can't look for "${selector}"`);
    return parts.every((part) => {
      if (part.startsWith(".")) return this.className.split(" ").includes(part.slice(1));
      const [, name = "", value] = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(part)!;
      return value === undefined ? this.attributes.has(name) : this.attributes.get(name) === value;
    });
  }
  closest(selector: string): PageElement | null {
    if (this.matches(selector)) return this;
    for (let each = this.parentNode; each; each = each.parentNode) if (each instanceof PageElement && each.matches(selector)) return each;
    return null;
  }
  focus(): void {
    this.page.activeElement = this;
  }
  setSelectionRange(start: number, end: number): void {
    [this.selectionStart, this.selectionEnd] = [start, end];
  }
  setPointerCapture(): void {
    // A finger that slides off the button still holds it: nothing here slides.
  }
}

export class PageDocument extends PageNode {
  title = "";
  activeElement: PageElement | null = null;
  readonly body = new PageElement("body", this);
  constructor() {
    super();
    this.appendChild(this.body);
  }
  createElement(tag: string): PageElement {
    return new PageElement(tag, this);
  }
  createElementNS(_: string, tag: string): PageElement {
    return new PageElement(tag, this);
  }
  createTextNode(text: string): PageNode {
    return new PageText(text);
  }
  getElementById(id: string): PageElement | null {
    return [...this.all()].find((element) => element.getAttribute("id") === id) ?? null;
  }
}

/** A person does this to an element: the window hears it first, then the element and what it is in. */
export function happensTo(window: Heard, element: PageElement, type: string, more: Partial<PageEvent> = {}): void {
  let goesOn = true;
  const event: PageEvent = {
    ...{ type, target: element, currentTarget: null, pointerId: 1 },
    ...more,
    preventDefault: () => undefined,
    stopPropagation: () => void (goesOn = false),
  };
  const way: PageNode[] = [];
  for (let each: PageNode | null = element; each; each = each.parentNode) way.push(each);
  window.hears(event, true);
  for (const each of [...way].reverse()) if (goesOn) each.hears(event, true);
  for (const each of way) if (goesOn) each.hears(event, false);
  if (goesOn) window.hears(event, false);
}

const kindOf = (tag: string): { [Symbol.hasInstance]: (it: unknown) => boolean } => ({
  [Symbol.hasInstance]: (it) => it instanceof PageElement && it.tagName === tag,
});
/** The names the script asks for with `instanceof`. */
export const KINDS = {
  Node: PageNode,
  HTMLElement: PageElement,
  HTMLButtonElement: kindOf("BUTTON"),
  HTMLInputElement: kindOf("INPUT"),
  HTMLTextAreaElement: kindOf("TEXTAREA"),
};
