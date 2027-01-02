/**
 * The web deck's own page in a @screen scenario: the real one, as ShowSteward gives it to a phone, in the browser nobody sees. All
 * it asks goes to ShowSteward's own port from the phone's address (home-network.ts), and nothing it asks leaves this computer.
 * It is looked at and pressed as a window is (windows.ts). Its clock is the scenario's.
 */
import type { BrowserContext, Page, Route } from "@playwright/test";
import type { DeckPress, RemoteActionInput } from "../../../packages/protocol/src/index.js";
import { KEY_STORAGE } from "../../../apps/desktop/src/renderer/deck/deck-format.js";
import type { WebDeck } from "./decks.js";
import type { Screen } from "./screen.js";
import { inPage } from "./settle.js";
import { theBrowser, type Message } from "./windows.js";
import type { World } from "./world.js";

/** Where it is for the browser. No real address: whatever isn't answered here goes nowhere. */
const SITE = "http://deck.showsteward.test";
const FEED = "the feed";
/** A little longer than the page waits for an answer (deck-api.ts, TIMEOUT_MS). */
const GIVES_UP_MS = 8_500;
/** As long as it is between two tries to find my PC (deck-connection.ts, RETRY_MS). */
const TRIES_AGAIN_MS = 3_000;

export interface Size {
  width: number;
  height: number;
}
export const UPRIGHT: Record<WebDeck["form"], Size> = { phone: { width: 390, height: 844 }, tablet: { width: 1180, height: 820 } };

/** In the page: the feed is opened, closed and heard here, and what is said on it comes by way of this process. */
function ownFeed(channel: string): void {
  type Heard = (event: { data?: string; code?: number }) => void;
  const page = globalThis as unknown as {
    WebSocket: unknown;
    showstewardSaid?: number;
    showstewardSays: (message: { channel: string; args: unknown[] }) => void;
    showstewardFeed: (id: number, what: "open" | "message" | "close", data?: string) => void;
  };
  const says = (...args: unknown[]): void => {
    page.showstewardSaid = (page.showstewardSaid ?? 0) + 1;
    page.showstewardSays({ channel, args });
  };
  const all: Feed[] = [];
  class Feed {
    static readonly OPEN = 1;
    readyState = 0;
    onopen: Heard | null = null;
    onmessage: Heard | null = null;
    onclose: Heard | null = null;
    onerror: Heard | null = null;
    private readonly id = all.push(this) - 1;
    constructor(_: string, protocols: string[]) {
      says(this.id, "opens", protocols);
    }
    close(): void {
      if (this.readyState > 1) return;
      this.readyState = 2;
      says(this.id, "closes");
    }
  }
  page.WebSocket = Feed;
  page.showstewardFeed = (id, what, data) => {
    const feed = all[id]!;
    if (what === "open") feed.readyState = 1;
    if (what === "close") feed.readyState = 3;
    if (what === "message") feed.onmessage?.({ data: data! });
    else if (what === "open") feed.onopen?.({});
    else feed.onclose?.({ code: Number(data) });
  };
}

export class DeckPage {
  private context: BrowserContext | null = null;
  private shown: ReturnType<World["windows"]["follow"]> | null = null;
  private device: WebDeck | null = null;
  /** Nothing my PC says reaches it. It isn't told so. */
  private hearsNothing = false;
  /** The feeds it has open, by the page's number for them. */
  private readonly feeds = new Map<number, { close: () => void }>();
  constructor(private readonly world: World) {}

