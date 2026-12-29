/**
 * Reads a look's HTML into tags, words and comments with where each starts, the way a browser would: enough to say on
 * which line something is wrong. It is not what keeps a look safe (the closed frame is), so where a browser reads broken
 * HTML differently, the frame still decides what is drawn.
 */
export interface HtmlAttribute {
  /** In lower case. */
  readonly name: string;
  /** With its character references read. */
  readonly value: string;
  readonly at: number;
  /** Just after it, its closing quote included. */
  readonly to: number;
}
export type HtmlToken =
  | { readonly kind: "text"; readonly text: string; readonly at: number }
  /** `to`: just after its ">". */
  | {
      readonly kind: "open";
      readonly name: string;
      readonly attributes: readonly HtmlAttribute[];
      readonly closed: boolean;
      readonly at: number;
      readonly to: number;
    }
  | { readonly kind: "close"; readonly name: string; readonly at: number; readonly to: number }
  /** A comment, or `<!…>`; `ended` false when nothing closes it. */
  | { readonly kind: "comment"; readonly doctype: boolean; readonly ended: boolean; readonly at: number };

/** What is inside these is not HTML to a browser. In a textarea it is words; none of the others may be used, so what they hold is passed over. */
const RAW_TEXT: ReadonlySet<string> = new Set(["script", "style", "textarea", "xmp", "iframe", "noembed", "noframes", "plaintext"]);

const NAMED: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  colon: ":",
  tab: "\t",
  newline: "\n",
  lpar: "(",
  rpar: ")",
  sol: "/",
  bsol: "\\",
  commat: "@",
  period: ".",
  semi: ";",
  num: "#",
};

/** `&#106;` and `&colon;` as a browser reads them. A name that isn't known here stays as it is written. */
export function readReferences(text: string): string {
  return text.replace(/&(?:#[xX]([0-9a-fA-F]{1,8})|#([0-9]{1,8})|([A-Za-z]{1,10}));?/g, (whole, hex?: string, decimal?: string, name?: string) => {
    if (name !== undefined) return NAMED[name.toLowerCase()] ?? whole;
    const code = hex !== undefined ? Number.parseInt(hex, 16) : Number.parseInt(decimal ?? "", 10);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "\ufffd";
  });
}

const SPACE = /[\t\n\f\r ]/;

export function readHtml(html: string): HtmlToken[] {
  const tokens: HtmlToken[] = [];
  const end = html.length;
  /** Where each of these is next, kept until it has been passed: text may start thousands and end none. */
  const nexts = new Map<string, number>();
  const next = (what: string, from: number, find: () => number): number => {
    let at = nexts.get(what) ?? -1;
    if (at < from) nexts.set(what, (at = find()));
    return at;
  };
  let i = 0;
  let text = 0;
  const words = (to: number): void => {
    if (to > text) tokens.push({ kind: "text", text: readReferences(html.slice(text, to)), at: text });
  };

  /** From just after a tag's name to just after its ">": its attributes. */
  const readAttributes = (): { attributes: HtmlAttribute[]; closed: boolean } => {
    const attributes: HtmlAttribute[] = [];
    const names = new Set<string>();
    let closed = false;
    while (i < end && html[i] !== ">") {
      if (SPACE.test(html[i]!) || html[i] === "/") {
        closed = html[i] === "/";
        i++;
        continue;
      }
      closed = false;
      const at = i;
      // A browser takes a "=" first as part of the name.
      i++;
      while (i < end && !SPACE.test(html[i]!) && html[i] !== "/" && html[i] !== ">" && html[i] !== "=") i++;
      const name = html.slice(at, i).toLowerCase();
      let j = i;
      while (j < end && SPACE.test(html[j]!)) j++;
      let value = "";
      let to = i;
      if (html[j] === "=") {
        i = j + 1;
        while (i < end && SPACE.test(html[i]!)) i++;
        const quote = html[i];
        if (quote === '"' || quote === "'") {
          const close = html.indexOf(quote, i + 1);
          const stop = close < 0 ? end : close;
          value = html.slice(i + 1, stop);
          i = Math.min(end, stop + 1);
        } else {
          const from = i;
          while (i < end && !SPACE.test(html[i]!) && html[i] !== ">") i++;
          value = html.slice(from, i);
        }
        to = i;
      }
      // As a browser has it: the first of a name is the one that counts.
      if (names.has(name)) continue;
      names.add(name);
      attributes.push({ name, value: readReferences(value), at, to });
    }
    if (i < end) i++;
    return { attributes, closed };
  };

  while (i < end) {
    if (html[i] !== "<") {
      const tag = html.indexOf("<", i);
      i = tag < 0 ? end : tag;
      continue;
    }
    const at = i;
    const after = html[i + 1] ?? "";
    const letter = html[i + 2] ?? "";
    if (/[A-Za-z]/.test(after) || (after === "/" && /[A-Za-z]/.test(letter))) {
      words(at);
      const isClose = after === "/";
      i += isClose ? 2 : 1;
      const from = i;
      while (i < end && !SPACE.test(html[i]!) && html[i] !== "/" && html[i] !== ">") i++;
      const name = html.slice(from, i).toLowerCase();
      const { attributes, closed } = readAttributes();
      if (isClose) tokens.push({ kind: "close", name, at, to: i });
      else {
        tokens.push({ kind: "open", name, attributes, closed, at, to: i });
        if (RAW_TEXT.has(name)) {
          const closing = new RegExp(`</${name}(?=[\\s/>]|$)`, "gi");
          closing.lastIndex = i;
          text = i;
          i = next(name, i, () => closing.exec(html)?.index ?? end);
          if (name === "textarea") words(i);
        }
      }
      text = i;
    } else if (after === "!" || after === "?" || after === "/") {
      words(at);
      let ended: boolean;
      if (html.startsWith("<!--", at)) {
        // "<!-->" and "<!--->" are whole comments.
        const short = /^<!--(-?)>/.exec(html.slice(at, at + 6));
        const closing = /--!?>/g;
        closing.lastIndex = at + 4;
        const close = short ? end : next("--", at + 4, () => closing.exec(html)?.index ?? end);
        ended = short !== null || close < end;
        i = short ? at + short[0].length : close < end ? html.indexOf(">", close) + 1 : end;
      } else {
        const close = html.indexOf(">", at);
        ended = close >= 0;
        i = ended ? close + 1 : end;
      }
      tokens.push({ kind: "comment", doctype: after === "!" && html[at + 2] !== "-", ended, at });
      text = i;
    } else i++;
  }
  words(end);
  return tokens;
}
