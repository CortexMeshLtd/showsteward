/**
 * Themes of the streamer's own (decision 37) on two computers, each with its own settings and media
 * library in a temp folder: making one (from scratch, a built-in with its card's changes, one of
 * theirs), its picture and font kept in the media library, the theme in use, exporting it as one
 * file and adding it on the other computer (a name clash kept both or replaced), the files a theme
 * file must refuse, and deleting the theme in use. The same as a web page (decision 73): export and
 * import, a picture or font too big for one, the kind last picked, and making one by hand.
 */
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { builtInThemeParts, IPC_MAX_MESSAGE_BYTES, resolveOverlayTheme, scratchThemeParts, THEME_PAGE_LIMITS, type OwnTheme } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assetsArea, createAssetStore } from "../assets/index.js";
import { silentLogger } from "../ports/index.js";
import { createSettings } from "../settings/index.js";
import { zipToBuffer } from "../zip/index.js";
import { createOwnThemes, ownThemesArea, OwnThemeError } from "./own-themes.js";
import type { MakeSmallerPicture } from "./smaller-picture.js";
import { readThemeFile, THEME_FILE_REFUSALS } from "./theme-file.js";
import { chunk, font, jpeg, PAGE_TEMPLATE, png, u32be } from "./theme-fixtures.test.js";
import { readThemePage } from "./theme-page.js";
import { createOverlayTheme, overlayThemeArea, withTheme } from "./theme.js";

let dir: string;
const clock = { now: () => new Date(Date.UTC(2026, 11, 18, 20)) };

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-themes-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** One computer: settings, a media library, the overlay theme and the streamer's own themes. */
async function computer(name: string, smallerPicture: MakeSmallerPicture = () => Promise.resolve(null)) {
  const root = path.join(dir, name);
  const settings = createSettings({ root: path.join(root, "settings"), clock, logger: silentLogger, areas: [assetsArea, overlayThemeArea, ownThemesArea] });
  await settings.open();
  const assets = createAssetStore({ settings, mediaDir: path.join(root, "media"), clock, logger: silentLogger });
  await assets.open();
  const alerts = { set: "marquee" as string | null, moved: [] as string[] };
  let own: ReturnType<typeof createOwnThemes> | null = null;
  const theme = createOverlayTheme({
    settings,
    logger: silentLogger,
    alerts: {
      list: () => ({ set: alerts.set }),
      useSet: (set) => {
        alerts.moved.push(set);
        alerts.set = set;
        return Promise.resolve({ changed: 3, skipped: [] });
      },
    },
    ownThemes: () => own?.list() ?? [],
  });
  let n = 0;
  own = createOwnThemes({
    settings,
    theme,
    assets,
    clock,
    logger: silentLogger,
    tempDir: root,
    themePage: () => Promise.resolve(PAGE_TEMPLATE),
    smallerPicture,
    randomId: () => `t${++n}`,
  });
  assets.addUsageSource(() => own.assetUses());
  /** A file on this computer, added to the media library as the window does (assets.import). */
  const addFile = async (file: string, data: Buffer, forTheme = false) => {
    const at = path.join(root, file);
    await writeFile(at, data);
    const result = await assets.import({ path: at, forTheme });
    if (!result.added) throw new Error(result.reason);
    return result.asset;
  };
  return { root, settings, assets, theme, own, alerts, addFile };
}

const withFiles = async (pc: Awaited<ReturnType<typeof computer>>, theme: OwnTheme) => {
  // As the theme editor adds them.
  const picture = await pc.addFile("grass-paper.png", png(64, 36), true);
  const blocky = await pc.addFile("BlockyCraft.ttf", font(), true);
  const parts = { ...theme.parts, alerts: { ...theme.parts.alerts, fill: "picture" as const, fit: "tile" as const, font: "own" as const } };
  const saved = await pc.own.save({
    id: theme.id,
    name: theme.name,
    parts,
    picture: { asset: picture.id, name: "grass-paper.png", format: "png", bytes: picture.bytes, width: 64, height: 36, added: 1 },
    font: { asset: blocky.id, name: "BlockyCraft.ttf", family: "BlockyCraft", format: "ttf", bytes: blocky.bytes, added: 1 },
  });
  return saved.theme;
};

