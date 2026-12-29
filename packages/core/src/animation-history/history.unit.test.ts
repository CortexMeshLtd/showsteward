/** Earlier versions and drafts of an animation, over a real library on an in-memory disk. */
import { parseAnimationDocument, type AnimationDocument } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createAnimationLibrary } from "../animations/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem } from "../settings/index.js";
import { createAnimationHistory } from "./history.js";

function doc(text: string): AnimationDocument {
  const parsed = parseAnimationDocument({
    format: "showsteward-animation",
    version: 3,
    kind: "html",
    id: "my-burst",
    name: "My burst",
    stage: { width: 1920, height: 1080 },
    durationMs: 4000,
    html: `<p>${text}</p>`,
    css: "",
  });
  if (!parsed.ok) throw new Error("The test's animation isn't right");
  return parsed.value;
}

async function setup() {
  let now = 1_000;
  const fs = createMemoryFileSystem();
  const library = createAnimationLibrary({ dir: "/data/animations", fs, rules: { list: () => [] }, clock: { now: () => new Date(now) }, logger: silentLogger });
  await library.open();
  /** Files another program has open for now, by a part of their name. */
  const held = new Set<string>();
  const disk = {
    ...fs,
    readText: (path: string) =>
      [...held].some((name) => path.includes(name)) ? Promise.reject(Object.assign(new Error("EBUSY"), { code: "EBUSY" })) : fs.readText(path),
  };
  const history = createAnimationHistory({ dir: "/data/animation-history", fs: disk, library, logger: silentLogger });
  history.start();
  const save = async (text: string): Promise<void> => {
    now += 1_000;
    await library.save(doc(text));
  };
  return { fs, disk, held, library, history, save };
}

describe("what an animation's editor keeps", () => {
  it("puts the version before aside at each save, newest first, but not for a new name", async () => {
    const { library, history, save } = await setup();
    await save("one");
    expect((await history.get("my-burst")).versions).toEqual([]);
    await save("two");
    await save("three");
    await library.rename("my-burst", "Another name");
    const { versions } = await history.get("my-burst");
    expect(versions).toEqual([
      { number: 2, at: 3_000 },
      { number: 1, at: 2_000 },
    ]);
    expect(await history.version("my-burst", 1)).toMatchObject({ html: "<p>one</p>" });
  });

  it("keeps a draft made from the newest when only its name or folder changes, and not when something newer was saved", async () => {
    const { library, history, save } = await setup();
    await save("one");
    const draft = { html: "<i>mine", css: "", document: doc("one"), madeFrom: 2_000 };
    await history.keepDraft("my-burst", draft);
    await save("one"); // The same again, at another time: nothing in it is another.
    await library.rename("my-burst", "Another name");
    const now = library.openedAt("my-burst")!.updatedAt;
    expect(now).toBeGreaterThan(3_000);
    expect((await history.get("my-burst")).draft).toMatchObject({ html: "<i>mine", madeFrom: now });
    await save("two");
    expect((await history.get("my-burst")).draft).toMatchObject({ html: "<i>mine", madeFrom: now });
  });

  it("writes nothing over what it can't read for now, and says so instead of showing an empty list", async () => {
    const { fs, held, history, save } = await setup();
    for (const text of ["one", "two", "three", "four"]) await save(text);
    await history.keepDraft("my-burst", { html: "<i>mine", css: "", document: doc("four"), madeFrom: 5_000 });
    const before = [...fs.files].filter(([path]) => path.includes("animation-history"));
    held.add("animation-history");
    await expect(history.get("my-burst")).rejects.toThrow("Another program may have the file open");
    await expect(history.version("my-burst", 1)).rejects.toThrow("Another program may have the file open");
    await save("five");
    held.clear();
    expect((await history.get("my-burst")).versions.map((v) => v.number)).toEqual([3, 2, 1]);
    expect([...fs.files].filter(([path]) => path.includes("animation-history"))).toEqual(before);
    await save("six");
    expect((await history.get("my-burst")).versions.map((v) => v.number)).toEqual([4, 3, 2, 1]);
  });

  it("doesn't know what is in use until every draft and version has been read, however often it takes", async () => {
    const { disk, held, library, history, save } = await setup();
    const picture = `${"1".repeat(32)}.png`;
    await save(`<img src="${picture}">`);
    await save("two");
    held.add("animation-history");
    const again = createAnimationHistory({ dir: "/data/animation-history", fs: disk, library, logger: silentLogger });
    const stop = again.start();
    await expect(again.get("my-burst")).rejects.toThrow();
    expect(() => again.assetUses()).toThrow("still being read");
    held.clear();
    // Asked once more, it reads them again.
    expect(() => again.assetUses()).toThrow("still being read");
    await again.get("my-burst");
    expect(again.assetUses().map((u) => u.asset)).toEqual([picture]);
    await stop();
    await history.get("my-burst");
  });

  it("keeps the last twenty", async () => {
    const { history, save } = await setup();
    for (let n = 0; n < 23; n++) await save(`text ${n}`);
    const { versions } = await history.get("my-burst");
    expect(versions).toHaveLength(20);
    expect(versions[0]?.number).toBe(22);
  });

  it("keeps a draft with its mistakes, and forgets it all when the animation goes", async () => {
    const { library, history, save } = await setup();
    await save("one");
    await save("two");
    const draft = { html: "<div>half a ta", css: ".x {", document: doc("two"), madeFrom: 3_000 };
    await history.keepDraft("my-burst", draft);
    expect((await history.get("my-burst")).draft).toMatchObject({ html: "<div>half a ta", css: ".x {" });
    await library.remove("my-burst");
    expect(await history.get("my-burst")).toEqual({ draft: null, versions: [] });
    await expect(history.keepDraft("my-burst", draft)).rejects.toThrow("deleted");
  });

  it("says which files a draft and the earlier versions have, also after a restart, until the animation goes", async () => {
    const { fs, library, history, save } = await setup();
    const file = (n: number): string => `${String(n).repeat(32)}.png`;
    const picture = (n: number): string => `<img src="${file(n)}">`;
    const uses = (h = history) => h.assetUses().map((u) => [u.asset, u.id, u.name]);
    await save(picture(1));
    await save(picture(2));
    await history.keepDraft("my-burst", { html: `${picture(3)}<div`, css: "", document: doc("two"), madeFrom: 3_000 });
    const both = [
      [file(3), "my-burst", "unsaved changes to My burst"],
      [file(1), "my-burst", "an earlier version of My burst"],
    ];
    expect(uses()).toEqual(both);

    const again = createAnimationHistory({ dir: "/data/animation-history", fs, library, logger: silentLogger });
    again.start();
    // Until it has been read nobody can say, so the media library keeps every file.
    expect(() => again.assetUses()).toThrow("still being read");
    await again.get("my-burst");
    expect(uses(again)).toEqual(both);

    await history.keepDraft("my-burst", null);
    expect(uses()).toEqual(both.slice(1));
    await library.remove("my-burst");
    expect(uses()).toEqual([]);
  });
});
