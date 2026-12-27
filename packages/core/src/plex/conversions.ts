/**
 * Tracks a browser can't play (ALAC, WMA and others), converted to MP3 by the Plex server as they play
 * (trial: `/music/:/transcode/universal/start.mp3`).
 *
 * The limit the trial found: the server sends the MP3 as it makes it, with no length and no ranges, so
 * on its own it can't be skipped in. So what arrives is kept in a file here. Until it is all here, a
 * player gets it from the start as it comes; once it is, the same address has a length and ranges.
 * A short wait at the start means most tracks are whole before they are asked for.
 */
import { randomUUID } from "node:crypto";
import { open, mkdir, rm, type FileHandle } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import type { Logger } from "../ports/index.js";
import { failureForStatus, PlexCallError } from "./api.js";

/** How long a player waits for a whole file before it is given what there is. */
export const WHOLE_FILE_WAIT_MS = 2_000;
/** How long a skip waits for the rest to arrive. */
export const SKIP_WAIT_MS = 60_000;
/** Converted tracks kept: the one playing, the one fading in, and the one before for Previous. */
export const KEPT = 3;
/** No track is this large as MP3 (more than three hours at the highest rate). A server that never stops sending must not fill the disk. */
export const MAX_CONVERTED_BYTES = 500 * 1024 * 1024;

export interface Conversion {
  /** Bytes so far. */
  readonly size: number;
  readonly done: boolean;
  readonly error: PlexCallError | null;
  /** Resolves when it is whole or has failed, or after `ms`. */
  settled(ms: number, signal?: AbortSignal): Promise<void>;
  /** Resolves once there is sound to send, or it has failed. */
  begun(): Promise<void>;
  /** Bytes from `start` to `end` (the last one included); without `end`, all of it as it arrives. */
  read(start: number, end?: number): Readable;
}

interface Kept extends Conversion {
  id: string;
  drop(): Promise<void>;
}

export interface Conversions {
  /** Clears what an earlier run left behind. */
  start(): Promise<void>;
  /** The one for `id`, started now if need be. A failed one is started again. */
  get(id: string, request: (signal: AbortSignal) => Promise<Response>): Conversion;
  /** Forgets every track (signed out, another server). */
  clear(): void;
  stop(): Promise<void>;
}

export function createConversions(deps: { dir: string; logger: Logger; maxBytes?: number }): Conversions {
  const maxBytes = deps.maxBytes ?? MAX_CONVERTED_BYTES;
  const kept: Kept[] = [];

  function begin(id: string, request: (signal: AbortSignal) => Promise<Response>): Kept {
    const file = path.join(deps.dir, `${randomUUID()}.mp3`);
    const stopper = new AbortController();
    const waiting = new Set<() => void>();
    let handle: FileHandle | null = null;
    let readers = 0;
    let dropped = false;
    let size = 0;
    let done = false;
    let error: PlexCallError | null = null;
    const tell = (): void => {
      for (const wake of [...waiting]) wake();
    };
    const changed = (): Promise<void> =>
      new Promise((resolve) => {
        const wake = (): void => {
          waiting.delete(wake);
          resolve();
        };
        waiting.add(wake);
      });
    const over = (): boolean => done || error !== null;
    const tidy = async (): Promise<void> => {
      if (!dropped || readers > 0 || !over() || !handle) return;
      const closing = handle;
      handle = null;
      await closing.close().catch(() => undefined);
      await rm(file, { force: true, maxRetries: 3 }).catch(() => undefined);
    };

    const run = (async () => {
      try {
        await mkdir(deps.dir, { recursive: true });
        handle = await open(file, "w+");
        const response = await request(stopper.signal);
        if (!response.ok || !response.body) {
          await response.body?.cancel().catch(() => undefined);
          throw new PlexCallError(failureForStatus(response.status), response.status);
        }
        // Anything but sound (an error page) is not played.
        if (!/^audio\//i.test(response.headers.get("content-type") ?? "")) {
          await response.body.cancel().catch(() => undefined);
          throw new PlexCallError("unreadable", response.status);
        }
        for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
          if (size + chunk.length > maxBytes) {
            dropped = true; // the file goes at once, not when other tracks push it out
            throw new PlexCallError("unreadable", response.status);
          }
          let at = 0;
          while (at < chunk.length) at += (await handle.write(chunk, at, chunk.length - at, size + at)).bytesWritten;
          size += chunk.length;
          tell();
        }
        if (size === 0) throw new PlexCallError("unreadable", response.status);
        done = true;
      } catch (err) {
        error = err instanceof PlexCallError ? err : new PlexCallError(stopper.signal.aborted ? "network" : "server");
        if (!stopper.signal.aborted) deps.logger.info("Plex did not convert a track", { failure: error.failure, status: error.status, received: size });
      } finally {
        tell();
        await tidy();
      }
    })();

    async function* bytes(start: number, end: number | undefined): AsyncGenerator<Buffer> {
      readers++;
      try {
        let at = start;
        while (end === undefined || at <= end) {
          if (at >= size) {
            if (done) return;
            // The player asks again when a stream breaks; ending quietly would cut the track short as if it were over.
            if (error) throw error;
            await changed();
            continue;
          }
          if (!handle) throw new PlexCallError("network");
          const want = Math.min(64 * 1024, (end === undefined ? size : Math.min(size, end + 1)) - at);
          const { bytesRead, buffer } = await handle.read(Buffer.allocUnsafe(want), 0, want, at);
          if (bytesRead === 0) throw new PlexCallError("network");
          at += bytesRead;
          yield buffer.subarray(0, bytesRead);
        }
      } finally {
        readers--;
        await tidy();
      }
    }

    return {
      id,
      get size() {
        return size;
      },
      get done() {
        return done;
      },
      get error() {
        return error;
      },
      async settled(ms, signal) {
        const until = AbortSignal.timeout(ms);
        const limit = signal ? AbortSignal.any([until, signal]) : until;
        while (!over() && !limit.aborted) {
          await Promise.race([
            changed(),
            new Promise<void>((resolve) => {
              if (limit.aborted) resolve();
              else limit.addEventListener("abort", () => resolve(), { once: true });
            }),
          ]);
        }
      },
      async begun() {
        while (!over() && size === 0) await changed();
      },
      read: (start, end) => Readable.from(bytes(start, end), { objectMode: false }),
      async drop() {
        dropped = true;
        stopper.abort();
        await run;
        await tidy();
      },
    };
  }

  return {
    async start() {
      await rm(deps.dir, { recursive: true, force: true, maxRetries: 3 });
    },
    get(id, request) {
      const at = kept.findIndex((k) => k.id === id);
      const found = at === -1 ? undefined : kept[at];
      if (found && !found.error) {
        kept.splice(at, 1);
        kept.push(found);
        return found;
      }
      if (found) {
        kept.splice(at, 1);
        void found.drop();
      }
      const made = begin(id, request);
      kept.push(made);
      while (kept.length > KEPT) void kept.shift()?.drop();
      return made;
    },
    clear() {
      for (const k of kept.splice(0)) void k.drop();
    },
    async stop() {
      await Promise.all(kept.splice(0).map((k) => k.drop()));
      await rm(deps.dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
    },
  };
}
