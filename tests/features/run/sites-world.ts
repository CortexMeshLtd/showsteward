/**
 * The sites of the web player, and other apps on this computer that play music. The web player is the app's own from end to end
 * (apps/desktop/src/web-player and packages/core/src/web-player). Made up are the sites, the internet they are on, what of
 * Electron shows them (electron-web.ts), and the media controls of Windows, which the tray helper asks.
 */
import path from "node:path";
import { expect } from "vitest";
import { WEB_PLAYER_CHANNELS } from "../../../apps/desktop/src/bridge/web-player-api.js";
import type { BridgeResponse } from "../../../apps/desktop/src/bridge/api.js";
import { startWebPlayerHost, type WebPlayerHost } from "../../../apps/desktop/src/web-player/host.js";
import { SITE_PARTITION } from "../../../apps/desktop/src/web-player/leftovers.js";
import { parseWithdrawn, type Withdrawn } from "../../../apps/desktop/src/web-player/withdrawn.js";
import { SHOWSTEWARD_APP_ID } from "../../../packages/core/src/other-apps/index.js";
import type { WebPlayerSite, WebPlayerState } from "../../../packages/protocol/src/index.js";
import { allContents, appEvents, Contents, Guest, sessionsCalled, useInternet, type Box, type SoundConnected, type Window } from "./electron-web.js";
import { shell, WebContents } from "./electron.js";
import type { Listener } from "./hearing.js";
import { Internet } from "./internet.js";
import type { Ears } from "./music-world.js";
import { PAGES } from "./pages.mjs";
import type { Client, World } from "./world.js";

/** The names scenarios give a site, and where each is. Another is `https://<name>.example`. */
const KNOWN: Readonly<Record<string, string>> = {
  "Moonlit Music": "https://moonlit.example",
  "Moss Radio": "https://moss.example",
  "Epidemic Sound": "https://www.epidemicsound.com",
};
const addressOf = (name: string): string => KNOWN[name] ?? `https://${name.toLowerCase().replace(/ /g, "-")}.example`;
const DESKTOP = path.resolve(import.meta.dirname, "..", "..", "..", "apps", "desktop");
const ASKED = { play: "play", pause: "pause", next: "next song", previous: "previous song" } as const;

/** What can be pressed on a site, and what it opens: nothing for its own Play and Pause. */
export interface ToPress {
  opens?: string;
  how?: "here" | "tab" | "window";
}
/** A made-up site: what is on its pages, and what it was told by the media keys. */
export class Site {
  readonly told: string[] = [];
  /** What it asked for, and whether it got it. */
  readonly tried: { what: string; got: boolean }[] = [];
  readonly toPress = new Map<string, ToPress>([
    ["Play", {}],
    ["Pause", {}],
  ]);
  song: { title: string; artist: string } | null = null;
  /** It tells the browser what it plays. */
  shares = true;
  constructor(
    readonly name: string,
    readonly address: string,
  ) {}
  get host(): string {
    return new URL(this.address).host;
  }
}
/** Another app on this computer. */
interface OtherApp {
  readonly name: string;
  readonly told: string[];
  song: { title: string; artist: string } | null;
}
const appId = (name: string): string => `${name.replace(/ /g, "")}.exe`;

export class SitesWorld {
  readonly internet = new Internet();
  private readonly sites = new Map<string, Site>();
  readonly otherApps = new Map<string, OtherApp>();
  private host: WebPlayerHost | null = null;
  private stop: (() => void) | null = null;
  /** The Studio with the Web player page open, for a scenario with no pages. */
  private studio: WebContents | null = null;
  /** ShowSteward's own player, which has media controls of its own. */
  private listen: Contents | null = null;
  private connected: SoundConnected[] = [];
  /** The app's pages that took its one place in Windows' media controls, the last one last. */
  private takers: Contents[] = [];
  /** Whose media controls the tray helper was asked for. */
  private asked: { all: boolean; apps: string[] } | null = null;
  /** The small windows a site has opened. */
  private readonly small: Window[] = [];
  /** The downloads that a site has begun, and whether each was stopped. */
  readonly downloads: { url: string; stopped: boolean }[] = [];
  private withdrawn: Withdrawn = [];
  /** Which site each hears, from the start: a new one whenever that changes. */
  private readonly heard: Record<Listener, (string | null)[]> = { viewers: [null], I: [null] };

