import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import http from "node:http";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { PROTOCOL_VERSION, type MixerPageLink, type StreamEvent } from "@showsteward/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import { createMemorySecretStore } from "../secrets/index.js";
import { silentLogger } from "../ports/index.js";
import { freePort, until } from "../ports/testing.js";
import { createOverlayServer, createPageKey, PAGE_KEY_SECRET, musicFileStream, OverlayServerError, readPageBuild, type OverlayServer } from "./index.js";

let dir: string;
let server: OverlayServer;
let port: number;
let junction = false;
const media = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));

interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

function request(target: string, headers: Record<string, string> = {}, method = "GET"): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: target, method, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
  });
}

const PAGE_KEY = "p".repeat(43);
const pathOf = (url: string) => new URL(url).pathname;
const nextMessage = (ws: WebSocket) => new Promise<unknown>((resolve) => ws.once("message", (d: Buffer) => resolve(JSON.parse(d.toString()))));
const closeCode = (ws: WebSocket) => new Promise<number>((resolve) => ws.once("close", (code: number) => resolve(code)));
const refusal = (ws: WebSocket) => new Promise<string>((resolve) => ws.once("error", (err) => resolve(err.message)));

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-overlay-"));
  await mkdir(path.join(dir, "pages"));
  await mkdir(path.join(dir, "media"));
  await mkdir(path.join(dir, "outside"));
  await writeFile(path.join(dir, "pages", "index.html"), "<!doctype html><title>overlay</title>");
  await writeFile(path.join(dir, "media", "clip.webm"), media);
  await writeFile(path.join(dir, "outside", "secret.html"), "secret");
  try {
    // A junction on Windows (no admin rights needed), a plain symlink elsewhere.
    await symlink(path.join(dir, "outside"), path.join(dir, "media", "escape"), "junction");
    junction = true;
  } catch {
    junction = false;
  }
  server = createOverlayServer({
    mounts: [
      { name: "pages", dir: path.join(dir, "pages") },
      { name: "media", dir: path.join(dir, "media") },
    ],
    port: 0,
  });
  ({ port } = await server.start());
});

afterAll(async () => {
  await server?.stop();
  await rm(dir, { recursive: true, force: true });
});

