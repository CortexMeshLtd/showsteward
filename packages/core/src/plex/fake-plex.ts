/**
 * A fake Plex for tests: an account service (in place of plex.tv) and any number of servers, each on a
 * free port of 127.0.0.1. Their answers have the shapes the trial recorded from a real server (spike
 * 0.5); calls the trial did not make follow Plex's documentation. It uses nothing of this module's own
 * code, so a wrong idea there is not repeated here (lesson 40).
 */
import { createPublicKey, randomBytes, verify } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo, Socket } from "node:net";

export interface FakePlexTrack {
  ratingKey: string;
  title: string;
  artist: string;
  album: string;
  /** The track's own artist, when not the album's. */
  originalTitle?: string;
  durationMs: number;
  /** "mp3", "flac", "mp4", "ogg", "wav", "asf"... */
  container: string;
  codec: string;
  /** Seconds since 1970, as Plex gives them. */
  addedAt: number;
  updatedAt: number;
  viewCount: number;
  /** What Plex's loudness analysis put on the sound's stream ("loudness", "gain", "albumGain"...). Absent: not analysed. */
  analysis?: Record<string, string | number>;
  /** The file itself. */
  bytes: Buffer;
}

export interface FakePlexPlaylist {
  ratingKey: string;
  title: string;
  smart: boolean;
  items: { playlistItemID: number; ratingKey: string }[];
}

export interface FakePlexSection {
  key: string;
  type: "artist" | "movie" | "photo";
  title: string;
  tracks: FakePlexTrack[];
}

export interface FakePlexServer {
  readonly machineId: string;
  readonly token: string;
  name: string;
  owned: boolean;
  /** The kind its one address is listed as. */
  way: "home" | "outside" | "relay";
  sections: FakePlexSection[];
  playlists: FakePlexPlaylist[];
  /** 503 to everything, as a server does while it starts. */
  starting: boolean;
  /** It answers everything but the sound (403). */
  refusesPlaying: boolean;
  /** 404 for a conversion. */
  cannotConvert: boolean;
  /** A conversion stops in the middle until this has resolved. null: it carries on by itself. */
  convertsRest: Promise<void> | null;
  /** How much of its sound comes before that, in ms. null: half. */
  convertsFirstMs: number | null;
  /** Takes `sort` as asked. false: gives its own order, whatever was asked. */
  sorts: boolean;
  /** Counts a track by itself when told it stopped at the end. */
  countsFromTimeline: boolean;
  /** Playlist changes: "made", "ignored" (200, and nothing changed), or "refused" (403). */
  playlistChanges: "made" | "ignored" | "refused";
  /** Never answers a page of tracks from this one on. null: it answers them all. */
  holdsPagesFrom: number | null;
  /** Says nothing of a single track until this has resolved, and that is asked before it plays. null: it answers at once. */
  tellsOfTrack: Promise<void> | null;
  /** The most tracks it gives at once, however many were asked for. */
  mostAtOnce: number;
  /** "GET /path?query" for every request. */
  readonly requests: string[];
  /** Any token that reached it in an address, which must never happen. */
  readonly tokensInAddresses: string[];
  readonly timeline: { ratingKey: string; state: string; time: number; duration: number }[];
  readonly scrobbled: string[];
  readonly online: boolean;
  /** Cuts every connection and stops listening; `comeBack` listens again on the same port. */
  goAway(): Promise<void>;
  comeBack(): Promise<void>;
  /** It is no longer where it was, and has another address of this kind. */
  moveTo(way: FakePlexServer["way"]): Promise<void>;
  addTracks(section: string, count: number, from?: Partial<FakePlexTrack>): FakePlexTrack[];
}

export interface FakePlexOptions {
  /** Its own clock, for how long a nonce and a short-lived sign-in last. Default: the real one. */
  now?: () => number;
}