  constructor(private readonly world: World) {
    world.tray.heard.push((line) => this.trayAsks(line));
  }

  /** ShowSteward has started: the window process's side of the web player is there as well, whatever window is open. */
  async starts(client: Client): Promise<void> {
    useInternet(this.internet);
    await this.internet.start();
    const made = (_: unknown, contents: Contents): void => this.watch(contents);
    appEvents.on("web-contents-created", made);
    this.host = startWebPlayerHost({
      client,
      roots: { static: path.join(DESKTOP, "static"), scripts: PAGES },
      partitions: path.join(await this.world.dir(), "computer", "sessionData", "Partitions"),
      testOrigin: null,
      shut: false,
      internet: this.internet.forGate,
      hidden: false,
      openExternal: (url) => void shell.openExternal(url),
      withdrawn: () => Promise.resolve(parseWithdrawn(JSON.stringify({ withdrawn: this.withdrawn }))),
      onHolding: () => undefined,
      log: () => undefined,
    });
    this.stop = () => {
      this.host?.stop();
      this.studio?.destroy();
      this.listen?.destroy();
      this.studio = this.listen = this.host = null;
      appEvents.off("web-contents-created", made);
      this.internet.stop();
    };
  }
  stops(): void {
    this.stop?.();
    this.stop = null;
    this.takers = [];
    this.connected = [];
  }

  // ------------------------------------------------------------ the sites there are

  /** Whether a scenario means a site by this name. */
  isSite(name: string): boolean {
    return this.sites.has(name) || name in KNOWN;
  }
  site(name: string): Site {
    const found = this.sites.get(name) ?? new Site(name, addressOf(name));
    this.sites.set(name, found);
    return found;
  }
  /** One at an address the scenario says. */
  at(name: string, address: string): Site {
    const site = new Site(name, address);
    this.sites.set(name, site);
    return site;
  }
  async state(): Promise<WebPlayerState> {
    return (await this.world.client()).request("webPlayer.get", {});
  }
  /** What ShowSteward has of a site by its name, or undefined. */
  async listed(name: string): Promise<WebPlayerSite | undefined> {
    return (await this.state()).sites.find((site) => site.name === name);
  }
  /** Puts it in the web player when it isn't there. */
  async have(name: string): Promise<WebPlayerSite> {
    const { address } = this.site(name);
    if (!(await this.listed(name))) {
      const added = await (await this.world.client()).request("webPlayer.addSite", { name, url: address, label: "stream" });
      expect(added).toEqual({ ok: true, message: null });
    }
    return (await this.listed(name))!;
  }

  // ------------------------------------------------------------ its page in the web player

