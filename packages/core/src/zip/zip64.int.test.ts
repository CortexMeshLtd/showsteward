import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { createZipWriter, fileSink, openZipFile, ZipSourceMissing, zipToBuffer, type ZipSink, type ZipWriteOptions } from "./zip.js";

let dir: string | null = null;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = null;
});
const temp = async (): Promise<string> => (dir = await mkdtemp(path.join(tmpdir(), "ss-zip64-")));
const at = new Date(2026, 11, 22, 23, 14, 0);
const backupLimits = { maxFileBytes: Number.MAX_SAFE_INTEGER, maxEntryBytes: () => Number.MAX_SAFE_INTEGER, zip64: true, descriptors: true, maxEntries: 1000 };
const strictLimits = { maxFileBytes: 1e9, maxEntryBytes: () => 1e8 };
const bytes = (n: number, seed = 7): Buffer => Buffer.from(Array.from({ length: n }, (_, i) => (i * seed + (i >> 8)) % 251));
const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");

/** Writes a zip with three kinds of entry to `file`, through a sink that can write over (or, `stream`, one that can't). */
async function writeSample(root: string, file: string, o: ZipWriteOptions, stream = false): Promise<{ video: Buffer; db: Buffer }> {
  const video = bytes(5000);
  const db = Buffer.from("CREATE TABLE tracks (id, name);\n".repeat(300));
  await writeFile(path.join(root, "video.mp4"), video);
  await writeFile(path.join(root, "library.db"), db);
  const handle = await open(file, "w");
  try {
    const sink = fileSink(handle);
    const zip = createZipWriter(stream ? { write: (c) => sink.write(c) } : sink, at, o);
    await zip.addData({ name: "manifest.json", data: '{"format":"showsteward-backup"}', deflate: true });
    await zip.addData({ name: "settings/alerts.json", data: JSON.stringify({ rules: Array(100).fill("rule") }), deflate: true });
    await zip.addFile("files/video.mp4", path.join(root, "video.mp4"));
    await zip.addFile("music/library.db", path.join(root, "library.db"), { deflate: true });
    await zip.finish();
  } finally {
    await handle.close();
  }
  return { video, db };
}

/** Each central entry's 32-bit sizes and offset, and the extra field's length, walked from the end record. */
function centralFields(zip: Buffer): { name: string; compressed: number; size: number; offset: number; extra: number; flags: number }[] {
  let dirAt = zip.readUInt32LE(zip.length - 22 + 16);
  let count = zip.readUInt16LE(zip.length - 22 + 10);
  if (zip.readUInt32LE(zip.length - 22 - 20) === 0x07064b50) {
    const end64 = Number(zip.readBigUInt64LE(zip.length - 22 - 20 + 8));
    count = Number(zip.readBigUInt64LE(end64 + 32));
    dirAt = Number(zip.readBigUInt64LE(end64 + 48));
  }
  const out = [];
  let pos = dirAt;
  for (let i = 0; i < count; i++) {
    const nameLength = zip.readUInt16LE(pos + 28);
    const extra = zip.readUInt16LE(pos + 30);
    out.push({
      name: zip.subarray(pos + 46, pos + 46 + nameLength).toString(),
      flags: zip.readUInt16LE(pos + 8),
      compressed: zip.readUInt32LE(pos + 20),
      size: zip.readUInt32LE(pos + 24),
      offset: zip.readUInt32LE(pos + 42),
      extra,
    });
    pos += 46 + nameLength + extra;
  }
  return out;
}

async function readsBack(file: string, video: Buffer, db: Buffer): Promise<void> {
  const zip = await openZipFile(file, backupLimits);
  try {
    expect([...zip.entries.keys()]).toEqual(["manifest.json", "settings/alerts.json", "files/video.mp4", "music/library.db"]);
    expect((await zip.read("files/video.mp4")).equals(video)).toBe(true);
    const parts: Buffer[] = [];
    await zip.pipe("music/library.db", (c) => void parts.push(c));
    expect(Buffer.concat(parts).equals(db)).toBe(true);
    // One pass over the whole file checks every entry and sees every byte, in order.
    const hash = createHash("sha256");
    await zip.verifyAll({ onRaw: (c) => hash.update(c) });
    expect(hash.digest("hex")).toBe(sha(await readFile(file)));
  } finally {
    await zip.close();
  }
}

