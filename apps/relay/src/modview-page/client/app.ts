/**
 * The page's one controller: signing in (MV-01), the live link to the streamer's ShowSteward through the relay
 * (sealed frames, MV-03 to MV-16), what happens when it goes (MV-09, MV-10), moderating on Twitch as the mod, and
 * held changes. Screens draw from `m` and come back here through the `Ctl` methods.
 */
import { deviceIdOf, liveKeys, newNonce, type LiveKeys } from "@showsteward/protocol/modview-crypto";
import {
  MODVIEW_LIMITS,
  deviceCheckOf,
  modChannelsPath,
  modLiveProtocols,
  modViewWindowSessionSchema,
  mvChannelsSchema,
  mvCopyEnvelopeSchema,
  mvHeldListSchema,
  mvSessionSchema,
  readAllModChannels,
  type ModAction,
  type ModAppFrame,
  type ModAsk,
  type ModTick,
  type ModViewWindowBridge,
  type MvPageToRelay,
  type MvRelayToPage,
  type MvSession,
} from "@showsteward/protocol/modview";
import { areaOfPath, hasArea, offlineAreas, viewsToWatch, type Area, type OfflineArea } from "./areas.js";
import { newId, openAppFrame, openCopy, openMine, readAnswer, readRelayMessage, sealPageFrame } from "./frames.js";
import { sealHeld } from "./held.js";
import { pathFor, readPath, type PageOptions } from "./options.js";
import type { Pressing } from "./press.js";
import * as store from "./store.js";
import { authorizeUrl, helixRequest, idTokenName, moddedChannels, readHelix, readReturn, type ModCall } from "./twitch.js";
import type { Child } from "./dom.js";
import type { Banner, Ctl, Model } from "./types.js";
import { closeMeaning, closeTime } from "./words.js";

const RETRY_MS = [1000, 2000, 5000, 10_000, 20_000, 30_000];
/** New chat lines alone are drawn at most this often: a busy chat sends ten a second, and each draws the whole page. */
const CHAT_DRAW_MS = 250;
/** Twitch's list of the channels this mod mods for is asked for again after this long. */
const MODDED_MS = 60_000;
const OFFLINE_AREAS: readonly string[] = ["home", "wheels", "games", "points", "giveaways", "rewards", "waiting"];

type Pending = { kind: "act"; resolve: (ok: boolean) => void } | { kind: "ask"; type: ModAsk["type"]; resolve: (answer: unknown) => void };

export class App implements Ctl {
  readonly m: Model;
  private readonly bridge: ModViewWindowBridge | null;
  private socket: WebSocket | null = null;
  private keys: LiveKeys | null = null;
  /** This page's own nonce, in the "join" ShowSteward hasn't answered yet. */
  private nonce: string | null = null;
  private pending = new Map<string, Pending>();
  private retries = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private lostTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  /** MV-17's list being read, page by page (refreshChannels). */
  private channelsReading: Promise<void> | null = null;
  /** The list a sign-in came with being checked with Twitch. */
  private channelsListed: Promise<void> = Promise.resolve();
  private modded: { token: string; at: number; channels: Promise<ReadonlyMap<string, string> | null> } | null = null;
  private drawQueued = false;
  /** A redraw that waits for the press to end (press.ts). */
  private drawHeld = false;
  private drawnAt = 0;
  private chatTimer: ReturnType<typeof setTimeout> | null = null;
  /** The relay's messages, handled one after another: a frame waits for the keys the "ready" before it makes. */
  private inbox: Promise<void> = Promise.resolve();
  /** Bumped whenever the channel or the sign-in changes: late answers from before are dropped (lesson 18). */
  private generation = 0;
  private wasIn = false;
  private lastWatch = "";

  constructor(
    options: PageOptions,
    bridge: ModViewWindowBridge | null,
    private readonly draw: (ctl: App) => void,
  ) {
    this.bridge = bridge;
    const route = readPath(location.pathname);
    this.m = {
      options,
      inWindow: bridge !== null,
      channel: route.channel ?? options.channel,
      area: areaOfPath(route.area) ?? (OFFLINE_AREAS.includes(route.area ?? "") ? (route.area as OfflineArea) : "home"),
      now: Date.now(),
      phone: false,
      wide: false,
      stage: { kind: "boot" },
      session: null,
      user: null,
      device: null,
      deviceCheck: null,
      twitchEnded: false,
      channels: [],
      channelsUnchecked: false,
      link: { status: "idle", unreachable: false, channelKey: null, channelId: null, appOn: false },
      level: null,
      ticks: new Set(),
      welcome: null,
      views: {},
      chat: [],
      banners: [],
      sheet: null,
      menu: false,
      toast: null,
      offline: { loaded: false, copy: null, copyMissing: false, held: [], handled: [], heldError: null },
      drafts: new Map(),
      ui: new Map(),
    };
  }

  // ---------------------------------------------------------------- drawing

  /** The panic button while it is held: redraws wait (panic.ts). */
  readonly holding = { active: false };
  /** Any other press on the page (press.ts, from main.ts): redraws wait for it too, or its click would be lost. */
  pressing: Pressing = { active: false };

  redraw(): void {
    if (this.drawQueued) return;
    this.drawQueued = true;
    requestAnimationFrame(this.runDraw);
  }

  private readonly runDraw = (): void => {
    if (this.pressing.active) return void (this.drawHeld = true);
    if (this.holding.active) return void setTimeout(() => requestAnimationFrame(this.runDraw), 100);
    this.drawQueued = false;
    this.m.now = this.drawnAt = Date.now();
    this.draw(this);
  };

