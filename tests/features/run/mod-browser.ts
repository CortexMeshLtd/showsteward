/**
 * Somebody's browser with the mod view's page in it: the page's own script (apps/relay/src/modview-page/client, bundled by pages.mjs),
 * on the scenario's clock, with the page the relay really gives. It is read by its words and pressed as a person does; how it looks
 * is for a real browser. Its Twitch is the pretend one, asked with this person's own sign-in.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { App } from "../../../apps/relay/src/modview-page/client/app.js";
import { MOD_VIEW_TICKS, type ModAction, type ModView } from "../../../packages/protocol/src/modview.js";
import type { End } from "./cloudflare.js";
import { happensTo, Heard, KINDS, PageDocument, type PageElement } from "./mod-dom.js";
import { SITE } from "./mod-relay.js";
import type { Person } from "./people.js";
import type { World } from "./world.js";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "output", "pages", "mod-view.js");
/** What the script finds in a browser and not here. */
const NAMES = [
  ...["window", "document", "location", "history", "sessionStorage", "indexedDB", "matchMedia", "fetch", "WebSocket", "addEventListener", "CSS", "performance"],
  ...["requestAnimationFrame", "cancelAnimationFrame", "setTimeout", "clearTimeout", "setInterval", "clearInterval", ...Object.keys(KINDS)],
];
type Script = (...browser: unknown[]) => void;
let script: Script | null = null;
// eslint-disable-next-line @typescript-eslint/no-implied-eval -- the page's own script, made from this repository's source a moment ago
const theScript = (): Script => (script ??= new Function(...NAMES, readFileSync(SCRIPT, "utf8")) as Script);

export type Kind = "phone" | "computer";
const plain = (text: string): string => text.replace(/\s+/g, " ").trim();

/** One tab: what it keeps goes when it closes, and it may go to another site and come back. */
export class Tab {
  readonly kept = new Map<string, string>();
  private page: Page | null = null;
  constructor(readonly browser: ModBrowser) {}

  /** Goes to this address, as a link or the address bar does. */
  async goes(to: string): Promise<void> {
    this.page?.stops();
    this.page = null;
    const url = new URL(to, SITE);
    if (url.origin !== SITE) return this.atTwitch(url);
    const answer = await this.browser.world.mods.fetch(new Request(url));
    const html = await answer.text();
    const options = /<script type="application\/json" id="mv-options">(.*?)<\/script>/s.exec(html)?.[1];
    if (options === undefined) throw new Error(`${to} is not the mod view's page: ${answer.status} ${plain(html).slice(0, 200)}`);
    this.page = new Page(this, url, options);
  }
  /** Twitch's own page, where whoever is signed in there says yes, and is sent back. */
  private async atTwitch(url: URL): Promise<void> {
    await this.goes(this.browser.world.mods.signsInOnTwitch(this.browser.who, url));
  }
  get open(): Page {
    if (!this.page) throw new Error(`${this.browser.who.name} hasn't got my mod view open`);
    return this.page;
  }
  get isOpen(): boolean {
    return this.page !== null;
  }
  closes(): void {
    this.page?.stops();
    this.page = null;
  }
}

/** A page in a tab, from when it loads until it goes. */
export class Page {
  readonly document = new PageDocument();
  private readonly window = new Heard();
  private readonly timers = new Set<NodeJS.Timeout>();
  private readonly lines = new Set<End>();
  private gone = false;
  /** The page's own controller, for what goes past its buttons. */
  readonly app: App;

