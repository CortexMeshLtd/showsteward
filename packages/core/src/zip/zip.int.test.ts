import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { inflateRawSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { looksLikeZip, openZipFile, writeZipFile, zipNameProblem, zipToBuffer } from "./index.js";

let dir: string | null = null;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = null;
});
const temp = async (): Promise<string> => (dir = await mkdtemp(path.join(tmpdir(), "ss-zip-")));
const roomy = { maxFileBytes: 1e9, maxEntryBytes: () => 1e8 };
const at = new Date(2026, 11, 18, 19, 4, 30);

describe("zip: a small writer and a strict reader", () => {
  it("writes deflated text and stored files that read back exactly, in a layout any unzip reads", async () => {
    const file = path.join(await temp(), "a.zip");
    const sound = Buffer.from(Array.from({ length: 5000 }, (_, i) => i % 251));
    const json = JSON.stringify({ logs: Array(200).fill("line") });
    await writeZipFile(
      file,
      [
        { name: "support-bundle.json", data: json, deflate: true },
        { name: "files/chime.ogg", data: sound },
        { name: "größe.txt", data: "ü", deflate: true },
      ],
      at,
    );
    const bytes = await readFile(file);
    expect(looksLikeZip(bytes)).toBe(true);
    // The deflated entry is smaller than the text, and plain raw deflate (what every unzip expects).
    const nameLength = bytes.readUInt16LE(26);
    const compressed = bytes.readUInt32LE(18);
    expect(compressed).toBeLessThan(json.length);
    expect(inflateRawSync(bytes.subarray(30 + nameLength, 30 + nameLength + compressed)).toString()).toBe(json);
    const zip = await openZipFile(file, roomy);
    expect([...zip.entries.keys()]).toEqual(["support-bundle.json", "files/chime.ogg", "größe.txt"]);
    expect((await zip.read("support-bundle.json")).toString()).toBe(json);
    expect((await zip.read("files/chime.ogg")).equals(sound)).toBe(true);
    expect((await zip.read("größe.txt")).toString()).toBe("ü");
    await zip.close();
    // One stored entry: local header and name, the byte, central header and name, end record.
    expect(await zipToBuffer([{ name: "x.txt", data: "x" }], at)).toHaveLength(30 + 5 + 1 + 46 + 5 + 22);
  });

  it("refuses a changed byte, a name that climbs out, an entry over its limit, and a file cut short", async () => {
    const root = await temp();
    const good = await zipToBuffer([{ name: "profile.json", data: '{"a":1}', deflate: true }], at);
    const changed = Buffer.from(good);
    changed[35] = changed[35]! ^ 0xff;
    const cases: [string, Buffer, string][] = [
      ["changed", changed, "damaged"],
      ["cut", good.subarray(0, good.length - 5), "damaged"],
      ["large", await zipToBuffer([{ name: "ok.txt", data: "x" }], at), "too large"],
    ];
    for (const [name, bytes, words] of cases) {
      const file = path.join(root, `${name}.zip`);
      await writeFile(file, bytes);
      await expect(
        openZipFile(file, name === "large" ? { maxFileBytes: 1e6, maxEntryBytes: () => 0 } : roomy).then((z) => z.read("profile.json")),
      ).rejects.toThrow(words);
    }
    // The writer refuses such a name, so it is put over a good one of the same length, in both headers.
    const named = (await zipToBuffer([{ name: "ab/evil.txt", data: "x" }], at)).toString("latin1");
    for (const name of ["../evil.txt", "ab\\evil.txt", "C:/evil.txt"]) {
      const file = path.join(root, "named.zip");
      await writeFile(file, named.replaceAll("ab/evil.txt", name), "latin1");
      await expect(openZipFile(file, roomy), name).rejects.toThrow("a name that is not allowed");
    }
    // All of it together, by the file's own size.
    const small = path.join(root, "changed.zip");
    await writeFile(small, good);
    await expect(openZipFile(small, { ...roomy, maxTotalBytes: (bytes) => bytes - good.length + 6 })).rejects.toThrow("far more than a file of its size");
    await (await openZipFile(small, { ...roomy, maxTotalBytes: () => 7 })).close();
    expect([zipNameProblem("../x"), zipNameProblem("C:x"), zipNameProblem("a\\b"), zipNameProblem("/x"), zipNameProblem("files/a.ogg")].map(Boolean)).toEqual([
      true,
      true,
      true,
      true,
      false,
    ]);
    await expect(zipToBuffer([{ name: "../evil", data: "x" }], at)).rejects.toThrow("outside");
  });
});
