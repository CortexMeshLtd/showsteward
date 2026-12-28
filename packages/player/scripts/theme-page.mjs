// The page a theme is exported as (decision 73): one web page with its script, its styles and ShowSteward's
// fonts inside it, and empty places for a theme's lines, widget looks, picture and font. The Core fills those in for
// each export (packages/core/src/overlay/theme-page.ts).
//
// The page may only run this script and use these styles: their hashes go in its Content-Security-Policy,
// which allows nothing else and no network. What each line of a theme may hold is read here from the
// theme settings' own schema, so the page has no second copy of it.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build, runnerImport } from "vite";

const playerDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const protocolDir = path.join(playerDir, "..", "protocol");
const fontsDir = path.join(playerDir, "..", "core", "built-in-assets");

/** Line endings as in the repository, however Git checked the file out: they decide the line numbers. */
const read = async (...file) => (await readFile(path.join(...file), "utf8")).replaceAll("\r\n", "\n");
const hashOf = (text) => `sha256-${createHash("sha256").update(text).digest("base64")}`;
/** In lines a text editor can show. */
const wrapped = (base64) => (base64.match(/.{1,160}/g) ?? []).join("\n");

const protocol = async (file) => (await runnerImport(path.join(protocolDir, "src", file), { configFile: false, root: playerDir, logLevel: "warn" })).module;

async function script(plugins) {
  const { themePageRules } = await protocol("theme-page-rules.ts");
  const built = await build({
    configFile: false,
    root: playerDir,
    logLevel: "warn",
    plugins,
    resolve: { conditions: ["@showsteward/source", "browser", "module", "import", "default"] },
    publicDir: false,
    define: { __SHOWSTEWARD_THEME_PAGE_RULES__: JSON.stringify(themePageRules()) },
    build: {
      write: false,
      // Any browser of the last few years, not only the one in OBS.
      target: ["chrome110", "edge110", "firefox115", "safari16.4"],
      minify: true,
      sourcemap: false,
      reportCompressedSize: false,
      lib: { entry: path.join(playerDir, "src", "theme-page", "page.ts"), formats: ["iife"], name: "showstewardTheme", fileName: () => "page.js" },
    },
  });
  const code = [built].flat()[0].output[0].code.trim();
  // A browser reads these as another letter, so the script would not be the one its hash names, and would not run.
  if (/[\0\r]/.test(code)) throw new Error("the theme page's script has a letter in it that a browser changes");
  // The script sits in the page itself: nothing in it may read as the end of it, or as the start of another.
  return code.replaceAll(/<(?=\/script|script|!--)/gi, "\\x3c");
}

/** Every theme that is shared is this much bigger for them, so not all of a font is in: letters outside Western Europe are in Nunito, and Nunito's italic is the browser's. */
const LEFT_OUT = /-latin-ext\.woff2$|^nunito-italic\./;

/** Every font a theme can be in, so that it is drawn right with no network, whichever is tried. */
async function fonts() {
  const { THEME_FONTS } = await protocol("theme-fonts.ts");
  const assets = THEME_FONTS.flatMap((font) => font.files.map((file) => file.asset)).filter((asset) => !LEFT_OUT.test(asset));
  const block = async (asset) => {
    const file = await readFile(path.join(fontsDir, asset));
    // A .woff2 is packed already. mtime 0, so the same font always gives the same page.
    const packed = asset.endsWith(".ttf") ? gzipSync(file, { level: 9 }) : file;
    return `<script type="text/plain" id="page-font-${asset}">\n${wrapped(packed.toString("base64"))}\n</script>`;
  };
  const [blocks, licences] = await Promise.all([Promise.all(assets.map(block)), Promise.all(THEME_FONTS.map(({ id }) => read(fontsDir, `${id}-OFL.txt`)))]);
  return { blocks: blocks.join("\n"), licences: licences.map((text) => text.trim()).join("\n\n\n") };
}

/** `plugins`: for the tests, which build it with its checker taken out. */
export async function buildThemePageHtml(plugins = []) {
  const [html, css, code, { blocks, licences }] = await Promise.all([
    read(playerDir, "page", "theme-page.html"),
    read(playerDir, "page", "theme-page.css"),
    script(plugins),
    fonts(),
  ]);
  const style = `\n${css}`;
  const slots = {
    "SCRIPT-HASH": hashOf(code),
    "STYLE-HASH": hashOf(style),
    STYLE: style,
    "FONT-LICENCES": licences,
    FONTS: blocks,
    SCRIPT: code,
  };
  if (/--!?>/.test(slots["FONT-LICENCES"])) throw new Error("a font's licence would end the comment it is in");
  return html.replaceAll(/%%([A-Z-]+)%%/g, (slot, name) => slots[name] ?? slot);
}