  private siteOf(contents: Contents): Site | null {
    const { host } = URL.canParse(contents.getURL()) ? new URL(contents.getURL()) : { host: "" };
    return [...this.sites.values()].find((site) => site.host === host) ?? null;
  }
  /** The page of a site in the web player, or null while it isn't open. */
  pageOf(name: string): Guest | null {
    const site = this.site(name);
    const small = this.small.map(({ webContents }) => webContents);
    const pages = allContents.getAllWebContents().filter((one): one is Guest => one instanceof Guest && !small.includes(one));
    return pages.find((one) => this.siteOf(one) === site) ?? null;
  }
  private page(name: string): Guest {
    const page = this.pageOf(name);
    if (!page || page.failed || page.stuck) throw new Error(`The site "${name}" isn't ${page ? "there: its page has failed" : "open in the web player"}`);
    return page;
  }
  /** The name of the one that is open. */
  openNow(): string {
    const found = [...this.sites.keys()].find((name) => this.pageOf(name));
    if (!found) throw new Error("No site is open in the web player");
    return found;
  }
  /** Opens it, as the Web player page does when I choose it. Gives why not, or null. */
  async open(name: string): Promise<string | null> {
    const { id } = await this.have(name);
    this.studio ??= new WebContents("showsteward://app/studio.html", () => undefined);
    const answer = (await this.world.time.during(this.studio.ask(WEB_PLAYER_CHANNELS.open, [id]), 50)) as BridgeResponse;
    await this.world.time.settle();
    if (!answer.ok) return answer.error.message;
    const all = { x: 0, y: 0, width: 800, height: 600 };
    this.studio.say(WEB_PLAYER_CHANNELS.place, [{ panel: all, seen: all }]);
    return null;
  }
  /** Where a scenario has no pages: the Studio goes, and the site is out of sight. */
  closeStudio(): void {
    if (!this.studio) throw new Error("The Studio isn't open");
    this.studio.destroy();
    this.studio = null;
  }
  /** Opens it and presses its own Play. */
  async play(name: string): Promise<void> {
    await this.world.music.ready();
    if (this.world.onPages) await this.choose(name);
    else {
      const why = await this.open(name);
      if (why !== null) throw new Error(`"${name}" doesn't open: ${why}`);
    }
    await this.press("Play", name);
  }
  /** The same on the Web player page, by its buttons. */
  async choose(name: string): Promise<void> {
    await this.have(name);
    await this.world.windows.goTo("Web player");
    await this.world.windows.front().press(name);
  }

  /** Whether this is what I would press on the site, and not on a page of ShowSteward's. */
  offers(what: string, name: string): boolean {
    return this.sites.get(name)?.toPress.has(what) === true && this.pageOf(name) !== null && (!this.world.onPages || this.seen(name) !== null);
  }
  /** I press something on the site itself. */
  async press(what: string, name: string, takes = 500): Promise<void> {
    const page = this.page(name);
    if (this.seen(name) === null) throw new Error(`"${name}" can't be seen, so nothing on it can be pressed`);
    const { opens, how } = this.site(name).toPress.get(what) ?? {};
    page.pressed();
    if (what === "Play" || what === "Pause") page.plays(what === "Play");
    else if (opens && how === "here") await page.goesTo(opens);
    else if (opens) await this.opensNew(page, opens, how === "window");
    await this.world.time.advance(takes);
  }
  private async opensNew(page: Guest, url: string, small: boolean): Promise<void> {
    const window = await page.opens({ url, disposition: small ? "new-window" : "foreground-tab" });
    if (window) this.small.push(window);
  }
  /** A key that goes to the site, as I am in it. */
  key(name: string, key: string): void {
    if (this.seen(name) === null) throw new Error(`"${name}" can't be seen, so no key goes to it`);
    this.page(name).key(key);
  }
  /** Nobody has pressed anything: it asks for them all the same. */
  async triesToOpen(name: string, tabs: number): Promise<void> {
    const page = this.page(name);
    for (let i = 0; i < tabs; i++) await this.opensNew(page, `https://adverts.example/${i}`, false);
    await this.opensNew(page, `${this.site(name).address}/advert`, true);
    await this.world.time.settle();
  }
  /** The small windows that are open. */
  get windows(): Window[] {
    return this.small.filter((window) => !window.isDestroyed());
  }

  /** The part of the Studio's window where the site is, in its pixels, or null when nothing of it can be seen. */
  seen(name: string): Box | null {
    const page = this.pageOf(name);
    const studio = this.world.windows.contentsOf("studio") ?? (this.world.windows.isOpen() ? null : this.studio);
    return (page && studio?.window.contentView.seen(page)) ?? null;
  }

  /** Its own page is there to be looked at, and not one that says why it isn't. */
  isShown(name: string): boolean {
    const page = this.pageOf(name);
    return page !== null && !page.failed && this.seen(name) !== null;
  }

  // ------------------------------------------------------------ what it tries

