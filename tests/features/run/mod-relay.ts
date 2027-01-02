/**
 * ShowSteward's relay, as far as the mod view goes: its own code (apps/relay/src), run here on what stands in for Cloudflare
 * (cloudflare.ts). ShowSteward reaches it over the network of this computer, at the address the donations' relay has; a moderator's
 * page asks it straight. Nothing here knows the real one.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import type { World } from "./world.js";
import type { FakeRelayOptions } from "../../../packages/core/src/donations/fake-relay.js";
import { asInAWorker, LOST, Objects, type End } from "./cloudflare.js";

type Answer = Response & { webSocket?: End };
interface Worker {
  default: { fetch(request: Request, env: unknown): Promise<Answer> };
  ModChannel: never;
  ModPerson: never;
  TicketKey: never;
}
/** Where the page is, for a moderator. */
export const SITE = "https://showsteward.com";
export const PART = "/v1/mods/";
/** ShowSteward's side of a line, once it is taken (fake-relay.ts). */
export type Accept = Parameters<NonNullable<FakeRelayOptions["alsoConnects"]>>[2];
const plenty = { limit: () => Promise.resolve({ success: true }) };

async function bytesOf(request: IncomingMessage): Promise<Buffer | undefined> {
  if (request.method === "GET" || request.method === "HEAD") return undefined;
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(part as Buffer);
  return Buffer.concat(parts);
}

export class ModRelay {
  private away = false;
  /** Of what ShowSteward says on its line. */
  private hears = true;
  /** Everything ShowSteward gave it to carry or keep. */
  readonly carried: string[] = [];
  private constructor(
    private readonly worker: Worker,
    readonly channels: Objects,
    readonly people: Objects,
    private readonly env: unknown,
  ) {}

  /** `twitch`: where it asks Twitch whose a sign-in is, on this computer. */
  static async starts(world: World, twitch: string): Promise<ModRelay> {
    world.after(asInAWorker());
    // Its types are Cloudflare's, which the tests don't have.
    const index = "the-relay";
    const worker = (await import(index)) as Worker;
    const { clock, schedule } = world.time;
    const kind = (one: never): Objects => new Objects(one, () => env, { clock, schedule });
    const [channels, people] = [kind(worker.ModChannel), kind(worker.ModPerson)];
    const env = {
      ...{ MOD_CHANNELS: channels, MOD_PEOPLE: people, TICKET_KEY: kind(worker.TicketKey) },
      ...{ ADDRESS_LIMIT: plenty, SIGN_IN_LIMIT: plenty, TWITCH_CLIENT_ID: world.twitch.clientId, TWITCH_TEST_URL: twitch },
    };
    return new ModRelay(worker, channels, people, env);
  }

  /** From anybody's browser. */
  fetch(request: Request): Promise<Answer> {
    if (this.away) return Promise.reject(new TypeError("Failed to fetch"));
    return this.worker.default.fetch(request, this.env);
  }
  /** ShowSteward asks it something. */
  async answers(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", `http://${request.headers.host}`);
    const body = await bytesOf(request);
    if (body) this.carried.push(body.toString("utf8"));
    const headers = Object.entries(request.headers).flatMap(([name, value]): [string, string][] => (typeof value === "string" ? [[name, value]] : []));
    const answer = await this.fetch(new Request(url, { method: request.method, headers, ...(body?.length ? { body: new Uint8Array(body) } : {}) }));
    response.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()));
  }
  /** ShowSteward's own line to it. */
  async connects(request: IncomingMessage, socket: Duplex, accept: Accept): Promise<void> {
    const url = new URL(request.url ?? "/", `http://${request.headers.host}`);
    const headers = { upgrade: "websocket", authorization: request.headers.authorization ?? "" };
    const answer = await this.fetch(new Request(url, { headers }));
    const line = answer.webSocket;
    if (!line) return void socket.end(`HTTP/1.1 ${answer.status} No\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    this.hears = true;
    accept((ws) => {
      ws.on("message", (said) => {
        const text = (said as Buffer).toString("utf8");
        if (!this.hears) return;
        this.carried.push(text);
        if (line.readyState === 1) line.send(text);
      });
      ws.on("close", (code) => (code === LOST ? line.drop() : line.close(code)));
      ws.on("error", () => undefined);
      line.listen({
        message: (text) => ws.send(text),
        closed: (code, reason) => (code === LOST ? ws.terminate() : ws.close(code >= 3000 || code === 1000 ? code : undefined, reason)),
      });
    });
  }

  /** What ShowSteward says from now on is lost, until it has a new line. */
  hearsNoMore(): void {
    this.hears = false;
  }
  /** Nobody can reach it any more, and every line to it goes dead. */
  goesAway(): void {
    this.away = true;
    this.channels.drop("app");
    this.channels.drop("page");
  }
  isBack(): void {
    this.away = false;
  }
  /** Only the lines of the pages, or of ShowSteward. */
  drops(whose: "app" | "page"): void {
    this.channels.drop(whose);
  }
}
