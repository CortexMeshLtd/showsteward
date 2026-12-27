import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { zipToBuffer } from "../zip/index.js";
import {
  BackupError,
  openBackup,
  peekBackup,
  writeBackupFile,
  type BackupSource,
  type BackupTestHooks,
  type OpenedBackup,
  type WriteBackupOptions,
} from "./format.js";

let dir: string | null = null;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = null;
});
const temp = async (): Promise<string> => (dir = await mkdtemp(path.join(tmpdir(), "ss-backup-")));
const quickSeal: BackupTestHooks = { seal: { cost: { logN: 10, r: 8, p: 1 } } };
const NAME = "ShowSteward backup comedymonkey 2026-12-22 23-14.showsteward-backup";
const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");
const bytes = (n: number): Buffer => Buffer.from(Array.from({ length: n }, (_, i) => (i * 31 + (i >> 9)) % 251));

interface Setup {
  root: string;
  folder: string;
  media: string;
  temp: string;
  source: BackupSource;
  video: Buffer;
  db: Buffer;
}

async function setup(videoBytes = 300_000): Promise<Setup> {
  const root = await temp();
  const folder = path.join(root, "ShowSteward backups");
  const media = path.join(root, "media");
  await mkdir(folder);
  await mkdir(media);
  const video = bytes(videoBytes);
  const db = Buffer.from("INSERT INTO tracks VALUES ('Lo-fi beat');\n".repeat(2000));
  await writeFile(path.join(media, "abc123"), video);
  await writeFile(path.join(media, "library.db"), db);
  const source: BackupSource = {
    manifest: { installId: "install-1", appVersion: "2.0.0", madeAt: "2026-12-22T23:14:00.000Z", channel: "comedymonkey", counts: { settings: 2, files: 1 } },
    texts: [
      { entry: "settings/viewers.json", text: JSON.stringify({ schemaVersion: 1, data: { notes: { comedymonkey: "a regular, likes lo-fi" } } }) },
      { entry: "files.json", text: JSON.stringify([{ id: "abc123", name: "intro.mp4" }]) },
    ],
    files: [
      { entry: "files/abc123", path: path.join(media, "abc123"), bytes: video.length, compress: false },
      { entry: "music/library.db", path: path.join(media, "library.db"), bytes: db.length, compress: true },
    ],
  };
  return { root, folder, media, temp: path.join(root, "unsealed"), source, video, db };
}

const options = (s: Setup, extra: Partial<WriteBackupOptions> = {}): WriteBackupOptions => ({
  folder: s.folder,
  name: NAME,
  source: s.source,
  password: null,
  signal: new AbortController().signal,
  freeBytes: () => Promise.resolve(1e12),
  ...extra,
});

async function opened(file: string, password: string | null, tempDir: string): Promise<OpenedBackup> {
  const o = await openBackup(file, { password, tempDir });
  if ("problem" in o) throw new Error(`${o.problem}: ${o.message}`);
  return o;
}

async function codeOf(p: Promise<unknown>): Promise<string> {
  return p.then(
    () => "made",
    (err: unknown) => (err instanceof BackupError ? `${err.code}: ${err.message}` : `other: ${String(err)}`),
  );
}

const sevenZip = [
  "C:\\Program Files\\7-Zip\\7z.exe",
  "C:\\Program Files (x86)\\7-Zip\\7z.exe",
  "/usr/bin/7z",
  "/usr/local/bin/7z",
  "/opt/homebrew/bin/7z",
].find((p) => existsSync(p));

