/** The two code boxes of an HTML editor, HTML and CSS, where one of them has the room at a time. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { codeIn } from "./look-editor.js";

interface Box {
  value: string;
  selectionStart: number;
  shown: boolean;
  focus(): void;
  closest(): null;
}
const page = { waiting: [] as (() => void)[], on: null as Box | null };
/** What React does with a change by itself: it is drawn later, on a busy computer after the next frame. */
const drawn = (): void => void page.waiting.splice(0).forEach((draw) => draw());

const box = (shown: boolean): Box => ({
  value: "",
  selectionStart: 0,
  shown,
  // As in a page: one that is hidden takes no keyboard.
  closest: () => null,
  focus() {
    if (this.shown) page.on = this;
  },
});
let frames: (() => void)[] = [];
beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (does: () => void) => frames.push(does));
  vi.stubGlobal("document", { execCommand: (_: string, __: boolean, text: string) => page.on && (page.on.value += text) });
});
afterEach(() => {
  vi.unstubAllGlobals();
  frames = [];
  page.waiting = [];
  page.on = null;
});

it("17/picture-or-font a font goes into the CSS though that box isn't drawn yet", () => {
  const [html, css] = [box(true), box(false)];
  html.focus();
  const code = codeIn(
    { html: { current: html as unknown as HTMLTextAreaElement }, css: { current: css as unknown as HTMLTextAreaElement } },
    [],
    (where) => (where === "html" ? html : css).shown,
    (where) => page.waiting.push(() => ((html.shown = where === "html"), (css.shown = where === "css"))),
    (change) => (change(), drawn()),
  );
  code.put("css", "@font-face {}");
  // The next frame comes before React has drawn anything by itself.
  for (const frame of frames.splice(0)) frame();
  drawn();
  expect({ html: html.value, css: css.value }).toEqual({ html: "", css: "@font-face {}" });
});
