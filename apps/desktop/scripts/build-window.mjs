// Builds the windows' scripts and styles into dist/renderer, which the app serves at
// showsteward://app/js/:
//   main.js               the Dashboard: src/renderer/main.tsx bundled with React and @showsteward/ui (from source)
//   studio.js             the Studio: src/renderer/studio.tsx (code both windows share goes in chunks/)
//   extra-window.js       a window of the streamer's own (D-61, src/renderer/extra-window.tsx)
//   web-player-sound.js   the hidden page that carries the web player's sound (src/renderer/web-player-sound.ts)
//   second-copy.js        X-13, the dialog a second copy shows when the running one does not answer (src/renderer/second-copy.tsx)
//   modview-window.js     MV-18, the top of a mod view window (src/renderer/modview-dash/window-top.tsx)
//   gallery/gallery.js    the design-system gallery, loaded on demand (#gallery); left out of packages
//   ui/*.css              the design system's styles (index.html links ui/showsteward-ui.css)
//   overlay/*.css         the overlay page's styles, for the overlay drawn in Overlay layouts
// and dist/deck-page/ (index.html and assets/), the web deck page the LAN listener serves (K-01 to K-05),
// and, in dist/, build-info.json (when it was built) and third-party-components.json (src/notices/components.ts).
// One bundle, loaded from the page's own origin, keeps the CSP as strict as it is: no inline
// script, no eval, nothing remote. Type-checking is `tsc -b`'s job; this only bundles.
//
//   node apps/desktop/scripts/build-window.mjs      (part of `pnpm build`, `pnpm dev` and `pnpm package`)
import { cp, mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "vite";

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rendererDir = path.join(appDir, "src", "renderer");
const uiSrc = path.resolve(appDir, "..", "..", "packages", "ui", "src");
const out = path.join(appDir, "dist", "renderer");

await rm(out, { recursive: true, force: true });

try {
  await build({
    configFile: false,
    root: rendererDir,
    mode: "production",
    logLevel: "warn",
    base: "./",
    publicDir: false,
    // Read the workspace packages from source, as the tests do; one copy of React.
    resolve: { conditions: ["@showsteward/source", "browser", "module", "import", "default"], dedupe: ["react", "react-dom"] },
    oxc: { jsx: { runtime: "automatic" } },
    build: {
      outDir: out,
      emptyOutDir: false,
      // Electron 45 ships Chromium 142.
      target: "chrome140",
      minify: true,
      sourcemap: true,
      // No preload helper: it would inject <link> tags for a chunk the app serves from disk anyway.
      modulePreload: false,
      reportCompressedSize: false,
      rolldownOptions: {
        input: {
          main: path.join(rendererDir, "main.tsx"),
          studio: path.join(rendererDir, "studio.tsx"),
          "extra-window": path.join(rendererDir, "extra-window.tsx"),
          "web-player-sound": path.join(rendererDir, "web-player-sound.ts"),
          "second-copy": path.join(rendererDir, "second-copy.tsx"),
          "modview-window": path.join(rendererDir, "modview-dash", "window-top.tsx"),
        },
        output: {
          format: "es",
          entryFileNames: "[name].js",
          // The gallery chunk keeps the path electron-builder's config leaves out (dist/renderer/gallery).
          chunkFileNames: (chunk) =>
            chunk.facadeModuleId?.replaceAll("\\", "/").endsWith("/gallery/gallery.tsx") ? "gallery/gallery.js" : "chunks/[name]-[hash].js",
        },
      },
    },
  });
} catch (error) {
  process.stderr.write(`build-window: bundling the window script failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}

// The web deck's page (roadmap 11.3; K-01 to K-05), which the Core's LAN listener serves to phones
// and tablets: index.html for `/` and `/pair`, and its files from assets/ (names of
// [A-Za-z0-9._-] only). No inline script or style, so its CSP stays 'self'.
const deckDir = path.join(rendererDir, "deck");
const deckOut = path.join(appDir, "dist", "deck-page");
try {
  await build({
    configFile: false,
    root: deckDir,
    mode: "production",
    logLevel: "warn",
    base: "/",
    publicDir: false,
    resolve: { conditions: ["@showsteward/source", "browser", "module", "import", "default"], dedupe: ["react", "react-dom"] },
    oxc: { jsx: { runtime: "automatic" } },
    build: {
      outDir: deckOut,
      emptyOutDir: true,
      assetsDir: "assets",
      // What phones and tablets on a home network still run.
      target: ["es2020", "safari15", "chrome100", "firefox100"],
      minify: true,
      sourcemap: false,
      modulePreload: false,
      // Everything as a file under assets/: the CSP has no data: for scripts or styles.
      assetsInlineLimit: 0,
      reportCompressedSize: false,
      rolldownOptions: { input: path.join(deckDir, "index.html") },
    },
  });
} catch (error) {
  process.stderr.write(`build-window: bundling the web deck failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
process.stdout.write(`build-window: web deck page written to ${path.relative(process.cwd(), deckOut) || deckOut}\n`);

// The design system's styles, beside the script (index.html links js/ui/showsteward-ui.css).
await cp(uiSrc, path.join(out, "ui"), {
  recursive: true,
  filter: async (file) => (await stat(file)).isDirectory() || file.endsWith(".css"),
});
await removeEmptyFolders(path.join(out, "ui"));

// The overlay page's own styles (the app's windows run the real player in a shadow root, preview-player.ts, and link
// js/overlay/player.css, so it looks as the OBS source does; and, as the app's windows follow the PC's
// "reduce motion" setting, reduced-motion.css, which the page in OBS does not load).
await mkdir(path.join(out, "overlay"), { recursive: true });
for (const file of ["player.css", "reduced-motion.css"])
  await cp(path.resolve(appDir, "..", "..", "packages", "player", "page", file), path.join(out, "overlay", file));

async function removeEmptyFolders(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) await removeEmptyFolders(path.join(dir, entry.name));
  }
  if ((await readdir(dir)).length === 0) await rm(dir, { recursive: true });
}

process.stdout.write(`build-window: window script written to ${path.relative(process.cwd(), out) || out}\n`);

// When this copy was built (S-24's version line) and the packages that ship in it (X-15), read
// offline from node_modules. Compiled by `tsc -b`, which every caller of this script runs first.
try {
  const { writeBuildInfo } = await import(pathToFileURL(path.join(appDir, "dist", "notices", "components.js")).href);
  const { components } = await writeBuildInfo(appDir);
  process.stdout.write(
    `build-window: build date and ${components} third-party components written to ${path.relative(process.cwd(), path.join(appDir, "dist"))}\n`,
  );
} catch (error) {
  process.stderr.write(`build-window: listing the third-party components failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
