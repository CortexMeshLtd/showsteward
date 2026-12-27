import { describe, expect, it } from "vitest";
import { backupFileName, estimateBytes, formatBytes, parseBackupFileName, parseManifest, type BackupSource } from "./format.js";

const manifest = { installId: "i-1", appVersion: "2.0.0", madeAt: "2026-12-22T23:14:00.000Z", channel: "comedymonkey", counts: { settings: 3 } };

describe("backup file names", () => {
  it("names a backup by channel and local time, and reads the name back", () => {
    const at = new Date(2026, 11, 22, 23, 14, 59);
    expect(backupFileName("comedymonkey", at)).toBe("ShowSteward backup comedymonkey 2026-12-22 23-14.showsteward-backup");
    expect(backupFileName("", new Date(2026, 0, 2, 4, 5))).toBe("ShowSteward backup 2026-01-02 04-05.showsteward-backup");
    expect(parseBackupFileName("ShowSteward backup comedymonkey 2026-12-22 23-14.showsteward-backup")).toEqual({
      channel: "comedymonkey",
      at: new Date(2026, 11, 22, 23, 14),
    });
    expect(parseBackupFileName("ShowSteward backup 2026-01-02 04-05.showsteward-backup")).toEqual({ channel: "", at: new Date(2026, 0, 2, 4, 5) });
    // A second one in the same minute.
    expect(parseBackupFileName("ShowSteward backup comedymonkey 2026-12-22 23-14 (2).showsteward-backup")?.channel).toBe("comedymonkey");
  });

  it("keeps the name safe on Windows whatever the channel holds, and refuses names that aren't backups", () => {
    for (const channel of ['a<b>c:"d/e\\f|g?h*i', "..", "CON. ", "名前", "x".repeat(80), "two words"]) {
      const name = backupFileName(channel, new Date(2026, 11, 22, 23, 14));
      expect(name).not.toMatch(/[<>:"/\\|?*]/);
      expect(name.startsWith("ShowSteward backup ")).toBe(true);
      expect(name.length).toBeLessThan(90);
      expect(parseBackupFileName(name)).not.toBeNull();
    }
    expect(backupFileName("a<b>c", new Date(2026, 11, 22, 23, 14))).toBe("ShowSteward backup abc 2026-12-22 23-14.showsteward-backup");
    expect(backupFileName("..", new Date(2026, 11, 22, 23, 14))).toBe("ShowSteward backup 2026-12-22 23-14.showsteward-backup");
    for (const name of [
      "ShowSteward backup 2026-02-30 04-00.showsteward-backup",
      "ShowSteward backup 2026-12-22 24-00.showsteward-backup",
      "ShowSteward backup 2026-12-22 23-14.showsteward-backup.partial",
      "ShowSteward backup 2026-12-22 23-14.zip",
      "notes.txt",
      "ShowSteward backup ../x 2026-12-22 23-14.showsteward-backup",
    ])
      expect(parseBackupFileName(name)).toBeNull();
  });
});

describe("the backup's size and manifest", () => {
  it("estimates settings at about a fifth and files whole, erring large", () => {
    const source: BackupSource = {
      manifest,
      texts: [{ entry: "settings/alerts.json", text: "x".repeat(100_000) }],
      files: [{ entry: "files/a", path: "a", bytes: 50_000_000, compress: false }],
    };
    const estimate = estimateBytes(source);
    expect(estimate).toBeGreaterThan(50_000_000 + 20_000);
    expect(estimate).toBeLessThan(50_000_000 + 20_000 + 10_000);
    expect(formatBytes(640_000_000)).toBe("640 MB");
    expect(formatBytes(1_234_000_000)).toBe("1.2 GB");
    expect(formatBytes(512)).toBe("512 bytes");
  });

  it("reads a manifest, and refuses one that isn't a backup's, a newer one and a damaged one", () => {
    const good = { ...manifest, format: "showsteward-backup", formatVersion: 1, id: "f-1" };
    expect(parseManifest(JSON.stringify(good))).toEqual(good);
    const problem = (m: unknown): string => {
      try {
        parseManifest(typeof m === "string" ? m : JSON.stringify(m));
        return "ok";
      } catch (err) {
        return `${(err as { problem: string }).problem}: ${(err as Error).message}`;
      }
    };
    expect(problem({ ...good, format: "something-else" })).toBe("not-backup: This file isn't a ShowSteward backup.");
    expect(problem({ ...good, formatVersion: 2, appVersion: "2.3" })).toBe("too-new: Update ShowSteward first: this backup was made by 2.3.");
    expect(problem({ ...good, formatVersion: 2, appVersion: "<script>" })).toBe("too-new: Update ShowSteward first: this backup was made by a newer version.");
    expect(problem("{ cut sho")).toMatch(/^damaged/);
    expect(problem({ ...good, counts: { settings: "lots" } })).toMatch(/^damaged/);
    expect(problem({ ...good, madeAt: "yesterday" })).toMatch(/^damaged/);
  });
});
