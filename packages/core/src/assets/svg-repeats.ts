/**
 * How much an SVG comes to once it is drawn. A few hundred bytes can ask for thousands of millions of shapes: ten groups,
 * each drawing the one before it ten times, take a browser gigabytes. So before one is taken in, every element that repeats
 * another is counted as what it repeats: `<use>`, `<pattern>`, `<marker>`, `<mask>`, `<clipPath>`, `<filter>` and gradients,
 * wherever they are named from.
 *
 * Where it can't tell cheaply, it counts too many. That is right for a file nobody has drawn by hand or by a program.
 */
import { readCss, type CssToken } from "@showsteward/protocol";

/**
 * The most elements one SVG may come to. A file of the largest size allowed (2 MB) that repeats nothing holds up to about
 * 60,000 real shapes, so a drawing doesn't get here. Chrome 159 on a fast PC draws one of this many plain shapes in 0.7 seconds
 * with 330 MB, and the slowest kind found, all of them blurs, in 3.5 seconds.
 */
export const MOST_SVG_ELEMENTS = 100_000;

export type SvgTrouble = "repeats" | "damaged";

interface Element {
  readonly tag: string;
  readonly attributes: ReadonlyMap<string, string>;
  readonly parent: Element | null;
  readonly children: Element[];
  /** What a `<use>` draws in its place. */
  readonly uses: string[];
  /** Names of what else it draws again: once, once for every shape in it, and once for every corner of every shape in it. */
  readonly once: string[];
  readonly shapes: string[];
  readonly corners: string[];
}

class Trouble extends Error {
  constructor(readonly kind: SvgTrouble) {
    super(kind);
  }
}

const SHAPES = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan", "textPath"]);
/** Their address is a place to go, a path to follow or a thing to move: nothing is drawn again. */
const NOT_REPEATED = new Set(["a", "animate", "animateTransform", "animateMotion", "animateColor", "set", "mpath", "textPath", "discard"]);

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as const;
const decoded = (text: string): string =>
  text.includes("&")
    ? text.replace(/&(?:#(?:x([0-9a-f]{1,8})|([0-9]{1,9}))|(amp|lt|gt|quot|apos));/gi, (whole, hex?: string, number?: string, name?: string) => {
        if (name) return NAMED[name as keyof typeof NAMED] ?? whole;
        const code = hex ? Number.parseInt(hex, 16) : Number(number);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
      })
    : text;
const local = (name: string): string => name.slice(name.lastIndexOf(":") + 1);

/** One spelling for an id and for every way to write its address. */
const plainId = (id: string): string =>
  id.replace(/\s+/g, "").replace(/(?:%[0-9a-f]{2})+/gi, (codes) => Buffer.from(codes.replaceAll("%", ""), "hex").toString("utf8"));
/** The id an address points at inside the file. */
function targetOf(address: string): string | null {
  const text = address.trim();
  return text.startsWith("#") ? plainId(text.slice(1)) : null;
}