  /** Each way a page can reach something: a file, a socket, a page of its own, a frame in it, and a call between two browsers. */
  async asksFor(name: string, what: string): Promise<void> {
    const page = this.page(name);
    const site = this.site(name);
    for (const { host, port, secure } of this.waysTo(what)) {
      const s = secure ? "s" : "";
      const tries: [string, () => Promise<boolean> | boolean][] = [
        ["file", async () => "url" in (await page.session.ask(`http${s}://${host}:${port}/`, "xhr", page))],
        ["socket", async () => "url" in (await page.session.ask(`ws${s}://${host}:${port}/`, "webSocket", page))],
        ["frame", async () => "url" in (await page.session.ask(`http${s}://${host}:${port}/`, "subFrame", page))],
      ];
      // Between two browsers all is encrypted, whatever the port: no page that isn't secure is asked like that.
      if (what !== "a page that isn't secure") tries.push(["call", () => page.reachesOut(host, port)]);
      for (const [how, attempt] of tries)
        site.tried.push({ what: `${how} of ${host}:${port}`, got: await this.world.time.during(Promise.resolve(attempt()), 50) });
    }
    if (what === "ShowSteward")
      site.tried.push({ what: "its page", got: "url" in (await page.session.ask("showsteward://app/studio.html", "subFrame", page)) });
    await this.world.time.settle();
  }
  /** Where these are. A name of the site's own can lead there too. */
  private waysTo(what: string): { host: string; port: number; secure: boolean }[] {
    const all = (hosts: string[], ports: number[]) => hosts.flatMap((host) => ports.flatMap((port) => [true, false].map((secure) => ({ host, port, secure }))));
    this.internet.names.set("this-computer.moonlit.example", "127.0.0.1").set("my-network.moonlit.example", "192.168.0.5");
    switch (what) {
      case "a program on this computer":
        return all(["127.0.0.1", "localhost", "[::1]", "this-computer.moonlit.example"], [443, 5_000]);
      case "another device on my own network":
        return all(["192.168.0.5", "my-network.moonlit.example"], [443, 80]);
      case "ShowSteward":
        return all(["127.0.0.1", "this-computer.moonlit.example"], [this.world.overlayPort]);
      case "a page that isn't secure":
        // Nothing of it is there the secure way.
        this.internet.trouble.set("old.example", "refuses");
        return [{ host: "old.example", port: 80, secure: false }];
      default:
        throw new Error(`Say where "${what}" is`);
    }
  }
  /** Every time something of this was really reached. */
  reached(what: string): { host: string; address: string; port: number }[] {
    const hosts = this.waysTo(what).map(({ host }) => host.replace(/[[\]]/g, ""));
    const ports = this.waysTo(what).map(({ port }) => port);
    return this.internet.reached.filter(({ host, port }) => hosts.includes(host.replace(/[[\]]/g, "")) && ports.includes(port));
  }
  /** What the browser would ask me for. */
  async asksPermission(name: string, what: string): Promise<void> {
    const page = this.page(name);
    const { session } = page;
    const asks: Record<string, () => Promise<boolean>> = {
      "my microphone": () => session.gives(page, "media", { mediaTypes: ["audio"], mediaType: "audio" }),
      "my camera": () => session.gives(page, "media", { mediaTypes: ["video"], mediaType: "video" }),
      "my screen": async () => {
        const { audio, video } = await session.givesSoundOrPicture(new URL(page.getURL()).origin, { audio: true, video: true });
        return audio !== undefined || video !== undefined || (await session.gives(page, "display-capture"));
      },
      "where I am": () => session.gives(page, "geolocation"),
      notifications: () => session.gives(page, "notifications"),
      "what I have copied": () => session.gives(page, "clipboard-read"),
    };
    const ask = asks[what];
    if (!ask) throw new Error(`Say what a page asks for to have "${what}"`);
    // As it does for whoever has just pressed something on it.
    page.pressed();
    this.site(name).tried.push({ what, got: await this.world.time.during(ask(), 50) });
    await this.world.moment();
  }

  // ------------------------------------------------------------ signing in

