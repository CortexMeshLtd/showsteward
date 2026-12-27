/**
 * The HTTP side: access checks, routing, conditional requests, ranges and response headers.
 * Every refusal (bad Host, foreign Origin, unknown path, missing file) is the same bland 404, so a
 * caller learns nothing about which check failed.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { MixerPageLink } from "@showsteward/protocol";
import type { Logger } from "../ports/index.js";
import { fromOwnPage, isAllowedHost, isAllowedOrigin, OVERLAY_HOST } from "./access.js";
import { openFile, openFileAt, representVirtual, type Representation, type VirtualFile } from "./files.js";
import { isLookFont, isLookScript, lookCsp, lookFrameSource, lookHtml, lookTarget, type LookSource } from "./look-page.js";
import { parseRange } from "./range.js";
import { ASSETS_SEGMENT, parseTarget } from "./routes.js";
import { respondWithStream, type StreamSource } from "./streams.js";

/** A file found for /assets/<id>. */
export interface AssetFile {
  /** The folder it must be inside, after links are followed. */
  readonly root: string;
  readonly file: string;
  readonly contentType: string;
  /** Content that never changes for this id: browsers may keep it without asking again. */
  readonly immutable: boolean;
}

/** Where /assets/<id> is looked up: the media asset store. The id is opaque here. */
export interface AssetSource {
  resolve(id: string): Promise<AssetFile | null>;
}

export interface HttpHandlerOptions {
  /** The bound port, for the Host and Origin checks and the CSP. */
  readonly port: () => number;
  /** Mount name -> folder on disk. */
  readonly folders: ReadonlyMap<string, string>;
  /** Mount name -> built-in files by name. */
  readonly virtual: ReadonlyMap<string, ReadonlyMap<string, VirtualFile>>;
  /** Serves /assets/<id>; without it that path is "not found". */
  readonly assets?: AssetSource;
  /** Name -> what answers /<name>/<id> (streams.ts). */
  readonly streams?: ReadonlyMap<string, StreamSource>;
  /** Other things served by id, at /<name>/<id> (album pictures). */
  readonly byId?: Readonly<Record<string, AssetSource>>;
  /** Decision 72: widgets' own looks, at /look/ (look-page.ts). */
  readonly looks?: LookSource;
  /** Decision 81: where the pages may send their sound now. */
  readonly mixerLinks?: () => readonly MixerPageLink[];
  readonly logger: Logger;
}

/** The streamer's own assets are named by their content, so a copy never goes stale. */
const IMMUTABLE = "public, max-age=31536000, immutable";

/**
 * Headers on every response. no-referrer keeps local file names out of Referer headers. The resource policy is for a browser that sends
 * no Sec-Fetch-Site: it may not give what it got to another site's page.
 */
const BASE_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
} as const;
/** What a look's frame loads: it has no origin of its own, so to a browser everything it asks for here is another site's. */
const FOR_LOOK_FRAME = { "Cross-Origin-Resource-Policy": "cross-origin" } as const;

/**
 * For overlay pages: only this server's own scripts, styles, images, media, fonts and feed.
 * Inline styles are allowed (layouts position widgets with style attributes); inline scripts,
 * eval, plugins, forms and <base> are not. Both loopback names are listed for the feed because
 * older Chromium does not match ws: against 'self'. No other site may frame a page: framed, it
 * would connect to the feed as one of ours. (OBS opens it on its own, and the app never frames it.)
 * A frame in it may only be a widget's own look (look-page.ts), and can go nowhere else.
 */
export function pageCsp(port: number): string {
  const feed = `ws://${OVERLAY_HOST}:${port} ws://localhost:${port}`;
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    // Twitch's image host, for emotes in the chat widget.
    "img-src 'self' data: blob: https://static-cdn.jtvnw.net",
    "media-src 'self' blob:",
    "font-src 'self'",
    `connect-src 'self' ${feed}`,
    lookFrameSource(port),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join("; ");
}

/**
 * For a script asked for as a worker, which goes by its own policy and not the page's: the one there is has the page's connection to the
 * mixer (decision 81) and needs nothing else. It can't be in the page's policy, which stays as it was when the page loaded: one open
 * in OBS since before the mixer was switched on could never have joined.
 */
