/**
 * Export on one computer, import on another (two temp folders, each with its own media library and
 * animation library): what goes in the file, the two import steps, the three choices when a name is
 * taken, a refused file that leaves nothing behind, and fonts (built-in, the streamer's own, and one
 * from the computer) carried across and rolled back.
 * With the real FFmpeg (when apps/desktop/scripts/fetch-ffmpeg.mjs has staged it): every file re-saved as it
 * is added, a large video scaled to 1080p, progress, and Cancel taking everything away again (S-A14).
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { appContract, type AnimationDocumentInput, type PackageImportProgress } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAnimationLibrary } from "../animations/index.js";
import { assetsArea, createAssetStore, defaultBuiltInAssetsDir } from "../assets/index.js";
import { silentLogger } from "../ports/index.js";
import { createMediaConverter, createNodeProcessRunner, defaultFfmpegDir, ffmpegIn, type FfmpegPaths } from "../media-convert/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createAnimationPackages } from "./packages.js";

let dir: string;
const stops: (() => Promise<void>)[] = [];
const clock = { now: () => new Date(Date.UTC(2026, 11, 17, 20)) };

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-packages-"));
});
afterEach(async () => {
  // Every computer a test made: its opened files are closed before the folder goes.
  for (const stop of stops.splice(0)) await stop();
  await rm(dir, { recursive: true, force: true });
});

const u32be = (n: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
const chunk = (type: string, data = Buffer.alloc(0)): Buffer => Buffer.concat([u32be(data.length), Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
const png = (width: number, height: number): Buffer =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", Buffer.concat([u32be(width), u32be(height), Buffer.from([8, 6, 0, 0, 0])])),
    chunk("IDAT", Buffer.from([1])),
    chunk("IEND"),
  ]);
const mp3 = (frames: number): Buffer => {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x44]);
  return Buffer.concat([Buffer.from("ID3", "latin1"), Buffer.from([4, 0, 0, 0, 0, 0, 0]), ...Array.from({ length: frames }, () => frame)]);
};

/** One computer: its media library, animation library and packages, in its own folder. */
async function computer(name: string, channel: string | null, options: { builtIns?: boolean; failSave?: boolean } | FfmpegPaths | null = {}) {
  const ffmpeg = options !== null && "ffmpeg" in options ? options : null;
  const opts = options !== null && !("ffmpeg" in options) ? options : {};
  const root = path.join(dir, name);
  await mkdir(path.join(root, "downloads"), { recursive: true });
  const settings = createSettings({ root: path.join(root, "settings"), clock, logger: silentLogger, areas: [assetsArea] });
  await settings.open();
  const converter = ffmpeg ? createMediaConverter({ paths: ffmpeg, run: createNodeProcessRunner(), clock, logger: silentLogger }) : null;
  const assets = createAssetStore({
    settings,
    mediaDir: path.join(root, "media"),
    ...(opts.builtIns ? { builtInDir: defaultBuiltInAssetsDir() } : {}),
    ...(converter ? { converter } : {}),
    clock,
    logger: silentLogger,
  });
  await assets.open();
  const library = createAnimationLibrary({ dir: "/animations", fs: createMemoryFileSystem(), rules: { list: () => [] }, clock, logger: silentLogger });
  await library.open();
  const cannotSave = () => Promise.reject(new Error("The animation could not be saved."));
  const failing = { ...library, save: cannotSave, addAll: cannotSave };
  const packages = createAnimationPackages({
    library: opts.failSave ? failing : library,
    assets,
    ...(converter ? { converterStatus: () => converter.status() } : {}),
    stagingDir: path.join(root, "media", "assets"),
    channelName: () => channel,
    clock,
    logger: silentLogger,
  });
  const addFile = async (file: string, bytes: Buffer): Promise<string> => {
    const at = path.join(root, "downloads", file);
    await writeFile(at, bytes);
    const result = await assets.import({ path: at, name: file });
    if (!result.added) throw new Error(result.reason);
    return result.asset.id;
  };
  stops.push(async () => {
    await packages.stop();
    await library.stop();
    await settings.flush();
  });
  return { root, assets, library, packages, addFile };
}

