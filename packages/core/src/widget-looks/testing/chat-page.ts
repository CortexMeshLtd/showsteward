/**
 * The real overlay page and the real closed frame, from the real overlay server, in a real Chromium, with a chat box on it:
 * for the tests of chat looks (chat-look-browser.int.test.ts). Looks are served without the checker, and Twitch's pictures
 * are the test's own.
 */
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { chromium, type Browser, type Frame, type Page } from "@playwright/test";
import { lookPath, type LookDocument, type LookReport, type LookType, type PlayerStateWidget, type StreamEvent } from "@showsteward/protocol";
import { build, type Rolldown } from "vite";
import { createOverlayServer, type OverlayServer, type StreamSource } from "../../overlay-server/index.js";
import { silentLogger } from "../../ports/index.js";
import { until as untilSo } from "../../ports/testing.js";

const packages = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const player = path.join(packages, "player");
export const HASH = "a".repeat(64);

/** A whole PNG of one colour, this many px each way: a very small file, however big the picture. */
export function png(px: number, colour = [255, 95, 168]): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const named = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(named));
    return Buffer.concat([size, named, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(px, 0);
  header.writeUInt32BE(px, 4);
  header.set([8, 2], 8);
  const row = Buffer.from([0, ...Array.from({ length: px }, () => colour).flat()]);
  const rows = Buffer.concat(Array.from({ length: px }, () => row));
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

/** A GIF of 28 px that turns from one plain colour to another and back, as an emote that moves. */
export function gif(): Buffer {
  const short = (n: number) => [n & 255, n >> 8];
  const frame = (colour: 0 | 1): number[] => {
    // Every pixel on its own with a reset in time, so the codes stay 3 bits wide.
    const codes = Array.from({ length: 28 * 28 }, (_, i) => (i % 2 === 0 ? [4, colour] : [colour])).flat();
    let bits = "";
    for (const code of [...codes, 5]) bits = code.toString(2).padStart(3, "0") + bits;
    const bytes: number[] = [];
    for (let end = bits.length; end > 0; end -= 8) bytes.push(parseInt(bits.slice(Math.max(0, end - 8), end), 2));
    const blocks: number[] = [];
    for (let at = 0; at < bytes.length; at += 255) blocks.push(Math.min(255, bytes.length - at), ...bytes.slice(at, at + 255));
    return [0x21, 0xf9, 4, 4, ...short(20), 0, 0, 0x2c, ...short(0), ...short(0), ...short(28), ...short(28), 0, 2, ...blocks, 0];
  };
  const loops = [0x21, 0xff, 11, ...Buffer.from("NETSCAPE2.0"), 3, 1, ...short(0), 0];
  return Buffer.from([...Buffer.from("GIF89a"), ...short(28), ...short(28), 0x80, 0, 0, 255, 0, 0, 0, 0, 255, ...loops, ...frame(0), ...frame(1), 0x3b]);
}

/**
 * A minute of video of one colour. Each picture in it is given its own time, so it is the same however busy the PC is: one
 * recorded as it is drawn has as much in it as there was time for, and now and then nothing at all.
 */
export async function clip(browser: Browser): Promise<Buffer> {
  const [width, height, everyMs, lengthMs] = [160, 90, 100, 60_000];
  const page = await browser.newPage();
  // Only a page of this PC's own may encode a video.
  await page.route("http://localhost/", (route) => route.fulfill({ contentType: "text/html", body: "" }));
  await page.goto("http://localhost/");
  const pictures = await page.evaluate<string[]>(`(async () => {
    const canvas = new OffscreenCanvas(${width}, ${height});
    const on = canvas.getContext("2d");
    const made = [];
    const encoder = new VideoEncoder({
      output(chunk) {
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        made.push(btoa(String.fromCharCode(...bytes)));
      },
      error: (err) => made.push(err),
    });
    encoder.configure({ codec: "vp8", width: ${width}, height: ${height} });
    for (let ms = 0; ms < ${lengthMs}; ms += ${everyMs}) {
      on.fillStyle = "#ff5fa8";
      on.fillRect(0, 0, ${width}, ${height});
      on.fillStyle = "#fff";
      on.fillRect((ms / ${everyMs}) % ${width}, 0, 1, 1);
      const frame = new VideoFrame(canvas, { timestamp: ms * 1000 });
      encoder.encode(frame, { keyFrame: ms % 1_000 === 0 });
      frame.close();
    }
    await encoder.flush();
    const wrong = made.find((one) => typeof one !== "string");
    if (wrong) throw wrong;
    return made;
  })()`);
  await page.close();
  /** One part of a WebM file: its name, how long it is, and what is in it. */
  const part = (name: string, ...inside: (Buffer | string | number)[]): Buffer => {
    const bytes = Buffer.concat(inside.map((one) => (typeof one === "number" ? Buffer.from([one >> 8, one & 255]) : Buffer.from(one))));
    const size = Buffer.alloc(8);
    size.writeBigUInt64BE((1n << 56n) | BigInt(bytes.length));
    return Buffer.concat([Buffer.from(name, "hex"), size, bytes]);
  };
  const [scale, length] = [Buffer.alloc(4), Buffer.alloc(4)];
  scale.writeUInt32BE(1_000_000);
  length.writeFloatBE(lengthMs);
  const seconds = Array.from({ length: lengthMs / 1_000 }, (_, s) =>
    part(
      "1f43b675",
      part("e7", s * 1_000),
      ...pictures.slice((s * 1_000) / everyMs, ((s + 1) * 1_000) / everyMs).map((picture, i) => {
        const at = i * everyMs;
        return part("a3", Buffer.from([0x81, at >> 8, at & 255, i === 0 ? 0x80 : 0]), Buffer.from(picture, "base64"));
      }),
    ),
  );
  return Buffer.concat([
    part("1a45dfa3", part("4286", 1), part("42f7", 1), part("42f2", 4), part("42f3", 8), part("4282", "webm"), part("4287", 2), part("4285", 2)),
    part(
      "18538067",
      part("1549a966", part("2ad7b1", scale), part("4489", length), part("4d80", "test"), part("5741", "test")),
      part("1654ae6b", part("ae", part("d7", 1), part("73c5", 1), part("83", 1), part("86", "V_VP8"), part("e0", part("b0", width), part("ba", height)))),
      ...seconds,
    ),
  ]);
}

/**
 * In every page and frame before anything of its own: what a test asks to know when something has been done. `__caughtUp(n)`
 * is over once the page has taken in all the server sent before the event with `n`, and each look all the page has told it.
 */
const WATCHER = `(() => {
  window.obsstudio = { startStreaming: () => undefined };
  // A test may put a clock of its own in the page's place: what is really drawn goes by this one.
  window.__drawn = window.requestAnimationFrame.bind(window);
  window.__stopped = [];
  document.addEventListener("securitypolicyviolation", (e) => window.__stopped.push(e.blockedURI));
  /** Answers a mark before the page's own code hears of it: all before it has been done by then. */
  const answers = (port) =>
    port.addEventListener("message", (e) => {
      if (e.data?.kind !== "mark" || e.data.answer) return;
      e.stopImmediatePropagation();
      port.postMessage({ ...e.data, answer: true });
    });
  if (location.pathname.startsWith("/look/")) {
    // A picture handed to a look is tried by itself before it is drawn, and may be refused then.
    window.__tried = [];
    window.Image = class extends window.Image {
      constructor(...given) {
        super(...given);
        window.__tried.push(new Promise((done) => ["load", "error"].forEach((kind) => this.addEventListener(kind, done))));
      }
    };
    return window.addEventListener("message", (e) => e.ports[0] && answers(e.ports[0]));
  }
  let got = 0;
  const waiting = [];
  window.WebSocket = class extends window.WebSocket {
    constructor(...given) {
      super(...given);
      this.addEventListener("message", (e) => {
        const { event } = JSON.parse(e.data);
        if (event?.type !== "overlay.mark") return;
        got = event.payload.n;
        for (const look of waiting.splice(0)) look();
      });
    }
  };
  const open = new Set();
  window.__handed = [];
  window.MessageChannel = class extends window.MessageChannel {
    constructor() {
      super();
      const { port1: port, port2 } = this;
      // A frame with a video in it is drawn by this page itself; the others answer for themselves.
      answers(port2);
      const [post, close] = [port.postMessage.bind(port), port.close.bind(port)];
      const mine = { post, over: () => undefined };
      port.addEventListener("message", (e) => {
        if (e.data?.kind !== "mark") return;
        e.stopImmediatePropagation();
        mine.over();
      });
      port.postMessage = (message, ...more) => {
        // Only a look is told what kind of thing it is told: the test's clock has channels of its own.
        if (message?.kind) open.add(mine);
        if (message?.kind === "picture" || message?.kind === "no-picture") window.__handed.push([message.kind, message.picture]);
        post(message, ...more);
      };
      port.close = () => {
        open.delete(mine);
        close();
        mine.over();
      };
    }
  };
  window.__caughtUp = async (n) => {
    while (got < n) await new Promise((done) => waiting.push(done));
    await Promise.all(
      [...open].map(
        (one) =>
          new Promise((done) => {
            one.over = done;
            one.post({ kind: "mark", n });
          }),
      ),
    );
  };
})()`;
/**
 * Over once what comes in, goes or moves to its new place in the page now has done so, and its fonts and pictures are there:
 * what goes on for longer (a wheel, credits) isn't waited for, nor what starts meanwhile (a clock's bar, each second).
 */
const STILL = `(async () => {
  const LONG_MS = 5_000;
  const roots = [document, ...[...document.querySelectorAll(".ss-drawn")].flatMap((e) => (e.shadowRoot ? [e.shadowRoot] : []))];
  const drawn = () => new Promise((done) => window.__drawn(done));
  await document.fonts.ready;
  await Promise.all(window.__tried ?? []);
  await drawn();
  await drawn();
  await Promise.allSettled(roots.flatMap((r) => [...r.querySelectorAll("img")]).map((i) => i.decode()));
  const moves = roots.flatMap((r) => r.getAnimations()).filter((a) => a.playState === "running" && Number(a.effect.getComputedTiming().endTime) < LONG_MS);
  await Promise.allSettled(moves.map((a) => a.finished));
  await drawn();
})()`;

export interface ChatPage {
  readonly page: Page;
  readonly port: number;
  /** Every request, and the address of the frame it came from. */
  readonly asked: { readonly url: string; readonly from: string }[];
  frame(id?: string): Frame;
  /** A chat box with a look on it, or as many as are given. */
  show(widgets: Partial<PlayerStateWidget> | readonly Partial<PlayerStateWidget>[], more?: Record<string, unknown>): void;
  say(id: string, more?: Record<string, unknown>): void;
  emit(type: string, payload: unknown): void;
  /** Once the look is drawn, or as `state` says. */
  until(state?: LookReport["state"], id?: string): Promise<void>;
  /** The page has done all it was told so far, and so have its looks. */
  caughtUp(): Promise<void>;
  /** And nothing on it, or in this look, comes in, goes or changes places any more. */
  still(id?: string): Promise<void>;
  /**
   * The page's clock and timers stand still from here on, and go on only as `pass` says; its animations go by their own. Only
   * for a page opened with `clock`. Gives the time on it.
   */
  hold(): Promise<number>;
  /** Time on the page's clock, a step at a time, with all it has done and told its looks in between. */
  pass(ms: number, stepMs?: number): Promise<void>;
  /** What `check` says, after as much time on the page's clock as it takes, up to `most`. */
  sees(check: () => unknown, most?: number): Promise<void>;
}

export interface ChatServer {
  readonly server: OverlayServer;
  readonly port: number;
  readonly browser: Browser;
  /** Twitch's pictures by their key, and covers under "music-art/<key>"; one that isn't here is "not found". */
  readonly pictures: Map<string, Buffer | "never">;
  give(id: string, html: string, css: string, type?: LookType): void;
  /** A file in the media library. */
  keep(id: string, bytes: Buffer, contentType: string): Promise<void>;
  /** `clock`: the test may stop the page's (`hold`). */
  open(options?: { clock?: boolean }): Promise<ChatPage>;
  stop(): Promise<void>;
}

export async function chatServer(minify = false): Promise<ChatServer> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-chat-look-"));
  for (const name of ["overlay", "assets"]) await mkdir(path.join(dir, name));
  const bundle = async (entry: string, format: "es" | "iife", to: string): Promise<void> => {
    const built = (await build({
      configFile: false,
      root: player,
      logLevel: "error",
      publicDir: false,
      resolve: { conditions: ["@showsteward/source", "browser", "module", "import", "default"] },
      build: { write: false, target: "chrome127", minify, lib: { entry: path.join(player, "src", entry), formats: [format], name: "ShowSteward" } },
    })) as Rolldown.RolldownOutput[] | Rolldown.RolldownOutput;
    await writeFile(path.join(dir, "overlay", to), (Array.isArray(built) ? built[0]! : built).output[0].code);
  };
  await bundle("page.ts", "es", "player.js");
  await bundle("look-frame/frame.ts", "iife", "look.js");
  for (const name of ["index.html", "player.css"]) await copyFile(path.join(player, "page", name), path.join(dir, "overlay", name));
  const fonts = ["nunito.ttf", "nunito-italic.ttf"];
  for (const name of fonts) await copyFile(path.join(packages, "core", "built-in-assets", name), path.join(dir, "assets", name));

  const documents = new Map<string, LookDocument>();
  const kept = new Map<string, string>(fonts.map((name) => [name, "font/ttf"]));
  const pictures = new Map<string, Buffer | "never">();
  const picture =
    (under: string): StreamSource =>
    async (key, _range, signal) => {
      const found = pictures.get(under + key);
      if (found === "never") await new Promise((done) => signal.addEventListener("abort", done));
      return found instanceof Buffer ? { status: 200, headers: { "Content-Type": "image/png" }, body: Readable.from([found]) } : null;
    };
  const server = createOverlayServer({
    mounts: [{ name: "overlay", dir: path.join(dir, "overlay"), keyed: true }],
    // Only a page that says it is told of a replay.
    pageKey: () => "k".repeat(43),
    port: 0,
    logger: silentLogger,
    assets: {
      resolve: (id) => {
        const contentType = kept.get(id);
        return Promise.resolve(contentType ? { root: path.join(dir, "assets"), file: path.join(dir, "assets", id), contentType, immutable: false } : null);
      },
    },
    streams: { "chat-pictures": picture(""), "music-art": picture("music-art/") },
    looks: { document: (id) => documents.get(id) ?? null, file: () => Promise.resolve(null) },
  });
  const { port } = await server.start();
  // A video plays without being pressed, as in OBS, and is never heard.
  const args = ["--autoplay-policy=no-user-gesture-required", "--mute-audio"];
  const browser = await chromium.launch({ channel: "chrome", args }).catch(() => chromium.launch({ channel: "msedge", args }));

  let seq = 0;
  let marks = 0;
  const it: ChatServer = {
    server,
    port,
    browser,
    pictures,
    give: (id, html, css, type = "chat") => void documents.set(id, { type, html, css, files: [] }),
    async keep(id, bytes, contentType) {
      await writeFile(path.join(dir, "assets", id), bytes);
      kept.set(id, contentType);
    },
    async open({ clock = false } = {}) {
      const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
      const asked: { url: string; from: string }[] = [];
      await context.addInitScript({ content: WATCHER });
      if (clock) await context.clock.install();
      // Nothing may leave this PC, whatever a test finds. What a policy stops never gets here.
      await context.route("**/*", (route) => {
        const request = route.request();
        const url = request.url();
        asked.push({ url, from: request.isNavigationRequest() ? "" : request.frame().url() });
        return url.startsWith(`http://127.0.0.1:${port}/`) ? route.continue() : route.abort();
      });
      const page = await context.newPage();
      page.setDefaultTimeout(8_000);
      // Nothing left over from the test before, and nothing said before this page is listening.
      server.publishState("overlay", { layout: { canvas: { width: 1920, height: 1080 }, widgets: [] } });
      const before = new Set(server.pages().map((p) => p.id));
      const mine = () => server.pages().find((p) => !before.has(p.id));
      await page.goto(server.pageUrl("overlay"));
      await untilSo(() => mine()?.ready === true);
      const emit = (type: string, payload: unknown): void => {
        const event = { id: `e${++seq}`, type, timestamp: Date.now(), source: "overlay", payload } as StreamEvent;
        const sent = server.publishEvent(event);
        if (!sent.ok) throw new Error(sent.error);
      };
      const caughtUp = async (): Promise<void> => {
        emit("overlay.mark", { n: ++marks });
        await page.evaluate(`window.__caughtUp(${marks})`);
      };
      const frame = (id = "bubbles"): Frame => page.frames().find((f) => f.url().includes(`/look/${id}/`))!;
      const step = async (ms: number): Promise<void> => {
        await page.clock.runFor(ms);
        await caughtUp();
      };
      return {
        page,
        port,
        asked,
        frame,
        caughtUp,
        async still(id) {
          await caughtUp();
          await Promise.all([page.evaluate(STILL), id === undefined ? null : frame(id).evaluate(STILL)]);
        },
        async hold() {
          const now = (await page.evaluate<number>("Date.now()")) + 1_000;
          await page.clock.pauseAt(now);
          await caughtUp();
          return now;
        },
        async pass(ms, stepMs = 50) {
          await caughtUp();
          for (let left = ms; left > 0; left -= stepMs) await step(Math.min(left, stepMs));
        },
        async sees(check, most = 60_000) {
          await caughtUp();
          for (let left = most; ; left -= 50) {
            try {
              return void (await check());
            } catch (err) {
              if (left <= 0) throw err;
            }
            await step(50);
          }
        },
        show(given, more = {}) {
          const base: PlayerStateWidget = {
            ...{ id: "chat", type: "chat", x: 100, y: 100, width: 700, height: 900, layer: 1, visible: true },
            props: { fadeAfterSeconds: 0 },
            lookFrame: { look: "bubbles", hash: HASH, at: 1, turn: 0 },
          };
          const widgets = [given].flat().map((widget) => ({ ...base, ...widget }));
          const sent = server.publishState("overlay", { layout: { canvas: { width: 1920, height: 1080 }, widgets }, ...more });
          if (!sent.ok) throw new Error(sent.error);
        },
        say: (id, more = {}) =>
          emit("overlay.chat.message", { id, userId: `u-${id}`, name: `Viewer${id}`, badges: [], action: false, fragments: [{ text: `line ${id}` }], ...more }),
        emit,
        async until(state = "shown", id = "bubbles") {
          await untilSo(() => {
            const looks = mine()?.lastStatus?.looks;
            if (!looks?.some((l) => l.look === id && l.state === state)) throw new Error(`the look ${id} isn't ${state}: ${JSON.stringify(looks)}`);
          });
        },
      };
    },
    async stop() {
      await browser.close();
      await server.stop();
      await rm(dir, { recursive: true, force: true });
    },
  };
  return it;
}

/** The address a look's frame is served at. */
export const frameAddress = (port: number, id: string): string => `http://127.0.0.1:${port}${lookPath(id, HASH)}`;
