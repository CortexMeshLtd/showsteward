/**
 * The animation library with an in-memory disk, a fake clock and a fake rule list.
 */
import path from "node:path";
import type { Rule } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createAnimationsHandlers } from "../animations-ipc/index.js";
import { IpcMethodError } from "../ipc/index.js";
import { ANIMATION_ACTION_NAME } from "../overlay/index.js";
import { silentLogger } from "../ports/index.js";
import type { ThemeAlerts } from "../theme-alerts/index.js";
import { createMemoryFileSystem, type MemoryFileSystem } from "../settings/index.js";
import { AnimationLibraryError, createAnimationLibrary } from "./library.js";

const doc = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  format: "showsteward-animation",
  version: 1,
  id,
  name,
  stage: { width: 1920, height: 1080 },
  durationMs: 4000,
  layers: [
    { type: "text", id: "name", name: "Name", width: 400, height: 80, text: "{user} cheered {bits}" },
    { type: "sound", id: "chime", name: "Soft chime", start: 0, asset: "chime.ogg" },
  ],
  ...extra,
});

const play = (animation: string) => ({ type: "action", action: ANIMATION_ACTION_NAME, params: { animation } });

const rules = [
  {
    id: "r1",
    name: "Follow alert",
    kind: "alert",
    actions: { type: "first", cases: [{ when: [], action: play("marquee-cheer") }], otherwise: play("marquee-follow") },
  },
  { id: "r2", name: "!hype", kind: "command", actions: { type: "sequence", steps: [{ type: "wait", ms: 10 }, play("marquee-follow")], stopOnError: false } },
] as unknown as Rule[];

async function setup(fs: MemoryFileSystem = createMemoryFileSystem()) {
  let now = 1_000;
  const library = createAnimationLibrary({
    dir: "/data/animations",
    fs,
    rules: { list: () => rules },
    clock: { now: () => new Date(now) },
    logger: silentLogger,
  });
  await library.open();
  return { fs, library, tick: (ms: number) => (now += ms) };
}

/** The IPC handlers over a library, with nothing that plays them. */
const handlersFor = (library: ReturnType<typeof createAnimationLibrary>) => createAnimationsHandlers(library, { folder: (folder) => folder } as ThemeAlerts);