const raid = (logo: string, horn: string, extra: Partial<AnimationDocumentInput> = {}): AnimationDocumentInput => ({
  format: "showsteward-animation",
  version: 2,
  id: "raid-stampede",
  name: "Raid stampede",
  stage: { width: 1920, height: 1080 },
  durationMs: 8000,
  samples: { user: "Rookwood", viewers: "42" },
  layers: [
    {
      type: "text",
      id: "title",
      name: "Title",
      width: 600,
      height: 120,
      text: "{user} is raiding with {viewers}",
      font: { face: { kind: "system", family: "Bangers" } },
    },
    {
      type: "group",
      id: "g",
      name: "Card",
      width: 400,
      height: 300,
      children: [{ type: "image", id: "logo", name: "Logo", width: 200, height: 100, asset: logo }],
    },
    { type: "sound", id: "horn", name: "Horn", asset: horn },
  ],
  ...extra,
});

describe("animation packages", () => {
  it("exports an animation with its files and imports it on another computer in two steps", async () => {
    const sender = await computer("sender", "Rookwood");
    const logo = await sender.addFile("channel-logo.png", png(1280, 720));
    const horn = await sender.addFile("airhorn.mp3", mp3(40));
    await sender.library.save(raid(logo, horn));

    // S-A13: a copy of a built-in is the streamer's own: its own name, whole, and their Twitch name as Made by, never ShowSteward's (UX-084).
    await sender.library.duplicate("confetti-burst", {
      ...raid(logo, horn),
      id: "confetti-burst",
      name: "Confetti burst",
      credit: { madeBy: "ShowSteward", licence: "no-credit" },
    });
    expect((await sender.packages.plan("confetti-burst-mine")).defaults).toMatchObject({ name: "Confetti burst", madeBy: "Rookwood" });
    await sender.library.remove("confetti-burst-mine");

    // S-A13: what would go in, and the form's starting values.
    const plan = await sender.packages.plan("raid-stampede");
    expect(plan).toMatchObject({
      animation: { name: "Raid stampede", layers: 4, textLayers: 1, hasSamples: true },
      defaults: { name: "Raid stampede", madeBy: "Rookwood", licence: "credit", note: "" },
      media: [
        { ref: logo, name: "channel-logo.png", kind: "image", origin: "mine", streamSafety: "unchecked" },
        { ref: horn, name: "airhorn.mp3", kind: "sound", origin: "mine" },
      ],
      missing: [],
      fonts: [{ ref: "Bangers", family: "Bangers", origin: "system", packable: false }],
    });
    expect(appContract.parseResult("animationPackages.plan", plan).ok).toBe(true);

    const out = path.join(dir, "out");
    await mkdir(out);
    const file = path.join(out, "raid-stampede.showsteward-anim");
    expect(
      await sender.packages.export({ id: "raid-stampede", path: path.join(out, "raid.zip"), name: "x", madeBy: "", licence: "credit", note: "", leaveOut: [] }),
    ).toMatchObject({ saved: false });
    const saved = await sender.packages.export({
      id: "raid-stampede",
      path: file,
      name: "Raid stampede",
      madeBy: "Rookwood",
      licence: "credit",
      note: "Logo is mine.",
      leaveOut: [],
    });
    expect(saved).toMatchObject({ saved: true, fileName: "raid-stampede.showsteward-anim" });
    // Written under a temporary name, then renamed: nothing else is left in the folder.
    expect(await readdir(out)).toEqual(["raid-stampede.showsteward-anim"]);

    // The other computer already has an animation of its own called "Raid stampede".
    const receiver = await computer("receiver", null);
    await receiver.library.save({ ...raid(logo, horn), id: "mine-raid", layers: [] });
    const inspection = await receiver.packages.inspect(file);
    expect(appContract.parseResult("animationPackages.inspect", inspection).ok).toBe(true);
    if (!inspection.ok) throw new Error(inspection.reason);
    expect(inspection).toMatchObject({
      fileName: "raid-stampede.showsteward-anim",
      madeBy: "Rookwood",
      licence: "credit",
      note: "Logo is mine.",
      animations: [
        {
          index: 0,
          name: "Raid stampede",
          layers: 4,
          variables: ["user", "viewers"],
          conflict: { id: "mine-raid", name: "Raid stampede" },
          keepBothName: "Raid stampede (2)",
        },
      ],
      counts: { animations: 1, pictures: 1, videos: 0, sounds: 1 },
      files: 3,
      newSounds: 1,
      largeVideos: [],
      fonts: [],
      // No converter on this computer: the files are added as they are.
      resave: { available: false, reason: null, drawings: 0 },
    });
    // Step 1 adds nothing.
    expect((await receiver.assets.list({ origin: "mine" })).assets).toEqual([]);
    expect(receiver.packages.document(inspection.importId, 0)).toMatchObject({ name: "Raid stampede" });

    // Step 2: keep both. The files arrive "Not checked"; the animation goes into Mine, shared by Rookwood.
    const added = await receiver.packages.apply({ importId: inspection.importId, choices: [{ index: 0, action: "keep-both" }] });
    expect(added).toEqual({ added: true, animations: [{ id: "raid-stampede-2", name: "Raid stampede (2)", replaced: false }], resaved: 0, scaled: 0 });
    const mine = (await receiver.assets.list({ origin: "mine" })).assets;
    expect(mine.map((a) => [a.name, a.streamSafety]).sort()).toEqual([
      ["airhorn.mp3", "unchecked"],
      ["channel-logo.png", "unchecked"],
    ]);
    const imported = receiver.library.get("raid-stampede-2");
    expect(imported.credit).toEqual({ madeBy: "Rookwood", licence: "credit", note: "Logo is mine." });
    expect(receiver.library.list().animations.find((a) => a.id === "raid-stampede-2")?.madeBy).toBe("Rookwood");
    expect(JSON.stringify(imported.layers)).toContain(mine.find((a) => a.kind === "image")!.id);
    // The opened file is forgotten and its copy removed.
    expect(() => receiver.packages.document(inspection.importId, 0)).toThrow("no longer open");
    expect((await readdir(path.join(receiver.root, "media", "assets"))).filter((n) => n.startsWith("."))).toEqual([]);

    // Replace: the animation keeps its id, so anything using it plays the new one.
    const again = await receiver.packages.inspect(file);
    if (!again.ok) throw new Error(again.reason);
    expect(again.animations[0]?.keepBothName).toBe("Raid stampede (3)");
    expect(again.newSounds).toBe(0);
    expect(await receiver.packages.apply({ importId: again.importId, choices: [{ index: 0, action: "replace" }] })).toEqual({
      added: true,
      animations: [{ id: "mine-raid", name: "Raid stampede", replaced: true }],
      resaved: 0,
      scaled: 0,
    });
    expect(receiver.library.get("mine-raid").layers).toHaveLength(3);

    // Rename: a name already taken is refused; a free one is used.
    const third = await receiver.packages.inspect(file);
    if (!third.ok) throw new Error(third.reason);
    expect(await receiver.packages.apply({ importId: third.importId, choices: [{ index: 0, action: "rename", name: "raid stampede (2)" }] })).toMatchObject({
      added: false,
      reason: expect.stringContaining("already have") as unknown,
    });
    expect(await receiver.packages.apply({ importId: third.importId, choices: [{ index: 0, action: "rename", name: "  Raid party  " }] })).toMatchObject({
      added: true,
      animations: [{ id: "raid-party", name: "Raid party" }],
    });
  });

  it("leaves out unticked files with their layers, and refuses a file that is not an animation without keeping anything", async () => {
    const sender = await computer("sender", null);
    const logo = await sender.addFile("channel-logo.png", png(64, 64));
    const horn = await sender.addFile("airhorn.mp3", mp3(10));
    await sender.library.save(raid(logo, horn));
    const file = path.join(dir, "no-sound.showsteward-anim");
    expect(
      await sender.packages.export({ id: "raid-stampede", path: file, name: "Quiet raid", madeBy: "", licence: "no-credit", note: "", leaveOut: [horn] }),
    ).toMatchObject({ saved: true });

    const receiver = await computer("receiver", null);
    const inspection = await receiver.packages.inspect(file);
    expect(inspection).toMatchObject({
      ok: true,
      madeBy: "",
      licence: "no-credit",
      counts: { pictures: 1, sounds: 0 },
      animations: [{ name: "Quiet raid", layers: 3, conflict: null }],
    });

    // A renamed program, and a file that is not there: refused, with nothing copied.
    const fake = path.join(receiver.root, "downloads", "mega-alert-pack.showsteward-anim");
    await writeFile(fake, Buffer.concat([Buffer.from("MZ"), Buffer.alloc(4000)]));
    expect(await receiver.packages.inspect(fake)).toEqual({
      ok: false,
      fileName: "mega-alert-pack.showsteward-anim",
      bytes: 4002,
      reason: "It is not a ShowSteward animation file, or it is damaged.",
    });
    expect(await receiver.packages.inspect(path.join(dir, "missing.showsteward-anim"))).toMatchObject({
      ok: false,
      reason: "It could not be found or opened.",
    });
    if (inspection.ok) await receiver.packages.cancel(inspection.importId);
    expect(await readdir(path.join(receiver.root, "media", "assets"))).toEqual([]);
    await expect(receiver.packages.apply({ importId: "00000000-0000-0000-0000-000000000000", choices: [] })).rejects.toThrow("no longer open");
  });

  it("carries a built-in font and the streamer's own font file, kept once and pointed at on the other computer, and takes them away again when the import fails", async () => {
    const sender = await computer("sender", "Rookwood", { builtIns: true });
    // Their own font: Bungee's bytes with a few more, so it is not the built-in file but still names the OFL.
    const own = Buffer.concat([await readFile(path.join(defaultBuiltInAssetsDir(), "bungee.ttf")), Buffer.alloc(4)]);
    const bangers = await sender.addFile("Bangers-Regular.ttf", own);
    const text = (id: string, face: object) => ({ type: "text" as const, id, name: id, width: 600, height: 120, text: "{user}", font: { face } as never });
    await sender.library.save({
      ...raid("x", "y"),
      id: "font-card",
      name: "Font card",
      layers: [
        text("a", { kind: "asset", asset: bangers, family: "Bangers" }),
        { type: "group", id: "g", name: "G", width: 10, height: 10, children: [text("b", { kind: "built-in", id: "bungee" })] },
        text("c", { kind: "system", family: "Segoe UI" }),
      ],
    });

    // S-A13: Bungee, their font file, then the font from the computer, left out.
    expect((await sender.packages.plan("font-card")).fonts).toEqual([
      { ref: "bungee", family: "Bungee", origin: "built-in", name: "Bungee", packable: true, bytes: 118_996, licence: "OFL-1.1" },
      { ref: bangers, family: "Bangers", origin: "mine", name: "Bangers-Regular.ttf", packable: true, bytes: own.length, licence: null },
      { ref: "Segoe UI", family: "Segoe UI", origin: "system", name: "Segoe UI", packable: false, bytes: 0, licence: null },
    ]);
    const file = path.join(dir, "font-card.showsteward-anim");
    const exported = await sender.packages.export({
      id: "font-card",
      path: file,
      name: "Font card",
      madeBy: "Rookwood",
      licence: "credit",
      note: "",
      leaveOut: [],
      leaveOutFonts: [],
    });
    expect(exported).toMatchObject({ saved: true });
    expect(exported.saved && exported.bytes).toBeGreaterThan(own.length + 118_996);

    // S-A14 on a computer with the built-in fonts: the licence comes from each file (or this computer's record).
    const receiver = await computer("receiver", null, { builtIns: true });
    const first = await receiver.packages.inspect(file);
    if (!first.ok) throw new Error(first.reason);
    expect(first).toMatchObject({
      files: 3,
      fonts: [
        { family: "Bangers", licence: "OFL-1.1" },
        { family: "Bungee", licence: "OFL-1.1" },
      ],
    });
    expect(await receiver.packages.apply({ importId: first.importId, choices: [] })).toMatchObject({ added: true });
    const fonts = (await receiver.assets.list({ origin: "mine", kind: "font" })).assets;
    expect(fonts.map((a) => a.name)).toEqual(["Bangers-Regular.ttf"]);
    const faces = (id: string) => JSON.stringify(receiver.library.get(id).layers);
    // Bungee is this computer's own; Bangers points at the file added; Segoe UI stays a font from the computer.
    expect(faces("font-card")).toContain(`"face":{"kind":"asset","asset":"${fonts[0]!.id}","family":"Bangers"}`);
    expect(faces("font-card")).toContain('"face":{"kind":"built-in","id":"bungee"}');
    expect(faces("font-card")).toContain('"face":{"kind":"system","family":"Segoe UI"}');
    // The same file again: the font is kept once.
    const second = await receiver.packages.inspect(file);
    if (!second.ok) throw new Error(second.reason);
    expect(await receiver.packages.apply({ importId: second.importId, choices: [] })).toMatchObject({ added: true, animations: [{ name: "Font card (2)" }] });
    expect((await receiver.assets.list({ origin: "mine", kind: "font" })).assets).toHaveLength(1);

    // Unticked: Bungee stays a built-in face, and their font becomes a font from the computer.
    const plain = path.join(dir, "plain.showsteward-anim");
    expect(
      await sender.packages.export({
        id: "font-card",
        path: plain,
        name: "Plain card",
        madeBy: "",
        licence: "credit",
        note: "",
        leaveOut: [],
        leaveOutFonts: ["bungee", bangers],
      }),
    ).toMatchObject({ saved: true });
    const unticked = await receiver.packages.inspect(plain);
    expect(unticked).toMatchObject({ ok: true, files: 1, fonts: [] });
    if (unticked.ok) {
      await receiver.packages.apply({ importId: unticked.importId, choices: [] });
      expect(faces("plain-card")).toContain('"face":{"kind":"system","family":"Bangers"}');
    }

    // A computer without the built-in files, whose library cannot save: both fonts were added, then taken away.
    const broken = await computer("broken", null, { failSave: true });
    const third = await broken.packages.inspect(file);
    if (!third.ok) throw new Error(third.reason);
    expect(await broken.packages.apply({ importId: third.importId, choices: [] })).toEqual({ added: false, reason: "The animation could not be saved." });
    expect((await broken.assets.list({ origin: "mine" })).assets).toEqual([]);
  });
});