export interface FakePlex {
  /** What SHOWSTEWARD_PLEX is set to. */
  readonly url: string;
  readonly servers: FakePlexServer[];
  addServer(options?: Partial<Pick<FakePlexServer, "name" | "owned" | "way">>): Promise<FakePlexServer>;
  /** The streamer approves the sign-in in their browser. */
  approve(): void;
  /** Plex no longer takes any sign-in made so far, and won't renew one: the streamer removed the device, or changed their password. */
  endSignIns(): void;
  /** A sign-in of the older kind, as an older copy of ShowSteward was given: it lasts until the device moves to the short-lived kind. */
  legacyToken(): string;
  /** How long a short-lived sign-in lasts (developer.plex.tv: 7 days). */
  tokenLastsMs: number;
  /** Public keys plex.tv has, by key id, with the client that sent each. */
  readonly keys: ReadonlyMap<string, { clientId: string; x: string }>;
  /** Short-lived sign-ins given, newest last. */
  readonly jwts: readonly string[];
  account: { id: number; username: string };
  /** Seconds a code lasts, as Plex says it. */
  codeLasts: number;
  /** The code the next sign-in is given, in place of its usual one. */
  nextCode: string | null;
  /** Plex has forgotten every code. */
  forgetCodes(): void;
  /** The code of the last sign-in begun, as Plex's page shows it. */
  readonly code: string | null;
  /** The account service. "away": every connection is cut. "silent": it is asked, and never answers. */
  website: "answers" | "away" | "silent";
  /** Times it has renewed a short-lived sign-in. */
  readonly renewed: number;
  /** Statuses for the next calls to the account service, then it answers as usual. 0: cuts the connection. */
  readonly nextFailures: number[];
  readonly requests: string[];
  /** The identifiers ShowSteward has sent. */
  readonly clientIds: Set<string>;
  /** Every token given out, so a test can look for them where they must not be. */
  readonly tokens: string[];
  stop(): Promise<void>;
}

/** Silent MP3 frames (MPEG-1 layer III, 128 kbit/s, 44.1 kHz, 26 ms each), so a real player can play them. */
export function silentMp3(ms: number): Buffer {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x00]);
  return Buffer.concat(Array.from({ length: Math.max(1, Math.ceil(ms / 26.12)) }, () => frame));
}

/** Every track's own file, unless a test gives it another. */
const THREE_SECONDS = silentMp3(3_000);
const PICTURE = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const TYPES: Readonly<Record<string, string>> = {
  mp3: "audio/mpeg",
  flac: "audio/flac",
  mp4: "audio/mp4",
  ogg: "audio/ogg",
  wav: "audio/wav",
  asf: "audio/x-ms-wma",
};

const reply = (res: ServerResponse, status: number, body?: unknown): void => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(body === undefined ? "" : JSON.stringify(body));
};
const header = (req: IncomingMessage, name: string): string => {
  const value = req.headers[name];
  return typeof value === "string" ? value : "";
};

/** An HTTP server that can go away and come back on the same port. */
function host(handle: (req: IncomingMessage, res: ServerResponse, url: URL) => void) {
  let server: Server | null = null;
  let port = 0;
  const sockets = new Set<Socket>();
  return {
    get port() {
      return port;
    },
    get up() {
      return server !== null;
    },
    async start(): Promise<void> {
      if (server) return;
      const made = createServer((req, res) => handle(req, res, new URL(req.url ?? "/", "http://127.0.0.1")));
      made.on("connection", (socket) => {
        sockets.add(socket);
        socket.on("close", () => sockets.delete(socket));
      });
      await new Promise<void>((resolve, reject) => {
        made.once("error", reject);
        made.listen(port, "127.0.0.1", resolve);
      });
      port = (made.address() as AddressInfo).port;
      server = made;
    },
    /** The next start is on another port. */
    forgetPort(): void {
      port = 0;
    },
    async stop(): Promise<void> {
      const going = server;
      server = null;
      if (!going) return;
      await new Promise<void>((resolve) => {
        going.close(() => resolve());
        for (const socket of sockets) socket.destroy();
      });
    },
  };
}

function slice<T>(url: URL, list: readonly T[], most = Infinity): { offset: number; totalSize: number; size: number; rows: readonly T[] } {
  const offset = Number(url.searchParams.get("X-Plex-Container-Start") ?? 0);
  const size = Math.min(most, Number(url.searchParams.get("X-Plex-Container-Size") ?? list.length));
  const rows = list.slice(offset, offset + size);
  return { offset, totalSize: list.length, size: rows.length, rows };
}

