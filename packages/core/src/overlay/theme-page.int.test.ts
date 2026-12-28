/**
 * Importing a theme page (decision 73): each of S-O46's refusals, and files made to do harm. The file
 * is only ever text: its size is checked before it is read, and nothing in it runs.
 */
import { mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  LOOK_BLOCK,
  LOOK_TEXT_LIMITS,
  scratchThemeParts,
  THEME_FILE_FORMAT,
  THEME_FILE_VERSION,
  THEME_PAGE_LIMITS,
  themeFileSettingsSchema,
} from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeProcessRunner, defaultFfmpegDir, ffmpegIn } from "../media-convert/index.js";
import { silentLogger } from "../ports/index.js";
import { createSmallerPicture } from "./smaller-picture.js";
import type { ThemeFileContent } from "./theme-file.js";
import { font, PAGE_TEMPLATE, png } from "./theme-fixtures.test.js";
import { findPageBlocks, readThemePage, readThemePageText, themePageHtml } from "./theme-page.js";

const page = (files: { picture?: Buffer; font?: Buffer } = {}): string => {
  const content: ThemeFileContent = {
    settings: themeFileSettingsSchema.parse({
      format: THEME_FILE_FORMAT,
      version: THEME_FILE_VERSION,
      name: "Midnight Arcade",
      madeFrom: null,
      look: "neon",
      alertSet: "neon",
      parts: scratchThemeParts(),
      knobs: { number: "#12ab34" },
      picture: files.picture ? { name: "stars.png", format: "png" } : null,
      font: files.font ? { name: "BlockyCraft.ttf", family: "BlockyCraft", format: "ttf" } : null,
    }),
    picture: files.picture ?? null,
    font: files.font ?? null,
  };
  return themePageHtml(PAGE_TEMPLATE, content);
};

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-page-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("importing a theme page", () => {
  it("refuses what isn't one whole theme, with S-O46's title for each", async () => {
    const good = page({ picture: png(8, 8), font: font() });
    expect(await readThemePageText(good)).toMatchObject({ ok: true, content: { settings: { knobs: { number: "#12ab34" } } } });
    const block = /<script type="text\/showsteward-theme"[^]*?<\/script>/.exec(good)![0];
    const look = (n: number): string => `<script type="${LOOK_BLOCK.type}" id="${LOOK_BLOCK.id}${n}">\nname: Tape ${n}\n[html]\n<b>{name}</b>\n</script>\n`;
    const withLooks = good.replace("</head>", `\n${look(1)}${look(2)}</head>`);
    const cases: [string, string, string][] = [
      ["another web page", "<!DOCTYPE html><html><body>Shoes for sale</body></html>", "There is no ShowSteward theme in this web page"],
      ["cut short in the picture", good.slice(0, good.indexOf("showsteward-picture") + 60), "This file stops partway through"],
      ["cut short above the theme", good.slice(0, 80), "This file stops partway through"],
      ["cut short at the very end", good.replace("</html>", ""), "This file stops partway through"],
      ["empty", "", "This file stops partway through"],
      ["two themes", good.replace(block, `${block}\n${block}`), "This page holds more than one theme"],
      [
        "a second theme written another way",
        good.replace("</html>", "<SCRIPT\nid=x type='text/showsteward-theme'></script></html>"),
        "This page holds more than one theme",
      ],
      ["a font for a picture", page({ picture: font() }), "The picture inside can't be used"],
      ["a GIF for a picture", page({ picture: Buffer.from("GIF89a\x04\0\x04\0\0\0\0;", "latin1") }), "The picture inside can't be used"],
      ["a picture that isn't base64", good.replace("iVBOR", "<img src=x onerror=alert(1)>"), "The picture inside can't be used"],
      ["a picture for a font", page({ font: png(8, 8) }), "The font inside can't be used"],
      [
        "more looks than any theme has",
        good.replace("</head>", `${look(1).repeat(LOOK_TEXT_LIMITS.looks + 1)}</head>`),
        "This theme was made by a newer ShowSteward",
      ],
      [
        "a block nobody knows yet",
        good.replace("</head>", `<script type="text/showsteward-song"></script></head>`),
        "This theme was made by a newer ShowSteward",
      ],
      ["cut short in a look", withLooks.slice(0, withLooks.indexOf("Tape 2")), "This file stops partway through"],
      ["a later version", good.replace("version: 1", "version: 2"), "This theme was made by a newer ShowSteward"],
    ];
    for (const [what, text, title] of cases) {
      const read = await readThemePageText(text);
      expect(read.ok, what).toBe(false);
      expect(!read.ok && read.refusal, what).toMatchObject({ title, line: null, mistakes: 0 });
      expect(!read.ok && read.reason, what).toMatch(/Nothing was added\.$/);
    }
    // Each look is found by itself, with its line in the file, and mistakes in them leave the theme as it is.
    const blocks = findPageBlocks(withLooks);
    if (typeof blocks === "string") throw new Error(blocks);
    expect(blocks.looks.map((l) => withLooks.split("\n")[l.line])).toEqual(["name: Tape 1", "name: Tape 2"]);
    expect(blocks.looks[1]!.text).toBe("\nname: Tape 2\n[html]\n<b>{name}</b>\n");
    const read = await readThemePageText(withLooks);
    expect(read.ok && read.looks.map((l) => [l.name, l.ok])).toEqual([
      ["Tape 1", false],
      ["Tape 2", false],
    ]);
    expect("ran" in globalThis).toBe(false);
  });

  it("shows the lines round the first mistake and counts the rest", async () => {
    const text = page().replace("size: 100", "size: huge").replace("corners: ", "corners: x").replace("[widgets]", "[wigdets]");
    const lines = text.split("\n");
    const at = lines.findIndex((l) => l.startsWith("size: huge")) + 1;
    const read = await readThemePageText(text);
    if (read.ok) throw new Error("it was not refused");
    expect(read.refusal).toMatchObject({ kind: "line", line: at, mistakes: 4 });
    expect(read.refusal.text).toBe('Alerts size must be a whole number from 50 to 200. It says "huge". Nothing was added.');
    expect(read.refusal.around.map((l) => l.line)).toEqual([lines.indexOf("[alerts]") + 1, at - 2, at - 1, at, at + 1]);
    for (const { line, text: words } of read.refusal.around) expect(lines[line - 1]!.trim()).toBe(words);
    expect(read.refusal.others).toHaveLength(3);
    // The same number for a file an old Notepad saved, with Windows' line ends.
    const file = path.join(dir, "windows.html");
    await writeFile(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text.replaceAll("\n", "\r\n"), "utf16le")]));
    expect(await readThemePage(file)).toMatchObject({ ok: false, refusal: { line: at } });
  });

  it("refuses a file for its size without reading it, and is quick on ones made to be slow", async () => {
    const file = path.join(dir, "big.showsteward.html");
    const handle = await open(file, "w");
    await handle.truncate(20 * 1024 * 1024 * 1024).catch(() => handle.truncate(THEME_PAGE_LIMITS.fileBytes + 1));
    await handle.close();
    expect(await readThemePage(file)).toMatchObject({ ok: false, refusal: { kind: "too-big", title: "This file is too big to be a theme page" } });
    expect(await readThemePage(dir)).toMatchObject({ ok: false, refusal: { kind: "file" } });

    const fill = (piece: string): string => piece.repeat(Math.floor((THEME_PAGE_LIMITS.fileBytes - 10_000) / piece.length));
    const good = page();
    for (const hostile of [
      fill("<script "),
      fill('<script type="text/plain" id="showsteward-picture">'),
      good.replace("</head>", `${fill(`<script type="${LOOK_BLOCK.type}">\n`)}</head>`),
      good.replace("</head>", `${fill(`<script type="${LOOK_BLOCK.type}">\n</script>`)}</head>`),
      // Whole looks made to be slow to check: one of a line for each letter, and one of names that are nearly right.
      ...["<b>\n", "{nane}", "@a ", ".a{color:re", "url(", "\\"].map((piece) =>
        good.replace(
          "</head>",
          `${`<script type="${LOOK_BLOCK.type}" id="showsteward-look-1">\nname: a\nfor: goal bar\n[html]\n${piece.repeat(8_000)}\n[css]\n${piece.repeat(8_000)}\n</script>`.repeat(20)}</head>`,
        ),
      ),
      good.replace("</head>", `<!--${fill("<script type=")}--></head>`),
      good.replace("name: ", `name: ${"\\u003c".repeat(40_000)}`),
      good.replace('id="showsteward-font">', `id="showsteward-font">${fill("= \n")}`),
      good.replace("[chat]", fill("\n")),
    ]) {
      const started = performance.now();
      const read = await readThemePageText(hostile);
      expect(performance.now() - started, hostile.slice(0, 60)).toBeLessThan(4_000);
      expect(typeof read.ok).toBe("boolean");
    }
  });
});

