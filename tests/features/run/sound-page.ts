/**
 * The real music page, for the scenarios about the sound itself (@real-sound): fades, levels, no silence and no distortion. It is
 * open in the run's own browser, once for OBS and once as ShowSteward's own player, connected to the scenario's Core. What is made up
 * is said in sound-in-page.mjs: its time, its <audio>, and that what it plays goes to nobody. Everything it plays is measured.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { BrowserContext, Page } from "@playwright/test";
import type { PlaybackCommand, PlaybackReport } from "../../../packages/protocol/src/index.js";
import { musicSocket, type Change, type Heard, type MusicPageStandIn } from "../../../packages/core/src/music-audio/testing.js";
import type { Alongside } from "../../../packages/core/src/ports/testing.js";
import { PAGES } from "./pages.mjs";
import { soundInPage, type InPage, type Said, type Slice, type Songs, type Tone } from "./sound-in-page.mjs";
import type { Ears } from "./music-world.js";
import { theBrowser } from "./windows.js";
import type { World } from "./world.js";

/** Where the browser has it. At the Core's own address Chrome would also make a connection by itself, which it then never uses. */
const SITE = "https://music.showsteward.test";
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript" };
/** A file's usual sound. Two at once at full would be far too much, and be distorted. */
const USUAL_LEVEL = 0.8;
const NOBODY: Heard = { at: 0, song: null, position: 0, volume: 0, loud: 0 };
type Trouble = Pick<MusicPageStandIn, "refuses" | "slow">;

/** Every real music page of a scenario, moved with its pretend clock. */
export class SoundPages implements Alongside {
  private readonly open = new Set<SoundPage>();
  private readonly songs = new Map<string, Tone>();
  /** OBS can't reach ShowSteward now. */
  outOfTouch = false;

  constructor(readonly world: World) {}

  /** How a song sounds. Each has a pitch of its own, the first one's that at which how loud it is needs no weighing. */
  sounds(title: string, seconds: number, level = USUAL_LEVEL): void {
    const hz = this.songs.get(title)?.hz ?? 1_000 + this.songs.size * 700;
    if (hz > 10_000) throw new Error("A scenario about the sound itself has a dozen songs at most");
    this.songs.set(title, { hz, high: hz + 300, seconds, level });
  }
  toldOf({ slow, refuses }: Trouble): Songs {
    return { songs: Object.fromEntries(this.songs), slow: Object.fromEntries(slow), refuses: [...refuses] };
  }
  openPage(address: string, trouble: Trouble): SoundPage {
    const page = new SoundPage(this, address, trouble);
    this.open.add(page);
    this.world.after(() => page.end());
    return page;
  }
  /** The page one of the two listens to. */
  of(ears: Ears): SoundPage {
    const page = ears.page();
    if (!(page instanceof SoundPage)) throw new Error("Only a @real-sound scenario has a real music page, and this one's is closed or made up");
    return page;
  }
  /** Every connection breaks off, as when a program dies or the network does: nobody says goodbye. */
  cut(): void {
    for (const page of this.open) page.cut();
  }

  async rest(): Promise<boolean> {
    const still = await Promise.all([...this.open].map((page) => page.rest()));
    return still.every(Boolean);
  }
  async move(ms: number, leap = false): Promise<void> {
    if (leap && this.open.size > 0) throw new Error("Days of sound can't be measured: such a scenario goes without @real-sound");
    await Promise.all([...this.open].map((page) => page.move(ms)));
  }
  /** What it says of itself comes in no later than this. */
  step(): number {
    return this.open.size > 0 ? 100 : Infinity;
  }
  gone(page: SoundPage): void {
    this.open.delete(page);
  }
}

export class SoundPage implements MusicPageStandIn {
  /** What was heard in each hundredth of a second. */
  readonly slices: Slice[] = [];
  readonly told: { at: number; command: PlaybackCommand }[] = [];
  readonly tones: { at: number; ms: number }[] = [];
  device: string | null = null;
  /** The web player's sound has no scenario here yet. */
  readonly live = null;
  /** No scenario about the sound itself has the mixer on. */
  readonly mixer = null;
  liveArrives(): void {
    throw new Error("No scenario has a site heard through the real music page yet");
  }
  /** What it has told ShowSteward of what it plays. */
  readonly reports: PlaybackReport[] = [];
  private readonly sockets = new Map<number, ReturnType<typeof musicSocket>>();
  private readonly giving = new Set<Promise<unknown>>();
  private readonly origin: string;
  private readonly opened: Promise<Page>;
  private context: BrowserContext | null = null;
  private closed = false;
  /** What it has said that has come in here. */
  private came = 0;
  private traffic = 0;

  constructor(
    private readonly pages: SoundPages,
    address: string,
    private readonly trouble: Trouble,
  ) {
    this.origin = new URL(address).origin;
    this.opened = this.start(address);
    // Said where it is waited for: at rest.
    this.opened.catch(() => undefined);
  }

