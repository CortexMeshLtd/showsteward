/**
 * createOverlayServer: the loopback HTTP and WebSocket server that OBS browser sources load.
 * Binds 127.0.0.1 only. Wires the pure parts (access, routes, range, files) and the hub to real
 * sockets. Does no work until start().
 */
import { createServer, type IncomingMessage, type Server } from "node:http";
import path from "node:path";
import type { Duplex } from "node:stream";
import {
  LOOK_MOUNT,
  MUSIC_FEED_PATH,
  MUSIC_PAGE_MAX_INBOUND_BYTES,
  OVERLAY_MAX_INBOUND_BYTES,
  OVERLAY_MAX_OUTBOUND_BYTES,
  PAGE_KEY_PARAM,
  type Result,
  type LookChatLine,
  type MixerPageLink,
  type StreamEvent,
} from "@showsteward/protocol";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import type { HealthStatus } from "../diagnostics/index.js";
import { silentLogger, systemClock, type Clock, type Logger } from "../ports/index.js";
import { isAllowedHost, isAllowedOrigin, isObsPage, OVERLAY_HOST, saysPageKey } from "./access.js";
import { CHECK_MOUNT, checkPageFiles } from "./check-page.js";
import { OverlayServerError } from "./errors.js";
import type { VirtualFile } from "./files.js";
import { createHttpHandler, type AssetSource } from "./http.js";
import { CLOSE, createHub, type OverlayPageInfo, type PageHandle, type PageSocket } from "./hub.js";
import type { LookSource } from "./look-page.js";
import { ASSETS_SEGMENT, FEED_SEGMENT, MOUNT_NAME, parseTarget } from "./routes.js";
import type { StreamSource } from "./streams.js";

/** Default port. 4777 and 4778 belong to V1 (Intermission), so it is well away from them. */
export const DEFAULT_OVERLAY_PORT = 8317;
/** Ports tried when the preferred one is taken: the preferred port, then the next ones up. */
export const DEFAULT_PORT_ATTEMPTS = 10;

/** Music pages connected at once: OBS's and the app's own, and one of each coming back before the old one has gone. */
export const MAX_MUSIC_PAGES = 4;

/** A page with an old address is mentioned only after this long: ShowSteward renews the ones it can reach in OBS by itself, in seconds. */
export const OLD_ADDRESS_MS = 60_000;
/** A music page without the key is refused and tries again every few seconds. Not heard of for this long: it has gone. */
const REFUSED_MUSIC_GONE_MS = 30_000;

/** Who is behind /music-feed: the music pages (../music-audio/channel.ts). The server does the access checks (the page key too), sizes and the heartbeat timer. */
export interface MusicFeed {
  /** `obs`: the page is in OBS (its User-Agent says so). */
  attach(socket: PageSocket, from: { readonly obs: boolean }): PageHandle;
  /** Drops pages that missed the last ping or never said who they are, then pings the rest. */
  sweep(): void;
  closeAll(code: number, reason: string): void;
  /** Where the music's page in OBS sends its sound now (decision 81); null: it plays it itself. */
  mixer(link: MixerPageLink): void;
}

/** A folder served under /<name>/. */
export interface OverlayMount {
  /** Lower-case word: "pages", "media", ... ("feed" and "check" are reserved). */
  readonly name: string;
  /** Absolute folder path. */
  readonly dir: string;
  /** Its page connects to a feed, so its address (`pageUrl`) has the page key in it. */
  readonly keyed?: boolean;
}

