/**
 * UX-154: the light theme's own rules (app/light-theme.css) reach WCAG AA: viewers' name
 * colours in the chat previews, the selected element's name on S-O02, and control edges on bg-4 surfaces. Measured from the files, against tokens.css's light theme.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { contrast } from "./chat/chat-format.js";
import { cssOf } from "./testing/style-sheets.js";

const root = path.resolve(import.meta.dirname, "../../../..");
const read = (file: string): string => readFileSync(path.join(root, file), "utf8");
const tokens = read("packages/ui/src/tokens/tokens.css");
const appCss = cssOf("app/light-theme.css");

/** A token's value in a block of tokens.css, e.g. light("--bg-4"). */
function tokenIn(selector: string, name: string): string {
  const block = tokens.slice(tokens.indexOf(selector)).split("}")[0]!;
  const value = new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, "i").exec(block)?.[1];
  if (!value) throw new Error(`${name} not in ${selector}`);
  return value;
}
const light = (name: string): string => tokenIn('[data-theme="light"] {', name);

/** color-mix(in srgb, c p%, #000): each channel scaled by p. */
function darkened(colour: string, percent: number): string {
  const channels = [1, 3, 5].map((i) => Math.round((parseInt(colour.slice(i, i + 2), 16) * percent) / 100));
  return `#${channels.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

/** The light theme's rule for a selector in its sheet. */
function lightRule(selector: string): string {
  const at = appCss.lastIndexOf(`[data-theme="light"] ${selector}`);
  expect(at, selector).toBeGreaterThan(0);
  return appCss.slice(at).split("}")[0]!;
}

describe("the light theme reaches AA where it did not (UX-154)", () => {
  it("darkens every pastel name colour of the chat previews to 4.5:1 or more on the panels", () => {
    const mix = /color-mix\(in srgb, var\(--who\) (\d+)%, #000\)/.exec(lightRule(".chat-named"));
    expect(mix).not.toBeNull();
    const percent = Number(mix![1]);
    const builtin = read("apps/desktop/src/renderer/commands/builtin-editor.tsx");
    const names = [...builtin.matchAll(/viewer\([^)]*?"(#[0-9a-f]{6})"\)/gi)].map((m) => m[1]!);
    expect(names.length).toBeGreaterThanOrEqual(5);
    for (const counter of [".ctr-mod", ".ctr-viewer", ".ctr-asker"]) {
      const m = /color-mix\(in srgb, (#[0-9a-f]{6}) (\d+)%, #000\)/.exec(lightRule(`.ctr-chat ${counter}`));
      expect(m, counter).not.toBeNull();
      expect(Number(m![2])).toBe(percent);
      names.push(m![1]!);
    }
    for (const name of new Set(names)) {
      for (const surface of ["--bg-1", "--bg-2", "--bg-3"]) {
        expect(contrast(darkened(name, percent), light(surface)), `${name} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("uses the accent's text colour for S-O02's selected element, 4.5:1 or more on bg-3 with every accent", () => {
    expect(lightRule('.ol-item-name[aria-current="true"]')).toContain("var(--accent-fg)");
    const accents = [
      light("--accent-fg"),
      ...["cyan", "violet", "green", "amber"].map((a) => tokenIn(`[data-theme="light"][data-accent="${a}"] {`, "--accent-fg")),
    ];
    for (const accent of accents) expect(contrast(accent, light("--bg-3")), accent).toBeGreaterThanOrEqual(4.5);
  });

  it("gives control edges 3:1 on bg-4 surfaces", () => {
    const at = appCss.lastIndexOf("--control-edge: #");
    const block = appCss.slice(appCss.lastIndexOf('[data-theme="light"]', at), appCss.indexOf("}", at));
    const edge = /--control-edge: (#[0-9a-f]{6})/.exec(block)![1]!;
    expect(block).toContain(".toast");
    expect(contrast(edge, light("--bg-4"))).toBeGreaterThanOrEqual(3);
    // The theme's own value, which this stands in for on bg-4, falls short there.
    expect(contrast(light("--control-edge"), light("--bg-4"))).toBeLessThan(3);
  });
});

describe("white letters on a round picture that stands in for a photo", () => {
  it.each([
    ["the channel a shared-chat line came from", "app/shield-shared-chat.css", ".chat-src-pic"],
    ["a connected account", "app/connections.css", ".avatar"],
  ])("are 4.5:1 or more: %s", (_what, sheet, selector) => {
    const fills = [...cssOf(sheet).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, rule]) =>
        rule!
          .trim()
          .replace(/^\/\*[\s\S]*\*\/\s*/, "")
          .startsWith(selector),
      )
      .flatMap(([, , body]) => [...(/background: ([^;]+);/.exec(body!)?.[1]?.matchAll(/#[0-9a-f]{6}/g) ?? [])].map((m) => m[0]));
    expect(fills.length).toBeGreaterThan(1);
    for (const fill of fills) expect(contrast("#ffffff", fill), fill).toBeGreaterThanOrEqual(4.5);
  });
});
