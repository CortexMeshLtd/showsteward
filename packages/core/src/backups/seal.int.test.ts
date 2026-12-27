import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createSealer, passwordOpens, SEAL_HEADER_BYTES, SEAL_SCRYPT, SealError, sealedBytes, unsealFile, type SealOptions } from "./seal.js";

let dir: string | null = null;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = null;
});
const temp = async (): Promise<string> => (dir = await mkdtemp(path.join(tmpdir(), "ss-seal-")));
/** A cheap scrypt and 64-byte pieces, so a few hundred bytes make several pieces. */
const quick: SealOptions = { cost: { logN: 10, r: 8, p: 1 }, pieceBytes: 64 };
const TAG = 16;

async function seal(plain: Buffer, password: string, o: SealOptions, writes = [plain]): Promise<Buffer> {
  const out: Buffer[] = [];
  const sealer = await createSealer((c) => Promise.resolve(void out.push(Buffer.from(c))), password, o);
  for (const w of writes) await sealer.write(w);
  await sealer.end();
  return Buffer.concat(out);
}

async function unseal(file: string, password: string): Promise<Buffer | string> {
  const parts: Buffer[] = [];
  try {
    await unsealFile(file, password, (c) => void parts.push(c));
    return Buffer.concat(parts);
  } catch (err) {
    if (err instanceof SealError) return err.problem;
    throw err;
  }
}

describe("the password lock", () => {
  it("round trips in pieces, however the bytes arrive, with nothing of them in the open", async () => {
    const root = await temp();
    const plain = Buffer.from("viewer notes: comedymonkey is a regular. ".repeat(20));
    // Written in odd-sized chunks; 64-byte pieces.
    const chunks = [plain.subarray(0, 1), plain.subarray(1, 200), plain.subarray(200, 263), plain.subarray(263)];
    const sealed = await seal(plain, "correct horse battery", quick, chunks);
    expect(sealed.subarray(0, 25).toString()).toBe("SHOWSTEWARD-BACKUP-LOCKED");
    expect(sealed.length).toBe(sealedBytes(plain.length, 64));
    expect(sealed.includes(Buffer.from("comedymonkey"))).toBe(false);
    const file = path.join(root, "a.locked");
    await writeFile(file, sealed);
    expect(await unseal(file, "correct horse battery")).toEqual(plain);
    // Nothing at all and an exact number of pieces both have a last piece.
    for (const size of [0, 64, 128]) {
      const exact = randomBytes(size);
      await writeFile(file, await seal(exact, "pw-123456", quick));
      expect(await unseal(file, "pw-123456")).toEqual(exact);
    }
  });

  it("says a wrong password plainly, and only the right one opens it (the same password typed another way too)", async () => {
    const root = await temp();
    const file = path.join(root, "a.locked");
    // "é" as one character, opened with "e" and a combining accent: the same password.
    await writeFile(file, await seal(Buffer.from("hello"), "caf\u00e9-password", quick));
    expect(await unseal(file, "cafe-password")).toBe("wrong-password");
    expect(await unseal(file, "cafe\u0301-password")).toEqual(Buffer.from("hello"));
    expect(await passwordOpens(file, "cafe-password")).toBe(false);
    expect(await passwordOpens(file, "caf\u00e9-password")).toBe(true);
  });

  it("refuses a changed byte, a cut file, reordered pieces and a changed header, never handing on a bad piece", async () => {
    const root = await temp();
    const file = path.join(root, "a.locked");
    const plain = randomBytes(64 * 4 + 10);
    const good = await seal(plain, "pw-123456", quick);
    const piece = 64 + TAG;
    const H = SEAL_HEADER_BYTES;
    const at = (i: number): number => H + i * piece;
    const changed = Buffer.from(good);
    changed[at(2) + 5] = changed[at(2) + 5]! ^ 1;
    // Cut at a piece boundary: what is left looks whole, but its last piece wasn't sealed as the last.
    const cut = good.subarray(0, at(4));
    const cutMid = good.subarray(0, at(3) + 20);
    const swapped = Buffer.concat([good.subarray(0, at(1)), good.subarray(at(2), at(3)), good.subarray(at(1), at(2)), good.subarray(at(3))]);
    const salt = Buffer.from(good);
    salt[30] = salt[30]! ^ 1;
    const pieceSize = Buffer.from(good);
    pieceSize[H - 32 - 4] = 32; // claims 32-byte pieces
    const newer = Buffer.from(good);
    newer[25] = 2;
    const notLocked = Buffer.from(good);
    notLocked[0] = 0x50;
    const cases: [string, Buffer, string][] = [
      ["changed byte", changed, "damaged"],
      ["cut at a piece", cut, "damaged"],
      ["cut mid piece", cutMid, "damaged"],
      ["header only", good.subarray(0, H), "damaged"],
      ["reordered", swapped, "damaged"],
      ["changed salt", salt, "wrong-password"],
      ["changed piece size", pieceSize, "wrong-password"],
      ["newer version", newer, "too-new"],
      ["not locked", notLocked, "not-locked"],
    ];
    for (const [what, bytes, problem] of cases) {
      await writeFile(file, bytes);
      const handed: Buffer[] = [];
      const result = await unsealFile(file, "pw-123456", (c) => void handed.push(c)).then(
        () => "opened",
        (err: unknown) => (err instanceof SealError ? err.problem : String(err)),
      );
      expect(`${what}: ${result}`).toBe(`${what}: ${problem}`);
      // Every piece handed on was checked first: nothing after the bad one, and only good bytes.
      expect(plain.subarray(0, Buffer.concat(handed).length).equals(Buffer.concat(handed))).toBe(true);
    }
  });

  it("uses the real settings by default (N 2^17, r 8, p 1) and they round trip", async () => {
    const root = await temp();
    const file = path.join(root, "real.locked");
    await writeFile(file, await seal(Buffer.from("the real thing"), "a long enough password", {}));
    const bytes = await readFile(file);
    expect([bytes[26], bytes[27], bytes[28], bytes[29]]).toEqual([SEAL_SCRYPT.logN, SEAL_SCRYPT.r, SEAL_SCRYPT.p, 16]);
    expect([SEAL_SCRYPT.logN, SEAL_SCRYPT.r, SEAL_SCRYPT.p]).toEqual([17, 8, 1]);
    expect(bytes.readUInt32LE(46)).toBe(1024 * 1024);
    expect(await unseal(file, "a long enough password")).toEqual(Buffer.from("the real thing"));
    // A new salt for every file: the same password and bytes never seal the same.
    const again = await seal(Buffer.from("the real thing"), "a long enough password", {});
    expect(again.subarray(30, 46).equals(bytes.subarray(30, 46))).toBe(false);
  });
});
