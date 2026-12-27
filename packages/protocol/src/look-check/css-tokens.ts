/**
 * Reads a look's CSS into the pieces a browser would (CSS Syntax 3), with where each starts: names with their escapes
 * read (`\75 rl(` is `url(`), addresses, strings and comments. As for the HTML, it is what makes the checker's answers
 * right, not what keeps a look safe.
 */
export type CssToken =
  | { readonly kind: "name" | "function" | "at" | "string" | "address"; readonly text: string; readonly at: number }
  | { readonly kind: "number"; readonly value: number; readonly unit: string; readonly at: number }
  /** One other character: a brace, a colon, a comma. */
  | { readonly kind: "mark"; readonly text: string; readonly at: number }
  | { readonly kind: "unended"; readonly text: "comment" | "string" | "address"; readonly at: number };

const SPACE = /[\t\n\f\r ]/;
const NAME_START = /[A-Za-z_\u0080-\uffff]/;
const NAME = /[A-Za-z0-9_\-\u0080-\uffff]/;

export function readCss(css: string): CssToken[] {
  const tokens: CssToken[] = [];
  const end = css.length;
  let i = 0;

  /** One escape, `i` at the backslash. */
  const escape = (): string => {
    i++;
    const hex = /^[0-9a-fA-F]{1,6}/.exec(css.slice(i, i + 6))?.[0];
    if (hex === undefined) return css[i++] ?? "\ufffd";
    i += hex.length;
    if (css[i] === "\r" && css[i + 1] === "\n") i += 2;
    else if (i < end && SPACE.test(css[i]!)) i++;
    const code = Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "\ufffd";
  };
  const isEscape = (at: number): boolean => css[at] === "\\" && at + 1 < end && !/[\n\r\f]/.test(css[at + 1]!);
  const startsName = (at: number): boolean => {
    const c = css[at] ?? "";
    if (c === "-") return css[at + 1] === "-" || NAME_START.test(css[at + 1] ?? "") || isEscape(at + 1);
    return NAME_START.test(c) || isEscape(at);
  };
  const readName = (): string => {
    let out = "";
    while (i < end) {
      if (isEscape(i)) out += escape();
      else if (NAME.test(css[i]!)) out += css[i++];
      else break;
    }
    return out;
  };
  const readString = (): void => {
    const at = i;
    const quote = css[i++];
    let out = "";
    while (i < end && css[i] !== quote) {
      if (/[\n\r\f]/.test(css[i]!)) return void tokens.push({ kind: "unended", text: "string", at });
      if (css[i] === "\\") {
        if (i + 1 < end && /[\n\r\f]/.test(css[i + 1]!)) i += 2;
        else out += escape();
      } else out += css[i++];
    }
    if (i >= end) return void tokens.push({ kind: "unended", text: "string", at });
    i++;
    tokens.push({ kind: "string", text: out, at });
  };

  while (i < end) {
    const at = i;
    const c = css[i]!;
    if (SPACE.test(c)) i++;
    else if (c === "/" && css[i + 1] === "*") {
      const close = css.indexOf("*/", i + 2);
      if (close < 0) tokens.push({ kind: "unended", text: "comment", at });
      i = close < 0 ? end : close + 2;
    } else if (c === '"' || c === "'") readString();
    else if (/[0-9]/.test(c) || (/[.+-]/.test(c) && /^[+-]?\.?[0-9]/.test(css.slice(i, i + 3)))) {
      const text = /^[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?/.exec(css.slice(i, i + 64))?.[0] ?? c;
      i += text.length;
      const unit = css[i] === "%" ? css[i++]! : startsName(i) ? readName().toLowerCase() : "";
      tokens.push({ kind: "number", value: Number(text), unit, at });
    } else if (c === "@" && startsName(i + 1)) {
      i++;
      tokens.push({ kind: "at", text: readName().toLowerCase(), at });
    } else if (c === "#" && i + 1 < end && (NAME.test(css[i + 1]!) || isEscape(i + 1))) {
      // An id or a colour: read whole, so "#url" is no name.
      i++;
      tokens.push({ kind: "mark", text: `#${readName()}`, at });
    } else if (startsName(i)) {
      const name = readName();
      if (css[i] !== "(") tokens.push({ kind: "name", text: name, at });
      else {
        i++;
        tokens.push({ kind: "function", text: name.toLowerCase(), at });
        if (name.toLowerCase() === "url") {
          while (i < end && SPACE.test(css[i]!)) i++;
          if (css[i] !== '"' && css[i] !== "'") {
            const from = i;
            let address = "";
            while (i < end && css[i] !== ")") address += css[i] === "\\" ? escape() : css[i++];
            tokens.push(i >= end ? { kind: "unended", text: "address", at } : { kind: "address", text: address.trim(), at: from });
          }
        }
      }
    } else {
      i++;
      tokens.push({ kind: "mark", text: c, at });
    }
  }
  return tokens;
}
