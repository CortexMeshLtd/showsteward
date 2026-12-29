/**
 * Widgets' HTML in files (decisions 72, 73 and 76; S-O38, S-O51 to S-O55, S-O78), on computers each with settings and a media
 * library of their own: a file for one widget, and what is inside a theme page and a theme file. What is added is what was
 * seen, or nothing.
 */
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  IPC_MAX_MESSAGE_BYTES,
  LOOK_LIMITS,
  lookKindOf,
  LOOK_TYPES,
  type LookContent,
  type LookPlace,
  type LookType,
  type OwnTheme,
  type SavedLook,
  type ThemeExportKind,
  type ThemeHtmlChange,
} from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assetsArea, createAssetStore } from "../assets/index.js";
import { lookFileBytes, type CarriedLook } from "../look-files/index.js";
import { createOverlay, createOverlayTheme, createOwnThemes, overlayLayoutArea, overlayThemeArea, ownThemesArea } from "../overlay/index.js";
import { silentLogger } from "../ports/index.js";
import { turnsOf } from "../ports/testing.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createArrivingLooks, createThemeHtml, createWidgetLooks, widgetLooksArea } from "./index.js";
import { HOSTILE_LOOKS } from "./testing/hostile.js";

// By a dynamic import: another module's test files aren't part of its index.
const { font, PAGE_TEMPLATE, png } = (await import("../overlay/theme-fixtures.test.js")) as {
  font: () => Buffer;
  png: (width: number, height: number, options?: { seed?: number }) => Buffer;
  PAGE_TEMPLATE: string;
};

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-looks-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

async function computer(name: string) {
  const root = path.join(dir, name);
  const now = { ms: Date.UTC(2026, 11, 23, 20) };
  const clock = { now: () => new Date((now.ms += 1000)) };
  const memory = createMemoryFileSystem();
  /** Settings files that can't be written just now. */
  const stuck = { file: "" };
  const fs = {
    ...memory,
    writeAtomic: (file: string, text: string) =>
      stuck.file && file.includes(stuck.file) ? Promise.reject(new Error("The disk is full.")) : memory.writeAtomic(file, text),
  };
  const settings = createSettings({
    root: "/s",
    clock,
    logger: silentLogger,
    areas: [assetsArea, overlayLayoutArea, overlayThemeArea, ownThemesArea, widgetLooksArea],
    fs,
  });
  await settings.open();
  const assets = createAssetStore({ settings, mediaDir: path.join(root, "media"), clock, logger: silentLogger });
  await assets.open();
  const overlay = createOverlay({
    settings,
    bus: { subscribe: () => () => undefined },
    publishState: () => undefined,
    publishEvent: () => undefined,
    clock,
    logger: silentLogger,
  });
  overlay.start();
  const looks = createWidgetLooks({
    settings,
    overlay,
    library: (id) => settings.get(assetsArea).items.find((a) => a.id === id) ?? null,
    clock,
    logger: silentLogger,
  });
  looks.start();
  const files = Object.assign(
    createArrivingLooks({ settings, looks, assets, clock, logger: silentLogger, channelNames: () => ["rookwood", "Rookwood"], tempDir: root }),
    createThemeHtml({ settings, looks, assets, clock, logger: silentLogger }),
  );
  assets.addUsageSource(() => looks.assetUses());
  let own: ReturnType<typeof createOwnThemes> | null = null;
  const theme = createOverlayTheme({
    settings,
    logger: silentLogger,
    alertsIn: () => new Map(),
    ownThemes: () => own?.list() ?? [],
  });
  own = createOwnThemes({
    settings,
    theme,
    assets,
    clock,
    logger: silentLogger,
    looks: files,
    tempDir: root,
    themePage: () => Promise.resolve(PAGE_TEMPLATE),
    smallerPicture: () => Promise.resolve(null),
  });
  const themes = own;
  assets.addUsageSource(() => themes.assetUses());
  const addFile = async (file: string, data: Buffer) => {
    const at = path.join(root, file);
    await writeFile(at, data);
    const result = await assets.import({ path: at });
    if (!result.added) throw new Error(result.reason);
    return result.asset.id;
  };
  const themeOf = (id: string) => themes.list().find((t) => t.id === id)!;
  /** Typed in the theme editor and saved with the theme, a place at a time. */
  const save = async (id: string, chosen: readonly (readonly [LookPlace, LookContent])[]) => {
    const html: ThemeHtmlChange[] = [];
    for (const [place, content] of chosen) {
      const { look } = good(await looks.startAt({ theme: id, place }, content));
      html.push({ place, look: look.id, revision: look.revision, hash: look.check.hash });
    }
    return (await themes.save({ ...themeOf(id), html })).theme;
  };
  /** A theme with this HTML for each kind of widget, and which look each is. */
  const themeWith = async (
    themeName: string,
    chosen: Partial<Record<LookType, LookContent>> = {},
  ): Promise<Omit<OwnTheme, "looks"> & { looks: NonNullable<OwnTheme["looks"]> }> => {
    const { id } = await themes.create(themeName, { kind: "scratch" });
    const theme = await save(
      id,
      (Object.entries(chosen) as [LookType, LookContent][]).map(([type, content]) => [every(type), content]),
    );
    return { ...theme, looks: { ...theme.looks } };
  };
  /** Everything there is, to see that nothing at all was left behind. */
  const all = async () =>
    JSON.stringify([
      settings.get(widgetLooksArea),
      settings.get(ownThemesArea).themes,
      settings.get(assetsArea).items,
      (await readdir(path.join(root, "media"))).sort(),
    ]);
  return { root, settings, assets, looks, files, themes, stuck, addFile, theme: themeOf, save, themeWith, all, overlay };
}
type Computer = Awaited<ReturnType<typeof computer>>;
/** Every widget of a kind. */
const every = (type: LookType): LookPlace => ({ kind: "type", type });
const good = <T extends { ok: boolean }>(answer: T): Extract<T, { ok: true }> => {
  if (!answer.ok) throw new Error(JSON.stringify(answer));
  return answer as Extract<T, { ok: true }>;
};

