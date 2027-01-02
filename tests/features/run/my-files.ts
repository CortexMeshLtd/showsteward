/**
 * The files on my computer that a scenario only names, and what I have added of them in Your files. What is in one comes from its
 * name and what the story says of it (media-files.ts).
 */
import path from "node:path";
import type { Asset } from "../../../packages/protocol/src/index.js";
import { MB, mediaFile, type Like } from "./media-files.js";
import type { World } from "./world.js";

const FOLDER = "D:\\My files";

/** "Goat scream", "Plumbo": a scenario leaves the ending out where only the name counts. */
const ENDINGS: readonly (readonly [RegExp, string])[] = [
  [/scream|chime|sound|noise/i, ".ogg"],
  [/^Plumbo$|font/i, ".ttf"],
];
export const withEnding = (name: string): string => (/\.\w{2,5}$/.test(name) ? name : name + (ENDINGS.find(([words]) => words.test(name))?.[1] ?? ".png"));

/** Where they were, of those a story says aren't there any more. */
const gone = new WeakMap<World, ReadonlyMap<string, string>>();
/** On my computer, by this name. The answer: where it really is. */
export async function haveFile(world: World, name: string, like: Like = {}): Promise<string> {
  const disk = await world.disk();
  const place = `${FOLDER}\\${name}`;
  if (like.really === "a folder") return disk.folder(place);
  if (like.really === "deleted a moment ago") {
    const was = await disk.write(place, mediaFile(name));
    await disk.delete(was);
    gone.set(world, new Map(gone.get(world)).set(name, was));
    return was;
  }
  return disk.write(place, mediaFile(like.really ? name : withEnding(name), like));
}
/** The one of that name on my computer, or a new one like that. */
export async function whereIs(world: World, name: string, like: Like = {}): Promise<string> {
  const disk = await world.disk();
  if (Object.keys(like).length > 0) return haveFile(world, name, like);
  return gone.get(world)?.get(name) ?? disk.find(name).catch(() => haveFile(world, name));
}

/** All of mine in Your files, the newest first. */
export const myFiles = async (world: World): Promise<Asset[]> => (await (await world.client()).request("assets.list", { origin: "mine" })).assets;
export async function myFile(world: World, name: string): Promise<Asset> {
  const all = await myFiles(world);
  const found = all.find((one) => one.name === name);
  if (!found) throw new Error(`I have no file "${name}" in Your files. There are: ${all.map((one) => one.name).join(" · ") || "none"}`);
  return found;
}
/** Before the story: it is in Your files, whatever had to be done to it. */
export async function addedFile(world: World, name: string, like: Like = {}): Promise<Asset> {
  const file = await whereIs(world, name, like);
  const added = await world.puts((client) => client.request("assets.import", { path: file, name }));
  if (!added.added) throw new Error(`"${name}" can't be added: ${added.reason}`);
  // I have seen in Add files that it is there, and gone on: what is over isn't in its list any more.
  for (const { id, state } of (await (await world.client()).request("assets.importJobs", {})).jobs)
    if (state === "added") await world.puts((client) => client.request("assets.importDismiss", { id }));
  // Each a moment after the one before it, as a person adds them.
  await world.time.advance(1_000);
  return added.asset;
}
/** Of mine by this name, one of ShowSteward's own, or else a new one of mine: what a story only names. */
export async function fileCalled(world: World, name: string, like: Like = {}): Promise<Asset> {
  const { assets } = await (await world.client()).request("assets.list", {});
  return assets.find((one) => one.name === name) ?? addedFile(world, name, like);
}

/** As many files of mine as this, for a story about how many there can be: only their names count. */
export const manyFiles = (world: World, count: number): Promise<void> =>
  world.keepInstead("assets", (data) => ({
    ...data,
    items: Array.from({ length: count }, (_, i) => ({
      ...{ id: `${i.toString(16).padStart(32, "0")}.png`, name: `Picture ${i + 1}.png`, kind: "image", format: "png", bytes: 1_000 },
      ...{ width: 64, height: 64, durationMs: null, alpha: false, streamSafety: "unchecked", addedAt: world.time.now() - i * 1_000 },
    })),
  }));

/** "3840 by 2160", "a MOV of 48 MB", "see-through": what a table says a file is like. */
const WHAT: Record<string, (is: string) => Like> = {
  Really: (really) => ({ really }),
  Format: (really) => ({ really }),
  Length: (is) => ({ length: Number.parseFloat(is) * (/min/.test(is) ? 60_000 : 1_000) }),
  Size: (is) => ({ size: sizeOf(is) }),
  Picture: (is) => {
    const [, width, height] = /^(\d+) by (\d+)$/.exec(is) ?? [];
    return { width: Number(width), height: Number(height) };
  },
  Background: (is) => ({ alpha: is === "see-through" }),
  // As a phone stores it: on its side, with a note to turn it.
  Filmed: () => ({ width: 1_920, height: 1_080, turned: true }),
};
export const sizeOf = (is: string): number => {
  const [, amount = "", unit = ""] = /^([\d.]+) (KB|MB)$/.exec(is) ?? [];
  if (!amount) throw new Error(`"${is}" is no size`);
  return Math.round(Number(amount) * (unit === "MB" ? MB : 1024));
};
export const likeThis = (rows: readonly Record<string, string>[]): Like =>
  Object.assign(
    {},
    ...rows.map(({ what = "", is = "" }) => {
      const reads = WHAT[what];
      if (!reads) throw new Error(`Say what "${what}" of a file is, in run/my-files.ts. There are: ${Object.keys(WHAT).join(" · ")}`);
      return reads(is);
    }),
  ) as Like;
/** One of a table of files: name, kind, size. */
export const likeRow = ({ kind, size }: Record<string, string>): Like => ({ ...(kind ? { really: kind } : {}), ...(size ? { size: sizeOf(size) } : {}) });

const FORMATS: Partial<Record<Asset["format"], string>> = { webm: "WebM", webp: "WebP", woff2: "WOFF2" };
/** The same table, of one in Your files. */
const IS: Record<string, (file: Asset) => string> = {
  Format: ({ format }) => FORMATS[format] ?? format.toUpperCase(),
  Length: ({ durationMs }) => `${(durationMs ?? 0) / 1_000} s`,
  Picture: ({ width, height }) => `${width} by ${height}`,
  Background: ({ alpha }) => (alpha ? "see-through" : "solid"),
  Filmed: ({ width, height }) => (Number(height) > Number(width) ? "upright" : "on its side"),
};
export function whatItIs(file: Asset, what: string): string {
  const reads = IS[what];
  if (!reads) throw new Error(`Say what "${what}" of a file in Your files is, in run/my-files.ts. There are: ${Object.keys(IS).join(" · ")}`);
  return reads(file);
}
/** Where the file itself is, that ShowSteward gives the overlay. */
export const keptAt = async (world: World, id: string): Promise<string> =>
  path.join(world.options.dataRoot ?? path.join(await world.dir(), "data"), "media", "assets", id);