  /** The press has ended: what waited for it is drawn, after the click has done its work. */
  pressEnded(): void {
    if (!this.drawHeld) return;
    this.drawHeld = false;
    requestAnimationFrame(this.runDraw);
  }

  /** For chat lines only. */
  private redrawChat(): void {
    if (this.drawQueued || this.chatTimer) return;
    this.chatTimer = setTimeout(
      () => {
        this.chatTimer = null;
        this.redraw();
      },
      Math.max(0, Math.min(CHAT_DRAW_MS, this.drawnAt + CHAT_DRAW_MS - Date.now())),
    );
  }

  setSize(phone: boolean, wide: boolean): void {
    if (this.m.phone === phone && this.m.wide === wide) return;
    this.m.phone = phone;
    this.m.wide = wide;
    this.watch();
    this.redraw();
  }

  toast(words: string): void {
    this.m.toast = words;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.m.toast = null;
      this.redraw();
    }, 3500);
    this.redraw();
  }

  draft(key: string, initial: string): string {
    return this.m.drafts.get(key) ?? initial;
  }
  setDraft(key: string, value: string): void {
    this.m.drafts.set(key, value);
  }
  dropDrafts(prefix: string): void {
    for (const key of [...this.m.drafts.keys()]) if (key.startsWith(prefix)) this.m.drafts.delete(key);
  }
  ui<T>(key: string, initial: T): T {
    return this.m.ui.has(key) ? (this.m.ui.get(key) as T) : initial;
  }
  setUi(key: string, value: unknown): void {
    this.m.ui.set(key, value);
    this.redraw();
  }

  banner(banner: Omit<Banner, "id" | "area"> & { area?: Banner["area"] }): void {
    const id = `${banner.tone}:${banner.title}`;
    this.m.banners = [...this.m.banners.filter((each) => each.id !== id), { ...banner, id, area: banner.area === undefined ? this.m.area : banner.area }];
    this.redraw();
  }
  dismiss(id: string): void {
    this.m.banners = this.m.banners.filter((banner) => banner.id !== id && !banner.id.endsWith(`:${id}`));
    this.redraw();
  }
  private dropBanner(title: string): void {
    this.m.banners = this.m.banners.filter((banner) => !banner.id.endsWith(`:${title}`));
  }

  openSheet(key: string, draw: () => Child): void {
    this.m.sheet = { key, draw };
    this.m.menu = false;
    this.redraw();
  }
  closeSheet(): void {
    this.m.sheet = null;
    this.redraw();
  }

  // ---------------------------------------------------------------- where the page is

  go(area: Area | OfflineArea): void {
    const offline = this.m.link.status === "offline";
    const allowed = offline ? (OFFLINE_AREAS.includes(area) ? area : "home") : area === "waiting" || !hasArea(this.m.ticks, area) ? "home" : area;
    this.m.area = allowed;
    this.m.sheet = null;
    this.m.menu = false;
    if (this.m.channel !== null) history.pushState(null, "", pathFor({ channel: this.m.channel, area: allowed === "home" ? null : allowed }));
    this.watch();
    this.redraw();
  }

  onPopState(): void {
    const route = readPath(location.pathname);
    if (route.channel !== this.m.channel) {
      this.openChannel(route.channel, false);
      return;
    }
    const area = areaOfPath(route.area) ?? (OFFLINE_AREAS.includes(route.area ?? "") ? (route.area as OfflineArea) : "home");
    this.m.area = area;
    this.m.sheet = null;
    this.watch();
    this.redraw();
  }

  openTwitchMod(): string {
    return `https://www.twitch.tv/moderator/${this.m.channel ?? ""}`;
  }

  // ---------------------------------------------------------------- signing in (MV-01)

  async boot(): Promise<void> {
    if (this.bridge) return this.windowSession();
    const back = readReturn(location.hash, location.search);
    if (back !== null) {
      const sent = store.pending.get();
      store.pending.set(null);
      // The token must not stay in the address bar or the history.
      history.replaceState(null, "", sent?.path ?? pathFor({ channel: this.m.channel, area: null }));
      const route = readPath(location.pathname);
      this.m.channel = route.channel;
      this.m.area = areaOfPath(route.area) ?? "home";
      if (sent === null || back.state !== sent.state)
        return this.stage({ kind: "sign-in", note: "That sign-in didn't start on this page, so it wasn't used. Sign in again." });
      if (back.kind === "refused") {
        return this.stage({
          kind: "sign-in",
          note: back.error === "access_denied" ? "You didn't allow it on Twitch, so you aren't signed in." : "Twitch didn't sign you in. Try again.",
        });
      }
      store.token.set(back.accessToken);
      return this.startSession(back.idToken, sent.nonce);
    }
    const kept = store.session.get();
    if (kept !== null) {
      this.useSession(kept);
      if (store.token.get() === null) this.m.twitchEnded = true;
      const device = await store.deviceKey().catch(() => null);
      if (device === null)
        return this.stage({
          kind: "failed",
          title: "This browser can't keep the mod view's key",
          words: "Try another browser, or one that isn't in private mode.",
        });
      this.m.device = device.pair;
      void this.checkDevice(device.pair.publicKey);
      return this.afterSession();
    }
    this.stage({ kind: "sign-in", note: null });
  }

  signIn(forceVerify: boolean): void {
    if (this.bridge) return void this.windowSession();
    const { clientId, twitchAuthBase, redirectUri } = this.m.options;
    if (clientId === null) {
      return this.stage({
        kind: "failed",
        title: "Signing in isn't ready yet",
        words: "ShowSteward's Twitch sign-in isn't set up on this website yet. Try again later.",
      });
    }
    const state = store.randomWord();
    const nonce = store.randomWord();
    store.pending.set({ state, nonce, path: pathFor({ channel: this.m.channel, area: this.m.area === "home" ? null : this.m.area }), at: Date.now() });
    location.assign(authorizeUrl({ authBase: twitchAuthBase, clientId, redirectUri, state, nonce, forceVerify }));
  }

  async signOut(): Promise<void> {
    const session = this.m.session;
    this.closeLink();
    store.forgetAll();
    this.m.session = null;
    this.m.user = null;
    if (session)
      await fetch("/v1/mods/sessions", { method: "DELETE", headers: { Authorization: `Bearer ${session.session}` }, credentials: "omit" }).catch(
        () => undefined,
      );
    this.stage({ kind: "sign-in", note: null });
  }

  private stage(stage: Model["stage"]): void {
    this.m.stage = stage;
    this.m.sheet = null;
    this.m.menu = false;
    this.redraw();
  }

  private useSession(session: MvSession): void {
    this.m.session = session;
    this.m.user = session.user;
    // In a ShowSteward window its own ShowSteward has checked them with Twitch.
    this.m.channels = this.bridge ? session.channels : [];
    if (this.bridge) return;
    // More channels than a sign-in's first page: the rest are read in pages.
    this.channelsListed = session.channelsNext ? this.refreshChannels() : this.showChannels(session.channels);
  }

  /** Every channel Twitch says this mod mods for, asked with their own sign-in; null when it can't be told. */
  private twitchChannels(): Promise<ReadonlyMap<string, string> | null> {
    const token = store.token.get();
    const { clientId, twitchApiBase } = this.m.options;
    if (token === null || clientId === null || this.m.user === null) return Promise.resolve(null);
    if (this.modded?.token !== token || Date.now() - this.modded.at > MODDED_MS) {
      const asked = { token, at: Date.now(), channels: moddedChannels(twitchApiBase, clientId, token, this.m.user.userId) };
      this.modded = asked;
      void asked.channels.then((channels) => {
        if (channels === null && this.modded === asked) this.modded = null;
      });
    }
    return this.modded.channels;
  }

  /**
   * The relay's list, down to the channels Twitch says this mod mods for: any streamer can choose anybody, under any
   * name. When Twitch can't say, what was checked before stays, and nothing new is shown.
   */
  private async showChannels(said: MvSession["channels"]): Promise<void> {
    const { session } = this.m;
    if (session === null) return;
    let checked: MvSession["channels"] | null = [];
    if (this.bridge) checked = said.filter((channel) => session.channels.some((own) => own.login === channel.login));
    else if (said.length > 0) {
      const mine = await this.twitchChannels();
      if (this.m.session !== session) return;
      checked = mine && said.filter((channel) => mine.get(channel.login) === channel.userId);
    }
    if (checked !== null) this.m.channels = checked;
    this.m.channelsUnchecked = checked === null;
    this.redraw();
  }

  private async startSession(idToken: string, nonce: string): Promise<void> {
    const generation = ++this.generation;
    this.stage({ kind: "checking", name: idTokenName(idToken), modThere: null });
    let device;
    try {
      device = await store.deviceKey();
    } catch {
      return this.stage({
        kind: "failed",
        title: "This browser can't keep the mod view's key",
        words: "Try another browser, or one that isn't in private mode.",
      });
    }
    this.m.device = device.pair;
    void this.checkDevice(device.pair.publicKey);
    const kind = matchMedia("(pointer: coarse)").matches ? "phone" : "computer";
    let response: Response;
    try {
      response = await fetch("/v1/mods/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idToken,
          nonce,
          device: { publicKey: device.pair.publicKey, kind },
        }),
        credentials: "omit",
        cache: "no-store",
      });
    } catch {
      return this.stage({
        kind: "failed",
        title: "The mod view can't be reached",
        words: `${location.hostname} isn't answering. Your Twitch sign-in is fine, and Twitch's own mod view still works.`,
      });
    }
    if (generation !== this.generation) return;
    const parsed = response.ok ? mvSessionSchema.safeParse(await response.json().catch(() => null)) : null;
    if (!parsed?.success) {
      return this.stage({
        kind: "failed",
        title: response.status === 429 ? "Too many sign-ins from here" : "Twitch's sign-in wasn't accepted",
        words:
          response.status === 429 ? "Wait a minute, then sign in again." : "Sign in again. If it keeps happening, the mod view may not be available right now.",
      });
    }
    store.session.set(parsed.data);
    this.useSession(parsed.data);
    if (device.made) store.fresh.set(true);
    await this.afterSession();
  }

  /** MV-18: the window's own session, with the page's device key, from the streamer's ShowSteward. */
  private async windowSession(): Promise<void> {
    const generation = ++this.generation;
    this.stage({ kind: "checking", name: null, modThere: null });
    try {
      const device = await store.deviceKey();
      this.m.device = device.pair;
      void this.checkDevice(device.pair.publicKey);
      const answer: unknown = await this.bridge!.session({ publicKey: device.pair.publicKey });
      if (generation !== this.generation) return;
      const wrapped = modViewWindowSessionSchema.safeParse(answer);
      const session = wrapped.success ? wrapped.data.session : mvSessionSchema.safeParse(answer).data;
      if (!session) {
        const words =
          wrapped.success && wrapped.data.message
            ? wrapped.data.message
            : "ShowSteward couldn't sign this window in. Close it and open it again from Channels you mod for.";
        return this.stage({ kind: "failed", title: "This window couldn't sign in", words });
      }
      this.useSession(session);
      await this.afterSession();
    } catch {
      this.stage({
        kind: "failed",
        title: "This window couldn't sign in",
        words: "ShowSteward couldn't sign this window in. Close it and open it again from Channels you mod for.",
      });
    }
  }

  private async afterSession(): Promise<void> {
    if (this.m.channel === null) {
      this.stage({ kind: "channels" });
      void this.refreshChannels();
      return;
    }
    // The first time (MV-01-p3), when there is a channel to welcome them to; with none, the channel says why (MV-02).
    if (store.fresh.get() && !this.bridge) {
      const { generation } = this;
      await this.channelsListed;
      if (generation !== this.generation || this.m.session === null) return;
      if (this.m.channels.length > 0) return this.stage({ kind: "welcome" });
    }
    this.connect();
  }

  /** This device's short id, shown under This device to compare with S-55. */
  private async checkDevice(publicKey: string): Promise<void> {
    const check = deviceCheckOf(await deviceIdOf(publicKey));
    if (this.m.device?.publicKey !== publicKey || this.m.deviceCheck === check) return;
    this.m.deviceCheck = check;
    this.redraw();
  }

  /** MV-17's list, read again: every page of it (MODVIEW_LIMITS.channelsPage), one at a time. One read at once. */
  refreshChannels(): Promise<void> {
    this.channelsReading ??= this.readChannels().finally(() => {
      this.channelsReading = null;
    });
    return this.channelsReading;
  }

  private async readChannels(): Promise<void> {
    const channels = await readAllModChannels(async (after) => {
      const answer = await this.relay("GET", modChannelsPath(after));
      if (answer === null || !answer.ok) return null;
      return mvChannelsSchema.safeParse(await answer.json().catch(() => null)).data ?? null;
    });
    if (channels !== null) await this.showChannels(channels);
  }

  /** "Open comedymonkey" (MV-01), a row in MV-17, or the switcher. */
  openChannel(login: string | null, push = true): void {
    store.fresh.set(false);
    this.closeLink();
    this.generation++;
    this.m.channel = login;
    this.m.area = "home";
    this.m.views = {};
    this.m.chat = [];
    this.m.banners = [];
    this.m.welcome = null;
    this.m.ticks = new Set();
    this.m.level = null;
    this.m.drafts.clear();
    this.m.ui.clear();
    this.m.offline = { loaded: false, copy: null, copyMissing: false, held: [], handled: [], heldError: null };
    if (push) history.pushState(null, "", pathFor({ channel: login, area: null }));
    if (this.m.session === null) return this.stage({ kind: "sign-in", note: null });
    if (login === null) {
      this.stage({ kind: "channels" });
      void this.refreshChannels();
      return;
    }
    this.connect();
  }

  tryAgain(): void {
    if (this.m.session === null) return this.signIn(false);
    if (this.m.channel === null) return this.openChannel(null, false);
    this.retries = 0;
    this.connect();
  }

  // ---------------------------------------------------------------- the relay

  private async relay(method: string, path: string, body?: unknown): Promise<Response | null> {
    const session = this.m.session;
    if (session === null) return null;
    try {
      const response = await fetch(path, {
        method,
        headers: { Authorization: `Bearer ${session.session}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? null : JSON.stringify(body),
        credentials: "omit",
        cache: "no-store",
      });
      if (response.status === 401) this.sessionEnded();
      return response;
    } catch {
      this.m.link.unreachable = true;
      this.unreachableBanner();
      return null;
    }
  }

  private sessionEnded(): void {
    this.closeLink();
    store.session.set(null);
    this.m.session = null;
    if (this.bridge) return void this.windowSession();
    this.stage({ kind: "sign-in", note: "Your sign-in here has ended. Sign in again to carry on." });
  }

  private unreachableBanner(): void {
    this.banner({
      tone: "bad",
      icon: "alert",
      title: "The mod view can't be reached",
      body: `${location.hostname} isn't answering. Your Twitch sign-in is fine, and Twitch's own mod view still works.`,
      action: { label: "Try again", run: () => this.tryAgain() },
      area: null,
    });
  }

  // ---------------------------------------------------------------- the live link

  private connect(): void {
    const session = this.m.session;
    const device = this.m.device;
    const channel = this.m.channel;
    if (session === null || device === null || channel === null) return;
    this.dropSocket();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const generation = this.generation;
    if (this.m.stage.kind !== "channel" && this.m.stage.kind !== "failed") {
      this.stage({ kind: "checking", name: session.user.name, modThere: this.m.stage.kind === "checking" ? this.m.stage.modThere : null });
    }
    this.m.link.status = this.m.link.status === "offline" ? "offline" : this.wasIn ? "lost" : "connecting";
    if (this.m.stage.kind === "checking" && !this.bridge) void this.checkModThere(generation);
    const url = new URL("/v1/mods/live", location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("channel", channel);
    let socket: WebSocket;
    try {
      // The session goes in the subprotocols, never in the address (lesson 67).
      socket = new WebSocket(url, modLiveProtocols(session.session, device.publicKey));
    } catch {
      return this.retryLater();
    }
    this.socket = socket;
    let greeted = false;
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.pingTimer = setInterval(() => socket.readyState === WebSocket.OPEN && socket.send("ping"), MODVIEW_LIMITS.pingMs);
    };
    socket.onmessage = (event) => {
      if (this.socket !== socket) return;
      const message = readRelayMessage(event.data);
      if (message === null) return;
      if (message.type === "hello") {
        greeted = true;
        this.inTurn(() => this.hello(message));
      } else if (message.type === "ready") this.inTurn(() => this.ready(message.nonce, message.to, generation));
      else if (message.type === "frame") this.inTurn(() => this.frame(message.frame, generation));
      else if (message.type === "app") this.inTurn(() => this.appOn(message.on));
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.stopPing();
      this.failPending();
      this.closed(event.code, event.reason, greeted);
    };
  }

  private inTurn(handle: () => Promise<void> | void): void {
    const generation = this.generation;
    this.inbox = this.inbox.then(() => (generation === this.generation ? handle() : undefined)).catch(() => undefined);
  }

  private stopPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  /** The socket and what belongs to it; the page's place (in, lost, offline) stays. */
  private dropSocket(): void {
    const socket = this.socket;
    this.socket = null;
    this.stopPing();
    this.keys = null;
    this.nonce = null;
    this.lastWatch = "";
    this.failPending();
    if (socket && socket.readyState <= WebSocket.OPEN) socket.close(1000);
  }

  /** Everything about this channel's link, for leaving it. */
  private closeLink(): void {
    this.dropSocket();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.lostTimer) clearTimeout(this.lostTimer);
    this.retryTimer = null;
    this.lostTimer = null;
    this.wasIn = false;
    this.m.link = { status: "idle", unreachable: false, channelKey: null, channelId: null, appOn: false };
  }

  private async checkModThere(generation: number): Promise<void> {
    const { channel } = this.m;
    const mine = await this.twitchChannels();
    if (mine === null || channel === null || generation !== this.generation || this.m.stage.kind !== "checking") return;
    this.m.stage = { ...this.m.stage, modThere: mine.has(channel) };
    this.redraw();
  }

  /** Something said it is for another channel than the one in the address: nothing more is taken from it. */
  private wrongChannel(): void {
    this.closeLink();
    this.stage({
      kind: "failed",
      title: "That isn't the channel you opened",
      words: `Something answered for another channel than ${this.m.channel ?? "this one"}, so this page stopped. Nothing was done on Twitch. If it keeps happening, tell the streamer.`,
    });
  }

  private hello({ channel, publicKey, appOn }: Extract<MvRelayToPage, { type: "hello" }>): void {
    if (channel.login !== this.m.channel) return this.wrongChannel();
    this.retries = 0;
    this.m.link.unreachable = false;
    this.dropBanner("The mod view can't be reached");
    this.m.link.channelKey = publicKey;
    this.m.link.channelId = channel.userId;
    this.m.link.appOn = appOn;
    if (appOn) this.join();
    if (this.m.stage.kind === "failed") this.m.stage = { kind: "checking", name: this.m.user?.name ?? null, modThere: null };
    if (appOn) {
      // Offline (MV-09) stays until ShowSteward says who you are; a first visit or a lost link waits for it.
      if (this.m.link.status === "connecting") this.m.link.status = "joining";
      if (this.m.link.status !== "offline") this.startLostTimer();
    } else if (this.m.link.status !== "offline") {
      if (this.wasIn) this.lose();
      else this.goOffline();
    }
    this.redraw();
  }

  /** Asks ShowSteward to start (again), with a new nonce of this page's own: the live keys are never the same twice. */
  private join(): void {
    this.keys = null;
    this.lastWatch = "";
    this.nonce = newNonce();
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: "join", nonce: this.nonce } satisfies MvPageToRelay));
  }

  /** ShowSteward's nonce, once for each "join": the same answer played back finds no nonce waiting. */
  private async ready(nonce: string, to: string, generation: number): Promise<void> {
    const { device, user, channel } = this.m;
    const { channelKey } = this.m.link;
    if (this.nonce === null || to !== this.nonce || device === null || user === null || channel === null || channelKey === null) return;
    this.nonce = null;
    const keys = await liveKeys(device.privateKey, channelKey, { page: to, app: nonce }, channel, user.userId, "mod");
    // Another "join" may have gone meanwhile (join() runs between, when ShowSteward comes back).
    if (generation === this.generation && this.nonce === null) this.keys = keys;
  }

  /** ShowSteward came back or went (MV-09, MV-10). Each time it comes back both ends start with new keys. */
  private appOn(on: boolean): void {
    this.m.link.appOn = on;
    this.failPending();
    if (on) {
      this.join();
      if (this.m.link.status === "connecting") this.m.link.status = "joining";
      if (this.m.link.status === "in") this.m.link.status = "joining";
      if (this.m.link.status !== "offline") this.startLostTimer();
    } else {
      this.keys = null;
      this.nonce = null;
      if (this.m.link.status === "in" || this.m.link.status === "joining") this.lose();
    }
    this.redraw();
  }

  /** "Lost touch" (MV-10): try for MODVIEW_LIMITS.lostTouchMs, then MV-09. */
  private lose(): void {
    if (!this.wasIn) return this.goOffline();
    this.m.link.status = "lost";
    this.banner({
      tone: "warn",
      icon: "wifi",
      title: `Lost touch with ${this.m.channel ?? ""}'s ShowSteward`,
      body: "Trying again. If it has closed, you'll be able to prepare changes for later.",
      area: null,
    });
    this.startLostTimer();
  }

  private startLostTimer(): void {
    if (this.lostTimer) clearTimeout(this.lostTimer);
    this.lostTimer = setTimeout(() => {
      this.lostTimer = null;
      if (this.m.link.status === "lost" || this.m.link.status === "joining" || this.m.link.status === "connecting") this.goOffline();
    }, MODVIEW_LIMITS.lostTouchMs);
  }

  private goOffline(): void {
    if (this.lostTimer) clearTimeout(this.lostTimer);
    this.lostTimer = null;
    this.m.link.status = "offline";
    this.m.banners = this.m.banners.filter((banner) => banner.icon !== "wifi");
    this.m.stage = { kind: "channel" };
    if (!OFFLINE_AREAS.includes(this.m.area)) this.m.area = "home";
    void this.loadOffline();
    this.redraw();
  }

  private closed(code: number, reason: string, greeted: boolean): void {
    const meaning = closeMeaning(code);
    if (meaning.kind === "refused") {
      const whileOpen = this.wasIn;
      this.closeLink();
      if (meaning.refused === "not-given" && !this.bridge && !whileOpen) return void this.notGiven();
      return this.stage({ kind: "refused", refused: meaning.refused, at: closeTime(reason), whileOpen });
    }
    if (meaning.kind === "sign-in") return this.sessionEnded();
    if (meaning.kind === "replaced" && reason === "key") {
      // The channel's key changed (ShowSteward claimed it again): connect again for the new one.
      this.retries = 0;
      return this.retryLater();
    }
    if (meaning.kind === "replaced") {
      this.closeLink();
      return this.stage({ kind: "replaced" });
    }
    if (!greeted) {
      this.m.link.unreachable = true;
      if (this.m.stage.kind === "channel") this.unreachableBanner();
      else
        this.stage({
          kind: "failed",
          title: "The mod view can't be reached",
          words: `${location.hostname} isn't answering. Your Twitch sign-in is fine, and Twitch's own mod view still works.`,
        });
    } else if (this.m.link.status === "in" || this.m.link.status === "joining") this.lose();
    this.retryLater();
  }

  private async notGiven(): Promise<void> {
    const generation = this.generation;
    const { channel } = this.m;
    const mine = await this.twitchChannels();
    if (generation !== this.generation) return;
    const notThere = mine !== null && channel !== null && !mine.has(channel);
    this.stage({ kind: "refused", refused: notThere ? "not-a-mod" : "not-given", at: null, whileOpen: false });
  }

  private retryLater(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    const wait = RETRY_MS[Math.min(this.retries, RETRY_MS.length - 1)]!;
    this.retries++;
    const generation = this.generation;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (generation === this.generation && this.socket === null && this.m.session !== null) this.connect();
    }, wait);
  }

  private failPending(): void {
    const acts = [...this.pending.values()].filter((each) => each.kind === "act").length;
    for (const each of this.pending.values()) {
      if (each.kind === "act") each.resolve(false);
      else each.resolve(null);
    }
    this.pending.clear();
    if (acts > 0) {
      this.banner({
        tone: "warn",
        icon: "alert",
        title: "That may not have been done",
        body: `The link to ${this.m.channel ?? ""}'s ShowSteward went before it answered. Look before trying it again.`,
      });
    }
  }

  private async frame(sealed: string, generation: number): Promise<void> {
    const keys = this.keys;
    if (keys === null) return;
    const frame = await openAppFrame(keys, sealed);
    if (frame === null || generation !== this.generation) return;
    this.handle(frame);
  }

  private handle(frame: ModAppFrame): void {
    switch (frame.t) {
      case "welcome": {
        // Moderating goes to the channel in the address, whatever its streamer's ShowSteward says of itself.
        if (frame.channel.login !== this.m.channel || frame.channel.userId !== this.m.link.channelId) return this.wrongChannel();
        const first = !this.wasIn;
        this.wasIn = true;
        if (this.lostTimer) clearTimeout(this.lostTimer);
        this.lostTimer = null;
        this.m.welcome = frame;
        this.m.level = frame.me.level;
        this.m.ticks = new Set<ModTick>(frame.me.ticks);
        this.m.link.status = "in";
        this.m.banners = this.m.banners.filter((banner) => banner.icon !== "wifi");
        this.m.stage = { kind: "channel" };
        if (!hasArea(this.m.ticks, this.m.area)) this.m.area = "home";
        if (first) history.replaceState(null, "", pathFor({ channel: this.m.channel, area: this.m.area === "home" ? null : this.m.area }));
        this.lastWatch = "";
        this.watch();
        break;
      }
      case "access": {
        this.m.level = frame.level;
        this.m.ticks = new Set<ModTick>(frame.ticks);
        // "Mods here now" names this mod's own level too, so it changes with it, as "here" says from a newer ShowSteward.
        if (this.m.welcome)
          this.m.welcome = {
            ...this.m.welcome,
            me: { ...this.m.welcome.me, level: frame.level, ticks: frame.ticks },
            here: this.m.welcome.here.map((each) => (each.me ? { ...each, level: frame.level } : each)),
          };
        // What went goes at once (S-55): its views, and the screen if it was on one.
        for (const view of Object.keys(this.m.views) as (keyof typeof this.m.views)[]) if (!hasArea(this.m.ticks, view)) delete this.m.views[view];
        if (!hasArea(this.m.ticks, this.m.area)) this.go("home");
        else this.watch();
        this.m.sheet = null;
        break;
      }
      case "here": {
        if (this.m.welcome) this.m.welcome = { ...this.m.welcome, here: frame.here };
        break;
      }
      case "view": {
        (this.m.views as Record<string, unknown>)[frame.data.view] = frame.data;
        if (frame.data.view === "chat") this.m.chat = frame.data.lines;
        break;
      }
      case "chat": {
        const byId = new Map(this.m.chat.map((line, index) => [line.id, index]));
        const next = [...this.m.chat];
        for (const line of frame.lines) {
          const at = byId.get(line.id);
          if (at === undefined) next.push(line);
          else next[at] = line;
        }
        this.m.chat = next.slice(-MODVIEW_LIMITS.chatLines);
        return this.redrawChat();
      }
      case "done": {
        const waiting = this.pending.get(frame.id);
        if (!waiting) break;
        this.pending.delete(frame.id);
        if (frame.ok) {
          if (waiting.kind === "act") {
            if (frame.words !== "") this.toast(frame.words);
            waiting.resolve(true);
          } else waiting.resolve(null);
          break;
        }
        this.refusal(frame.refusal, frame.words);
        if (waiting.kind === "act") waiting.resolve(false);
        else waiting.resolve(null);
        break;
      }
      case "answer": {
        const waiting = this.pending.get(frame.id);
        if (!waiting || waiting.kind !== "ask") break;
        this.pending.delete(frame.id);
        waiting.resolve(readAnswer(waiting.type, frame.answer));
        break;
      }
      case "note":
        this.banner({ tone: "info", icon: "monitor", title: `${this.m.channel ?? ""}'s PC is asking them`, body: frame.words });
        break;
    }
    this.redraw();
  }

  /** MV-10's "someone else changed it first" and "that wasn't done", in the Core's words (lesson 51). */
  private refusal(refusal: string, words: string): void {
    if (refusal === "changed-first") {
      const area = this.m.area;
      this.banner({
        tone: "info",
        icon: "users",
        title: words,
        body: "Here is theirs. Make your change again, or keep theirs.",
        action: {
          label: "See theirs",
          run: () => {
            this.dropDrafts(`${area}.`);
            for (const key of [...this.m.ui.keys()]) if (key.startsWith(`${area}.edit`)) this.m.ui.delete(key);
            this.dismiss(words);
          },
        },
      });
    } else this.banner({ tone: "bad", icon: "x", title: "That wasn't done", body: words });
  }

  /** The views on screen now. Sent again only when they change. */
  watch(): void {
    if (this.m.link.status !== "in" || this.keys === null) return;
    const area = this.m.area === "waiting" ? "home" : this.m.area;
    const views = viewsToWatch(area, this.m.ticks, !this.m.phone && this.m.wide && area !== "chat");
    const key = views.join(",");
    if (key === this.lastWatch) return;
    this.lastWatch = key;
    void this.send({ t: "watch", views });
  }

  private async send(frame: Parameters<typeof sealPageFrame>[1]): Promise<boolean> {
    const socket = this.socket;
    const keys = this.keys;
    if (socket === null || keys === null || socket.readyState !== WebSocket.OPEN) return false;
    socket.send(await sealPageFrame(keys, frame));
    return true;
  }

  act(action: ModAction): Promise<boolean> {
    if (this.m.link.status !== "in") {
      this.banner({
        tone: "warn",
        icon: "wifi",
        title: "That wasn't sent",
        body: `${this.m.channel ?? ""}'s ShowSteward isn't answering just now. Try again in a moment.`,
      });
      return Promise.resolve(false);
    }
    const id = newId();
    return new Promise((resolve) => {
      this.pending.set(id, { kind: "act", resolve });
      void this.send({ t: "act", id, action }).then((sent) => {
        if (!sent && this.pending.delete(id)) resolve(false);
      });
    });
  }

  ask<T>(ask: ModAsk): Promise<T | null> {
    if (this.m.link.status !== "in") return Promise.resolve(null);
    const id = newId();
    return new Promise((resolve) => {
      this.pending.set(id, { kind: "ask", type: ask.type, resolve: (answer) => resolve(answer as T | null) });
      void this.send({ t: "ask", id, ask }).then((sent) => {
        if (!sent && this.pending.delete(id)) resolve(null);
      });
    });
  }

  // ---------------------------------------------------------------- Twitch, as the mod

  async twitch(call: ModCall, report: ModAction | null, done: string): Promise<boolean> {
    const channel = this.m.channel;
    // Never from the welcome: the streamer's ShowSteward doesn't get to say where this mod's Twitch sign-in is used.
    const broadcasterId = this.m.link.channelId;
    const moderatorId = this.m.user?.userId;
    if (channel === null || broadcasterId === null || moderatorId === undefined) return false;
    if (!this.bridge) {
      const { generation } = this;
      const onTwitch = (await this.twitchChannels())?.get(channel);
      if (generation !== this.generation) return false;
      if (onTwitch !== undefined && onTwitch !== broadcasterId) {
        this.wrongChannel();
        return false;
      }
    }
    if (this.bridge) {
      let result: unknown;
      try {
        result = await this.bridge.call({ channel, ...call });
      } catch {
        result = null;
      }
      const ok = typeof result === "object" && result !== null && (result as { ok?: unknown }).ok === true;
      if (!ok) {
        const message = (result as { message?: unknown } | null)?.message;
        this.banner({
          tone: "bad",
          icon: "x",
          title: "That wasn't done",
          body: typeof message === "string" ? message.slice(0, 300) : "ShowSteward couldn't do that on Twitch.",
        });
        return false;
      }
    } else {
      const token = store.token.get();
      const { clientId, twitchApiBase } = this.m.options;
      if (token === null || clientId === null || this.m.twitchEnded) {
        this.twitchEnded();
        return false;
      }
      const request = helixRequest(call, { broadcasterId, moderatorId });
      let response: Response;
      try {
        response = await fetch(new URL(request.path, twitchApiBase), {
          method: request.method,
          headers: { "Client-Id": clientId, Authorization: `Bearer ${token}`, ...(request.body === null ? {} : { "Content-Type": "application/json" }) },
          body: request.body === null ? null : JSON.stringify(request.body),
          credentials: "omit",
          cache: "no-store",
        });
      } catch {
        this.banner({ tone: "bad", icon: "alert", title: "Twitch can't be reached", body: "Nothing was done. Try again in a moment." });
        return false;
      }
      const outcome = await readHelix(response, call);
      if (!outcome.ok) {
        if (outcome.signedOut) this.twitchEnded();
        else this.banner({ tone: "bad", icon: "x", title: "That wasn't done", body: outcome.words });
        return false;
      }
    }
    if (report !== null) {
      // Done on Twitch; the streamer's Activity gets its line. A report that can't go is said, not hidden.
      const reported = this.m.link.status === "in" ? await this.act(report) : false;
      if (!reported && this.m.link.status !== "in") this.toast(`${done} ${channel}'s Activity will not show it.`);
      return true;
    }
    if (done !== "") this.toast(done);
    return true;
  }

  private twitchEnded(): void {
    this.m.twitchEnded = true;
    store.token.set(null);
    this.banner({
      tone: "warn",
      icon: "tv",
      title: "Your Twitch sign-in has ended",
      body: "Deleting, time-outs, bans and warnings wait until you sign in again. Everything else carries on.",
      action: { label: "Sign in again", run: () => this.signIn(false) },
      area: null,
    });
  }

  // ---------------------------------------------------------------- MV-09: ShowSteward is closed

  async loadOffline(): Promise<void> {
    const generation = this.generation;
    const { device, user, channel } = this.m;
    if (device === null || user === null || channel === null) return;
    const [copyResponse, heldResponse] = await Promise.all([
      this.relay("GET", `/v1/mods/copy?channel=${encodeURIComponent(channel)}`),
      this.relay("GET", `/v1/mods/held?channel=${encodeURIComponent(channel)}`),
    ]);
    if (generation !== this.generation) return;
    const offline = { ...this.m.offline, loaded: true };
    if (copyResponse?.ok) {
      const envelope = mvCopyEnvelopeSchema.safeParse(await copyResponse.json().catch(() => null));
      offline.copy = envelope.success ? await openCopy(device, channel, user.userId, envelope.data.sealed) : null;
      offline.copyMissing = offline.copy === null;
    } else offline.copyMissing = copyResponse !== null;
    if (heldResponse?.ok) {
      const list = mvHeldListSchema.safeParse(await heldResponse.json().catch(() => null));
      if (list.success) {
        offline.held = await Promise.all(
          list.data.held.map(async (item) => {
            const mine = await openMine(device, channel, user.userId, item.mine);
            return { id: item.id, storedAt: item.storedAt, words: mine?.words ?? null, at: mine?.at ?? null };
          }),
        );
        offline.handled = await Promise.all(
          list.data.handled.map(async (item) => {
            const mine = await openMine(device, channel, user.userId, item.mine);
            const outcome = offline.copy?.outcomes.find((each) => each.id === item.id);
            return { id: item.id, at: item.at, made: item.made, expired: item.expired, words: mine?.words ?? null, detail: outcome?.words ?? null };
          }),
        );
      }
    }
    if (generation !== this.generation) return;
    if (offline.copy) {
      this.m.level = offline.copy.level;
      this.m.ticks = new Set<ModTick>(offline.copy.ticks);
    }
    this.m.offline = offline;
    const areas = offlineAreas({
      wheels: !!offline.copy?.wheels,
      games: !!offline.copy?.games,
      points: !!offline.copy?.points,
      giveaways: !!offline.copy?.giveaways,
      rewards: !!offline.copy?.rewards,
    });
    if (!(areas as string[]).includes(this.m.area)) this.m.area = "home";
    this.redraw();
  }

  async hold(action: ModAction): Promise<boolean> {
    const { device, user, channel } = this.m;
    const copy = this.m.offline.copy;
    const channelKey = this.m.link.channelKey;
    if (device === null || user === null || channel === null || copy === null || channelKey === null) {
      this.banner({
        tone: "bad",
        icon: "x",
        title: "That wasn't held",
        body: "Your copy or the channel's key isn't here, so it can't be sealed for ShowSteward. Try again in a moment.",
      });
      return false;
    }
    if (this.m.offline.held.length >= MODVIEW_LIMITS.heldPerMod) {
      this.banner({
        tone: "warn",
        icon: "clock",
        title: "That wasn't held",
        body: `You have ${MODVIEW_LIMITS.heldPerMod} changes waiting already. Withdraw one to hold another.`,
      });
      return false;
    }
    const body = await sealHeld({
      id: newId(),
      channel,
      userId: user.userId,
      channelPublicKey: channelKey,
      device,
      action,
      copy,
      now: Date.now(),
    });
    const response = await this.relay("POST", `/v1/mods/held?channel=${encodeURIComponent(channel)}`, body);
    if (response === null) return false;
    if (response.status === 409) {
      this.banner({
        tone: "warn",
        icon: "clock",
        title: "That wasn't held",
        body: `You have ${MODVIEW_LIMITS.heldPerMod} changes waiting already. Withdraw one to hold another.`,
      });
      return false;
    }
    if (response.status === 429) {
      // An hour or more: the day's changes (the relay's budgets); a minute: this address.
      const day = Number(response.headers.get("retry-after")) > 60;
      this.banner({
        tone: "warn",
        icon: "clock",
        title: "That wasn't held",
        body: day ? "You've held as many changes as this website takes in a day. Try again tomorrow." : "Too many at once. Try again in a minute.",
      });
      return false;
    }
    if (!response.ok) {
      this.banner({ tone: "bad", icon: "x", title: "That wasn't held", body: "The relay didn't keep it. Try again in a moment." });
      return false;
    }
    this.toast("Held. It's made when ShowSteward starts");
    await this.loadOffline();
    return true;
  }

  async withdraw(id: string): Promise<void> {
    const channel = this.m.channel;
    if (channel === null) return;
    const response = await this.relay("DELETE", `/v1/mods/held/${encodeURIComponent(id)}?channel=${encodeURIComponent(channel)}`);
    if (response?.ok || response?.status === 404) {
      this.toast("Withdrawn");
      await this.loadOffline();
    } else if (response)
      this.banner({ tone: "bad", icon: "x", title: "That wasn't withdrawn", body: "The relay didn't answer as it should. Try again in a moment." });
  }
}
