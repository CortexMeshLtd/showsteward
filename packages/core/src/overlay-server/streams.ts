/**
 * A path whose answers come from code, not a folder: `/<name>/<id>`, for music. The source is asked
 * with the id and the player's Range header and gives the whole answer. The id is opaque here.
 *
 * The same rule as for every mount: there is no lock, so an id must not be something a web page could
 * guess, and an answer must never hold an address or a token.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Readable } from "node:stream";

export interface StreamAnswer {
  readonly status: number;
  /**
   * Only Content-Type, Content-Length, Content-Range and Accept-Ranges belong here, and Cache-Control from a
   * source whose answer for an id never changes for a while (chat pictures); without it nothing is kept.
   */
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Readable | null;
}

/** null: no such id. `signal` ends when the player goes away. */
export type StreamSource = (id: string, range: string | undefined, signal: AbortSignal) => Promise<StreamAnswer | null>;

/** Answers one request from `source`. False: no such id, and nothing was sent. */
export async function respondWithStream(
  req: IncomingMessage,
  res: ServerResponse,
  source: StreamSource,
  id: string,
  baseHeaders: Readonly<Record<string, string>>,
): Promise<boolean> {
  const gone = new AbortController();
  res.on("close", () => gone.abort());
  const answer = await source(id, req.headers.range, gone.signal);
  if (!answer) return false;
  const { body } = answer;
  if (gone.signal.aborted) {
    body?.destroy();
    return true;
  }
  res.writeHead(answer.status, { ...baseHeaders, "Cache-Control": "no-store", ...answer.headers });
  if (!body || req.method === "HEAD") {
    body?.destroy();
    res.end();
    return true;
  }
  // A stream that breaks closes the connection, so the player knows it is not the end of the track.
  body.on("error", () => res.destroy());
  res.on("close", () => body.destroy());
  body.pipe(res);
  return true;
}
