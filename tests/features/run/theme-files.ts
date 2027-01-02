/** Pictures and fonts of mine in a theme, and themes in files: a theme page, a theme file, and all that a file somebody sent may be instead. */
import { existsSync, readFileSync } from "node:fs";
import { mkdir, truncate, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { jpeg, PAGE_TEMPLATE } from "../../../packages/core/src/overlay/theme-fixtures.test.js";
import { themeFileBytes, type ThemeToWrite } from "../../../packages/core/src/overlay/theme-file.js";
import { readThemePage, themePageHtml } from "../../../packages/core/src/overlay/theme-page.js";
import { zipToBuffer } from "../../../packages/core/src/zip/index.js";
import {
  OWN_THEME_LIMITS,
  OWN_THEME_PART_LABELS,
  scratchThemeParts,
  THEME_FILE_FORMAT,
  themeFileSettingsSchema,
  type OwnThemeFontFile,
  type OwnThemePicture,
} from "../../../packages/protocol/src/index.js";
import { colourOf, fontOf, setIn, settingOf } from "./theme-looks.js";
import type { World } from "./world.js";

const REPO = path.resolve(import.meta.dirname, "..", "..", "..");
/** `line`: which line of a theme page that is, for whoever reads the file. */
export type Rows = readonly { what?: string; is?: string; line?: string }[];

// ------------------------------------------------------------ a picture and a font

/** Two of different names are different pictures. */
const seedOf = (name: string): number => [...name].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 256, 7);
let blocky: Buffer | null = null;
/** One of ShowSteward's own under another name, as a browser has to be able to read it. `large`: with nothing after it up to that many bytes. */
const aRealFont = (large = 0): Buffer => {
  blocky ??= readFileSync(path.join(REPO, "packages", "core", "built-in-assets", "bungee.ttf"));
  return large > blocky.length ? Buffer.concat([blocky, Buffer.alloc(large - blocky.length)]) : blocky;
};
/** "BlockyCraft.ttf", or "BlockyCraft.ttf, 11 MB". */
function fontFile(said: string): { name: string; data: Buffer } {
  const [name = "", size] = said.split(", ");
  const large = size === undefined ? 0 : Number(/^([\d.]+) MB$/.exec(size)?.[1]) * 1024 * 1024;
  if (Number.isNaN(large)) throw new Error(`A font is "${name}" or "${name}, 11 MB", and never "${said}"`);
  return { name, data: aRealFont(large) };
}
/** One that a browser can draw, of one colour. `large`: that many bytes more in it, which are no part of the picture. */
function aRealPng(width: number, height: number, seed: number, large = 0): Buffer {
  const part = (type: string, data: Buffer = Buffer.alloc(0)): Buffer => {
    const named = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(named));
    return Buffer.concat([size, named, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  // One byte says which colour each point is, of a list that has only this one.
  header.set([8, 3], 8);
  return Buffer.concat([
    ...[Buffer.from("89504e470d0a1a0a", "hex"), part("IHDR", header), part("PLTE", Buffer.from([seed, 255 - seed, 128]))],
    ...(large > 0 ? [part("prIv", Buffer.alloc(large, 1))] : []),
    ...[part("IDAT", deflateSync(Buffer.alloc((width + 1) * height))), part("IEND")],
  ]);
}
export const aPngOf = (name: string): Buffer => aRealPng(640, 360, seedOf(name));
/** "Castle.png, 1920 × 1080" and "Castle.png, 10.1 MB"; where it was before I chose it is told to nobody. */
function pictureOf(said: string): { name: string; data: Buffer } {
  const [first = "", ...more] = said.split(", ");
  // As its page calls it, "Pink card" is Pink card.png.
  const name = /\.\w+$/.test(first) ? first : `${first}.png`;
  let [width, height] = [640, 360];
  let large = 0;
  for (const one of more) {
    const size = /^(\d+) × (\d+)$/.exec(one);
    const bytes = /^([\d.]+) MB$/.exec(one);
    if (size) [width, height] = [Number(size[1]), Number(size[2])];
    else if (bytes) large = Number(bytes[1]) * 1024 * 1024;
    else if (!one.startsWith("from my ")) throw new Error(`A picture is "${name}, 1920 × 1080" or "${name}, 10.1 MB", and never "${said}"`);
  }
  if (/\.jpe?g$/i.test(name)) return { name, data: jpeg(width, height) };
  return { name, data: aRealPng(width, height, seedOf(name), Math.ceil(large)) };
}
/** It is there, in my Pictures, unless the story has put one of that name somewhere. */
export async function onMyDisk(world: World, said: string): Promise<string> {
  const { name, data } = /\.(?:ttf|otf|woff2)(?:,|$)/i.test(said) ? fontFile(said) : pictureOf(said);
  const disk = await world.disk();
  const file = await disk.at(name);
  return existsSync(file) ? file : disk.write(`C:\\Users\\me\\Pictures\\${name}`, data);
}
/** Added as the page of a theme adds one. */
async function added(world: World, said: string) {
  const file = await onMyDisk(world, said);
  const result = await world.puts((client) => client.request("assets.import", { path: file, forTheme: true }));
  if (!result.added) throw new Error(`ShowSteward doesn't take "${said}": ${result.reason}`);
  return result.asset;
}
export async function aPicture(world: World, said: string): Promise<OwnThemePicture> {
  const { id: asset, name, format, bytes, width, height } = await added(world, said);
  return { asset, name, format: format as OwnThemePicture["format"], bytes, width, height, added: world.time.now() };
}
export const FONT_FILE = (name: string): string => `${name}.ttf`;
export async function aFont(world: World, said: string): Promise<OwnThemeFontFile> {
  const [name = "", size] = said.split(", ");
  const { id: asset, format, bytes } = await added(world, [FONT_FILE(name), ...(size ? [size] : [])].join(", "));
  return { asset, name: FONT_FILE(name), family: name, format: format as OwnThemeFontFile["format"], bytes, added: world.time.now() };
}

// ------------------------------------------------------------ a theme in a file

/** "midnight-arcade.showsteward.html" holds "Midnight Arcade", unless it says otherwise. */
const nameIn = (file: string): string =>
  file
    .replace(/\..*$/, "")
    .split("-")
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(" ");
export const isPage = (file: string): boolean => /\.html?$/i.test(file);
/** What a file has besides, which another file of sentences knows: HTML for a widget. */
type Holds = (what: string, is: string, now: ThemeToWrite, world: World) => ThemeToWrite | null | Promise<ThemeToWrite | null>;
const holding: Holds[] = [];
export const alsoInItsFile = (holds: Holds): void => void holding.push(holds);

async function heldBy(world: World, what: string, is: string, now: ThemeToWrite): Promise<ThemeToWrite | null> {
  for (const holds of holding) {
    const it = await holds(what, is, now, world);
    if (it) return it;
  }
  return null;
}
async function themeWith(world: World, file: string, rows: Rows): Promise<ThemeToWrite> {
  let theme: ThemeToWrite = {
    settings: themeFileSettingsSchema.parse({
      ...{ format: THEME_FILE_FORMAT, version: 1, name: nameIn(file), madeFrom: null, look: "marquee", alertSet: "clean" },
      ...{ parts: scratchThemeParts(), picture: null, font: null },
    }),
    picture: null,
    font: null,
  };
  const change = (more: Partial<ThemeToWrite["settings"]>): void => void (theme = { ...theme, settings: { ...theme.settings, ...more } });
  for (const { what = "", is = "" } of rows) {
    const setting = settingOf(what);
    const other = setting ? null : await heldBy(world, what, is, theme);
    if (what === "Name") change({ name: is });
    else if (setting) {
      if (setting.name === "picture") {
        const { name, data } = pictureOf(is);
        change({ picture: { name, format: "png" } });
        theme = { ...theme, picture: data };
      }
      if (setting.name === "font" && fontOf(is) === "own") {
        change({ font: { name: FONT_FILE(is), family: is, format: "ttf" } });
        theme = { ...theme, font: aRealFont() };
      }
      change({ parts: setIn(theme.settings.parts, setting.part, setting.name, is, theme.settings.look) });
    } else if (other) theme = other;
    else if (!(what in WRITTEN) && !LINE.test(what)) throw new Error(`Say what "${what}" of a theme's file is, in run/theme-files.ts`);
  }
  return theme;
}

/** What a script of somebody's leaves behind where it runs. */
export const SOMEBODYS = "somebodysScriptRan";
/** What somebody has written into a page by themselves. */
const WRITTEN: Readonly<Record<string, (page: string) => string>> = {
  Script: (page) => page.replace("</body>", `<script>globalThis.${SOMEBODYS} = true</script><img src="x" onerror="globalThis.${SOMEBODYS} = true"></body>`),
};
/** "the alerts' corners": a line of the page, as whoever changes it by hand finds it. */
const LINE = /^the (.*?)(?:'s|') (\w+)$/;
const HEADINGS: Readonly<Record<string, string>> = {
  alerts: "alerts",
  ...Object.fromEntries(Object.entries(OWN_THEME_PART_LABELS).map(([part, label]) => [label.toLowerCase(), part])),
};
export function withLine(page: string, what: string, is: string): string {
  const [, part = "", setting = ""] = LINE.exec(what) ?? [];
  const lines = page.split("\n");
  const from = lines.indexOf(`[${HEADINGS[part] ?? part}]`);
  const at = lines.findIndex((line, i) => i > from && line.startsWith(`${setting}: `));
  if (from < 0 || at < 0) throw new Error(`The page has no line for ${what}`);
  lines[at] = `${setting}: ${is}`;
  return lines.join("\n");
}
/** "Accent": the line for it that is the first a person finds, with a colour as the page wants it. */
export function lineOf(page: string, what: string, is: string): string {
  const setting = settingOf(what);
  if (!setting) throw new Error(`The page has no line for "${what}"`);
  const of = OWN_THEME_PART_LABELS[setting.part].toLowerCase();
  const colour = ["accent", "text", "background", "outline"].includes(setting.name);
  return withLine(page, `the ${of}${of.endsWith("s") ? "'" : "'s"} ${setting.name}`, colour ? colourOf(is, "marquee") : is);
}

/** What a file is that is no theme, or no whole one. */
const OTHERWISE: Readonly<Record<string, (whole: { page: string; file: Buffer; world: World }) => Buffer | string | Promise<Buffer | string>>> = {
  "a photo that was renamed": () => jpeg(640, 480),
  "a theme whose download stopped": ({ file }) => file.subarray(0, Math.floor(file.length / 2)),
  "an animation": () => zipToBuffer([{ name: "manifest.json", data: '{"format":"showsteward-animations"}' }], new Date(0)),
  "a game": () => zipToBuffer([{ name: "game.json", data: '{"format":"showsteward-game"}' }], new Date(0)),
  "an ordinary web page": () =>
    `<!DOCTYPE html><html><head><title>News</title></head><body><h1>News</h1><script>globalThis.${SOMEBODYS} = true</script></body></html>`,
  "a theme page cut off half way": ({ page }) => page.slice(0, Math.floor(page.length / 2)),
  "a page with two themes in it": ({ page }) => {
    const [block = ""] = /<script type="text\/showsteward-theme"[^]*?<\/script>/.exec(page) ?? [];
    return page.replace(block, () => `${block}\n${block}`);
  },
  "a page with a damaged picture": async ({ world }) =>
    pageOf({ ...(await themeWith(world, "arcade", [{ what: "Picture", is: "Stars.png" }])), picture: Buffer.from("no picture at all") }),
  "a page with a damaged font": async ({ world }) =>
    pageOf({ ...(await themeWith(world, "arcade", [{ what: "Font", is: "BlockyCraft" }])), font: Buffer.from("no font at all") }),
};
/** The page as it is written, down to the last line that anybody changes: its lines have the numbers they have in the built one. */
const PAGE_AS_WRITTEN = readFileSync(path.join(REPO, "packages", "player", "page", "theme-page.html"), "utf8").replaceAll("\r\n", "\n");
const pageOf = (theme: ThemeToWrite, page = PAGE_AS_WRITTEN): string => themePageHtml(page, theme);

/** What the story said is in each file. */
const written = new WeakMap<World, Map<string, Rows>>();
let whole: Promise<string> | null = null;
/** One of them again, with all that a browser shows of it: its script, its styles and its fonts, built from their source. */
export async function asBuilt(world: World, name: string): Promise<string> {
  await themeInAFile(world, name, written.get(world)?.get(name) ?? [], await wholePage());
  return (await world.disk()).find(name);
}
const wholePage = (): Promise<string> =>
  (whole ??= import(pathToFileURL(path.join(REPO, "packages", "player", "scripts", "theme-page.mjs")).href).then(
    ({ buildThemePageHtml }: { buildThemePageHtml: () => Promise<string> }) => buildThemePageHtml(),
  ));
/** A page that ShowSteward wrote in a scenario has none of that in it (builtPage): here it gets it, with the theme it holds. */
export async function getsItsScript(file: string): Promise<void> {
  const read = await readThemePage(file);
  if (!read.ok) throw new Error(`ShowSteward can't read the page it has just written: ${read.reason}`);
  await writeFile(file, themePageHtml(await wholePage(), read.content));
}

/** Somebody's file, on my disk. `built`: the whole page as ShowSteward writes it, for one that is opened in a browser. */
export async function themeInAFile(world: World, name: string, rows: Rows, built?: string): Promise<void> {
  const all = written.get(world) ?? new Map<string, Rows>();
  written.set(world, all.set(name, rows));
  const disk = await world.disk();
  const place = `C:\\Users\\me\\Downloads\\${name}`;
  const theme = await themeWith(
    world,
    name,
    rows.filter(({ what }) => what !== "It is"),
  );

  const file = await themeFileBytes(theme, new Date(0));
  const page = rows.reduce(
    (now, { what = "", is = "" }) => (LINE.test(what) && !settingOf(what) ? withLine(now, what, is) : (WRITTEN[what]?.(now) ?? now)),
    pageOf(theme, built),
  );
  for (const { what = "", is = "", line } of rows)
    if (line !== undefined && !page.split("\n")[Number(line) - 1]?.endsWith(`: ${is}`)) throw new Error(`Line ${line} of the page isn't ${what}`);
  const otherwise = rows.find(({ what }) => what === "It is")?.is;
  if (otherwise === "far bigger than any theme") {
    // Only its size is ever looked at.
    const large = disk.real(place);
    await mkdir(path.dirname(large), { recursive: true });
    await writeFile(large, file);
    return truncate(large, OWN_THEME_LIMITS.themeFileBytes + 1);
  }
  if (otherwise !== undefined && !(otherwise in OTHERWISE)) throw new Error(`Say what "${otherwise}" is, in run/theme-files.ts`);
  await disk.write(place, otherwise === undefined ? (isPage(name) ? page : file) : await OTHERWISE[otherwise]!({ page, file, world }));
}
/** What only a newer ShowSteward can have put in a page. */
const NEWER: Readonly<Record<string, (page: string) => string>> = {
  "the whole theme": (page) => page.replace(/^version: \d+/m, "version: 999"),
  // For a kind of widget that has no HTML of its own in this one.
  "only the HTML for Goal bar": (page) => page.replace(/^for: goal bar\b/m, "for: alerts"),
};
export async function newerFile(world: World, name: string, what: string): Promise<void> {
  const change = NEWER[what];
  if (!change) throw new Error(`Say what "${what}" of a newer ShowSteward's file is, in run/theme-files.ts. There are: ${Object.keys(NEWER).join(" · ")}`);
  const look = { name: "Goal bar", type: "goal", html: "<b>{name}</b>", css: "", files: [] } as const;
  const page = pageOf({ ...(await themeWith(world, name, [])), looks: [look] });
  const newer = change(page);
  if (newer === page) throw new Error(`The page has nothing in it that says "${what}"`);
  await (await world.disk()).write(`C:\\Users\\me\\Downloads\\${name}`, newer);
}
/** The built page with a theme's places in it, for one that ShowSteward writes. What it looks like in a browser isn't known here. */
export async function builtPage(dir: string): Promise<string> {
  const file = path.join(dir, "theme-page.html");
  // Once: a disk that has filled up since then holds it still.
  if (!existsSync(file)) await writeFile(file, PAGE_TEMPLATE);
  return file;
}
