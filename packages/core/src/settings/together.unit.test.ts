import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { areaChange, createMemoryFileSystem, createSettings, defineArea, setTogether } from "./index.js";

const list = (name: string) => defineArea<{ items: string[] }>({ name, version: 1, defaults: { items: [] }, parse: (data) => data as { items: string[] } });
const [one, two] = [list("one"), list("two")];
const add = (item: string) => (now: { items: string[] }) => ({ items: [...now.items, item] });

describe("areas changed together", () => {
  it("changes each at once, and puts every one back when any can't be written, but nothing changed since", async () => {
    const memory = createMemoryFileSystem();
    let full = "";
    const settings = createSettings({
      root: "/s",
      clock: { now: () => new Date(0) },
      logger: silentLogger,
      areas: [one, two],
      fs: {
        ...memory,
        writeAtomic: (path, text) => (full && path.includes(full) ? Promise.reject(new Error("the disk is full")) : memory.writeAtomic(path, text)),
      },
    });
    await settings.open();
    const now = () => [settings.get(one).items, settings.get(two).items];
    const both = (item: string) => setTogether(settings, [areaChange(one, add(item)), areaChange(two, add(item))]);

    const saving = both("a");
    // Nothing has been waited for, so nobody can have come between.
    expect(now()).toEqual([["a"], ["a"]]);
    await saving;

    for (const name of ["one", "two"]) {
      full = `${name}.json`;
      await expect(both("b"), name).rejects.toThrow();
      expect(now(), name).toEqual([["a"], ["a"]]);
    }

    full = "two.json";
    const failing = both("c");
    const since = settings.update(one, add("d"));
    await expect(failing).rejects.toThrow();
    await since;
    expect(now()).toEqual([["a", "c", "d"], ["a"]]);
  });
});
