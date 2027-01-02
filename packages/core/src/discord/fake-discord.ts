/**
 * Test support only: a fake Discord that keeps webhooks and the posts made to them, and answers as
 * Discord's webhook reference says (https://discord.com/developers/docs/resources/webhook): 404 for a
 * webhook that was deleted, 400 for an empty or too long post, 429 with `retry_after` when asked to.
 * Unit tests call it directly (`http`); the plan tests serve it on 127.0.0.1 (`serve`) and give the app
 * its address in SHOWSTEWARD_DISCORD. Never used by the app itself.
 */
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { HttpClient, HttpRequest, HttpResponse } from "../ports/index.js";

export interface FakeWebhook {
  id: string;
  token: string;
  name: string;
  /** What Discord's Copy Webhook URL gives. */
  address: string;
}

export interface FakePost {
  webhook: string;
  body: {
    content?: string;
    embeds?: { title?: string; url?: string; fields?: { name: string; value: string }[]; image?: { url: string } }[];
    allowed_mentions?: { parse?: string[]; roles?: string[]; users?: string[] };
    /** Message flags: a webhook may set only SUPPRESS_EMBEDS (4) and SUPPRESS_NOTIFICATIONS (4096). */
    flags?: number;
  };
}

export interface FakeDiscord {
  /** Calls the fake in the same process. */
  readonly http: HttpClient;
  addWebhook(name?: string): FakeWebhook;
  /** As deleting it in Discord: its address stops working. */
  deleteWebhook(id: string): void;
  /** Every post that arrived, oldest first. */
  posts(): FakePost[];
  /** Answers every request with 503, as when Discord has trouble; or with this status. */
  down: boolean | number;
  /** No answer at all: the request fails as a lost connection does. */
  away: boolean;
  /** Takes every request, and never says so: whoever asked gives up. */
  silent: boolean;
  /** The next `count` posts are answered 429, with this wait. */
  limit(count: number, retryAfterSeconds: number): void;
  /** Requests that reached it, posts and reads. */
  readonly requests: number;
  /** Serves it on 127.0.0.1; resolves with its address. */
  serve(): Promise<string>;
  close(): Promise<void>;
}

const json = (status: number, body: unknown): HttpResponse => ({
  status,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export function createFakeDiscord(): FakeDiscord {
  const hooks = new Map<string, FakeWebhook>();
  /** Ever made, those deleted since included: no two have the same id. */
  let made = 0;
  const posts: FakePost[] = [];
  let limited = { count: 0, after: 1 };
  let requests = 0;
  let server: Server | null = null;

  function answer(request: HttpRequest): HttpResponse {
    requests++;
    if (fake.down !== false) return json(fake.down === true ? 503 : fake.down, { message: "Service unavailable" });
    const path = new URL(request.url, "http://x").pathname;
    const match = /\/webhooks\/(\d+)\/([^/]+)$/.exec(path);
    if (!match) return json(404, { message: "404: Not Found", code: 0 });
    const hook = hooks.get(match[1]!);
    if (!hook) return json(404, { message: "Unknown Webhook", code: 10015 });
    if (hook.token !== match[2]) return json(401, { message: "Invalid Webhook Token", code: 50027 });
    if (request.method === "GET")
      return json(200, { id: hook.id, type: 1, name: hook.name, channel_id: "200000000000000001", guild_id: "300000000000000001", token: hook.token });
    if (request.method !== "POST") return json(405, { message: "405: Method Not Allowed", code: 0 });
    if (limited.count > 0) {
      limited.count--;
      return json(429, { message: "You are being rate limited.", retry_after: limited.after, global: false });
    }
    let body: FakePost["body"];
    try {
      body = JSON.parse(request.body ?? "") as FakePost["body"];
    } catch {
      return json(400, { message: "Cannot send an empty message", code: 50006 });
    }
    if (!body.content && !(body.embeds?.length ?? 0)) return json(400, { message: "Cannot send an empty message", code: 50006 });
    if ((body.content?.length ?? 0) > 2000) return json(400, { message: "Invalid Form Body", code: 50035 });
    if (body.flags !== undefined && (!Number.isInteger(body.flags) || (body.flags & ~(4 | 4096)) !== 0))
      return json(400, { message: "Invalid Form Body", code: 50035 });
    posts.push({ webhook: hook.id, body });
    return { status: 204, headers: {}, body: "" };
  }

  const fake: FakeDiscord = {
    http: {
      request(request) {
        if (fake.away) return Promise.reject(new Error("fetch failed"));
        const said = answer(request);
        return fake.silent ? Promise.reject(new Error("The request timed out.")) : Promise.resolve(said);
      },
    },
    addWebhook(name = "Captain Hook") {
      const id = String(100000000000000000n + BigInt(++made));
      const token = randomBytes(51).toString("base64url").slice(0, 68);
      const hook = { id, token, name, address: `https://discord.com/api/webhooks/${id}/${token}` };
      hooks.set(id, hook);
      return hook;
    },
    deleteWebhook(id) {
      hooks.delete(id);
    },
    posts: () => posts.map((p) => structuredClone(p)),
    down: false,
    away: false,
    silent: false,
    limit(count, retryAfterSeconds) {
      limited = { count, after: retryAfterSeconds };
    },
    get requests() {
      return requests;
    },
    serve() {
      return new Promise((resolve) => {
        server = createServer((req, res) => {
          const chunks: Buffer[] = [];
          req.on("data", (chunk: Buffer) => chunks.push(chunk));
          req.on("end", () => {
            if (fake.away) {
              req.socket.destroy();
              return;
            }
            const out = answer({ method: (req.method ?? "GET") as HttpRequest["method"], url: req.url ?? "/", body: Buffer.concat(chunks).toString("utf8") });
            res.writeHead(out.status, out.headers);
            res.end(out.body);
          });
        });
        server.listen(0, "127.0.0.1", () => {
          const address = server!.address();
          resolve(`http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`);
        });
      });
    },
    close() {
      return new Promise((resolve) => (server ? server.close(() => resolve()) : resolve()));
    },
  };
  return fake;
}
