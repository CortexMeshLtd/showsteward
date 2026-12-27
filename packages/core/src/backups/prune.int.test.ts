import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { BackupMade } from "@showsteward/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { choosePrunes, pruneOwn, sha256File } from "./prune.js";

let dir: string | null = null;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = null;
});
const temp = async (): Promise<string> => (dir = await mkdtemp(path.join(tmpdir(), "ss-prune-")));
const sha = (s: string): string => createHash("sha256").update(s).digest("hex");
const name = (day: number): string => `ShowSteward backup comedymonkey 2026-12-${String(day).padStart(2, "0")} 04-00.showsteward-backup`;

/** Writes a backup-looking file and the made-list entry for it. */
async function made(folder: string, day: number, content = `backup of day ${day}`): Promise<BackupMade> {
  await writeFile(path.join(folder, name(day)), content);
  return {
    name: name(day),
    folder,
    bytes: Buffer.byteLength(content),
    id: `id-${day}`,
    sha256: sha(content),
    at: new Date(2026, 11, day, 4).toISOString(),
    locked: false,
  };
}

describe("keep-N removes only its own backups", () => {
  it("chooses the oldest beyond keep, in this folder only", () => {
    const at = (day: number, folder = "E:\\Backups"): BackupMade => ({
      name: name(day),
      folder,
      bytes: 1,
      id: `id-${day}`,
      sha256: sha("x"),
      at: new Date(2026, 11, day).toISOString(),
      locked: false,
    });
    const list = [at(3), at(1), at(5), at(2, "D:\\Old"), at(4)];
    expect(choosePrunes(list, 2, "E:\\Backups").map((m) => m.id)).toEqual(["id-1", "id-3"]);
    expect(choosePrunes(list, 10, "E:\\Backups")).toEqual([]);
    expect(choosePrunes(list, 0, "D:\\Old").map((m) => m.id)).toEqual(["id-2"]);
  });

  it("removes its own old files whose size and SHA-256 still match, and nothing else in the folder", async () => {
    const root = await temp();
    const folder = path.join(root, "ShowSteward backups");
    await mkdir(folder);
    const list = [await made(folder, 1), await made(folder, 2), await made(folder, 3), await made(folder, 4), await made(folder, 5), await made(folder, 6)];
    // Things that are not ours, or no longer what we made, all look like old backups.
    await writeFile(path.join(folder, "holiday.jpg"), "photo");
    await writeFile(path.join(folder, `${name(1).replace("comedymonkey", "othercopy")}`), "another copy's backup");
    await writeFile(path.join(folder, `${name(7)}.partial`), "half written");
    await rename(path.join(folder, name(2)), path.join(folder, "keep this one.showsteward-backup")); // renamed by a person
    await writeFile(path.join(folder, name(3)), "backup of day 3 but changed"); // changed (other size)
    await writeFile(path.join(folder, name(4)), "backup of day 9"); // changed (same size)
    await rm(path.join(folder, name(5)));

    const result = await pruneOwn(list, 1, folder);
    expect(result.removed.map((m) => m.id)).toEqual(["id-1"]);
    expect(result.refused.map((r) => [r.made.id, r.why])).toEqual([
      ["id-2", "renamed"],
      ["id-3", "changed"],
      ["id-4", "changed"],
      ["id-5", "gone"],
    ]);
    expect(result.kept.map((m) => m.id)).toEqual(["id-2", "id-3", "id-4", "id-5", "id-6"]);
    expect((await readdir(folder)).sort()).toEqual(
      ["holiday.jpg", name(1).replace("comedymonkey", "othercopy"), `${name(7)}.partial`, "keep this one.showsteward-backup", name(3), name(4), name(6)].sort(),
    );
  });

  it("never follows a made-list name out of the folder, and never touches a folder it didn't write to", async () => {
    const root = await temp();
    const folder = path.join(root, "backups");
    const other = path.join(root, "other");
    await mkdir(folder);
    await mkdir(other);
    const outside = await made(other, 1);
    const sneaky: BackupMade = { ...outside, name: `..${path.sep}other${path.sep}${outside.name}`, folder };
    const elsewhere = await made(other, 2);
    const result = await pruneOwn([sneaky, elsewhere, await made(folder, 3)], 1, folder);
    expect(result.removed).toEqual([]);
    expect(result.refused).toEqual([{ made: sneaky, why: "changed" }]);
    expect((await readdir(other)).sort()).toEqual([name(1), name(2)]);
  });

  it("hashes files with SHA-256, and uses the hash it is given", async () => {
    const root = await temp();
    const file = path.join(root, "a");
    await writeFile(file, "hello");
    expect(await sha256File(file)).toBe(sha("hello"));
    const folder = path.join(root, "f");
    await mkdir(folder);
    const list = [await made(folder, 1), await made(folder, 2)];
    const seen: string[] = [];
    const result = await pruneOwn(list, 1, folder, { hashFile: (p) => (seen.push(path.basename(p)), Promise.resolve("0".repeat(64))) });
    expect(seen).toEqual([name(1)]);
    expect(result.refused.map((r) => r.why)).toEqual(["changed"]);
  });
});