  /** The site's own kept sign-ins. The first word of its name is what Electron keeps them by. */
  async signIn(name: string): Promise<void> {
    if (!this.pageOf(name) && this.world.onPages) await this.choose(name);
    if (!this.pageOf(name)) {
      const why = await this.open(name);
      if (why !== null) throw new Error(why);
    }
    this.page(name).session.signedIn.add(this.site(name).host);
  }
  /** In the small window, which has the site's own sign-ins or it is no use. */
  async signInInSmallWindow(): Promise<void> {
    const window = this.windows.at(-1);
    if (!window) throw new Error("No small window is open");
    const guest = window.webContents as Guest;
    expect(guest.isLoadingMainFrame()).toBe(false);
    guest.session.signedIn.add(new URL(guest.getURL()).host);
    window.destroy();
    await this.world.moment();
  }
  /** Whether the site knows me when it is opened, and whether anything on this computer still has my sign-in to it. */
  async signedIn(name: string): Promise<{ known: boolean; kept: boolean }> {
    const { host } = this.site(name);
    const id = (await this.listed(name))?.id;
    const kept = sessionsCalled(`persist:${SITE_PARTITION}`).filter(({ signedIn }) => signedIn.has(host));
    return { known: kept.some(({ partition }) => partition === `persist:${SITE_PARTITION}${id}`), kept: kept.length > 0 };
  }

  // ------------------------------------------------------------ what is heard

  private watch(contents: Contents): void {
    const left = (): void => {
      this.takers = this.takers.filter((one) => one !== contents);
      this.changed();
    };
    contents.on("media-started-playing", () => {
      // Windows has one place for the whole app: whoever begins to play takes it, and keeps it when it pauses.
      if (!contents.isAudioMuted()) this.takers = [...this.takers.filter((one) => one !== contents), contents];
      this.changed();
    });
    contents.on("media-paused", () => this.changed());
    for (const over of ["did-navigate", "render-process-gone", "destroyed"]) contents.on(over, left);
    contents.on("did-navigate", () => {
      const site = this.siteOf(contents);
      if (site && contents instanceof Guest) contents.title = site.name;
    });
    contents.on("asked-for-download", (one: { url: string; stopped: boolean }) => this.downloads.push(one));
    contents.on("sound-connected", (one: SoundConnected) => {
      this.connected.push(one);
      for (const ears of [this.world.music.viewers, this.world.music.me]) ears.page()?.liveArrives(one.key);
    });
  }
  /** A site as `who` hears it now, on the music's own way out: at its volume, and lowered with it. */
  heardBy(who: Listener): { name: string; loud: number } | null {
    const { music } = this.world;
    const page = (who === "I" ? music.me : music.viewers).page();
    const from = this.connected.find(({ key, open }) => page?.live === key && open())?.from;
    if (!from?.isCurrentlyAudible() || from.isAudioMuted()) return null;
    const { loud } = who === "I" ? music.me.hears() : music.viewersHear();
    return loud > 0 ? { name: this.siteOf(from)?.name ?? from.getURL(), loud: Math.round(loud * 100) } : null;
  }
  /** Something of what is played, or of who gets it, has changed. */
  changed(): void {
    for (const who of ["viewers", "I"] as const) {
      const now = this.heardBy(who)?.name ?? null;
      if (this.heard[who].at(-1) !== now) this.heard[who].push(now);
    }
    this.controlsChanged();
  }
  /** Heard from its first moment until now, with nothing between. */
  heardWithoutBreak(who: Listener, name: string): boolean {
    const { [who]: all } = this.heard;
    return all.indexOf(name) === all.length - 1;
  }
  /** My own player says what it plays: Windows has that in its media controls too, as ShowSteward's. */
  hearsOwn(ears: Ears): void {
    if (ears === this.world.music.me) {
      const { song } = ears.hears();
      if (song !== null || this.listen) {
        this.listen ??= new Contents("http://127.0.0.1/music/");
        this.listen.plays(song !== null);
      }
    }
    this.changed();
  }
  /** I try a sound in the Studio. */
  tryOut(sound: string): void {
    this.studio ??= new WebContents("showsteward://app/studio.html", () => undefined);
    this.trying = sound;
    this.studio.plays(true);
  }
  private trying: string | null = null;
  isTryingOut = (sound: string): boolean => sound === this.trying && this.studio?.isCurrentlyAudible() === true;

  // ------------------------------------------------------------ Windows' media controls

