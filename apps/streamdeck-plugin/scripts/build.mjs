// Builds the Stream Deck plugin folder, and with --pack the file that installs it.
//
//   pnpm --filter @showsteward/streamdeck-plugin build        -> dist/com.showsteward.streamdeck.sdPlugin/
//   pnpm --filter @showsteward/streamdeck-plugin pack-plugin  -> also dist/com.showsteward.streamdeck.streamDeckPlugin
//
// (Run through `node --conditions=@showsteward/source --import tsx`, as the package scripts do, so
// it can read the manifest and the key pictures from the plugin's TypeScript.)
//
// The folder holds:
//   manifest.json          made from the action list (src/manifest.ts)
//   bin/plugin.js          src/plugin.ts with the Stream Deck SDK, protocol and zod, in one ES module
//   bin/package.json       {"type":"module"}, so the Stream Deck's Node.js loads it as one
//   ui/inspector.*         the property inspector (src/inspector, static/ui)
//   imgs/                  the plugin icon (assets/brand), the category and action list icons, key faces
//   LICENSE.md, THIRD-PARTY-NOTICES.md, licences/   ShowSteward's licence and the bundled packages'
//
// A .streamDeckPlugin file is a ZIP of that folder with the folder at its top. Double-clicking it
// with the Stream Deck app installed installs the plugin ("installs from a file").
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { buildManifest, images, manifestImages, PLUGIN_FOLDER, PLUGIN_UUID } from "../src/manifest.ts";
import { keySvg } from "../src/faces.ts";
import { listIconSvg } from "../src/glyphs.ts";
import { zipFolder } from "./zip.mjs";

const pluginDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(pluginDir, "..", "..");
const distDir = path.join(pluginDir, "dist");
const out = path.join(distDir, PLUGIN_FOLDER);
const pack = process.argv.includes("--pack");

/** Packages allowed in bin/plugin.js: each has an entry in packaging/THIRD-PARTY-NOTICES.md. */
const NOTICED = ["@elgato/schemas", "@elgato/streamdeck", "@elgato/utils", "@streamdeck/core", "ws", "zod"];

const fail = (message) => {
  process.stderr.write(`streamdeck-plugin build: ${message}\n`);
  process.exit(1);
};

const conditions = ["@showsteward/source", "node", "import", "module", "default"];

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

// ---- bin/plugin.js: the plugin and everything it imports, for the Stream Deck app's Node.js 24.
/** Package name to its folder, for every package in the bundle. */
const bundled = new Map();
try {
  await build({
    configFile: false,
    root: pluginDir,
    logLevel: "warn",
    publicDir: false,
    resolve: { conditions },
    ssr: { noExternal: true, target: "node", resolve: { conditions, externalConditions: conditions } },
    plugins: [
      {
        name: "showsteward-list-packages",
        generateBundle(_options, bundle) {
          for (const chunk of Object.values(bundle)) {
            if (chunk.type !== "chunk") continue;
            for (const raw of chunk.moduleIds) {
              const id = raw.replaceAll("\\", "/");
              const at = id.lastIndexOf("/node_modules/");
              if (at < 0) continue;
              const parts = id.slice(at + "/node_modules/".length).split("/");
              const name = parts[0].startsWith("@") ? `${parts[0]}/${parts[1]}` : parts[0];
              bundled.set(name, id.slice(0, at + "/node_modules/".length) + name);
            }
          }
        },
      },
    ],
    build: {
      ssr: path.join(pluginDir, "src", "plugin.ts"),
      outDir: path.join(out, "bin"),
      emptyOutDir: false,
      target: "node24",
      minify: false,
      sourcemap: false,
      reportCompressedSize: false,
      rollupOptions: { output: { format: "es", entryFileNames: "plugin.js" } },
    },
  });
} catch (error) {
  fail(`bundling the plugin failed: ${error instanceof Error ? error.message : String(error)}`);
}
const unlisted = [...bundled.keys()].filter((name) => !NOTICED.includes(name));
if (unlisted.length) fail(`bin/plugin.js includes ${unlisted.join(", ")}, which THIRD-PARTY-NOTICES.md does not list. Add them (and to NOTICED).`);
await writeFile(path.join(out, "bin", "package.json"), `${JSON.stringify({ type: "module" })}\n`);

// ---- ui/: the property inspector, one classic script (a file:// page can't load modules).
try {
  await build({
    configFile: false,
    root: pluginDir,
    logLevel: "warn",
    publicDir: false,
    build: {
      outDir: path.join(out, "ui"),
      emptyOutDir: false,
      // The Stream Deck app 7.1 shows inspectors in Chromium 130.
      target: "chrome130",
      minify: true,
      sourcemap: false,
      reportCompressedSize: false,
      lib: { entry: path.join(pluginDir, "src", "inspector", "inspector.ts"), formats: ["iife"], name: "ShowStewardInspector", fileName: () => "inspector.js" },
    },
  });
} catch (error) {
  fail(`bundling the inspector failed: ${error instanceof Error ? error.message : String(error)}`);
}
await cp(path.join(pluginDir, "static", "ui"), path.join(out, "ui"), { recursive: true });

// ---- manifest.json and the pictures it names.
const manifest = buildManifest();
await writeFile(path.join(out, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

const svg = async (rel, text) => {
  const file = path.join(out, `${rel}.svg`);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${text}\n`);
};
const brand = path.join(repoRoot, "assets", "brand", "png");
await mkdir(path.join(out, "imgs", "plugin"), { recursive: true });
await cp(path.join(brand, "icon-256.png"), path.join(out, `${images.pluginIcon}.png`));
await cp(path.join(brand, "icon-512.png"), path.join(out, `${images.pluginIcon}@2x.png`));
// The category icon: ShowSteward's director's chair, as a white outline.
await svg(
  images.category,
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="56" height="56" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="3" width="12" height="5.5" rx="1.5"/><path d="M7 8.5V14M17 8.5V14M5 14h14M7.5 15l9 6M16.5 15l-9 6"/></svg>`,
);
const { listIcons, keyGlyphs } = manifestImages();
for (const glyph of listIcons) await svg(images.listIcon(glyph), listIconSvg(glyph));
for (const { glyph, lit } of keyGlyphs) {
  await svg(images.key(glyph, "off"), keySvg({ glyph, look: "off" }));
  if (lit) await svg(images.key(glyph, "on"), keySvg({ glyph, look: "on" }));
}

// ---- Licences.
await cp(path.join(repoRoot, "LICENSE.md"), path.join(out, "LICENSE.md"));
await cp(path.join(pluginDir, "packaging", "THIRD-PARTY-NOTICES.md"), path.join(out, "THIRD-PARTY-NOTICES.md"));
await mkdir(path.join(out, "licences"), { recursive: true });
for (const [name, dir] of [...bundled].sort(([a], [b]) => a.localeCompare(b))) {
  const text = await readFile(path.join(dir, "LICENSE"), "utf8").catch(() => fail(`no LICENSE file found for ${name}`));
  await writeFile(path.join(out, "licences", `${name.replace("/", "__")}.txt`), text);
}

process.stdout.write(
  `streamdeck-plugin: built ${path.relative(repoRoot, out)} (${manifest.Actions.length} actions; bundled ${[...bundled.keys()].sort().join(", ")})\n`,
);

if (pack) {
  const file = path.join(distDir, `${PLUGIN_UUID}.streamDeckPlugin`);
  await writeFile(file, await zipFolder(out));
  process.stdout.write(`streamdeck-plugin: packed ${path.relative(repoRoot, file)}\n`);
}