function sendFile(req: IncomingMessage, res: ServerResponse, bytes: Buffer, type: string): void {
  const range = /^bytes=(\d+)-(\d*)$/.exec(header(req, "range"));
  if (!range) {
    res.writeHead(200, { "Content-Type": type, "Content-Length": bytes.length, "Accept-Ranges": "bytes" });
    res.end(bytes);
    return;
  }
  const start = Number(range[1]);
  const end = Math.min(range[2] ? Number(range[2]) : bytes.length - 1, bytes.length - 1);
  if (start >= bytes.length) {
    res.writeHead(416, { "Content-Range": `bytes */${bytes.length}` });
    res.end();
    return;
  }
  res.writeHead(206, {
    "Content-Type": type,
    "Content-Length": end - start + 1,
    "Content-Range": `bytes ${start}-${end}/${bytes.length}`,
    "Accept-Ranges": "bytes",
  });
  res.end(bytes.subarray(start, end + 1));
}

const partKey = (t: FakePlexTrack): string => `/library/parts/${t.ratingKey}/${t.updatedAt}/file.${t.container}`;

/** `whole`: the answer about one track, which alone lists the file's streams. */
const trackRow = (t: FakePlexTrack, whole = false): Record<string, unknown> => ({
  ratingKey: t.ratingKey,
  key: `/library/metadata/${t.ratingKey}`,
  type: "track",
  title: t.title,
  grandparentTitle: t.artist,
  parentTitle: t.album,
  ...(t.originalTitle ? { originalTitle: t.originalTitle } : {}),
  index: 1,
  parentIndex: 1,
  duration: t.durationMs,
  addedAt: t.addedAt,
  updatedAt: t.updatedAt,
  ...(t.viewCount > 0 ? { viewCount: t.viewCount } : {}),
  parentThumb: `/library/metadata/${t.ratingKey}/thumb/${t.addedAt}`,
  Media: [
    {
      id: 1,
      duration: t.durationMs,
      bitrate: 320,
      audioCodec: t.codec,
      container: t.container,
      Part: [
        {
          id: 1,
          key: partKey(t),
          size: t.bytes.length,
          container: t.container,
          ...(whole ? { Stream: [{ id: 1, streamType: 2, selected: true, codec: t.codec, index: 0, channels: 2, ...t.analysis }] } : {}),
        },
      ],
    },
  ],
});

let serial = 0;

