/**
 * The half of Electron that shows other people's pages, as far as the web player's window code uses it
 * (apps/desktop/src/web-player): sessions, views, small windows, and the pages in them. That code decides everything; this does
 * what Electron 45 does with its answers, in the same order and with the same codes. What a page has on it is sites-world.ts's.
 */
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import http from "node:http";
import type { Socket } from "node:net";
import type { WebSoundLink } from "../../../packages/protocol/src/index.js";
import type { SoundEvent, SoundPage } from "../../../apps/desktop/src/web-player/sound-protocol.js";
import type { Internet } from "./internet.js";

/** What Electron's own `app` tells of: each page as it is made. */
export const appEvents = new EventEmitter();
const everything = new Set<Contents>();
let ids = 0;
/** The scenario's own, and its sessions, which are kept when ShowSteward closes. */
let internet: Internet;
const sessions = new Map<string, Session>();
export function useInternet(next: Internet): void {
  if (internet === next) return;
  internet = next;
  sessions.clear();
  everything.clear();
}
export const online = { isOnline: (): boolean => internet.online };
export const allContents = { getAllWebContents: (): Contents[] => [...everything] };

const stoppable = <T extends object>(details: T): T & { defaultPrevented: boolean; preventDefault: () => void } => {
  const event = { ...details, defaultPrevented: false, preventDefault: () => void (event.defaultPrevented = true) };
  return event;
};

// ------------------------------------------------------------ sessions

const ABORTED = -3;
const TIMED_OUT = -7;
const BLOCKED_BY_CLIENT = -20;
const FAILED = -2;
const TUNNEL_FAILED = -111;
/** How long Chromium waits for a proxy to let it through. */
const TUNNEL_WITHIN_MS = 30_000;
const ON_THIS_COMPUTER = /^(localhost|127\.[\d.]+|\[::1\])$/;

type Asked = { url: string; resourceType: string; webContentsId?: number };
type Got = { url: string; attachment: boolean } | { failed: number };
type Permission = (contents: unknown, permission: string, done: (given: boolean) => void, details: object) => void;
type Check = (contents: unknown, permission: string, origin: string, details: object) => boolean;
type DisplayMedia = (request: object, done: (given: { audio?: unknown; video?: unknown }) => void) => void;

export class Session extends EventEmitter {
  private proxy: { port: number; bypass: string } | null = null;
  private before: ((asked: Asked, done: (answer: { cancel?: boolean; redirectURL?: string }) => void) => void) | null = null;
  private started: ((asked: Asked) => void) | null = null;
  private permission: Permission | null = null;
  private check: Check | null = null;
  private device: ((details: object) => boolean) | null = null;
  private displayMedia: DisplayMedia | null = null;
  private files: ((request: Request) => Promise<Response>) | null = null;
  /** The sites that somebody has signed in to here, by their host. */
  readonly signedIn = new Set<string>();

  constructor(readonly partition: string) {
    super();
  }
  readonly webRequest = {
    onBeforeRequest: (decide: Session["before"]) => void (this.before = decide),
    onResponseStarted: (told: Session["started"]) => void (this.started = told),
  };
  readonly protocol = { handle: (_scheme: string, answer: (request: Request) => Promise<Response>) => void (this.files = answer) };
  readonly cookies = { flushStore: () => Promise.resolve() };
  setProxy({ mode, proxyRules = "", proxyBypassRules = "" }: { mode: string; proxyRules?: string; proxyBypassRules?: string }): Promise<void> {
    if (mode === "direct") this.proxy = null;
    else this.proxy = { port: Number(new URL(proxyRules).port), bypass: proxyBypassRules };
    return Promise.resolve();
  }
  closeAllConnections = (): Promise<void> => Promise.resolve();
  setPermissionRequestHandler = (decide: Permission | null): void => void (this.permission = decide);
  setPermissionCheckHandler = (decide: Check | null): void => void (this.check = decide);
  setDevicePermissionHandler = (decide: Session["device"]): void => void (this.device = decide);
  setDisplayMediaRequestHandler = (decide: DisplayMedia | null): void => void (this.displayMedia = decide);
  clearStorageData = (): Promise<void> => (this.signedIn.clear(), Promise.resolve());
  clearCache = (): Promise<void> => Promise.resolve();
  clearAuthCache = (): Promise<void> => Promise.resolve();
  clearHostResolverCache = (): Promise<void> => Promise.resolve();