export interface OverlayServerDeps {
  readonly mounts: readonly OverlayMount[];
  /** Preferred port. 0 picks any free port (tests). Default DEFAULT_OVERLAY_PORT. */
  readonly port?: number;
  /** How many ports to try, counting up from `port`, when one is in use. Default DEFAULT_PORT_ATTEMPTS. */
  readonly portAttempts?: number;
  readonly logger?: Logger;
  readonly clock?: Clock;
  /** Heartbeat period. A page that misses one ping is dropped at the next. Default 15 s. */
  readonly heartbeatMs?: number;
  /** A page must send ready within this. Checked at each heartbeat. Default 10 s. */
  readonly readyTimeoutMs?: number;
  /** Most pages connected at once. Default 32. */
  readonly maxPages?: number;
  /** A page with more queued than this is dropped. Default twice OVERLAY_MAX_OUTBOUND_BYTES. */
  readonly maxBufferedBytes?: number;
  /** Serve the built-in check page at /check/. Default true. */
  readonly checkPage?: boolean;
  /** The media asset store, served at /assets/<id> with ranges and caching. Without it /assets/ is "not found". */
  readonly assets?: AssetSource;
  /** What answers /<name>/<id> from code, by name (streams.ts): music. */
  readonly streams?: Readonly<Record<string, StreamSource>>;
  /** Other things looked up by id and never by a path, served the same way at /<name>/<id>. */
  readonly byId?: Readonly<Record<string, AssetSource>>;
  /** Decision 72: widgets' own looks, at /look/ (look-page.ts). Without it that path is "not found". */
  readonly looks?: LookSource;
  /** The music pages' own channel, at /music-feed. Without it that path is "not found". */
  readonly musicFeed?: MusicFeed;
  /** The page key for the port it got (page-key.ts). Without it no page has one, and none gets what needs it. */
  readonly pageKey?: (port: number) => string;
  /** The overlay page build being served, sent to each page in its hello (hub.ts). */
  readonly pageBuild?: () => string | null;
  /** This run of the Core, sent in the same hello (hub.ts). */
  readonly run?: string;
  /** What a page gets after its state when it is ready (hub.ts). */
  readonly onReady?: (overlay: string) => readonly StreamEvent[];
  /** One of the overlay's pages is ready, or has gone (hub.ts). */
  readonly onPages?: () => void;
  /** A page said how its widgets' looks are doing, or one that had has gone (hub.ts). */
  readonly onLooks?: () => void;
  /**
   * Decision 81: where the pages in OBS send their sound now (Mixer.pageLink), and a listener for when that changes. The address
   * holds a key: it goes to those pages and nowhere else, never into the log or Diagnostics.
   */
  readonly mixerLink?: (page: "alerts" | "music") => MixerPageLink;
  readonly onMixerLink?: (listener: () => void) => () => void;
}

export interface OverlayAddress {
  readonly host: typeof OVERLAY_HOST;
  readonly port: number;
  /** The port asked for. Differs from `port` when that one was taken. */
  readonly requestedPort: number;
  /** True when the server had to move to another port; OBS sources must be pointed at the new one. */
  readonly moved: boolean;
}

export interface OverlayServer {
  /** Binds and starts serving. Throws OverlayServerError "port-unavailable" or "listen-failed". */
  start(): Promise<OverlayAddress>;
  /** Drops every page and stops listening. Safe to call when not running. */
  stop(): Promise<void>;
  /** Where it is listening, or null when stopped. */
  address(): OverlayAddress | null;
  /** http://127.0.0.1:<port>/<mount>/<file>, with the page key for a mount that is `keyed`: never for the log or an assistant (withoutPageKey). */
  pageUrl(mount: string, file?: string): string;
  /** ws://127.0.0.1:<port>/feed. */
  feedUrl(): string;
  /** Replace one overlay's state; ready pages with that name get it now, later ones on ready. */
  publishState(overlay: string, state: unknown): Result<number>;
  /** Send an event to ready pages with that overlay name, or to all ready pages. Never the Studio's preview. */
  publishEvent(event: StreamEvent, overlay?: string): Result<number>;
  /** The made-up chat on the Studio's preview, and the only events it gets (hub.ts). */
  publishPreviewChat(lines: readonly LookChatLine[], again: boolean): void;
  /** Connected pages. Status text came from the page: treat it as untrusted. */
  pages(): OverlayPageInfo[];
  /** The Studio's preview of widgets' looks, which isn't one of them. The same goes for what it says. */
  previews(): OverlayPageInfo[];
  /** How many times OBS has asked for anything here. One that stays the same after a refresh: OBS's own browser has stopped (page-watch.ts). */
  obsAsked(): number;
  /** For diagnostics.registerHealth. Cheap and synchronous. */
  health(): HealthStatus;
}

const RESERVED_MOUNTS = new Set([FEED_SEGMENT, CHECK_MOUNT, ASSETS_SEGMENT, MUSIC_FEED_PATH, LOOK_MOUNT]);

