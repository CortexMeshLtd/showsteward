/**
 * Tests only: a few lines that stand in for the DOM the mods' page uses. dom.ts makes elements, text nodes and
 * attributes, nothing more, so what a screen draws can be read as text, typed into and pressed.
 */
import type { ModAction, ModViewData } from "@showsteward/protocol/modview";
import { afterAll, beforeAll } from "vitest";
import type { Child } from "./dom.js";
import type { Screen } from "./screen.js";
import type { Ctl, Model } from "./types.js";

export class FakeNode {
  childNodes: FakeNode[] = [];
  appendChild(child: FakeNode): FakeNode {
    this.childNodes.push(child);
    return child;
  }
  get textContent(): string {
    return this.childNodes.map((child) => child.textContent).join("");
  }
  set textContent(text: string) {
    this.childNodes.splice(0, this.childNodes.length, new FakeText(text));
  }
}
export class FakeText extends FakeNode {
  constructor(readonly data: string) {
    super();
  }
  override get textContent(): string {
    return this.data;
  }
}
export class FakeElement extends FakeNode {
  className = "";
  value = "";
  innerHTML = "";
  readonly dataset: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  readonly listeners = new Map<string, ((event: unknown) => void)[]>();
  readonly style = { props: new Map<string, string>(), setProperty: (name: string, value: string) => this.style.props.set(name, value) };
  constructor(readonly tagName: string) {
    super();
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
    if (name === "class") this.className = value;
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  addEventListener(name: string, listener: (event: unknown) => void): void {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  click(): void {
    for (const listener of this.listeners.get("click") ?? []) listener({});
  }
}

/** Puts the stand-in where dom.ts looks for the browser's, for one test file. */
export function useFakeDom(): void {
  const saved: Record<string, unknown> = {};
  beforeAll(() => {
    for (const name of ["document", "Node", "HTMLButtonElement"]) saved[name] = (globalThis as Record<string, unknown>)[name];
    Object.assign(globalThis, {
      Node: FakeNode,
      HTMLButtonElement: FakeElement,
      document: {
        createElement: (tag: string) => new FakeElement(tag.toUpperCase()),
        createElementNS: (_ns: string, tag: string) => new FakeElement(tag),
        createTextNode: (text: string) => new FakeText(text),
        getElementById: () => null,
      },
    });
  });
  afterAll(() => {
    Object.assign(globalThis, saved);
  });
}

/** Lays out what a screen gave as one element, to read and press. */
export function drawn(child: Child): FakeElement {
  const root = new FakeElement("ROOT");
  const add = (each: Child): void => {
    if (each === null || each === undefined || each === false) return;
    if (Array.isArray(each)) each.forEach(add);
    else if (each instanceof FakeNode) root.appendChild(each);
    else if (typeof each === "string" || typeof each === "number") root.appendChild(new FakeText(String(each)));
  };
  add(child);
  return root;
}
export function all(root: FakeNode, test: (element: FakeElement) => boolean): FakeElement[] {
  const found: FakeElement[] = [];
  const walk = (node: FakeNode): void => {
    if (node instanceof FakeElement && test(node)) found.push(node);
    node.childNodes.forEach(walk);
  };
  walk(root);
  return found;
}
export const words = (root: FakeNode): string => root.textContent.replace(/\s+/g, " ");
export const buttons = (root: FakeNode): FakeElement[] => all(root, (element) => element.tagName === "BUTTON");
export const buttonNamed = (root: FakeNode, name: string): FakeElement => {
  const found = buttons(root).find((each) => each.textContent.trim() === name);
  if (!found)
    throw new Error(
      `No button "${name}" among: ${buttons(root)
        .map((each) => each.textContent.trim())
        .join(" | ")}`,
    );
  return found;
};
export const enabled = (button: FakeElement): boolean => !button.attributes.has("disabled");

/** Types as a person does: one key at a time, each into the page as it is drawn by then. */
export function typeInto(page: () => FakeNode, key: string, text: string): void {
  for (const letter of text) {
    const box = all(page(), (element) => element.dataset.key === key)[0];
    if (!box) throw new Error(`No box "${key}"`);
    box.value += letter;
    for (const listener of box.listeners.get("input") ?? []) listener({ target: box });
  }
}

export interface FakePage {
  ctl: Ctl;
  /** What is on the page now: the open sheet, or the screen. */
  now: () => FakeElement;
  acted: ModAction[];
  /** The calls the mod's browser makes to Twitch, each with the line for the streamer's Activity. */
  twitch: unknown[][];
}

/** A screen as a mod with these ticks has it: drawn again as the page would, with what it sends kept. */
export function page(screen: Screen | null, ticks: string[], views: Partial<Record<ModViewData["view"], unknown>> = {}, offline = false): FakePage {
  const acted: ModAction[] = [];
  const twitch: unknown[][] = [];
  const m = {
    phone: false,
    now: 1_800_000_000_000,
    channel: "comedymonkey",
    welcome: null,
    ticks: new Set(ticks),
    views,
    link: { status: offline ? "offline" : "in" },
    offline: { loaded: true, copy: null, waiting: [], handled: [], heldError: null },
    banners: [],
    drafts: new Map<string, string>(),
    ui: new Map<string, unknown>(),
  } as unknown as Model;
  let sheet: (() => Child) | null = null;
  let shown = drawn(null);
  const redraw = (): void => {
    shown = drawn(sheet ? sheet() : screen ? screen.body(ctl) : null);
  };
  const act = (action: ModAction): Promise<boolean> => (acted.push(action), Promise.resolve(true));
  const ctl = {
    m,
    redraw,
    act,
    hold: act,
    twitch: (...call: unknown[]) => (twitch.push(call), Promise.resolve(true)),
    ask: () => Promise.resolve(null),
    openSheet: (_key: string, draw: () => Child) => {
      sheet = draw;
      redraw();
    },
    closeSheet: () => {
      sheet = null;
      redraw();
    },
    toast: () => undefined,
    draft: (key: string, initial: string) => m.drafts.get(key) ?? initial,
    setDraft: (key: string, value: string) => m.drafts.set(key, value),
    dropDrafts: (prefix: string) => {
      for (const key of [...m.drafts.keys()]) if (key.startsWith(prefix)) m.drafts.delete(key);
    },
    ui: <T>(key: string, initial: T) => (m.ui.has(key) ? (m.ui.get(key) as T) : initial),
    setUi: (key: string, value: unknown) => {
      m.ui.set(key, value);
      redraw();
    },
    dismiss: () => undefined,
  } as unknown as Ctl;
  redraw();
  return { ctl, now: () => shown, acted, twitch };
}