  otherApp(name: string): OtherApp {
    const found = this.otherApps.get(name) ?? { name, told: [], song: null };
    this.otherApps.set(name, found);
    return found;
  }
  otherAppPlays(name: string, title: string, artist: string): void {
    this.otherApp(name).song = { title, artist };
    this.controlsChanged();
  }
  otherAppStops(name: string): void {
    this.otherApp(name).song = null;
    this.controlsChanged();
  }
  readonly idOf = appId;

  private trayAsks(line: string): void {
    const [what = "", ...rest] = line.split(" ");
    if (what === "media") {
      const [how = "", apps = ""] = [rest[0], rest.slice(1).join(" ")];
      this.asked = how === "off" ? null : { all: how === "all", apps: apps.split("\t").filter(Boolean) };
      this.said = null;
      // The helper is another program: its answer never comes in the middle of the question.
      queueMicrotask(() => this.controlsChanged());
    }
    if (what === "media-do") {
      const [action, id = ""] = [rest[0] as keyof typeof ASKED, rest.slice(1).join(" ")];
      queueMicrotask(() => this.pressed(ASKED[action], id));
    }
  }
  private pressed(what: (typeof ASKED)[keyof typeof ASKED], id: string): void {
    const own = this.takers.find((one) => id === `own:${one.id}`);
    if (!own) return void [...this.otherApps.values()].find(({ name }) => id === `1:${appId(name)}`)?.told.push(what);
    this.siteOf(own)?.told.push(what);
    if (what === "play" || what === "pause") own.plays(what === "play");
  }
  /** What Windows was last said to have. */
  private said: string | null = null;
  private controlsChanged(): void {
    const { asked } = this;
    if (!asked) return;
    const all: { id: string; app: string; name: string; playing: boolean; title: string; artist: string }[] = [];
    const own = this.takers.at(-1);
    if (own) all.push({ id: `own:${own.id}`, app: SHOWSTEWARD_APP_ID, name: "ShowSteward", playing: own.isCurrentlyAudible(), ...this.songOn(own) });
    for (const { name, song } of this.otherApps.values()) if (song) all.push({ id: `1:${appId(name)}`, app: appId(name), name, playing: true, ...song });
    const line = [
      "media",
      ...all
        .filter(({ app }) => asked.all || asked.apps.includes(app))
        .map(({ id, app, name, playing, title, artist }) => {
          const words = asked.apps.includes(app) ? [title, artist] : ["", ""];
          return [id, app, name, playing ? "playing" : "paused", ...words, appId(name).toLowerCase()].join("\x1f");
        }),
    ].join("\x1e");
    if (line === this.said) return;
    if (this.world.tray.line(line)) this.said = line;
  }
  /** What a page's media controls show. One that says nothing itself has its own title there, and nobody's name (Chromium's MediaSessionImpl). */
  private songOn(contents: Contents): { title: string; artist: string } {
    if (contents === this.listen) return { title: this.world.music.me.hears().song ?? "", artist: "" };
    if (contents === this.studio) return { title: this.trying ?? "", artist: "" };
    const site = this.siteOf(contents);
    return (site?.shares && site.song) || { title: (contents as Guest).getTitle(), artist: "" };
  }

  // ------------------------------------------------------------ what a site does by itself

  /** It plays this song, for whoever listens. */
  async playsSong(name: string, title: string, artist: string): Promise<void> {
    if (!this.pageOf(name) || !this.page(name).isCurrentlyAudible()) await this.play(name);
    this.site(name).song = { title, artist };
    this.changed();
    await this.world.time.settle();
  }
  /** It makes no sound for a while, as between two songs, and goes on by itself after it when it still may. */
  async silentFor(name: string, ms: number): Promise<void> {
    this.page(name).plays(false);
    await this.world.time.advance(ms);
  }
  /** ShowSteward looks at the list of those that asked to be left out when a site is opened. */
  async isWithdrawn(name: string, why: string): Promise<void> {
    this.site(name);
    this.withdrawn = [{ id: (await this.listed(name))!.id, why }];
    await this.open(name);
    await this.world.time.sees(async () => expect((await this.listed(name))!.withdrawn).toBe(why));
  }
}