  constructor(
    private readonly tab: Tab,
    private address: URL,
    options: string,
  ) {
    const { document, window } = this;
    for (const [id, words] of [
      ["app", ""],
      ["mv-options", options],
    ] as const) {
      const element = document.createElement(id === "app" ? "div" : "script");
      element.setAttribute("id", id);
      if (words) element.textContent = words;
      document.body.appendChild(element);
    }
    const browser: Record<string, unknown> = {
      ...{ window, document, location: this.location(), history: this.history(), sessionStorage: this.storage(), indexedDB: this.database() },
      ...{ matchMedia: (query: string) => ({ matches: this.matches(query), addEventListener: () => undefined }), CSS: { escape: (text: string) => text } },
      ...{ fetch: (to: string | URL, init?: RequestInit) => this.fetch(new URL(to, this.address), init), WebSocket: this.webSocket() },
      addEventListener: window.addEventListener.bind(window),
      performance: { now: () => tab.browser.world.time.now() },
      ...this.frames(),
      setTimeout: (run: () => void, ms: number) => this.keeps(setTimeout(run, ms)),
      setInterval: (run: () => void, ms: number) => this.keeps(setInterval(run, ms)),
      ...{ clearTimeout, clearInterval, ...KINDS },
    };
    theScript()(...NAMES.map((name) => browser[name]));
    const { app } = window as unknown as { app?: App };
    if (!app) throw new Error(`The mod view's page didn't start: ${document.textContent}`);
    this.app = app;
    const { windows } = tab.browser.world;
    const act = app.act.bind(app);
    app.act = (action) => {
      windows.asked.push(`mod: ${action.type}`);
      windows.asks.push({ method: `mod: ${action.type}`, params: action });
      return act(action);
    };
  }

  // ------------------------------------------------------------ what a browser gives it

