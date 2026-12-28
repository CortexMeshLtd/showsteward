/**
 * SVG is a document, not just a picture: it can carry scripts, event handlers, links to other
 * files and embedded HTML. ShowSteward does not rewrite SVG (that needs a full XML parser and a
 * sanitiser, which are new dependencies); it accepts only SVG that is plainly a drawing, and
 * refuses the rest with a reason, so the streamer can export a PNG instead.
 *
 * Accepted SVG is also only ever shown through <img> (where browsers run no script and load
 * nothing else), and the overlay server sends it with a sandboxing Content-Security-Policy, so a
 * check that misses something still cannot run.
 */

import { svgTrouble, type SvgTrouble } from "@showsteward/protocol";

const TROUBLE: Readonly<Record<SvgTrouble, string>> = {
  repeats: "This SVG draws the same shapes too many times over, so it cannot be used safely. Export it as a PNG, then add that.",
  damaged: "The SVG picture is damaged, so it cannot be used.",
};
const REFUSE = "This SVG has scripts, links to other files or embedded web content, so it cannot be used safely. Export it as a PNG, then add that.";

/** Turns numeric character references (&#106; &#x6A;) into characters, so they cannot hide a word below. */
function decodeReferences(text: string): string {
  return text.replace(/&#(x[0-9a-f]+|[0-9]+);?/gi, (_, code: string) => {
    const n = code[0] === "x" || code[0] === "X" ? Number.parseInt(code.slice(1), 16) : Number.parseInt(code, 10);
    return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
  });
}

/** Turns a style's own escapes (u\72l, \75 rl) into characters, for the same reason. A plain drawing's text reads the same. */
function decodeStyleEscapes(text: string): string {
  return text.replace(/\\(?:([0-9a-f]{1,6})(?:\r\n|[ \t\r\n\f])?|\r\n|([^]))/gi, (_, code: string | undefined, char: string | undefined) => {
    if (code === undefined) return char === undefined || /[\n\r\f]/.test(char) ? "" : char;
    const n = Number.parseInt(code, 16);
    return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : "\ufffd";
  });
}

const FORBIDDEN: readonly RegExp[] = [
  /<!entity/i,
  /<\?xml-stylesheet/i,
  /<\s*(?:[a-z0-9_-]+:)?(?:script|foreignobject|iframe|embed|object|audio|video|handler|listener)\b/i,
  /\son[a-z]+\s*=/i, // event handlers: onload=, onclick=, ...
  /javascript:|vbscript:|data:\s*text\/html/i,
  /@import/i,
  /url\(\s*['"]?\s*(?!#)/i, // url() only to something inside the file
  /(?:image-set|cross-fade)\(/i, // the other ways a style loads a picture, which a drawing never needs
  /\bsrc\(\s*(?:['"]|var\()/i,
  // href and xlink:href only to something inside the file: never another file or a web address.
  /(?:^|[\s"'])(?:[a-z]+:)?href\s*=\s*(?:"\s*(?!#)|'\s*(?!#)|(?!["'#]))/i,
  /attributename\s*=\s*["']?\s*(?:[a-z]+:)?href/i, // <animate> or <set> changing a link
];

/** A doctype with an internal subset: entities, the way to smuggle in anything. */
function hasSubset(text: string): boolean {
  // Each looked for once, however many doctypes there are.
  let end = -1;
  let bracket = -1;
  for (const { index } of text.matchAll(/<!doctype/gi)) {
    if (end < index) end = (text.indexOf(">", index) + 1 || text.length + 1) - 1;
    if (bracket < index) bracket = (text.indexOf("[", index) + 1 || text.length + 1) - 1;
    if (bracket < end) return true;
  }
  return false;
}

/** Null when the SVG is plainly a drawing; otherwise the reason it is refused. */
export function checkSvg(text: string): string | null {
  if (text.includes("\u0000")) return REFUSE;
  if (!/<svg[\s>]/i.test(text)) return "The file is not an SVG picture.";
  const plain = decodeReferences(text);
  for (const version of [text, plain, decodeStyleEscapes(plain)]) {
    if (hasSubset(version) || FORBIDDEN.some((pattern) => pattern.test(version))) return REFUSE;
  }
  const trouble = svgTrouble(text);
  return trouble && TROUBLE[trouble];
}

/** Pixels from the root element's width and height, or else its viewBox; null when not given in plain numbers. */
export function svgSize(text: string): { width: number | null; height: number | null } {
  const at = text.search(/<svg\b/i);
  const end = at < 0 ? -1 : text.indexOf(">", at);
  const root = end < 0 ? "" : text.slice(at + 4, end);
  const attr = (name: string): string | null => new RegExp(`(?:^|\\s)${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(root)?.[1] ?? null;
  const px = (value: string | null): number | null => {
    const m = value === null ? null : /^\s*([0-9]+(?:\.[0-9]+)?)\s*(px)?\s*$/i.exec(value);
    const n = m ? Math.round(Number(m[1])) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  let width = px(attr("width"));
  let height = px(attr("height"));
  if (width === null || height === null) {
    const box = attr("viewBox")
      ?.trim()
      .split(/[\s,]+/)
      .map(Number);
    if (box && box.length === 4 && box.every(Number.isFinite)) {
      width ??= Math.round(box[2] ?? 0) || null;
      height ??= Math.round(box[3] ?? 0) || null;
    }
  }
  return { width, height };
}
