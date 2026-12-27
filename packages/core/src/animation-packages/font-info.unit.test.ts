/**
 * What a font file says of its licence and designer (S-A14 "Fonts included: 1 (Bangers, open
 * licence)"), from a TrueType file and from a WOFF2 file, and nothing from a file that says nothing.
 */
import { brotliCompressSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { bufferSource } from "../assets/index.js";
import { fontInfo, licenceFromText } from "./font-info.js";

/** A "name" table with Windows English names: 9 the designer, 13 the licence. */
function nameTable(names: Record<number, string>): Buffer {
  const entries = Object.entries(names).map(([id, text]) => ({ id: Number(id), data: Buffer.from(text, "utf16le").swap16() }));
  const head = Buffer.alloc(6 + entries.length * 12);
  head.writeUInt16BE(entries.length, 2);
  head.writeUInt16BE(head.length, 4);
  let offset = 0;
  entries.forEach(({ id, data }, i) => {
    const at = 6 + i * 12;
    head.writeUInt16BE(3, at);
    head.writeUInt16BE(1, at + 2);
    head.writeUInt16BE(0x409, at + 4);
    head.writeUInt16BE(id, at + 6);
    head.writeUInt16BE(data.length, at + 8);
    head.writeUInt16BE(offset, at + 10);
    offset += data.length;
  });
  return Buffer.concat([head, ...entries.map((e) => e.data)]);
}

/** A TrueType file holding only that table. */
function ttf(table: Buffer): Buffer {
  const header = Buffer.from([0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]);
  const record = Buffer.alloc(16);
  record.write("name", 0, "latin1");
  record.writeUInt32BE(28, 8);
  record.writeUInt32BE(table.length, 12);
  return Buffer.concat([header, record, table]);
}

/** A WOFF2 file holding only that table, compressed with Brotli. */
function woff2(table: Buffer): Buffer {
  const stream = brotliCompressSync(table);
  const directory = Buffer.from([5, table.length >> 7 ? 0x80 | (table.length >> 7) : table.length, ...(table.length >> 7 ? [table.length & 0x7f] : [])]);
  const header = Buffer.alloc(48);
  header.write("wOF2", 0, "latin1");
  header.writeUInt32BE(48 + directory.length + stream.length, 8);
  header.writeUInt16BE(1, 12);
  header.writeUInt32BE(stream.length, 20);
  return Buffer.concat([header, directory, stream]);
}

describe("font info", () => {
  it("reads the licence and designer a TrueType or WOFF2 file names, and nothing from one that names none", async () => {
    const table = nameTable({ 9: "Vernon Adams", 13: "This Font Software is licensed under the SIL Open Font License, Version 1.1." });
    const said = { licence: "OFL-1.1", designer: "Vernon Adams" };
    expect(await fontInfo(bufferSource(ttf(table)), "ttf")).toEqual(said);
    expect(await fontInfo(bufferSource(woff2(table)), "woff2")).toEqual(said);
    expect(await fontInfo(bufferSource(ttf(nameTable({ 1: "Bangers" }))), "ttf")).toEqual({ licence: null, designer: null });
    expect(await fontInfo(bufferSource(Buffer.from("not a font at all")), "woff2")).toEqual({ licence: null, designer: null });
    expect([
      licenceFromText("Licensed under the Apache License, Version 2.0"),
      licenceFromText("https://openfontlicense.org"),
      licenceFromText("All rights reserved."),
    ]).toEqual(["Apache-2.0", "OFL-1.1", null]);
  });
});