/** 7-Zip, if it is on this PC already (nothing is downloaded). */
const sevenZip = [
  "C:\\Program Files\\7-Zip\\7z.exe",
  "C:\\Program Files (x86)\\7-Zip\\7z.exe",
  "/usr/bin/7z",
  "/usr/local/bin/7z",
  "/opt/homebrew/bin/7z",
].find((p) => existsSync(p));

describe("zip64: backups are not limited to 4 GB", () => {
  it("switches to zip64 by itself exactly where an entry, an offset or the entry count needs it", async () => {
    const root = await temp();
    const file = path.join(root, "auto.zip");
    // zip64 begins at 3,000 bytes and 4 entries here, in place of 4 GB and 65,535.
    const { video, db } = await writeSample(root, file, { zip64: "auto", zip64Above: { bytes: 3000, entries: 4 } });
    const zip = await readFile(file);
    const fields = centralFields(zip);
    // Small and early: plain records. The 5,000-byte file: zip64 sizes (both marked, 16 bytes + 4 of extra header).
    expect(fields[0]).toMatchObject({ name: "manifest.json", extra: 0 });
    expect(fields[1]).toMatchObject({ name: "settings/alerts.json", extra: 0 });
    expect(fields[2]).toMatchObject({ name: "files/video.mp4", compressed: 0xffffffff, size: 0xffffffff, extra: 20 });
    expect(fields[2]!.offset).toBeLessThan(3000);
    // The database starts past 3,000 bytes: its offset is in zip64 (and its size, which might have grown past 3,000).
    expect(fields[3]).toMatchObject({ name: "music/library.db", offset: 0xffffffff });
    // Four entries and a directory past 3,000 bytes: the zip64 end record and its locator are there.
    expect(zip.readUInt32LE(zip.length - 22 - 20)).toBe(0x07064b50);
    expect(zip.readUInt32LE(zip.length - 22 - 20 - 56)).toBe(0x06064b50);
    expect(zip.readUInt16LE(zip.length - 22 + 10)).toBe(0xffff);
    expect(zip.readUInt32LE(zip.length - 22 + 16)).toBe(0xffffffff);
    await readsBack(file, video, db);
    // The strict reader (set-up files) refuses zip64 unless asked.
    await expect(openZipFile(file, strictLimits)).rejects.toThrow("damaged");
  });

  it("writes zip64 for every record when told to, and reads it back; plain zips stay byte for byte as they were", async () => {
    const root = await temp();
    const file = path.join(root, "always.zip");
    const { video, db } = await writeSample(root, file, { zip64: "always" });
    const fields = centralFields(await readFile(file));
    expect(fields.every((f) => f.size === 0xffffffff && f.compressed === 0xffffffff && f.offset === 0xffffffff && f.extra === 28)).toBe(true);
    await readsBack(file, video, db);
    // The old writers are unchanged: one stored entry is header, name, byte, central entry, name, end record.
    expect(await zipToBuffer([{ name: "x.txt", data: "x" }], at)).toHaveLength(30 + 5 + 1 + 46 + 5 + 22);
    // And keep the 4 GB rule, here with the line moved to 3,000 bytes.
    await expect(zipToBuffer([{ name: "big.bin", data: bytes(5000) }], at, { zip64Above: { bytes: 3000, entries: 10 } })).rejects.toThrow("larger than 4 GB");
    await expect(zipToBuffer([{ name: "big.bin", data: bytes(5000) }], at, { zip64: "auto", zip64Above: { bytes: 3000, entries: 10 } })).resolves.toBeTruthy();
  });

  it("streams to a sink it can't write over with data descriptors, which only the backup reader accepts", async () => {
    const root = await temp();
    for (const mode of ["auto", "always"] as const) {
      const file = path.join(root, `stream-${mode}.zip`);
      const { video, db } = await writeSample(root, file, { zip64: mode, zip64Above: { bytes: 3000, entries: 100 } }, true);
      const fields = centralFields(await readFile(file));
      expect(fields.map((f) => (f.flags & 0x0008) !== 0)).toEqual([false, false, true, true]);
      await readsBack(file, video, db);
      await expect(openZipFile(file, { ...backupLimits, descriptors: false })).rejects.toThrow("damaged");
    }
  });

  it.skipIf(!sevenZip)("is read by another zip tool on this PC (7-Zip): zip64 everywhere, and with data descriptors", async () => {
    const root = await temp();
    const run = promisify(execFile);
    for (const [name, o, stream] of [
      ["always.zip", { zip64: "always" }, false],
      ["auto.zip", { zip64: "auto", zip64Above: { bytes: 3000, entries: 4 } }, false],
      ["stream.zip", { zip64: "always" }, true],
    ] as const) {
      const file = path.join(root, name);
      const { video } = await writeSample(root, file, o, stream);
      const { stdout } = await run(sevenZip!, ["t", file]);
      expect(stdout).toContain("Everything is Ok");
      expect(stdout).toContain("Files: 4");
      const out = path.join(root, `out-${name}`);
      await run(sevenZip!, ["x", file, `-o${out}`, "-y"]);
      expect((await readFile(path.join(out, "files", "video.mp4"))).equals(video)).toBe(true);
    }
  });

  it("refuses more entries than allowed, a changed zip64 record, and a changed descriptor", async () => {
    const root = await temp();
    const file = path.join(root, "a.zip");
    await writeSample(root, file, { zip64: "always" });
    await expect(openZipFile(file, { ...backupLimits, maxEntries: 3 })).rejects.toThrow("damaged");
    const good = await readFile(file);
    // The zip64 end record's directory offset, one byte on.
    const end64 = Number(good.readBigUInt64LE(good.length - 22 - 20 + 8));
    const moved = Buffer.from(good);
    moved[end64 + 48] = moved[end64 + 48]! + 1;
    await writeFile(file, moved);
    await expect(openZipFile(file, backupLimits)).rejects.toThrow("damaged");

    const streamed = path.join(root, "s.zip");
    await writeSample(root, streamed, { zip64: "auto" }, true);
    const s = await readFile(streamed);
    const descriptorAt = s.indexOf(Buffer.from([0x50, 0x4b, 0x07, 0x08]));
    expect(descriptorAt).toBeGreaterThan(0);
    const changed = Buffer.from(s);
    changed[descriptorAt + 4] = changed[descriptorAt + 4]! ^ 0xff;
    await writeFile(streamed, changed);
    await expect(openZipFile(streamed, backupLimits)).rejects.toThrow("damaged");

    // A changed byte of a streamed entry's data: the layout is fine, its CRC is not.
    const flipped = Buffer.from(s);
    flipped[descriptorAt - 10] = flipped[descriptorAt - 10]! ^ 0xff;
    await writeFile(streamed, flipped);
    const zip = await openZipFile(streamed, backupLimits);
    await expect(zip.verifyAll()).rejects.toThrow("damaged");
    await zip.close();

    // The writer keeps to its own limit too.
    const w = createZipWriter({ write: () => Promise.resolve() }, at, { maxEntries: 1 });
    await w.addData({ name: "a", data: "a" });
    await expect(w.addData({ name: "b", data: "b" })).rejects.toThrow("too many");
  });

  it("skips a file that has gone before writing any of it, and stops mid-file when asked", async () => {
    const root = await temp();
    const file = path.join(root, "gone.zip");
    const handle = await open(file, "w");
    const sink = fileSink(handle);
    const zip = createZipWriter(sink, at);
    await zip.addData({ name: "a.txt", data: "a" });
    const before = zip.bytes;
    await expect(zip.addFile("files/gone.mp4", path.join(root, "nothing-here.mp4"))).rejects.toBeInstanceOf(ZipSourceMissing);
    expect(zip.bytes).toBe(before);
    // The same entry name can be used again after a miss, and the zip finishes whole.
    await writeFile(path.join(root, "late.mp4"), bytes(100));
    await zip.addFile("files/gone.mp4", path.join(root, "late.mp4"));
    await zip.finish();
    await handle.close();
    const back = await openZipFile(file, backupLimits);
    expect([...back.entries.keys()]).toEqual(["a.txt", "files/gone.mp4"]);
    await back.verifyAll();
    await back.close();

    await writeFile(path.join(root, "long.mp4"), bytes(3 * 1024 * 1024));
    const stop = new AbortController();
    const chunks: Buffer[] = [];
    const counting: ZipSink = { write: (c) => Promise.resolve(void chunks.push(c)) };
    const w = createZipWriter(counting, at);
    await expect(
      w.addFile("files/long.mp4", path.join(root, "long.mp4"), { signal: stop.signal, pace: () => Promise.resolve(void (chunks.length >= 2 && stop.abort())) }),
    ).rejects.toThrow(/abort/i);
    expect(chunks.reduce((n, c) => n + c.length, 0)).toBeLessThan(3 * 1024 * 1024);
  });
});