  /** Whether it is what I am looking at. */
  get isShown(): boolean {
    return this.shown !== null && this.world.windows.front() === this.shown.screen;
  }
  /** What something is called there. A button has its own short words: "Skip this alert" is "Skip alert". */
  async called(name: string): Promise<string> {
    if (!this.isShown || (await this.screen.offers(name))) return name;
    return this.device!.wordsOn(name);
  }
  /** Its page opens on this device, paired or not. */
  async open(device: WebDeck, size: Size = UPRIGHT[device.form]): Promise<Screen> {
    const { world } = this;
    this.device = device;
    const context = await (
      await theBrowser()
    ).newContext({
      locale: "en-GB",
      timezoneId: "Europe/London",
      reducedMotion: "reduce",
      viewport: size,
      hasTouch: true,
      userAgent: device.browser,
    });
    this.context = context;
    world.after(() => context.close());
    await context.route("**/*", (route) => this.answers(route));
    await context.exposeBinding("showstewardSays", (_, message: Message) => this.shown?.says(message));
    await context.addInitScript(inPage);
    await context.addInitScript(ownFeed, FEED);
    await context.clock.install({ time: world.time.now() - 1 });
    await context.clock.pauseAt(world.time.now());
    await context.addInitScript("showstewardFrames.pretend()");
    const key = device.itsKey;
    if (key !== null)
      await context.addInitScript(
        ([name, its]) => (globalThis as unknown as { localStorage: { setItem: (name: string, its: string) => void } }).localStorage.setItem(name, its),
        [KEY_STORAGE, key] as const,
      );
    const page: Page = await context.newPage();
    this.shown = world.windows.follow(page, context.clock, ({ args }) => this.feedDoes(...(args as [number, "opens" | "closes", string[]])));
    await page.goto(`${SITE}/`);
    await world.moment();
    return this.shown.screen;
  }

  // ------------------------------------------------------------ what it asks

  private async answers(route: Route): Promise<void> {
    const { world, shown } = this;
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== SITE) return route.abort();
    const port = await this.device!.portNow();
    if (this.hearsNothing) return shown!.waits(request);
    const headers = request.headers();
    const body = request.postData();
    if (url.pathname.endsWith("/deck/press")) this.isAsked(JSON.parse(body!) as DeckPress);
    const answer =
      port === null
        ? null
        : await world.homeNetwork.asks({
            port,
            path: `${url.pathname}${url.search}`,
            method: request.method() as "GET" | "POST",
            headers: { "User-Agent": this.device!.browser, ...(headers.authorization ? { Authorization: headers.authorization } : {}) },
            ...(body === null ? {} : { body: JSON.parse(body) as unknown }),
            address: this.device!.address,
          });
    if (!answer) return route.abort("connectionrefused");
    const { status, type, body: all } = answer;
    const give = (): Promise<void> => route.fulfill({ status, contentType: type, body: all }).catch(() => undefined);
    // What I pressed is done, and its answer comes later: that it is done, as the story says, whatever OBS and Twitch had for it.
    const isDone = (): Promise<void> =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, done: "" }) }).catch(() => undefined);
    if (body !== null && world.windows.keeps(() => world.windows.until(status === 200 ? give() : isDone()))) return shown!.waits(request);
    return give();
  }
  /** A press says which button, and ShowSteward does what that button is for: the page asks for that. */
  private isAsked({ shown, control, target, value }: DeckPress): void {
    const { windows } = this.world;
    const method = `a deck's ${shown?.action ?? control}`;
    const params: RemoteActionInput = { ...shown?.input, ...(target === undefined ? {} : { target }), ...(value === undefined ? {} : { value }) };
    windows.asked.push(method);
    windows.asks.push({ method, params });
  }
  /** What I have pressed isn't answered, for as long as the page waits for that. */
  async getsNoAnswer(): Promise<void> {
    await this.world.time.advance(GIVES_UP_MS);
  }

  // ------------------------------------------------------------ what it is told

  private feedDoes(id: number, does: "opens" | "closes", protocols: string[]): void {
    const tells = (what: string, data?: string): void => this.shown?.tells("showstewardFeed", [id, what, data]);
    if (does === "closes") {
      this.feeds.get(id)?.close();
      this.feeds.delete(id);
      return tells("close", "1005");
    }
    const opens = async (): Promise<void> => {
      const socket = await this.device!.feeds(protocols, {
        opens: () => tells("open"),
        says: (text) => this.hearsNothing || tells("message", text),
        closes: (code) => this.feeds.delete(id) && !this.hearsNothing && tells("close", String(code)),
        answers: () => !this.hearsNothing,
      });
      if (socket) this.feeds.set(id, socket);
      else tells("close", "1006");
    };
    this.world.windows.until(opens());
  }
  async hearsNothingFor(ms: number): Promise<void> {
    this.hearsNothing = true;
    await this.world.time.advance(ms);
  }
  /** As long as it takes to find my PC again by itself: it gives up on what it last asked, and tries again. */
  async hearsAgain(): Promise<void> {
    this.hearsNothing = false;
    await this.world.time.advance(GIVES_UP_MS + TRIES_AGAIN_MS);
  }
  get screen(): Screen {
    if (!this.shown) throw new Error("The web deck isn't open on anything");
    return this.shown.screen;
  }
}