describe("animation library", () => {
  it("lists built-ins with what uses them, copies a built-in into Mine, and keeps the copy across a restart", async () => {
    const { fs, library, tick } = await setup();
    const list = library.list();
    const follow = list.animations.find((a) => a.id === "marquee-follow");
    expect(follow).toMatchObject({ builtIn: true, group: "alert-sets", set: "marquee", forAlert: "follow" });
    expect(follow?.usedBy).toEqual([
      { kind: "alert", name: "Follow alert" },
      { kind: "command", name: "!hype" },
    ]);
    expect(list.animations.find((a) => a.id === "marquee-cheer")?.usedBy).toEqual([{ kind: "alert", name: "Follow alert" }]);

    // A built-in is copied from the document the window's player built; a second copy gets a new name.
    await expect(library.duplicate("marquee-follow")).rejects.toThrow(AnimationLibraryError);
    await expect(library.duplicate("marquee-follow", doc("marquee-cheer", "Marquee · Cheer"))).rejects.toThrow("not the animation asked for");
    const copy = await library.duplicate("marquee-follow", doc("marquee-follow", "Marquee · Follow", { group: "alert-sets", set: "marquee" }));
    expect(copy).toMatchObject({
      id: "marquee-follow-mine",
      name: "Marquee · Follow (mine)",
      group: "mine",
      set: null,
      builtIn: false,
      basedOn: "marquee-follow",
    });
    expect(copy).toMatchObject({ variables: ["user", "bits"], sound: "Your own sound", usedBy: [], createdAt: 1_000, updatedAt: 1_000 });
    tick(500);
    const second = await library.duplicate("marquee-follow", doc("marquee-follow", "Marquee · Follow"));
    expect(second).toMatchObject({ id: "marquee-follow-mine-2", name: "Marquee · Follow (mine 2)" });
    // Copying one of your own says "copy"; Mine lists newest change first.
    expect(await library.duplicate("marquee-follow-mine")).toMatchObject({
      id: "marquee-follow-mine-copy",
      name: "Marquee · Follow (mine) (copy)",
      basedOn: "marquee-follow-mine",
    });
    expect(
      library
        .list()
        .animations.filter((a) => !a.builtIn)
        .map((a) => a.id),
    ).toEqual(["marquee-follow-mine-2", "marquee-follow-mine-copy", "marquee-follow-mine"]);

    // A restart reads the files back; one that cannot be read is kept aside and skipped.
    fs.files.set(path.join("/data/animations", "broken.json"), "{ not json");
    const again = await setup(fs);
    expect(again.library.get("marquee-follow-mine").name).toBe("Marquee · Follow (mine)");
    expect(again.library.list().animations.filter((a) => !a.builtIn)).toHaveLength(3);
    expect([...fs.files.keys()].some((k) => k.endsWith("broken.json.unreadable"))).toBe(true);
  });

  it("never moves or writes over a file it can't read just now, or one from a newer ShowSteward (MEDIA-12)", async () => {
    const before = await setup();
    await before.library.save(doc("my-raid", "My raid"));
    const raid = path.join("/data/animations", "my-raid.json");
    const newer = path.join("/data/animations", "later.json");
    const newerText = JSON.stringify({ format: "showsteward-library-animation", version: 3, document: {} });
    before.fs.files.set(newer, newerText);
    const raidText = before.fs.files.get(raid);

    let locked = true;
    const waiting: (() => void)[] = [];
    const heard: number[] = [];
    const fs = { ...before.fs, readText: (p: string) => (locked && p === raid ? Promise.reject(new Error("EBUSY")) : before.fs.readText(p)) };
    const library = createAnimationLibrary({
      dir: "/data/animations",
      fs,
      rules: { list: () => rules },
      clock: { now: () => new Date(1) },
      logger: silentLogger,
      schedule: (run) => {
        waiting.push(run);
        return () => undefined;
      },
    });
    library.subscribe(() => heard.push(library.list().animations.filter((a) => !a.builtIn).length));
    await library.open();
    expect([before.fs.files.get(raid), before.fs.files.get(newer)]).toEqual([raidText, newerText]);
    expect([library.has("my-raid"), library.has("later")]).toEqual([true, true]);
    await expect(library.save(doc("my-raid", "Another"))).rejects.toMatchObject({ code: "unreadable" });
    await expect(library.save(doc("later", "Another"))).rejects.toThrow(/newer ShowSteward/);
    expect(() => library.get("my-raid")).toThrow(/couldn't read that animation's file yet/);
    expect(library.problems()).toHaveLength(2);

    locked = false;
    waiting.at(-1)?.();
    await library.stop();
    expect(library.get("my-raid").name).toBe("My raid");
    expect(heard).toEqual([1]);
    expect([before.fs.files.get(raid), before.fs.files.get(newer)]).toEqual([raidText, newerText]);
  });

  it("reads a file from before animations were HTML and has its layers until it is saved, and writes a version the ones before leave alone", async () => {
    const { fs } = await setup();
    const file = path.join("/data/animations", "my-old.json");
    const old = { format: "showsteward-library-animation", version: 1, createdAt: 5, updatedAt: 6, basedOn: null, document: doc("my-old", "My old one") };
    fs.files.set(file, JSON.stringify(old));
    const { library } = await setup(fs);
    expect(library.get("my-old")).toMatchObject({ name: "My old one", kind: "html" });
    expect(library.layersOf("my-old")).toMatchObject({ id: "my-old", layers: [{ id: "name" }, { id: "chime" }] });
    expect(library.layersOf("marquee-raid")).toBeNull();
    await library.save(library.get("my-old"));
    expect(library.layersOf("my-old")).toBeNull();
    expect(JSON.parse(fs.files.get(file)!)).toMatchObject({ version: 2 });
    const again = await setup(fs);
    expect([again.library.get("my-old").name, again.library.problems()]).toEqual(["My old one", []]);
  });

  it("says how many files it could make nothing of, and keeps each beside where it was", async () => {
    const { fs } = await setup();
    const file = path.join("/data/animations", "broken.json");
    fs.files.set(file, "{ half of it");
    const { library } = await setup(fs);
    expect([fs.files.has(file), fs.files.get(`${file}.unreadable`)]).toEqual([false, "{ half of it"]);
    expect(library.problems()).toEqual([expect.stringMatching(/could make nothing of/)]);
    // It says so for the run that found it, not for ever.
    expect((await setup(fs)).library.problems()).toEqual([]);
  });

  it("saves and removes your own, refuses built-in ids and bad documents in plain words, and maps errors for IPC", async () => {
    const { library, tick } = await setup();
    const saved = await library.save(doc("my-raid", "My raid"));
    expect(saved).toMatchObject({ id: "my-raid", group: "mine", createdAt: 1_000 });
    tick(60_000);
    expect(await library.save(doc("my-raid", "My raid, louder"))).toMatchObject({ name: "My raid, louder", createdAt: 1_000, updatedAt: 61_000 });

    await expect(library.save(doc("marquee-raid", "Mine now"))).rejects.toMatchObject({ code: "built-in" });
    await expect(library.save({ ...doc("x", "X"), durationMs: 5 })).rejects.toThrow(/^This animation cannot be saved\. durationMs: must be at least 100 ms/);

    await library.remove("my-raid");
    expect(() => library.get("my-raid")).toThrow("not in your library any more");

    const handlers = handlersFor(library);
    await expect(handlers["animations.get"]({ id: "my-raid" })).rejects.toBeInstanceOf(IpcMethodError);
    await expect(handlers["animations.get"]({ id: "my-raid" })).rejects.toMatchObject({ code: "bad_request" });
    const failing = createAnimationLibrary({
      dir: "/d",
      fs: { ...createMemoryFileSystem(), writeAtomic: () => Promise.reject(new Error("disk full")) },
      rules: { list: () => [] },
      clock: { now: () => new Date(0) },
      logger: silentLogger,
    });
    await expect(handlersFor(failing)["animations.save"]({ document: doc("a", "A") })).rejects.toMatchObject({ code: "internal" });
  });

  it("refuses a save made from an older version, and reads what is there only when a change's turn comes", async () => {
    const { library } = await setup();
    const first = await library.save(doc("pop", "Pop"));
    const opened = library.openedAt("pop")!;
    expect(opened).toMatchObject({ document: { name: "Pop" }, updatedAt: first.updatedAt });
    // Changed elsewhere in the same millisecond: still a newer version.
    const theirs = await library.save(doc("pop", "Pop, by the assistant"), opened.updatedAt);
    expect(theirs.updatedAt).toBeGreaterThan(opened.updatedAt);
    await expect(library.save(doc("pop", "Pop, by the editor"), opened.updatedAt)).rejects.toMatchObject({ code: "changed" });
    expect(library.get("pop").name).toBe("Pop, by the assistant");
    // Two from the same version at once: one is saved, the other refused.
    const both = await Promise.allSettled([library.save(doc("pop", "A"), theirs.updatedAt!), library.save(doc("pop", "B"), theirs.updatedAt!)]);
    expect(both.map((b) => b.status)).toEqual(["fulfilled", "rejected"]);
    // A rename asked for while a save is being written keeps that save's change.
    const longer = library.save(doc("pop", "A", { durationMs: 5000 }));
    await Promise.all([longer, library.rename("pop", "Renamed")]);
    expect(library.get("pop")).toMatchObject({ name: "Renamed", durationMs: 5000 });
    // Two copies at once are two animations.
    const copies = await Promise.all([library.duplicate("pop"), library.duplicate("pop")]);
    expect(new Set(copies.map((c) => c.id)).size).toBe(2);
    // Deleted meanwhile: refused rather than brought back, unless asked to.
    const last = library.openedAt("pop")!;
    await library.remove("pop");
    expect(library.openedAt("pop")).toBeNull();
    await expect(library.save(last.document, last.updatedAt)).rejects.toMatchObject({ code: "not-found" });
    await library.save(last.document);
  });

  it("tells the media library which files your own animations use, once per animation, groups and fonts included", async () => {
    const { library } = await setup();
    expect(library.assetUses()).toEqual([]);
    const picture = { type: "image", id: "pic", name: "Logo", width: 200, height: 200, asset: "logo.png" };
    const group = {
      type: "group",
      id: "g",
      name: "Card",
      width: 400,
      height: 400,
      children: [
        { ...picture, id: "pic-2" },
        { type: "video", id: "v", name: "Burst", width: 400, height: 400, asset: "burst.webm" },
      ],
    };
    // S-A03 Fonts: a built-in font in italic uses its italic file; a font file of your own is used by id; a system font is no file.
    const words = (id: string, face: unknown, italic = false) => ({
      type: "text",
      id,
      name: id,
      width: 400,
      height: 100,
      text: "{user}",
      font: { face, italic },
    });
    const fonts = [
      words("t1", { kind: "built-in", id: "nunito" }, true),
      words("t2", { kind: "asset", asset: "blocky.ttf", family: "Blocky" }),
      words("t3", { kind: "system", family: "Arial" }),
    ];
    await library.save(doc("pop", "Pop", { layers: [...doc("pop", "Pop").layers, picture, group, ...fonts] }));
    await library.save(doc("other", "Other"));
    expect(library.assetUses()).toEqual([
      { asset: "logo.png", where: "animation", id: "pop", name: "Pop" },
      { asset: "chime.ogg", where: "animation", id: "pop", name: "Pop" },
      { asset: "burst.webm", where: "animation", id: "pop", name: "Pop" },
      { asset: "blocky.ttf", where: "animation", id: "pop", name: "Pop" },
      { asset: "nunito-italic.ttf", where: "animation", id: "pop", name: "Pop" },
      { asset: "chime.ogg", where: "animation", id: "other", name: "Other" },
    ]);
    await library.remove("pop");
    expect(library.assetUses().map((u) => u.id)).toEqual(["other"]);
  });

  it("keeps each in one folder: a copy beside what it was made from, one of a theme that has gone in Base, and moving it is no change of it", async () => {
    const { fs, library, tick } = await setup();
    expect(library.list().animations.find((a) => a.id === "neon-raid")).toMatchObject({ folder: "neon", kind: "html" });
    const copy = await library.duplicate("neon-raid", doc("neon-raid", "Neon · Raid"));
    expect(copy).toMatchObject({ id: "neon-raid-mine", folder: "neon" });
    expect(await library.duplicate(copy.id, undefined, "cosy")).toMatchObject({ folder: "cosy" });
    expect(await library.save(doc("pop", "Pop"))).toMatchObject({ folder: "base", kind: "html" });
    const clip = { type: "video", id: "v", name: "Burst", width: 400, height: 400, asset: "burst.webm" };
    expect(await library.save(doc("clip", "Clip", { layers: [clip] }), undefined, "cosy")).toMatchObject({ folder: "cosy", kind: "video" });
    tick(60_000);
    // Whoever has it open can still save it, and a save leaves it where it is.
    const { updatedAt } = library.openedAt("pop")!;
    expect(await library.move("pop", "own-theme")).toMatchObject({ folder: "base", updatedAt });
    expect(library.inFolder("own-theme")).toEqual(["pop"]);
    await library.save(doc("pop", "Pop 2"), updatedAt, "neon");
    const again = createAnimationLibrary({
      dir: "/data/animations",
      fs,
      rules: { list: () => [] },
      isTheme: (id) => id === "own-theme",
      clock: { now: () => new Date(0) },
      logger: silentLogger,
    });
    await again.open();
    expect(
      again
        .list()
        .animations.filter((a) => !a.builtIn)
        .map((a) => [a.id, a.folder])
        .sort(),
    ).toEqual([
      ["clip", "cosy"],
      ["neon-raid-mine", "neon"],
      ["neon-raid-mine-copy", "cosy"],
      ["pop", "own-theme"],
    ]);
  });

  it("tells its listeners after every change that was written, whoever asked, and not after one that failed", async () => {
    const { library } = await setup();
    let heard = 0;
    const stop = library.subscribe(() => heard++);
    library.subscribe(() => {
      throw new Error("a listener that fails does not stop the others");
    });
    await library.save(doc("pop", "Pop"));
    await library.rename("pop", "Purple pop");
    const copy = await library.duplicate("pop");
    await library.addAll([{ document: doc("set-a", "Set A"), basedOn: null }]);
    await library.remove(copy.id);
    expect(heard).toBe(5);
    await expect(library.save({ ...doc("bad", "Bad"), durationMs: 5 })).rejects.toThrow();
    await expect(library.rename("not-there", "X")).rejects.toThrow();
    expect(heard).toBe(5);
    stop();
    await library.remove("pop");
    expect(heard).toBe(5);
  });
});
