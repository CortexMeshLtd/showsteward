/**
 * The parts page (renderer/testing/parts-page.tsx) opened unseen in a browser, shared by the integration
 * tests of the windows' parts. Not a test file itself: Vitest runs only `*.unit.test.ts` and `*.int.test.ts`, and the
 * `.test.` in its name keeps it out of the packed app. The page has no network.
 *
 * Call usePartsPage() once at the top of a test file: it bundles the page and opens the browser before the
 * file's first test, and opens a fresh page before each test. `page` and `broken` then always mean the
 * current test's page. The page has a clock of its own that starts at NOON, so nothing hangs on when a test
 * is run, and `page.clock.runFor(ms)` lets time pass at once.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Locator, type Page } from "@playwright/test";
import { build, type Rolldown } from "vite";
import { afterAll, beforeAll, beforeEach, expect } from "vitest";

const src = path.dirname(fileURLToPath(import.meta.url));
const STATIC = path.resolve(src, "..", "static");
const PACKAGES = path.resolve(src, "..", "..", "..", "packages");
/** Where build-window.mjs copies each folder of styles from. */
const COPIED = { "/js/ui/": path.join(PACKAGES, "ui", "src"), "/js/overlay/": path.join(PACKAGES, "player", "page") };
/** What the page's clock says as it opens. */
export const NOON = Date.UTC(2026, 11, 29, 12, 0, 30);

let browser: Browser;
let code = "";
/** The current test's page. */
export let page: Page;
/** What went wrong on the page by itself: an exception nothing caught. */
export let broken: string[] = [];

/** `sheets`: the app's style sheets the parts are drawn with, after the design system's. */
export function usePartsPage({ sheets = ["app.css", "compact.css"], viewport = { width: 900, height: 700 } } = {}): void {
  const links = ["js/ui/showsteward-ui.css", ...sheets].map((sheet) => `<link rel="stylesheet" href="/${sheet}">`).join("");
  const html = `<!doctype html>${links}<div id="root"></div><script type="module" src="/parts.js"></script>`;
  beforeAll(async () => {
    const built = (await build({
      configFile: false,
      root: path.join(src, "renderer"),
      mode: "production",
      logLevel: "error",
      publicDir: false,
      resolve: { conditions: ["@showsteward/source", "browser", "module", "import", "default"], dedupe: ["react", "react-dom"] },
      oxc: { jsx: { runtime: "automatic" } },
      build: {
        write: false,
        target: "chrome140",
        minify: false,
        modulePreload: false,
        rolldownOptions: {
          input: path.join(src, "renderer", "testing", "parts-page.tsx"),
          output: { format: "es", codeSplitting: false },
        },
      },
    })) as Rolldown.RolldownOutput | Rolldown.RolldownOutput[];
    code = (Array.isArray(built) ? built[0]! : built).output[0].code;
    // Windows always has Edge; Chrome is what the test plan uses.
    browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch({ channel: "msedge" }));
  }, 120_000);
  afterAll(() => browser?.close());

  beforeEach(async () => {
    await page?.close();
    page = await browser.newPage({ viewport });
    page.setDefaultTimeout(8_000);
    broken = [];
    page.on("pageerror", (err) => broken.push(err.message));
    await page.route("**/*", async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
      if (pathname === "/parts.js") return route.fulfill({ contentType: "text/javascript", body: code });
      const [from, folder] = Object.entries(COPIED).find(([start]) => pathname.startsWith(start)) ?? ["/", STATIC];
      const file = path.join(folder, pathname.slice(from.length));
      return route.fulfill({ contentType: "text/css", body: await readFile(file, "utf8").catch(() => "") });
    });
    await page.clock.install({ time: NOON });
    await page.goto("https://parts.test/");
    await page.waitForFunction(() => "parts" in globalThis);
  });
}

/** Calls the page's stand-in for the background service. */
export const parts = <T = void>(method: string, ...args: unknown[]): Promise<T> =>
  page.evaluate(([name, given]) => (globalThis as unknown as { parts: Record<string, (...a: unknown[]) => unknown> }).parts[name]!(...given), [
    method,
    args,
  ] as const) as Promise<T>;

export const focusedOn = (target: Locator): Promise<boolean> =>
  target.evaluate((el: unknown) => (el as { ownerDocument: { activeElement: unknown } }).ownerDocument.activeElement === el);

/** Once two frames have really been drawn: what a page does about a scroll or a change of size has been done. */
export const drawn = (): Promise<void> =>
  page.evaluate(async () => {
    const { body } = (globalThis as unknown as { document: { body: { animate(frames: null, ms: number): { finished: Promise<unknown> } } } }).document;
    for (let i = 0; i < 2; i++) await body.animate(null, 1).finished;
  });

/** Once a question that has just opened takes a press: it holds them back for half a second (packages/ui, QUESTION_SETTLE_MS). */
export async function takesPresses(question: Locator): Promise<void> {
  await question.waitFor();
  await page.clock.runFor(500);
  await expect.poll(() => question.getAttribute("data-settling")).toBeNull();
}
