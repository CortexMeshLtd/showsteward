/**
 * A fake Fourthwall for tests, on a free port of 127.0.0.1 (decision record 65). One address does for both of
 * Fourthwall's sides ShowSteward meets:
 *
 * - The sign-in, as ShowSteward's relay meets it when FOURTHWALL_TEST_URL points here: the shop's connect page
 *   (/admin/platform-apps/<client id>/connect), where the streamer approves at once, and the token address,
 *   form-encoded, with the client's id and secret. Access tokens last minutes, as Fourthwall's do.
 * - The Platform API, as the app meets it when SHOWSTEWARD_FOURTHWALL points here: the shop, webhooks,
 *   membership tiers and donations.
 *
 * `send` posts a webhook to the link the app registered, as Fourthwall does: the envelope with its data, with
 * the emails, addresses, telephone numbers and tracking data Fourthwall really sends, signed with the webhook's
 * secret (base64 HMAC-SHA-256, X-Fourthwall-Hmac-Apps-SHA256). It uses nothing of the module's own code (lesson 40).
 */
import { createHmac, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface FakeFourthwallWebhook {
  id: string;
  url: string;
  allowedTypes: string[];
  secret: string;
}

export interface FakeFourthwallDonation {
  id: string;
  username: string;
  message: string;
  amount: number;
  currency: string;
  status: string;
  createdAt: string;
}

export interface FakeFourthwall {
  /** For SHOWSTEWARD_FOURTHWALL, and the relay's FOURTHWALL_TEST_URL. */
  readonly url: string;
  readonly clientId: string;
  readonly clientSecret: string;
  shop: { id: string; name: string; currency: string };
  tiers: { id: string; name: string }[];
  /** What GET /donations lists, newest first. */
  donations: FakeFourthwallDonation[];
  readonly webhooks: FakeFourthwallWebhook[];
  /** The webhook's answer has no `secret` (research 20: Fourthwall's documents disagree). */
  noSecret: boolean;
  /** What the streamer does on the shop's connect page. */
  answersSignIn: "yes" | "no";
  /** Every token given so far stops working, and can't be refreshed. */
  endSignIns(): void;
  /** "METHOD /path" for every API request. */
  readonly requests: string[];
  /** Every token given out, to check that none is written down anywhere. */
  readonly secrets: string[];
  /** Posts a webhook of this type to the registered link, signed. Resolves with the relay's status. */
  send(type: string, data: Record<string, unknown>, options?: { testMode?: boolean }): Promise<number>;
  stop(): Promise<void>;
}

const token = (): string => randomBytes(24).toString("base64url");
/** Everything personal Fourthwall really sends: the relay must keep none of it. */
export const FOURTHWALL_PRIVATE = {
  email: "supporter@private.example",
  emailMarketingOptIn: true,
  phone: "07700 900123",
  street: "1 Private Lane",
  tracking: "utm_source=private-tracking",
};

export async function createFakeFourthwall(): Promise<FakeFourthwall> {
  const codes = new Set<string>();
  const access = new Set<string>();
  const refresh = new Set<string>();
  let made = 0;

  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      res.statusCode = 500;
      res.end();
    });
  });

  function json(res: ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const text = await bodyOf(req);
    const path = url.pathname;

    if (req.method === "GET" && path === `/admin/platform-apps/${fake.clientId}/connect`) {
      const back = new URL(url.searchParams.get("redirect_uri") ?? "");
      back.searchParams.set("state", url.searchParams.get("state") ?? "");
      if (fake.answersSignIn === "yes") {
        const code = token();
        codes.add(code);
        back.searchParams.set("code", code);
      } else back.searchParams.set("error", "access_denied");
      res.writeHead(302, { Location: back.href });
      res.end();
      return;
    }
    if (req.method === "POST" && path === "/open-api/v1.0/platform/token") {
      const form = new URLSearchParams(text);
      if (form.get("client_id") !== fake.clientId || form.get("client_secret") !== fake.clientSecret) return json(res, 401, { error: "invalid_client" });
      const grant = form.get("grant_type");
      const ok =
        grant === "authorization_code" ? codes.delete(form.get("code") ?? "") : grant === "refresh_token" && refresh.has(form.get("refresh_token") ?? "");
      if (!ok) return json(res, 400, { error: "invalid_grant" });
      const a = token();
      access.add(a);
      // Fourthwall's refresh token is not said to change: this one keeps its own.
      const r = grant === "refresh_token" ? (form.get("refresh_token") ?? "") : token();
      refresh.add(r);
      fake.secrets.push(a, r);
      return json(res, 200, { access_token: a, refresh_token: r, expires_in: 300, token_type: "Bearer" });
    }

    fake.requests.push(`${req.method} ${path}`);
    const given = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? "";
    if (!access.has(given)) return json(res, 401, { error: "Unauthorized" });
    const v1 = path.replace(/^\/open-api\/v1\.0/, "");
    if (req.method === "GET" && v1 === "/shops/current") return json(res, 200, { ...fake.shop, domain: "rookwood.fourthwall.com" });
    if (req.method === "GET" && v1 === "/memberships/tiers") return json(res, 200, { results: fake.tiers });
    if (req.method === "GET" && v1 === "/donations")
      return json(res, 200, {
        results: fake.donations.map((d) => ({
          id: d.id,
          shopId: fake.shop.id,
          email: FOURTHWALL_PRIVATE.email,
          username: d.username,
          message: d.message,
          status: d.status,
          amounts: { total: { value: d.amount, currency: d.currency } },
          createdAt: d.createdAt,
          updatedAt: d.createdAt,
        })),
        current: 0,
        total: fake.donations.length,
      });
    if (req.method === "POST" && v1 === "/webhooks") {
      const body = JSON.parse(text) as { url?: string; allowedTypes?: string[] };
      if (!body.url?.startsWith("http")) return json(res, 400, { error: "url" });
      const hook: FakeFourthwallWebhook = { id: `wcon_${++made}`, url: body.url, allowedTypes: body.allowedTypes ?? [], secret: token() };
      fake.webhooks.push(hook);
      return json(res, 200, { id: hook.id, url: hook.url, allowedTypes: hook.allowedTypes, ...(fake.noSecret ? {} : { secret: hook.secret }) });
    }
    const one = /^\/webhooks\/([^/]+)$/.exec(v1);
    if (one && req.method === "DELETE") {
      const at = fake.webhooks.findIndex((w) => w.id === decodeURIComponent(one[1] ?? ""));
      if (at === -1) return json(res, 404, { error: "Not found" });
      fake.webhooks.splice(at, 1);
      res.writeHead(204);
      res.end();
      return;
    }
    return json(res, 404, { error: "Not found" });
  }

  const fake: FakeFourthwall = {
    url: "",
    clientId: "fake-fourthwall-client",
    clientSecret: token(),
    shop: { id: "sh_rookwood", name: "Rookwood Merch", currency: "GBP" },
    tiers: [
      { id: "mt_silver", name: "Silver" },
      { id: "mt_gold", name: "Gold" },
    ],
    donations: [],
    webhooks: [],
    noSecret: false,
    answersSignIn: "yes",
    endSignIns() {
      access.clear();
      refresh.clear();
    },
    requests: [],
    secrets: [],
    async send(type, data, options = {}) {
      const hook = fake.webhooks.at(-1);
      if (!hook) throw new Error("no webhook has been made");
      const body = JSON.stringify({
        id: `weve_${++made}`,
        webhookId: hook.id,
        shopId: fake.shop.id,
        type,
        apiVersion: "V1",
        createdAt: new Date().toISOString(),
        testMode: options.testMode ?? false,
        data,
      });
      const answer = await fetch(hook.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Fourthwall-Hmac-Apps-SHA256": createHmac("sha256", hook.secret).update(body).digest("base64") },
        body,
      });
      await answer.body?.cancel().catch(() => undefined);
      return answer.status;
    },
    stop() {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  (fake as { url: string }).url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return fake;
}

