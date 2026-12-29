/**
 * The HTML and CSS of a built-in as a streamer reads it in a copy of their own. Here they are put together from parts, each
 * with the indents of its own file. Only for what is written in this folder and the themes: it goes by lines, and a brace or
 * a tag inside a comment or a string would put it off.
 */
const count = (text: string, what: RegExp): number => text.match(what)?.length ?? 0;
const joined = (lines: readonly string[]): string => {
  const text = lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text === "" ? "" : `${text}\n`;
};

/** Two spaces for every element a line is in, and for the next lines of a tag. */
export function tidyHtml(source: string): string {
  let depth = 0;
  const lines = source.split("\n").map((line) => {
    const text = line.trim();
    const before = text.startsWith("</") ? depth - 1 : depth;
    const out = text === "" ? "" : "  ".repeat(Math.max(0, before)) + text;
    const rest = text.replace(/<(?:br|img)\b[^>]*>/g, "");
    depth += count(rest, /<[a-z]/g) - count(rest, /<\/|\/>/g);
    return out;
  });
  return joined(lines);
}

/** Two spaces for every brace a line is in, and for the next lines of a declaration. */
export function tidyCss(source: string): string {
  let depth = 0;
  let open = false;
  let comment = false;
  const lines = source.split("\n").map((line) => {
    const text = line.trim();
    if (text === "") return "";
    const before = text.startsWith("}") ? depth - 1 : depth;
    const out = "  ".repeat(Math.max(0, before) + (open ? 1 : 0)) + (comment ? (text.startsWith("*") ? " " : "   ") : "") + text;
    if (!comment && text.startsWith("/*")) comment = true;
    if (comment) {
      comment = !text.endsWith("*/");
      return out;
    }
    depth += count(text, /\{/g) - count(text, /\}/g);
    open = depth > 0 && !/([;{}]|\*\/)$/.test(text);
    return out;
  });
  return joined(lines);
}