async function createServerOn(options: { name?: string; owned?: boolean; way?: FakePlexServer["way"]; token: string; tokens: readonly string[] }) {
  const { token } = options;
  const machineId = `${(++serial).toString(16).padStart(4, "0")}${"0123456789abcdef".repeat(3)}`.slice(0, 40);
  let nextItem = 1;
  const everyTrack = (): FakePlexTrack[] => server.sections.flatMap((s) => s.tracks);
  const trackOf = (ratingKey: string | undefined): FakePlexTrack | undefined => everyTrack().find((t) => t.ratingKey === ratingKey);

  function listing(res: ServerResponse, url: URL, key: string | undefined): void {
    const section = server.sections.find((s) => s.key === key);
    if (!section) return reply(res, 404);
    const type = url.searchParams.get("type");
    if (type !== "10") {
      const names = [...new Set(section.tracks.map((t) => (type === "8" ? t.artist : t.album)))];
      const { rows, ...sizes } = slice(url, names);
      return reply(res, 200, { MediaContainer: { ...sizes, Metadata: rows.map((title) => ({ title })) } });
    }
    const newestFirst = server.sorts && url.searchParams.get("sort") === "updatedAt:desc";
    const sorted = [...section.tracks].sort((a, b) =>
      newestFirst ? b.updatedAt - a.updatedAt : a.title.localeCompare(b.title) || Number(a.ratingKey) - Number(b.ratingKey),
    );
    const { rows, ...sizes } = slice(url, sorted, server.mostAtOnce);
    const answer = { MediaContainer: { ...sizes, ...(rows.length > 0 ? { Metadata: rows.map((t) => trackRow(t)) } : {}) } };
    const held = rows.length > 0 && server.holdsPagesFrom !== null && sizes.offset >= server.holdsPagesFrom;
    if (!held) reply(res, 200, answer);
  }

  /** As the trial saw it: 200, no length, no ranges, whatever was asked for. */
  function convert(res: ServerResponse, query: URLSearchParams): void {
    const t = trackOf(/^\/library\/metadata\/(\d+)$/.exec(query.get("path") ?? "")?.[1]);
    if (!t || server.cannotConvert || !query.get("session") || query.get("protocol") !== "http") return reply(res, 404);
    if (server.refusesPlaying) return reply(res, 403);
    const sound = silentMp3(t.durationMs);
    const first = server.convertsFirstMs === null ? Math.floor(sound.length / 2) : silentMp3(server.convertsFirstMs).length;
    res.writeHead(200, { "Content-Type": "audio/mpeg" });
    res.write(sound.subarray(0, first));
    const rest = (): void => void res.end(sound.subarray(first));
    if (server.convertsRest) void server.convertsRest.then(rest);
    else setImmediate(rest);
  }

  function playlists(req: IncomingMessage, res: ServerResponse, url: URL): void {
    const [, , id, items, itemId, move] = url.pathname.split("/");
    if (!id) {
      const rows = server.playlists.map((p) => ({
        ratingKey: p.ratingKey,
        key: `/playlists/${p.ratingKey}/items`,
        type: "playlist",
        playlistType: "audio",
        title: p.title,
        smart: p.smart,
        leafCount: p.items.length,
        duration: p.items.reduce((sum, i) => sum + (trackOf(i.ratingKey)?.durationMs ?? 0), 0),
      }));
      return reply(res, 200, { MediaContainer: { size: rows.length, Metadata: rows } });
    }
    const playlist = server.playlists.find((p) => p.ratingKey === id);
    if (!playlist) return reply(res, 404);
    if (req.method === "GET") {
      const { rows, ...sizes } = slice(url, playlist.items);
      const found = rows.flatMap((i) => {
        const t = trackOf(i.ratingKey);
        return t ? [{ ...trackRow(t), playlistItemID: i.playlistItemID }] : [];
      });
      return reply(res, 200, { MediaContainer: { ...sizes, ...(found.length > 0 ? { Metadata: found } : {}) } });
    }
    if (server.playlistChanges === "refused") return reply(res, 403);
    if (server.playlistChanges === "ignored") return reply(res, 200);
    if (!items) {
      if (req.method === "DELETE") server.playlists = server.playlists.filter((p) => p !== playlist);
      else playlist.title = url.searchParams.get("title") ?? playlist.title;
      return reply(res, 200);
    }
    if (!itemId) {
      const uri = /^server:\/\/(\w+)\/com\.plexapp\.plugins\.library\/library\/metadata\/([\d,]+)$/.exec(url.searchParams.get("uri") ?? "");
      if (req.method !== "PUT" || uri?.[1] !== machineId) return reply(res, 400);
      for (const ratingKey of (uri[2] ?? "").split(",")) playlist.items.push({ playlistItemID: 9000 + nextItem++, ratingKey });
      return reply(res, 200);
    }
    const at = playlist.items.findIndex((i) => String(i.playlistItemID) === itemId);
    if (at === -1) return reply(res, 404);
    const [item] = playlist.items.splice(at, 1);
    if (move === "move" && item) {
      const after = url.searchParams.get("after");
      const to = after === null ? 0 : playlist.items.findIndex((i) => String(i.playlistItemID) === after) + 1;
      playlist.items.splice(to, 0, item);
    }
    return reply(res, 200);
  }

  function told(res: ServerResponse, query: URLSearchParams): void {
    const entry = {
      ratingKey: query.get("ratingKey") ?? "",
      state: query.get("state") ?? "",
      time: Number(query.get("time")),
      duration: Number(query.get("duration")),
    };
    server.timeline.push(entry);
    const t = trackOf(entry.ratingKey);
    if (t && server.countsFromTimeline && entry.state === "stopped" && entry.time >= entry.duration * 0.9) t.viewCount++;
    reply(res, 200, { MediaContainer: { size: 0 } });
  }

  const box = host((req, res, url) => {
    const { pathname, searchParams } = url;
    server.requests.push(`${req.method} ${pathname}${url.search}`);
    for (const t of options.tokens) if (url.href.includes(t)) server.tokensInAddresses.push(t);
    if (server.starting) return reply(res, 503);
    if (pathname === "/identity") return reply(res, 200, { MediaContainer: { size: 0, claimed: true, machineIdentifier: machineId, version: "1.43.5" } });
    if (header(req, "x-plex-token") !== token) return reply(res, 401);

    if (pathname === "/library/sections") {
      const Directory = server.sections.map(({ key, type, title }) => ({ key, type, title }));
      return reply(res, 200, { MediaContainer: { size: Directory.length, Directory } });
    }
    const list = /^\/library\/sections\/(\w+)\/all$/.exec(pathname);
    if (list) return listing(res, url, list[1]);
    if (/^\/library\/metadata\/\d+\/thumb\/\d+$/.test(pathname)) {
      res.writeHead(200, { "Content-Type": "image/png", "Content-Length": PICTURE.length });
      res.end(PICTURE);
      return;
    }
    const one = /^\/library\/metadata\/(\d+)$/.exec(pathname);
    if (one) {
      const t = trackOf(one[1]);
      const tell = (): void => (t ? reply(res, 200, { MediaContainer: { size: 1, Metadata: [trackRow(t, true)] } }) : reply(res, 404));
      return server.tellsOfTrack ? void server.tellsOfTrack.then(tell) : tell();
    }
    const part = everyTrack().find((t) => partKey(t) === pathname);
    if (part) return server.refusesPlaying ? reply(res, 403) : sendFile(req, res, part.bytes, TYPES[part.container] ?? "application/octet-stream");
    if (pathname === "/music/:/transcode/universal/start.mp3") return convert(res, searchParams);
    if (pathname.startsWith("/playlists")) return playlists(req, res, url);
    if (pathname === "/:/timeline") return told(res, searchParams);
    if (pathname === "/:/scrobble") {
      const t = trackOf(searchParams.get("key") ?? "");
      if (!t || searchParams.get("identifier") !== "com.plexapp.plugins.library") return reply(res, 400);
      t.viewCount++;
      server.scrobbled.push(t.ratingKey);
      return reply(res, 200);
    }
    return reply(res, 404);
  });

  const server: FakePlexServer = {
    machineId,
    token,
    name: options.name ?? "Attic",
    owned: options.owned ?? true,
    way: options.way ?? "home",
    sections: [],
    playlists: [],
    starting: false,
    refusesPlaying: false,
    cannotConvert: false,
    convertsRest: null,
    convertsFirstMs: null,
    sorts: true,
    countsFromTimeline: true,
    playlistChanges: "made",
    holdsPagesFrom: null,
    tellsOfTrack: null,
    mostAtOnce: Infinity,
    requests: [],
    tokensInAddresses: [],
    timeline: [],
    scrobbled: [],
    get online() {
      return box.up;
    },
    goAway: () => box.stop(),
    comeBack: () => box.start(),
    async moveTo(way) {
      await box.stop();
      box.forgetPort();
      server.way = way;
      await box.start();
    },
    addTracks(key, count, from = {}) {
      let section = server.sections.find((s) => s.key === key);
      if (!section) {
        section = { key, type: "artist", title: "Music", tracks: [] };
        server.sections.push(section);
      }
      const made = Array.from({ length: count }, (_, i): FakePlexTrack => {
        const ratingKey = String(5000 + ++serial);
        const at = 1_700_000_000 + serial;
        return {
          ratingKey,
          title: `Track ${ratingKey}`,
          artist: `Artist ${i % 7}`,
          album: `Album ${i % 20}`,
          durationMs: 3_000,
          container: "mp3",
          codec: "mp3",
          addedAt: at,
          updatedAt: at,
          viewCount: 0,
          bytes: THREE_SECONDS,
          ...from,
        };
      });
      section.tracks.push(...made);
      return made;
    },
  };
  await box.start();
  return { server, address: () => `http://127.0.0.1:${box.port}`, stop: () => box.stop() };
}

