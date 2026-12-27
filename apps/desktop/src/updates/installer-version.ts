/**
 * The version a downloaded update says it is, read from the installer itself. The feed's index file isn't signed, so an
 * old release, signed like every other, could be offered under a new number to bring back faults already put right. An
 * installer that isn't the version promised, or isn't newer than this copy, is refused before it is offered.
 *
 * Windows: ProductVersion in the .exe's version block, which its signature covers. A Mac: Info.plist in the zip.
 */
import { execFile } from "node:child_process";
import { open, type FileHandle } from "node:fs/promises";

/** The update's file isn't what it should be: not signed by us, or not the version promised. */
export class InstallerRefused extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "InstallerRefused";
  }
}

const RESOURCE_TYPE_VERSION = 16;
/** A version block is about 1 KB. */
const MAX_BLOCK = 64 * 1024;
const PRODUCT_VERSION = Buffer.from("ProductVersion\0", "utf16le");

async function bytesAt(handle: FileHandle, at: number, length: number): Promise<Buffer> {
  const { bytesRead, buffer } = await handle.read(Buffer.alloc(length), 0, length, at);
  if (bytesRead < length) throw new Error("the file ends too soon");
  return buffer;
}

/** The version block of a Windows program: found through its headers, so nothing added to the file can stand in for it. */
async function versionBlock(handle: FileHandle): Promise<Buffer> {
  const pe = (await bytesAt(handle, 0, 64)).readUInt32LE(0x3c);
  const coff = await bytesAt(handle, pe, 24);
  if (coff.toString("latin1", 0, 4) !== "PE\0\0") throw new Error("not a Windows program");
  const optional = await bytesAt(handle, pe + 24, coff.readUInt16LE(20));
  const resourcesAt = optional.readUInt32LE((optional.readUInt16LE(0) === 0x20b ? 112 : 96) + 2 * 8);
  const count = coff.readUInt16LE(6);
  const table = await bytesAt(handle, pe + 24 + optional.length, count * 40);
  const inFile = (address: number): number => {
    for (let at = 0; at < table.length; at += 40) {
      const start = table.readUInt32LE(at + 12);
      if (address >= start && address < start + table.readUInt32LE(at + 16)) return address - start + table.readUInt32LE(at + 20);
    }
    throw new Error("an address outside every section");
  };
  const root = inFile(resourcesAt);
  /** An entry of a resource folder: the one with this id, or its first. */
  const entry = async (folder: number, id: number | null): Promise<number> => {
    const head = await bytesAt(handle, root + folder, 16);
    const entries = await bytesAt(handle, root + folder + 16, (head.readUInt16LE(12) + head.readUInt16LE(14)) * 8);
    for (let at = 0; at < entries.length; at += 8) if (id === null || entries.readUInt32LE(at) === id) return entries.readUInt32LE(at + 4) & 0x7fffffff;
    throw new Error("no version block");
  };
  const names = await entry(0, RESOURCE_TYPE_VERSION);
  const languages = await entry(names, null);
  const data = await bytesAt(handle, root + (await entry(languages, null)), 8);
  const size = data.readUInt32LE(4);
  if (size > MAX_BLOCK) throw new Error("the version block is too big");
  return bytesAt(handle, inFile(data.readUInt32LE(0)), size);
}

async function windowsVersion(file: string): Promise<string> {
  const handle = await open(file, "r");
  try {
    const block = await versionBlock(handle);
    const key = block.indexOf(PRODUCT_VERSION);
    if (key < 0) throw new Error("no ProductVersion");
    // The value starts on a multiple of four bytes, and ends at a zero.
    const start = Math.ceil((key + PRODUCT_VERSION.length) / 4) * 4;
    return block.toString("utf16le", start).split("\0", 1)[0]!.trim();
  } finally {
    await handle.close();
  }
}

/** From an app's Info.plist. */
export function plistVersion(plist: string): string {
  const version = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(plist)?.[1];
  if (!version) throw new Error("no version in Info.plist");
  return version.trim();
}

function macVersion(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("/usr/bin/unzip", ["-p", file, "ShowSteward.app/Contents/Info.plist"], { timeout: 30_000 }, (err, stdout) => {
      if (err) return reject(new Error("the zip's Info.plist could not be read", { cause: err }));
      try {
        resolve(plistVersion(stdout));
      } catch (why) {
        reject(why instanceof Error ? why : new Error(String(why)));
      }
    });
  });
}

/** Throws InstallerRefused unless the file is the version `promised`, and that is newer than this copy. */
export async function checkInstaller(
  file: string,
  promised: string,
  newerThanThis: (version: string) => boolean,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  let found: string;
  try {
    found = await (platform === "darwin" ? macVersion(file) : windowsVersion(file));
  } catch (err) {
    throw new InstallerRefused(`the update's own version can't be read: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
  }
  if (found !== promised) throw new InstallerRefused(`the update server promised version ${promised} and sent ${found.slice(0, 40)}`);
  if (!newerThanThis(found)) throw new InstallerRefused(`version ${found} isn't newer than this copy`);
}