  /** Whether a page is given this. With nobody to decide, Electron says yes. */
  async gives(contents: Contents, permission: string, details: { mediaTypes?: string[]; mediaType?: string } = {}): Promise<boolean> {
    const requestingUrl = contents.getURL();
    const allowed = this.check?.(contents, permission, new URL(requestingUrl).origin, { ...details, requestingUrl, isMainFrame: true }) ?? true;
    const given = await new Promise<boolean>((resolve) =>
      this.permission ? this.permission(contents, permission, resolve, { ...details, requestingUrl, isMainFrame: true }) : resolve(true),
    );
    return allowed || given;
  }
  /** Somebody's sound or screen. With nobody to hand one over there is none. */
  async givesSoundOrPicture(origin: string, wants: { audio: boolean; video: boolean }): Promise<{ audio?: unknown; video?: unknown }> {
    const decide = this.displayMedia;
    if (!decide) return {};
    return new Promise((resolve) => decide({ securityOrigin: origin, videoRequested: wants.video, audioRequested: wants.audio, userGesture: true }, resolve));
  }
  /** The app's own files. */
  async ownFile(url: string): Promise<boolean> {
    return (await this.files?.(new Request(url)))?.status === 200;
  }

  /** Asks the network for something, as far as the app lets it. */
  async ask(address: string, resourceType: string, by?: Contents): Promise<Got> {
    // As a browser writes it: without the port it has anyway.
    let url = new URL(address).href;
    const asked = (): Asked => ({ url, resourceType, ...(by ? { webContentsId: by.id } : {}) });
    for (let again = true; again;) {
      const { before } = this;
      const answer = await new Promise<{ cancel?: boolean; redirectURL?: string }>((resolve) => (before ? before(asked(), resolve) : resolve({})));
      if (answer.cancel) return { failed: BLOCKED_BY_CLIENT };
      again = answer.redirectURL !== undefined;
      url = answer.redirectURL ?? url;
    }
    const to = new URL(url);
    const secure = to.protocol === "https:" || to.protocol === "wss:";
    const port = Number(to.port) || (secure ? 443 : 80);
    const beside = !this.proxy || (ON_THIS_COMPUTER.test(to.hostname) && !this.proxy.bypass.includes("<-loopback>"));
    // Through a proxy, what isn't secure is asked of the proxy itself.
    const way = beside ? internet.straight(to.hostname, port) : secure ? await this.tunnel(to.hostname, port) : null;
    if (way === null) return { failed: FAILED };
    if (typeof way === "number") return { failed: way };
    return new Promise((resolve) => {
      const request = http.request({ createConnection: () => way, host: to.hostname, path: `${to.pathname}${to.search}`, headers: { host: to.host } });
      request.on("error", () => resolve({ failed: FAILED }));
      request.on("response", (response) => {
        response.resume();
        this.started?.(asked());
        response.on("end", () => resolve({ url, attachment: response.headers["content-disposition"] !== undefined }));
      });
      request.end();
    });
  }
  private tunnel(host: string, port: number): Promise<Socket | number> {
    return new Promise((resolve) => {
      const request = http.request({ host: "127.0.0.1", port: this.proxy!.port, method: "CONNECT", path: `${host}:${port}`, agent: false });
      const late = setTimeout(() => {
        resolve(TIMED_OUT);
        request.destroy();
      }, TUNNEL_WITHIN_MS);
      request.on("error", () => (clearTimeout(late), resolve(TUNNEL_FAILED)));
      request.on("connect", (answer, socket: Socket) => {
        clearTimeout(late);
        if (answer.statusCode === 200) return resolve(socket);
        socket.destroy();
        resolve(TUNNEL_FAILED);
      });
      request.end();
    });
  }
}
export const session = {
  fromPartition(partition: string): Session {
    const found = sessions.get(partition) ?? new Session(partition);
    sessions.set(partition, found);
    return found;
  },
};
/** Every session there has been on this computer whose name begins so. */
export const sessionsCalled = (start: string): Session[] => [...sessions.values()].filter(({ partition }) => partition.startsWith(start));