describe("an animation file's import while other things happen", () => {
  /** A file with one animation, a picture and a sound, opened on another computer, whose first file waits for `go`. */
  async function waiting(imports = 1) {
    const sender = await computer("sender", null);
    const logo = await sender.addFile("channel-logo.png", png(64, 64));
    const horn = await sender.addFile("airhorn.mp3", mp3(10));
    await sender.library.save(raid(logo, horn));
    const file = path.join(dir, "raid.showsteward-anim");
    await sender.packages.export({ id: "raid-stampede", path: file, name: "Raid stampede", madeBy: "", licence: "credit", note: "", leaveOut: [] });
    const receiver = await computer("receiver", null);
    const own = { ...raid("x", "y"), layers: [], durationMs: 1234 };
    let go!: () => void;
    const held = new Promise<void>((resolve) => (go = resolve));
    const prepare = receiver.assets.prepare.bind(receiver.assets);
    let begun!: () => void;
    const started = new Promise<void>((resolve) => (begun = resolve));
    vi.spyOn(receiver.assets, "prepare").mockImplementation(async (...args) => {
      begun();
      await held;
      return prepare(...args);
    });
    const ids: string[] = [];
    for (let i = 0; i < imports; i++) {
      const inspection = await receiver.packages.inspect(file);
      if (!inspection.ok) throw new Error(inspection.reason);
      ids.push(inspection.importId);
    }
    const mine = () =>
      receiver.library
        .list()
        .animations.filter((a) => !a.builtIn)
        .map((a) => a.id);
    return { ...receiver, own, ids, go, started, mine };
  }

  it("never writes over an animation made while its files went in, and Cancel leaves that one alone", async () => {
    const pc = await waiting(2);
    const adding = pc.packages.apply({ importId: pc.ids[0]!, choices: [] });
    await pc.started;
    // The streamer makes one by the same name while the import waits.
    await pc.library.save(pc.own);
    pc.go();
    expect(await adding).toMatchObject({ added: true, animations: [{ id: "raid-stampede-2", name: "Raid stampede (2)" }] });
    expect(pc.library.get("raid-stampede").durationMs).toBe(1234);
    expect(pc.library.get("raid-stampede-2").durationMs).toBe(8000);

    // One made in the very last moment, after the names were chosen: they are chosen again.
    const addAll = pc.library.addAll.bind(pc.library);
    const spy = vi.spyOn(pc.library, "addAll").mockImplementationOnce(async (drafts) => {
      await pc.library.save({ ...pc.own, id: "raid-stampede-3", name: "Raid stampede (3)" });
      return addAll(drafts);
    });
    expect(await pc.packages.apply({ importId: pc.ids[1]!, choices: [] })).toMatchObject({ added: true, animations: [{ id: "raid-stampede-4" }] });
    spy.mockRestore();
    expect(pc.library.get("raid-stampede-3").durationMs).toBe(1234);
  });

  it("doesn't replace an animation changed since Add was pressed, and takes only its own things away", async () => {
    const pc = await waiting();
    await pc.library.save(pc.own);
    const adding = pc.packages.apply({ importId: pc.ids[0]!, choices: [{ index: 0, action: "replace" }] });
    await pc.started;
    await pc.library.save({ ...pc.own, durationMs: 4321 });
    pc.go();
    expect(await adding).toMatchObject({ added: false, reason: expect.stringContaining("has changed since you pressed Add") as unknown });
    expect(pc.library.get("raid-stampede").durationMs).toBe(4321);
    expect((await pc.assets.list({ origin: "mine" })).assets).toEqual([]);
  });

  it("says what stayed when a file it added can't be taken away again", async () => {
    const pc = await waiting();
    const stop = pc.packages.subscribe((p) => {
      if (p.file === 2) void pc.packages.cancel(pc.ids[0]!);
    });
    vi.spyOn(pc.assets, "remove").mockResolvedValue({ removed: false, reason: "This file is used in one place.", usedBy: [] });
    pc.go();
    const result = await pc.packages.apply({ importId: pc.ids[0]!, choices: [] });
    stop();
    expect(result).toEqual({ added: false, reason: 'Cancelled. ShowSteward could not take away "channel-logo.png", so it is still here.' });
  });

  it("answers Cancel at once on an import waiting its turn, and stopping doesn't start another", async () => {
    const pc = await waiting(3);
    expect(pc.packages.importing()).toBe(false);
    const [first, second, third] = pc.ids.map((importId) => pc.packages.apply({ importId, choices: [] }));
    await pc.started;
    expect(pc.packages.importing()).toBe(true);
    // The first is still waiting for its file.
    await pc.packages.cancel(pc.ids[1]!);
    expect(await second).toEqual({ added: false, reason: "Cancelled. Nothing was added." });
    expect(() => pc.packages.document(pc.ids[1]!, 0)).toThrow("no longer open");
    const stopping = pc.packages.stop();
    expect(await third).toEqual({ added: false, reason: "Cancelled. Nothing was added." });
    pc.go();
    await stopping;
    expect(await first).toEqual({ added: false, reason: "Cancelled. Nothing was added." });
    expect(pc.packages.importing()).toBe(false);
    expect(pc.mine()).toEqual([]);
    expect((await pc.assets.list({ origin: "mine" })).assets).toEqual([]);
  });
});

