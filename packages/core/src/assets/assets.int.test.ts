/**
 * The asset store on a real disk (a temp folder): import, de-duplicate, rename, refuse to remove a
 * file in use, built-in files with credits, and the shipped manifest.
 */
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { appContract, BUILT_IN_FONTS, BUILT_IN_SOUNDS, THEME_FONTS, type PlayerWidget } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Rule } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createNodeFileSystem, createSettings } from "../settings/index.js";
import { BUILT_IN_ASSETS, BUILT_IN_LICENCE_FILES, defaultBuiltInAssetsDir, type BuiltInAssetEntry } from "./built-in.js";
import { png, wav } from "./fixtures.js";
import { overlayAssetUsage } from "./overlay-usage.js";
import { ruleAssetUsage } from "./rule-usage.js";
import { assetsArea, createAssetStore, IMPORT_CANCELLED, USER_ASSET_ID, type AssetUseOf } from "./store.js";

let dir: string;
let now = Date.UTC(2026, 11, 17, 20);
const clock = { now: () => new Date(now) };

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-assets-"));
  await mkdir(path.join(dir, "downloads"));
  await mkdir(path.join(dir, "built-in"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const chime: BuiltInAssetEntry = {
  id: "soft-chime.wav",
  name: "Soft chime",
  kind: "sound",
  format: "wav",
  bytes: wav(1300).length,
  durationMs: 1300,
  credits: { title: "Chime", author: "A. Recordist", source: "https://example.org/chime", licence: "CC0-1.0", licenceUrl: null, notes: "Trimmed" },
};

async function boot(uses: AssetUseOf[] = []) {
  const settings = createSettings({ root: path.join(dir, "settings"), clock, logger: silentLogger, areas: [assetsArea] });
  await settings.open();
  await writeFile(path.join(dir, "built-in", chime.id), wav(1300));
  const store = createAssetStore({
    settings,
    mediaDir: path.join(dir, "media"),
    builtInDir: path.join(dir, "built-in"),
    builtIns: [chime],
    usage: [() => uses],
    clock,
    logger: silentLogger,
  });
  await store.open();
  return { settings, store };
}

async function file(name: string, content: Buffer): Promise<string> {
  const at = path.join(dir, "downloads", name);
  await writeFile(at, content);
  return at;
}

describe("asset store", () => {
  it("copies a picked file in under an id from its content, keeps the same file once, and refuses what is not media", async () => {
    const { store, settings } = await boot();
    const logo = await file("channel-logo.png", png(800, 800));
    const first = await store.import({ path: logo });
    expect(first).toMatchObject({
      added: true,
      duplicate: false,
      warnings: [],
      asset: { name: "channel-logo.png", origin: "mine", kind: "image", format: "png", width: 800, height: 800, streamSafety: "unchecked" },
    });
    if (!first.added) throw new Error("not added");
    expect(first.asset.id).toMatch(USER_ASSET_ID);
    expect(appContract.parseResult("assets.import", first).ok).toBe(true);
    // The copy is in <media>/assets under its id, and nothing else is left there.
    expect(await readdir(path.join(dir, "media", "assets"))).toEqual([first.asset.id]);
    expect(await readFile(path.join(dir, "media", "assets", first.asset.id))).toEqual(await readFile(logo));

    now += 1000;
    const again = await store.import({ path: await file("copy-of-logo.png", png(800, 800)), name: "Another name" });
    expect(again).toMatchObject({ added: true, duplicate: true, asset: { id: first.asset.id, name: "channel-logo.png" } });

    const sound = await store.import({ path: await file("airhorn.wav", wav(200)), streamSafety: "stream-safe" });
    expect(sound).toMatchObject({ added: true, asset: { kind: "sound", durationMs: 200, streamSafety: "stream-safe" } });

    expect(await store.import({ path: await file("notes.png", Buffer.from("not a picture at all")) })).toMatchObject({
      added: false,
      reason: expect.stringContaining("could not tell what kind of file") as unknown,
    });
    expect(await store.import({ path: path.join(dir, "downloads", "missing.png") })).toMatchObject({
      added: false,
      reason: expect.stringContaining("could not find") as unknown,
    });
    expect(await store.import({ path: path.join(dir, "downloads") })).toMatchObject({ added: false, reason: expect.stringContaining("folder") as unknown });
    expect(await store.import({ path: "relative/logo.png" })).toMatchObject({ added: false });
    expect(await readdir(path.join(dir, "media", "assets"))).toHaveLength(2);

    // Built-in first, then mine, newest first; the index is in the settings area.
    const list = await store.list();
    expect(list.assets.map((a) => `${a.origin}:${a.name}`)).toEqual(["built-in:Soft chime", "mine:airhorn.wav", "mine:channel-logo.png"]);
    expect(list.totalBytes).toBe(png(800, 800).length + wav(200).length);
    expect(appContract.parseResult("assets.list", list).ok).toBe(true);
    expect((await store.list({ kind: "sound", origin: "mine" })).assets.map((a) => a.name)).toEqual(["airhorn.wav"]);
    expect(settings.get(assetsArea).items).toHaveLength(2);
    expect(store.soundFiles()).toEqual([{ asset: sound.added ? sound.asset.id : "", name: "airhorn.wav", durationMs: 200, streamSafety: "stream-safe" }]);
  });

  it("renames and relabels the streamer's own files, never built-in ones, and refuses to remove a file in use", async () => {
    const uses: AssetUseOf[] = [];
    const { store } = await boot(uses);
    const added = await store.import({ path: await file("airhorn.wav", wav(200)) });
    if (!added.added) throw new Error("not added");
    const id = added.asset.id;

    expect(await store.rename(id, "  Air\u0007 horn  ")).toMatchObject({ id, name: "Air horn" });
    await expect(store.rename(id, "   ")).rejects.toMatchObject({ code: "invalid" });
    expect(await store.setStreamSafety(id, "do-not-stream")).toMatchObject({ streamSafety: "do-not-stream" });
    await expect(store.rename(chime.id, "Mine now")).rejects.toMatchObject({ code: "read-only" });
    await expect(store.remove(chime.id)).rejects.toMatchObject({ code: "read-only" });
    await expect(store.get("ffffffffffffffffffffffffffffffff.png")).rejects.toMatchObject({ code: "not-found" });

    // An alert uses it (found through the rule store's usage source).
    const rule = {
      id: "alert-cheer",
      name: "Cheer alert",
      kind: "alert",
      actions: {
        type: "first",
        cases: [],
        otherwise: { type: "action", action: "overlay.animation", params: { animation: "marquee-cheer", sound: { source: "file", asset: id, volume: 0.7 } } },
      },
    } as unknown as Rule;
    uses.push(...ruleAssetUsage(() => [rule])());
    expect(store.usage(id)).toEqual([{ where: "alert", id: "alert-cheer", name: "Cheer alert" }]);
    expect((await store.get(id)).useCount).toBe(1);
    const refused = await store.remove(id);
    expect(refused).toMatchObject({
      removed: false,
      usedBy: [{ where: "alert", id: "alert-cheer" }],
      reason: expect.stringContaining("so nothing breaks on stream") as unknown,
    });
    expect(appContract.parseResult("assets.remove", refused).ok).toBe(true);
    expect(await readdir(path.join(dir, "media", "assets"))).toEqual([id]);

    // A picture on the overlay is used too, even in a hidden widget (its own or one nested deeper).
    uses.length = 0;
    const widgets = [
      { id: "logo", type: "image", visible: false, props: { asset: id, label: "Channel logo" } },
      { id: "chat", type: "chat", visible: true, props: {} },
    ] as unknown as PlayerWidget[];
    // In a layout that is not on stream now as much as in the one that is.
    const layouts = [
      { name: "Main", widgets: [] },
      { name: "Breaks", widgets },
    ];
    uses.push(...overlayAssetUsage(() => layouts)());
    expect(store.usage(id)).toEqual([{ where: "overlay", id: "logo", name: "Image: Channel logo, in Breaks" }]);
    expect((await store.remove(id)).removed).toBe(false);

    // Not knowing what uses a file keeps it.
    uses.length = 0;
    const stop = store.addUsageSource(() => {
      throw new Error("not ready");
    });
    expect((await store.remove(id)).removed).toBe(false);
    stop();
    expect(await store.remove(id)).toEqual({ removed: true });
    expect(await readdir(path.join(dir, "media", "assets"))).toEqual([]);
    expect((await store.list({ origin: "mine" })).assets).toEqual([]);
  });

  it("keeps the original two copies of one picture share until the last of them goes", async () => {
    // Bug: removing the scaled copy, or failing to add another, deleted the original the full-size copy still needed.
    const { settings } = await boot();
    let size = { width: 3000, height: 2000 };
    let full = false;
    const store = createAssetStore({
      settings: { ...settings, update: (area, change) => (full ? Promise.reject(new Error("disk full")) : settings.update(area, change)) },
      mediaDir: path.join(dir, "media"),
      converter: {
        available: () => true,
        decide: () =>
          Promise.resolve({
            action: "convert",
            conversion: {
              kind: "image",
              video: false,
              from: "BMP",
              originalExtension: "bmp",
              extension: "png",
              size,
              doing: "",
              describe: (bytesBefore, bytesAfter) => ({ from: "BMP", to: "PNG", changes: [], bytesBefore, bytesAfter, summary: "Converted" }),
              run: async ({ output }) => {
                await writeFile(output, png(size.width, size.height));
                return { ok: true };
              },
            },
          }),
      },
      clock,
      logger: silentLogger,
    });
    const picture = await file("picture.bmp", Buffer.from("one picture"));
    const originals = () => readdir(path.join(dir, "media", ".originals"));
    const whole = await store.import({ path: picture });
    size = { width: 1500, height: 1000 };
    const scaled = await store.import({ path: picture });
    if (!whole.added || !scaled.added) throw new Error("not added");
    expect(scaled.asset.id).not.toBe(whole.asset.id);
    expect(await originals()).toHaveLength(1);

    size = { width: 750, height: 500 };
    full = true;
    await expect(store.import({ path: picture })).rejects.toThrow("could not save the media library");
    full = false;
    expect(await originals()).toHaveLength(1);

    expect(await store.remove(scaled.asset.id)).toEqual({ removed: true });
    expect(await originals()).toHaveLength(1);
    expect(await store.remove(whole.asset.id)).toEqual({ removed: true });
    expect(await originals()).toEqual([]);
  });

  it("stops copying a file in as soon as it is cancelled, and leaves nothing of it (REL-24)", async () => {
    const { store } = await boot();
    const large = await file("long.wav", Buffer.concat([wav(1300), Buffer.alloc(24 * 1024 * 1024)]));
    // Looked at once for each piece of the file: cancelled after the second.
    let looked = 0;
    const signal = { get aborted() { return ++looked > 2; } } as AbortSignal; // prettier-ignore
    expect(await store.prepare({ path: large }, { signal })).toEqual({ result: { added: false, reason: IMPORT_CANCELLED } });
    expect(looked).toBe(3);
    expect(await readdir(path.join(dir, "media", "assets")).catch(() => [])).toEqual([]);
    expect((await store.list()).assets.filter((a) => a.origin === "mine")).toEqual([]);
  });

  it("adds nothing once it is cancelled, however late, and leaves a file the library already has alone (IMPORT-CANCEL-END)", async () => {
    const { store } = await boot();
    const kept = await store.import({ path: await file("kept.png", png(10, 10)) });
    if (!kept.added) throw new Error("not added");
    // Another new file, and the one the library has: both checked and ready, then cancelled.
    for (const at of [await file("new.png", png(20, 20)), await file("kept-again.png", png(10, 10))]) {
      const prepared = await store.prepare({ path: at });
      if (!("ready" in prepared)) throw new Error("not ready");
      expect(await prepared.ready.finish({ signal: AbortSignal.abort() })).toEqual({ added: false, reason: IMPORT_CANCELLED });
    }
    expect((await store.list()).assets.filter((a) => a.origin === "mine").map((a) => a.id)).toEqual([kept.asset.id]);
    expect(await readdir(path.join(dir, "media", "assets"))).toEqual([kept.asset.id]);
  });

  it("takes back a file or a removal it could not save, so the list, the disk and the folder agree", async () => {
    // Bug: the file was deleted, but the list in memory kept it and saved it at the next try.
    let full = false;
    const disk = createNodeFileSystem();
    const fs = { ...disk, writeAtomic: (file: string, text: string) => (full ? Promise.reject(new Error("disk full")) : disk.writeAtomic(file, text)) };
    const root = path.join(dir, "settings");
    const open = async () => {
      const settings = createSettings({ root, clock, logger: silentLogger, areas: [assetsArea], fs });
      await settings.open();
      return { settings, store: createAssetStore({ settings, mediaDir: path.join(dir, "media"), clock, logger: silentLogger }) };
    };
    const { settings, store } = await open();
    const kept = await store.import({ path: await file("kept.png", png(10, 10)) });
    if (!kept.added) throw new Error("not added");
    full = true;
    await expect(store.import({ path: await file("lost.png", png(20, 20)) })).rejects.toThrow("could not save the media library");
    await expect(store.remove(kept.asset.id)).rejects.toThrow("could not save the media library");
    const inFolder = () => readdir(path.join(dir, "media", "assets"));
    expect([settings.get(assetsArea).items.map((i) => i.id), await inFolder()]).toEqual([[kept.asset.id], [kept.asset.id]]);
    full = false;
    await settings.flush();
    const again = await open();
    expect([again.settings.get(assetsArea).items.map((i) => i.id), await inFolder()]).toEqual([[kept.asset.id], [kept.asset.id]]);
  });

  it("lists built-in files with their credits, and resolves only known ids to files inside their folder", async () => {
    const { store } = await boot();
    const builtIn = await store.get(chime.id);
    expect(builtIn).toMatchObject({
      origin: "built-in",
      kind: "sound",
      format: "wav",
      durationMs: 1300,
      streamSafety: "stream-safe",
      addedAt: null,
      credits: chime.credits,
    });
    expect(await store.resolve(chime.id)).toEqual({
      root: path.join(dir, "built-in"),
      file: path.join(dir, "built-in", chime.id),
      contentType: "audio/wav",
      immutable: false,
    });

    const added = await store.import({ path: await file("logo.png", png(4, 4)) });
    if (!added.added) throw new Error("not added");
    expect(await store.resolve(added.asset.id)).toMatchObject({ root: path.join(dir, "media", "assets"), contentType: "image/png", immutable: true });
    for (const id of ["../settings/assets.json", "assets.json", "ffffffffffffffffffffffffffffffff.png", ""]) expect(await store.resolve(id)).toBeNull();
  });
});

describe("built-in manifest", () => {
  it("lists every shipped file as exactly what its entry says, with its rights recorded, and every built-in sound and font points at one", async () => {
    const folder = defaultBuiltInAssetsDir();
    const settings = createSettings({ root: path.join(dir, "settings"), clock, logger: silentLogger, areas: [assetsArea] });
    await settings.open();
    // Every entry listed, the starter sounds too (the media library lists those only while something uses them).
    const builtIns = BUILT_IN_ASSETS.map(({ onlyWhenUsed: _, ...entry }) => entry);
    const store = createAssetStore({ settings, mediaDir: path.join(dir, "media"), builtInDir: folder, builtIns, clock, logger: silentLogger });
    const listed = (await store.list({ origin: "built-in" })).assets;
    expect(listed.map((a) => a.id)).toEqual(BUILT_IN_ASSETS.map((e) => e.id)); // none left out as missing or not what it says
    for (const entry of BUILT_IN_ASSETS) {
      const asset = listed.find((a) => a.id === entry.id);
      expect(asset, entry.id).toMatchObject({
        name: entry.name,
        kind: entry.kind,
        format: entry.format,
        bytes: entry.bytes,
        durationMs: entry.durationMs,
        streamSafety: "stream-safe",
        credits: entry.credits,
      });
      for (const field of ["title", "author", "source", "licence"] as const) expect(entry.credits[field].trim(), `${entry.id} ${field}`).not.toBe("");
      expect((await store.resolve(entry.id))?.file, entry.id).toBe(path.join(folder, entry.id));
    }
    expect(appContract.parseResult("assets.list", await store.list()).ok).toBe(true);
    // Nothing ships unlisted: each file is an entry, a licence text that travels with them, SOURCES.md, or the starter music's
    // folder, which the music library reads and music-folders/starter.int.test.ts checks file by file.
    const known = new Set([...BUILT_IN_ASSETS.map((e) => e.id), ...BUILT_IN_LICENCE_FILES, "SOURCES.md", "starter-music"]);
    expect((await readdir(folder)).filter((f) => !known.has(f))).toEqual([]);
    for (const licence of BUILT_IN_LICENCE_FILES) expect(await readFile(path.join(folder, licence), "utf8")).toContain("SIL OPEN FONT LICENSE Version 1.1");
    for (const sound of BUILT_IN_SOUNDS)
      expect(
        BUILT_IN_ASSETS.find((a) => a.id === sound.asset && a.kind === "sound"),
        sound.id,
      ).toBeDefined();
    expect(
      THEME_FONTS.flatMap((f) => f.files.map((file) => file.asset)).filter((id) => !BUILT_IN_ASSETS.some((a) => a.id === id && a.kind === "font")),
    ).toEqual([]);
    for (const font of BUILT_IN_FONTS) {
      for (const file of [font.asset, font.italicAsset].filter((f) => f !== null)) {
        expect(
          BUILT_IN_ASSETS.find((a) => a.id === file && a.kind === "font" && a.credits.licence === font.licence),
          file,
        ).toBeDefined();
      }
      // The italic file really is the italic, and the upright one is not: a font listed with no
      // italic (Bungee) has none, so the editor dims Italic for it and the page shows it upright.
      expect(macStyleItalic(await readFile(path.join(folder, font.asset!))), font.asset!).toBe(false);
      if (font.italicAsset) expect(macStyleItalic(await readFile(path.join(folder, font.italicAsset))), font.italicAsset).toBe(true);
    }
  });
});

/** A TrueType file's own word on whether it is an italic: bit 1 of macStyle in its "head" table. */
function macStyleItalic(file: Buffer): boolean | null {
  const count = file.readUInt16BE(4);
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    if (file.toString("latin1", at, at + 4) === "head") return (file.readUInt16BE(file.readUInt32BE(at + 8) + 44) & 0b10) !== 0;
  }
  return null;
}