/** Awkward on purpose: what would end a block, look like a heading, or be read as an escape. */
const METER_HTML = '<img src="lava.png">\n[css]\n<b>{name}</b> {amount} of {target}\n\n<!-- \\u003c </script> <script> \\u003c -->\n';
const METER_CSS = '@font-face { font-family: Own; src: url("Own.ttf") }\n[html]{color:red}\nb { font-family: Own; width: calc(var(--percent) * 1%) }\n\n';
const meter = async (pc: Computer): Promise<LookContent> => ({
  html: METER_HTML,
  css: METER_CSS,
  files: [
    { name: "lava.png", asset: await pc.addFile("lava.png", png(2560, 1440)) },
    { name: "Own.ttf", asset: await pc.addFile("Own.ttf", font()) },
  ],
});
const POSTER: LookContent = { html: "<b>{name}</b>\n<i>Watch rookwood live</i>", css: "b { color: var(--ss-accent) }", files: [] };
const MINE: LookContent = { html: "<i>{name}</i>", css: "", files: [] };
/** Photocopy Punk, with both. */
const punk = async (pc: Computer) => pc.themeWith("Photocopy Punk", { goal: await meter(pc), "latest-follower": POSTER });
/** The meter in a file of its own. */
async function meterFile(): Promise<string> {
  const one = await computer("one");
  const { looks } = await one.themeWith("Photocopy Punk", { goal: await meter(one) });
  expect(await one.files.exportCheck(looks.goal!)).toMatchObject({ name: "Photocopy Punk goal bar", files: ["lava.png", "Own.ttf"], why: null, says: [] });
  const file = path.join(dir, "photocopy-punk-goal-bar.showsteward-look");
  expect(await one.files.exportFile(looks.goal!, file, false)).toMatchObject({ saved: true });
  expect((await readFile(file)).toString("latin1")).not.toMatch(/rookwood/i);
  return file;
}
const exportTheme = async (pc: Computer, id: string, kind: ThemeExportKind, looks: string[], name = "punk") => {
  const file = path.join(dir, `${name}${kind === "page" ? ".showsteward.html" : ".showsteward-theme"}`);
  expect(await pc.themes.export(id, file, { kind, looks, replace: true })).toMatchObject({ saved: true, looks: expect.any(Array) as unknown });
  return file;
};