interface PublicJwk {
  kid: string;
  x: string;
}

/** A public key as developer.plex.tv shows one: kty "OKP", crv "Ed25519", x, kid, alg "EdDSA". */
function publicKey(v: unknown): PublicJwk | null {
  if (typeof v !== "object" || v === null) return null;
  const k = v as Record<string, unknown>;
  if (k.kty !== "OKP" || k.crv !== "Ed25519" || k.alg !== "EdDSA" || typeof k.x !== "string" || typeof k.kid !== "string" || !k.kid) return null;
  try {
    createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: k.x }, format: "jwk" });
  } catch {
    return null;
  }
  return { kid: k.kid, x: k.x };
}

const textIn = (v: unknown, name: string): string => {
  const value = typeof v === "object" && v !== null ? (v as Record<string, unknown>)[name] : undefined;
  return typeof value === "string" ? value : "";
};

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve) => {
    const parts: Buffer[] = [];
    req.on("data", (part: Buffer) => parts.push(part));
    req.on("end", () => {
      const text = Buffer.concat(parts).toString("utf8");
      try {
        resolve(text ? (JSON.parse(text) as unknown) : {});
      } catch {
        resolve(null);
      }
    });
    req.on("error", () => resolve(null));
  });
}

export async function createFakePlex(options: FakePlexOptions = {}): Promise<FakePlex> {
  const now = options.now ?? Date.now;
  const running: { server: FakePlexServer; address: () => string; stop: () => Promise<void> }[] = [];
  const pins = new Map<number, { code: string; approved: boolean; token: string | null; client: string; jwk: PublicJwk | null }>();
  const tokens: string[] = [];
  let valid = new Set<string>();
  let keys = new Map<string, { clientId: string; x: string }>();
  const nonces = new Map<string, number>();
  /** Short-lived sign-ins, and when each runs out. */
  const jwtsUntil = new Map<string, number>();
  const jwts: string[] = [];
  let renewed = 0;
  /** Older tokens of a client that has given a key: they stop working once it has a short-lived one. */
  const legacyOf = new Map<string, string[]>();
  const newToken = (kind: string): string => {
    // 20 characters, as the trial's was.
    const token = `${kind}${String(++serial).padStart(4, "0")}xK4vQ9sT2mB7wZ1pR5`.slice(0, 20);
    tokens.push(token);
    return token;
  };
  const newLegacy = (): string => {
    const token = newToken("acct");
    valid.add(token);
    return token;
  };
  /** As long as a real one: three parts, a few hundred characters. Nothing here reads what is in it. */
  const newJwt = (): string => {
    const token = [`eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9`, randomBytes(180).toString("base64url"), randomBytes(64).toString("base64url")].join(".");
    tokens.push(token);
    jwts.push(token);
    valid.add(token);
    jwtsUntil.set(token, now() + fake.tokenLastsMs);
    return token;
  };

  /**
   * The claims of a device JWT this client signed with a key plex.tv has, or null. `nonce`: one given out in the
   * last 5 minutes must be in it, and is used up.
   */
  function deviceClaims(jwt: string, client: string, nonce: "nonce" | null): Record<string, unknown> | null {
    const [head, body, signature] = jwt.split(".");
    if (!head || !body || !signature) return null;
    let header: Record<string, unknown>;
    let claims: Record<string, unknown>;
    try {
      header = JSON.parse(Buffer.from(head, "base64url").toString("utf8")) as Record<string, unknown>;
      claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Record<string, unknown>;
    } catch {
      return null;
    }
    const key = typeof header.kid === "string" ? keys.get(header.kid) : undefined;
    if (!key || key.clientId !== client || header.alg !== "EdDSA") return null;
    const theirs = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: key.x }, format: "jwk" });
    if (!verify(null, Buffer.from(`${head}.${body}`), theirs, Buffer.from(signature, "base64url"))) return null;
    const seconds = Math.floor(now() / 1000);
    if (claims.aud !== "plex.tv" || claims.iss !== client || typeof claims.exp !== "number" || claims.exp < seconds) return null;
    if (nonce) {
      const until = typeof claims.nonce === "string" ? nonces.get(claims.nonce) : undefined;
      if (until === undefined || until < now()) return null;
      nonces.delete(claims.nonce as string);
    }
    return claims;
  }

  const service = host((req, res, url) => void readBody(req).then((body) => answer(req, res, url, body)));

  function answer(req: IncomingMessage, res: ServerResponse, url: URL, body: unknown): void {
    fake.requests.push(`${req.method} ${url.pathname}${url.search}`);
    const client = header(req, "x-plex-client-identifier");
    if (client) fake.clientIds.add(client);
    if (fake.website === "silent") return;
    const failure = fake.nextFailures.shift();
    if (failure === 0 || fake.website === "away") {
      req.socket.destroy();
      return;
    }
    if (failure !== undefined) return reply(res, failure);
    if (!client) return reply(res, 400);

    if (url.pathname === "/api/v2/pins" && req.method === "POST") {
      const asked = body as { jwk?: unknown; strong?: unknown };
      const jwk = asked.jwk === undefined ? null : publicKey(asked.jwk);
      if (asked.jwk !== undefined && !jwk) return reply(res, 400);
      if (jwk && keys.has(jwk.kid)) return reply(res, 422);
      const id = 1000 + ++serial;
      // 25 characters for a strong code, as the trial's was.
      const strong = asked.strong === true || url.searchParams.get("strong") === "true";
      const code = fake.nextCode ?? (strong ? `fakecode${id}abcdefghijklmnopqrst`.slice(0, 25) : "QX7M");
      fake.nextCode = null;
      pins.set(id, { code, approved: false, token: null, client, jwk });
      if (jwk) keys.set(jwk.kid, { clientId: client, x: jwk.x });
      return reply(res, 201, { id, code, expiresIn: fake.codeLasts, authToken: null });
    }
    const pinId = Number(/^\/api\/v2\/pins\/(\d+)$/.exec(url.pathname)?.[1] ?? 0);
    if (pinId > 0) {
      const pin = pins.get(pinId);
      if (!pin) return reply(res, 404);
      // A code made with a key is collected only with a device JWT that key signed.
      if (pin.jwk && !deviceClaims(url.searchParams.get("deviceJWT") ?? "", client, null)) return reply(res, 422);
      if (pin.approved && !pin.token) pin.token = pin.jwk ? newJwt() : newLegacy();
      return reply(res, 200, { id: pinId, code: pin.code, expiresIn: fake.codeLasts, authToken: pin.token });
    }
    if (url.pathname === "/api/v2/auth/nonce" && req.method === "GET") {
      const nonce = randomBytes(16).toString("hex");
      nonces.set(nonce, now() + 5 * 60_000);
      return reply(res, 200, { nonce });
    }
    if (url.pathname === "/api/v2/auth/token" && req.method === "POST") {
      const claims = deviceClaims(textIn(body, "jwt"), client, "nonce");
      if (!claims) return reply(res, 422);
      // The older kind of token this device had stops working once it has a short-lived one.
      for (const old of legacyOf.get(client) ?? []) valid.delete(old);
      renewed++;
      return reply(res, 200, { auth_token: newJwt() });
    }
    const token = header(req, "x-plex-token");
    if (jwtsUntil.has(token) && (jwtsUntil.get(token) ?? 0) <= now()) return reply(res, 498);
    if (!valid.has(token)) return reply(res, 401);
    if (url.pathname === "/api/v2/auth/jwk" && req.method === "POST") {
      const jwk = publicKey((body as { jwk?: unknown }).jwk);
      if (!jwk) return reply(res, 400);
      if (keys.has(jwk.kid)) return reply(res, 422);
      keys.set(jwk.kid, { clientId: client, x: jwk.x });
      if (!jwtsUntil.has(token)) legacyOf.set(client, [...(legacyOf.get(client) ?? []), token]);
      return reply(res, 204);
    }
    if (url.pathname === "/api/v2/user") return reply(res, 200, { ...fake.account, title: fake.account.username, email: "someone@example.com" });
    if (url.pathname === "/api/v2/resources") {
      const listed = running.map(({ server: s, address }) => ({
        name: s.name,
        provides: "server",
        clientIdentifier: s.machineId,
        owned: s.owned,
        accessToken: s.token,
        // false in the trial, from the same network as the server: it says nothing about being near.
        publicAddressMatches: false,
        relay: true,
        connections: [{ protocol: "http", uri: address(), local: s.way === "home", relay: s.way === "relay" }],
      }));
      return reply(res, 200, [{ name: "A phone", provides: "client,player", clientIdentifier: "phone", owned: true, connections: [] }, ...listed]);
    }
    return reply(res, 404);
  }

  const fake: FakePlex = {
    get url() {
      return `http://127.0.0.1:${service.port}`;
    },
    get servers() {
      return running.map((r) => r.server);
    },
    async addServer(options = {}) {
      const made = await createServerOn({ ...options, token: newToken("serv"), tokens });
      running.push(made);
      return made.server;
    },
    approve() {
      for (const pin of pins.values()) pin.approved = true;
    },
    endSignIns() {
      valid = new Set();
      keys = new Map();
    },
    legacyToken: newLegacy,
    tokenLastsMs: 7 * 24 * 60 * 60_000,
    get keys() {
      return keys;
    },
    jwts,
    forgetCodes: () => pins.clear(),
    get code() {
      return [...pins.values()].at(-1)?.code ?? null;
    },
    website: "answers",
    get renewed() {
      return renewed;
    },
    account: { id: 4242, username: "comedymonkey" },
    codeLasts: 1800,
    nextCode: null,
    nextFailures: [],
    requests: [],
    clientIds: new Set(),
    tokens,
    async stop() {
      await service.stop();
      await Promise.all(running.map((r) => r.stop()));
    },
  };
  await service.start();
  return fake;
}
