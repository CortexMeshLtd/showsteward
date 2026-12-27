/**
 * Album pictures, in `<data>/music/art`. A picture from a file is kept under what is in it, so the
 * twelve tracks of an album share one; a large one is made smaller first. Pictures that live
 * elsewhere (Plex) are fetched the first time a page shows them, by whoever registered their prefix,
 * so no address or token is ever part of a key.
 *
 * The overlay server serves them at /music-art/<key>. Any program on this PC can ask for a key: it
 * only ever reaches a file in this folder, or the loader that knows that prefix.
 */
import { createHash } from "node:crypto";
import { mkdir, open, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { bufferSource, sniffMedia } from "../assets/index.js";
import type { AssetFile } from "../overlay-server/index.js";
import type { Clock, Logger } from "../ports/index.js";
import type { LibraryArtwork } from "./types.js";

export interface ArtworkDeps {
  dir: string;
  /** Makes a picture fit ART_SIDE as a JPEG; null when it can't. */
  shrink: (picture: Uint8Array) => Promise<Uint8Array | null>;
  clock: Clock;
  logger: Logger;
}

export interface ArtworkStore extends LibraryArtwork {
  /** For the overlay server. */
  resolve(key: string): Promise<AssetFile | null>;
  /** Deletes pictures nothing uses any more. `used`: every key in the library. */
  sweep(used: readonly string[]): Promise<void>;
}

/** The longest side kept. The now-playing card and the album page show it at 300 at most, on a screen at 200%. */
export const ART_SIDE = 600;
const MAX_IN = 30 * 1024 * 1024;
/** A picture this small is kept as it is, whatever its size in pixels. */
const SMALL = 120 * 1024;
const FAILED_FOR_MS = 60_000;
const LOADS_AT_ONCE = 4;
const UNUSED_FOR_MS = 24 * 60 * 60_000;

const OWN = "art";
const PREFIX = /^[a-z][a-z0-9]{0,15}$/;
const KEY = /^([a-z][a-z0-9]{0,15})-[A-Za-z0-9_.~-]{1,200}$/;
const hash = (data: string | Uint8Array): string => createHash("sha256").update(data).digest("hex").slice(0, 32);

/** Keys are told apart by capitals, which files on Windows and a Mac are not. */
const fileFor = (key: string): string => (key.startsWith(`${OWN}-`) ? key : `${key.slice(0, key.indexOf("-"))}-${hash(key)}`);

function typeOf(head: Uint8Array): string | null {
  const b = Buffer.from(head.buffer, head.byteOffset, head.byteLength);
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b.toString("latin1", 1, 4) === "PNG") return "image/png";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  if (b.toString("latin1", 0, 4) === "GIF8") return "image/gif";
  return null;
}

export function createArtwork(deps: ArtworkDeps): ArtworkStore {
  const log = deps.logger.child("music-art");
  const loaders = new Map<string, (key: string) => Promise<Uint8Array | null>>();
  const working = new Map<string, Promise<boolean>>();
  const failed = new Map<string, number>();
  const waiting: (() => void)[] = [];
  let loads = 0;
  let temps = 0;
  const nowMs = (): number => deps.clock.now().getTime();

  const exists = (name: string): Promise<boolean> =>
    stat(path.join(deps.dir, name)).then(
      (found) => found.isFile() && found.size > 0,
      () => false,
    );

  /** Checks, shrinks and writes one picture. false: it is not a picture. */
  async function keep(name: string, bytes: Uint8Array): Promise<boolean> {
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_IN || !typeOf(bytes)) return false;
    const sniffed = await sniffMedia(bufferSource(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)));
    const side = sniffed.ok ? Math.max(sniffed.facts.width ?? 0, sniffed.facts.height ?? 0) : 0;
    // One the app's own reader can't read may still be one FFmpeg can; if not, it is left out.
    const small = sniffed.ok && (bytes.byteLength <= SMALL || (side <= ART_SIDE && bytes.byteLength <= 4 * SMALL));
    const kept = small ? bytes : ((await deps.shrink(bytes)) ?? (sniffed.ok ? bytes : null));
    if (!kept) return false;
    await mkdir(deps.dir, { recursive: true });
    const temp = path.join(deps.dir, `.${name}.${process.pid}.${++temps}`);
    try {
      await writeFile(temp, kept);
      await rename(temp, path.join(deps.dir, name));
    } catch (err) {
      await rm(temp, { force: true }).catch(() => undefined);
      // Two asking for the same one at once: the other got there first.
      if (!(await exists(name))) throw err;
    }
    return true;
  }

  /** One run for each picture, however many ask. */
  function once(name: string, run: () => Promise<boolean>): Promise<boolean> {
    let job = working.get(name);
    if (!job) {
      job = run().finally(() => working.delete(name));
      working.set(name, job);
    }
    return job;
  }

  async function inTurn<T>(run: () => Promise<T>): Promise<T> {
    if (loads >= LOADS_AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
    loads++;
    try {
      return await run();
    } finally {
      loads--;
      waiting.shift()?.();
    }
  }

  return {
    async put(bytes) {
      const key = `${OWN}-${hash(bytes)}`;
      const ok = await once(key, async () => (await exists(key)) || (await keep(key, bytes)));
      return ok ? key : null;
    },

    later(prefix, load) {
      if (!PREFIX.test(prefix) || prefix === OWN) throw new Error(`"${prefix}" can't be used for pictures`);
      loaders.set(prefix, load);
      return () => {
        if (loaders.get(prefix) === load) loaders.delete(prefix);
      };
    },

    async resolve(key) {
      const prefix = KEY.exec(key)?.[1];
      if (!prefix) return null;
      const name = fileFor(key);
      if (!(await exists(name))) {
        let notNow = false;
        const load = loaders.get(prefix);
        if (!load || nowMs() < (failed.get(key) ?? 0)) return null;
        const ok = await once(name, () =>
          inTurn(async () => {
            const bytes = await load(key);
            // "Not now" (Plex is offline) is asked again the next time; what broke, or is no picture, after a while.
            notNow = bytes === null;
            return bytes !== null && (await keep(name, bytes));
          }),
        ).catch((err: unknown) => {
          log.info("a picture could not be fetched", { prefix, error: err });
          return false;
        });
        if (!ok) {
          if (notNow) return null;
          if (failed.size > 1000) failed.clear();
          failed.set(key, nowMs() + FAILED_FOR_MS);
          return null;
        }
      }
      const file = path.join(deps.dir, name);
      const handle = await open(file, "r").catch(() => null);
      if (!handle) return null;
      try {
        const head = Buffer.alloc(16);
        await handle.read(head, 0, 16, 0);
        const contentType = typeOf(head);
        return contentType ? { root: deps.dir, file, contentType, immutable: prefix === OWN } : null;
      } finally {
        await handle.close();
      }
    },

    async sweep(used) {
      const names = await readdir(deps.dir).catch(() => []);
      const wanted = new Set(used.map(fileFor));
      let gone = 0;
      for (const name of names) {
        if (wanted.has(name)) continue;
        const file = path.join(deps.dir, name);
        const found = await stat(file).catch(() => null);
        if (!found?.isFile() || nowMs() - found.mtimeMs < UNUSED_FOR_MS) continue;
        await rm(file, { force: true }).then(
          () => gone++,
          () => undefined,
        );
      }
      if (gone > 0) log.info("unused album pictures deleted", { count: gone });
    },
  };
}