// ---- The real FFmpeg, when it has been fetched ----

const real = ffmpegIn(defaultFfmpegDir());

describe.skipIf(!real)("re-saving a shared animation's files (the real FFmpeg)", () => {
  /** Makes a test file with FFmpeg's own test sources, never from outside: as filters, since the Mac's build has no lavfi input. */
  function make(name: string, args: readonly string[]): Buffer {
    const out = path.join(dir, name);
    const result = spawnSync(real?.ffmpeg ?? "", ["-hide_banner", "-nostdin", "-v", "error", ...args, out], { windowsHide: true });
    if (result.status !== 0) throw new Error(`could not make ${name}: ${String(result.stderr)}`);
    return readFileSync(out);
  }

  async function shared(): Promise<string> {
    const sender = await computer("sender", "Rookwood");
    const logo = await sender.addFile("channel-logo.png", make("logo.png", ["-filter_complex", "testsrc=s=64x48:d=1", "-frames:v", "1"]));
    const horn = await sender.addFile("airhorn.ogg", make("horn.ogg", ["-filter_complex", "sine=frequency=440:duration=1", "-c:a", "libopus"]));
    const clip = await sender.addFile(
      "raid-intro.webm",
      make("big.webm", ["-filter_complex", "testsrc2=s=2560x1440:d=1:r=30", "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-b:v", "1M"]),
    );
    const doc = raid(logo, horn);
    await sender.library.save({ ...doc, layers: [...doc.layers, { type: "video", id: "clip", name: "Clip", width: 640, height: 360, asset: clip }] });
    const file = path.join(dir, "raid-stampede.showsteward-anim");
    expect(
      await sender.packages.export({ id: "raid-stampede", path: file, name: "Raid stampede", madeBy: "Rookwood", licence: "credit", note: "", leaveOut: [] }),
    ).toMatchObject({ saved: true });
    return file;
  }

  it("opens and re-saves every file as it is added, scales a 1440p video to 1080p, and says how far it is", async () => {
    const file = await shared();
    const receiver = await computer("receiver", null, real);
    const inspection = await receiver.packages.inspect(file);
    if (!inspection.ok) throw new Error(inspection.reason);
    expect(inspection).toMatchObject({ resave: { available: true, reason: null, drawings: 0 }, largeVideos: [{ name: "raid-intro.webm", height: 1440 }] });

    const seen: PackageImportProgress[] = [];
    const stop = receiver.packages.subscribe((p) => seen.push(p));
    const added = await receiver.packages.apply({ importId: inspection.importId, choices: [] });
    stop();
    expect(added).toMatchObject({ added: true, resaved: 3, scaled: 1 });
    expect(appContract.parseResult("animationPackages.apply", added).ok).toBe(true);
    for (const p of seen) expect(appContract.parsePayload("animationPackages.importing", p).ok).toBe(true);
    // A file may be named twice before there is a figure: on a slow computer FFmpeg's first word comes before its first picture.
    const named = seen.filter((p) => p.importId === inspection.importId).map((p) => `${p.file} of ${p.files}`);
    expect(named.filter((name, i) => name !== named[i - 1])).toEqual(["1 of 3", "2 of 3", "3 of 3"]);
    expect(seen.at(-1)).toEqual({ importId: null, file: 0, files: 0, name: "", progress: null, secondsLeft: null, heldWhileLive: false });
    expect(receiver.packages.progress().importId).toBeNull();

    const mine = (await receiver.assets.list({ origin: "mine" })).assets;
    expect(mine).toHaveLength(3);
    for (const asset of mine) expect((await receiver.assets.get(asset.id)).streamSafety).toBe("unchecked");
    const video = mine.find((a) => a.kind === "video");
    expect(video).toMatchObject({ width: 1920, height: 1080, format: "webm" });
  });

  it("Cancel while adding takes away everything already added and forgets the file", async () => {
    const file = await shared();
    const receiver = await computer("receiver", null, real);
    const inspection = await receiver.packages.inspect(file);
    if (!inspection.ok) throw new Error(inspection.reason);
    // Cancel once the first file has been added and the second is being re-saved.
    const stop = receiver.packages.subscribe((p) => {
      if (p.file === 2) void receiver.packages.cancel(inspection.importId);
    });
    const result = await receiver.packages.apply({ importId: inspection.importId, choices: [] });
    stop();
    expect(result).toEqual({ added: false, reason: "Cancelled. Nothing was added." });
    expect((await receiver.assets.list({ origin: "mine" })).assets).toEqual([]);
    expect(receiver.library.list().animations.filter((a) => !a.builtIn)).toEqual([]);
    expect(() => receiver.packages.document(inspection.importId, 0)).toThrow("no longer open");
    expect((await readdir(path.join(receiver.root, "media", "assets"))).filter((n) => n.startsWith("."))).toEqual([]);
  });
});
