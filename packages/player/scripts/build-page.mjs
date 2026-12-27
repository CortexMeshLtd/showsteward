// Bundles the pages OBS loads, each into its own folder under dist/ (so git and lint ignore them like
// all build output; tsc -b never writes there):
//   dist/overlay-page/  src/page.ts as player.js, page/index.html, page/player.css, the MIXER files, and src/look-frame/frame.ts as
//                       look.js, a classic script: a frame without an origin can't ask for a module (decision 72)
//   dist/music-page/    src/music-page.ts as music.js, page/music.html as index.html, page/cushion.js, the MIXER files
//   dist/theme-page-file/theme-page.html    the page a theme is exported as, in one file (theme-page.mjs)
// The Core's overlay server serves the first two as the `overlay` and `music` mounts: http://127.0.0.1:<port>/overlay/
// and /music/. A bundle (with @showsteward/protocol and zod in it) is needed because a browser cannot
// resolve the workspace packages by name.
//
// Page build id: a hash of the page's files, baked into its script (which reads it) and written beside
// them as page-build.json ({"build": "<id>"}). The Core sends it to every page it greets, so a page still
// running older code in OBS after an update reloads itself once (src/page-reload.ts). The same files
// always give the same id.
//
//   node packages/player/scripts/build-page.mjs      (part of `pnpm build`, after `tsc -b`)
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { buildThemePageHtml } from "./theme-page.mjs";

const playerDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** Stands in for the build id while bundling; replaced once the id (a hash of the result) is known. */
const PLACEHOLDER = "ss-page-build-placeholder";
/** The page's sound on its way to the mixer (src/mixer-link/outlet.ts): one runs in the audio thread, one is a worker. */
const MIXER = { "mixer-sound.js": "mixer-sound.js", "mixer-socket.js": "mixer-socket.js" };

/** `files`: page/<from> -> its name in the folder. `extra`: other scripts of the page's own, entry -> name. */
async function buildPage({ name, entry, script: scriptName, files, extra = {} }) {
  const out = path.join(playerDir, "dist", name);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });

  const bundle = (from, to, format) =>
    build({
      configFile: false,
      root: playerDir,
      logLevel: "warn",
      // Read the workspace packages from source, as the tests do.
      resolve: { conditions: ["@showsteward/source", "browser", "module", "import", "default"] },
      publicDir: false,
      define: { __SHOWSTEWARD_PAGE_BUILD__: JSON.stringify(PLACEHOLDER) },
      build: {
        outDir: out,
        emptyOutDir: false,
        // OBS 32 and 33 ship Chromium 127 or later.
        target: "chrome127",
        minify: true,
        sourcemap: false,
        reportCompressedSize: false,
        lib: { entry: path.join(playerDir, "src", from), formats: [format], name: "ShowSteward", fileName: () => to },
      },
    });
  try {
    await bundle(entry, scriptName, "es");
    for (const [from, to] of Object.entries(extra)) await bundle(from, to, "iife");
  } catch (error) {
    process.stderr.write(`build-page: bundling ${name} failed: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }

  for (const [from, to] of Object.entries(files)) await cp(path.join(playerDir, "page", from), path.join(out, to));

  const script = path.join(out, scriptName);
  const bundled = await readFile(script, "utf8");
  if (!bundled.includes(PLACEHOLDER)) {
    process.stderr.write(`build-page: the page build id was not found in ${scriptName} (is src/${entry} still reading __SHOWSTEWARD_PAGE_BUILD__?)\n`);
    process.exit(1);
  }
  const hash = createHash("sha256").update(bundled);
  for (const file of [...Object.values(files), ...Object.values(extra)]) hash.update(await readFile(path.join(out, file)));
  const buildId = hash.digest("hex").slice(0, 16);
  await writeFile(script, bundled.split(PLACEHOLDER).join(buildId));
  // Must match OVERLAY_PAGE_BUILD_FILE in packages/protocol/src/overlay.ts.
  await writeFile(path.join(out, "page-build.json"), `${JSON.stringify({ build: buildId })}\n`);
  process.stdout.write(`build-page: ${name} ${buildId} written to ${path.relative(process.cwd(), out) || out}\n`);
}

await buildPage({
  name: "overlay-page",
  entry: "page.ts",
  script: "player.js",
  files: { "index.html": "index.html", "player.css": "player.css", ...MIXER },
  extra: { "look-frame/frame.ts": "look.js" },
});
await buildPage({
  name: "music-page",
  entry: "music-page.ts",
  script: "music.js",
  files: { "music.html": "index.html", "cushion.js": "cushion.js", ...MIXER },
});

const themePage = path.join(playerDir, "dist", "theme-page-file");
await rm(themePage, { recursive: true, force: true });
await mkdir(themePage, { recursive: true });
try {
  await writeFile(path.join(themePage, "theme-page.html"), await buildThemePageHtml());
} catch (error) {
  process.stderr.write(`build-page: making the theme page failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
process.stdout.write(`build-page: theme page written to ${path.relative(process.cwd(), themePage)}\n`);