describe("a file made to fill the disk", () => {
  it("is refused before anything in it is unpacked", async () => {
    const root = await temp();
    const zeros = Buffer.alloc(100 * 1024 * 1024);
    const file = path.join(root, NAME);
    await writeFile(
      file,
      await zipToBuffer(
        [1, 2, 3].map((n) => ({ name: `files/${n}`, data: zeros, deflate: true })),
        new Date(),
      ),
    );
    expect(await openBackup(file, { password: null, tempDir: path.join(root, "unsealed") })).toMatchObject({ problem: "damaged" });
    expect(await peekBackup(file)).toEqual({ problem: "damaged" });
  });

  it("isn't unlocked when the disk has no room for it", async () => {
    const s = await setup();
    const written = await writeBackupFile(options(s, { password: "correct horse battery" }), quickSeal);
    const o = await openBackup(written.path, { password: "correct horse battery", tempDir: s.temp, freeBytes: () => Promise.resolve(1000) });
    expect(o).toMatchObject({ problem: "no-room", message: expect.stringMatching(/^There isn't room to open this backup: .* 1\.0 KB is free/) as string });
    expect(await readdir(s.temp)).toEqual([]);
  });
});

describe("writing and opening a backup", () => {
  it("writes an ordinary zip, read back whole before it is kept, and opens it again with everything in it", async () => {
    const s = await setup();
    const phases = new Set<string>();
    const written = await writeBackupFile(options(s, { onProgress: (p) => phases.add(p.phase) }));
    expect(written).toMatchObject({ name: NAME, locked: false, skipped: [] });
    expect([...phases]).toEqual(["writing", "checking", "finishing"]);
    const file = await readFile(written.path);
    expect(written.bytes).toBe(file.length);
    expect(written.sha256).toBe(sha(file));
    // Only the backup is left in the folder: no .partial.
    expect(await readdir(s.folder)).toEqual([NAME]);
    // Media is stored as it is (the video's bytes are in the file plainly); the settings are deflated.
    expect(file.includes(s.video.subarray(1000, 1100))).toBe(true);
    expect(file.includes(Buffer.from("likes lo-fi"))).toBe(false);

    expect(await peekBackup(written.path)).toEqual({ locked: false, bytes: file.length });
    const b = await opened(written.path, null, s.temp);
    expect(b.manifest).toEqual({ ...s.source.manifest, format: "showsteward-backup", formatVersion: 1, id: written.id });
    expect(b.locked).toBe(false);
    expect(b.entries.map((e) => e.name)).toEqual(["manifest.json", "settings/viewers.json", "files.json", "files/abc123", "music/library.db"]);
    expect(JSON.parse(await b.readText("settings/viewers.json"))).toEqual(JSON.parse(s.source.texts[0]!.text));
    await expect(b.readText("files/abc123", 10)).rejects.toThrow("too large");
    const out = path.join(s.root, "restored", "abc123");
    await b.extractTo("files/abc123", out);
    expect((await readFile(out)).equals(s.video)).toBe(true);
    await b.extractTo("music/library.db", path.join(s.root, "restored", "library.db"));
    expect((await readFile(path.join(s.root, "restored", "library.db"))).equals(s.db)).toBe(true);
    await b.close();
  });

  it.skipIf(!sevenZip)("is a zip another tool opens (7-Zip, already on this PC)", async () => {
    const s = await setup();
    const written = await writeBackupFile(options(s), { zip: { zip64Above: { bytes: 100_000, entries: 3 } } });
    const { stdout } = await promisify(execFile)(sevenZip!, ["t", written.path]);
    expect(stdout).toContain("Everything is Ok");
  });

  it("locks it with the password, opens only with it, and removes the unsealed copy on close", async () => {
    const s = await setup();
    const written = await writeBackupFile(options(s, { password: "correct horse battery" }), quickSeal);
    expect(written.locked).toBe(true);
    const file = await readFile(written.path);
    expect(file.subarray(0, 25).toString()).toBe("SHOWSTEWARD-BACKUP-LOCKED");
    expect(file.includes(Buffer.from("manifest.json"))).toBe(false);
    expect(file.includes(s.video.subarray(1000, 1100))).toBe(false);
    expect(written.sha256).toBe(sha(file));
    expect(await peekBackup(written.path)).toEqual({ locked: true, bytes: file.length });

    expect(await openBackup(written.path, { password: null, tempDir: s.temp })).toEqual({
      problem: "needs-password",
      message: "This backup is locked. Type its password to open it.",
    });
    expect(await openBackup(written.path, { password: "wrong horse", tempDir: s.temp })).toEqual({
      problem: "wrong-password",
      message: "That password doesn't open this backup.",
    });
    expect(await readdir(s.temp).catch(() => [])).toEqual([]);
    const b = await opened(written.path, "correct horse battery", s.temp);
    expect(b.locked).toBe(true);
    expect(b.manifest.id).toBe(written.id);
    expect((await readdir(s.temp)).length).toBe(1);
    await b.extractTo("files/abc123", path.join(s.root, "out"));
    expect((await readFile(path.join(s.root, "out"))).equals(s.video)).toBe(true);
    await b.close();
    expect(await readdir(s.temp)).toEqual([]);
  });

  it("round trips past the zip64 line, unlocked and locked", async () => {
    for (const password of [null, "pw-123456"]) {
      const s = await setup(250_000);
      // zip64 from 100,000 bytes and 3 entries here, in place of 4 GB and 65,535.
      const written = await writeBackupFile(options(s, { password }), { ...quickSeal, zip: { zip64Above: { bytes: 100_000, entries: 3 } } });
      const b = await opened(written.path, password, s.temp);
      await b.extractTo("files/abc123", path.join(s.root, "out"));
      expect((await readFile(path.join(s.root, "out"))).equals(s.video)).toBe(true);
      await b.close();
      await rm(s.root, { recursive: true, force: true });
    }
  });

  it("never overwrites: a name already taken gets (2), and the file there is left as it was", async () => {
    const s = await setup();
    await writeFile(path.join(s.folder, NAME), "someone else's file");
    const written = await writeBackupFile(options(s));
    expect(written.name).toBe("ShowSteward backup comedymonkey 2026-12-22 23-14 (2).showsteward-backup");
    expect(await readFile(path.join(s.folder, NAME), "utf8")).toBe("someone else's file");
    const third = await writeBackupFile(options(s));
    expect(third.name).toBe("ShowSteward backup comedymonkey 2026-12-22 23-14 (3).showsteward-backup");
  });

  it("skips a media file deleted during the run and lists it, or fails when told not to skip", async () => {
    const s = await setup();
    await rm(path.join(s.media, "abc123"));
    const written = await writeBackupFile(options(s));
    expect(written.skipped).toEqual(["files/abc123"]);
    const b = await opened(written.path, null, s.temp);
    expect(b.entries.map((e) => e.name)).not.toContain("files/abc123");
    await b.close();
    expect(await codeOf(writeBackupFile(options(s, { skipMissing: false })))).toMatch(/^write-failed/);
    expect((await readdir(s.folder)).filter((n) => n.endsWith(".partial"))).toEqual([]);
  });
});

describe("a backup that can't be made leaves everything as it was", () => {
  it("catches a write that reads back wrong, removes its .partial and leaves earlier backups alone", async () => {
    for (const password of [null, "pw-123456"]) {
      const s = await setup();
      const earlier = await writeBackupFile(options(s, { name: "ShowSteward backup comedymonkey 2026-12-21 23-14.showsteward-backup", password }), quickSeal);
      const before = await readFile(earlier.path);
      let partial = "";
      const corrupt: BackupTestHooks = {
        ...quickSeal,
        afterFlush: async (p) => {
          partial = p;
          const b = await readFile(p);
          b[Math.floor(b.length / 2)] = b[Math.floor(b.length / 2)]! ^ 0xff;
          await writeFile(p, b);
        },
      };
      expect(await codeOf(writeBackupFile(options(s, { password }), corrupt))).toBe("check-failed: The backup didn't read back correctly, so it wasn't kept.");
      expect(partial.endsWith(`${NAME}.partial`)).toBe(true);
      expect(existsSync(partial)).toBe(false);
      expect(await readdir(s.folder)).toEqual([earlier.name]);
      expect((await readFile(earlier.path)).equals(before)).toBe(true);
      await rm(s.root, { recursive: true, force: true });
    }
  });

  it("writes nothing anywhere when the folder is missing", async () => {
    const s = await setup();
    const gone = path.join(s.root, "USB drive", "ShowSteward backups");
    const beforeRoot = await readdir(s.root);
    expect(await codeOf(writeBackupFile(options(s, { folder: gone })))).toBe(`folder-missing: ${gone} can't be found.`);
    expect(await readdir(s.root)).toEqual(beforeRoot);
    expect(await readdir(s.folder)).toEqual([]);
    // A file where the folder should be is not a folder either.
    await writeFile(path.join(s.root, "afile"), "x");
    expect(await codeOf(writeBackupFile(options(s, { folder: path.join(s.root, "afile") })))).toMatch(/^folder-missing/);
  });

  it("writes nothing when there isn't room for it with 10% to spare", async () => {
    const s = await setup();
    const result = await codeOf(writeBackupFile(options(s, { freeBytes: () => Promise.resolve(200_000) })));
    expect(result).toMatch(/^no-room: There isn't room in .+ShowSteward backups: this backup needs about 4\d\d KB and 200 KB is free\.$/);
    expect(await readdir(s.folder)).toEqual([]);
    // Free room that can't be read doesn't stop it.
    expect((await writeBackupFile(options(s, { freeBytes: () => Promise.resolve(null) }))).name).toBe(NAME);
  });

  it("stops mid-run when asked, removing its own .partial and nothing else", async () => {
    const s = await setup(3 * 1024 * 1024);
    await writeFile(path.join(s.folder, "holiday.jpg"), "not ours");
    const stop = new AbortController();
    let paced = 0;
    const result = await codeOf(
      writeBackupFile(
        options(s, {
          signal: stop.signal,
          pace: () => {
            paced += 1;
            if (paced === 4) stop.abort();
            return Promise.resolve();
          },
        }),
      ),
    );
    expect(result).toBe("stopped: The backup was stopped.");
    expect(await readdir(s.folder)).toEqual(["holiday.jpg"]);
    // Stopped in the read-back too.
    const late = new AbortController();
    const r2 = await codeOf(writeBackupFile(options(s, { signal: late.signal, onProgress: (p) => p.phase === "checking" && late.abort() })));
    expect(r2).toBe("stopped: The backup was stopped.");
    expect(await readdir(s.folder)).toEqual(["holiday.jpg"]);
  });
});

describe("opening what isn't a good backup changes nothing", () => {
  it("says which: missing, not a backup, damaged, too new", async () => {
    const s = await setup();
    const open = (f: string) => openBackup(f, { password: null, tempDir: s.temp }).then((o) => ("problem" in o ? o.problem : "opened"));
    expect(await peekBackup(path.join(s.root, "nothing.showsteward-backup"))).toEqual({ problem: "missing" });
    const text = path.join(s.root, "notes.showsteward-backup");
    await writeFile(text, "just some notes");
    expect(await peekBackup(text)).toEqual({ problem: "not-backup" });
    expect(await open(text)).toBe("not-backup");

    const other = path.join(s.root, "other.zip");
    await writeFile(other, await zipToBuffer([{ name: "readme.txt", data: "hi" }], new Date()));
    expect(await peekBackup(other)).toEqual({ problem: "not-backup" });
    expect(await open(other)).toBe("not-backup");

    const newer = path.join(s.root, "newer.showsteward-backup");
    const m = { ...s.source.manifest, format: "showsteward-backup", formatVersion: 2, id: "x", appVersion: "2.3" };
    await writeFile(newer, await zipToBuffer([{ name: "manifest.json", data: JSON.stringify(m), deflate: true }], new Date()));
    expect(await openBackup(newer, { password: null, tempDir: s.temp })).toEqual({
      problem: "too-new",
      message: "Update ShowSteward first: this backup was made by 2.3.",
    });

    const written = await writeBackupFile(options(s));
    const good = await readFile(written.path);
    const cut = path.join(s.root, "cut.showsteward-backup");
    await writeFile(cut, good.subarray(0, good.length - 100));
    expect(await peekBackup(cut)).toEqual({ problem: "damaged" });
    expect(await open(cut)).toBe("damaged");
    // A changed byte inside the video: the layout is whole, so only the full check finds it.
    const changed = path.join(s.root, "changed.showsteward-backup");
    const at = good.indexOf(s.video.subarray(5000, 5100));
    const flipped = Buffer.from(good);
    flipped[at] = flipped[at]! ^ 0xff;
    await writeFile(changed, flipped);
    expect(await peekBackup(changed)).toEqual({ locked: false, bytes: good.length });
    expect(await open(changed)).toBe("damaged");

    const locked = await writeBackupFile(options(s, { password: "pw-123456", name: "ShowSteward backup 2026-12-23 04-00.showsteward-backup" }), quickSeal);
    const lockedBytes = await readFile(locked.path);
    const cutLocked = path.join(s.root, "cut-locked.showsteward-backup");
    await writeFile(cutLocked, lockedBytes.subarray(0, lockedBytes.length - 1));
    expect(await openBackup(cutLocked, { password: "pw-123456", tempDir: s.temp })).toMatchObject({ problem: "damaged" });
    expect(await readdir(s.temp)).toEqual([]);
  });
});
