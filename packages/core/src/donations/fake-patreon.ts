/**
 * A fake Patreon for tests, on a free port of 127.0.0.1 (decision record 65). One address does for both of
 * Patreon's sides ShowSteward meets:
 *
 * - The sign-in, as ShowSteward's relay meets it when PATREON_TEST_URL points here: /oauth2/authorize, where the
 *   streamer presses Allow at once, and the token address, form-encoded, with the client's id and secret.
 * - API v2, as the app meets it when SHOWSTEWARD_PATREON points here: identity, campaigns, tiers and webhooks.
 *   Every call needs a bearer token and ShowSteward's User-Agent (research 20: Patreon may drop one without).
 *
 * `send` posts a webhook to the link the app registered, as Patreon does: a JSON:API member resource with its
 * campaign and tiers, signed with the webhook's secret (hex HMAC-MD5, X-Patreon-Signature). It carries an email
 * too, which the relay must not keep. It uses nothing of the module's own code (lesson 40).
 */
import { createHmac, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface FakePatreonTier {
  id: string;
  title: string;
  amountCents: number;
}

export interface FakePatreonWebhook {
  id: string;
  uri: string;
  triggers: string[];
  secret: string;
  paused: boolean;
  campaignId: string;
}

/** What a member looks like in a webhook. */
export interface FakePatron {
  id: string;
  /** null: the patron hides who they are. */
  name: string | null;
  status?: "active_patron" | "declined_patron" | "former_patron" | null;
  cents?: number;
  tierId?: string | null;
  chargeDate?: string | null;
  chargeStatus?: string | null;
  freeTrial?: boolean;
  gifted?: boolean;
  /** Theirs, which the relay must not keep: made up when left out. */
  email?: string;
  street?: string;
  phone?: string;
}

export interface FakePatreon {
  /** For SHOWSTEWARD_PATREON, and the relay's PATREON_TEST_URL. */
  readonly url: string;
  readonly clientId: string;
  readonly clientSecret: string;
  user: { id: string; fullName: string };
  campaign: { id: string; name: string; currency: string };
  tiers: FakePatreonTier[];
  readonly webhooks: FakePatreonWebhook[];
  /** What the streamer does on Patreon's sign-in page. */
  answersSignIn: "yes" | "no";
  /** Every token given so far stops working, and can't be refreshed. */
  endSignIns(): void;
  /** "METHOD /path" for every API request. */
  readonly requests: string[];
  /** Every token given out, to check that none is written down anywhere. */
  readonly secrets: string[];
  /** Patreon pauses the webhook, as after failed deliveries. */
  pause(): void;
  /** Posts a webhook to the registered link, signed. Resolves with the relay's status, or 0 while it is paused. */
  send(event: string, patron: FakePatron): Promise<number>;
  stop(): Promise<void>;
}

const token = (): string => randomBytes(24).toString("base64url");

export async function createFakePatreon(): Promise<FakePatreon> {
  const codes = new Set<string>();
  const access = new Set<string>();
  const refresh = new Set<string>();
  let made = 0;
  let sent = 0;

  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      res.statusCode = 500;
      res.end();
    });
  });

  function json(res: ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { "Content-Type": "application/vnd.api+json" });
    res.end(JSON.stringify(body));
  }
  const problem = (res: ServerResponse, status: number, detail: string): void => json(res, status, { errors: [{ status: String(status), detail }] });

  const webhookRow = (w: FakePatreonWebhook, withSecret: boolean): object => ({
    id: w.id,
    type: "webhook",
    attributes: { uri: w.uri, triggers: w.triggers, paused: w.paused, ...(withSecret ? { secret: w.secret } : {}) },
    relationships: { campaign: { data: { type: "campaign", id: w.campaignId } } },
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const text = await bodyOf(req);
    const path = url.pathname;

    // The sign-in page: Allow at once, back to the relay's return address.
    if (req.method === "GET" && path === "/oauth2/authorize") {
      const back = new URL(url.searchParams.get("redirect_uri") ?? "");
      back.searchParams.set("state", url.searchParams.get("state") ?? "");
      if (url.searchParams.get("client_id") !== fake.clientId) back.searchParams.set("error", "invalid_client");
      else if (fake.answersSignIn === "yes") {
        const code = token();
        codes.add(code);
        back.searchParams.set("code", code);
      } else back.searchParams.set("error", "access_denied");
      res.writeHead(302, { Location: back.href });
      res.end();
      return;
    }
    if (req.method === "POST" && path === "/api/oauth2/token") {
      const form = new URLSearchParams(text);
      if (form.get("client_id") !== fake.clientId || form.get("client_secret") !== fake.clientSecret) return json(res, 401, { error: "invalid_client" });
      const grant = form.get("grant_type");
      const ok =
        grant === "authorization_code" ? codes.delete(form.get("code") ?? "") : grant === "refresh_token" && refresh.delete(form.get("refresh_token") ?? "");
      if (!ok) return json(res, 400, { error: "invalid_grant" });
      const [a, r] = [token(), token()];
      access.add(a);
      refresh.add(r);
      fake.secrets.push(a, r);
      return json(res, 200, {
        access_token: a,
        refresh_token: r,
        expires_in: 2_678_400,
        scope: "identity campaigns campaigns.members w:campaigns.webhook",
        token_type: "Bearer",
      });
    }

    fake.requests.push(`${req.method} ${path}`);
    if (!/^ShowSteward/.test(req.headers["user-agent"] ?? "")) return problem(res, 403, "No User-Agent");
    const given = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? "";
    if (!access.has(given)) return problem(res, 401, "Unauthorized");
    const v2 = path.replace(/^\/api\/oauth2\/v2/, "");
    if (req.method === "GET" && v2 === "/identity")
      return json(res, 200, { data: { id: fake.user.id, type: "user", attributes: { full_name: fake.user.fullName, vanity: null } } });
    if (req.method === "GET" && v2 === "/campaigns")
      return json(res, 200, {
        data: [
          { id: fake.campaign.id, type: "campaign", attributes: { creation_name: fake.campaign.name, vanity: "rookwood", currency: fake.campaign.currency } },
        ],
      });
    if (req.method === "GET" && v2 === `/campaigns/${fake.campaign.id}`)
      return json(res, 200, {
        data: { id: fake.campaign.id, type: "campaign", attributes: {} },
        included: fake.tiers.map((t) => ({ id: t.id, type: "tier", attributes: { title: t.title, amount_cents: t.amountCents } })),
      });
    if (v2 === "/webhooks") {
      if (req.method === "GET") return json(res, 200, { data: fake.webhooks.map((w) => webhookRow(w, true)) });
      if (req.method === "POST") {
        const body = JSON.parse(text) as {
          data?: { attributes?: { triggers?: string[]; uri?: string }; relationships?: { campaign?: { data?: { id?: string } } } };
        };
        const uri = body.data?.attributes?.uri ?? "";
        if (!uri.startsWith("http")) return problem(res, 400, "uri");
        const hook: FakePatreonWebhook = {
          id: `wh-${++made}`,
          uri,
          triggers: body.data?.attributes?.triggers ?? [],
          secret: token(),
          paused: false,
          campaignId: body.data?.relationships?.campaign?.data?.id ?? "",
        };
        fake.webhooks.push(hook);
        return json(res, 201, { data: webhookRow(hook, true) });
      }
    }
    const one = /^\/webhooks\/([^/]+)$/.exec(v2);
    const hook = one ? fake.webhooks.find((w) => w.id === decodeURIComponent(one[1] ?? "")) : undefined;
    if (one && !hook) return problem(res, 404, "Not Found");
    if (hook && req.method === "PATCH") {
      const body = JSON.parse(text) as { data?: { attributes?: { paused?: boolean } } };
      if (typeof body.data?.attributes?.paused === "boolean") hook.paused = body.data.attributes.paused;
      return json(res, 200, { data: webhookRow(hook, false) });
    }
    if (hook && req.method === "DELETE") {
      fake.webhooks.splice(fake.webhooks.indexOf(hook), 1);
      res.writeHead(204);
      res.end();
      return;
    }
    return problem(res, 404, "Not Found");
  }

  function memberBody(p: FakePatron): string {
    const tier = fake.tiers.find((t) => t.id === p.tierId) ?? null;
    const cents = p.cents ?? tier?.amountCents ?? 0;
    return JSON.stringify({
      data: {
        id: p.id,
        type: "member",
        attributes: {
          full_name: p.name,
          email: p.email ?? `${(p.name ?? "someone").replace(/\W/g, "").toLowerCase()}@private.example`,
          note: "The creator's own note",
          patron_status: p.status === undefined ? "active_patron" : p.status,
          currently_entitled_amount_cents: cents,
          will_pay_amount_cents: cents,
          campaign_lifetime_support_cents: cents,
          pledge_cadence: 1,
          last_charge_date: p.chargeDate === undefined ? new Date().toISOString() : p.chargeDate,
          last_charge_status: p.chargeStatus === undefined ? "Paid" : p.chargeStatus,
          next_charge_date: null,
          is_free_trial: p.freeTrial ?? false,
          is_gifted: p.gifted ?? false,
        },
        relationships: {
          campaign: { data: { type: "campaign", id: fake.campaign.id } },
          currently_entitled_tiers: { data: tier ? [{ type: "tier", id: tier.id }] : [] },
          user: { data: { type: "user", id: `user-of-${p.id}` } },
          address: { data: { type: "address", id: `address-of-${p.id}` } },
        },
      },
      included: [
        { type: "campaign", id: fake.campaign.id, attributes: { currency: fake.campaign.currency, creation_name: fake.campaign.name } },
        ...(tier ? [{ type: "tier", id: tier.id, attributes: { title: tier.title, amount_cents: tier.amountCents } }] : []),
        {
          type: "address",
          id: `address-of-${p.id}`,
          attributes: { addressee: p.name, line_1: p.street ?? "1 Private Lane", postal_code: "AB1 2CD", phone_number: p.phone ?? "07700 900000" },
        },
      ],
    });
  }

  const fake: FakePatreon = {
    url: "",
    clientId: "fake-patreon-client",
    clientSecret: token(),
    user: { id: "user-1", fullName: "Comedy Monkey" },
    campaign: { id: "campaign-1", name: "Rookwood Builds", currency: "GBP" },
    tiers: [
      { id: "tier-bronze", title: "Bronze", amountCents: 300 },
      { id: "tier-gold", title: "Gold", amountCents: 1000 },
    ],
    webhooks: [],
    answersSignIn: "yes",
    endSignIns() {
      access.clear();
      refresh.clear();
    },
    requests: [],
    secrets: [],
    pause() {
      for (const w of fake.webhooks) w.paused = true;
    },
    async send(event, patron) {
      const hook = fake.webhooks.at(-1);
      if (!hook) throw new Error("no webhook has been made");
      // It is kept there, and nothing gets out.
      if (hook.paused) return 0;
      const body = memberBody(patron);
      sent++;
      const answer = await fetch(hook.uri, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Patreon-Event": event,
          "X-Patreon-Signature": createHmac("md5", hook.secret).update(body).digest("hex"),
          "X-Patreon-Webhook-Id": `${hook.id}-${sent}`,
        },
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
