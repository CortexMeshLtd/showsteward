/**
 * Animation Studio in the real Studio window, end to end: the built app starts hidden, with its own
 * Core and data folder, and the test drives the Studio page through every Animation Studio route
 * over the development-only test control (src/test-control.ts). On each route it collects console
 * errors, CSP violations and media that failed to load, and captures the page as a PNG. It also
 * checks the app scheme serves the media library (a built-in sound fetched and decoded, played and
 * sought; a built-in font loaded as a FontFace), the Local Font Access permission, and that files
 * chosen in the file dialog are added while a path the window was never given is refused.
 *
 * The app is started as a double-click on a shared animation starts it (the file as its argument):
 * the Studio opens on Import (S-A14) with that file. At the end a second start with another file (as
 * a second double-click) brings the running Studio to Import with that one.
 *
 * Needs `pnpm build`. Nothing is shown on screen and no tray icon appears: the Core is started
 * without the tray helper. Set SHOWSTEWARD_E2E_SHOTS to a folder to keep the screenshots; without
 * it they go to a temporary folder that is removed afterwards.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { stopTestTree, testRunArgs } from "./core-launch/run-mark.test.js";
import { faultFailure, readFaultFile } from "./window/fault-file.js";

const appDir = fileURLToPath(new URL("..", import.meta.url));
const electronPath = createRequire(import.meta.url)("electron") as string;
/** The whole walk; the app is stopped if it is still going. */
const TIME_CAP_MS = 170_000;

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const exited = (child: ChildProcess): Promise<unknown> => (child.exitCode !== null ? Promise.resolve() : new Promise((resolve) => child.once("exit", resolve)));

interface ConsoleEvent {
  event: "console";
  window: string;
  level: string;
  message: string;
  source: string;
}

/** The test's end of src/test-control.ts: a local socket the app connects to. */
class Control {
  private socket: Socket | null = null;
  private next = 1;
  private readonly pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  readonly console: ConsoleEvent[] = [];
  readonly connected: Promise<void>;
  readonly server: Server;

  constructor(readonly path: string) {
    let connected!: () => void;
    this.connected = new Promise((resolve) => (connected = resolve));
    this.server = createServer((socket) => {
      this.socket = socket;
      createInterface({ input: socket }).on("line", (line) => {
        const msg = JSON.parse(line) as { event?: string; id?: number; ok?: boolean; value?: unknown; error?: string };
        if (msg.event === "ready") return connected();
        if (msg.event === "console") return void this.console.push(msg as ConsoleEvent);
        const waiting = this.pending.get(msg.id!);
        this.pending.delete(msg.id!);
        if (msg.ok) waiting?.resolve(msg.value);
        else waiting?.reject(new Error(msg.error));
      });
    });
  }

  listen(): Promise<void> {
    return new Promise((resolve) => this.server.listen(this.path, resolve));
  }

