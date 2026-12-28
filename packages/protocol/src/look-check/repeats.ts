/**
 * How much a drawing comes to once it is drawn: an SVG file, or a widget's own HTML with drawings in it (decision 91). A few
 * hundred bytes can ask for thousands of millions of shapes: ten groups, each drawing the one before it ten times, take a
 * browser gigabytes. So before one is taken in, every element that repeats another is counted as what it repeats: `<use>`, `<pattern>`, `<marker>`, `<mask>`, `<clipPath>`, `<filter>` and gradients,
 * wherever they are named from.
 *
 * Where it can't tell cheaply, it counts too many. That is right for a file nobody has drawn by hand or by a program.
 */
import { readCss, type CssToken } from "./css-tokens.js";

/**
 * The most elements one SVG may come to. A file of the largest size allowed (2 MB) that repeats nothing holds up to about
 * 60,000 real shapes, so a drawing doesn't get here. Chrome 159 on a fast PC draws one of this many plain shapes in 0.7 seconds
 * with 330 MB, and the slowest kind found, all of them blurs, in 3.5 seconds.
 */
export const MOST_SVG_ELEMENTS = 100_000;

/** How often a rule may be tried on an element, which takes longest where thousands of rules meet thousands of elements. */
const MOST_TRIED = 2_000_000;
/** Rules deeper inside each other than this are taken to be about every element. */
const MOST_NESTED = 100;

export type SvgTrouble = "repeats" | "damaged";
/** `handed`: an address is kept in a value of its own, or moved in later, so what it draws can't be told. */
export type DrawingTrouble = "repeats" | "handed";

export interface DrawnElement {
  /** In lower case, as its attributes' names are. */
  readonly tag: string;
  readonly attributes: ReadonlyMap<string, string>;
  readonly parent: DrawnElement | null;
  readonly children: DrawnElement[];
  /** How often it is there: an item of a list, as often as the list may repeat it. */
  readonly times: number;
  /** What a `<use>` draws in its place. */
  readonly uses: string[];
  /** Names of what else it draws again: once, once for every shape in it, and once for every corner of every shape in it. */
  readonly once: string[];
  readonly shapes: string[];
  readonly corners: string[];
}

class Trouble extends Error {
  constructor(readonly kind: SvgTrouble | DrawingTrouble) {
    super(kind);
  }
}

const SHAPES = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan", "textpath"]);
/** Their address is a place to go, a path to follow or a thing to move: nothing is drawn again. */
const NOT_REPEATED = new Set(["a", "animate", "animatetransform", "animatemotion", "animatecolor", "set", "mpath", "textpath", "discard"]);

/** What no property is painted on: the parts of a filter, and gradients. */
const UNPAINTED = /^(?:fe[a-z]+|filter|stop|lineargradient|radialgradient|style|title|desc)$/;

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
  id.replace(/\s+/g, "").replace(/(?:%[0-9a-f]{2})+/gi, (codes) => {
    try {
      return decodeURIComponent(codes);
    } catch {
      throw new Trouble("repeats"); // No letters at all: which id is meant can't be told.
    }
  });
/** The id an address points at inside the file. */
function targetOf(address: string): string | null {
  const text = address.trim();
  return text.startsWith("#") ? plainId(text.slice(1)) : null;
}

/** Everything in a drawing. `root` holds it, and isn't in `all`. */
export interface Drawing {
  readonly root: DrawnElement;
  readonly all: DrawnElement[];
  readonly css: string;
}
export const newDrawing = (css: string): Drawing => ({ root: newElement("", new Map(), null, 1), all: [], css });
function newElement(tag: string, attributes: ReadonlyMap<string, string>, parent: DrawnElement | null, times: number): DrawnElement {
  return { tag, attributes, parent, children: [], times, uses: [], once: [], shapes: [], corners: [] };
}
/** One more element. `tag` and the names in `attributes` in lower case. */
export function addDrawn({ all }: Pick<Drawing, "all">, tag: string, attributes: ReadonlyMap<string, string>, parent: DrawnElement, times = 1): DrawnElement {
  const added = newElement(tag, attributes, parent, times);
  parent.children.push(added);
  all.push(added);
  return added;
}

/** The file's elements, and the text of its style sheets. A browser stops at the first thing that isn't XML. */
function readElements(text: string): Drawing {
  const { root, all } = newDrawing("");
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
        attributes.set(read[1]!.toLowerCase(), decoded((read[2] ?? read[3] ?? "").replace(/[\t\n\r]/g, " ")));
      }
      END.lastIndex = at;
      const end = END.exec(text);
      if (!end) throw new Trouble("damaged");
      i = END.lastIndex;
      const added = addDrawn({ all }, local(name).toLowerCase(), attributes, open);
      if (end[1] === "") open = added;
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
    if (property.startsWith("--")) throw new Trouble("handed"); // On by name, to anything anywhere.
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

