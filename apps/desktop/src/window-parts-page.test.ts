/**
 * The parts page (renderer/testing/parts-page.tsx) opened unseen in a browser, shared by the window-parts
 * integration tests. Not a test file itself: Vitest runs only `*.unit.test.ts` and `*.int.test.ts`, and the
 * `.test.` in its name keeps it out of the packed app. The page has no network.
 *
 * Call usePartsPage() once at the top of a test file: it bundles the page and opens the browser before the
 * file's first test, and opens a fresh page before each test. `page` and `broken` then always mean the
 * current test's page.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Locator, type Page } from "@playwright/test";
import { build, type Rolldown } from "vite";
import { afterAll, beforeAll, beforeEach } from "vitest";

const src = path.dirname(fileURLToPath(import.meta.url));
const STATIC = path.resolve(src, "..", "static");
const UI = path.resolve(src, "..", "..", "..", "packages", "ui", "src");
const HTML = `<!doctype html><link rel="stylesheet" href="/js/ui/showsteward-ui.css"><link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/compact.css"><div id="root"></div><script type="module" src="/parts.js"></script>`;

let browser: Browser;
let code = "";
/** The current test's page. */
export let page: Page;
/** What went wrong on the page by itself: an exception nothing caught. */
export let broken: string[] = [];

export function usePartsPage(): void {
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
    page = await browser.newPage({ viewport: { width: 900, height: 700 } });
    page.setDefaultTimeout(8_000);
    broken = [];
    page.on("pageerror", (err) => broken.push(err.message));
    await page.route("**/*", async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/") return route.fulfill({ contentType: "text/html", body: HTML });
      if (pathname === "/parts.js") return route.fulfill({ contentType: "text/javascript", body: code });
      const file = pathname.startsWith("/js/ui/") ? path.join(UI, pathname.slice(7)) : path.join(STATIC, pathname);
      return route.fulfill({ contentType: "text/css", body: await readFile(file, "utf8").catch(() => "") });
    });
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
