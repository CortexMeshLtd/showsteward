/**
 * Builds a look from its HTML inside the closed frame: a copy made element by element, holding only what the lists in
 * `@showsteward/protocol/widget-look-rules` allow. The checker in the Core has refused the rest already; this holds when it
 * hasn't. Live values go in as the text of text nodes, so whatever a viewer is called stays words: nothing they hold is
 * ever read as HTML or CSS, or for another value's name.
 *
 * An exported theme page draws its looks with this too (../theme-page/widget-looks.ts). Its files have other addresses there.
 */
import { readCss } from "@showsteward/protocol/look-text";
import {
  LOOK_ELEMENTS,
  LOOK_LIMITS,
  LOOK_PAINT_ATTRIBUTES,
  LOOK_SVG_ELEMENTS,
  LOOK_VALUE,
  lookAttributeAllowed,
  lookPaintAllowed,
  LOOK_LEAVING_MS,
  type LookItem,
  type LookLine,
  type LookPiece,
  type LookValues,
} from "@showsteward/protocol/widget-look-rules";
import type { FramePictures } from "./pictures.js";

const HTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";

/** The frame's page, before a look's own CSS. */
export const BASE_CSS = "html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}@layer ss{span.ss-line{display:block}}";

/** Where a look's files are, for a page that doesn't have them beside it. */
export interface FilePlaces {
  /** A picture's address; null leaves it out. */
  file(name: string): string | null;
  /** CSS with its files' addresses in it. */
  css(text: string): string;
}
const BESIDE: FilePlaces = { file: (name) => name, css: (text) => text };

/** The CSS with each `url(lava.png)` naming the file's address instead. Every other word stays as it is. */
export function withFiles(css: string, addresses: ReadonlyMap<string, string>): string {
  if (addresses.size === 0) return css;
  let out = "";
  let from = 0;
  let inUrl = false;
  for (const token of readCss(css)) {
    const address = token.kind === "address" || (token.kind === "string" && inUrl) ? addresses.get(token.text) : undefined;
    inUrl = token.kind === "function" && (token.text === "url" || token.text === "src");
    if (address === undefined) continue;
    // To the end of the name as it is written, with the quotes it may have.
    const quote = token.kind === "string" ? css[token.at] : null;
    let end = token.at + (quote ? 1 : 0);
    while (end < css.length && css[end] !== (quote ?? ")")) end += css[end] === "\\" ? 2 : 1;
    out += `${css.slice(from, token.at)}"${address}"`;
    from = quote ? end + 1 : end;
  }
  return out + css.slice(from);
}

/** A copy of one element's children with only what a look may hold. `files`: the pictures it may name. */
function copyChildren(from: Node, to: Node, doc: Document, files: ReadonlySet<string>, at: FilePlaces, room: { left: number }, depth: number): void {
  for (const node of from.childNodes) {
    if (node.nodeType === 3) {
      to.appendChild(doc.createTextNode((node as Text).data));
      continue;
    }
    if (node.nodeType !== 1) continue;
    const element = node as Element;
    const name = element.localName.toLowerCase();
    const svg = element.namespaceURI === SVG;
    // Anything not listed goes with everything inside it.
    if (!(svg ? LOOK_SVG_ELEMENTS : LOOK_ELEMENTS).has(name) || (!svg && element.namespaceURI !== HTML)) continue;
    if (room.left <= 0 || depth > LOOK_LIMITS.depth) continue;
    room.left--;
    const copy = doc.createElementNS(svg ? SVG : HTML, element.localName);
    for (const { name: raw, value } of element.attributes) {
      const attribute = raw.toLowerCase();
      if (!lookAttributeAllowed(name, attribute)) continue;
      if (LOOK_PAINT_ATTRIBUTES.has(attribute) && !lookPaintAllowed(value)) continue;
      if (name === "img" && attribute === "src") {
        const address = files.has(value.trim()) ? at.file(value.trim()) : null;
        if (address !== null) copy.setAttribute(raw, address);
      }
      // Not as an attribute: a page whose policy has no 'unsafe-inline' lets nobody set that one.
      else if (attribute === "style") (copy as HTMLElement).style.cssText = at.css(value);
      else copy.setAttribute(raw, value);
    }
    copyChildren(element, copy, doc, files, at, room, depth + 1);
    to.appendChild(copy);
  }
}