describe("what else waits while a page is read", () => {
  /** The longest that nothing else could run, and how long it took in all. */
  async function held(run: () => Promise<unknown>): Promise<{ held: number; total: number }> {
    let worst = 0;
    let last = performance.now();
    let going = true;
    const tick = (): void => {
      const now = performance.now();
      worst = Math.max(worst, now - last);
      last = now;
      if (going) setImmediate(tick);
    };
    tick();
    const from = performance.now();
    await run();
    const total = performance.now() - from;
    await new Promise((r) => setImmediate(r));
    going = false;
    return { held: worst, total };
  }
  const names = Array.from({ length: 12_500 }, (_, i) => `a${i.toString(36)}`).join(" ");

  // Forty looks of 64 KB: one took a third of a second or more to read, and they were all read before anything else had its turn.
  it.each([
    ["attributes", `<p ${names}>x</p>`],
    ["end tags for nothing", "<b>".repeat(10_000) + "</i>".repeat(8_000)],
    ["bad letters, a line each", "\u0001\n".repeat(30_000)],
  ])("alerts and the panic button have their turn between forty looks of %s", async (_name, html) => {
    const block = (n: number): string =>
      `<script type="${LOOK_BLOCK.type}" id="${LOOK_BLOCK.id}${n}">\nname: a\nfor: alert\n[html]\n${html}\n[css]\n</script>\n`;
    const text = page().replace("</head>", `${Array.from({ length: LOOK_TEXT_LIMITS.looks }, (_, i) => block(i + 1)).join("")}</head>`);
    const took = await held(async () => expect(await readThemePageText(text)).toMatchObject({ ok: true }));
    expect(took.total).toBeLessThan(5_000);
    expect(took.held).toBeLessThan(400);
  });

  it("a page of nothing but script tags is given up on, not read to its end", async () => {
    const text = page().replace("</head>", `${"<script ".repeat(20_000)}</head>`);
    expect(await readThemePageText(text)).toMatchObject({ ok: false, refusal: { kind: "not-theme" } });
  });
});

