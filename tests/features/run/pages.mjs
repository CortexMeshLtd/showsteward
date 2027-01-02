// What the @screen scenarios need once for a whole run (vitest.config.ts, globalSetup; half a second): a browser, and the windows' pages built from source.
// The same source and settings as the app's own build (apps/desktop/scripts/build-window.mjs), left readable. With them the app's
// preload, on what stands in for Electron in a page (electron-page.ts).
import { cpSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { build } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..", "..");
const renderer = path.join(repo, "apps", "desktop", "src", "renderer");
/** Where they are put: what the app serves under /js/, and the preload. */
export const PAGES = path.join(repo, "tests", "features", "output", "pages");
/** The music page, for the scenarios about the sound itself (sound-page.ts). */
const MUSIC = path.join(repo, "packages", "player");
const MOD_PAGE = path.join(repo, "apps", "relay", "src", "modview-page", "client", "main.ts");
/** The web deck's page, which ShowSteward serves to a phone or tablet (deck-page.ts). */
const DECK = path.join(renderer, "deck");
const COPIED = { ui: path.join(repo, "packages", "ui", "src"), overlay: path.join(repo, "packages", "player", "page") };

const source = { conditions: ["@showsteward/source", "browser", "module", "import", "default"], dedupe: ["react", "react-dom"] };
const common = { configFile: false, mode: "production", logLevel: "warn", publicDir: false };
// Written over and never emptied: another run may be reading them.
const output = { outDir: PAGES, emptyOutDir: false, target: "chrome140", minify: false, modulePreload: false, reportCompressedSize: false };

/**
 * One browser for the whole run, which every file's scenarios open windows of their own in. With one each, forty started and closed
 * at once, and Chrome told to close as it starts sometimes never does (2 of 96, 2026-12-30). Ended outright: nothing in it is kept.
 * Windows always has Edge; Chrome is what the test plan uses.
 *
 * Reached through a pipe (a socket file on a Mac) and not a port: a run makes thousands of connections, the system hands a port out
 * again while an old one still holds it, and a file of scenarios whose way to the browser was never answered didn't begin (2027-01-02).
 */
const startBrowser = () => {
  const port = process.platform === "win32" ? `\\\\.\\pipe\\showsteward-browser-${process.pid}` : path.join(tmpdir(), `showsteward-${process.pid}.sock`);
  const start = (channel) => chromium.launchServer({ channel, args: FRAMES, port });
  return start("chrome").catch(() => start("msedge"));
};
/** What it says of itself is the pipe, "/" and the page to ask for; whoever connects wants the two apart. */
const wayTo = (browser) => browser.wsEndpoint().replace(/^(.*)(\/[^/]+)$/, "ws+unix:$1:$2");
/** A frame is drawn as soon as it is asked for, and not at the next sixtieth of a second: a page is looked at after each. */
const FRAMES = ["--disable-frame-rate-limit", "--disable-gpu-vsync"];

export default async function beforeTheRun(project) {
  const [browser] = await Promise.all([startBrowser(), makePages()]);
  project.provide("browser", wayTo(browser));
  return async () => {
    await browser.kill();
    if (process.platform !== "win32") rmSync(browser.wsEndpoint().replace(/\/[^/]+$/, ""), { force: true });
  };
}

async function makePages() {
  await Promise.all([
    // Each in one file: a part the app loads when it is first needed would arrive, and then run at a moment nothing can see.
    ...["main", "studio", "extra-window", "second-copy", "modview-window"].map((name) =>
      build({
        ...common,
        root: renderer,
        base: "./",
        resolve: source,
        oxc: { jsx: { runtime: "automatic" } },
        build: {
          ...output,
          rolldownOptions: {
            input: { [name]: path.join(renderer, name === "modview-window" ? "modview-dash/window-top.tsx" : `${name}.tsx`) },
            output: { format: "es", entryFileNames: "[name].js", codeSplitting: false },
          },
        },
      }),
    ),
    build({
      ...common,
      root: here,
      plugins: [{ name: "preload-electron", enforce: "pre", transform: (code, id) => (id.endsWith("preload.cts") ? asModule(code) : null) }],
      resolve: { alias: [{ find: "electron", replacement: path.join(here, "electron-page.ts") }] },
      build: {
        ...output,
        rolldownOptions: {
          input: { preload: path.join(repo, "apps", "desktop", "src", "preload.cts") },
          output: { format: "iife", entryFileNames: "preload.js" },
        },
      },
    }),
    // The page my moderators have, for their browsers (mod-browser.ts).
    build({
      ...common,
      root: path.dirname(MOD_PAGE),
      plugins: [{ name: "says-its-app", enforce: "pre", transform: (code, id) => (path.resolve(id) === MOD_PAGE ? saysItsApp(code) : null) }],
      resolve: source,
      build: { ...output, rolldownOptions: { input: { "mod-view": MOD_PAGE }, output: { format: "iife", entryFileNames: "[name].js" } } },
    }),
    build({
      ...common,
      root: DECK,
      base: "/",
      resolve: source,
      oxc: { jsx: { runtime: "automatic" } },
      build: {
        ...output,
        outDir: path.join(PAGES, "deck"),
        assetsDir: "assets",
        // Its policy has no "data:" for them, as in the app's own build.
        assetsInlineLimit: 0,
        rolldownOptions: {
          input: path.join(DECK, "index.html"),
          output: { entryFileNames: "assets/deck.js", assetFileNames: "assets/[name][extname]", codeSplitting: false },
        },
      },
    }),
    build({
      ...common,
      root: MUSIC,
      resolve: source,
      build: {
        ...output,
        outDir: path.join(PAGES, "music"),
        lib: { entry: path.join(MUSIC, "src", "music-page.ts"), formats: ["es"], fileName: () => "music.js" },
      },
    }),
    // The overlay page (overlay-browser.ts), as packages/player/scripts/build-page.mjs has it: a frame without an origin can't ask for a module.
    ...[
      ["page.ts", "player.js", "es"],
      ["look-frame/frame.ts", "look.js", "iife"],
    ].map(([entry, name, format]) =>
      build({
        ...common,
        root: MUSIC,
        resolve: source,
        build: {
          ...output,
          outDir: path.join(PAGES, "overlay-page"),
          lib: { entry: path.join(MUSIC, "src", entry), formats: [format], name: "ShowSteward", fileName: () => name },
        },
      }),
    ),
  ]);
  for (const file of ["index.html", "player.css", "mixer-sound.js", "mixer-socket.js"])
    cpSync(path.join(MUSIC, "page", file), path.join(PAGES, "overlay-page", file));
  cpSync(path.join(MUSIC, "page", "music.html"), path.join(PAGES, "music", "index.html"));
  cpSync(path.join(MUSIC, "page", "cushion.js"), path.join(PAGES, "music", "cushion.js"));
  for (const [name, folder] of Object.entries(COPIED))
    cpSync(folder, path.join(PAGES, name), { recursive: true, filter: (file) => statSync(file).isDirectory() || file.endsWith(".css") });
}

/** The mod view's page starts itself, and says to nobody what it made: a moderator's browser here (mod-browser.ts) has to know. */
function saysItsApp(code) {
  const line = "void app.boot();";
  if (!code.includes(line)) throw new Error("the mod view's main.ts no longer starts as pages.mjs expects");
  return code.replace(line, `Object.assign(window, { app });\n  ${line}`);
}

/** The preload takes Electron as CommonJS does (it has to, in the app); here it is a module like any other. */
function asModule(code) {
  const line = /import electron = require\("electron"\);/;
  if (!line.test(code)) throw new Error("preload.cts no longer takes Electron as pages.mjs expects");
  return code.replace(line, 'import * as electron from "electron";');
}