/** The file's elements, and the text of its style sheets. A browser stops at the first thing that isn't XML. */
function readElements(text: string): { readonly root: Element; readonly all: Element[]; readonly css: string } {
  const make = (tag: string, attributes: ReadonlyMap<string, string>, parent: Element | null): Element => ({
    tag,
    attributes,
    parent,
    children: [],
    uses: [],
    once: [],
    shapes: [],
    corners: [],
  });
  const root = make("", new Map(), null);
  const all: Element[] = [];
  const css: string[] = [];
  let open = root;
  const words = (piece: string): void => void (open.tag === "style" && css.push(piece));
  const past = (closing: string, from: number): number => {
    const at = text.indexOf(closing, from);
    return at < 0 ? text.length : at + closing.length;
  };
  const NAME = /[^\s=/>"'<]+/y;
  const ATTRIBUTE = /\s*([^\s=/>"'<]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
  const END = /\s*(\/?)>/y;
  for (let i = 0; i < text.length;) {
    const tag = text.indexOf("<", i);
    words(decoded(text.slice(i, tag < 0 ? undefined : tag)));
    if (tag < 0) break;
    if (text.startsWith("<!--", tag)) i = past("-->", tag + 4);
    else if (text.startsWith("<![CDATA[", tag)) {
      i = past("]]>", tag);
      words(text.slice(tag + 9, i - 3));
    } else if (text[tag + 1] === "?") i = past("?>", tag);
    else if (text[tag + 1] === "!") {
      // Its addresses are in quotes, and may hold anything.
      for (i = tag + 2; i < text.length && text[i] !== ">"; i++) if (text[i] === '"' || text[i] === "'") i = past(text[i]!, i + 1) - 1;
      i++;
    } else if (text[tag + 1] === "/") {
      i = past(">", tag);
      open = open.parent ?? root;
    } else {
      NAME.lastIndex = tag + 1;
      const name = NAME.exec(text)?.[0];
      if (name === undefined) throw new Trouble("damaged");
      let at = NAME.lastIndex;
      const attributes = new Map<string, string>();
      for (;;) {
        ATTRIBUTE.lastIndex = at;
        const read = ATTRIBUTE.exec(text);
        if (!read) break;
        at = ATTRIBUTE.lastIndex;
        attributes.set(read[1]!, decoded((read[2] ?? read[3] ?? "").replace(/[\t\n\r]/g, " ")));
      }
      END.lastIndex = at;
      const end = END.exec(text);
      if (!end) throw new Trouble("damaged");
      i = END.lastIndex;
      const element = make(local(name), attributes, open);
      open.children.push(element);
      all.push(element);
      if (end[1] === "") open = element;
    }
  }
  return { root, all, css: css.join("\n") };
}

type Reference = readonly [way: "uses" | "once" | "shapes" | "corners", name: string];

/** What one property's value draws again. */
function references(property: string, value: readonly CssToken[]): Reference[] {
  const found: Reference[] = [];
  value.forEach((token, i) => {
    const before = value[i - 1];
    if (token.kind !== "address" && !(token.kind === "string" && before?.kind === "function" && before.text === "url")) return;
    const name = targetOf(token.text);
    if (name === null) return;
    if (property.startsWith("--")) throw new Trouble("repeats"); // Handed on by name, to anything anywhere.
    found.push([
      property === "fill" || property === "stroke" || property === "marker-start" || property === "marker-end"
        ? "shapes"
        : property.startsWith("marker")
          ? "corners"
          : "once",
      name,
    ]);
  });
  return found;
}
const HANDED_DOWN = new Set(["mask", "mask-image", "clip-path", "filter", "all"]);

function countElements(text: string): void {
  const { root, all, css } = readElements(text);
  let left = MOST_SVG_ELEMENTS;
  let hands = false;
  let masks = false;
  const add = (element: Element, refs: readonly Reference[]): void => {
    left -= refs.length;
    if (left < 0) throw new Trouble("repeats");
    for (const [way, name] of refs) {
      element[way].push(name);
      masks ||= way === "once";
    }
  };
  /** `name: value;` pairs. */
  const declarations = (tokens: readonly CssToken[]): Reference[] => {
    const found: Reference[] = [];
    let from = 0;
    for (let i = 0; i <= tokens.length; i++) {
      const token = tokens[i];
      if (token && !(token.kind === "mark" && token.text === ";")) continue;
      const [name, , ...value] = tokens.slice(from, i);
      from = i + 1;
      if (name?.kind !== "name") continue;
      const property = name.text.startsWith("--") ? name.text : name.text.toLowerCase();
      hands ||= HANDED_DOWN.has(property) && value.some((t) => t.kind === "name" && t.text.toLowerCase() === "inherit");
      for (const reference of references(property, value)) found.push(reference);
    }
    return found;
  };

  const ids = new Map<string, Element>();
  const named = new Map<string, Element[]>();
  const classes = new Map<string, Element[]>();
  const tags = new Map<string, Element[]>();
  const listed = (map: Map<string, Element[]>, name: string, element: Element): void => {
    const list = map.get(name);
    if (list) list.push(element);
    else map.set(name, [element]);
  };
  for (const element of all) {
    listed(tags, element.tag, element);
    const id = element.attributes.get("id");
    if (id !== undefined) {
      const first = ids.get(plainId(id));
      if (!first) ids.set(plainId(id), element);
      // Two that differ only in spaces or codes: which one is meant can't be told.
      else if (first.attributes.get("id") !== id) throw new Trouble("repeats");
      listed(named, id, element);
    }
    for (const name of new Set((element.attributes.get("class") ?? "").split(/\s+/))) if (name) listed(classes, name, element);
    for (const [name, value] of element.attributes) {
      if (local(name) === "href") {
        const target = NOT_REPEATED.has(element.tag) ? null : targetOf(value);
        if (target !== null) add(element, [[element.tag === "use" ? "uses" : "once", target]]);
      } else if (name === "style") add(element, declarations(readCss(value)));
      else if (/url|\\|inherit/i.test(value)) {
        // One that is moved from drawing to drawing.
        if (/^(?:animate|set)/.test(element.tag)) {
          if (/^(?:values|from|to|by)$/.test(name) && /url|\\/i.test(value)) throw new Trouble("repeats");
          continue;
        }
        add(element, declarations([{ kind: "name", text: name, at: 0 }, { kind: "mark", text: ":", at: 0 }, ...readCss(value)]));
      }
    }
  }

  // Each rule with an address in it, for the elements its last name fits; for all of them where that isn't plain.
  const tokens = readCss(css);
  let from = 0;
  let selector: CssToken[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.kind !== "mark" || (token.text !== "{" && token.text !== "}")) continue;
    if (token.text === "{") selector = tokens.slice(from, i);
    else {
      const refs = declarations(tokens.slice(from, i));
      if (refs.length > 0)
        for (const part of splitAt(selector, ",")) {
          const plain = part.every((t) => t.kind === "name" || (t.kind === "mark" && /^(?:[.>+~]|#.+)$/.test(t.text)));
          const last = part.at(-1);
          const before = part.at(-2);
          const fits =
            !plain || !last || (last.kind !== "name" && last.kind !== "mark")
              ? all
              : last.kind === "mark"
                ? (named.get(last.text.slice(1)) ?? [])
                : before?.kind === "mark" && before.text === "."
                  ? (classes.get(last.text) ?? [])
                  : (tags.get(last.text) ?? []);
          for (const element of fits) add(element, refs);
        }
      selector = [];
    }
    from = i + 1;
  }
  // A mask that every element takes from the one round it.
  if (hands && masks) throw new Trouble("repeats");

  /** One sum for each element, whatever it leans on worked out first, and without a call inside a call: files nest deep. */
  type Sum = Generator<Work, number, number>;
  type Work = readonly [sum: (element: Element) => Sum, element: Element];
  const done = new Map<Work[0], Map<Element, number | null>>();
  const work = (first: Work): number => {
    const stack: { readonly work: Work; readonly sum: Sum }[] = [];
    let answer: number | undefined;
    let next: Work | null = first;
    for (;;) {
      if (next) {
        let kept = done.get(next[0]);
        if (!kept) done.set(next[0], (kept = new Map<Element, number | null>()));
        const known = kept.get(next[1]);
        // Asked for while it is still being worked out: it draws itself.
        if (known === null) throw new Trouble("repeats");
        if (known === undefined) {
          kept.set(next[1], null);
          stack.push({ work: next, sum: next[0](next[1]) });
          answer = undefined;
        } else answer = known;
      }
      const top = stack.at(-1);
      if (!top) return answer!;
      const step = answer === undefined ? top.sum.next() : top.sum.next(answer);
      if (step.done) {
        if (step.value > MOST_SVG_ELEMENTS && top.work[0] === drawn) throw new Trouble("repeats");
        done.get(top.work[0])!.set(top.work[1], step.value);
        stack.pop();
        answer = step.value;
        next = null;
      } else next = step.value;
    }
  };
  function* shapesIn(element: Element): Sum {
    let sum = SHAPES.has(element.tag) ? 1 : 0;
    for (const child of element.children) sum += yield [shapesIn, child];
    for (const name of element.uses) if (ids.has(name)) sum += yield [shapesIn, ids.get(name)!];
    return sum;
  }
  function* cornersIn(element: Element): Sum {
    let sum = 0;
    if (SHAPES.has(element.tag)) {
      const points = element.attributes.get("d") ?? element.attributes.get("points") ?? "";
      sum = 2 + (points.match(/[a-z]/gi)?.length ?? 0) + (points.match(/[0-9.]+/g)?.length ?? 0) / 2;
    }
    for (const child of element.children) sum += yield [cornersIn, child];
    for (const name of element.uses) if (ids.has(name)) sum += yield [cornersIn, ids.get(name)!];
    return sum;
  }
  /** What the shapes in it are painted with, each time over. */
  function* paint(element: Element): Sum {
    let sum = 0;
    if (element.shapes.length > 0) {
      const shapes = yield [shapesIn, element];
      if (shapes > 0) for (const name of element.shapes) sum += shapes * (yield* again(name));
    }
    if (element.corners.length > 0) {
      const corners = yield [cornersIn, element];
      if (corners > 0) for (const name of element.corners) sum += corners * (yield* again(name));
    }
    return sum;
  }
  /** Something drawn again from a property: it is painted as the place it stands in says, not the place that names it. */
  function* again(name: string): Sum {
    const target = ids.get(name);
    if (!target) return 1;
    return (yield [drawn, target]) + (yield [standing, target]);
  }
  function* standing(element: Element): Sum {
    const shapes = yield [shapesIn, element];
    return shapes === 0 ? 0 : shapes * (yield [handed, element]);
  }
  /** What one shape somewhere in it is painted with by the elements round it. */
  function* handed(element: Element): Sum {
    if (!element.parent) return 0;
    let sum = yield [handed, element.parent];
    for (const name of [...element.parent.shapes, ...element.parent.corners]) sum += yield* again(name);
    return sum;
  }
  function* drawn(element: Element): Sum {
    // A gradient's colours are read, not drawn.
    let sum = element.tag === "stop" ? 0.05 : 1;
    for (const child of element.children) {
      sum += yield [drawn, child];
      if (sum > MOST_SVG_ELEMENTS) throw new Trouble("repeats");
    }
    for (const name of element.uses) sum += ids.has(name) ? yield [drawn, ids.get(name)!] : 1;
    for (const name of element.once) sum += yield* again(name);
    if (sum > MOST_SVG_ELEMENTS) throw new Trouble("repeats");
    return sum + (yield* paint(element));
  }
  work([drawn, root]);
}

function splitAt(tokens: readonly CssToken[], mark: string): CssToken[][] {
  const parts: CssToken[][] = [[]];
  for (const token of tokens) {
    if (token.kind === "mark" && token.text === mark) parts.push([]);
    else parts.at(-1)!.push(token);
  }
  return parts;
}

/** Null when the drawing comes to no more than a browser can draw in good time. */
export function svgTrouble(text: string): SvgTrouble | null {
  try {
    countElements(text);
    return null;
  } catch (err) {
    if (err instanceof Trouble) return err.kind;
    throw err;
  }
}