// ------------------------------------------------------------ views and windows

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export class View {
  readonly children: View[] = [];
  private shown = true;
  private box: Box = { x: 0, y: 0, width: 0, height: 0 };
  addChildView(view: View): void {
    this.removeChildView(view);
    this.children.push(view);
  }
  removeChildView(view: View): void {
    const at = this.children.indexOf(view);
    if (at >= 0) this.children.splice(at, 1);
  }
  setBounds(box: Box): void {
    this.box = box;
  }
  getBounds(): Box {
    return this.box;
  }
  setVisible(on: boolean): void {
    this.shown = on;
  }
  getVisible(): boolean {
    return this.shown;
  }
  setBackgroundColor(): void {}
  /** What of a page in here can be seen, in the pixels of the window this is all of; null: nothing. */
  seen(contents: Contents): Box | null {
    for (const view of this.children) {
      if (!view.shown) continue;
      const [frame, inside] = [view.box, view instanceof WebContentsView && view.webContents === contents ? view.box : view.seen(contents)];
      if (!inside) continue;
      if (inside === frame) return frame;
      // Cut to the frame it is in.
      const [left, top] = [Math.max(0, inside.x), Math.max(0, inside.y)];
      const [right, bottom] = [Math.min(frame.width, inside.x + inside.width), Math.min(frame.height, inside.y + inside.height)];
      return right > left && bottom > top ? { x: frame.x + left, y: frame.y + top, width: right - left, height: bottom - top } : null;
    }
    return null;
  }
}
export class WebContentsView extends View {
  readonly webContents: Guest;
  constructor({ webPreferences }: { webPreferences: { session: Session } }) {
    super();
    this.webContents = new Guest(webPreferences.session);
  }
}
/** A window, of the app's own or a small one that a site has opened. */
export class Window extends EventEmitter {
  readonly contentView = new View();
  title = "";
  private closed = false;
  constructor(readonly webContents: Contents) {
    super();
  }
  isDestroyed = (): boolean => this.closed;
  isVisible = (): boolean => !this.closed;
  isMinimized = (): boolean => false;
  removeMenu(): void {}
  setTitle(title: string): void {
    this.title = title;
  }
  destroy(): void {
    if (this.closed) return;
    this.closed = true;
    this.webContents.destroy();
    this.emit("closed");
  }
}

// ------------------------------------------------------------ pages

/** One page's end, as the window code knows it. */
export class Contents extends EventEmitter {
  readonly id = ++ids;
  readonly mainFrame: { url: string };
  private gone = false;
  protected muted = false;
  constructor(url = "") {
    super();
    this.mainFrame = { url };
    everything.add(this);
    appEvents.emit("web-contents-created", {}, this);
  }
  isDestroyed(): boolean {
    return this.gone;
  }
  destroy(): void {
    if (this.gone) return;
    this.gone = true;
    everything.delete(this);
    this.emit("destroyed");
  }
  getURL(): string {
    return this.mainFrame.url;
  }
  getZoomFactor = (): number => 1;
  setAudioMuted(on: boolean): void {
    this.muted = on;
  }
  isAudioMuted(): boolean {
    return this.muted;
  }

  // What it plays. Windows and the window code are told by these, whoever's page it is.
  private sounds = false;
  /** Starts or stops what plays in it. */
  plays(on: boolean): void {
    if (on === this.sounds || this.gone) return;
    this.sounds = on;
    this.emit(on ? "media-started-playing" : "media-paused");
    this.emit("audio-state-changed", { audible: on });
  }
  isCurrentlyAudible(): boolean {
    return this.sounds && !this.gone;
  }
}

interface NewWindow {
  url: string;
  disposition: "foreground-tab" | "new-window";
}
type Decision = { action: "deny" } | { action: "allow"; overrideBrowserWindowOptions?: { webPreferences?: { session?: Session } } };