function countElements({ root, all, css }: Drawing, most: number): void {
  let left = most;
  let hands = false;
  let masks = false;
  const add = (element: DrawnElement, refs: readonly Reference[]): void => {
    if (refs.length === 0) return;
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

  const ids = new Map<string, DrawnElement>();
  const named = new Map<string, DrawnElement[]>();
  const classes = new Map<string, DrawnElement[]>();
  const tags = new Map<string, DrawnElement[]>();
  const listed = (map: Map<string, DrawnElement[]>, name: string, element: DrawnElement): void => {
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
          if (/^(?:values|from|to|by)$/.test(name) && /url|\\/i.test(value)) throw new Trouble("handed");
          continue;
        }
        add(element, declarations([{ kind: "name", text: name, at: 0 }, { kind: "mark", text: ":", at: 0 }, ...readCss(value)]));
      }
    }
  }

  // Each rule with an address in it, for the elements its last name fits; for all of them where that isn't plain.
  const tokens = readCss(css);
  /** Of a rule: `exact` when they are the ones its selector names. Null: at the top, where nothing is set. */
  interface Rule {
    /** Only found when it is asked for: most rules have no address in them. */
    readonly for: () => readonly DrawnElement[];
    readonly exact: boolean;
  }
  const everything: Rule = { for: () => all, exact: false };
  const inside: (Rule | null)[] = [];
  // Everything in an element comes straight after it.
  const places = new Map(all.map((element, i) => [element, i]));
  const ends = all.map((_, i) => i);
  for (let i = all.length - 1; i > 0; i--) {
    const parent = places.get(all[i]!.parent!);
    if (parent !== undefined) ends[parent] = Math.max(ends[parent]!, ends[i]!);
  }
  const isWithin = (element: DrawnElement, target: DrawnElement | undefined): boolean => {
    const [at, from] = [places.get(element)!, target && places.get(target)];
    return from !== undefined && at >= from && at <= ends[from]!;
  };
  let tried = 0;
  const charge = (times: number): void => {
    tried += times;
    if (tried > MOST_TRIED) throw new Trouble("repeats");
  };
  const setIn = (rule: Rule | null, piece: readonly CssToken[]): void => {
    if (!rule) return;
    const refs = declarations(piece);
    if (refs.length === 0) return;
    const elements = rule.for();
    charge(elements.length * refs.length);
    for (const element of elements) {
      if (UNPAINTED.test(element.tag)) continue;
      add(element, rule.exact ? refs : refs.filter(([, name]) => !isWithin(element, ids.get(name))));
    }
  };
  const ruleFor = (selector: readonly CssToken[], round: Rule | null): Rule | null => {
    const [first] = selector;
    if (first?.kind === "at") return /keyframes$/.test(first.text) ? everything : round;
    // Inside keyframes: "from", "50%".
    if (round === everything || inside.length >= MOST_NESTED) return everything;
    const parts = new Set<string | Rule>();
    for (const part of splitAt(selector, ",")) {
      const fits = lastNamed(part, css, round);
      if (!fits) return everything;
      parts.add(fits);
    }
    let known: readonly DrawnElement[] | null = null;
    const find = (): readonly DrawnElement[] => {
      const found = new Set<DrawnElement>();
      for (const fits of parts) {
        const list =
          typeof fits === "object" ? fits.for() : (fits.startsWith(".") ? classes : fits.startsWith("#") ? named : tags).get(fits.replace(/^[.#]/, ""));
        charge(list?.length ?? 0);
        for (const element of list ?? []) found.add(element);
      }
      return [...found];
    };
    return { for: () => (known ??= find()), exact: true };
  };
  let from = 0;
  tokens.forEach((token, i) => {
    if (token.kind !== "mark" || (token.text !== "{" && token.text !== "}")) return;
    const piece = tokens.slice(from, i);
    from = i + 1;
    const round = inside.at(-1) ?? null;
    if (token.text === "{") {
      // What is set before a rule inside this one.
      const end = piece.findLastIndex((t) => t.kind === "mark" && t.text === ";") + 1;
      setIn(round, piece.slice(0, end));
      inside.push(ruleFor(piece.slice(end), round));
    } else {
      setIn(round, piece);
      inside.pop();
    }
  });
  // A mask that every element takes from the one round it.
  if (hands && masks) throw new Trouble("repeats");

  /** One sum for each element, whatever it leans on worked out first, and without a call inside a call: files nest deep. */
  type Sum = Generator<Work, number, number>;
  type Work = readonly [sum: (element: DrawnElement) => Sum, element: DrawnElement];
  const done = new Map<Work[0], Map<DrawnElement, number | null>>();
  const work = (first: Work): number => {
    const stack: { readonly work: Work; readonly sum: Sum }[] = [];
    let answer: number | undefined;
    let next: Work | null = first;
    for (;;) {
      if (next) {
        let kept = done.get(next[0]);
        if (!kept) done.set(next[0], (kept = new Map<DrawnElement, number | null>()));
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
        if (step.value > most && top.work[0] === drawn) throw new Trouble("repeats");
        done.get(top.work[0])!.set(top.work[1], step.value);
        stack.pop();
        answer = step.value;
        next = null;
      } else next = step.value;
    }
  };
  function* shapesIn(element: DrawnElement): Sum {
    let sum = SHAPES.has(element.tag) ? 1 : 0;
    for (const child of element.children) sum += yield [shapesIn, child];
    for (const name of element.uses) if (ids.has(name)) sum += yield [shapesIn, ids.get(name)!];
    return sum * element.times;
  }
  function* cornersIn(element: DrawnElement): Sum {
    let sum = 0;
    if (SHAPES.has(element.tag)) {
      const points = element.attributes.get("d") ?? element.attributes.get("points") ?? "";
      sum = 2 + (points.match(/[a-z]/gi)?.length ?? 0) + (points.match(/[0-9.]+/g)?.length ?? 0) / 2;
    }
    for (const child of element.children) sum += yield [cornersIn, child];
    for (const name of element.uses) if (ids.has(name)) sum += yield [cornersIn, ids.get(name)!];
    return sum * element.times;
  }
  /** What the shapes in it are painted with, each time over. */
  function* paint(element: DrawnElement): Sum {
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
  function* standing(element: DrawnElement): Sum {
    const shapes = yield [shapesIn, element];
    return shapes === 0 ? 0 : shapes * (yield [handed, element]);
  }
  /** What one shape somewhere in it is painted with by the elements round it. */
  function* handed(element: DrawnElement): Sum {
    if (!element.parent) return 0;
    let sum = yield [handed, element.parent];
    for (const name of [...element.parent.shapes, ...element.parent.corners]) sum += yield* again(name);
    return sum;
  }
  function* drawn(element: DrawnElement): Sum {
    // A gradient's colours are read, not drawn.
    let sum = element.tag === "stop" ? 0.05 : 1;
    for (const child of element.children) {
      sum += yield [drawn, child];
      if (sum > most) throw new Trouble("repeats");
    }
    for (const name of element.uses) sum += ids.has(name) ? yield [drawn, ids.get(name)!] : 1;
    for (const name of element.once) sum += yield* again(name);
    if (sum > most) throw new Trouble("repeats");
    return (sum + (yield* paint(element))) * element.times;
  }
  work([drawn, root]);
}

/** A name every element a selector fits must have (".glow", "#sky", "rect"); the rule round it for "&"; null where there is none. */
function lastNamed<R>(selector: readonly CssToken[], css: string, round: R | null): string | R | null {
  let found: string | R | null = null;
  let deep = 0;
  selector.forEach((token, i) => {
    const mark = token.kind === "mark" ? token.text : "";
    // What is in brackets says more of the element, and names none that it must have.
    if (token.kind === "function" || mark === "(" || mark === "[") deep++;
    if (deep > 0) {
      if (mark === ")" || mark === "]") deep--;
      return;
    }
    // Another element's: after a space, a comment or one of ">", "+" and "~". "|" is between a namespace and a name.
    if (/[\s/]/.test(css[token.at - 1] ?? "") || /^[>+~|]$/.test(mark)) found = null;
    const before = selector[i - 1];
    const joined = before?.kind === "mark" && before.at === token.at - 1 ? before.text : "";
    if (mark === "&") found ??= round;
    else if (mark.length > 1) found = mark;
    else if (token.kind === "name" && joined === ".") found = `.${token.text}`;
    else if (token.kind === "name" && joined !== ":") found ??= token.text.toLowerCase();
  });
  return found;
}

/** Not where the mark is in brackets: ":is(.gift, .raid) .strip" is one selector. */
function splitAt(tokens: readonly CssToken[], mark: string): CssToken[][] {
  const parts: CssToken[][] = [[]];
  let deep = 0;
  for (const token of tokens) {
    const text = token.kind === "mark" ? token.text : "";
    if (token.kind === "function" || text === "(" || text === "[") deep++;
    else if (deep > 0 && (text === ")" || text === "]")) deep--;
    if (deep === 0 && text === mark) parts.push([]);
    else parts.at(-1)!.push(token);
  }
  return parts;
}

/** Null when it comes to no more than `most` elements. */
export function drawingTrouble(drawing: Drawing, most: number): DrawingTrouble | null {
  try {
    countElements(drawing, most);
    return null;
  } catch (err) {
    if (err instanceof Trouble) return err.kind === "handed" ? "handed" : "repeats";
    throw err;
  }
}
/** The same for an SVG file: null when it comes to no more than a browser can draw in good time. */
export function svgTrouble(text: string): SvgTrouble | null {
  try {
    return drawingTrouble(readElements(text), MOST_SVG_ELEMENTS) === null ? null : "repeats";
  } catch (err) {
    if (err instanceof Trouble) return "damaged";
    throw err;
  }
}
