/**
 * Music on this computer, served by id at `/music-files/<id>` (a StreamSource, streams.ts). The library
 * gives one function, `(id) => file`; nothing here knows where a track is.
 *
 * - The address holds an id and nothing else: letters, digits, "-" and "_" only. Never a path or a name:
 *   the server has no key, so any program on this PC can read an address. An id the library does not know
 *   is the same bland 404 as everything else.
 * - The file must be inside the folder the library says it is in, also after links are followed, and is
 *   opened again for each request (files.ts openFileAt).
 */
import { openFileAt } from "./files.js";
import { parseRange } from "./range.js";
import type { StreamAnswer, StreamSource } from "./streams.js";

export interface MusicFile {
  /** The watched folder it must be inside. */
  readonly root: string;
  /** Its whole path. Never sent to a page. */
  readonly file: string;
  /** "audio/mpeg", "audio/flac", ... (contentTypeFor in files.ts knows the usual endings). */
  readonly contentType: string;
}

/** Looks a track up by its id. Null: the library does not know it, or it has gone. */
export type ResolveMusicFile = (id: string) => Promise<MusicFile | null>;

/** What an id may look like. Anything else is "not found" before the library is asked. */
export const MUSIC_FILE_ID = /^[A-Za-z0-9_-]{1,128}$/;

export function musicFileStream(resolve: ResolveMusicFile): StreamSource {
  return async (id, rangeHeader, signal): Promise<StreamAnswer | null> => {
    const found = MUSIC_FILE_ID.test(id) ? await resolve(id) : null;
    const file = found ? await openFileAt(found.root, found.file, found.contentType) : null;
    if (!file) return null;
    const { size, contentType } = file;
    const range = parseRange(rangeHeader, size);
    if (range.kind === "unsatisfiable" || size === 0 || signal.aborted) {
      await file.release();
      if (range.kind !== "unsatisfiable") return { status: 200, headers: { "Content-Type": contentType, "Content-Length": "0" }, body: null };
      return { status: 416, headers: { "Content-Range": `bytes */${size}`, "Content-Length": "0" }, body: null };
    }
    const part = range.kind === "range";
    const { start, end } = part ? range : { start: 0, end: size - 1 };
    return {
      status: part ? 206 : 200,
      headers: {
        "Content-Type": contentType,
        "Accept-Ranges": "bytes",
        "Content-Length": String(end - start + 1),
        ...(part ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
      },
      body: file.stream(start, end),
    };
  };
}