  private async start(address: string): Promise<Page> {
    const { origin } = this;
    const context = (this.context = await (await theBrowser()).newContext());
    await context.exposeBinding("musicPageSays", (_, said: Said) => this.hear(said));
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== SITE) return route.abort();
      const own = /^\/music\/([\w-]+\.js)?$/.exec(url.pathname);
      if (own) {
        const file = own[1] ?? "index.html";
        return route.fulfill({ contentType: TYPES[path.extname(file)], body: await readFile(path.join(PAGES, "music", file)) });
      }
      const { range } = route.request().headers();
      const answer = await fetch(url.href.replace(SITE, origin), { headers: { Origin: origin, ...(range ? { Range: range } : {}) } }).catch(() => null);
      if (!answer) return route.abort();
      return route.fulfill({ status: answer.status, headers: Object.fromEntries(answer.headers), body: Buffer.from(await answer.arrayBuffer()) });
    });
    await context.addInitScript(soundInPage, { ...this.pages.toldOf(this.trouble), now: this.pages.world.time.now() });
    const page = await context.newPage();
    const { broken } = this.pages.world.windows;
    page.on("pageerror", (err) => broken.push(`the music page: ${err.message}`));
    page.on("console", (line) => line.type() === "error" && broken.push(`the music page: ${line.text()}`));
    await page.goto(address.replace(origin, SITE));
    return page;
  }

  // ------------------------------------------------------------ its connection

  private hear(said: Said): void {
    this.came++;
    this.traffic++;
    if ("opens" in said) {
      if (this.pages.outOfTouch) return this.give(said.socket, "close", 1006);
      const { host, pathname } = new URL(said.opens);
      if (host !== new URL(SITE).host) throw new Error(`The music page asks for ${host}`);
      const mine = musicSocket(`${this.origin.replace("http", "ws")}${pathname}`, said.key, {
        open: () => this.give(said.socket, "open"),
        message: (text) => {
          this.note(text);
          this.give(said.socket, "message", text);
        },
        close: (code) => {
          if (this.sockets.get(said.socket) !== mine) return;
          this.sockets.delete(said.socket);
          this.give(said.socket, "close", code);
        },
      });
      this.sockets.set(said.socket, mine);
    } else if ("text" in said) {
      const { report } = JSON.parse(said.text) as { report?: PlaybackReport };
      if (report) this.reports.push(report);
      this.sockets.get(said.socket)?.send(said.text);
    } else this.sockets.get(said.socket)?.close();
  }
  private note(text: string): void {
    const message = JSON.parse(text) as { kind: string; command?: PlaybackCommand; ms?: number };
    const at = this.pages.world.time.now();
    if (message.kind === "command") this.told.push({ at, command: message.command! });
    if (message.kind === "tone") this.tones.push({ at, ms: message.ms! });
  }
  private give(socket: number, type: "open" | "message" | "close", data?: unknown): void {
    this.traffic++;
    const songs = this.pages.toldOf(this.trouble);
    const given = this.opened
      .then((page) =>
        page.evaluate(([songs, socket, type, data]) => (globalThis as unknown as { heard: InPage }).heard.gives(songs, socket, type, data), [
          songs,
          socket,
          type,
          data,
        ] as const),
      )
      .catch((err: unknown) => void (this.closed || this.pages.world.windows.broken.push(`the music page: ${String(err)}`)))
      .finally(() => this.giving.delete(given));
    this.giving.add(given);
  }
  cut(): void {
    for (const [socket, connection] of this.sockets) {
      this.sockets.delete(socket);
      connection.cut();
      this.give(socket, "close", 1006);
    }
  }

  // ------------------------------------------------------------ its time

  async move(ms: number): Promise<void> {
    if (this.closed) return;
    const page = await this.opened;
    this.slices.push(...(await page.evaluate((ms) => (globalThis as unknown as { heard: InPage }).heard.move(ms), ms)));
  }
  async rest(): Promise<boolean> {
    if (this.closed) {
      await this.end();
      return true;
    }
    const page = await this.opened;
    const before = this.traffic;
    await Promise.all(this.giving);
    const { said, still } = await page.evaluate(() => (globalThis as unknown as { heard: InPage }).heard.rest());
    if (!still || this.came < said || this.traffic !== before) {
      await new Promise((resolve) => setImmediate(resolve));
      return false;
    }
    return true;
  }

  // ------------------------------------------------------------ what is heard

  /** The one that is heard most: while one fades into another, both are in `slices`. */
  private static of({ at, sounds }: Slice): Heard {
    const [most] = [...sounds].sort((a, b) => b.loud - a.loud);
    return most ? { at, song: most.title, position: most.place, volume: most.loud, loud: most.loud } : { ...NOBODY, at };
  }
  get heard(): Heard[] {
    return this.slices.map((slice) => SoundPage.of(slice));
  }
  get changes(): Change[] {
    throw new Error("What gives way to what is in `slices` here");
  }
  hears(at = this.pages.world.time.now()): Heard {
    const then = this.closed ? undefined : this.slices.findLast((slice) => slice.at <= at);
    return then ? { ...SoundPage.of(then), at } : { ...NOBODY, at };
  }
  /** What it plays goes to no device at all. */
  devicesChanged(): void {}
  /** Windows would show ShowSteward as something that plays. */
  async seenByWindows(): Promise<boolean> {
    return (await this.opened).evaluate(() => (globalThis as unknown as { heard: InPage }).heard.seenByWindows());
  }
  get refuses(): Set<string> {
    return this.trouble.refuses;
  }
  get slow(): Map<string, number> {
    return this.trouble.slow;
  }

  // ------------------------------------------------------------ closing

  private ending: Promise<void> | null = null;
  close(): void {
    this.closed = true;
    for (const connection of this.sockets.values()) connection.close();
    this.sockets.clear();
    void this.end();
  }
  end(): Promise<void> {
    this.closed = true;
    return (this.ending ??= this.opened
      .then(
        () => this.context?.close(),
        () => this.context?.close(),
      )
      .then(() => this.pages.gone(this)));
  }
}