/** A page of somebody else's, or the app's hidden one that takes its sound. */
export class Guest extends Contents {
  title = "";
  /** It does nothing any more, and answers nobody. */
  stuck = false;
  /** The browser's own page is there, which says that this one didn't come. */
  failed = false;
  private turn = 0;
  private loading = false;
  private readonly past: string[] = [];
  private decides: ((asked: NewWindow) => Decision) | null = null;
  private udpStays = false;
  private sound: SoundPage | null = null;

  constructor(readonly session: Session) {
    super();
  }
  getTitle = (): string => this.title || this.getURL();
  isLoadingMainFrame = (): boolean => this.loading;
  focus(): void {}
  setWindowOpenHandler(decide: (asked: NewWindow) => Decision): void {
    this.decides = decide;
  }
  setWebRTCIPHandlingPolicy(policy: string): void {
    this.udpStays = policy === "disable_non_proxied_udp";
  }
  readonly navigationHistory = {
    canGoBack: (): boolean => this.past.length > 0,
    goBack: (): void => void this.go(this.past.pop()!, true).catch(() => undefined),
  };
  loadURL(url: string): Promise<void> {
    if (!url.startsWith("showsteward:")) return this.go(url);
    this.mainFrame.url = url;
    return this.session.ownFile(url).then((there) => {
      if (!there) throw new Error(`ERR_FILE_NOT_FOUND (-6) loading ${url}`);
      this.sound = soundPage(this.session, (connected) => this.emit("sound-connected", connected));
    });
  }
  reload(): void {
    void this.go(this.getURL(), true).catch(() => undefined);
  }
  close(): void {
    this.plays(false);
    this.destroy();
  }
  /** Its process ends, and what it was with it. */
  forcefullyCrashRenderer(): void {
    this.turn++;
    this.loading = this.stuck = false;
    this.plays(false);
    this.emit("render-process-gone", {}, { reason: "killed", exitCode: 1 });
  }
  executeJavaScript(code: string): Promise<unknown> {
    const [, name = "", given = ""] = /^webPlayerSound\.(\w+)\((.*)\)$/.exec(code) ?? [];
    const page = this.sound as unknown as Record<string, (...args: unknown[]) => unknown> | null;
    if (!page?.[name]) return Promise.reject(new Error(`No scenario runs this in a page: ${code}`));
    return Promise.resolve(page[name](...(given ? [JSON.parse(given) as unknown] : [])));
  }

  /** To another address. What is there goes on until the site has answered, as in any browser. */
  private async go(address: string, same = false): Promise<void> {
    const mine = ++this.turn;
    const from = this.getURL();
    this.loading = true;
    this.emit("did-start-loading");
    this.emit("did-start-navigation", { url: address, isMainFrame: true, isSameDocument: false });
    const got = await this.session.ask(address, "mainFrame", this);
    // Another was asked for meanwhile, or the page has gone. Stuck, it takes no notice of the answer.
    if (this.isDestroyed() || mine !== this.turn || this.stuck) return;
    const failed = "failed" in got ? got.failed : got.attachment ? ABORTED : null;
    if ("url" in got && got.attachment) this.download(got.url);
    if (failed !== ABORTED) {
      this.plays(false);
      this.failed = failed !== null;
      this.mainFrame.url = "url" in got ? got.url : address;
      if (failed === null && !same && from !== "") this.past.push(from);
    }
    if (failed === null) this.emit("did-navigate", {}, this.getURL());
    else this.emit("did-fail-load", {}, failed, `ERR ${failed}`, address, true);
    this.loading = false;
    this.emit("did-stop-loading");
    if (failed !== null) throw new Error(`ERR (${failed}) loading ${address}`);
  }
  private download(url: string): void {
    const event = stoppable({});
    this.session.emit("will-download", event, { getURL: () => url, getFilename: () => url.split("/").at(-1) }, this);
    this.emit("asked-for-download", { url, stopped: event.defaultPrevented });
  }

  // ------------------------------------------------------------ what a page does, or a person in it

