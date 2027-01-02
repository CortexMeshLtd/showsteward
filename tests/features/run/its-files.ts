/** Every file ShowSteward has written, its log, its backups and what it made for me to send to a friend too, looked through for some words. */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { looksLikeZip, openZipFile } from "../../../packages/core/src/zip/index.js";
import type { World } from "./world.js";

const ALL = { maxFileBytes: Infinity, maxEntryBytes: () => Infinity, zip64: true, descriptors: true };

/** The names of those that have it. A file packed in another is unpacked first. */
export async function filesWith(world: World, words: string): Promise<string[]> {
  const root = await world.dir();
  const aside = path.join(root, "looked-into");
  await mkdir(aside, { recursive: true });
  // As it stands there, inside JSON, in an address, and as Windows' own files have it.
  const forms = [words, JSON.stringify(words).slice(1, -1), encodeURIComponent(words)].map((one) => Buffer.from(one));
  forms.push(Buffer.from(words, "utf16le"));
  const found: string[] = [];
  let looked = 0;
  const look = async (name: string, bytes: Buffer): Promise<void> => {
    looked++;
    if (forms.some((form) => bytes.includes(form))) found.push(name);
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) return look(`${name}, unpacked`, gunzipSync(bytes));
    if (!looksLikeZip(bytes)) return;
    const copy = path.join(aside, String(looked));
    await writeFile(copy, bytes);
    const zip = await openZipFile(copy, ALL);
    try {
      for (const inside of zip.entries.keys()) await look(`${name}: ${inside}`, await zip.read(inside));
    } finally {
      await zip.close();
    }
  };
  // What is mine on the disk, and was there as it is before ShowSteward did anything, is none of its.
  const { now, before } = await (await world.disk()).everything().catch(() => ({ now: new Map<string, Buffer>(), before: new Map<string, Buffer>() }));
  for (const [file, bytes] of now) if (!before.get(file)?.equals(bytes)) await look(path.relative(root, file), bytes);
  for (const folder of ["data", "computer"])
    for (const one of await readdir(path.join(root, folder), { recursive: true, withFileTypes: true }).catch(() => []))
      if (one.isFile()) await look(path.relative(root, path.join(one.parentPath, one.name)), await readFile(path.join(one.parentPath, one.name)));
  if (looked === 0) throw new Error("ShowSteward has written no files at all");
  return found;
}
