/**
 * What can be read in a theme's HTML with no browser: the values that go in it, and what its CSS leaves out (`display: none`,
 * `visibility: hidden`). Nothing is laid out, and how it looks isn't known. A query about its box counts as not met.
 */
import type { LookItem, LookLists, LookPiece } from "../../../packages/protocol/src/index.js";

export interface Tag {
  name: string;
  classes: ReadonlySet<string>;
  attributes: ReadonlyMap<string, string>;
  parent: Tag | null;
  children: (Tag | string)[];
  /** The list's item it is drawn for. */
  item?: { list: string; it: LookItem };
}
export const tag = (name: string, parent: Tag | null, attributes: ReadonlyMap<string, string> = new Map(), more: readonly string[] = []): Tag => {
  const made: Tag = { name, parent, attributes, classes: new Set([...(attributes.get("class") ?? "").split(/\s+/).filter(Boolean), ...more]), children: [] };
  parent?.children.push(made);
  return made;
};

const EMPTY = /^(?:img|br|hr|input|path|circle|rect|line|use|stop)$/;
/** The HTML as it is written. Ours always closes what it opens. */
export function readHtml(html: string): Tag {
  const root = tag("body", null);
  let open = root;
  for (const [, close, name, attributes = "", text] of html.matchAll(/<!--[^]*?-->|<(\/?)([a-z][\w-]*)((?:"[^"]*"|[^>"])*)>|([^<]+)/gi)) {
    if (text !== undefined) open.children.push(text);
    else if (name === undefined) continue;
    else if (close) {
      if (open.name === name) open = open.parent ?? root;
    } else {
      const its = new Map([...attributes.matchAll(/([\w:-]+)(?:\s*=\s*"([^"]*)")?/g)].map(([, key, value = ""]) => [key!, value] as const));
      const made = tag(name, open, its);
      if (!attributes.endsWith("/") && !EMPTY.test(name)) open = made;
    }
  }
  return root;
}

export interface Said {
  texts: Readonly<Record<string, string>>;
  classes: readonly string[];
  lists?: LookLists;
  pieces?: Readonly<Record<string, readonly LookPiece[]>>;
}
const inWords = (pieces: readonly LookPiece[]): string => pieces.map((piece) => (typeof piece === "string" ? piece : piece.text)).join("");

/** The same with the values in it: `{name}`, and an element for each item of the list it repeats for. */
export function filled(from: Tag, { texts, classes, lists = {}, pieces = {} }: Said, root: Tag | null = null): Tag {
  const top = tag(from.name, root, from.attributes, [...from.classes, ...classes]);
  const put = (source: Tag, to: Tag, item: LookItem | null): void => {
    for (const child of source.children) {
      if (typeof child !== "string") {
        const list = child.attributes.get("each");
        if (list === undefined) put(child, tag(child.name, to, child.attributes, [...child.classes]), item);
        else
          for (const it of lists[list] ?? []) {
            if (it.leaving) continue;
            const made = tag(child.name, to, child.attributes, [...child.classes, ...it.classes]);
            made.item = { list, it };
            put(child, made, it);
          }
        continue;
      }
      for (const part of child.split(/(\{[\w-]+\})/)) {
        const name = /^\{([\w-]+)\}$/.exec(part)?.[1];
        if (name === undefined) {
          if (part !== "") to.children.push(part);
          continue;
        }
        const lines = item?.lines?.[name];
        for (const { text, detail } of lines ?? []) {
          const line = tag("span", to, new Map([["class", "ss-line"]]));
          line.children.push(text);
          if (detail !== undefined) tag("span", line, new Map([["class", "ss-detail"]])).children.push(detail);
        }
        if (lines) continue;
        const own = item?.pieces?.[name] ?? (item && name in item.texts ? undefined : pieces[name]);
        const words = own ? inWords(own) : (item?.texts[name] ?? texts[name] ?? "");
        if (words !== "") to.children.push(words);
      }
    }
  };
  put(from, top, null);
  return top;
}

// ------------------------------------------------------------ what its CSS leaves out

type Test = (it: Tag) => boolean;
interface Compound {
  test: Test;
  /** What is before it: " ", ">", "+" or "~". */
  joined: string;
}
interface Selector {
  parts: Compound[];
  weight: number;
}
const tagsIn = (it: Tag): Tag[] => it.children.filter((one): one is Tag => typeof one !== "string");
const within = (it: Tag): Tag[] => tagsIn(it).flatMap((one) => [one, ...within(one)]);

/** Splits at `mark` outside brackets and quotes. */
function split(text: string, mark: string): string[] {
  const parts = [""];
  let depth = 0;
  let quoted = false;
  for (const letter of text) {
    if (letter === '"') quoted = !quoted;
    if (!quoted && (letter === "(" || letter === "[")) depth++;
    if (!quoted && (letter === ")" || letter === "]")) depth--;
    if (letter === mark && depth === 0 && !quoted) parts.push("");
    else parts[parts.length - 1] += letter;
  }
  return parts.map((part) => part.trim());
}
const nth = (rule: string): ((place: number) => boolean) => {
  const words = rule.replace(/\s+/g, "").replace("odd", "2n+1").replace("even", "2n");
  const found = /^(?:([+-]?\d*)n)?([+-]?\d+)?$/.exec(words);
  if (!found) throw new Error(`Say what ":nth-child(${rule})" is, in run/html-seen.ts`);
  const step = found[1] === undefined ? 0 : Number(/\d/.test(found[1]) ? found[1] : `${found[1]}1`);
  const from = Number(found[2] ?? 0);
  return (place) => (step === 0 ? place === from : (place - from) % step === 0 && (place - from) / step >= 0);
};

/** `:is(…)` and the like: what is in the brackets, and how much it weighs. */
const any = (text: string): { test: Test; weight: number } => {
  const all = split(text, ",").map(readSelector);
  return { test: (it) => all.some((one) => meets(it, one)), weight: Math.max(...all.map(({ weight }) => weight)) };
};
function pseudo(name: string, inside: string): { test: Test; weight: number } {
  const place =
    (test: (place: number, of: number) => boolean, like: Test | null = null) =>
    (it: Tag) => {
      const all = it.parent ? tagsIn(it.parent).filter((one) => like === null || one.name === it.name) : [it];
      return test(all.indexOf(it) + 1, all.length);
    };
  switch (name) {
    case "is":
      return any(inside);
    case "where":
      return { ...any(inside), weight: 0 };
    case "not": {
      const { test, weight } = any(inside);
      return { test: (it) => !test(it), weight };
    }
    case "has": {
      const all = split(inside, ",").map((one) => {
        const joined = /^[>+~]/.exec(one)?.[0] ?? " ";
        const selector = readSelector(one.replace(/^[>+~]\s*/, ""));
        return { joined, selector };
      });
      return {
        test: (it) =>
          all.some(({ joined, selector }) => {
            const next = it.parent ? tagsIn(it.parent).slice(tagsIn(it.parent).indexOf(it) + 1) : [];
            const among = joined === ">" ? tagsIn(it) : joined === "+" ? next.slice(0, 1) : joined === "~" ? next : within(it);
            return (joined === " " || selector.parts.length === 1 ? among : among.flatMap((one) => [one, ...within(one)])).some((one) => meets(one, selector));
          }),
        weight: Math.max(...all.map(({ selector }) => selector.weight)),
      };
    }
    case "empty":
      return { test: (it) => it.children.length === 0, weight: 10 };
    case "first-child":
      return { test: place((at) => at === 1), weight: 10 };
    case "last-child":
      return { test: place((at, of) => at === of), weight: 10 };
    case "only-child":
      return { test: place((_, of) => of === 1), weight: 10 };
    case "nth-child":
      return { test: place(nth(inside)), weight: 10 };
    case "nth-last-child": {
      const met = nth(inside);
      return { test: place((at, of) => met(of - at + 1)), weight: 10 };
    }
    case "nth-of-type":
      return { test: place(nth(inside), () => true), weight: 10 };
    case "root":
      return { test: (it) => it.name === "html", weight: 10 };
    default:
      throw new Error(`Say what ":${name}" is, in run/html-seen.ts`);
  }
}

/** What is between an attribute's name and its value. */
const HOW: Readonly<Record<string, (is: string, value: string) => boolean>> = {
  "": () => true,
  "=": (is, value) => is === value,
  "^=": (is, value) => is.startsWith(value),
  "$=": (is, value) => is.endsWith(value),
  "*=": (is, value) => is.includes(value),
};
const read = new Map<string, Selector>();
function readSelector(text: string): Selector {
  const known = read.get(text);
  if (known) return known;
  const selector: Selector = { parts: [], weight: 0 };
  let tests: Test[] = [];
  let joined = "";
  const next = (): void => {
    if (tests.length > 0) {
      const all = tests;
      selector.parts.push({ test: (it) => all.every((test) => test(it)), joined });
      joined = " ";
    }
    tests = [];
  };
  let at = 0;
  const take = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = at;
    const found = pattern.exec(text);
    if (found) at = pattern.lastIndex;
    return found;
  };
  while (at < text.length) {
    let found: RegExpExecArray | null;
    if ((found = take(/\s*([>+~])\s*|\s+/y))) {
      next();
      joined = found[1] ?? " ";
    } else if (take(/\*/y)) tests.push(() => true);
    else if (take(/::[\w-]+(?:\([^)]*\))?/y)) tests.push(() => false);
    else if ((found = take(/\.([\w-]+)/y))) {
      const name = found[1]!;
      tests.push((it) => it.classes.has(name));
      selector.weight += 10;
    } else if ((found = take(/\[([\w-]+)(?:([\^$*]?=)"?([^"\]]*)"?)?\]/y))) {
      const [, name = "", how = "", value = ""] = found;
      const fits = HOW[how]!;
      tests.push((it) => {
        const is = name === "class" ? [...it.classes].join(" ") : it.attributes.get(name);
        return is !== undefined && fits(is, value);
      });
      selector.weight += 10;
    } else if ((found = take(/:([\w-]+)/y))) {
      let inside = "";
      if (text[at] === "(") {
        const from = at + 1;
        for (let depth = 0; at < text.length; at++) {
          if (text[at] === "(") depth++;
          if (text[at] === ")" && --depth === 0) break;
        }
        inside = text.slice(from, at++).trim();
      }
      const { test, weight } = pseudo(found[1]!, inside);
      tests.push(test);
      selector.weight += weight;
    } else if ((found = take(/[a-z][\w-]*/iy))) {
      const name = found[0];
      tests.push((it) => it.name === name);
      selector.weight += 1;
    } else throw new Error(`Can't read the selector "${text}" at "${text.slice(at)}" (run/html-seen.ts)`);
  }
  next();
  read.set(text, selector);
  return selector;
}
function meets(it: Tag, { parts }: Selector, last = parts.length - 1): boolean {
  const part = parts[last];
  if (!part) return true;
  if (!part.test(it)) return false;
  if (last === 0) return true;
  const { parent } = it;
  if (!parent) return false;
  const before = (): Tag[] => tagsIn(parent).slice(0, tagsIn(parent).indexOf(it));
  if (part.joined === ">") return meets(parent, { parts, weight: 0 }, last - 1);
  if (part.joined === "+")
    return before()
      .slice(-1)
      .some((one) => meets(one, { parts, weight: 0 }, last - 1));
  if (part.joined === "~") return before().some((one) => meets(one, { parts, weight: 0 }, last - 1));
  for (let up: Tag | null = parent; up; up = up.parent) if (meets(up, { parts, weight: 0 }, last - 1)) return true;
  return false;
}

