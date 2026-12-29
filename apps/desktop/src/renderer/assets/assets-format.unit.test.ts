import { describe, expect, it } from "vitest";
import type { Asset, AssetUse } from "@showsteward/protocol";
import {
  cancellable,
  filterAssets,
  importChip,
  importLine,
  metaLine,
  timeLeftWords,
  usedWords,
  assetUseHref,
  workingWords,
  type ImportRow,
} from "./assets-format.js";

const asset = (over: Partial<Asset>): Asset => ({
  id: "a.png",
  name: "channel-logo.png",
  origin: "mine",
  kind: "image",
  format: "png",
  mime: "image/png",
  bytes: 212 * 1024,
  width: 800,
  height: 800,
  durationMs: null,
  alpha: true,
  streamSafety: "unchecked",
  addedAt: 1,
  credits: null,
  useCount: 0,
  ...over,
});

describe("the media library's words (S-A03, S-A04)", () => {
  it("describes a file as the mock-up does, and finds it by tab, origin and name", () => {
    expect(metaLine(asset({}))).toBe("Mine · PNG · 800 × 800 · 212 KB");
    expect(
      metaLine(
        asset({ origin: "built-in", kind: "video", format: "webm", mime: "video/webm", bytes: 1.1 * 1024 * 1024, width: 960, height: 540, durationMs: 2400 }),
      ),
    ).toBe("Built-in · WebM, see-through · 960 × 540 · 1.1 MB");
    expect(
      metaLine(asset({ kind: "sound", format: "wav", mime: "audio/wav", bytes: 370 * 1024, width: null, height: null, durationMs: 2100, alpha: null })),
    ).toBe("Mine · WAV · 2.1 s · 370 KB");

    const files = [asset({ id: "1" }), asset({ id: "2", name: "Gold star", origin: "built-in" }), asset({ id: "3", kind: "sound", name: "airhorn.wav" })];
    expect(filterAssets(files, "img", "all", "").map((a) => a.id)).toEqual(["1", "2"]);
    expect(filterAssets(files, "img", "built-in", "").map((a) => a.id)).toEqual(["2"]);
    expect(filterAssets(files, "img", "all", " GOLD ").map((a) => a.id)).toEqual(["2"]);
    expect(filterAssets(files, "fnt", "all", "")).toEqual([]);
    expect(filterAssets(files, "all", "all", "").map((a) => a.id)).toEqual(["1", "2", "3"]);
  });

  it("says where a file is used, from its uses when known and its count otherwise", () => {
    const uses: AssetUse[] = [
      { where: "animation", id: "a", name: "A" },
      { where: "animation", id: "b", name: "B" },
      { where: "alert", id: "alert-cheer", name: "Cheer alert" },
    ];
    expect(usedWords(0)).toBe("Not used");
    expect(usedWords(3, uses)).toBe("Used in 2 animations and 1 alert");
    expect(usedWords(1, uses.slice(0, 1))).toBe("Used in 1 animation");
    expect(usedWords(4)).toBe("Used in 4 places");
    const logo: AssetUse = { where: "overlay", id: "w-logo", name: "Image: Channel logo" };
    expect(usedWords(1, [logo])).toBe("Used in 1 overlay widget");
    expect(assetUseHref(logo)).toBe("#overlay-layout/-/w-logo");
    expect(assetUseHref({ where: "timer", id: "t1", name: "Socials" })).toBe("#automation/rule/t1");
  });

  it("tells each file's story in the importer in the mock-up's words, and counts what is still working", () => {
    const job = (over: Partial<ImportRow>): ImportRow => ({
      id: "job-0001",
      fileName: "x.png",
      bytes: 10,
      kind: null,
      state: "waiting",
      heldWhileLive: false,
      progress: null,
      secondsLeft: null,
      message: "Next in line.",
      conversion: null,
      result: null,
      createdAt: 1,
      finishedAt: null,
      ...over,
    });
    const added = asset({});
    const converting = job({
      state: "converting",
      progress: 0.62,
      secondsLeft: 41,
      message: "This video is 4K. It will be scaled to 1080p to keep OBS smooth.",
    });
    const rows: ImportRow[] = [
      job({}),
      job({ state: "checking", message: "Checking the file." }),
      converting,
      job({ state: "added", message: "No changes needed.", result: { added: true, asset: added, duplicate: false, warnings: [] } }),
      job({
        state: "added",
        message: "This file is already in your media library, so it is kept once.",
        result: { added: true, asset: added, duplicate: true, warnings: [] },
      }),
      job({ state: "not-added", message: "Not a picture.", result: { added: false, reason: "Not a picture." } }),
      job({ state: "cancelled", message: "Cancelled. Nothing was added." }),
    ];
    expect(importLine(converting)).toBe("This video is 4K. It will be scaled to 1080p to keep OBS smooth. About 40 seconds left.");
    expect(importLine({ ...converting, secondsLeft: null })).toBe("This video is 4K. It will be scaled to 1080p to keep OBS smooth.");
    expect(rows.map((r) => importChip(r).text)).toEqual(["Waiting", "Checking", "Converting · 62%", "Added", "Already added", "Not added", "Cancelled"]);
    expect(rows.map(cancellable)).toEqual([true, true, true, false, false, false, false]);
    expect([5, 41, 75, 200, 7200].map(timeLeftWords)).toEqual([
      "A few seconds left.",
      "About 40 seconds left.",
      "About a minute left.",
      "About 3 minutes left.",
      "About 2 hours left.",
    ]);
    expect(workingWords(rows)).toBe("3 of 7 still working");
    expect(workingWords(rows.slice(3))).toBeNull();
  });
});
