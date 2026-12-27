// A made-up update for the tests: a file with a Windows program's headers and version block, and no code in it.
import { Buffer } from "node:buffer";

const SECTION_AT = 0x200;
const SECTION_ADDRESS = 0x1000;

/** A version block with one string in it, "ProductVersion". */
function versionBlock(version) {
  const key = Buffer.from("ProductVersion\0", "utf16le");
  const value = Buffer.from(`${version}\0`, "utf16le");
  const block = Buffer.alloc(6 + key.length + value.length);
  block.writeUInt16LE(block.length, 0);
  block.writeUInt16LE(version.length + 1, 2);
  block.writeUInt16LE(1, 4);
  key.copy(block, 6);
  value.copy(block, 6 + key.length);
  return block;
}

/** `size`: made at least this big. */
export function madeUpInstaller(version, size = 0) {
  const block = versionBlock(version);
  const file = Buffer.alloc(Math.max(size, SECTION_AT + 0x60 + block.length), "not a program\n");
  file.fill(0, 0, SECTION_AT + 0x60 + block.length);
  file.write("MZ", 0, "latin1");
  file.writeUInt32LE(0x40, 0x3c);
  file.write("PE\0\0", 0x40, "latin1");
  file.writeUInt16LE(1, 0x40 + 6); // one section
  file.writeUInt16LE(224, 0x40 + 20);
  const optional = 0x40 + 24;
  file.writeUInt16LE(0x10b, optional);
  file.writeUInt32LE(SECTION_ADDRESS, optional + 96 + 16); // the resources
  const section = optional + 224;
  file.write(".rsrc", section, "latin1");
  file.writeUInt32LE(SECTION_ADDRESS, section + 12);
  file.writeUInt32LE(0x60 + block.length, section + 16);
  file.writeUInt32LE(SECTION_AT, section + 20);
  // Three folders, one in another, each with one entry: the kind (16, a version), its name, its language.
  for (const [at, id, next] of [
    [0, 16, 0x80000018],
    [0x18, 1, 0x80000030],
    [0x30, 1033, 0x48],
  ]) {
    file.writeUInt16LE(1, SECTION_AT + at + 14);
    file.writeUInt32LE(id, SECTION_AT + at + 16);
    file.writeUInt32LE(next, SECTION_AT + at + 20);
  }
  file.writeUInt32LE(SECTION_ADDRESS + 0x60, SECTION_AT + 0x48);
  file.writeUInt32LE(block.length, SECTION_AT + 0x4c);
  block.copy(file, SECTION_AT + 0x60);
  return file;
}