/** What is as long as a goal has come: its bar. */
const FILLS = /var\(--percent\)/;
interface Rule {
  selector: Selector;
  what: "display" | "visibility" | "fills";
  value: string;
  order: number;
}
const sheets = new Map<string, Rule[]>();
function rulesOf(css: string): Rule[] {
  const known = sheets.get(css);
  if (known) return known;
  const rules: Rule[] = [];
  const text = css.replace(/\/\*[^]*?\*\//g, "");
  const walk = (from: number, to: number): void => {
    let start = from;
    for (let at = from; at < to; at++) {
      if (text[at] === ";") start = at + 1;
      if (text[at] !== "{") continue;
      const head = text.slice(start, at).trim();
      const inside = at + 1;
      for (let depth = 0; at < to; at++) {
        if (text[at] === "{") depth++;
        if (text[at] === "}" && --depth === 0) break;
      }
      start = at + 1;
      if (/^@(?:layer|supports)\b/.test(head)) walk(inside, at);
      if (head.startsWith("@")) continue;
      if (FILLS.test(text.slice(inside, at)))
        for (const selector of split(head, ",")) rules.push({ selector: readSelector(selector), what: "fills", value: "", order: rules.length });
      for (const [, what, value] of text.slice(inside, at).matchAll(/(?:^|[;{\s])(display|visibility)\s*:\s*([^;}]+)/g))
        for (const selector of split(head, ","))
          rules.push({ selector: readSelector(selector), what: what as Rule["what"], value: value!.trim(), order: rules.length });
    }
  };
  walk(0, text.length);
  sheets.set(css, rules);
  return rules;
}

const BLOCK = /^(?:html|body|div|p|ul|ol|li|section|header|footer|main|article|h[1-6]|table|tr)$/;
/** A tag as it can be seen: null when it can't. */
export interface Look {
  /** What is in it that can be read, a word apart where they stand apart. */
  words(it: Tag): string;
  /** It and everything round it is on show. */
  shows(it: Tag): boolean;
  /** How far something has come is how long it is. */
  fills(it: Tag): boolean;
}
export function lookAt(css: string): Look {
  const rules = rulesOf(css);
  const known = new Map<Tag, Partial<Record<Rule["what"], string>>>();
  const fills = (it: Tag): boolean => rules.some((rule) => rule.what === "fills" && meets(it, rule.selector));
  const styled = (it: Tag): Partial<Record<Rule["what"], string>> => {
    let its = known.get(it);
    if (its) return its;
    known.set(it, (its = {}));
    for (const what of ["display", "visibility"] as const) {
      const rank = ({ selector, value, order }: Rule): number => (value.includes("!important") ? 1e9 : 0) + selector.weight * 1e5 + order;
      const [best] = rules.filter((rule) => rule.what === what && meets(it, rule.selector)).sort((a, b) => rank(b) - rank(a));
      if (best) its[what] = best.value.replace(/\s*!important/, "");
    }
    return its;
  };
  const display = (it: Tag): string => styled(it).display ?? (BLOCK.test(it.name) ? "block" : "inline");
  const hidden = (it: Tag | null): boolean => (it === null ? false : styled(it).visibility ? styled(it).visibility !== "visible" : hidden(it.parent));
  const shows = (it: Tag): boolean => !hidden(it) && !it.attributes.has("data-blank") && display(it) !== "none" && (it.parent === null || drawn(it.parent));
  const drawn = (it: Tag): boolean => !it.attributes.has("data-blank") && display(it) !== "none" && (it.parent === null || drawn(it.parent));
  const words = (it: Tag): string => {
    if (/^(?:style|title|script)$/.test(it.name) || display(it) === "none" || it.attributes.has("data-blank")) return "";
    const apart = /flex|grid/.test(display(it));
    const all = it.children.map((one) => {
      if (typeof one === "string") return hidden(it) ? "" : one;
      const inside = words(one);
      return apart || !/^(?:inline|contents)$/.test(display(one)) ? ` ${inside} ` : inside;
    });
    return all.join("");
  };
  return { words: (it) => words(it).replace(/\s+/g, " ").trim(), shows, fills };
}
/** Every one of them that is drawn for a list's item, in the order they stand. */
export const itemsIn = (it: Tag): Tag[] => within(it).filter((one) => one.item !== undefined);
export const everyTag = within;
