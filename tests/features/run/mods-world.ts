/**
 * My moderators' mod view, as a scenario has it: the relay it goes through (mod-relay.ts), the browser each of them has it open in
 * (mod-browser.ts), and Twitch as they are signed in there. Nothing of it is there until a story comes to it.
 */
import type { End } from "./cloudflare.js";
import { createSign, generateKeyPairSync, type KeyObject } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { expect } from "vitest";
import { atWorkOn } from "../../../packages/core/src/ports/at-work.js";
import type { ModAction, ModViewData } from "../../../packages/protocol/src/modview.js";
import type { ModBrowser, Kind, Page } from "./mod-browser.js";
import type { PageElement } from "./mod-dom.js";
import { SITE, type Accept, type ModRelay } from "./mod-relay.js";
import { ME, type Person } from "./people.js";
import type { World } from "./world.js";

/**
 * The mod view seals and opens everything with the system's own cryptography, which works on threads nothing here can see: each piece
 * of it says when it is done, so that time waits for it (at-work.ts).
 */
const subtle = Object.getPrototypeOf(globalThis.crypto.subtle) as Record<string, (...args: unknown[]) => Promise<unknown>>;
for (const name of ["generateKey", "exportKey", "importKey", "deriveBits", "deriveKey", "encrypt", "decrypt", "sign", "verify", "digest"]) {
  const real = subtle[name]!;
  subtle[name] = function (this: unknown, ...args) {
    return atWorkOn(`sealing and opening (${name})`, real.apply(this, args));
  };
}

/** ShowSteward tells a page of what has changed once in this time at most. */
export const PACE_MS = 1_000;

/** What signs Twitch's ID tokens here: one for each file of scenarios, as making it takes a moment. */
let signing: { key: KeyObject; jwk: object } | null = null;
function signer(): { key: KeyObject; jwk: object } {
  if (signing) return signing;
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return (signing = { key: privateKey, jwk: { ...publicKey.export({ format: "jwk" }), kid: "1", alg: "RS256", use: "sig" } });
}
const part = (value: object): string => Buffer.from(JSON.stringify(value)).toString("base64url");

/** What a moderator's page asked Twitch, as them. */
export interface AsMod {
  who: Person;
  request: string;
  query: URLSearchParams;
  body: Record<string, unknown>;
  /** Of a message: whose it was. */
  writtenBy: Person | undefined;
}

export class ModsWorld {
  private made: Promise<ModRelay> | null = null;
  /** What ShowSteward asked the relay for the mod view: nothing, while it isn't used. */
  readonly asked: string[] = [];
  /** Everything the relay was given to carry or keep by a moderator's page. */
  readonly carried: string[] = [];
  readonly onTwitch: AsMod[] = [];
  private readonly browsers = new Map<string, ModBrowser>();
  private readonly tokens = new Map<string, Person>();
  /** Whom else's channels they are a moderator in, by who they are. */
  readonly alsoMods = new Map<string, Person[]>();

  constructor(private readonly world: World) {}

  // ------------------------------------------------------------ the relay

