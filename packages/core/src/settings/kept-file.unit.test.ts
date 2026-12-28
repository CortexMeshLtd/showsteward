/** A file kept beside the settings areas: never written over while it can't be read, and a failed save is tried again. */
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createKeptFile, createMemoryFileSystem, READ_RETRY_MS, SAVE_RETRY_MS } from "./index.js";

function setup(text: string | null) {
  const fs = createMemoryFileSystem(text === null ? {} : { "/data/list.json": text });
  const trouble = { read: false, write: false, rename: false };
  const locked = (): Promise<never> => Promise.reject(Object.assign(new Error("EBUSY"), { code: "EBUSY" }));
  const timers: { run: () => void; ms: number }[] = [];
  let list: string[] = [];
  const kept = createKeptFile({
    file: "/data/list.json",
    fs: {
      readText: (p) => (trouble.read ? locked() : fs.readText(p)),
      writeAtomic: (p, t) => (trouble.write ? locked() : fs.writeAtomic(p, t)),
      rename: (a, b) => (trouble.rename ? locked() : fs.rename(a, b)),
    },
    logger: silentLogger,
    what: "the list",
    saveAfterMs: 1,
    read: (t) => (list = [...list, ...(JSON.parse(t) as string[])]),
    text: () => JSON.stringify(list),
    setTimer: (run, ms) => {
      const timer = { run, ms };
      timers.push(timer);
      return () => void timers.splice(timers.indexOf(timer), 1);
    },
  });
  const on = (name: string): string | undefined => [...fs.files.entries()].find(([p]) => p.endsWith(name))?.[1];
  return {
    kept,
    trouble,
    disk: () => on("list.json"),
    aside: () => on("list.json.unreadable"),
    add: (item: string) => {
      list = [item, ...list];
      kept.changed();
    },
    /** Runs only the timers that were set, and gives back their waits. */
    retry: async () => {
      const due = timers.splice(0);
      for (const timer of due) timer.run();
      await new Promise((resolve) => setImmediate(resolve));
      return due.map((timer) => timer.ms);
    },
  };
}

describe("a kept file", () => {
  it("leaves a file it could not read alone, whatever is saved meanwhile, and adds to it once it can be read", async () => {
    const t = setup('["old"]');
    t.trouble.read = true;
    await t.kept.load();
    expect(t.kept.problem()).toContain("could not be read");
    t.add("new");
    await t.kept.save();
    expect(t.disk()).toBe('["old"]');
    t.trouble.read = false;
    expect(await t.retry()).toEqual([READ_RETRY_MS[1]]); // it had failed twice
    expect(t.disk()).toBe('["new","old"]');
    expect(t.kept.problem()).toBeNull();
  });

  it("moves a damaged file aside before starting a new one, and writes nothing while it can't be moved", async () => {
    const t = setup("{not json");
    t.trouble.rename = true;
    await t.kept.load();
    t.add("new");
    await t.kept.save();
    expect(t.disk()).toBe("{not json");
    t.trouble.rename = false;
    await t.retry();
    expect([t.aside(), t.disk()]).toEqual(["{not json", '["new"]']);
  });

  it("tries a save that failed again, on its own and when stopping", async () => {
    const t = setup(null);
    await t.kept.load();
    t.trouble.write = true;
    t.add("a");
    await t.kept.save();
    expect([t.disk(), t.kept.problem()]).toEqual([undefined, "the list could not be saved, and ShowSteward keeps trying"]);
    t.trouble.write = false;
    expect(await t.retry()).toEqual([SAVE_RETRY_MS[0]]);
    expect([t.disk(), t.kept.problem()]).toEqual(['["a"]', null]);

    t.trouble.write = true;
    t.add("b");
    await t.kept.save();
    expect(t.disk()).toBe('["a"]');
    t.trouble.write = false;
    await t.kept.stop();
    expect([t.disk(), t.kept.problem()]).toEqual(['["b","a"]', null]);
  });
});