function validateDeps(deps: OverlayServerDeps): void {
  const bad = (message: string) => new OverlayServerError("invalid-config", message);
  const port = deps.port ?? DEFAULT_OVERLAY_PORT;
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw bad(`port ${String(port)} is not a TCP port`);
  const attempts = deps.portAttempts ?? DEFAULT_PORT_ATTEMPTS;
  if (!Number.isInteger(attempts) || attempts < 1) throw bad("portAttempts must be a positive whole number");
  const seen = new Set<string>();
  for (const name of Object.keys(deps.byId ?? {})) {
    if (!MOUNT_NAME.test(name) || RESERVED_MOUNTS.has(name)) throw bad(`"${name}" can't be served by id`);
    seen.add(name);
  }
  for (const mount of deps.mounts) {
    if (!MOUNT_NAME.test(mount.name)) throw bad(`mount name "${mount.name}" must be a lower-case word`);
    if (RESERVED_MOUNTS.has(mount.name)) throw bad(`mount name "${mount.name}" is reserved`);
    if (seen.has(mount.name)) throw bad(`mount name "${mount.name}" is used twice`);
    if (!path.isAbsolute(mount.dir)) throw bad(`mount "${mount.name}" needs an absolute folder path`);
    seen.add(mount.name);
  }
  for (const name of Object.keys(deps.streams ?? {})) {
    if (!MOUNT_NAME.test(name)) throw bad(`stream name "${name}" must be a lower-case word`);
    if (RESERVED_MOUNTS.has(name) || seen.has(name)) throw bad(`stream name "${name}" is taken`);
  }
}

function listenOnce(server: Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (err: Error) => {
      server.off("listening", onListening);
      reject(err);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, OVERLAY_HOST);
  });
}

const errorCode = (err: unknown): string => {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "";
};

function rawToText(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  return (Buffer.isBuffer(data) ? data : Buffer.from(data)).toString("utf8");
}

