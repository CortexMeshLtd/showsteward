/** The app's style sheets as a window loads them, for the tests that read them. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../../../../..");
export const STATIC = path.join(ROOT, "apps/desktop/static");
const UI = path.join(ROOT, "packages/ui/src");

/** What it says of each file or sheet is worked out once: the windows share most of theirs. */
function once<T>(work: (of: string) => T): (of: string) => T {
  const done = new Map<string, T>();
  return (of) => {
    if (!done.has(of)) done.set(of, work(of));
    return done.get(of)!;
  };
}
const read = once((file) => readFileSync(file, "utf8").replaceAll("\r\n", "\n"));
/** The sheets a sheet is made of, in order: itself, or the ones it brings in with @import. */
export function sheetsOf(file: string): string[] {
  const inside = [...read(file).matchAll(/^@import "([^"]+)";/gm)].map((m) => path.join(path.dirname(file), m[1]!));
  return inside.length === 0 ? [file] : inside.flatMap(sheetsOf);
}
/** A sheet of apps/desktop/static with what it brings in, as one text. */
export const cssOf = (name: string): string => sheetsOf(path.join(STATIC, name)).map(read).join("\n");

/** Every sheet in static/, by its path in there. */
export const allSheets = (): string[] =>
  readdirSync(STATIC, { recursive: true })
    .map((f) => String(f).replaceAll("\\", "/"))
    .filter((f) => f.endsWith(".css"))
    .sort();

export interface Window {
  page: string;
  /** Name (from static/, or "ui") and text of every sheet it loads, in order. */
  sheets: { name: string; css: string }[];
}
/** A window's page and all it loads. The design system's sheet is one, "ui". */
export function windowOf(page: string): Window {
  const links = [...read(path.join(STATIC, page)).matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]!);
  const sheets = links.flatMap((href) =>
    href.startsWith("js/ui/")
      ? [{ name: "ui", css: uiCss() }]
      : sheetsOf(path.join(STATIC, href)).map((f) => ({ name: path.relative(STATIC, f).replaceAll("\\", "/"), css: read(f) })),
  );
  return { page, sheets };
}
const uiCss = (): string =>
  readdirSync(UI, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".css"))
    .map((f) => read(path.join(UI, f)))
    .join("\n");

const plain = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/"[^"\n]*"/g, '""');
/** A rule's selectors one by one: the commas inside :is(...) are not between selectors. */
function inList(list: string): string[] {
  let depth = 0;
  const parts = [""];
  for (const c of list) {
    if (c === "(") depth++;
    else if (c === ")") depth--;
    if (c === "," && depth === 0) parts.push("");
    else parts[parts.length - 1] += c;
  }
  return parts.map((s) => s.trim());
}
/** The selectors of every rule, whatever @media it is in. */
const selectors = once((css) =>
  [...plain(css).matchAll(/([^{};]+)\{/g)]
    .map((m) => m[1]!.trim())
    .filter((s) => !s.startsWith("@"))
    .flatMap((s) => inList(s)),
);
/** Classes a sheet styles wherever they are: `.name` on its own. */
export const ownClasses = (css: string): Set<string> => new Set(selectors(css).flatMap((s) => /^\.([\w-]+)$/.exec(s)?.[1] ?? []));
/** Every class a sheet names at all. */
export const namedClasses = (css: string): Set<string> => new Set(selectors(css).flatMap((s) => [...s.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]!)));
/** Classes a sheet's rules begin with, so not a state such as ".help-faq.open". */
export const leadingClasses = (css: string): Set<string> => new Set(selectors(css).flatMap((s) => /^\.([a-zA-Z][\w-]*)/.exec(s)?.[1] ?? []));

const isThere = once(existsSync);
const filesIn = once((file) =>
  [...read(file).matchAll(/(?:from|import\()\s*"(\.[^"]+)"/g)].flatMap(([, from]) => {
    const base = path.resolve(path.dirname(file), from!).replace(/\.js$/, "");
    return [".ts", ".tsx"].map((end) => base + end).filter(isThere);
  }),
);
/** The renderer files a window's program is made of, from its first file. */
export function filesOf(entry: string): string[] {
  const seen = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    filesIn(file).forEach(visit);
  };
  visit(path.join(ROOT, "apps/desktop/src/renderer", entry));
  return [...seen];
}
/** The classes a file gives its elements, as far as they are written out. */
export const classesUsed = once((file): Set<string> => {
  const found = new Set<string>();
  for (const [, quoted, braced] of read(file).matchAll(/className=(?:"([^"]*)"|\{((?:[^{}]|\{[^{}]*\})*)\})/g)) {
    const texts =
      quoted !== undefined ? [quoted] : [...braced!.matchAll(/"([^"]*)"|`([^`]*)`/g)].map((m) => (m[1] ?? m[2]!).replace(/\S*\$\{[^}]*\}\S*/g, " "));
    for (const text of texts) for (const name of text.split(/\s+/)) if (/^[a-zA-Z][\w-]*$/.test(name)) found.add(name);
  }
  return found;
});