/** The look's HTML as elements of `doc`, not in the page yet. Read by a parser that runs and loads nothing. */
export function readLook(html: string, files: readonly string[], doc: Document, at = BESIDE): DocumentFragment {
  const inert = new DOMParser().parseFromString(html, "text/html");
  const out = doc.createDocumentFragment();
  copyChildren(inert.body, out, doc, new Set(files), at, { left: LOOK_LIMITS.parts }, 1);
  return out;
}

export type LookLists = Readonly<Record<string, readonly LookItem[]>>;
interface Place {
  readonly node: Text;
  readonly name: string;
  /** Put before the words and pictures that are there in place of `node`'s own text. */
  start: Comment | null;
  /** The pieces that are there, and the lines, so what hasn't changed is left as it is. */
  pieces?: string;
  lines?: { readonly said: LookLine; readonly element: HTMLElement }[];
}
interface Bound {
  /** Every place a value goes. */
  readonly texts: readonly Place[];
  readonly lists: readonly BoundList[];
}
interface BoundList {
  readonly name: string;
  readonly item: Element;
  /** Marks where the items go. */
  readonly end: Comment;
  readonly made: Map<string, Made>;
}
interface Made {
  readonly element: HTMLElement;
  readonly bound: Bound;
  readonly classes: ClassSetter;
  turn: number | undefined;
  newness: string | undefined;
  /** Its fade, once its time is up. */
  leaving: Animation | null;
}
export type ClassSetter = (now: readonly string[], pulse: readonly string[]) => void;

/** Finds `{name}` in the text below `root`, giving each a text node of its own, and lifts out what is repeated. */
function bind(root: Node, doc: Document, inList: boolean): Bound {
  const texts: Place[] = [];
  const lists: BoundList[] = [];
  const visit = (parent: Node) => {
    for (const node of [...parent.childNodes]) {
      if (node.nodeType === 3) {
        const { data } = node as Text;
        const parts: Node[] = [];
        let from = 0;
        for (const match of data.matchAll(LOOK_VALUE)) {
          if (match.index > from) parts.push(doc.createTextNode(data.slice(from, match.index)));
          const text = doc.createTextNode("");
          texts.push({ node: text, name: match[1]!, start: null });
          parts.push(text);
          from = match.index + match[0].length;
        }
        if (parts.length === 0) continue;
        if (from < data.length) parts.push(doc.createTextNode(data.slice(from)));
        (node as Text).replaceWith(...parts);
        continue;
      }
      if (node.nodeType !== 1) continue;
      const element = node as Element;
      const each = element.getAttribute("each");
      if (each !== null) {
        const end = doc.createComment("");
        element.replaceWith(end);
        element.removeAttribute("each");
        // One list inside another isn't something any widget has.
        if (!inList) lists.push({ name: each.trim(), item: element, end, made: new Map() });
        continue;
      }
      visit(element);
    }
  };
  visit(root);
  return { texts, lists };
}

/** Classes that are on while something is so, and ones that are on for about a second when it happens, again if it is on already, each by itself. */
export function classSetter(element: HTMLElement, win: Window, pulseMs: number): ClassSetter {
  let on: readonly string[] = [];
  const timers = new Map<string, number>();
  return (now, pulse) => {
    element.classList.remove(...on.filter((c) => !now.includes(c)));
    element.classList.add(...now);
    on = now;
    if (pulse.length === 0) return;
    element.classList.remove(...pulse);
    void element.offsetWidth; // so the animation starts from the top
    element.classList.add(...pulse);
    for (const name of pulse) {
      win.clearTimeout(timers.get(name));
      timers.set(
        name,
        win.setTimeout(() => element.classList.remove(name), pulseMs),
      );
    }
  };
}

