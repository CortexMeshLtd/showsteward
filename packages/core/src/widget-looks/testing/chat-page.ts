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
}

export interface ChatServer {
  readonly server: OverlayServer;
  readonly port: number;
  readonly browser: Browser;
  /** Twitch's pictures by their key, and covers under "music-art/<key>"; one that isn't here is "not found". */
  readonly pictures: Map<string, Buffer | "never">;
  /** How long the theme's font takes to come, once it is asked for. */
  slowFont: number;
  give(id: string, html: string, css: string, type?: LookType): void;
  open(): Promise<ChatPage>;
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
  const pictures = new Map<string, Buffer | "never">();
  const picture =
    (under: string): StreamSource =>
    async (key, _range, signal) => {
      const found = pictures.get(under + key);
      if (found === "never") await new Promise((done) => signal.addEventListener("abort", done));
      return found instanceof Buffer ? { status: 200, headers: { "Content-Type": "image/png" }, body: Readable.from([found]) } : null;
    };
  const server = createOverlayServer({
    mounts: [{ name: "overlay", dir: path.join(dir, "overlay") }],
    port: 0,
    logger: silentLogger,
    assets: {
      resolve: async (id) => {
        if (!fonts.includes(id)) return null;
        await new Promise((done) => setTimeout(done, it.slowFont));
        return { root: path.join(dir, "assets"), file: path.join(dir, "assets", id), contentType: "font/ttf", immutable: false };
      },
    },
    streams: { "chat-pictures": picture(""), "music-art": picture("music-art/") },
    looks: { document: (id) => documents.get(id) ?? null, file: () => Promise.resolve(null) },
  });
  const { port } = await server.start();
  const browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch({ channel: "msedge" }));

  let seq = 0;
  const it: ChatServer = {
    server,
    port,
    browser,
    pictures,
    slowFont: 0,
    give: (id, html, css, type = "chat") => void documents.set(id, { type, html, css, files: [] }),
    async open() {
      const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
      const asked: { url: string; from: string }[] = [];
      await context.addInitScript({ content: "window.obsstudio = { startStreaming: () => undefined }" });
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
      await page.goto(`http://127.0.0.1:${port}/overlay/`);
      for (let i = 0; i < 200 && mine()?.ready !== true; i++) await new Promise((done) => setTimeout(done, 50));
      const emit = (type: string, payload: unknown): void => {
        const event = { id: `e${++seq}`, type, timestamp: Date.now(), source: "overlay", payload } as StreamEvent;
        const sent = server.publishEvent(event);
        if (!sent.ok) throw new Error(sent.error);
      };
      return {
        page,
        port,
        asked,
        frame: (id = "bubbles") => page.frames().find((f) => f.url().includes(`/look/${id}/`))!,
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
          for (let i = 0; i < 200; i++) {
            if (mine()?.lastStatus?.looks?.some((l) => l.look === id && l.state === state)) return;
            await new Promise((done) => setTimeout(done, 50));
          }
          throw new Error(`the look was never ${state}`);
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