describe("themes of your own", () => {
  it("makes copies and themes from scratch, keeps their files in the media library, and draws the one in use", async () => {
    const pc = await computer("one");
    await pc.theme.tweak("cosy", { accent: "#6fa88a", font: "rounded" });

    const scratch = await pc.own.create("My theme", { kind: "scratch" });
    expect(scratch).toMatchObject({ madeFrom: null, look: "marquee", alertSet: "clean", parts: scratchThemeParts() });
    // "A copy takes everything from the theme it is made from, including the accent and font you set on its card."
    const cosy = await pc.own.create("Creeper Cosy", { kind: "built-in", id: "cosy" });
    expect(cosy).toMatchObject({ madeFrom: "Cosy", look: "cosy", alertSet: "cosy" });
    expect(cosy.parts).toEqual(builtInThemeParts("cosy", { accent: "#6fa88a", font: "rounded" }));
    expect(cosy.origin).toEqual(cosy.parts);
    await expect(pc.own.create("creeper cosy ", { kind: "scratch" })).rejects.toThrow("You already have a theme called creeper cosy");
    // Newest first.
    expect(pc.own.list().map((t) => t.name)).toEqual(["Creeper Cosy", "My theme"]);

    // The settings only its look has: a save that doesn't say leaves them, and a copy has them too.
    await pc.own.save({ ...cosy, knobs: { edge: "#3a5f2b" } });
    const saved = await withFiles(pc, cosy);
    expect(saved.knobs).toEqual({ edge: "#3a5f2b" });
    // A save made from the version before it, as another window's editor would send, changes nothing, and its files stay.
    const { id, name, parts, font } = saved;
    await expect(pc.own.save({ id, name, parts: cosy.parts, picture: null, font: null, readAt: cosy.updated })).rejects.toThrow("changed somewhere else");
    expect(pc.own.list().find((t) => t.id === id)).toEqual(saved);
    expect(await pc.assets.get(saved.picture!.asset)).toMatchObject({ kind: "image" });
    // Two made at once from the same version: one is kept, the other refused.
    const both = await Promise.allSettled(["a", "b"].map((n) => pc.own.save({ ...saved, name: `Creeper ${n}`, readAt: saved.updated })));
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const now = pc.own.list().find((t) => t.id === id)!;
    await pc.own.save({ ...now, name, readAt: now.updated });
    await expect(pc.own.save({ id, name, parts, picture: { ...saved.picture!, asset: "no-such-file" }, font })).rejects.toThrow(
      "isn't in your media library any more",
    );
    expect(pc.own.assetUses()).toEqual(expect.arrayContaining([{ asset: saved.picture!.asset, where: "theme", id: cosy.id, name: "Creeper Cosy" }]));
    // A file a theme uses can't be deleted from the media library.
    expect((await pc.assets.remove(saved.font!.asset)).removed).toBe(false);
    // A copy of one of theirs shares its picture and font.
    const copy = await pc.own.create("Creeper copy", { kind: "own", id: cosy.id });
    expect(copy).toMatchObject({ madeFrom: "Creeper Cosy", look: "cosy", picture: saved.picture, font: saved.font });

    // The theme in use: its alert set, and the overlay draws each part its own way.
    const used = await pc.theme.use(cosy.id);
    expect(used.settings.theme).toBe(cosy.id);
    expect(pc.alerts.set).toBe("cosy");
    const look = resolveOverlayTheme(pc.theme.get(), pc.own.list());
    expect(look).toMatchObject({ look: "cosy", own: { picture: saved.picture!.asset, font: { asset: saved.font!.asset, family: "BlockyCraft" } } });
    const state = withTheme(
      {
        layout: {
          canvas: { width: 1920, height: 1080 },
          widgets: [{ id: "a", type: "animation-stage", x: 0, y: 0, width: 1920, height: 1080, layer: 0, visible: true, props: {} }],
        },
      },
      pc.theme.get(),
      pc.own.list(),
    );
    expect(state.theme?.own?.parts.alerts).toMatchObject({ text: saved.parts.alerts.text, accent: saved.parts.alerts.accent, font: "own" });
    await expect(pc.theme.use("own-gone")).rejects.toThrow("That theme is not there any more");

    // Replacing the picture drops the old file when nothing else uses it.
    const other = await pc.addFile("stars.png", png(32, 18, { seed: 7 }));
    await pc.own.save({ ...saved, picture: { ...saved.picture!, asset: other.id, name: "stars.png" } });
    expect((await pc.assets.get(saved.picture!.asset)).id).toBe(saved.picture!.asset); // the copy still uses it
    await pc.own.save({ ...copy, picture: { ...copy.picture!, asset: other.id, name: "stars.png" } });
    await expect(pc.assets.get(saved.picture!.asset)).rejects.toThrow();
    await expect(pc.own.save({ ...saved, picture: { ...saved.picture!, asset: saved.font!.asset } })).rejects.toBeInstanceOf(OwnThemeError);
  });

  it("exports one file and adds it on another computer, keeping both or replacing when the name is taken", async () => {
    const one = await computer("one");
    const made = await one.own.create("Midnight Arcade", { kind: "scratch" });
    const { theme } = await one.own.save({ ...(await withFiles(one, made)), knobs: { line: 9 } });
    const file = path.join(one.root, "midnight-arcade.showsteward-theme");
    const exported = await one.own.export(theme.id, file);
    expect(exported).toMatchObject({ saved: true, picture: "grass-paper.png", font: "BlockyCraft.ttf" });

    const two = await computer("two");
    const first = await two.own.inspect(file);
    expect(first).toMatchObject({
      ok: true,
      clash: null,
      keepBothName: "Midnight Arcade",
      theme: { name: "Midnight Arcade", madeFrom: null, parts: theme.parts, knobs: { line: 9 } },
    });
    expect(first.ok && first.previewPicture?.startsWith("data:image/png;base64,")).toBe(true);
    // S-O09: the font comes with the check, for the preview only; nothing is added to the media library.
    expect(first.ok && first.previewFont).toBe(font().toString("base64"));
    expect((await two.assets.list({ origin: "mine" })).assets).toHaveLength(0);
    const added = await two.own.import(file, "keep-both");
    expect(added.replaced).toBe(false);
    expect(added.theme).toMatchObject({
      name: "Midnight Arcade",
      parts: theme.parts,
      knobs: { line: 9 },
      picture: { name: "grass-paper.png" },
      font: { family: "BlockyCraft" },
    });
    // Its picture and font are the media library's own copies on this computer.
    const picture = await two.assets.resolve(added.theme.picture!.asset);
    expect(await readFile(picture!.file)).toEqual(png(64, 36));

    // The name is taken now: keep both adds a number; replace keeps the id, so one in use changes at once.
    const again = await two.own.inspect(file);
    expect(again).toMatchObject({ ok: true, clash: "Midnight Arcade", keepBothName: "Midnight Arcade (2)" });
    expect((await two.own.import(file, "keep-both")).theme.name).toBe("Midnight Arcade (2)");
    await two.theme.use(added.theme.id);
    const replaced = await two.own.import(file, "replace");
    expect(replaced).toMatchObject({ replaced: true, theme: { id: added.theme.id, name: "Midnight Arcade" } });
    expect(two.own.list()).toHaveLength(2);
  });

  it("leaves a preview picture too big for one answer to the window out of the check, and still sends the font (S-O09)", async () => {
    const one = await computer("one");
    const made = await one.own.create("Big Picture", { kind: "scratch" });
    const ihdr = Buffer.concat([u32be(64), u32be(36), Buffer.from([8, 6, 0, 0, 0])]);
    const big = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", ihdr),
      chunk("IDAT", Buffer.alloc(Math.floor(IPC_MAX_MESSAGE_BYTES * 0.86), 7)),
      chunk("IEND"),
    ]);
    const picture = await one.addFile("big.png", big, true);
    const blocky = await one.addFile("BlockyCraft.ttf", font(), true);
    const { theme } = await one.own.save({
      id: made.id,
      name: made.name,
      parts: made.parts,
      picture: { asset: picture.id, name: "big.png", format: "png", bytes: picture.bytes, width: 64, height: 36, added: 1 },
      font: { asset: blocky.id, name: "BlockyCraft.ttf", family: "BlockyCraft", format: "ttf", bytes: blocky.bytes, added: 1 },
    });
    const file = path.join(one.root, "big-picture.showsteward-theme");
    await one.own.export(theme.id, file);
    const two = await computer("two");
    const seen = await two.own.inspect(file);
    expect(seen).toMatchObject({
      ok: true,
      previewPicture: null,
      previewFont: font().toString("base64"),
      theme: { picture: { name: "big.png", width: 64, height: 36 } },
    });
    // The whole answer fits one IPC message.
    expect(Buffer.byteLength(JSON.stringify({ kind: "response", id: "x".repeat(64), result: seen }))).toBeLessThan(IPC_MAX_MESSAGE_BYTES);
  });

  it("refuses a file that isn't a theme, with one plain reason, and adds nothing", async () => {
    const one = await computer("one");
    const theme = await one.own.create("Plain", { kind: "scratch" });
    const good = path.join(one.root, "plain.showsteward-theme");
    await one.own.export(theme.id, good);
    const bytes = await readFile(good);
    const write = async (name: string, data: Buffer) => {
      const at = path.join(one.root, name);
      await writeFile(at, data);
      return at;
    };
    const read = await readThemeFile(good);
    if (!read.ok) throw new Error(read.reason);
    const settings: Record<string, unknown> = { ...read.content.settings };
    const zipped = (entries: { name: string; data: string | Buffer }[]) => zipToBuffer(entries, clock.now());

    const cases: [string, Buffer, string][] = [
      ["cut short", bytes.subarray(0, bytes.length - 40), THEME_FILE_REFUSALS.incomplete],
      ["not a zip at all", Buffer.from("hello, this is a text file"), THEME_FILE_REFUSALS.notTheme],
      ["an animation", await zipped([{ name: "manifest.json", data: "{}" }]), THEME_FILE_REFUSALS.animation],
      ["from a newer ShowSteward", await zipped([{ name: "theme.json", data: JSON.stringify({ ...settings, version: 9 }) }]), THEME_FILE_REFUSALS.newer],
      [
        "with code in it",
        await zipped([
          { name: "theme.json", data: JSON.stringify(settings) },
          { name: "run.js", data: "alert(1)" },
        ]),
        THEME_FILE_REFUSALS.extra("run.js"),
      ],
      [
        "settings that don't fit",
        await zipped([{ name: "theme.json", data: JSON.stringify({ ...settings, parts: { alerts: { size: 9000 } } }) }]),
        THEME_FILE_REFUSALS.settings,
      ],
      [
        "a picture that isn't one",
        await zipped([
          { name: "theme.json", data: JSON.stringify({ ...settings, picture: { name: "x.png", format: "png" } }) },
          { name: "picture.png", data: Buffer.from("not a picture at all, just words") },
        ]),
        "The picture inside is damaged",
      ],
    ];
    for (const [what, data, reason] of cases) {
      const file = await write(`${what.replace(/\W+/g, "-")}.showsteward-theme`, data);
      const inspected = await one.own.inspect(file);
      expect(inspected, what).toMatchObject({ ok: false });
      expect(inspected.ok ? "" : inspected.reason, what).toContain(reason);
      await expect(one.own.import(file, "keep-both"), what).rejects.toBeInstanceOf(OwnThemeError);
    }
    expect(one.own.list()).toHaveLength(1);
  });

  it("takes back what a failed import added, and never deletes a picture the streamer added themselves", async () => {
    const one = await computer("one");
    const theme = await withFiles(one, await one.own.create("Midnight Arcade", { kind: "scratch" }));
    const file = path.join(one.root, "midnight-arcade.showsteward-theme");
    await one.own.export(theme.id, file);

    // The picture goes in, then the font is refused: the picture goes again.
    const two = await computer("two");
    const add = two.assets.import.bind(two.assets);
    two.assets.import = (input) => (input.path.endsWith(".ttf") ? Promise.resolve({ added: false, reason: "The disk is full." }) : add(input));
    await expect(two.own.import(file, "keep-both")).rejects.toThrow("Nothing was added");
    expect((await two.assets.list({ origin: "mine" })).assets).toEqual([]);
    two.assets.import = add;

    // Theirs already: the theme shares it, and deleting the theme leaves it.
    const logo = await two.addFile("my-logo.png", png(64, 36));
    const { theme: shared } = await two.own.import(file, "keep-both");
    expect(shared.picture!.asset).toBe(logo.id);
    await two.own.remove(shared.id, null);
    expect((await two.assets.list({ origin: "mine" })).assets.map((a) => a.name)).toEqual(["my-logo.png"]);
  });

  it("deletes the theme in use after switching the overlay to the one chosen, with its files", async () => {
    const pc = await computer("one");
    const made = await pc.own.create("Creeper Cosy", { kind: "built-in", id: "cosy" });
    const theme = await withFiles(pc, made);
    const spare = await pc.own.create("Midnight Arcade", { kind: "scratch" });
    await pc.theme.use(theme.id);

    await expect(pc.own.remove(theme.id, theme.id)).rejects.toThrow("Pick another theme");
    const after = await pc.own.remove(theme.id, spare.id);
    expect(after.theme).toBe(spare.id);
    expect(pc.own.list().map((t) => t.id)).toEqual([spare.id]);
    await expect(pc.assets.get(theme.picture!.asset)).rejects.toThrow();
    // Not in use: deleted, nothing on stream changes.
    const unused = await pc.own.create("Spare", { kind: "scratch" });
    expect((await pc.own.remove(unused.id, null)).theme).toBe(spare.id);
    // Export reports a folder that can't be written in plain words.
    const result = await pc.own.export(spare.id, path.join(pc.root, "missing-folder", "x.showsteward-theme"));
    expect(result).toMatchObject({ saved: false, title: "The drive isn't there any more" });
  });

  it("leaves the looks a theme uses out of a page and a file, which are added as any other (decision 73)", async () => {
    const one = await computer("one");
    const { id } = await one.own.create("Photocopy Punk", { kind: "scratch" });
    await one.settings.update(ownThemesArea, (saved) => ({ ...saved, themes: saved.themes.map((t) => ({ ...t, looks: { goal: "look-tape" } })) }));
    const two = await computer("two");
    for (const kind of ["page", "file"] as const) {
      const file = path.join(one.root, kind === "page" ? "punk.showsteward.html" : "punk.showsteward-theme");
      expect(await one.own.export(id, file, { kind })).toMatchObject({ saved: true });
      const read = kind === "page" ? await readThemePage(file) : await readThemeFile(file);
      expect(read.ok).toBe(true);
      expect(JSON.stringify(read)).not.toContain("look-tape");
      if (kind === "page") expect(await readFile(file, "utf8")).not.toContain("look-tape");
      expect((await two.own.import(file, "keep-both")).theme.looks).toBeUndefined();
    }
    // Replaced by a file, the theme keeps the looks it has here.
    expect((await one.own.import(path.join(one.root, "punk.showsteward-theme"), "replace")).theme.looks).toEqual({ goal: "look-tape" });
  });

  it("exports a web page and adds it on another computer, the same theme to the byte, never over a file (S-O43, S-O44)", async () => {
    const one = await computer("one");
    const theme = await withFiles(one, await one.own.create("Midnight </script> Arcade", { kind: "built-in", id: "neon" }));
    expect(await one.own.exportCheck(theme.id)).toEqual({
      kind: "page",
      picture: { name: "grass-paper.png", bytes: png(64, 36).length },
      font: { name: "BlockyCraft.ttf", bytes: font().length },
      limitBytes: THEME_PAGE_LIMITS.pictureBytes,
      page: { fits: true, smallerPicture: null },
      looks: [],
      ones: 0,
      lookRoomBytes: expect.any(Number) as number,
    });
    const file = path.join(one.root, "midnight-arcade.showsteward.html");
    expect(await one.own.export(theme.id, file, { kind: "page" })).toMatchObject({ saved: true, picture: "grass-paper.png", font: "BlockyCraft.ttf" });
    const html = await readFile(file, "utf8");
    // The name is on a line of its own, and can't end the block it is in.
    expect(html.match(/<\/script/g)).toHaveLength(4);
    expect(html).toContain("name: Midnight \\u003c/script> Arcade");
    // A file that is there is left as it was, unless the save dialog asked first.
    expect(await one.own.export(theme.id, file, { kind: "page" })).toMatchObject({ saved: false, title: "A file of that name is there already" });
    expect(await readFile(file, "utf8")).toBe(html);
    expect(await one.own.export(theme.id, file, { kind: "page", replace: true })).toMatchObject({ saved: true });
    expect((await readdir(one.root)).filter((f) => f.includes("partial"))).toEqual([]);

    const two = await computer("two");
    expect(await two.own.inspect(file)).toMatchObject({
      ok: true,
      clash: null,
      file: { kind: "page" },
      theme: { name: theme.name, madeFrom: "Neon", parts: theme.parts },
    });
    const added = (await two.own.import(file, "keep-both")).theme;
    expect(added).toMatchObject({ look: "neon", alertSet: "neon", parts: theme.parts, picture: { name: "grass-paper.png" }, font: { family: "BlockyCraft" } });
    expect(await readFile((await two.assets.resolve(added.picture!.asset))!.file)).toEqual(png(64, 36));
    expect(await readFile((await two.assets.resolve(added.font!.asset))!.file)).toEqual(font());
    expect((await two.own.import(file, "replace")).theme.id).toBe(added.id);
    // The theme file says the same theme, whichever it is called.
    const zip = path.join(one.root, "midnight.showsteward-theme");
    await one.own.export(theme.id, zip, { kind: "file" });
    expect(await two.own.inspect(zip)).toMatchObject({ ok: true, clash: theme.name, file: { kind: "file" }, theme: { parts: theme.parts } });
  });

  it("changes a page by hand and checks it again, and says which line needs putting right (S-O46)", async () => {
    const one = await computer("one");
    const theme = await one.own.create("Midnight Arcade", { kind: "scratch" });
    const file = path.join(one.root, "midnight-arcade.showsteward.html");
    await one.own.export(theme.id, file, { kind: "page" });
    const html = await readFile(file, "utf8");
    const corners = /^corners: \d+/m;
    await writeFile(file, html.replace(corners, "corners: 460"));
    const line = html.slice(0, html.search(corners)).split("\n").length;
    const seen = await one.own.inspect(file);
    expect(seen).toMatchObject({
      ok: false,
      refusal: {
        kind: "line",
        line,
        title: `Line ${line} needs putting right`,
        text: 'Alerts corners must be a whole number from 0 to 80. It says "460". Nothing was added.',
      },
    });
    await expect(one.own.import(file, "keep-both")).rejects.toThrow(`Line ${line} needs putting right`);
    await writeFile(file, html.replace(corners, "corners: 46"));
    expect(await one.own.inspect(file)).toMatchObject({ ok: true, clash: "Midnight Arcade", theme: { parts: { alerts: { corners: 46 } } } });
  });

  it("puts a smaller copy of a big picture in a page, says when a page can't hold the theme, and remembers the kind (S-O43)", async () => {
    let made = 0;
    const small = jpeg(40, 20);
    const pc = await computer("one", (_picture, limit) => {
      made++;
      return Promise.resolve(limit > small.length ? { data: small, format: "jpeg" } : null);
    });
    const big = Buffer.concat([png(64, 36), Buffer.alloc(THEME_PAGE_LIMITS.pictureBytes)]);
    const picture = await pc.addFile("big.png", big, true);
    const start = await pc.own.create("Big Picture", { kind: "scratch" });
    const asPicture = { asset: picture.id, name: "big.png", format: "png" as const, bytes: picture.bytes, width: 64, height: 36, added: 1 };
    const { theme } = await pc.own.save({ ...start, picture: asPicture, font: null });
    expect(await pc.own.exportCheck(theme.id)).toMatchObject({ kind: "page", page: { fits: true, smallerPicture: { bytes: small.length } } });
    const file = path.join(pc.root, "big.showsteward.html");
    expect(await pc.own.export(theme.id, file, { kind: "page", remember: true })).toMatchObject({ saved: true });
    // The copy the check made is the one exported; the theme keeps its own picture.
    expect(made).toBe(1);
    const read = await readThemePage(file);
    expect(read.ok && read.content).toMatchObject({ settings: { picture: { name: "big.jpg", format: "jpeg" } }, picture: small });
    expect(pc.own.list()[0]!.picture).toMatchObject({ name: "big.png", bytes: big.length });

    await pc.own.export(theme.id, path.join(pc.root, "big.showsteward-theme"), { kind: "file", remember: true });
    expect(pc.own.settings().exportKind).toBe("file");
    // "Save the theme file too" isn't a pick.
    await pc.own.export(theme.id, path.join(pc.root, "big-2.showsteward.html"), { kind: "page" });
    await pc.own.create("Another", { kind: "scratch" });
    expect((await pc.own.exportCheck(theme.id)).kind).toBe("file");

    const wide = Buffer.concat([font(), Buffer.alloc(THEME_PAGE_LIMITS.fontBytes + 1024 * 1024)]);
    const heavy = await pc.addFile("Heavy.ttf", wide, true);
    const { theme: withFont } = await pc.own.save({
      ...theme,
      font: { asset: heavy.id, name: "Heavy.ttf", family: "Heavy", format: "ttf", bytes: heavy.bytes, added: 1 },
      readAt: theme.updated,
    });
    expect(await pc.own.exportCheck(withFont.id)).toMatchObject({
      kind: "file",
      page: { fits: false, reason: "Its font is 11 MB, and a page holds up to 10 MB. Pick a smaller font in the theme editor to use this." },
    });
    expect(await pc.own.export(withFont.id, path.join(pc.root, "no.showsteward.html"), { kind: "page" })).toMatchObject({ saved: false });
    expect(await readdir(pc.root)).not.toContain("no.showsteward.html");
  });

  it("makes a starting page for changing by hand, from plain or a built-in theme, with a picture and font (S-O47, S-O48)", async () => {
    const pc = await computer("one");
    const [picture, blocky] = [path.join(pc.root, "stars.png"), path.join(pc.root, "BlockyCraft.ttf")];
    await writeFile(picture, png(64, 36));
    await writeFile(blocky, font());
    const file = path.join(pc.root, "mine.showsteward.html");
    const made = await pc.own.makePage({ name: "Mine", from: { kind: "built-in", id: "cosy" }, picture, font: blocky, path: file });
    // S-O48: where to start, then the first part's heading and six of its lines, numbered as a text editor numbers them.
    if (!made.saved) throw new Error(made.reason);
    const lines = (await readFile(file, "utf8")).split("\n");
    expect(made.lines).toHaveLength(8);
    for (const { line, text } of made.lines) expect(lines[line - 1]).toBe(text);
    expect(made.lines.slice(0, 2).map((l) => l.text)).toEqual(["// ==================== CHANGE THESE ====================", "[alerts]"]);
    // The streamer's own themes are left alone, and the page goes back in as any other.
    expect(pc.own.list()).toEqual([]);
    expect(await pc.own.inspect(file)).toMatchObject({
      ok: true,
      theme: { name: "Mine", madeFrom: "Cosy", parts: { alerts: { fill: "picture", font: "own" } } },
    });
    const plain = path.join(pc.root, "plain.showsteward.html");
    await pc.own.makePage({ name: "Plain", from: { kind: "scratch" }, picture: null, font: null, path: plain });
    expect(await pc.own.inspect(plain)).toMatchObject({ ok: true, theme: { madeFrom: null, picture: null, font: null, parts: scratchThemeParts() } });
    await writeFile(picture, "not a picture");
    await expect(
      pc.own.makePage({ name: "Mine", from: { kind: "scratch" }, picture, font: null, path: path.join(pc.root, "x.showsteward.html") }),
    ).rejects.toThrow("stars.png can't be used. Themes can use PNG, JPG or WebP pictures.");
  });
});
