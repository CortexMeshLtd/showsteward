/**
 * The sound of a Plex track, for the overlay server's /music-plex/<id>. The player never learns the
 * server's address or the token: it gets an id made up here when the track is about to play, and this
 * side asks the server.
 *
 * A file Chromium can play is passed through as it is, ranges and all. Anything else is converted by
 * the server and kept here while it plays (conversions.ts).
 */
import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import type { ReadableStream as WebStream } from "node:stream/web";
import { parseRange, type StreamAnswer, type StreamSource } from "../overlay-server/index.js";
import { failureForStatus, type PlexFailure } from "./api.js";
import { SKIP_WAIT_MS, WHOLE_FILE_WAIT_MS, type Conversion, type Conversions } from "./conversions.js";
import type { PlexFile } from "./tracks.js";

/** Tracks whose id is remembered. Far more than can be playing or about to. */
const TICKETS = 200;
const SINGLE_RANGE = /^bytes=\d{0,15}-\d{0,15}$/;

interface Ticket {
  id: string;
  trackId: string;
  ratingKey: string;
  file: PlexFile;
}

export interface StreamingDeps {
  /** Asks the server in use, at its address now. Rejects when it can't be reached. */
  open(path: string, options: { query?: Record<string, string>; headers?: Record<string, string>; signal: AbortSignal; timeoutMs: number }): Promise<Response>;
  /** The server answered, and would not give the sound. */
  onRefused(trackId: string, failure: PlexFailure, converting: boolean): void;
  conversions: Conversions;
}

export interface Streaming {
  /** The path a player loads for this track. The same track keeps its id while it is remembered. */
  ticket(trackId: string, ratingKey: string, file: PlexFile): string;
  source: StreamSource;
  /** Forgets every id and cuts off what is playing (signed out, another server). */
  clear(): void;
}

export const MUSIC_PLEX_MOUNT = "music-plex";

const failed = (status = 502): StreamAnswer => ({ status, headers: { "Content-Length": "0" }, body: null });

export function createStreaming(deps: StreamingDeps): Streaming {
  let tickets: Ticket[] = [];
  let current = new AbortController();

  const conversionOf = (ticket: Ticket): Conversion =>
    deps.conversions.get(ticket.id, (signal) =>
      deps.open("/music/:/transcode/universal/start.mp3", {
        // The trial's own request, with a session of its own for each conversion.
        query: {
          path: `/library/metadata/${ticket.ratingKey}`,
          mediaIndex: "0",
          partIndex: "0",
          protocol: "http",
          directPlay: "0",
          directStream: "0",
          audioBitrate: "320",
          session: randomBytes(12).toString("hex"),
          "X-Plex-Client-Profile-Extra": "add-transcode-target(type=musicProfile&context=streaming&protocol=http&container=mp3&audioCodec=mp3)",
        },
        signal,
        timeoutMs: 30_000,
      }),
    );

  async function direct(ticket: Ticket, contentType: string, range: string | undefined, signal: AbortSignal): Promise<StreamAnswer> {
    let response: Response;
    try {
      response = await deps.open(ticket.file.path, { headers: range ? { Range: range } : {}, signal, timeoutMs: 15_000 });
    } catch {
      return failed();
    }
    if (response.status !== 200 && response.status !== 206 && response.status !== 416) {
      await response.body?.cancel().catch(() => undefined);
      deps.onRefused(ticket.trackId, failureForStatus(response.status), false);
      return failed(response.status === 404 ? 404 : 502);
    }
    // The type is the one worked out here, never the server's: a page it sent must not open as a page of ours.
    const headers: Record<string, string> = { "Content-Type": contentType };
    for (const [name, key] of [
      ["Content-Length", "content-length"],
      ["Content-Range", "content-range"],
      ["Accept-Ranges", "accept-ranges"],
    ] as const) {
      const value = response.headers.get(key);
      if (value !== null) headers[name] = value;
    }
    return { status: response.status, headers, body: response.body ? Readable.fromWeb(response.body as WebStream<Uint8Array>) : null };
  }

  async function converted(ticket: Ticket, range: string | undefined, signal: AbortSignal): Promise<StreamAnswer> {
    const conversion = conversionOf(ticket);
    const skipping = range !== undefined && !/^bytes=0-\d*$/.test(range);
    await conversion.settled(skipping ? SKIP_WAIT_MS : WHOLE_FILE_WAIT_MS, signal);
    if (!conversion.done && !conversion.error) {
      // Still arriving. A skip has waited long enough; a player at the start gets it as it comes.
      if (skipping) return failed(503);
      await conversion.begun();
    }
    if (conversion.error) {
      deps.onRefused(ticket.trackId, conversion.error.failure, true);
      return failed();
    }
    const type = { "Content-Type": "audio/mpeg" };
    const read = (start: number, end?: number): Readable => {
      const body = conversion.read(start, end);
      signal.addEventListener("abort", () => body.destroy(), { once: true });
      return body;
    };
    if (!conversion.done) return { status: 200, headers: { ...type, "Accept-Ranges": "none" }, body: read(0) };
    const { size } = conversion;
    const part = parseRange(range, size);
    if (part.kind === "unsatisfiable") return { status: 416, headers: { "Content-Range": `bytes */${size}`, "Content-Length": "0" }, body: null };
    const [start, end] = part.kind === "range" ? [part.start, part.end] : [0, size - 1];
    return {
      status: part.kind === "range" ? 206 : 200,
      headers: {
        ...type,
        "Accept-Ranges": "bytes",
        "Content-Length": String(end - start + 1),
        ...(part.kind === "range" ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
      },
      body: read(start, end),
    };
  }

  return {
    ticket(trackId, ratingKey, file) {
      const known = tickets.find((t) => t.trackId === trackId && t.file.path === file.path);
      const ticket = known ?? { id: randomBytes(16).toString("hex"), trackId, ratingKey, file };
      tickets = [...tickets.filter((t) => t !== known), ticket].slice(-TICKETS);
      // Asked for now, so it is on its way (and often whole) by the time the player loads it.
      if (file.contentType === null) conversionOf(ticket);
      return `/${MUSIC_PLEX_MOUNT}/${ticket.id}`;
    },
    async source(id, range, signal) {
      const ticket = tickets.find((t) => t.id === id);
      if (!ticket) return null;
      const wanted = range !== undefined && SINGLE_RANGE.test(range.trim()) ? range.trim() : undefined;
      const until = AbortSignal.any([signal, current.signal]);
      return ticket.file.contentType === null ? converted(ticket, wanted, until) : direct(ticket, ticket.file.contentType, wanted, until);
    },
    clear() {
      tickets = [];
      current.abort();
      current = new AbortController();
    },
  };
}
