// Bundles the mod view's page script (src/modview-page/client/main.ts, with the protocol's modview parts and zod)
// into src/modview-page/client.generated.ts, a string the Worker embeds in the page (page.ts). Run after changing
// anything the page script uses:
//
//   pnpm --filter @showsteward/relay modview-page
//
// The same esbuild wrangler bundles with (found as src/local/index.ts finds it), and the protocol from source.
// The file says which inputs it was made from, with a hash of them all; client/generated.unit.test.ts fails when
// any of them has changed since, so an old script can't go online unnoticed.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = path.resolve(PACKAGE, "..", "..");
const FOLDER = path.join(PACKAGE, "src", "modview-page");
const OUT = path.join(FOLDER, "client.generated.ts");

const load = createRequire(path.join(PACKAGE, "package.json"));
const esbuild = createRequire(load.resolve("wrangler"))("esbuild");

/** Every input's path from the repository's root, with forward slashes, in order, and one hash of their bytes. */
export async function digestOf(inputs) {
  const hash = createHash("sha256");
  for (const input of [...inputs].sort()) {
    hash.update(input);
    hash.update("\0");
    hash.update(await readFile(path.join(REPO, input)));
    hash.update("\0");
  }
  return hash.digest("base64url");
}

/**
 * zod's `z.locales` carries every language's error messages (about 250 KB once minified) and nothing tree-shakes
 * them. The page reads only success or failure, so only English, which zod sets up for itself, is kept.
 */
const englishOnly = {
  name: "zod-english-only",
  setup(build) {
    build.onResolve({ filter: /^\.\.\/locales\/index\.js$/ }, (args) =>
      args.importer.includes(`${path.sep}zod${path.sep}`) || args.importer.includes("/zod/")
        ? { path: path.join(path.dirname(args.importer), "..", "locales", "en.js"), namespace: "zod-english" }
        : undefined,
    );
    build.onLoad({ filter: /.*/, namespace: "zod-english" }, (args) => ({
      contents: `export { default as en } from ${JSON.stringify(args.path)};`,
      resolveDir: path.dirname(args.path),
      loader: "js",
    }));
  },
};

async function main() {
  let built;
  try {
    built = await esbuild.build({
      entryPoints: [path.join(FOLDER, "client", "main.ts")],
      bundle: true,
      write: false,
      format: "iife",
      // Phones from the last few years: Safari 16.4 and Chrome 111 have everything used here.
      target: ["es2022", "chrome111", "safari16.4", "firefox115"],
      platform: "browser",
      minify: true,
      legalComments: "none",
      charset: "utf8",
      metafile: true,
      conditions: ["@showsteward/source", "browser"],
      logLevel: "silent",
      plugins: [englishOnly],
    });
  } catch (error) {
    process.stderr.write(`modview-page: bundling failed: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
  // The English-only stand-in is made here, not read from a file: what it stands for (en.js) is an input already.
  const inputs = Object.keys(built.metafile.inputs)
    .filter((input) => !input.startsWith("zod-english:"))
    .map((input) => path.relative(REPO, path.resolve(process.cwd(), input)).replaceAll("\\", "/"));
  // Nothing in the script may end the script element it is put in, or open an HTML comment there.
  const script = built.outputFiles[0].text
    .trim()
    .replace(/<\/(script)/gi, "<\\/$1")
    .replaceAll("<!--", "<\\!--");
  const digest = await digestOf(inputs);
  const file = `// Made by apps/relay/scripts/modview-page.mjs from the files below. Don't change it by hand: change those and run
// pnpm --filter @showsteward/relay modview-page
/* eslint-disable */
export const MODVIEW_CLIENT_INPUTS: readonly string[] = ${JSON.stringify(inputs.sort(), null, 2)};
export const MODVIEW_CLIENT_DIGEST = ${JSON.stringify(digest)};
export const MODVIEW_CLIENT: string = ${JSON.stringify(script)};
`;
  await writeFile(OUT, file);
  process.stdout.write(`modview-page: ${(script.length / 1024).toFixed(0)} KB from ${inputs.length} files\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