export function workerCsp(links: readonly MixerPageLink[]): string {
  const to = new Set(links.flatMap((link) => (link && URL.canParse(link.url) ? [`ws://${new URL(link.url).host}`] : [])));
  return `default-src 'none'; connect-src ${to.size > 0 ? [...to].join(" ") : "'none'"}`;
}

/** For SVG opened on its own: no scripts at all. */
const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox";

export function createHttpHandler(options: HttpHandlerOptions): (req: IncomingMessage, res: ServerResponse) => void {
  const { logger } = options;

  const notFound = (res: ServerResponse, why: string) => {
    logger.debug("Refused a request", { why });
    send(res, 404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }, "Not found");
  };

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const port = options.port();
    if (!isAllowedHost(req.headers.host, port)) return notFound(res, "host");
    // No Origin is normal for navigations and same-origin loads. When a browser does send one
    // (CORS-mode loads such as fonts or fetch), the feed's rule applies.
    const origin = req.headers.origin;
    const route = parseTarget(req.url);
    const look = lookTarget(route);
    // A look's frame has no origin of its own, so its fonts, and nothing else here, may be asked for with "null".
    const lookFont = origin === "null" && isLookFont(look);
    if (origin !== undefined && !lookFont && !isAllowedOrigin(origin, port)) return notFound(res, "origin");
    if (route.kind !== "file") return notFound(res, route.kind === "not-found" ? "path" : "feed without upgrade");
    // The files a look's frame loads are the only ones asked for from outside the page. The frame's own document isn't: the page asks for it.
    const forLook = (look !== null && look.file !== null) || isLookScript(route);
    if (!forLook && !fromOwnPage(req.headers["sec-fetch-site"])) return notFound(res, "asked for by another site");
    if (req.method !== "GET" && req.method !== "HEAD") {
      send(res, 405, { Allow: "GET, HEAD", "Cache-Control": "no-store" });
      return;
    }

    if (look) {
      if (look.file === null) {
        const drawn = options.looks?.document(look.id, look.hash);
        if (!drawn) return notFound(res, "no such look");
        const headers = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": lookCsp(port, look, drawn.type) };
        send(res, 200, headers, lookHtml(drawn), req.method === "HEAD");
        return;
      }
      const found = await options.looks?.file(look.id, look.hash, look.file);
      const file = found ? await openFileAt(found.root, found.file, found.contentType) : null;
      if (!file) return notFound(res, "no such file of a look");
      await respondWithFile(req, res, file, port, "no-cache", { ...FOR_LOOK_FRAME, ...(lookFont ? { "Access-Control-Allow-Origin": "null" } : {}) });
      return;
    }

    const stream = options.streams?.get(route.mount);
    if (stream) {
      const [id] = route.segments;
      if (route.directory || route.segments.length !== 1 || id === undefined) return notFound(res, "no such stream");
      if (!(await respondWithStream(req, res, stream, id, BASE_HEADERS))) notFound(res, "no such stream");
      return;
    }

    let file: Representation | null = null;
    let cacheControl = "no-cache";
    const builtIn = options.virtual.get(route.mount);
    const folder = options.folders.get(route.mount);
    const byId =
      route.mount === ASSETS_SEGMENT ? options.assets : options.byId && Object.hasOwn(options.byId, route.mount) ? options.byId[route.mount] : undefined;
    if (byId || route.mount === ASSETS_SEGMENT) {
      const [id] = route.segments;
      if (!byId || route.directory || route.segments.length !== 1 || id === undefined) return notFound(res, "no such asset");
      const found = await byId.resolve(id);
      if (!found) return notFound(res, "no such asset");
      file = await openFileAt(found.root, found.file, found.contentType);
      if (found.immutable) cacheControl = IMMUTABLE;
    } else if (builtIn) {
      const name = route.directory ? [...route.segments, "index.html"].join("/") : route.segments.join("/");
      const virtual = builtIn.get(name);
      file = virtual ? representVirtual(virtual) : null;
    } else if (folder !== undefined) {
      file = await openFile(folder, route.segments, route.directory);
    }
    if (!file) return notFound(res, "no such file");
    // Not kept: the script stays the same while its policy changes.
    const worker = req.headers["sec-fetch-dest"] === "worker" ? { "Content-Security-Policy": workerCsp(options.mixerLinks?.() ?? []) } : null;
    await respondWithFile(req, res, file, options.port(), worker ? "no-store" : cacheControl, worker ?? (forLook ? FOR_LOOK_FRAME : {}));
  }

  return (req, res) => {
    handle(req, res).catch((err: unknown) => {
      logger.error("Overlay request failed", { error: err });
      if (!res.headersSent) send(res, 500, { "Cache-Control": "no-store" });
      else res.destroy();
    });
  };
}