const has = (values: Readonly<Record<string, unknown>>, name: string): boolean => Object.hasOwn(values, name);

/** Numbers for the CSS, `--percent`: only numbers can come this way, never text. */
export function setVars(element: HTMLElement, vars: Readonly<Record<string, number>>): void {
  for (const [name, value] of Object.entries(vars))
    if (/^--[a-z][a-z0-9-]*$/.test(name) && Number.isFinite(value)) element.style.setProperty(name, String(value));
}

/** A colour, such as a viewer's: only `#rrggbb` can come this way, never other CSS. */
export function setColours(element: HTMLElement, colours: Readonly<Record<string, string>>): void {
  for (const [name, value] of Object.entries(colours))
    if (/^--[a-z][a-z0-9-]*$/.test(name) && /^#[0-9a-f]{6}$/i.test(value)) element.style.setProperty(name, value);
}

/** Every animation in these that ends is over: what was there before isn't seen to come in. */
function finish(items: Iterable<Made>): void {
  for (const { element, leaving } of items)
    for (const animation of element.getAnimations({ subtree: true }))
      if (animation !== leaving && Number.isFinite(Number(animation.effect?.getComputedTiming().endTime ?? Infinity))) animation.finish();
}

export interface BuiltLook {
  /** `quiet`: nothing in it is new, as when it is first drawn. */
  set(values: Pick<LookValues, "texts" | "pieces"> & { readonly lists: LookLists }, quiet?: boolean): void;
  /** The items there now have been there a while: none of them is still coming in. */
  settle(): void;
  /** Where a list's item is. */
  item(list: string, key: string): Element | null;
  /** Where each value outside the lists goes. */
  readonly words: readonly { readonly name: string; readonly node: Text }[];
}

/** `pictures`: for lists whose items hold some; without it, an item is its words. */
export function bindLook(root: Node, doc: Document, win: Window, pulseMs: number, pictures?: FramePictures): BuiltLook {
  const main = bind(root, doc, false);

  /** Plain words again, or room for something else. */
  const clear = (place: Place) => {
    while (place.start && place.start.nextSibling !== place.node) place.start.nextSibling!.remove();
    place.pieces = place.lines = undefined;
  };
  const makeRoom = (place: Place) => {
    if (place.start) clear(place);
    else place.node.before((place.start = doc.createComment("")));
    if (place.node.data !== "") place.node.data = "";
  };
  const setPieces = (place: Place, pieces: readonly LookPiece[]) => {
    const now = JSON.stringify(pieces);
    if (now === place.pieces) return;
    makeRoom(place);
    place.pieces = now;
    place.node.before(...pieces.map((piece) => pictures!.node(piece)));
  };
  const lineOf = (said: LookLine) => {
    const element = doc.createElement("span");
    element.className = "ss-line";
    element.append(said.text);
    if (said.detail !== undefined) {
      const detail = doc.createElement("span");
      detail.className = "ss-detail";
      detail.append(said.detail);
      element.append(detail);
    }
    return { said, element };
  };
  /** Each by its place: only what says something else now is made again, and what is new goes after the rest. */
  const setLines = (place: Place, lines: readonly LookLine[]) => {
    if (!place.lines) makeRoom(place);
    const there = (place.lines ??= []);
    for (const { element } of there.splice(lines.length)) element.remove();
    const added: HTMLElement[] = [];
    lines.forEach((said, i) => {
      const old = there[i];
      if (old?.said.text === said.text && old.said.detail === said.detail) return;
      there[i] = lineOf(said);
      if (old) old.element.replaceWith(there[i].element);
      else added.push(there[i].element);
    });
    place.node.before(...added);
  };
  const setTexts = (bound: Bound, ...from: readonly Readonly<Record<string, string>>[]) => {
    for (const place of bound.texts) {
      const { node, name } = place;
      if (place.start) clear(place);
      const values = from.find((v) => has(v, name));
      const text = values ? String(values[name]) : "";
      if (node.data !== text) node.data = text;
    }
  };

  /** The words, pictures and lines of the widget, or of one item. */
  const setPlaces = (
    { texts }: Bound,
    { pieces = {}, lines = {} }: Pick<LookItem, "pieces" | "lines">,
    ...from: readonly Readonly<Record<string, string>>[]
  ) => {
    const words: Place[] = [];
    const joined: Record<string, string> = {};
    for (const place of texts) {
      const { name } = place;
      // A drawing's words can't hold a picture, or a line of its own.
      const drawing = place.node.parentElement?.namespaceURI === SVG;
      if (!drawing && has(lines, name)) setLines(place, lines[name]!);
      else if (!drawing && pictures !== undefined && has(pieces, name)) setPieces(place, pieces[name]!);
      else {
        words.push(place);
        if (has(lines, name)) joined[name] = lines[name]!.map((l) => l.text).join(", ");
      }
    }
    setTexts({ texts: words, lists: [] }, joined, ...from);
  };

  /** One item's words, unless nothing in it has changed. */
  const setItem = (made: Made, item: LookItem, texts: Readonly<Record<string, string>>) => {
    if (item.turn !== undefined && item.turn === made.turn) return;
    made.turn = item.turn;
    setPlaces(made.bound, item, item.texts, texts);
    setVars(made.element, item.vars);
    setColours(made.element, item.colours ?? {});
  };

  return {
    words: main.texts,
    set({ texts, pieces, lists }, quiet = false) {
      setPlaces(main, pieces ? { pieces } : {}, texts);
      for (const list of main.lists) {
        const items = (has(lists, list.name) ? lists[list.name]! : []).slice(0, LOOK_LIMITS.repeats);
        const wanted = new Set(items.map((i) => i.key));
        for (const [key, { element }] of list.made) {
          if (wanted.has(key)) continue;
          element.remove();
          list.made.delete(key);
        }
        for (const item of items) {
          let made = list.made.get(item.key);
          if (!made) {
            const element = list.item.cloneNode(true) as HTMLElement;
            made = {
              element,
              bound: bind(element, doc, true),
              classes: classSetter(element, win, pulseMs),
              turn: undefined,
              newness: undefined,
              leaving: null,
            };
            list.made.set(item.key, made);
          }
          setItem(made, item, texts);
          if (item.leaving && !made.leaving)
            made.leaving = made.element.animate([{ opacity: 0 }], { duration: LOOK_LEAVING_MS, easing: "ease", fill: "forwards" });
        }
        // In the list's order, from the last: one already in its place isn't moved, which would start its animations again.
        let next: ChildNode = list.end;
        const moved: Made[] = [];
        for (const item of [...items].reverse()) {
          const made = list.made.get(item.key)!;
          const { element } = made;
          if (element.nextSibling !== next) {
            if (element.isConnected) moved.push(made);
            next.before(element);
          }
          next = element;
        }
        // Turned round ("Newest at the top"): each is somewhere else, and none is new.
        finish(moved);
        for (const item of items) {
          const made = list.made.get(item.key)!;
          const fresh = !quiet && item.newness !== undefined && item.newness !== "" && item.newness !== made.newness;
          made.newness = item.newness;
          made.classes(item.classes, fresh ? [...item.pulse, "new"] : item.pulse);
        }
      }
    },
    settle() {
      for (const list of main.lists) finish(list.made.values());
    },
    item: (name, key) => main.lists.find((l) => l.name === name)?.made.get(key)?.element ?? null,
  };
}

/** The lists after one more change of the kind they get: a new item in, the oldest out, or a line more. For timing a look. */
export const oneMore = (lists: LookLists, n: number): LookLists =>
  Object.fromEntries(
    Object.entries(lists).map(([name, items]) => {
      const last = items.at(-1);
      if (last?.lines) {
        const lines = Object.fromEntries(Object.entries(last.lines).map(([k, l]) => [k, [...l, { text: `More ${n}` }]]));
        return [name, [...items.slice(0, -1), { ...last, lines }]];
      }
      return [name, last ? [...items.slice(1), { ...last, key: `more-${n}`, pulse: [] }] : []];
    }),
  );