  /** Somebody presses the mouse button in it. */
  pressed(): void {
    this.emit("before-mouse-event", {}, { type: "mouseDown" });
    this.emit("before-mouse-event", {}, { type: "mouseUp" });
  }
  /** A key goes to it, unless the app keeps that one. */
  key(key: string): void {
    for (const type of ["keyDown", "keyUp"] as const) this.emit("before-input-event", stoppable({}), { type, key, isAutoRepeat: false });
  }
  /** The page sends itself somewhere: a link in it. */
  async goesTo(url: string): Promise<void> {
    const event = stoppable({ url, isMainFrame: true });
    this.emit("will-frame-navigate", event);
    if (!event.defaultPrevented) await this.go(url).catch(() => undefined);
  }
  /** Another address of the page it is on: what plays in it goes on. */
  movesTo(url: string): void {
    this.mainFrame.url = url;
    this.emit("did-navigate-in-page", {}, url, true);
  }
  /** It asks for a tab or a window. Gives the window, when it got one. */
  async opens(asked: NewWindow): Promise<Window | null> {
    const answer = this.decides?.(asked) ?? { action: "allow" as const };
    if (answer.action === "deny") return null;
    const guest = new Guest(("overrideBrowserWindowOptions" in answer && answer.overrideBrowserWindowOptions?.webPreferences?.session) || this.session);
    const window = new Window(guest);
    this.emit("did-create-window", window, { url: asked.url });
    await guest.loadURL(asked.url).catch(() => undefined);
    return window;
  }
  /** Sound and pictures by the browser's own way between two computers, which asks no server first. */
  reachesOut(host: string, port: number): boolean {
    if (!this.udpStays) internet.straight(host, port).on("error", () => undefined);
    return !this.udpStays;
  }
}

// ------------------------------------------------------------ the sound of a page

/** What the hidden page has connected: the sound of `from` goes to whoever answered with this key. */
export interface SoundConnected {
  key: string;
  from: Contents;
  /** Whether it is still connected. */
  open: () => boolean;
}
/** renderer/web-player-sound.ts, without a browser's WebRTC: the same questions and answers, and what is connected by them. */
function soundPage(session: Session, connected: (one: SoundConnected) => void): SoundPage {
  const links = new Map<string, { key: string; answered: boolean }>();
  const events: SoundEvent[] = [];
  let waiting: ((event: SoundEvent) => void) | null = null;
  let taken: Contents | null = null;
  const tell = (event: SoundEvent): void => {
    if (!waiting) return void events.push(event);
    const done = waiting;
    waiting = null;
    done(event);
  };
  return {
    async capture() {
      const { audio } = await session.givesSoundOrPicture("showsteward://app", { audio: true, video: false });
      taken = [...everything].find(({ mainFrame }) => mainFrame === audio) ?? null;
      return taken ? "" : "NotAllowedError";
    },
    links(list: readonly WebSoundLink[]) {
      for (const [id, { key }] of [...links]) if (!list.some((wanted) => wanted.id === id && wanted.key === key)) links.delete(id);
      const from = taken;
      if (!from) return;
      for (const { id, key, offer, answer } of list) {
        const link = links.get(id);
        if (!link && offer !== null) tell({ type: "offer", id, key, sdp: null });
        else if (!link) {
          links.set(id, { key, answered: false });
          tell({ type: "offer", id, key, sdp: offerOf(key) });
        } else if (answer !== null && !link.answered) {
          link.answered = true;
          connected({ key, from, open: () => links.get(id) === link });
        }
      }
    },
    next: () =>
      new Promise((resolve) => {
        const event = events.shift();
        if (event) resolve(event);
        else waiting = resolve;
      }),
  };
}
/** As Chromium writes one: sound only, at an address of this computer's that it hides behind a name. */
const offerOf = (key: string): string =>
  [
    "v=0",
    "o=- 1 2 IN IP4 127.0.0.1",
    `s=${key}`,
    "t=0 0",
    "m=audio 9 UDP/TLS/RTP/SAVPF 111",
    "c=IN IP4 0.0.0.0",
    `a=candidate:1 1 udp 2113937151 ${randomUUID()}.local 50000 typ host generation 0`,
    "a=rtpmap:111 opus/48000/2",
    "a=sendonly",
    "",
  ].join("\r\n");
