/** What goes with a theme's file: its own animations, never read when they couldn't go in anyway. */
import { describe, expect, it, vi } from "vitest";
import type { CollectedContents } from "../animation-packages/index.js";
import { silentLogger } from "../ports/index.js";
import { createThemeFolders, type ThemeFoldersDeps } from "./folders.js";

const MB = 1024 * 1024;

describe("a theme's animations leaving with it", () => {
  it("are refused by what their videos weigh together, before any of them is read", async () => {
    const ids = Array.from({ length: 40 }, (_, i) => `clip-${i}`);
    const collect = vi.fn((animations: readonly string[]) =>
      Promise.resolve({
        documents: animations.map((name) => ({ name, bytes: 2, text: "{}" })),
        // A file that isn't there: reading one fails.
        media: animations.map((id) => ({ item: { name: `${id}.webm`, sha256: id.padEnd(64, "0"), bytes: 200 * MB }, file: "E:/not/there", crc: 0 })),
        fonts: [],
      } as unknown as CollectedContents),
    );
    const folders = createThemeFolders({
      library: { inFolder: () => ids, openedAt: () => ({ document: { name: "Clip" } }) } as unknown as ThemeFoldersDeps["library"],
      packages: { collect, addContents: () => Promise.reject(new Error("Not asked")) },
      picks: () => ({}),
      steps: () => [],
      remove: () => Promise.resolve(),
      logger: silentLogger,
    });
    await expect(folders.leaving("mine", 500 * MB)).rejects.toThrow(/^Its animations are 8000 MB, and the file can be up to 500 MB\./);
    expect(collect.mock.calls.flatMap(([of]) => of).sort()).toEqual([...ids].sort());
  });
});