async function bodyOf(req: IncomingMessage): Promise<string> {
  const parts: Buffer[] = [];
  for await (const part of req) parts.push(part as Buffer);
  return Buffer.concat(parts).toString("utf8");
}

/** The data of each kind, as Fourthwall's reference shows it, with the personal parts the relay must drop. */
export const fourthwallData = {
  donation(username: string, value: number, message = "", id = `don_${randomBytes(4).toString("hex")}`): Record<string, unknown> {
    return {
      id,
      shopId: "sh_rookwood",
      email: FOURTHWALL_PRIVATE.email,
      username,
      message,
      status: "COMPLETED",
      amounts: { total: { value, currency: "GBP" } },
      createdAt: new Date().toISOString(),
    };
  },
  order(username: string, value: number, quantity: number, message = ""): Record<string, unknown> {
    return {
      id: `ord_${randomBytes(4).toString("hex")}`,
      friendlyId: "ABC123",
      email: FOURTHWALL_PRIVATE.email,
      emailMarketingOptIn: FOURTHWALL_PRIVATE.emailMarketingOptIn,
      username,
      message,
      status: "CONFIRMED",
      source: { type: "ORDER" },
      amounts: { subtotal: { value, currency: "GBP" }, total: { value, currency: "GBP" } },
      offers: [{ id: "of_1", name: "Hoodie", variant: { id: "v_1", quantity } }],
      billing: { address: { name: username, address1: FOURTHWALL_PRIVATE.street, phone: FOURTHWALL_PRIVATE.phone } },
      shipping: { address: { name: username, address1: FOURTHWALL_PRIVATE.street, phone: FOURTHWALL_PRIVATE.phone } },
      trackingParams: FOURTHWALL_PRIVATE.tracking,
      createdAt: new Date().toISOString(),
    };
  },
  gift(username: string, value: number, quantity: number, offer: string): Record<string, unknown> {
    return {
      id: `gp_${randomBytes(4).toString("hex")}`,
      email: FOURTHWALL_PRIVATE.email,
      username,
      message: "",
      quantity,
      offer: { id: "of_2", name: offer },
      amounts: { total: { value, currency: "GBP" } },
      gifts: [{ id: "g_1", status: "AVAILABLE", winner: null }],
    };
  },
  membership(nickname: string, tierId: string, value: number, type: "ACTIVE" | "CANCELLED" = "ACTIVE"): Record<string, unknown> {
    return {
      id: `mem_${nickname.toLowerCase()}`,
      email: FOURTHWALL_PRIVATE.email,
      nickname,
      subscription: { type, variant: { id: "mv_1", tierId, interval: "MONTHLY", amount: { value, currency: "GBP" } } },
    };
  },
  draw(offer: string, gifts: number, winners: string[] = []): Record<string, unknown> {
    return {
      id: "gd_1",
      offer: { id: "of_2", name: offer },
      durationSeconds: 120,
      gifts: Array.from({ length: gifts }, (_, i) => ({
        id: `g_${i}`,
        winner: winners[i]
          ? { username: winners[i], email: FOURTHWALL_PRIVATE.email, selectedAt: new Date().toISOString(), redeemUri: "https://private.example/redeem" }
          : null,
      })),
    };
  },
};