function refuseUpgrade(socket: Duplex, status: string): void {
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\nX-Content-Type-Options: nosniff\r\n\r\n`);
}

export function createOverlayServer(deps: OverlayServerDeps): OverlayServer {
  validateDeps(deps);
  const logger = (deps.logger ?? silentLogger).child("overlay-server");
  const clock = deps.clock ?? systemClock;
  const requestedPort = deps.port ?? DEFAULT_OVERLAY_PORT;
  const attempts = requestedPort === 0 ? 1 : (deps.portAttempts ?? DEFAULT_PORT_ATTEMPTS);
  const heartbeatMs = deps.heartbeatMs ?? 15_000;
  const maxPages = deps.maxPages ?? 32;

  const keyedMounts = new Set(deps.mounts.filter((m) => m.keyed === true).map((m) => m.name));
  const folders = new Map(deps.mounts.map((m) => [m.name, m.dir] as const));
  const virtual = new Map<string, ReadonlyMap<string, VirtualFile>>();
  if (deps.checkPage ?? true) virtual.set(CHECK_MOUNT, checkPageFiles());

  const mixerLink = (page: "alerts" | "music"): MixerPageLink => deps.mixerLink?.(page) ?? null;
  const hub = createHub({
    clock,
    logger,
    maxBufferedBytes: deps.maxBufferedBytes ?? 2 * OVERLAY_MAX_OUTBOUND_BYTES,
    readyTimeoutMs: deps.readyTimeoutMs ?? 10_000,
    ...(deps.pageBuild ? { pageBuild: deps.pageBuild } : {}),
    ...(deps.run ? { run: deps.run } : {}),
    ...(deps.onReady ? { onReady: deps.onReady } : {}),
    ...(deps.onPages ? { onPages: deps.onPages } : {}),
    ...(deps.onLooks ? { onLooks: deps.onLooks } : {}),
    mixerLink: () => mixerLink("alerts"),
  });

  let running: {
    server: Server;
    wss: WebSocketServer;
    musicWss: WebSocketServer;
    timer: NodeJS.Timeout;
    address: OverlayAddress;
    unlink: () => void;
    pageKey: string | null;
  } | null = null;
  let starting = false;
  /** What a page in OBS that didn't say whose it is gave as its origin, until one of ours connects from there. */
  let refusedInObs: string | null = null;
  let obsAsked = 0;
  const countObs = (req: IncomingMessage): void => {
    if (isObsPage(req.headers["user-agent"])) obsAsked++;
  };
  /** Music pages without the key: since when, and when last. */
  let refusedMusic: { since: number; last: number } | null = null;
  const now = (): number => clock.now().getTime();

  const boundPort = () => running?.address.port ?? -1;

  const asPageSocket = (ws: WebSocket): PageSocket => ({
    send: (data) => ws.send(data),
    get bufferedAmount() {
      return ws.bufferedAmount;
    },
    ping: () => ws.ping(),
    close: (code, reason) => ws.close(code, reason),
    terminate: () => ws.terminate(),
  });

  function attachSocket(ws: WebSocket, attach: (socket: PageSocket) => PageHandle): void {
    const handle = attach(asPageSocket(ws));
    ws.on("message", (data, isBinary) => handle.message(isBinary ? null : rawToText(data)));
    ws.on("pong", () => handle.pong());
    ws.on("close", () => handle.closed());
    // Oversized frames, bad UTF-8 and the like: ws closes the socket itself after this.
    ws.on("error", (err) => logger.info("Overlay page connection error", { code: errorCode(err) || err.name }));
  }

  function onUpgrade(wss: WebSocketServer, musicWss: WebSocketServer, req: IncomingMessage, socket: Duplex, head: Buffer): void {
    socket.on("error", () => socket.destroy());
    const refuse = (why: string, status = "404 Not Found") => {
      logger.debug("Refused a feed connection", { why });
      refuseUpgrade(socket, status);
    };
    if (!isAllowedHost(req.headers.host, boundPort())) return refuse("host");
    const route = parseTarget(req.url).kind;
    const obs = isObsPage(req.headers["user-agent"]);
    const { origin } = req.headers;
    if (!isAllowedOrigin(origin, boundPort())) {
      // One that names another address is some other page. One that names none could be ShowSteward's own, in an OBS that doesn't say.
      if (obs && route === "feed" && (origin === undefined || origin === "null" || origin === "file://")) refusedInObs = origin ?? "none";
      return refuse("origin");
    }
    const { musicFeed } = deps;
    const keyed = saysPageKey(req.headers["sec-websocket-protocol"], running?.pageKey ?? null);
    if (route === "music-feed" && musicFeed) {
      if (!keyed) {
        const at = now();
        refusedMusic = { since: refusedMusic && at - refusedMusic.last < REFUSED_MUSIC_GONE_MS ? refusedMusic.since : at, last: at };
        return refuse("music page without the key");
      }
      if (musicWss.clients.size >= MAX_MUSIC_PAGES) return refuse("too many music pages", "503 Service Unavailable");
      musicWss.handleUpgrade(req, socket, head, (ws) => attachSocket(ws, (page) => musicFeed.attach(page, { obs })));
      return;
    }
    if (route !== "feed") return refuse("path");
    if (hub.pages().length + hub.previews().length >= maxPages) return refuse("too many pages", "503 Service Unavailable");
    if (obs) refusedInObs = null;
    wss.handleUpgrade(req, socket, head, (ws) => attachSocket(ws, (page) => hub.attach(page, { obs, keyed })));
  }

  function base(): string {
    if (!running) throw new OverlayServerError("not-started", "The overlay server is not running");
    return `http://${OVERLAY_HOST}:${running.address.port}`;
  }

  return {
    async start() {
      if (running || starting) throw new OverlayServerError("already-started", "The overlay server is already running");
      starting = true;
      try {
        const server = createServer({ requestTimeout: 30_000, headersTimeout: 10_000, maxHeaderSize: 16 * 1024 });
        server.on(
          "request",
          createHttpHandler({
            port: boundPort,
            folders,
            virtual,
            logger,
            ...(deps.assets ? { assets: deps.assets } : {}),
            ...(deps.streams ? { streams: new Map(Object.entries(deps.streams)) } : {}),
            ...(deps.byId ? { byId: deps.byId } : {}),
            ...(deps.looks ? { looks: deps.looks } : {}),
            mixerLinks: () => [mixerLink("alerts"), mixerLink("music")],
          }),
        );
        server.on("request", countObs);
        server.on("upgrade", countObs);
        const wss = new WebSocketServer({ noServer: true, maxPayload: OVERLAY_MAX_INBOUND_BYTES, perMessageDeflate: false });
        const musicWss = new WebSocketServer({ noServer: true, maxPayload: MUSIC_PAGE_MAX_INBOUND_BYTES, perMessageDeflate: false });
        server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => onUpgrade(wss, musicWss, req, socket, head));

        const tried: number[] = [];
        let port: number | null = null;
        for (let i = 0; i < attempts && requestedPort + i <= 65535; i++) {
          const candidate = requestedPort === 0 ? 0 : requestedPort + i;
          tried.push(candidate);
          try {
            await listenOnce(server, candidate);
            port = (server.address() as { port: number }).port;
            break;
          } catch (err) {
            const code = errorCode(err);
            // EACCES on Windows: the port sits in a range reserved by Hyper-V or another service.
            if (code === "EADDRINUSE" || code === "EACCES") {
              logger.warn("Overlay port unavailable, trying the next one", { port: candidate, code });
              continue;
            }
            throw new OverlayServerError("listen-failed", `Could not listen on ${OVERLAY_HOST}:${candidate} (${code || "unknown error"})`, [
              `port ${candidate}`,
            ]);
          }
        }
        if (port === null) {
          const span = tried.length > 1 ? `${tried[0]}-${tried[tried.length - 1]}` : String(tried[0]);
          throw new OverlayServerError(
            "port-unavailable",
            `Ports ${span} on ${OVERLAY_HOST} are all in use or not allowed`,
            tried.map((p) => `port ${p}`),
          );
        }

        server.on("error", (err) => logger.error("Overlay server error", { error: err }));
        const timer = setInterval(() => {
          hub.sweep();
          deps.musicFeed?.sweep();
        }, heartbeatMs);
        timer.unref();
        const address: OverlayAddress = { host: OVERLAY_HOST, port, requestedPort, moved: requestedPort !== 0 && port !== requestedPort };
        const linkMusic = (): void => {
          if (deps.mixerLink) deps.musicFeed?.mixer(mixerLink("music"));
        };
        linkMusic();
        const unlink =
          deps.onMixerLink?.(() => {
            hub.mixerChanged();
            linkMusic();
          }) ?? (() => undefined);
        running = { server, wss, musicWss, timer, address, unlink, pageKey: deps.pageKey?.(port) ?? null };
        logger.info("Overlay server listening", { host: OVERLAY_HOST, port, requestedPort, moved: address.moved });
        return address;
      } finally {
        starting = false;
      }
    },

    async stop() {
      if (!running) return;
      const { server, wss, musicWss, timer, unlink } = running;
      running = null;
      unlink();
      clearInterval(timer);
      hub.closeAll(CLOSE.goingAway, "server stopping");
      deps.musicFeed?.closeAll(CLOSE.goingAway, "server stopping");
      for (const ws of [...wss.clients, ...musicWss.clients]) ws.terminate();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
      wss.close();
      musicWss.close();
      logger.info("Overlay server stopped");
    },

    address: () => running?.address ?? null,

    pageUrl(mount, file = "") {
      if (!folders.has(mount) && !virtual.has(mount)) throw new OverlayServerError("invalid-config", `No mount named "${mount}"`);
      const rest = file.split("/").map(encodeURIComponent).join("/");
      const key = keyedMounts.has(mount) ? (running?.pageKey ?? null) : null;
      return `${base()}/${mount}/${rest}${key === null ? "" : `?${PAGE_KEY_PARAM}=${key}`}`;
    },

    feedUrl: () => `${base().replace(/^http:/, "ws:")}/${FEED_SEGMENT}`,

    publishState: (overlay, state) => hub.publishState(overlay, state),
    publishEvent: (event, overlay) => hub.publishEvent(event, overlay),
    publishPreviewChat: (lines, again) => hub.publishPreviewChat(lines, again),
    pages: () => hub.pages(),
    previews: () => hub.previews(),
    obsAsked: () => obsAsked,

    health() {
      if (!running) return { state: "failed", reason: "The overlay server is not running, so OBS cannot load overlays" };
      const pages = hub.pages();
      const withErrors = pages.filter((p) => (p.lastStatus?.errors.length ?? 0) > 0);
      if (withErrors.length > 0) {
        const count = `${withErrors.length} overlay page${withErrors.length === 1 ? "" : "s"} reported errors`;
        return { state: "degraded", reason: `${count}: ${withErrors[0]!.lastStatus!.errors[0]}` };
      }
      if (refusedInObs !== null && !pages.some((p) => p.obs)) {
        return {
          state: "degraded",
          reason: `OBS's overlay page can't connect: it gave its address as ${refusedInObs}, not ShowSteward's own. Updating OBS may help`,
        };
      }
      // One ShowSteward can't reach to renew: pasted into another program, or into OBS while ShowSteward isn't connected to it.
      if (running.pageKey !== null) {
        const old = now() - OLD_ADDRESS_MS;
        if (pages.some((p) => p.ready && !p.keyed && Date.parse(p.connectedAt) < old)) {
          return {
            state: "degraded",
            reason:
              "An overlay page has an old address, so it gets no replays, reading aloud or mixer. Copy its address again from the OBS page and paste it there",
          };
        }
        if (refusedMusic && refusedMusic.since < old && now() - refusedMusic.last < REFUSED_MUSIC_GONE_MS) {
          return {
            state: "degraded",
            reason: "A music page has an old address, so it plays nothing. Copy the music page's address again from the OBS page and paste it there",
          };
        }
      }
      const { port, requestedPort, moved } = running.address;
      const ready = pages.filter((p) => p.ready).length;
      const note = moved ? ` (moved from ${requestedPort}, which was in use)` : "";
      return { state: "ok", reason: `Serving on ${OVERLAY_HOST}:${port}${note}, ${ready} page${ready === 1 ? "" : "s"} connected` };
    },
  };
}