describe("one widget's HTML in a file of its own (S-O38)", () => {
  it("comes out on another computer letter for letter, with its picture and font, as a draft of the place it was asked for", async () => {
    const file = await meterFile();
    const two = await computer("two");
    const { id: theme } = await two.themeWith("Creeper Cosy", { "latest-follower": POSTER });
    const home = { theme, place: every("goal") };
    const before = await two.all();
    const { look: seen } = good(await two.files.inspectFile(file));
    expect(seen).toMatchObject({ state: "ready", type: "goal", html: { text: METER_HTML }, css: { text: METER_CSS }, errors: 0 });
    expect(seen.files.map((f) => f.kind)).toEqual(["picture", "font"]);
    // It can be drawn already, from nowhere but a temp folder, and only by its whole address.
    const { look: id, hash } = seen.frame!;
    expect(two.files.document(id, hash)).toMatchObject({ html: METER_HTML, files: ["lava.png", "Own.ttf"] });
    const picture = two.files.file(id, hash, "lava.png")!;
    expect(await readFile(path.join(picture.root, path.relative(picture.root, picture.file)))).toEqual(png(2560, 1440));
    expect(two.files.document(id, "0".repeat(64)) ?? two.files.file(id, hash, "other.png")).toBeNull();
    expect(await two.all()).toBe(before);

    // Not what was seen, for another kind of widget, or for a theme that has gone: nothing is added.
    const pick = { path: file, hash: seen.hash!, home, withProblems: false };
    const no = [
      { ...pick, hash: "0".repeat(seen.hash!.length) },
      { ...pick, home: { theme, place: every("counter") } },
      { ...pick, home: { ...home, theme: "own-gone" } },
    ];
    for (const [i, why] of ["stale", "type", "gone"].entries()) expect(await two.files.importFile(no[i]!), why).toMatchObject({ ok: false, why });
    expect(await two.all()).toBe(before);

    const { look } = good(await two.files.importFile(pick));
    expect(look).toMatchObject({ home, named: false, version: 1, draft: { html: METER_HTML, css: METER_CSS, by: { who: "file" }, from: "From a file" } });
    expect(two.files.document(id, hash)).toBeNull();
    // The whole picture: it isn't scaled to the canvas as a scene's picture is.
    const kept = two.settings.get(assetsArea).items.find((i) => i.kind === "image");
    expect([kept?.width, kept?.height]).toEqual([2560, 1440]);
    // "Don't save": the draft and its files go, and all is as it was.
    await two.themes.discard(theme);
    expect(await two.all()).toBe(before);

    // Again, over something typed there. It is used when the theme is saved, as anything typed is.
    good(await two.looks.startAt(home, MINE));
    const again = good(await two.files.importFile(pick)).look;
    await two.themes.save({ ...two.theme(theme), html: [{ place: home.place, look: again.id, revision: again.revision, hash: again.check.hash }] });
    expect(two.theme(theme).looks).toMatchObject({ goal: again.id });
    expect(two.looks.get(again.id)).toMatchObject({ version: 2, draft: null, current: { html: METER_HTML, css: METER_CSS, by: { who: "file" } } });
  });

  it("isn't added with pictures that are small files and gigabytes to a browser", async () => {
    const pc = await computer("one");
    const file = path.join(dir, "large.showsteward-look");
    const said = async (height: number) => {
      const look: CarriedLook = {
        ...{ name: "Large", type: "goal", html: '<img src="a.png">\n<img src="b.png">', css: "" },
        files: [
          { name: "a.png", data: png(4_000, 4_000) },
          { name: "b.png", data: png(4_000, height) },
        ],
      };
      await writeFile(file, await lookFileBytes(look, new Date()));
      return good(await pc.files.inspectFile(file)).look;
    };
    expect(await said(4_000)).toMatchObject({ state: "ready" });
    // One row of dots more than there may be.
    expect(await said(4_001)).toMatchObject({
      ...{ state: "problems", errors: 1 },
      problems: [{ short: "Pictures too large", within: { line: 2 }, text: expect.stringContaining("b.png, at 4000 x 4001") as unknown }],
    });
  });

  it("refuses what isn't one, lists what is wrong in one, and opens that in the editor when asked", async () => {
    const pc = await computer("one");
    const { id: theme } = await pc.themeWith("Creeper Cosy", { goal: MINE });
    const before = await pc.all();
    const file = path.join(dir, "bad.showsteward-look");
    await writeFile(file, "not a zip");
    expect(await pc.files.inspectFile(file)).toMatchObject({ ok: false, newer: false });
    const bad: CarriedLook = { name: "Bad", type: "goal", html: "<b>{name}</b>\n<script>ran = 1</script>", css: "", files: [] };
    await writeFile(file, await lookFileBytes(bad, new Date()));
    const { look } = good(await pc.files.inspectFile(file));
    expect(look).toMatchObject({ state: "problems", html: null, css: null, frame: null, errors: 1 });
    expect(look.problems[0]).toMatchObject({ within: { part: "html", line: 2 }, line: 7 });
    const pick = { path: file, hash: look.hash!, home: { theme, place: every("goal") } };
    expect(await pc.files.importFile({ ...pick, withProblems: false })).toMatchObject({ ok: false, why: "problems", problems: [{ where: "html", line: 2 }] });
    expect(await pc.all()).toBe(before);
    // Only ever a draft: nothing that didn't pass can be drawn on stream.
    const draft = good(await pc.files.importFile({ ...pick, withProblems: true })).look;
    expect(draft).toMatchObject({ draft: { html: bad.html }, current: { html: MINE.html }, check: { ok: false } });
    await expect(
      pc.themes.save({ ...pc.theme(theme), html: [{ place: every("goal"), look: draft.id, revision: draft.revision, hash: draft.check.hash }] }),
    ).rejects.toMatchObject({ why: "problems" });
  });
});

