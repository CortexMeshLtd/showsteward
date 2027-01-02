/**
 * The list page of my sounds, on ShowSteward's relay: the relay's own code (apps/relay/src/sounds.ts), whose objects are kept here,
 * by the scenario's clock. Who a sign-in is for is asked of the stand-in for Twitch.
 */
import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { SOUNDS_PAGE_PATH, SoundsPage, deleteSounds, putSounds, showSounds } from "../../../apps/relay/src/sounds.js";
import { personCalled } from "./people.js";
import { Objects } from "./cloudflare.js";
import type { World } from "./world.js";

// Cloudflare's runtime has it, and Node keeps it elsewhere.
Object.assign(crypto.subtle, { timingSafeEqual: (a: ArrayBuffer, b: ArrayBuffer) => timingSafeEqual(new Uint8Array(a), new Uint8Array(b)) });

type Env = Parameters<typeof showSounds>[1];

/** One the relay sent, in a viewer's browser. */
interface Opened {
  html: string;
  until: number;
}
/** A sound on the page, its wait as it is said there: "45 s". */
export interface Listed {
  sound: string;
  wait: string;
}

export class ListPage {
  /** My ShowSteward can't reach it, on another computer that only makes a backup. */
  outOfReach = false;
  /** How the relay last answered somebody else's list. */
  refusal: number | null = null;
  private readonly channels: Objects;
  private readonly browsers = new Map<string, Opened>();

  constructor(private readonly world: World) {
    const { time } = world;
    class ByThisClock extends SoundsPage {
      protected override now(): number {
        return time.now();
      }
    }
    this.channels = new Objects(ByThisClock, () => ({}), { clock: time.clock, schedule: time.schedule });
  }
  private async env(): Promise<Env> {
    const free = { limit: () => Promise.resolve({ success: true }) };
    return {
      SOUNDS: this.channels,
      SIGN_IN_LIMIT: free,
      SOUNDS_SEND_LIMIT: free,
      SOUNDS_READ_LIMIT: free,
      TWITCH_CLIENT_ID: this.world.twitch.clientId,
      TWITCH_TEST_URL: (await this.world.donations.fakes()).relay.url,
    } as unknown as Env;
  }

  /** True: it was about this. Twitch's word on a sign-in is asked for at the same address (TWITCH_TEST_URL). */
  async answers(request: IncomingMessage, response: ServerResponse): Promise<boolean> {
    const { method = "GET", url = "/" } = request;
    if (url === "/oauth2/validate") {
      const { status, body } = await this.world.twitch.request({
        method: "GET",
        url: "https://id.twitch.tv/oauth2/validate",
        headers: { authorization: request.headers.authorization ?? "" },
      });
      response.writeHead(status, { "content-type": "application/json" }).end(body);
      return true;
    }
    if (url !== "/v1/sounds") return false;
    if (this.outOfReach) {
      request.socket.destroy();
      return true;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const answer = await this.sends(method, request.headers.authorization ?? "", Buffer.concat(chunks).toString());
    response.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()));
    return true;
  }
  private async sends(method: string, authorization: string, body: string): Promise<Response> {
    const request = new Request("https://relay.showsteward.com/v1/sounds", { method, headers: { authorization }, ...(method === "PUT" ? { body } : {}) });
    return method === "PUT" ? putSounds(request, await this.env()) : deleteSounds(request, await this.env());
  }

  /** Somebody else's Twitch sign-in, through ShowSteward too, sends a list for my page. */
  async isChangedBy(name: string, channel: string): Promise<void> {
    const { twitch, time } = this.world;
    const asks = async (path: string, form: Record<string, string>): Promise<Record<string, string>> => {
      const body = new URLSearchParams({ client_id: twitch.clientId, ...form }).toString();
      return JSON.parse((await twitch.request({ method: "POST", url: `https://id.twitch.tv/oauth2/${path}`, headers: {}, body })).body) as Record<
        string,
        string
      >;
    };
    const { device_code = "", user_code = "" } = await asks("device", { scopes: "" });
    const { id, login } = personCalled(name);
    twitch.approve(user_code, { id, login, displayName: name });
    const { access_token } = await asks("token", { grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code });
    const list = { channel, title: name, on: true, sounds: [{ name: "theirs", video: false, waitSeconds: 0 }], at: time.now() };
    this.refusal = (await this.sends("PUT", `Twitch ${access_token}`, JSON.stringify(list))).status;
  }

  /** The page as somebody who never saw it gets it. */
  async opens(channel: string): Promise<Opened> {
    const path = SOUNDS_PAGE_PATH + channel;
    const answer = await showSounds(new Request(`https://showsteward.com${path}`), await this.env(), path);
    const kept = Number(/max-age=(\d+)/.exec(answer.headers.get("cache-control") ?? "")?.[1] ?? 0);
    return { html: await answer.text(), until: this.world.time.now() + kept * 1_000 };
  }
  /** As this person's browser shows it, which keeps it for as long as the relay said it may. */
  async opensAs(who: string, channel: string): Promise<string> {
    const had = this.browsers.get(who);
    if (had && had.until > this.world.time.now()) return had.html;
    const now = await this.opens(channel);
    this.browsers.set(who, now);
    return now.html;
  }
}

/** What there is to read on it. */
export const wordsOn = (html: string): string =>
  html
    .replace(/<(style|script|template|title)\b[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
export const listed = (html: string): Listed[] =>
  [...html.matchAll(/<button type="button" class="sn"[^>]*><b>([^<]+)<\/b>(?:<span class="kind">(?:<svg[\s\S]*?<\/svg> )?([^<]*)<\/span>)?/g)].map(
    ([, sound = "", kind = ""]) => ({ sound, wait: kind }),
  );
/** "Find one of 42 sounds". */
export const searchBox = (html: string): string => /<input id="find" type="search" placeholder="([^"]*)"/.exec(html)?.[1] ?? "";
/** What each letter has under it, in the page's order. */
export const lettersOn = (html: string): { letter: string; sounds: string[] }[] =>
  html
    .split('<div class="letter">')
    .slice(1)
    .map((under) => ({ letter: under.slice(0, under.indexOf("<")), sounds: listed(under).map(({ sound }) => sound) }));

const pages = new WeakMap<World, ListPage>();
/** Of this story. */
export function listPageOf(world: World): ListPage {
  const page = pages.get(world) ?? new ListPage(world);
  pages.set(world, page);
  return page;
}