describe("overlay server on a real socket", () => {
  it("serves a page only with the right Host and Origin, with safe headers and 304s", async () => {
    const pagePath = pathOf(server.pageUrl("pages"));
    expect(pagePath).toBe("/pages/");
    const page = await request(pagePath, { origin: `http://127.0.0.1:${port}` });
    expect(page.status).toBe(200);
    expect(page.body.toString()).toContain("<title>overlay</title>");
    expect(page.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(page.headers["x-content-type-options"]).toBe("nosniff");
    expect(page.headers["content-security-policy"]).toContain("script-src 'self'");
    expect(page.headers["cache-control"]).toBe("no-cache");

    const again = await request(pagePath, { "if-none-match": String(page.headers.etag) });
    expect(again.status).toBe(304);
    expect((await request(pathOf(server.pageUrl("check")))).status).toBe(200); // built-in check page

    const wrongHost = await request(pagePath, { host: `evil.example:${port}` });
    const webOrigin = await request(pagePath, { origin: "https://evil.example" });
    const otherLocalApp = await request(pagePath, { origin: "http://localhost:5173" });
    const encodedTraversal = await request("/media/..%2f..%2foutside/secret.html");
    const rawTraversal = await request("/media/../outside/secret.html");
    for (const refused of [wrongHost, webOrigin, otherLocalApp, encodedTraversal, rawTraversal]) {
      expect(refused.status).toBe(404);
      expect(refused.body.toString()).toBe("Not found");
    }
    if (junction) expect((await request("/media/escape/secret.html")).status).toBe(404);
    // Another website's page asking with a plain tag sends no Origin; a source in OBS and an address typed in do no harm.
    for (const target of [pagePath, "/media/clip.webm", "/check/", "/assets/any"])
      expect((await request(target, { "sec-fetch-site": "cross-site" })).status, target).toBe(404);
    for (const site of ["none", "same-origin"]) expect((await request(pagePath, { "sec-fetch-site": site })).status).toBe(200);
    expect(page.headers["cross-origin-resource-policy"]).toBe("same-origin");
    expect(wrongHost.headers["cross-origin-resource-policy"]).toBe("same-origin");
    expect((await request(pagePath, {}, "POST")).status).toBe(405);
  });

  it("answers a ranged media request with 206 and the right bytes, and 416 past the end", async () => {
    const clip = pathOf(server.pageUrl("media", "clip.webm"));
    const part = await request(clip, { range: "bytes=100-199" });
    expect(part.status).toBe(206);
    expect(part.headers["content-type"]).toBe("video/webm");
    expect(part.headers["content-range"]).toBe("bytes 100-199/1000");
    expect(part.body.equals(media.subarray(100, 200))).toBe(true);

    const past = await request(clip, { range: "bytes=5000-" });
    expect(past.status).toBe(416);
    expect(past.headers["content-range"]).toBe("bytes */1000");

    const head = await request(clip, {}, "HEAD");
    expect([head.status, head.headers["content-length"], head.body.length]).toEqual([200, "1000", 0]);
  });

  it("serves /<name>/<id> from a stream, behind the same checks", async () => {
    const asked: [string, string | undefined][] = [];
    const withStreams = createOverlayServer({
      mounts: [],
      port: 0,
      streams: {
        "music-test": (id, range) => {
          asked.push([id, range]);
          if (id !== "known") return Promise.resolve(null);
          const headers = { "Content-Type": "audio/flac", "Content-Range": "bytes 0-9/1000", "Content-Length": "10", "Accept-Ranges": "bytes" };
          return Promise.resolve({ status: 206, headers, body: Readable.from([media.subarray(0, 10)]) });
        },
      },
    });
    const { port: streamPort } = await withStreams.start();
    const get = (id: string, headers: Record<string, string> = {}) => fetch(`http://127.0.0.1:${streamPort}/music-test/${id}`, { headers });
    try {
      const part = await get("known", { Range: "bytes=0-9" });
      expect([part.status, part.headers.get("content-type"), part.headers.get("x-content-type-options")]).toEqual([206, "audio/flac", "nosniff"]);
      expect(Buffer.from(await part.arrayBuffer())).toEqual(media.subarray(0, 10));
      expect((await get("other")).status).toBe(404);
      expect((await get("known", { Origin: "https://evil.example" })).status).toBe(404);
      expect(asked).toEqual([
        ["known", "bytes=0-9"],
        ["other", undefined],
      ]);
    } finally {
      await withStreams.stop();
    }
  });

  it("serves /assets/<id> from the asset store with its type, ranges and caching, behind the same checks", async () => {
    const assetsDir = path.join(dir, "store");
    await mkdir(assetsDir, { recursive: true });
    const id = "0123456789abcdef0123456789abcdef.ogg";
    await writeFile(path.join(assetsDir, id), media);
    const asked: string[] = [];
    const withAssets = createOverlayServer({
      mounts: [],
      port: 0,
      // Album pictures (S-M01), the same way under their own name.
      byId: {
        "music-art": {
          resolve: (key) =>
            Promise.resolve(key === "art-1" ? { root: assetsDir, file: path.join(assetsDir, id), contentType: "image/png", immutable: false } : null),
        },
      },
      assets: {
        resolve(assetId) {
          asked.push(assetId);
          // The store decides the type from its index; the overlay server never looks at the name.
          if (assetId === id) return Promise.resolve({ root: assetsDir, file: path.join(assetsDir, id), contentType: "audio/ogg", immutable: true });
          if (assetId === "escape.ogg")
            return Promise.resolve({ root: assetsDir, file: path.join(dir, "outside", "secret.html"), contentType: "audio/ogg", immutable: true });
          return Promise.resolve(null);
        },
      },
    });
    const own = await withAssets.start();
    const ask = (target: string, headers: Record<string, string> = {}, method = "GET") => {
      const saved = port;
      port = own.port;
      return request(target, headers, method).finally(() => (port = saved));
    };
    try {
      const whole = await ask(`/assets/${id}`, { origin: `http://127.0.0.1:${own.port}` });
      expect(whole.status).toBe(200);
      expect(whole.headers["content-type"]).toBe("audio/ogg");
      expect(whole.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
      expect(whole.headers["accept-ranges"]).toBe("bytes");
      expect(whole.body.equals(media)).toBe(true);

      const part = await ask(`/assets/${id}`, { range: "bytes=10-19" });
      expect([part.status, part.headers["content-range"]]).toEqual([206, "bytes 10-19/1000"]);
      expect(part.body.equals(media.subarray(10, 20))).toBe(true);
      expect((await ask(`/assets/${id}`, { "if-none-match": String(whole.headers.etag) })).status).toBe(304);

      const picture = await ask("/music-art/art-1");
      expect([picture.status, picture.headers["content-type"], picture.headers["cache-control"]]).toEqual([200, "image/png", "no-cache"]);

      for (const refused of [
        await ask("/music-art/art-2"),
        await ask("/music-art/x/art-1"),
        await ask("/music-art/"),
        await ask("/constructor/art-1"),
        await ask("/assets/ffffffffffffffffffffffffffffffff.ogg"),
        await ask("/assets/escape.ogg"), // a file outside the folder it was said to be in
        await ask(`/assets/..%2f${id}`),
        await ask(`/assets/x/${id}`),
        await ask("/assets/"),
        await ask(`/assets/${id}`, { host: `evil.example:${own.port}` }),
        await ask(`/assets/${id}`, { origin: "https://evil.example" }),
      ]) {
        expect(refused.status).toBe(404);
      }
      expect((await ask(`/assets/${id}`, {}, "PUT")).status).toBe(405);
      // Refused before the store was asked: only well-formed single ids reach it, and only with the right host and origin.
      expect(asked.every((a) => a === id || a === "ffffffffffffffffffffffffffffffff.ogg" || a === "escape.ogg")).toBe(true);
      expect(() => createOverlayServer({ mounts: [{ name: "assets", dir: assetsDir }] })).toThrow(OverlayServerError);
      expect(() => createOverlayServer({ mounts: [{ name: "art", dir: assetsDir }], byId: { art: { resolve: () => Promise.resolve(null) } } })).toThrow(
        OverlayServerError,
      );
    } finally {
      await withAssets.stop();
    }
  });

  it("serves music by the library's id alone, with ranges, and to no other website; and its pages' channel only to our page or OBS", async () => {
    const asked: string[] = [];
    const pages: boolean[] = [];
    const inside = path.join(dir, "media", "clip.webm");
    const withMusic = createOverlayServer({
      mounts: [],
      port: 0,
      pageKey: () => PAGE_KEY,
      streams: {
        "music-files": musicFileStream((id) => {
          asked.push(id);
          const file = id === "known" ? inside : id === "outside" ? path.join(dir, "outside", "secret.html") : null;
          return Promise.resolve(file ? { root: path.join(dir, "media"), file, contentType: "audio/mpeg" } : null);
        }),
      },
      musicFeed: {
        attach(socket, { obs }) {
          pages.push(obs);
          socket.send("{}");
          return { message: () => undefined, pong: () => undefined, closed: () => undefined };
        },
        sweep: () => undefined,
        closeAll: () => undefined,
        mixer: () => undefined,
      },
    });
    const musicPort = (await withMusic.start()).port;
    const get = (target: string, headers: Record<string, string> = {}) =>
      new Promise<Reply>((resolve, reject) => {
        http
          .get({ host: "127.0.0.1", port: musicPort, path: target, headers }, (res) => {
            const chunks: Buffer[] = [];
            res.on("data", (c: Buffer) => chunks.push(c));
            res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
          })
          .on("error", reject);
      });
    try {
      const part = await get("/music-files/known", { range: "bytes=100-199", "sec-fetch-site": "same-origin" });
      expect([part.status, part.headers["content-type"], part.headers["content-range"], part.headers["cache-control"]]).toEqual([
        206,
        "audio/mpeg",
        "bytes 100-199/1000",
        "no-store",
      ]);
      expect(part.body.equals(media.subarray(100, 200))).toBe(true);
      expect((await get("/music-files/known", { range: "bytes=5000-" })).status).toBe(416);
      const refused = [
        await get("/music-files/known", { "sec-fetch-site": "cross-site" }), // <audio> on another website
        await get("/music-files/known", { origin: "https://evil.example" }),
        await get("/music-files/unknown"),
        await get("/music-files/outside"), // not in the folder it is said to be in
        await get("/music-files/C%3A%5CMusic%5Ca.mp3"),
        await get("/music-files/known/x"),
        await get("/music-files/"),
      ];
      expect(refused.map((r) => r.status)).toEqual(refused.map(() => 404));
      expect(asked).toEqual(["known", "known", "unknown", "outside"]);

      const feed = (headers: Record<string, string>, key: string[] = [PAGE_KEY]) => new WebSocket(`ws://127.0.0.1:${musicPort}/music-feed`, key, { headers });
      expect(await refusal(feed({}))).toContain("404");
      expect(await refusal(feed({ Origin: "null" }))).toContain("404");
      // A sandboxed frame in another service's browser source: in OBS, but not ours (SEC2-5).
      const inObs = { "User-Agent": "Mozilla/5.0 Chrome/127 OBS/32.0.2" };
      expect(await refusal(feed({ ...inObs, Origin: "null" }))).toContain("404");
      expect(await refusal(feed(inObs))).toContain("404");
      // Any program on this PC can say all of that. The page key it can't (L1).
      const asOurs = { ...inObs, Origin: `http://127.0.0.1:${musicPort}` };
      for (const key of [[], ["q".repeat(43)], [PAGE_KEY.slice(1)]]) expect(await refusal(feed(asOurs, key))).toContain("404");
      expect(pages).toEqual([]);
      const page = feed({ Origin: `http://127.0.0.1:${musicPort}` });
      await nextMessage(page);
      const obs = feed({ ...inObs, Origin: `http://127.0.0.1:${musicPort}` });
      await nextMessage(obs);
      expect(pages).toEqual([false, true]);
      const closed = closeCode(page);
      page.send("x".repeat(3000));
      expect(await closed).toBe(1009);
      obs.close();
    } finally {
      await withMusic.stop();
    }
  });

  it("feed: hello on connect, state after ready, then published events; foreign origins refused", async () => {
    expect(server.feedUrl()).toBe(`ws://127.0.0.1:${port}/feed`);
    expect(server.publishState("overlay", { scene: "live" })).toEqual({ ok: true, value: 0 });
    const ws = new WebSocket(server.feedUrl(), { origin: `http://127.0.0.1:${port}` });
    expect(await nextMessage(ws)).toEqual({ kind: "hello", protocolVersion: PROTOCOL_VERSION });
    const state = nextMessage(ws);
    ws.send(JSON.stringify({ kind: "ready", protocolVersion: PROTOCOL_VERSION, overlay: "overlay" }));
    expect(await state).toEqual({ kind: "state", state: { scene: "live" } });

    const event: StreamEvent = { id: "e1", type: "twitch.follow", timestamp: 1, source: "twitch", payload: {} };
    const received = nextMessage(ws);
    expect(server.publishEvent(event)).toEqual({ ok: true, value: 1 });
    expect(await received).toEqual({ kind: "event", event });
    expect(server.health()).toMatchObject({ state: "ok" });
    const closed = closeCode(ws);
    ws.close();
    await closed;

    const foreign = new WebSocket(server.feedUrl(), { origin: "https://evil.example" });
    expect(await refusal(foreign)).toContain("404");
    const otherPort = new WebSocket(server.feedUrl(), { origin: `http://127.0.0.1:${port + 1}` });
    expect(await refusal(otherPort)).toContain("404");
  });

  it("a page in OBS is told of the mixer, and the worker it is served sends its sound there, then says so when it has gone (decision 81)", async () => {
    const KEY = "k".repeat(43);
    const engine = new WebSocketServer({ port: 0, host: "127.0.0.1", verifyClient: ({ origin }: { origin: string }) => origin === own() });
    await new Promise((resolve) => engine.once("listening", resolve));
    const enginePort = (engine.address() as { port: number }).port;
    let link: MixerPageLink = null;
    let changed = (): void => undefined;
    const music: MixerPageLink[] = [];
    const mixing = createOverlayServer({
      mounts: [{ name: "overlay", dir: fileURLToPath(new URL("../../../player/page/", import.meta.url)), keyed: true }],
      port: 0,
      pageKey: () => PAGE_KEY,
      mixerLink: (page) => link && { url: link.url.replace("alerts", page) },
      onMixerLink: (listener) => {
        changed = listener;
        return () => void (changed = () => undefined);
      },
      musicFeed: {
        attach: () => ({ message: () => undefined, pong: () => undefined, closed: () => undefined }),
        sweep: () => undefined,
        closeAll: () => undefined,
        mixer: (to) => void music.push(to),
      },
    });
    const { port: overlayPort } = await mixing.start();
    const own = (): string => `http://127.0.0.1:${overlayPort}`;
    const script = (dest: string) =>
      new Promise<Reply>((resolve, reject) => {
        http
          .get(`${own()}/overlay/mixer-socket.js`, { headers: { "sec-fetch-dest": dest } }, (res) => {
            const chunks: Buffer[] = [];
            res.on("data", (c: Buffer) => chunks.push(c));
            res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
          })
          .on("error", reject);
      });
    try {
      mixing.publishState("overlay", { scene: "live" });
      expect(mixing.pageUrl("overlay", "1")).toBe(`${own()}/overlay/1?key=${PAGE_KEY}`);
      const inObs = { origin: own(), headers: { "User-Agent": "Mozilla/5.0 Chrome/127 OBS/33.0.3" } };
      // What a program without the key hears, whatever it calls itself.
      const claims = new WebSocket(mixing.feedUrl(), inObs);
      const heard: string[] = [];
      claims.on("message", (data: Buffer) => {
        heard.push(data.toString());
        if (heard.length === 1) claims.send(JSON.stringify({ kind: "ready", protocolVersion: PROTOCOL_VERSION, overlay: "overlay" }));
      });
      const page = new WebSocket(mixing.feedUrl(), [PAGE_KEY], inObs);
      await nextMessage(page);
      const first = nextMessage(page);
      page.send(JSON.stringify({ kind: "ready", protocolVersion: PROTOCOL_VERSION, overlay: "overlay" }));
      expect(await first).toEqual({ kind: "state", state: { scene: "live" } });
      expect((await script("worker")).headers["content-security-policy"]).toBe("default-src 'none'; connect-src 'none'");

      // The mixer is switched on with the page open.
      const next = nextMessage(page);
      link = { url: `ws://127.0.0.1:${enginePort}/sound/in/alerts?key=${KEY}` };
      changed();
      const told = (await next) as { mixer: { url: string } };
      expect(told).toEqual({ kind: "state", state: { scene: "live" }, mixer: link });
      expect(music).toEqual([null, { url: link.url.replace("alerts", "music") }]);
      await until(() => expect(heard).toHaveLength(2));
      mixing.publishState("overlay", { scene: "live" });
      await until(() => expect(heard).toHaveLength(3));
      expect(heard.join()).not.toMatch(/mixer|sound\/in/);
      claims.terminate();
      const worker = await script("worker");
      expect(worker.headers["content-security-policy"]).toBe(`default-src 'none'; connect-src ws://127.0.0.1:${enginePort}`);
      expect(worker.headers["cache-control"]).toBe("no-store");
      expect((await script("script")).headers["content-security-policy"]).toBeUndefined();

      // What the page does with both: the worker as served, with a browser's connection.
      const scope: { onmessage?: (event: { data: unknown }) => void } = {};
      const said: unknown[] = [];
      const sound = { onmessage: (_event: { data: unknown }): void => undefined, postMessage: (data: unknown) => void said.push(data) };
      class FromPage extends WebSocket {
        constructor(url: string, protocols: string[]) {
          super(url, protocols, { origin: own() });
          this.on("error", () => undefined); // a browser only says it has closed
        }
      }
      // Its waits, each run by hand.
      const waits = new Map<number, { ms: number; run: () => void }>();
      let ids = 0;
      const timers = {
        setTimeout: (run: () => void, ms: number) => {
          waits.set(++ids, { ms, run });
          return ids;
        },
        clearTimeout: (id: number) => void waits.delete(id),
      };
      vm.runInNewContext(worker.body.toString(), { self: scope, WebSocket: FromPage, URL, ArrayBuffer, ...timers });
      const joined = new Promise<{ ws: WebSocket; url: string | undefined }>((resolve) =>
        engine.once("connection", (ws, req) => resolve({ ws, url: req.url })),
      );
      scope.onmessage?.({ data: { port: sound } });
      scope.onmessage?.({ data: { url: told.mixer.url } });
      const { ws, url } = await joined;
      expect([url, ws.protocol]).toEqual(["/sound/in/alerts", KEY]);
      await until(() => expect(said.at(-1)).toBe("open"));

      const got = new Promise<Buffer>((resolve) => ws.once("message", (data: Buffer) => resolve(data)));
      const block = new Float32Array(960).fill(0.25).buffer;
      sound.onmessage({ data: block });
      expect(new Float32Array(new Uint8Array(await got).buffer)).toEqual(new Float32Array(960).fill(0.25));
      expect(said.at(-1)).toEqual({ free: block });
      ws.send(new Uint8Array(new Float32Array([1, 2]).buffer));
      await until(() => expect(new Float32Array(said.at(-1) as ArrayBuffer)).toEqual(new Float32Array([1, 2])));

      ws.terminate();
      await until(() => expect(said.at(-1)).toBe("closed"));
      // Said before the wait for the next try, which is all that is left to do.
      expect([...waits.values()].map((wait) => wait.ms)).toEqual([2_000]);
      const again = new Promise((resolve) => engine.once("connection", resolve));
      [...waits.values()][0]!.run();
      await again;
      scope.onmessage?.({ data: { url: null } });
      page.terminate();
    } finally {
      await mixing.stop();
      for (const ws of engine.clients) ws.terminate();
      engine.close();
    }
  });

  it("says when a page with an old address has stayed a minute, and gives a new port a new key", async () => {
    let now = 1_000_000;
    const reasonOf = (s: OverlayServer): string => {
      const { state, reason } = s.health() as { state: string; reason: string };
      return `${state}: ${reason}`;
    };
    const old = createOverlayServer({
      mounts: [],
      port: 0,
      clock: { now: () => new Date(now) },
      pageKey: () => PAGE_KEY,
      musicFeed: {
        attach: () => ({ message: () => undefined, pong: () => undefined, closed: () => undefined }),
        sweep: () => undefined,
        closeAll: () => undefined,
        mixer: () => undefined,
      },
    });
    const from = { origin: `http://127.0.0.1:${(await old.start()).port}` };
    const join = async (key: string[]): Promise<WebSocket> => {
      const ws = new WebSocket(old.feedUrl(), key, from);
      await nextMessage(ws);
      ws.send(JSON.stringify({ kind: "ready", protocolVersion: PROTOCOL_VERSION, overlay: "overlay" }));
      return ws;
    };
    try {
      const ours = await join([PAGE_KEY]);
      const pasted = await join([]);
      await until(() =>
        expect(old.pages().map((p) => [p.ready, p.keyed])).toEqual([
          [true, true],
          [true, false],
        ]),
      );
      expect(reasonOf(old)).toMatch(/^ok/);
      now += 61_000;
      expect(reasonOf(old)).toMatch(/^degraded: An overlay page has an old address/);
      pasted.terminate();
      await until(() => expect(reasonOf(old)).toMatch(/^ok/));
      const music = old.feedUrl().replace("/feed", "/music-feed");
      for (let i = 0; i < 4; i++) {
        expect(await refusal(new WebSocket(music, from))).toContain("404");
        if (i < 3) now += 25_000;
      }
      expect(reasonOf(old)).toMatch(/^degraded: A music page has an old address/);
      now += 31_000;
      expect(reasonOf(old)).toMatch(/^ok/);
      ours.terminate();
    } finally {
      await old.stop();
    }

    const secrets = createMemorySecretStore();
    const known: string[] = [];
    const deps = { secrets, registerSecret: (value: string) => void known.push(value), logger: silentLogger };
    const first = (await createPageKey(deps))(8317);
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await until(async () => expect(await secrets.get(PAGE_KEY_SECRET)).toContain(first));
    const again = await createPageKey(deps);
    expect([again(8317), again(8317)]).toEqual([first, first]);
    const moved = again(8318);
    expect(moved).not.toBe(first);
    expect(known).toEqual([first, first, moved]);
  });

  it("tells each page the page build in the page folder, so a page left running old code in OBS reloads", async () => {
    const pageDir = path.join(dir, "pages");
    expect(readPageBuild(pageDir)).toBeNull(); // no build file: none is named
    await writeFile(path.join(pageDir, "page-build.json"), JSON.stringify({ build: "d41239e5f2f0409f" }));
    const built = createOverlayServer({ mounts: [{ name: "overlay", dir: pageDir }], port: 0, pageBuild: () => readPageBuild(pageDir) });
    await built.start();
    try {
      const ws = new WebSocket(built.feedUrl(), { origin: `http://127.0.0.1:${built.address()!.port}` });
      expect(await nextMessage(ws)).toEqual({ kind: "hello", protocolVersion: PROTOCOL_VERSION, pageBuild: "d41239e5f2f0409f" });
      ws.close();
      await writeFile(path.join(pageDir, "page-build.json"), "{ not json");
      expect(readPageBuild(pageDir)).toBeNull();
    } finally {
      await built.stop();
      await rm(path.join(pageDir, "page-build.json"));
    }
  });

  it("the feed is only for its own pages; Diagnostics says so when the one refused was in OBS", async () => {
    const own = createOverlayServer({ mounts: [], port: 0, maxPages: 2 });
    const address = await own.start();
    const ours = { origin: `http://127.0.0.1:${address.port}` };
    const inObs = { headers: { "User-Agent": "Mozilla/5.0 Chrome/127.0.0.0 OBS/32.0.1 Safari/537.36" } };
    const opened: WebSocket[] = [];
    const open = async (options: WebSocket.ClientOptions): Promise<void> => {
      const ws = new WebSocket(own.feedUrl(), options);
      opened.push(ws);
      await nextMessage(ws);
    };
    try {
      // A sandboxed iframe on any web page sends "null"; a program that is no browser sends nothing.
      for (const options of [{ origin: "null" }, {}]) expect(await refusal(new WebSocket(own.feedUrl(), options))).toContain("404");
      expect(own.health().state).toBe("ok");
      expect(await refusal(new WebSocket(own.feedUrl(), { ...inObs, origin: "null" }))).toContain("404");
      expect(own.health()).toMatchObject({ state: "degraded", reason: expect.stringContaining("it gave its address as null") as string });
      await open({ ...ours, ...inObs });
      expect(own.health().state).toBe("ok");
      // The streamer's own browser is a page of ours, and still not OBS.
      await open(ours);
      expect(own.pages().map(({ obs }) => obs)).toEqual([true, false]);
      // What OBS asked for is counted, a page or a feed, answered or refused, and nobody else's.
      expect(own.obsAsked()).toBe(2);
      await fetch(`http://127.0.0.1:${address.port}/`, inObs);
      await fetch(`http://127.0.0.1:${address.port}/`);
      expect(own.obsAsked()).toBe(3);
      expect(await refusal(new WebSocket(own.feedUrl(), ours))).toContain("503");
    } finally {
      for (const ws of opened) ws.terminate();
      await own.stop();
    }
  });

  it("closes a page that sends an invalid or oversized message", async () => {
    const invalid = new WebSocket(server.feedUrl(), { origin: `http://127.0.0.1:${port}` });
    await nextMessage(invalid);
    const invalidClosed = closeCode(invalid);
    invalid.send(JSON.stringify({ kind: "play", what: "anything" }));
    expect(await invalidClosed).toBe(1008);

    const oversized = new WebSocket(server.feedUrl(), { origin: `http://127.0.0.1:${port}` });
    await nextMessage(oversized);
    const oversizedClosed = closeCode(oversized);
    oversized.send("x".repeat(20 * 1024));
    expect(await oversizedClosed).toBe(1009);
    await until(() => expect(server.pages()).toHaveLength(0));
  });

  it("moves to the next port when the preferred one is taken, and says so", async () => {
    const blocker = createServer();
    const taken = await freePort();
    await new Promise<void>((resolve) => blocker.listen(taken, "127.0.0.1", resolve));
    try {
      const second = createOverlayServer({ mounts: [], port: taken, portAttempts: 5 });
      const address = await second.start();
      expect(address).toMatchObject({ host: "127.0.0.1", requestedPort: taken, moved: true });
      expect(address.port).toBeGreaterThan(taken);
      await second.stop();

      const stuck = createOverlayServer({ mounts: [], port: taken, portAttempts: 1 });
      const error: unknown = await stuck.start().catch((err: unknown) => err);
      expect(error).toBeInstanceOf(OverlayServerError);
      expect(error).toMatchObject({ code: "port-unavailable" });
    } finally {
      await new Promise<void>((resolve) => blocker.close(() => resolve()));
    }
  });
});