  relay(): Promise<ModRelay> {
    return (this.made ??= this.starts());
  }
  private async starts(): Promise<ModRelay> {
    const { ModRelay } = await import("./mod-relay.js");
    const { relay } = await this.world.donations.fakes();
    return ModRelay.starts(this.world, relay.url);
  }
  /** What ShowSteward asks at the relay's address that is about the mod view, and what the relay asks Twitch there. True: it was that. */
  async atTheRelay(request: IncomingMessage, response: ServerResponse): Promise<boolean> {
    const { url = "/" } = request;
    if (url === "/oauth2/keys") {
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ keys: [signer().jwk] }));
      return true;
    }
    if (url === "/oauth2/validate") {
      const headers = { authorization: request.headers.authorization ?? "" };
      const { status, body } = await this.world.twitch.request({ method: "GET", url: "https://id.twitch.tv/oauth2/validate", headers });
      response.writeHead(status, { "content-type": "application/json" }).end(body);
      return true;
    }
    if (!url.startsWith("/v1/mods/")) return false;
    this.asked.push(`${request.method} ${url}`);
    await (await this.relay()).answers(request, response);
    return true;
  }
  readonly connects = (request: IncomingMessage, socket: Duplex, accept: Accept): boolean => {
    if (!request.url?.startsWith("/v1/mods/")) return false;
    this.asked.push(`${request.method} ${request.url}`);
    void this.relay().then((relay) => relay.connects(request, socket, accept));
    return true;
  };
  losesTheRelay(): void {
    void this.made?.then((relay) => relay.goesAway());
  }
  async hasTheRelay(): Promise<void> {
    (await this.made)?.isBack();
  }
  async fetch(request: Request): Promise<Response & { webSocket?: End }> {
    const answer = await (await this.relay()).fetch(request);
    const { pathname } = new URL(request.url);
    // What is given to whoever gets in is their own; a refusal is the same for everybody.
    if (pathname.startsWith("/v1/"))
      this.answered.push(`${request.method} ${pathname} ${answer.status}${answer.status < 400 ? "" : ` ${await answer.clone().text()}`}`);
    return answer;
  }
  /** What the relay said to each thing a page asked it. */
  readonly answered: string[] = [];
  carries(text: string): void {
    this.carried.push(text);
  }

  // ------------------------------------------------------------ Twitch, as they are signed in there

  /** Whoever is signed in there says yes, and goes back to the page with what Twitch gives it. */
  signsInOnTwitch(who: Person, url: URL): string {
    const asked = url.searchParams;
    expect([url.pathname, asked.get("client_id"), asked.get("redirect_uri")]).toEqual(["/oauth2/authorize", this.world.twitch.clientId, `${SITE}/mods/`]);
    const token = this.world.twitch.signedIn({ id: who.id, login: who.login, displayName: who.name }, (asked.get("scope") ?? "").split(" "));
    this.tokens.set(token, who);
    const now = Math.floor(this.world.time.now() / 1000);
    const claims = {
      ...{ iss: "https://id.twitch.tv/oauth2", sub: who.id, aud: asked.get("client_id"), azp: asked.get("client_id"), iat: now, exp: now + 900 },
      ...{ nonce: asked.get("nonce"), preferred_username: who.name },
    };
    const said = `${part({ alg: "RS256", typ: "JWT", kid: "1" })}.${part(claims)}`;
    const idToken = `${said}.${createSign("RSA-SHA256").update(said).sign(signer().key).toString("base64url")}`;
    const back = { access_token: token, id_token: idToken, scope: asked.get("scope") ?? "", state: asked.get("state") ?? "", token_type: "bearer" };
    return `${SITE}/mods/#${new URLSearchParams(back).toString()}`;
  }
  /** Their sign-in there ends, and they are told by the next thing Twitch refuses. */
  signInEnds(who: Person): void {
    for (const [token, whose] of this.tokens) if (whose.id === who.id) this.world.twitch.killAccess(token);
  }
  /** Whether the story makes a moderator of them, so they are none before it. */
  isMadeLater({ name }: Person): boolean {
    const { story } = this.world;
    const made = story.indexOf(`I make ${name} a moderator on Twitch`);
    return made >= 0 && !story.slice(0, made).some((said) => said.includes(name));
  }
  /** Whether Twitch has them as a moderator of mine. */
  isMod(who: Person): boolean {
    return this.world.onTwitch.of(who).badges.has("moderator");
  }
  async asksTwitch(who: Person, request: Request): Promise<Response> {
    const { twitch, onTwitch } = this.world;
    const url = new URL(request.url);
    const what = `${request.method} ${url.pathname}`;
    const text = await request.text();
    if (what !== "GET /helix/moderation/channels")
      this.onTwitch.push({
        ...{ who, request: what, query: url.searchParams, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} },
        // It is gone from there afterwards.
        writtenBy: onTwitch.line(url.searchParams.get("message_id") ?? "")?.who,
      });
    const headers = Object.fromEntries(request.headers);
    const answer = await twitch
      .request({ method: request.method as "GET", url: url.href.replace(url.origin, "https://api.twitch.tv"), headers, body: text })
      .catch(() => {
        throw new TypeError("Failed to fetch");
      });
    if (what === "GET /helix/moderation/channels" && answer.status === 200) {
      const channels = [...(this.isMod(who) ? [onTwitch.me] : []), ...(this.alsoMods.get(who.id) ?? [])];
      return Response.json({
        data: channels.map(({ id, login, name }) => ({ broadcaster_id: id, broadcaster_login: login, broadcaster_name: name })),
        pagination: {},
      });
    }
    return new Response(answer.status === 204 ? null : answer.body, { status: answer.status });
  }

  // ------------------------------------------------------------ other streamers, each with a ShowSteward of their own

  private readonly given = new Map<string, { userId: string; login: string; name: string; level: string }[]>();
  /** Their ShowSteward tells the relay who may use their mod view, with their own Twitch sign-in. An empty list takes it away. */
  async gives(owner: Person, to: Person, level: string | null): Promise<void> {
    const chosen = (this.given.get(owner.id) ?? []).filter(({ userId }) => userId !== to.id);
    if (level) chosen.push({ userId: to.id, login: to.login, name: to.name, level: level.toLowerCase() });
    this.given.set(owner.id, chosen);
    const { newKeyPair } = await import("../../../packages/protocol/src/modview-crypto.js");
    const token = this.world.twitch.signedIn({ id: owner.id, login: owner.login, displayName: owner.name }, ["moderation:read"]);
    const body = { channel: owner.login, name: owner.name, publicKey: (await newKeyPair(false)).publicKey, chosen };
    const headers = { authorization: `Twitch ${token}`, "content-type": "application/json" };
    const answer = await this.fetch(new Request(`${SITE}/v1/mods/link`, { method: "PUT", headers, body: JSON.stringify(body) }));
    const said = await answer.text();
    expect(answer.status, said).toBe(201);
    await this.opensAt(owner, (JSON.parse(said) as { key: string }).key);
  }
  /** Their ShowSteward's own line to the relay, by which it knows that it is open, and whether they are live. */
  private readonly theirLines = new Map<string, { send(text: string): void; close(): void }>();
  private async opensAt(owner: Person, key: string): Promise<void> {
    const headers = { upgrade: "websocket", authorization: `Bearer ${owner.login}.${key}` };
    const answer = (await this.fetch(new Request(`${SITE}/v1/mods/app`, { headers }))) as Response & {
      webSocket?: { send(text: string): void; close(code?: number): void; listen(hears: { message(): void; closed(): void }): void };
    };
    if (!answer.webSocket) throw new Error(`The relay has no line for ${owner.name}: ${answer.status}`);
    answer.webSocket.listen({ message: () => undefined, closed: () => undefined });
    this.theirLines.set(owner.id, answer.webSocket);
  }
  private lineOf(owner: Person): { send(text: string): void; close(): void } {
    const line = this.theirLines.get(owner.id);
    if (!line) throw new Error(`${owner.name} hasn't given anybody the mod view`);
    return line;
  }
  goesLiveAt(owner: Person): void {
    this.lineOf(owner).send(JSON.stringify({ type: "live", live: true }));
  }
  closesAt(owner: Person): void {
    this.lineOf(owner).close();
  }

  /** Whether their ShowSteward has a line to the relay now. */
  async isOpenAt(owner: Person): Promise<boolean> {
    return (await this.relay()).channels.lines(owner.login, "app") > 0;
  }

  // ------------------------------------------------------------ their browsers

  async browser(who: Person, kind: Kind): Promise<ModBrowser> {
    const name = `${who.id} ${kind}`;
    const there = this.browsers.get(name);
    if (there) return there;
    const { ModBrowser: Browser } = await import("./mod-browser.js");
    const made = new Browser(this.world, who, kind);
    this.browsers.set(name, made);
    this.world.after(() => made.tabs.forEach((tab) => tab.closes()));
    return made;
  }
  private readonly last = new Map<string, Kind>();
  /** The page they used last. */
  page(who: Person): Page {
    const kind = this.last.get(who.id);
    const browser = kind && this.browsers.get(`${who.id} ${kind}`);
    if (!browser) throw new Error(`${who.name} hasn't opened my mod view`);
    return browser.tab.open;
  }
  /** Each page they have open now. */
  pages(who: Person): Page[] {
    return [...this.browsers.values()]
      .filter((browser) => browser.who.id === who.id)
      .flatMap(({ tabs }) => tabs.flatMap((tab) => (tab.isOpen ? [tab.open] : [])));
  }
  async closes(who: Person, kind = this.last.get(who.id)): Promise<void> {
    if (kind) for (const tab of this.browsers.get(`${who.id} ${kind}`)?.tabs ?? []) tab.closes();
    const other = [...this.browsers.values()].find((browser) => browser.who.id === who.id && browser.tab.isOpen);
    if (other) this.last.set(who.id, other.kind);
    await this.world.time.settle();
  }
  /** Goes to the page's address, and signs in with Twitch the first time in this tab; past the welcome, to my channel. */
  async opens(
    who: Person,
    { kind = this.last.get(who.id) ?? "computer", at = `/mods/${ME.login}`, newTab = false }: { kind?: Kind; at?: string; newTab?: boolean } = {},
  ): Promise<Page> {
    // Someone who has the mod view already gets in by what ShowSteward has told the relay.
    if (!this.world.wasClosed) {
      await this.world.core();
      await this.world.onTwitch.isSignedIn();
    }
    await this.world.time.settle();
    const browser = await this.browser(who, kind);
    this.last.set(who.id, kind);
    const tab = newTab ? browser.newTab() : browser.tab;
    const firstTime = tab.kept.size === 0;
    await tab.goes(at);
    await this.world.time.settle();
    if (firstTime) await this.signsIn(who);
    return tab.open;
  }
  /** Only its address, and nothing pressed there yet. */
  async opensLink(who: Person, kind: Kind): Promise<void> {
    await this.world.core();
    await this.world.onTwitch.isSignedIn();
    await this.world.time.settle();
    this.last.set(who.id, kind);
    await (await this.browser(who, kind)).tab.goes(`/mods/${ME.login}`);
    await this.world.time.settle();
  }
  /** "Sign in with Twitch", with the page open; and "Open" in the welcome that comes the first time. */
  async signsIn(who: Person): Promise<void> {
    this.page(who).app.signIn(false);
    await this.world.time.settle();
    const { app } = this.page(who);
    if (app.m.stage.kind === "welcome") app.openChannel(app.m.channel ?? ME.login);
    await this.world.time.settle();
  }
  async isIn(who: Person): Promise<Page> {
    await this.world.time.settle();
    const page = this.page(who);
    const { stage, link } = page.app.m;
    expect({ stage: stage.kind, link: link.status }, `${who.name}'s page says: ${page.words}\nThe relay said: ${this.answered.slice(-4).join(" · ")}`).toEqual({
      stage: "channel",
      link: "in",
    });
    return page;
  }

  // ------------------------------------------------------------ what they do there

  /** What ShowSteward shows them in this part of it, once it has. */
  /** Whether anybody has had it open. */
  anyPage(): boolean {
    return this.carried.length > 0;
  }
  async sees<View extends ModViewData["view"]>(who: Person, view: View): Promise<Extract<ModViewData, { view: View }>> {
    const page = await this.isIn(who);
    if (page.app.m.area !== view) page.app.go(view);
    await this.world.time.advance(PACE_MS);
    const data = page.app.m.views[view];
    if (!data) throw new Error(`${who.name} isn't shown "${view}". The page says: ${page.words}`);
    return data;
  }
  /** Finds them on the Viewers page of it, and opens their record. */
  async looksUp(who: Person, viewer: Person): Promise<void> {
    await this.sees(who, "viewers");
    await this.page(who).types("Find anyone who has been in chat", viewer.name);
    // The page asks a moment after the last letter.
    await this.world.time.advance(400);
    await this.world.time.settle();
    this.page(who).press("All");
    await this.world.time.settle();
    this.page(who).opens(viewer.name);
    await this.world.time.settle();
  }
  /** In the chat there: what can be done with it opens. */
  async pressesMessageOf(who: Person, author: Person): Promise<Page> {
    (await this.isIn(who)).app.go("chat");
    await this.world.time.settle();
    const page = this.page(who);
    const plain = (element: PageElement | undefined): string => (element?.textContent ?? "").replace(/\s+/g, " ").trim();
    const lines = page.document.getElementById("app")!.querySelectorAll(".chat-line");
    const line = lines.findLast((one) => plain(one.querySelectorAll(".who")[0]) === author.name);
    if (!line) throw new Error(`Chat there has nothing of ${author.name}'s: ${page.words}`);
    page.click(line);
    await this.world.time.settle();
    return this.page(who);
  }
  async does(who: Person, action: ModAction): Promise<void> {
    const page = await this.isIn(who);
    await this.world.time.during(page.sends(action));
    await this.world.time.settle();
  }
}
