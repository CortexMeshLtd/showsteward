import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { silentLogger, systemClock } from "../ports/index.js";
import { createArtwork } from "./artwork.js";

/** A PNG that says it is this large. */
function png(width: number, height: number): Buffer {
  const dot = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  dot.writeUInt32BE(width, 16);
  dot.writeUInt32BE(height, 20);
  return dot;
}

let root: string;
let dir: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "showsteward-art-"));
  dir = path.join(root, "art");
  await mkdir(dir);
});
afterEach(() => rm(root, { recursive: true, force: true }));

const make = (shrink: (picture: Uint8Array) => Promise<Uint8Array | null> = () => Promise.resolve(null)) =>
  createArtwork({ dir, shrink, clock: systemClock, logger: silentLogger });

it("keeps one copy of the same picture, makes a large one smaller, and refuses what is not a picture", async () => {
  const large = Buffer.concat([png(3000, 3000), Buffer.alloc(200_000)]);
  const small = png(300, 300);
  let shrunk = 0;
  const art = make(() => {
    shrunk++;
    return Promise.resolve(small);
  });
  const [a, b] = await Promise.all([art.put(large), art.put(large)]);
  expect(a).toMatch(/^art-[0-9a-f]{32}$/);
  expect(b).toBe(a);
  expect(shrunk).toBe(1);
  const found = await art.resolve(a ?? "");
  expect(found).toMatchObject({ root: dir, contentType: "image/png", immutable: true });
  expect(await readFile(found?.file ?? "")).toEqual(small);
  expect(await art.put(Buffer.from("not a picture"))).toBeNull();
  expect(await readdir(dir)).toHaveLength(1);
});

it("never reaches outside its folder", async () => {
  await writeFile(path.join(root, "secret.png"), png(1, 1));
  const art = make();
  // The two after the first would come out at that file.
  for (const key of ["../secret.png", "art-/../../secret.png", "art-\\..\\..\\secret.png", "art-../../x", "art", "", "C:\\x", "art-", "unknown-1"])
    expect(await art.resolve(key), key).toBeNull();
  const own = (await art.put(png(1, 1))) ?? "";
  expect((await art.resolve(own))?.file).toBe(path.join(dir, own));
});

it("fetches a picture that lives elsewhere once, keeps it, asks again after 'not now', and leaves a failed one for a while", async () => {
  const art = make();
  let asked = 0;
  let online = false;
  const stop = art.later("plex", (key) => {
    asked++;
    if (key === "plex-9") return Promise.reject(new Error("no such picture"));
    return Promise.resolve(online ? png(10, 10) : null);
  });
  expect(await art.resolve("plex-1_2")).toBeNull();
  online = true;
  asked = 0;
  const [one, two] = await Promise.all([art.resolve("plex-1_2"), art.resolve("plex-1_2")]);
  expect(one?.file).toBe(two?.file);
  expect(asked).toBe(1);
  expect(await art.resolve("plex-9")).toBeNull();
  expect(await art.resolve("plex-9")).toBeNull();
  expect(asked).toBe(2);
  stop();
  // Plex is off: what was fetched before is still shown.
  expect(await art.resolve("plex-1_2")).not.toBeNull();
});

it("deletes pictures nothing uses, when they are a day old", async () => {
  const art = make();
  const keys = [await art.put(png(1, 1)), await art.put(png(2, 2)), await art.put(png(3, 3))].map((key) => key ?? "");
  const old = new Date(Date.now() - 2 * 24 * 60 * 60_000);
  for (const key of keys.slice(0, 2)) await utimes(path.join(dir, key), old, old);
  await mkdir(path.join(dir, "folder"));
  await art.sweep([keys[0] ?? ""]);
  expect((await readdir(dir)).sort()).toEqual([keys[0], keys[2], "folder"].sort());
});
