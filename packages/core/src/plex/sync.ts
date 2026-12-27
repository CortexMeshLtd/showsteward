/**
 * Reading Plex libraries into the shared music library. The first read goes page by page and carries
 * on where it stopped; after that only what changed is asked for. Nothing here waits for playing, and
 * playing never waits for it.
 *
 * Asking for changes uses Plex's `sort`, which the trial did not try. So it is not trusted: rows that
 * do not come back newest first, or a count that does not add up afterwards, mean a full read, which
 * uses only what the trial proved.
 */
import type { LibraryWriter } from "../music-library/index.js";
import { pageOf, type CallOptions } from "./api.js";
import type { PlexLibraryRecord } from "./area.js";
import { readTrack, type ReadTrack } from "./tracks.js";

/** Tracks asked for at once. The trial read 3,000 in under a second; smaller pages show progress and never hold the Core up. */
export const PAGE_SIZE = 500;
/** More changes than this and a full read is as quick. */
const MAX_CHANGED_PAGES = 10;

const TRACK = 10;
const ARTIST = 8;
const ALBUM = 9;

export interface SyncDeps {
  json(path: string, options?: CallOptions): Promise<unknown>;
  server: string;
  /** Signs artwork keys. */
  secret: string;
  writer: LibraryWriter;
  /** False when this read is no longer wanted: another server, signed out, left out, offline. */
  wanted(): boolean;
  record(): PlexLibraryRecord;
  save(change: Partial<PlexLibraryRecord>): void;
  /** How far a full read is. */
  progress(done: number, total: number): void;
  /** Track ids read since a full read began at the top; null when it was carried on from an earlier run. */
  seen: { ids: Set<string> | null };
  now(): number;
}

const all = (key: string): string => `/library/sections/${key}/all`;

/** How many tracks, artists and albums a library has (trial: a page of no rows gives the total). W-13 shows the albums. */
export async function countLibrary(json: SyncDeps["json"], key: string): Promise<{ tracks: number; artists: number; albums: number }> {
  const total = async (type: number): Promise<number> =>
    pageOf(await json(all(key), { query: { type, "X-Plex-Container-Start": 0, "X-Plex-Container-Size": 0 } })).total;
  return { tracks: await total(TRACK), artists: await total(ARTIST), albums: await total(ALBUM) };
}

/** Thrown by a read that is no longer wanted. */
export class SyncStopped extends Error {}

const newestOf = (tracks: readonly ReadTrack[], from: number): number => tracks.reduce((max, t) => Math.max(max, t.changed), from);
const breath = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

async function fullRead(deps: SyncDeps): Promise<void> {
  const { key, complete, done } = deps.record();
  let start = complete ? 0 : done;
  if (start === 0) {
    deps.seen.ids = new Set();
    deps.save({ complete: false, done: 0, newest: 0 });
  }
  let firstTotal: number | null = null;
  for (;;) {
    const { items, total } = pageOf(
      await deps.json(all(key), { query: { type: TRACK, "X-Plex-Container-Start": start, "X-Plex-Container-Size": PAGE_SIZE }, timeoutMs: 30_000 }),
    );
    if (!deps.wanted()) throw new SyncStopped();
    firstTotal ??= total;
    const read = items.map((row) => readTrack(row, deps.server, deps.secret)).filter((t) => t !== null);
    if (read.length > 0) deps.writer.upsert(read.map((t) => t.track));
    for (const { track } of read) deps.seen.ids?.add(track.id);
    start += items.length;
    const newest = newestOf(read, deps.record().newest);
    if (items.length === 0 || start >= total) {
      const seen = deps.seen.ids;
      // What was not seen has gone, but only from a read of the whole library during which nothing moved.
      if (seen && total === firstTotal) {
        const gone = deps.writer.ids().filter((id) => !seen.has(id));
        if (gone.length > 0) deps.writer.remove(gone);
      }
      deps.seen.ids = null;
      const unread = Math.max(0, total - deps.writer.ids().length);
      deps.save({ complete: true, done: total, total, tracks: total, newest, unread, syncedAt: deps.now() });
      // Carried on from before a restart: what moved meanwhile may have been missed, and the count says so.
      if (seen === null && deps.writer.ids().length !== total) await fullRead(deps);
      return;
    }
    deps.save({ done: start, total, tracks: total, newest });
    deps.progress(start, total);
    await breath();
    if (!deps.wanted()) throw new SyncStopped();
  }
}

/** Only what changed since the last read. False: it can't be told, so a full read is needed. */
async function readChanges(deps: SyncDeps): Promise<boolean> {
  const { key, newest, unread } = deps.record();
  const changed: ReadTrack[] = [];
  let previous = Infinity;
  let total = 0;
  let caughtUp = false;
  for (let page = 0; !caughtUp; page++) {
    if (page === MAX_CHANGED_PAGES) return false;
    const answer = pageOf(
      await deps.json(all(key), {
        query: { type: TRACK, sort: "updatedAt:desc", "X-Plex-Container-Start": page * PAGE_SIZE, "X-Plex-Container-Size": PAGE_SIZE },
        timeoutMs: 30_000,
      }),
    );
    if (!deps.wanted()) throw new SyncStopped();
    total = answer.total;
    for (const row of answer.items) {
      const read = readTrack(row, deps.server, deps.secret);
      if (!read) continue;
      if (read.changed > previous) return false; // not in the order asked for
      previous = read.changed;
      if (read.changed < newest) caughtUp = true;
      else changed.push(read);
    }
    if (answer.items.length === 0 || (page + 1) * PAGE_SIZE >= total) caughtUp = true;
  }
  if (changed.length > 0) deps.writer.upsert(changed.map((t) => t.track));
  if (total - deps.writer.ids().length !== unread) return false; // some have gone
  deps.save({ total, done: total, tracks: total, newest: newestOf(changed, newest), syncedAt: deps.now() });
  return true;
}

/** Brings one library up to date. Throws PlexCallError when the server stops answering, SyncStopped when no longer wanted. */
export async function syncLibrary(deps: SyncDeps): Promise<void> {
  const { done, total, unread } = deps.record();
  // The shared library was made again from nothing (it can always be): its Plex part is read again too.
  if (done > 0 && total > unread && deps.writer.ids().length === 0) deps.save({ complete: false, done: 0 });
  if (deps.record().complete && (await readChanges(deps))) return;
  await fullRead(deps);
}