function send(res: ServerResponse, status: number, headers: Record<string, string | number>, body?: string, headOnly = false): void {
  const length = body === undefined ? 0 : Buffer.byteLength(body);
  res.writeHead(status, { ...BASE_HEADERS, ...headers, "Content-Length": length });
  res.end(headOnly ? undefined : body);
}

function etagMatches(header: string, etag: string): boolean {
  return header
    .split(",")
    .map((tag) => tag.trim().replace(/^W\//, ""))
    .some((tag) => tag === "*" || tag === etag);
}

/** Not modified, by If-None-Match, or by If-Modified-Since when there is no If-None-Match. */
function isNotModified(req: IncomingMessage, file: Representation): boolean {
  const noneMatch = req.headers["if-none-match"];
  if (noneMatch !== undefined) return etagMatches(noneMatch, file.etag);
  const since = req.headers["if-modified-since"];
  if (since === undefined || !file.lastModified) return false;
  const sinceMs = Date.parse(since);
  return Number.isFinite(sinceMs) && Math.floor(file.lastModified.getTime() / 1000) * 1000 <= sinceMs;
}

async function respondWithFile(
  req: IncomingMessage,
  res: ServerResponse,
  file: Representation,
  port: number,
  cacheControl: string,
  more: Record<string, string> = {},
): Promise<void> {
  const headers: Record<string, string | number> = {
    ...BASE_HEADERS,
    ...more,
    "Content-Type": file.contentType,
    ETag: file.etag,
    // A local server: let the browser keep a copy but check it every time (cheap 304s), unless the
    // content can never change for this address (the asset store's own files).
    "Cache-Control": cacheControl,
    "Accept-Ranges": "bytes",
  };
  if (file.lastModified) headers["Last-Modified"] = file.lastModified.toUTCString();
  if (file.contentType.startsWith("text/html")) headers["Content-Security-Policy"] = pageCsp(port);
  else if (file.contentType.startsWith("image/svg+xml")) headers["Content-Security-Policy"] = SVG_CSP;

  if (isNotModified(req, file)) {
    await file.release();
    delete headers["Content-Type"];
    res.writeHead(304, headers);
    res.end();
    return;
  }

  // If-Range: only honour the range when the client's copy is the current one.
  const ifRange = req.headers["if-range"];
  const rangeHeader = ifRange === undefined || (typeof ifRange === "string" && ifRange.trim() === file.etag) ? req.headers.range : undefined;
  const range = parseRange(rangeHeader, file.size);

  if (range.kind === "unsatisfiable") {
    await file.release();
    res.writeHead(416, { ...BASE_HEADERS, "Content-Range": `bytes */${file.size}`, "Content-Length": 0, "Cache-Control": "no-store" });
    res.end();
    return;
  }

  let status = 200;
  let start = 0;
  let end = file.size - 1;
  if (range.kind === "range") {
    status = 206;
    ({ start, end } = range);
    headers["Content-Range"] = `bytes ${start}-${end}/${file.size}`;
  }
  headers["Content-Length"] = end - start + 1;
  res.writeHead(status, headers);

  if (req.method === "HEAD" || file.size === 0) {
    await file.release();
    res.end();
    return;
  }
  const body = file.stream(start, end);
  body.on("error", () => res.destroy());
  res.on("close", () => body.destroy());
  body.pipe(res);
}