const real = ffmpegIn(defaultFfmpegDir());

describe.skipIf(!real)("a smaller copy of a theme's picture (the real FFmpeg)", () => {
  it("is a JPEG, or a PNG where the picture is see-through, and fits", async () => {
    const run = createNodeProcessRunner();
    const smaller = createSmallerPicture({ paths: real, run, logger: silentLogger });
    for (const [pixels, format] of [
      ["rgb24", "jpeg"],
      ["rgba", "png"],
    ] as const) {
      const file = path.join(dir, `${pixels}.png`);
      // Noise, which packs badly: the picture is about as big as its pixels.
      const noise = ["-filter_complex", "nullsrc=s=640x360,geq=random(1)*255:128:128", "-frames:v", "1", "-pix_fmt", pixels, file];
      expect(await run(real!.ffmpeg, ["-v", "error", ...noise], { timeoutMs: 20_000 })).toMatchObject({ code: 0 });
      const before = await readFile(file);
      const limit = Math.floor(before.length * 0.6);
      const copy = await smaller(before, limit);
      expect(copy).toMatchObject({ format });
      expect(copy!.data.length).toBeLessThanOrEqual(limit);
      expect(await smaller(before, 100)).toBeNull();
    }
    expect(await smaller(Buffer.from("not a picture"), 1000)).toBeNull();
  });
});
