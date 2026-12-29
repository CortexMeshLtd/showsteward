/**
 * Small changes to something large, in a file of their own (LOOK-DRAFT-SAVES): from a file saved before there was one, across
 * restarts, and with ShowSteward ended between any two things done to the disk.
 */
import { join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { silentLogger } from "../ports/index.js";
import { until } from "../ports/testing.js";
import { createMemoryFileSystem, createSettings, defineArea, type MemoryFileSystem, type Settings } from "./index.js";
import { inPieces } from "./fs.js";
import { encodeInSlices, SLICE_MS, wholeText, withoutLongLists } from "./slices.js";

const ROOT = join("/", "fake", "settings");
const MAIN = join(ROOT, "pages.json");
const PARTS = join(ROOT, "pages.parts.json");

interface Page {
  id: string;
  revision: number;
  text: string;
  draft: string | null;
}
interface Pages {
  pages: Page[];
}
const pagesArea = defineArea<Pages>({
  name: "pages",
  version: 1,
  defaults: { pages: [] },
  parse(data) {
    const { pages } = data as Pages;
    if (!Array.isArray(pages) || pages.some((p) => typeof p.text !== "string" || (p.draft !== null && typeof p.draft !== "string")))
      throw new Error("bad pages");
    return { pages };
  },
  parts: {
    parse(part) {
      const { revision, draft } = part as Page;
      if (!Number.isInteger(revision) || (draft !== null && typeof draft !== "string")) throw new Error("bad draft");
      return { revision, draft };
    },
    put(value, id, part) {
      const p = part as Pick<Page, "revision" | "draft">;
      return { pages: value.pages.map((one) => (one.id === id && one.revision < p.revision ? { ...one, ...p } : one)) };
    },
  },
});

const page = (id: string, revision = 1, draft: string | null = null): Page => ({ id, revision, text: `text of ${id}`, draft });
/** As a ShowSteward before the parts file wrote it. */
const OLD = JSON.stringify({ schemaVersion: 1, data: { pages: [page("a", 4, "typed before the update"), page("b")] } }, null, 2);

async function open(fs: MemoryFileSystem, clock = { ms: Date.UTC(2026, 11, 27, 10) }): Promise<Settings> {
  const settings = createSettings({ root: ROOT, clock: { now: () => new Date(clock.ms) }, logger: silentLogger, areas: [pagesArea], fs });
  await settings.open();
  return settings;
}
const drafts = (settings: Settings): (string | null)[] => settings.get(pagesArea).pages.map((p) => p.draft);
const type = (settings: Settings, id: string, draft: string | null): Promise<void> => {
  const { revision } = settings.get(pagesArea).pages.find((p) => p.id === id)!;
  return settings.setPart(pagesArea, id, { revision: revision + 1, draft });
};
const backups = (fs: MemoryFileSystem): string[] => [...fs.files.keys()].filter((p) => p.startsWith(join(ROOT, "backups")));

describe("parts of a large area", () => {
  it("keeps drafts from the old file, then writes only the parts", async () => {
    const fs = createMemoryFileSystem({ [MAIN]: OLD });
    const settings = await open(fs);
    expect(drafts(settings)).toEqual(["typed before the update", null]);
    // Reading it changes nothing on the disk.
    expect(fs.files.get(MAIN)).toBe(OLD);

    await type(settings, "b", "first");
    const whole = fs.files.get(MAIN)!;
    expect(JSON.parse(whole)).toMatchObject({ schemaVersion: 1, data: { pages: [{ draft: "typed before the update" }, { draft: "first" }] } });
    expect(fs.files.has(PARTS)).toBe(false);

    await type(settings, "b", "second");
    await type(settings, "a", null);
    expect(fs.files.get(MAIN)).toBe(whole);
    expect(fs.files.get(PARTS)!.length).toBeLessThan(200);

    const again = await open(fs);
    expect(again.get(pagesArea)).toEqual({ pages: [page("a", 5, null), page("b", 3, "second")] });
    expect(again.status(pagesArea)).toEqual({ state: "loaded" });
    // One more part goes with those read back.
    await type(again, "a", "third");
    expect(drafts(await open(fs))).toEqual(["third", "second"]);
    expect(fs.files.get(MAIN)).toBe(whole);
  });

  it("is one whole state wherever it is cut off, and never an older one than was answered", async () => {
    const fs = createMemoryFileSystem({ [MAIN]: OLD });
    /** The disk after each thing done to it, and the oldest state that may be found there. */
    const disks: { files: Map<string, string>; after: number }[] = [];
    let answered = 0;
    const states: string[] = [];
    const seen = (): void => void disks.push({ files: new Map(fs.files), after: answered });
    for (const op of ["writeAtomic", "rename", "remove"] as const) {
      const real = fs[op].bind(fs) as (...args: unknown[]) => Promise<void>;
      fs[op] = async (...args: unknown[]) => {
        await real(...args);
        seen();
      };
    }
    const clock = { ms: Date.UTC(2026, 11, 27, 10) };
    const settings = await open(fs, clock);
    states.push(JSON.stringify(settings.get(pagesArea)));
    const step = async (how: () => Promise<void>): Promise<void> => {
      const saved = how();
      states.push(JSON.stringify(settings.get(pagesArea)));
      const now = states.length - 1;
      await saved;
      answered = now;
      seen();
    };
    await step(() => type(settings, "b", "one"));
    await step(() => type(settings, "b", "two"));
    await step(() => settings.update(pagesArea, (s) => ({ pages: s.pages.map((p) => ({ ...p, text: "saved", revision: p.revision + 1 })) })));
    await step(() => type(settings, "a", "three"));
    // The hour's backup, with typing alone.
    clock.ms += 2 * 60 * 60_000;
    await step(() => type(settings, "a", "four"));
    // Not waited for: typed while a whole save is under way, twice, with another change in between.
    const loose = [settings.update(pagesArea, (s) => ({ pages: [...s.pages, page("c")] }))];
    states.push(JSON.stringify(settings.get(pagesArea)));
    loose.push(type(settings, "c", "five"));
    states.push(JSON.stringify(settings.get(pagesArea)));
    loose.push(settings.update(pagesArea, (s) => ({ pages: s.pages.map((p) => ({ ...p, text: "again", revision: p.revision + 1 })) })));
    states.push(JSON.stringify(settings.get(pagesArea)));
    await step(() => type(settings, "c", "six"));
    await Promise.all(loose);

    expect(disks.length).toBeGreaterThan(10);
    for (const [i, { files, after }] of disks.entries()) {
      const found = JSON.stringify((await open(createMemoryFileSystem(Object.fromEntries(files)))).get(pagesArea));
      expect(states.indexOf(found), `cut off after ${i + 1} things: ${found}`).toBeGreaterThanOrEqual(after);
    }
    expect(JSON.stringify((await open(fs)).get(pagesArea))).toBe(states.at(-1));
  });

  it("goes back to writing parts once a whole save is done, however many came meanwhile", async () => {
    const fs = createMemoryFileSystem({ [MAIN]: OLD });
    const settings = await open(fs);
    await Promise.all([type(settings, "a", "1"), type(settings, "a", "2"), type(settings, "b", "3")]);
    const whole = fs.files.get(MAIN);
    await type(settings, "b", "4");
    expect(fs.files.get(MAIN)).toBe(whole);
    expect(drafts(await open(fs))).toEqual(["2", "4"]);
  });

  it("has the parts in every backup, and none are left from before a restore", async () => {
    const fs = createMemoryFileSystem({ [MAIN]: OLD });
    const clock = { ms: Date.UTC(2026, 11, 27, 10) };
    const settings = await open(fs, clock);
    await type(settings, "b", "one");
    await type(settings, "b", "two");
    const [byHand] = await settings.backupNow();
    expect((await settings.readBackup(byHand!)).value).toMatchObject({ pages: [{}, { draft: "two" }] });
    expect(settings.documents()[0]!.document.data).toEqual(settings.get(pagesArea));

    // An hour on, the backup of itself has what was saved last, also when only drafts are typed.
    clock.ms += 61 * 60_000;
    const before = backups(fs).length;
    await type(settings, "b", "three");
    const rolling = (await settings.listBackups())[0]!;
    expect(backups(fs)).toHaveLength(before + 1);
    expect(rolling.reason).toBe("rolling");
    expect((await settings.readBackup(rolling.name)).value).toMatchObject({ pages: [{}, { draft: "two" }] });

    clock.ms += 1000;
    const { backups: undo } = await settings.restoreBackups([byHand!]);
    expect(drafts(settings)[1]).toBe("two");
    expect(fs.files.has(PARTS)).toBe(false);
    expect(drafts(await open(fs))[1]).toBe("two");
    clock.ms += 1000;
    await settings.restoreBackups(undo);
    expect(drafts(await open(fs))[1]).toBe("three");
  });

  it("puts the parts into the newest backup when the whole file is damaged", async () => {
    const fs = createMemoryFileSystem({ [MAIN]: OLD });
    const settings = await open(fs);
    await type(settings, "b", "one");
    await settings.backupNow();
    await type(settings, "b", "two");
    fs.files.set(MAIN, fs.files.get(MAIN)!.slice(0, 40));
    const again = await open(fs);
    expect(again.status(pagesArea).state).toBe("restored");
    expect(drafts(again)).toEqual(["typed before the update", "two"]);
    expect(drafts(await open(fs))).toEqual(["typed before the update", "two"]);
  });

  it.each([
    ["cut short", (text: string) => text.slice(0, 30)],
    ["that can't be used", (text: string) => text.replace('"two"', "7")],
  ])("uses the whole file without a parts file %s, and keeps that one aside", async (_, spoil) => {
    const fs = createMemoryFileSystem({ [MAIN]: OLD });
    const settings = await open(fs);
    await type(settings, "b", "one");
    await type(settings, "b", "two");
    const spoilt = spoil(fs.files.get(PARTS)!);
    fs.files.set(PARTS, spoilt);
    const again = await open(fs);
    expect(again.status(pagesArea)).toEqual({ state: "loaded" });
    expect(drafts(again)).toEqual(["typed before the update", "one"]);
    const aside = [...fs.files].filter(([name]) => name.includes("corrupt"));
    expect(aside.map(([, text]) => text)).toEqual([spoilt]);
  });

  it("saves over neither file while the parts can't be read", async () => {
    const fs = createMemoryFileSystem({ [MAIN]: OLD });
    const first = await open(fs);
    await type(first, "b", "one");
    await type(first, "b", "two");
    const files = new Map(fs.files);
    const real = fs.readText.bind(fs);
    let locked = true;
    fs.readText = (path) => (locked && path === PARTS ? Promise.reject(Object.assign(new Error("busy"), { code: "EBUSY" })) : real(path));
    let again: (() => void) | null = null;
    const settings = createSettings({
      root: ROOT,
      clock: { now: () => new Date(0) },
      logger: silentLogger,
      areas: [pagesArea],
      fs,
      schedule: (run) => ((again = run), () => undefined),
    });
    await settings.open();
    expect(settings.status(pagesArea).state).toBe("unreadable");
    await expect(settings.set(pagesArea, { pages: [] })).rejects.toMatchObject({ code: "unreadable" });
    expect(new Map(fs.files)).toEqual(files);
    locked = false;
    again!();
    await until(() => expect(settings.status(pagesArea).state).toBe("loaded"));
    expect(drafts(settings)).toEqual(["typed before the update", "two"]);
  });

  it("tries again after a part that couldn't be saved, and refuses one that isn't right", async () => {
    const fs = createMemoryFileSystem({ [MAIN]: OLD });
    const settings = await open(fs);
    await type(settings, "b", "one");
    const real = fs.writeAtomic.bind(fs);
    fs.writeAtomic = () => Promise.reject(new Error("disk full"));
    await expect(type(settings, "b", "two")).rejects.toMatchObject({ code: "write-failed" });
    expect(settings.unsavedAreas()).toEqual(["pages"]);
    fs.writeAtomic = real;
    await settings.flush();
    expect(settings.unsavedAreas()).toEqual([]);
    expect(drafts(await open(fs))[1]).toBe("two");
    await expect(settings.setPart(pagesArea, "b", { revision: 9, draft: 7 })).rejects.toMatchObject({ code: "invalid-value" });
    expect(drafts(settings)[1]).toBe("two");
  });
});

describe("a very long list, a slice at a time", () => {
  const people = Array.from({ length: 3000 }, (_, i) => ({ id: `p${i}`, note: i % 7 ? undefined : 'say "hi" \u{1F44B}', roles: [i] }));
  const value = {
    on: true,
    gone: undefined,
    channels: [
      { channel: "1", people },
      { channel: "2", people: [], left: null },
    ],
    few: [undefined, 1],
  };

  it("reads back as the same, and gives everything else its turn", async () => {
    let turns = 0;
    // Each of these takes longer than a slice may, on a clock only this moves.
    vi.useFakeTimers({ toFake: ["performance"] });
    onTestFinished(() => void vi.useRealTimers());
    const slow = { toJSON: (): string => (vi.advanceTimersByTime(SLICE_MS + 1), "slow") };
    const text = await encodeInSlices(3, { ...value, slow: Array.from({ length: 60 }, () => ({ slow })) }, () => (turns++, Promise.resolve()));
    expect(JSON.parse(text.join(""))).toEqual({
      schemaVersion: 3,
      data: { ...(JSON.parse(JSON.stringify(value)) as object), slow: Array(60).fill({ slow: "slow" }) },
    });
    expect(turns).toBeGreaterThanOrEqual(60);
  });

  it("checks all but the long lists", () => {
    expect(withoutLongLists(value)).toEqual({
      ...value,
      channels: [
        { channel: "1", people: [] },
        { channel: "2", people: [], left: null },
      ],
    });
  });

  it("is never cut inside a character on its way to the disk", () => {
    const text = "a\u{1F44B}b\u{1F44B}\u{1F44B}";
    for (const most of [2, 3, 4, 5]) {
      const pieces = [...inPieces(text, most)];
      expect(pieces.join("")).toBe(text);
      expect(Buffer.concat(pieces.map((p) => Buffer.from(p))).toString()).toBe(text);
    }
    expect([...inPieces(["", "ab", "c"], 1)]).toEqual(["a", "b", "c"]);
    expect(wholeText(["ab", "c"])).toBe("abc");
  });

  it("is saved and read back by setLarge, with the last value when more come meanwhile, and refused when the rest is wrong", async () => {
    const area = defineArea<{ name: string; people: { id: string }[] }>({
      name: "people",
      version: 1,
      defaults: { name: "", people: [] },
      parse(data) {
        const d = data as { name: string; people: { id: string }[] };
        if (typeof d.name !== "string" || !Array.isArray(d.people)) throw new Error("bad people");
        return d;
      },
    });
    const fs = createMemoryFileSystem();
    const make = async (): Promise<Settings> => {
      const settings = createSettings({ root: ROOT, clock: { now: () => new Date(0) }, logger: silentLogger, areas: [area], fs });
      await settings.open();
      return settings;
    };
    const settings = await make();
    const heard: string[] = [];
    settings.subscribe(area, (v) => heard.push(v.name));
    const of = (name: string) => ({ name, people: people.map(({ id }) => ({ id })) });
    await Promise.all([settings.setLarge(area, of("one")), settings.setLarge(area, of("two")), settings.setLarge(area, of("three"))]);
    expect(heard).toEqual(["one", "two", "three"]);
    expect((await make()).get(area)).toEqual(of("three"));
    await expect(settings.setLarge(area, { name: 7 as never, people: [] })).rejects.toMatchObject({ code: "invalid-value" });
    expect(settings.get(area).name).toBe("three");
    // A copy by hand is of the same.
    const [backup] = await settings.backupNow();
    expect((await settings.readBackup(backup!)).value).toEqual(of("three"));
  });
});