describe("HTML in a theme's file (S-O51 to S-O55)", () => {
  it.each(["page", "file"] as const)("carries what is ticked in a %s, never what is for one widget, and adds what was kept with the theme", async (kind) => {
    const one = await computer("one");
    const theme = await punk(one);
    const [goal, follower] = [theme.looks.goal!, theme.looks["latest-follower"]!];
    const nether = { id: "nether", type: "goal", props: {}, x: 0, y: 0, width: 500, height: 200, layer: 1, visible: true } as const;
    await one.overlay.edit((s) => ({ ...s, layouts: s.layouts.map((l, i) => (i === 0 ? { ...l, widgets: [nether] } : l)) }));
    await one.save(theme.id, [
      [
        { kind: "widget", type: "goal", widget: "nether" },
        { ...MINE, html: "<s>only here {name}</s>" },
      ],
    ]);
    const check = await one.themes.exportCheck(theme.id);
    expect(check.ones).toBe(1);
    expect(check.looks?.map((l) => [l.name, l.why, l.says])).toEqual([
      ["Goal bar", null, []],
      ["Latest follower", null, [{ part: "html", line: 2, word: "rookwood" }]],
    ]);
    expect(check.lookRoomBytes).toBeGreaterThan(check.looks!.reduce((sum, l) => sum + l.pageBytes, 0));
    // One changed after the list was drawn, or that isn't the theme's, stops the export.
    expect(await one.themes.export(theme.id, path.join(dir, "x"), { kind, looks: ["look-other"] })).toMatchObject({ saved: false });
    const file = await exportTheme(one, theme.id, kind, [goal, follower]);

    const two = await computer("two");
    const before = await two.all();
    const seen = good(await two.themes.inspect(file));
    expect(seen.looks?.map((l) => [l.name, l.state])).toEqual([
      ["Goal bar", "ready"],
      ["Latest follower", "ready"],
    ]);
    expect(JSON.stringify(seen)).not.toMatch(/only here|nether/);
    // "Line 27": the number is the file's own.
    if (kind === "page") {
      const lines = (await readFile(file, "utf8")).split("\n");
      expect(lines[seen.looks![1]!.html!.line - 1]).toBe("<b>{name}</b>");
      expect(lines[seen.looks![1]!.css!.line - 1]).toBe("b { color: var(--ss-accent) }");
    }
    expect(await two.all()).toBe(before);

    // "Add without the HTML": the theme is added, and the answer says what wasn't.
    const plain = await two.themes.import(file, "keep-both");
    expect(plain).toMatchObject({ looks: [], leftOut: ["Goal bar", "Latest follower"] });
    expect(plain.theme.looks).toBeUndefined();
    expect(two.looks.state().looks).toEqual([]);

    const [meterHash, posterHash] = seen.looks!.map((l) => l.hash!);
    const { theme: added, looks, leftOut } = await two.themes.import(file, "replace", [meterHash!]);
    expect([added.id, looks.map((l) => [l.type, l.how]), leftOut]).toEqual([plain.theme.id, [["goal", "added"]], ["Latest follower"]]);
    expect([added.looks, added.ones]).toEqual([{ goal: looks[0]!.id }, undefined]);
    const saved = two.looks.get(looks[0]!.id)!;
    expect(saved).toMatchObject({ home: { theme: added.id, place: every("goal") }, held: false, named: true });
    expect(saved.current).toMatchObject({ html: METER_HTML, css: METER_CSS, by: { who: "file" }, from: "From the theme Photocopy Punk" });

    // The name is taken: "Replace mine" makes the file's the next version, and "Keep both" is a theme with HTML of its own.
    expect(good(await two.themes.inspect(file))).toMatchObject({ clash: "Photocopy Punk", keepBothName: "Photocopy Punk (2)" });
    const replaced = await two.themes.import(file, "replace", [meterHash!, posterHash!]);
    expect(replaced.looks.map((l) => [l.how, l.id === saved.id])).toEqual([
      ["next-version", true],
      ["added", false],
    ]);
    expect(two.looks.get(saved.id)!.version).toBe(saved.version + 1);
    const both = await two.themes.import(file, "keep-both", [meterHash!, posterHash!]);
    expect([both.theme.name, both.looks.map((l) => l.how)]).toEqual(["Photocopy Punk (2)", ["added", "added"]]);
    expect(new Set([...Object.values(both.theme.looks!), ...Object.values(replaced.theme.looks!)]).size).toBe(4);
    expect(two.looks.state().looks).toHaveLength(4);
  });

  it("isn't added once the preview never finished drawing it, and is though it draws slowly", async () => {
    const one = await computer("one");
    const theme = await punk(one);
    const file = await exportTheme(one, theme.id, "page", Object.values(theme.looks));
    const two = await computer("two");
    const before = await two.all();
    const [slow, endless] = good(await two.themes.inspect(file)).looks!.map((l) => l.hash!);
    two.looks.measured(slow!, LOOK_LIMITS.draw.mostMs + 1);
    two.looks.neverDrawn(endless!, "donation");
    await expect(two.themes.import(file, "keep-both", [endless!])).rejects.toThrow(/never finishes drawing a donation.*Nothing was added/);
    expect(await two.all()).toBe(before);
    await two.themes.import(file, "keep-both", [slow!]);
    expect(two.looks.state().looks).toHaveLength(1);
  });

  it("adds nothing at all when any of it isn't what was seen, or anything can't be saved", async () => {
    const one = await computer("one");
    const theme = await punk(one);
    const file = await exportTheme(one, theme.id, "page", Object.values(theme.looks));
    const two = await computer("two");
    // One of that name with HTML of its own is there already, so there is something to put back.
    const mine = (await two.themeWith("Photocopy Punk", { goal: MINE })).looks.goal!;
    const seen = good(await two.themes.inspect(file)).looks!.map((l) => l.hash!);
    const before = await two.all();

    // Changed since: one letter of its HTML.
    const changed = path.join(dir, "changed.showsteward.html");
    await writeFile(changed, (await readFile(file, "utf8")).replace("Watch rookwood", "Watch rookwoof"));
    await expect(two.themes.import(changed, "replace", seen)).rejects.toThrow("The file has changed since you looked");
    expect(await two.all()).toBe(before);

    for (const stuck of ["widget-looks", "own-themes"]) {
      two.stuck.file = stuck;
      await expect(two.themes.import(file, "replace", seen), stuck).rejects.toThrow("Could not save");
      two.stuck.file = "";
      expect(await two.all(), stuck).toBe(before);
    }
    // The second file of the first look can't be added: the picture that went in goes again.
    const add = two.assets.import.bind(two.assets);
    two.assets.import = (input) => (input.name === "Own.ttf" ? Promise.resolve({ added: false, reason: "The disk is full." }) : add(input));
    await expect(two.themes.import(file, "keep-both", seen)).rejects.toThrow(/Own\.ttf.*The disk is full.*Nothing was added/);
    two.assets.import = add;
    expect(await two.all()).toBe(before);
    // And then it all goes in.
    const { theme: whole, looks } = await two.themes.import(file, "replace", seen);
    expect(looks.map((l) => l.how)).toEqual(["next-version", "added"]);
    expect(whole.looks?.goal).toBe(mine);
    expect(two.looks.version(mine, 2)?.version.html).toBe(MINE.html);
  });

  it("takes back a theme's import with its HTML and files, a replaced theme as it was, and nothing that was changed since", async () => {
    const one = await computer("one");
    const theme = await punk(one);
    const file = await exportTheme(one, theme.id, "page", Object.values(theme.looks));
    const two = await computer("two");
    await two.themeWith("Photocopy Punk", { goal: MINE });
    const seen = good(await two.themes.inspect(file)).looks!.map((l) => l.hash!);
    const before = await two.all();
    for (const clash of ["keep-both", "replace"] as const) {
      const { theme: added } = await two.themes.import(file, clash, seen);
      expect(await two.themes.undoImport(added.id)).toEqual({ ok: true });
      expect(await two.all(), clash).toBe(before);
    }
    // Changed since, or something typed in it: it stays whole.
    const stays = { ok: false, reason: "The theme has been changed since, so it stays." };
    const { theme: added } = await two.themes.import(file, "keep-both", seen);
    good(await two.looks.startAt({ theme: added.id, place: every("counter") }, MINE));
    expect(await two.themes.undoImport(added.id)).toMatchObject(stays);
    const { theme: again } = await two.themes.import(file, "keep-both", seen);
    await two.themes.save({ ...again, name: "Mine now" });
    expect(await two.themes.undoImport(again.id)).toMatchObject(stays);
  });

  it("leaves out whatever tries to do harm, in a page, a theme file and a file of its own, and adds the rest", async () => {
    const one = await computer("one");
    const theme = await punk(one);
    const both = Object.values(theme.looks);
    const pages = new Map<ThemeExportKind, string>();
    for (const kind of ["page", "file"] as const) pages.set(kind, await exportTheme(one, theme.id, kind, both));
    const leaving = one.files.leaving.bind(one.files);
    const two = await computer("two");
    const { id: mine } = await two.themeWith("Creeper Cosy");
    const before = await two.all();
    for (const [n, { name, html = "<b>{name}</b>", css = "" }] of HOSTILE_LOOKS.entries()) {
      const bad: CarriedLook = { name: "Tape measure", type: "goal", html, css, files: [] };
      const own = path.join(dir, "bad.showsteward-look");
      await writeFile(own, await lookFileBytes(bad, new Date()));
      const { look } = good(await two.files.inspectFile(own));
      expect([look.state, look.html, look.frame], name).toEqual(["problems", null, null]);
      expect(await two.files.importFile({ path: own, hash: look.hash!, home: { theme: mine, place: every("goal") }, withProblems: false }), name).toMatchObject(
        { ok: false },
      );
      // As a writer that checks nothing would put it in a theme; every fifth, since the reading is the same.
      if (n % 5 !== 0) continue;
      one.files.leaving = async (id) => {
        const found = await leaving(id);
        return found && id === theme.looks.goal ? { ...found, look: bad } : found;
      };
      for (const kind of pages.keys()) {
        const file = await exportTheme(one, theme.id, kind, both, "bad");
        const seen = good(await two.themes.inspect(file));
        expect(
          seen.looks?.map((l) => l.state),
          `${name} in a ${kind}`,
        ).toEqual(["problems", "ready"]);
        await expect(two.themes.import(file, "keep-both", [seen.looks![0]!.hash!]), name).rejects.toThrow("can't be used as it is");
        const { theme: added, leftOut } = await two.themes.import(file, "keep-both", [seen.looks![1]!.hash!]);
        expect([Object.keys(added.looks ?? {}), leftOut], name).toEqual([["latest-follower"], ["Tape measure"]]);
        expect(await two.themes.undoImport(added.id), name).toEqual({ ok: true });
      }
      one.files.leaving = leaving;
    }
    expect(await two.all()).toBe(before);
    const file = pages.get("page")!;
    await writeFile(file, (await readFile(file, "utf8")).replace("for: goal bar ", "for: alerts ").replace("<i>Watch", "<i onclick='a()'>Watch"));
    const seen = good(await two.themes.inspect(file));
    // A kind this version can't draw is a newer ShowSteward's; the other has its mistake by the file's own line.
    expect(seen.looks?.map((l) => l.state)).toEqual(["newer", "problems"]);
    const lines = (await readFile(file, "utf8")).split("\n");
    expect(lines[seen.looks![1]!.problems[0]!.line - 1]).toContain("onclick");
    expect((await two.themes.import(file, "keep-both")).leftOut).toEqual(["Goal bar", "Latest follower"]);
  });

  it("doesn't offer one that is switched off, waiting or broken, and says why", async () => {
    const pc = await computer("one");
    const theme = await pc.themeWith("Photocopy Punk", { goal: await meter(pc) });
    const goal = theme.looks.goal!;
    const [saved] = pc.settings.get(widgetLooksArea).looks;
    const version = saved!.versions.at(-1)!;
    const stopped = { hash: version.hash, at: version.at, fps: 12, smooth: 60, counts: [12, 60] };
    const cases: [string, Partial<SavedLook>][] = [
      ["waiting for you", { held: true }],
      ["it was slowing your stream", { stopped }],
      ["it stopped answering", { stopped: { ...stopped, why: "stuck" } }],
      ["doesn't pass the checks", { versions: [{ ...version, html: "<b>{name}</b>\n<script>ran = 1</script>" }] }],
    ];
    for (const [why, change] of cases) {
      await pc.settings.update(widgetLooksArea, () => ({ looks: [{ ...saved!, ...change }] }));
      expect((await pc.themes.exportCheck(theme.id)).looks, why).toMatchObject([{ why: expect.stringContaining(why) as unknown }]);
      expect(await pc.themes.export(theme.id, path.join(dir, "x.showsteward-theme"), { looks: [goal] }), why).toMatchObject({
        saved: false,
        title: "Goal bar can't go with it",
      });
      expect(await pc.files.exportFile(goal, path.join(dir, "x.showsteward-look"), false), why).toMatchObject({ saved: false });
    }
    expect(await readdir(dir)).toEqual(["one"]);
  });

  it("answers the window in one message with HTML of the longest for every kind, chat too, and stays quick", async () => {
    const one = await computer("one");
    const long = (n: number, html: string): LookContent => ({ html, css: `/* ${n} ${'"\\'.repeat(30_000)} */`, files: [] });
    const chosen: Partial<Record<LookType, LookContent>> = {};
    for (const [n, type] of LOOK_TYPES.entries()) {
      const { texts, lists } = lookKindOf(type);
      const html = [
        ...Object.keys(texts).map((name) => `<b>{${name}}</b>`),
        ...Object.entries(lists).map(([list, fields]) => `<p each="${list}">{${Object.keys(fields.texts)[0]!}}</p>`),
      ].join("");
      chosen[type] = long(n, html);
    }
    const theme = await one.themeWith("Long", chosen);
    const file = await exportTheme(one, theme.id, "page", Object.values(theme.looks));
    const two = await computer("two");
    let answer: Awaited<ReturnType<typeof two.themes.inspect>>;
    const { all } = await turnsOf(async () => (answer = await two.themes.inspect(file)));
    // In plain jobs (ports/testing.ts).
    expect(all).toBeLessThan(40);
    const seen = good(answer!);
    expect(seen.looks?.map((l) => l.state)).toEqual(LOOK_TYPES.map(() => "ready"));
    expect(Buffer.byteLength(JSON.stringify(seen))).toBeLessThan(IPC_MAX_MESSAGE_BYTES);
  });
});