  /** A frame is drawn as soon as it is asked for; the next one of something that moves, when a screen would. */
  private frames(): object {
    let drawing = false;
    const draws = (draw: () => void) => (): void => {
      if (this.gone) return;
      drawing = true;
      draw();
      drawing = false;
    };
    return {
      requestAnimationFrame: (draw: () => void) => (drawing ? this.keeps(setTimeout(draws(draw), 16)) : setImmediate(draws(draw))),
      cancelAnimationFrame: (frame: NodeJS.Immediate | NodeJS.Timeout) => ("refresh" in frame ? clearTimeout(frame) : clearImmediate(frame)),
    };
  }
  private keeps(timer: NodeJS.Timeout): NodeJS.Timeout {
    this.timers.add(timer);
    return timer;
  }
  private matches(query: string): boolean {
    const phone = this.tab.browser.kind === "phone";
    if (query === "(pointer: coarse)" || query === "(max-width: 759px)") return phone;
    if (query === "(min-width: 1240px)") return !phone;
    throw new Error(`Say in mod-browser.ts whether ${query} is so`);
  }
  private location(): object {
    const part = (name: "href" | "pathname" | "hash" | "search") => ({ get: () => this.address[name] });
    const own = { hostname: new URL(SITE).hostname, assign: (to: string): void => void this.tab.goes(to) };
    return Object.defineProperties(own, { href: part("href"), pathname: part("pathname"), hash: part("hash"), search: part("search") });
  }
  private history(): object {
    const at = (_: unknown, __: string, to: string): void => void (this.address = new URL(to, this.address));
    return { pushState: at, replaceState: at };
  }
  private storage(): object {
    const { kept } = this.tab;
    return {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    };
  }
  /** The one store it has, for this device's key, which every tab of the browser shares. */
  private database(): object {
    const { keys } = this.tab.browser;
    const answers = <T>(result: () => T): object => {
      const request: { result?: T; onsuccess?: () => void; onupgradeneeded?: () => void } = {};
      setImmediate(() => {
        request.result = result();
        request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    };
    const store = {
      get: (key: string) => answers(() => keys.get(key)),
      put: (value: unknown, key: string) => answers(() => void keys.set(key, value)),
    };
    const db = { createObjectStore: () => store, transaction: () => ({ objectStore: () => store }), close: () => undefined };
    return { open: () => answers(() => db) };
  }
  private async fetch(url: URL, init: RequestInit = {}): Promise<Response> {
    const { mods } = this.tab.browser.world;
    // Its Content-Security-Policy lets it ask its own site and Twitch, and nobody else.
    const { method = "GET", headers = {}, body = null } = init;
    const request = new Request(url, { method, headers, body });
    if (url.origin === SITE) return mods.fetch(request);
    if (url.origin === new URL(this.app.m.options.twitchApiBase).origin) return mods.asksTwitch(this.tab.browser.who, request);
    throw new Error(`The mod view's page asked ${url.origin} for something`);
  }
  private webSocket(): unknown {
    const { mods } = this.tab.browser.world;
    const { lines } = this;
    const isGone = (): boolean => this.gone;
    class PageSocket {
      static readonly OPEN = 1;
      readyState = 0;
      private line: End | null = null;
      onopen: (() => void) | null = null;
      onmessage: ((event: { data: string }) => void) | null = null;
      onclose: ((event: { code: number; reason: string }) => void) | null = null;
      constructor(url: URL, protocols: string[]) {
        const headers = { upgrade: "websocket", "sec-websocket-protocol": protocols.join(", ") };
        const refused = (): void => this.ends(1006, "");
        mods.fetch(new Request(url.href.replace(/^ws/, "http"), { headers })).then((answer) => {
          const { webSocket: line } = answer;
          if (!line) return refused();
          if (this.readyState > 1) return line.close(1000);
          this.line = line;
          lines.add(line);
          this.readyState = 1;
          this.onopen?.();
          line.listen({
            message: (data) => this.readyState < 2 && this.onmessage?.({ data }),
            closed: (code, reason) => (lines.delete(line), this.ends(code, reason)),
          });
        }, refused);
      }
      private ends(code: number, reason: string): void {
        if (this.readyState === 3) return;
        this.readyState = 3;
        if (!isGone()) this.onclose?.({ code, reason });
      }
      send(text: string): void {
        if (this.line?.readyState !== 1) return;
        mods.carries(text);
        this.line.send(text);
      }
      close(code = 1000): void {
        if (this.readyState > 1) return;
        this.readyState = 2;
        this.line?.close(code);
      }
    }
    return PageSocket;
  }
  stops(): void {
    this.gone = true;
    for (const timer of this.timers) clearTimeout(timer);
    for (const line of this.lines) line.close(1001);
  }

  // ------------------------------------------------------------ what a person sees and does

  /** Whether this page of it is theirs now, as its menu has it. */
  hasArea(area: ModView): boolean {
    const needs = MOD_VIEW_TICKS[area];
    return needs.length === 0 || needs.some((tick) => this.app.m.ticks.has(tick));
  }

  get path(): string {
    return this.address.pathname;
  }
  private get root(): PageElement {
    return this.document.getElementById("app")!;
  }
  /** Everything on it, as one text. */
  get words(): string {
    return plain(this.root.textContent);
  }
  says(words: string): boolean {
    return this.words.includes(words) || this.names().some((name) => name.includes(words));
  }
  /** Each row of a list on it: what it is about, and what it says of it. */
  rows(): string[] {
    return this.root.querySelectorAll(".hrow").map((row) => plain((row.querySelectorAll(".grow")[0] ?? row).textContent));
  }
  /** The lines of the list on it: what each is, and what stands under that. */
  items(): string[] {
    return [...this.root.querySelectorAll(".item"), ...this.root.querySelectorAll(".mxrow")].map((row) =>
      plain((row.querySelectorAll(".grow")[0] ?? row).textContent),
    );
  }
  /** The part of it headed so. */
  part(heading: string): PageElement {
    const all = this.root.querySelectorAll(".panel");
    const found = all.find((one) => plain(one.textContent).startsWith(heading));
    if (!found) throw new Error(`The page has no "${heading}": ${this.words}`);
    return found;
  }
  /** What lies over it, to be answered. */
  get sheet(): PageElement | null {
    return this.root.querySelectorAll(".sheet")[0] ?? null;
  }
  /** Chat there: who wrote each line, and what it is marked with. Somebody's first message stands out by itself. */
  chat(): { who: string; marks: string[] }[] {
    return this.root.querySelectorAll(".chat-line").map((line) => ({
      who: plain(line.querySelectorAll(".who")[0]!.textContent),
      marks: [
        ...(line.className.split(" ").includes("first") ? ["First message"] : []),
        ...line.querySelectorAll(".xr").flatMap((mark) => (plain(mark.textContent) === "New here" ? [] : [plain(mark.textContent)])),
      ],
    }));
  }
  /** What a big button of the home page says, by its name. */
  tile(name: string): string {
    const all = this.root.querySelectorAll(".atile").map((one) => plain(one.textContent));
    return all.find((one) => one.startsWith(name)) ?? "";
  }
  canSee(words: string): boolean {
    return this.words.includes(words);
  }
  /** Opens somebody in a list of people. False when they aren't in it. */
  opens(name: string): boolean {
    const row = this.root.querySelectorAll(".item").find((one) => plain(one.querySelectorAll(".t")[0]?.textContent ?? "").split(" ")[0] === name);
    if (row) this.click(row);
    return row !== undefined;
  }
  /** The numbers of a viewer's record, each under its name. */
  tiles(): Record<string, string> {
    return Object.fromEntries(
      this.root
        .querySelectorAll(".vtile")
        .map((tile) => [plain(tile.querySelectorAll("span")[0]?.textContent ?? ""), plain(tile.querySelectorAll("b")[0]?.textContent ?? "")] as const),
    );
  }
  /** What a button, a box or a slider is called: its words, or its label. */
  names(): string[] {
    return this.root.querySelectorAll("[aria-label]").map((element) => element.getAttribute("aria-label")!);
  }
  /** What can be pressed by this name: a button's words or its label, all of it or its first words. */
  buttons(name: string, inside: PageElement = this.root): PageElement[] {
    const all = [...inside.querySelectorAll("button"), ...inside.querySelectorAll("a")];
    const called = (button: PageElement): string[] => [plain(button.textContent), button.getAttribute("aria-label") ?? ""];
    const exactly = all.filter((button) => called(button).includes(name));
    return exactly.length > 0 ? exactly : all.filter((button) => called(button).some((one) => one.startsWith(name)));
  }
  canPress(name: string): boolean {
    return this.buttons(name).some((button) => !button.disabled);
  }
  button(name: string, inside?: PageElement): PageElement {
    const found = this.buttons(name, inside).find((button) => !button.disabled);
    if (found) return found;
    const all = this.root.querySelectorAll("button").map((button) => plain(button.textContent) || button.getAttribute("aria-label"));
    throw new Error(`${this.tab.browser.who.name} can't press "${name}". There are: ${all.join(" · ")}\nThe page says: ${this.words}`);
  }
  press(name: string, inside?: PageElement): void {
    this.click(this.button(name, inside));
  }
  click(element: PageElement): void {
    this.down(element);
    this.up(element);
    happensTo(this.window, element, "click");
  }
  down(element: PageElement): void {
    happensTo(this.window, element, "pointerdown");
  }
  up(element: PageElement): void {
    happensTo(this.window, element, "pointerup");
  }
  /** As a browser has it: no click comes where what was pressed has been taken off the page since. */
  lands(element: PageElement): void {
    if (this.document.body.contains(element)) happensTo(this.window, element, "click");
  }
  /** The box or slider by its label, or by what it is called in the script. */
  field(name: string): PageElement {
    const all = [...this.root.querySelectorAll("input"), ...this.root.querySelectorAll("textarea")];
    const called = (element: PageElement): (string | null)[] => ["aria-label", "placeholder", "data-key"].map((one) => element.getAttribute(one));
    const found = all.find((element) => called(element).includes(name)) ?? all.find((element) => called(element).some((one) => one?.startsWith(name)));
    if (!found)
      throw new Error(`There is no box "${name}". There are: ${all.map((one) => called(one).find(Boolean)).join(" · ")}\nThe page says: ${this.words}`);
    return found;
  }
  /** Types it over what is there, a letter at a time, each into the page as it is by then. */
  async types(name: string, text: string): Promise<void> {
    for (let i = 1; i <= text.length; i++) {
      const box = this.field(name);
      box.value = text.slice(0, i);
      happensTo(this.window, box, "input");
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }
  /** A slider, held and moved: `end` lets go. */
  slides(slider: PageElement, to: number, type: "input" | "change"): void {
    slider.value = String(to);
    happensTo(this.window, slider, type);
  }
  sends(action: ModAction): Promise<boolean> {
    return this.app.act(action);
  }
}

/** One device of somebody's: its key is kept in it, and what a tab keeps in that tab. */
export class ModBrowser {
  readonly keys = new Map<string, unknown>();
  readonly tabs: Tab[] = [];
  constructor(
    readonly world: World,
    readonly who: Person,
    readonly kind: Kind,
  ) {}
  /** The tab used last. */
  get tab(): Tab {
    return this.tabs.at(-1) ?? this.newTab();
  }
  newTab(): Tab {
    const tab = new Tab(this);
    this.tabs.push(tab);
    return tab;
  }
}
