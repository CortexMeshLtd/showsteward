/**
 * S-19 "Reduce motion": every CSS rule about reduced motion in the app's windows comes in a pair, so the setting
 * can say On or Off as well as Match Windows (base.css explains the marks). A rule under
 * `@media (prefers-reduced-motion: reduce)` must step aside when <html data-motion="full">, and the same rule
 * must apply when <html data-motion="reduce">, whatever Windows says.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const FOLDERS = ["packages/ui/src", "apps/desktop/static"];

function cssFiles(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? cssFiles(join(dir, entry.name)) : entry.name.endsWith(".css") ? [join(dir, entry.name)] : [],
  );
}

/** The selectors of each rule inside the reduced-motion media blocks, and the whole text outside them. */
function split(css: string): { inside: string[]; outside: string } {
  const inside: string[] = [];
  let outside = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const media = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{/g;
  let match: RegExpExecArray | null;
  while ((match = media.exec(outside))) {
    let depth = 1;
    let end = media.lastIndex;
    while (depth > 0 && end < outside.length) {
      if (outside[end] === "{") depth++;
      else if (outside[end] === "}") depth--;
      end++;
    }
    const body = outside.slice(media.lastIndex, end - 1);
    for (const rule of body.matchAll(/([^{}]+)\{[^{}]*\}/g)) inside.push(...rule[1]!.split(",").map((s) => s.trim()));
    outside = outside.slice(0, match.index) + outside.slice(end);
    media.lastIndex = match.index;
  }
  return { inside, outside };
}

const ALL = FOLDERS.flatMap(cssFiles);

describe("reduce motion follows S-19", () => {
  it("finds the app's style sheets", () => {
    expect(ALL.some((f) => f.endsWith("base.css"))).toBe(true);
    expect(ALL.some((f) => f.endsWith("dashboard.css"))).toBe(true);
  });

  it.each(ALL)("%s: each reduced-motion rule steps aside for Off and is there for On", (file) => {
    const { inside, outside } = split(readFileSync(join(root, file), "utf8"));
    const flat = outside.replace(/\s+/g, " ");
    for (const selector of inside) {
      expect(selector, `${file}: ${selector}`).toMatch(/^:root:not\(\[data-motion="full"\]\) /);
      const on = selector.replace(':root:not([data-motion="full"]) ', ':root[data-motion="reduce"] ');
      expect(flat.includes(on), `${file}: no "${on}" rule`).toBe(true);
    }
  });
});