  send<T>(command: Record<string, unknown>, timeoutMs = 20_000): Promise<T> {
    const socket = this.socket;
    if (!socket) return Promise.reject(new Error("the app has not connected"));
    return new Promise<T>((resolve, reject) => {
      const id = this.next++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`no answer to ${JSON.stringify(command).slice(0, 120)}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => (clearTimeout(timer), resolve(v as T)),
        reject: (e) => (clearTimeout(timer), reject(e)),
      });
      socket.write(`${JSON.stringify({ id, ...command })}\n`);
    });
  }

  /** Runs script in the Studio page and gives back its (JSON) value. */
  eval<T>(js: string): Promise<T> {
    return this.send<T>({ op: "eval", window: "studio", js });
  }

  /** Waits until script in the Studio page gives something truthy, and gives that back. */
  async waitFor<T>(js: string, what: string, timeoutMs = 15_000): Promise<T> {
    const end = Date.now() + timeoutMs;
    let last: unknown;
    for (;;) {
      try {
        const value = await this.eval<T>(js);
        if (value) return value;
      } catch (err) {
        last = err;
      }
      if (Date.now() > end) throw new Error(`timed out waiting for ${what}${last instanceof Error ? `: ${last.message}` : ""}`);
      await sleep(150);
    }
  }

  async capture(file: string): Promise<void> {
    await writeFile(file, Buffer.from(await this.send<string>({ op: "capture", window: "studio" }), "base64"));
  }

  close(): void {
    this.socket?.destroy();
    this.server.close();
  }
}

/** A small valid PNG (one colour), for the importer. */
function png(width: number, height: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer): number => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x40)]);
  const pixels = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", pixels),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Half a second of a 440 Hz tone, 16-bit mono WAV. */
function wav(): Buffer {
  const rate = 22_050;
  const samples = rate / 2;
  const out = Buffer.alloc(44 + samples * 2);
  out.write("RIFF", 0, "ascii");
  out.writeUInt32LE(36 + samples * 2, 4);
  out.write("WAVEfmt ", 8, "ascii");
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36, "ascii");
  out.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) out.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), 44 + i * 2);
  return out;
}

/** A shared animation (S-A13's file): one text-only animation, written as the Core writes one. */
async function sharedAnimation(file: string, name: string): Promise<void> {
  const { animationEntry, manifestText, writePackage } = await import("@showsteward/core");
  const { PACKAGE_FORMAT, PACKAGE_VERSION } = await import("@showsteward/protocol");
  const doc = {
    format: "showsteward-animation",
    version: 2,
    id: "e2e-shared",
    name,
    stage: { width: 1920, height: 1080 },
    durationMs: 4000,
    layers: [{ type: "text", id: "title", name: "Title", width: 600, height: 120, text: "Thanks {user}!" }],
  };
  const docText = JSON.stringify(doc);
  const manifest = {
    format: PACKAGE_FORMAT,
    version: PACKAGE_VERSION,
    name,
    madeBy: "e2e",
    licence: "credit",
    note: "",
    animations: [{ name, bytes: Buffer.byteLength(docText) }],
    media: [],
    fonts: [],
  };
  const parts: Buffer[] = [];
  await writePackage({ write: (chunk) => Promise.resolve(void parts.push(Buffer.from(chunk))) }, [
    { name: "manifest.json", text: manifestText(manifest as Parameters<typeof manifestText>[0]) },
    { name: animationEntry(1), text: docText },
  ]);
  await writeFile(file, Buffer.concat(parts));
}

/** Installed once in the page (routes change only the hash, so it stays): CSP violations as they happen. */
const WATCH_CSP = `(() => {
  if (!window.__e2e) {
    window.__e2e = { csp: [] };
    addEventListener("securitypolicyviolation", (e) => window.__e2e.csp.push(e.violatedDirective + " blocked " + e.blockedURI));
  }
  return true;
})()`;

/** What on the page failed to load: images, sound and video elements, and fonts. */
const BROKEN_MEDIA = `JSON.stringify([
  ...[...document.images].filter((i) => i.src && i.complete && i.naturalWidth === 0).map((i) => "image " + i.src),
  ...[...document.querySelectorAll("audio, video")].filter((m) => m.error).map((m) => "media " + m.currentSrc + " " + m.error.message),
  ...[...document.fonts].filter((f) => f.status === "error").map((f) => "font " + f.family),
])`;

const js = (value: unknown): string => JSON.stringify(value);
const clickButton = (text: string): string =>
  `(() => { const b = [...document.querySelectorAll("button, [role=tab], a")].find((e) => e.textContent.trim().startsWith(${js(text)}) && !e.disabled); b?.click(); return !!b; })()`;
const bodyHas = (text: string): string => `document.body.innerText.includes(${js(text)})`;

describe("Animation Studio in the real Studio window", () => {
  it(
    "opens every Animation Studio screen with no errors, blocked loads or missing media",
    async () => {
      expect(existsSync(join(appDir, "dist", "main.js")), "run pnpm build first").toBe(true);
      expect(existsSync(join(appDir, "dist", "renderer", "studio.js")), "run pnpm build first").toBe(true);

      const dataRoot = await mkdtemp(join(tmpdir(), "showsteward-studio-e2e-"));
      cleanup.push(() => rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
      const keepShots = process.env.SHOWSTEWARD_E2E_SHOTS;
      const shots = keepShots ? keepShots : join(dataRoot, "shots");
      await mkdir(shots, { recursive: true });
      const files = join(dataRoot, "to-import");
      await mkdir(files);
      const picture = join(files, "test-card.png");
      const tone = join(files, "test-tone.wav");
      await writeFile(picture, png(64, 36));
      await writeFile(tone, wav());
      // Shared animations to open as a double-click does (a space in the name, as downloads often have).
      const shared = join(files, "e2e shared.showsteward-anim");
      const sharedAgain = join(files, "e2e second.showsteward-anim");
      await sharedAnimation(shared, "E2E thanks");
      await sharedAnimation(sharedAgain, "E2E thanks again");

      const control = new Control(process.platform === "win32" ? `\\\\.\\pipe\\showsteward-e2e-${randomUUID()}` : join(dataRoot, "control.sock"));
      await control.listen();
      cleanup.push(() => control.close());

      const env: NodeJS.ProcessEnv = {
        ...process.env,
        SHOWSTEWARD_DATA_DIR: dataRoot,
        SHOWSTEWARD_CONNECTION_DIR: join(dataRoot, "connection"),
        SHOWSTEWARD_SECRET_STORE: "memory",
        SHOWSTEWARD_TWITCH_CLIENT_ID: "none",
        SHOWSTEWARD_SETUP: "off",
        SHOWSTEWARD_OBS: "off",
        // Never the mixer's real engine, which opens the microphone.
        SHOWSTEWARD_MIXER_ENGINE: "off",
        SHOWSTEWARD_FIREBOT_URL: "off",
        SHOWSTEWARD_OVERLAY_PORT: "0",
        SHOWSTEWARD_HIDDEN_WINDOW: "1",
        SHOWSTEWARD_TEST_CONTROL: control.path,
        // An error nobody caught in the window process goes here, not into a box (window/faults.ts).
        SHOWSTEWARD_TEST_FAULTS: join(dataRoot, "window-faults.jsonl"),
        // No tray helper: no tray icon on screen, and the Core is started straight from the window process.
        SHOWSTEWARD_TRAY_HELPER: join(dataRoot, "no-tray-helper"),
      };
      delete env.ELECTRON_RUN_AS_NODE; // must start as Electron, not as Node
      let stderr = "";
      // Started with a shared animation: the Studio opens on Import with it (and no Dashboard).
      const ui = spawn(electronPath, [appDir, shared, ...testRunArgs()], { env, stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
      ui.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
      const uiExit = exited(ui);
      const cap = setTimeout(() => ui.exitCode === null && stopTestTree(ui.pid), TIME_CAP_MS);
      cleanup.push(() => clearTimeout(cap));
      // Last: the window process and the Core (its pid is in core.json), whatever happened above.
      cleanup.push(async () => {
        // Each with what it started: Windows leaves a parent's children running.
        if (ui.exitCode === null) stopTestTree(ui.pid);
        const hint = await readFile(join(dataRoot, "core.json"), "utf8").then(
          (t) => JSON.parse(t) as { pid: number },
          () => null,
        );
        if (hint && alive(hint.pid)) stopTestTree(hint.pid);
        await sleep(500);
      });

      await Promise.race([
        control.connected,
        uiExit.then(() => Promise.reject(new Error(`the app exited: ${stderr}`))),
        sleep(60_000).then(() => Promise.reject(new Error(`the app never connected: ${stderr}`))),
      ]);
      const opened = (file: string): string =>
        `location.hash === "#animations/import" && ${bodyHas(file)} && ${bodyHas("Safe to add")} && ${bodyHas("What will be added")}`;
      await control.waitFor(
        `document.readyState === "complete" && ${opened("e2e shared.showsteward-anim")}`,
        "the Import screen with the file the app was started with",
        60_000,
      );
      await control.eval(WATCH_CSP);
      expect(await control.eval(bodyHas("E2E thanks"))).toBe(true);

      const problems: string[] = [];
      const seen: { route: string; png: string }[] = [];
      let consoleFrom = 0;
      /** After a screen: its console errors and warnings, CSP violations and broken media; then its picture. */
      const check = async (name: string): Promise<void> => {
        await sleep(800); // let players, thumbnails and fonts start
        const route = await control.eval<string>("location.hash");
        for (const e of control.console.slice(consoleFrom)) {
          if (e.level === "error" || e.level === "warning") problems.push(`${name} (${route}): console ${e.level}: ${e.message} at ${e.source}`);
        }
        consoleFrom = control.console.length;
        for (const v of await control.eval<string[]>("window.__e2e.csp.splice(0)")) problems.push(`${name} (${route}): CSP ${v}`);
        for (const b of JSON.parse(await control.eval<string>(BROKEN_MEDIA)) as string[]) problems.push(`${name} (${route}): did not load: ${b}`);
        const file = join(shots, `${String(seen.length + 1).padStart(2, "0")}-${name}.png`);
        await control.capture(file);
        seen.push({ route, png: file });
      };
      const go = async (hash: string, marker: string, name: string): Promise<void> => {
        await control.eval(`location.hash = ${js(hash)}; true`);
        await control.waitFor(bodyHas(marker), `${name} ("${marker}")`);
        await check(name);
      };

      // ---- The app scheme serves the media library to the window (policy.ts assetIdOf, security.ts). ----
      const { assets } = await control.eval<{ assets: { id: string; kind: string; origin: string }[] }>(`window.showsteward.request("assets.list", {})`);
      const sound = assets.find((a) => a.kind === "sound" && a.origin === "built-in")!;
      const font = assets.find((a) => a.kind === "font" && a.origin === "built-in")!;
      expect(sound, "a built-in sound").toBeDefined();
      expect(font, "a built-in font").toBeDefined();
      const media = await control.eval<Record<string, string>>(`(async () => {
      const url = "showsteward://app/assets/" + ${js(sound.id)};
      const out = {};
      try {
        const r = await fetch(url);
        const buffer = await new OfflineAudioContext(1, 1, 22050).decodeAudioData(await r.arrayBuffer());
        out.decoded = r.status + " " + (buffer.duration > 0.1 ? "has length" : "empty");
      } catch (e) { out.decoded = "failed: " + e; }
      out.played = await new Promise((resolve) => {
        const a = new Audio(url);
        a.onloadedmetadata = () => { a.currentTime = a.duration / 2; };
        a.onseeked = () => resolve(a.currentTime > 0 ? "sought" : "not sought");
        a.onerror = () => resolve("failed: " + (a.error && a.error.message));
        setTimeout(() => resolve("timed out"), 8000);
      });
      try { const f = new FontFace("E2eFace", "url(assets/" + ${js(font.id)} + ")"); await f.load(); out.font = f.status; } catch (e) { out.font = "failed: " + e; }
      out.missing = String(await fetch("showsteward://app/assets/not-there.png").then((r) => r.status, (e) => "failed: " + e));
      try { out.localFonts = (await window.queryLocalFonts()).length > 0 ? "listed" : "none listed"; } catch (e) { out.localFonts = "failed: " + e; }
      return out;
    })()`);
      expect(media).toEqual({ decoded: "200 has length", played: "sought", font: "loaded", missing: "404", localFonts: "listed" });
      // The page's console is heard (a probe); anything those checks logged (the 404 above) is expected and not counted.
      await control.eval(`console.error("e2e console probe"); true`);
      await control.waitFor("true", "the console messages to arrive");
      expect(control.console.some((e) => e.level === "error" && e.message === "e2e console probe")).toBe(true);
      consoleFrom = control.console.length;

      // ---- S-A14 with the file the app was opened with; "Cancel" goes back to the library. ----
      await check("import-opened");
      expect(await control.eval(clickButton("Cancel"))).toBe(true);
      await control.waitFor(`location.hash === "#animations" && ${bodyHas("Duplicate and edit")}`, "the library");

      // ---- S-A01 library, S-A02 templates, S-A03 assets and its Fonts tab, S-A04 add files. ----
      await check("library");
      await go("#animations/new", "Start from", "templates");
      await go("#animations/assets", "Add files", "assets");
      expect(await control.eval(clickButton("Fonts")), "the Fonts tab").toBe(true);
      await control.waitFor(`document.querySelectorAll(".md-font-sample.is-loaded").length >= 2`, "font samples in their own faces");
      await check("assets-fonts");

      // Files chosen in the file dialog are granted to this window and added; a path never given is refused.
      await go("#animations/assets/add", "Choose files", "assets-add");
      // (The code comes through the context bridge too: preload.cts failure().)
      const refused = await control.eval<string>(
        `window.showsteward.request("assets.importStart", { path: ${js(picture)} }).then(() => "added", (e) => e.code)`,
      );
      expect(refused, "a path the window was not given").toBe("forbidden");
      await control.send({ op: "pick", paths: [picture, tone] });
      expect(await control.eval(clickButton("Choose files"))).toBe(true);
      await control.waitFor(
        `window.showsteward.request("assets.list", {}).then((l) => ["test-card", "test-tone"].every((n) => l.assets.some((a) => a.origin !== "built-in" && a.name.startsWith(n))))`,
        "the chosen files to be added",
        60_000,
      );
      await check("assets-add-done");

      // ---- A built-in animation, duplicated, in the editor (S-A05) and each of its screens. ----
      await go("#animations", "Duplicate and edit", "library-again");
      expect(await control.eval(clickButton("Duplicate and edit"))).toBe(true);
      const editorHash = await control.waitFor<string>(
        `/^#animations\\/(?!new$|assets|export|import)[^/]+$/.test(location.hash) && location.hash`,
        "the copy in the editor",
      );
      const id = editorHash.split("/")[1]!;
      await control.waitFor(bodyHas("Open timeline"), "the Simple view");
      await check("editor-simple");
      const screens: [string, string][] = [
        ["timeline", "Layers"],
        ["timeline-detail", "Add marker"],
        ["effects", "Particles"],
        ["sound", "Pick a sound"],
        ["text", "Sample values"],
        ["use", "Use this animation for"],
        ["preview", "Send to OBS as a test"],
      ];
      for (const [screen, marker] of screens) {
        await go(`#animations/${id}/${screen}`, marker, `editor-${screen}`);
        if (screen === "sound") {
          // Choosing a built-in sound draws its waveform from the file, read over the app scheme.
          expect(
            await control.eval(
              `(() => { const row = [...document.querySelectorAll("button, [role=option], .item")].find((e) => e.textContent.trim().startsWith("Soft chime") && !e.querySelector("button")); row?.click(); return !!row; })()`,
            ),
          ).toBe(true);
          await control.waitFor(`(document.querySelector(".snd-bigwave-bars path")?.getAttribute("d") ?? "").length > 100`, "the waveform");
          await check("editor-sound-chosen");
        }
      }
      // Done goes back where the editor was opened from: the library, on Mine where the copy is.
      await control.eval(`location.hash = ${js(`#animations/${id}`)}; true`);
      await control.waitFor(bodyHas("Open timeline"), "the Simple view again");
      expect(await control.eval(clickButton("Done"))).toBe(true);
      await control.waitFor(
        `location.hash === "#animations" && document.querySelector("[role=tab][aria-selected=true]")?.textContent.startsWith("Mine")`,
        "the library on Mine after Done",
      );
      await go(`#animations/export/${id}`, "Export to share", "export");

      // ---- A second double-click while the app runs: the second start hands its file over and exits. ----
      const second = spawn(electronPath, [appDir, sharedAgain, ...testRunArgs()], { env, stdio: "ignore", windowsHide: true });
      cleanup.push(() => second.exitCode === null && stopTestTree(second.pid));
      await Promise.race([exited(second), sleep(20_000)]);
      expect(second.exitCode, "the second start leaves it to the running one").toBe(0);
      await control.waitFor(opened("e2e second.showsteward-anim"), "the Import screen with the second file", 30_000);
      await check("import-second");

      // Every capture is a real picture of the window.
      for (const shot of seen) expect((await readFile(shot.png)).length, shot.png).toBeGreaterThan(10_000);
      expect(problems).toEqual([]);

      // ---- The windows close; the window process exits; the Core quits on request. ----
      await control.send({ op: "close" }, 5_000);
      await Promise.race([uiExit, sleep(10_000)]);
      if (ui.exitCode === null) stopTestTree(ui.pid); // a Core started straight from it can hold it open (launch-core.ts)
      expect(faultFailure(readFaultFile(join(dataRoot, "window-faults.jsonl")).faults)?.message).toBeUndefined();
      const hint = JSON.parse(await readFile(join(dataRoot, "core.json"), "utf8")) as { pid: number };
      const { connectCore } = await import("./core-launch/connect.js");
      const { ipcEndpoint, ipcKeyFile } = await import("@showsteward/core/ipc-client");
      const client = await connectCore(ipcEndpoint({ dataRoot }), ipcKeyFile(dataRoot), 5_000);
      if (client) {
        await client.request("app.quit", {}).catch(() => null);
        client.close();
      }
      const end = Date.now() + 10_000;
      while (alive(hint.pid) && Date.now() < end) await sleep(100);
      expect(alive(hint.pid), "the Core has stopped").toBe(false);
      if (keepShots) console.log(`Studio screenshots: ${shots}`);
    },
    TIME_CAP_MS + 20_000,
  );
});
