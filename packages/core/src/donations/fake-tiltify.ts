/**
 * A fake Tiltify for tests, on a free port of 127.0.0.1: their API v5, and the two addresses of
 * ShowSteward's relay its sign-in needs (/oauth/tiltify/start and /token), so that one address does
 * for both. The answers have the shapes Tiltify documents (checked 2026-12-20). It uses nothing of the
 * module's own code, so a wrong idea there is not repeated here (lesson 40).
 */
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface FakeTiltifyDonation {
  id: string;
  donor_name: string;
  donor_comment: string | null;
  amount: { currency: string; value: string };
  completed_at: string | null;
}

export interface FakeTiltifyCampaign {
  id: string;
  name: string;
  team: boolean;
  status: "published" | "unpublished" | "retired";
  currency: string;
  goal: string;
  /** Besides the donations below: supporting campaigns, and what came in before. */
  raisedBefore: number;
  /** The charity's name. A campaign gives only its id, and /causes/{id} the name; a team's campaign has it among its `parent_facts`. null: neither. */
  cause: string | null;
  insertedAt: string;
  donations: FakeTiltifyDonation[];
  milestones: { name: string; active: boolean; amount: { currency: string; value: string } }[];
}

export interface FakeTiltify {
  /** What SHOWSTEWARD_TILTIFY is set to. */
  readonly url: string;
  user: { id: string; username: string; slug: string };
  campaigns: FakeTiltifyCampaign[];
  /** /causes/{id} answers 503. */
  causesDown: boolean;
  addCampaign(from: Partial<FakeTiltifyCampaign> & { name: string }): FakeTiltifyCampaign;
  /** Adds a donation, completed now unless told otherwise. */
  donate(
    campaign: FakeTiltifyCampaign,
    from: { name?: string; amount?: string; currency?: string; message?: string | null; at?: number | null },
  ): FakeTiltifyDonation;
  /** The order donations are listed in. Tiltify does not say what theirs is. */
  order: "newest" | "oldest" | "mixed";
  /** Never more than this many in one answer, whatever was asked for. */
  pageSize: number;
  /** How long the tokens given from now on last, in seconds. */
  tokenSeconds: number;
  /** What the streamer does on Tiltify's sign-in page. */
  answersSignIn: "yes" | "no";
  /** 503 to everything. */
  down: boolean;
  /** What the relay's token address answers instead of passing on Tiltify's answer. null: it works. */
  relaySays: { status: number; body: unknown } | null;
  /** What the next questions for donations are answered with, in order; 200 and nothing left: as usual. */
  stumbles: number[];
  /** 429 with this Retry-After (seconds), to the API. null: none. */
  slowDown: number | null;
  /** Every token given so far stops working, and can't be refreshed. */
  endSignIns(): void;
  /** Only the access tokens stop working. */
  endAccess(): void;
  /** "GET /path?query" for every request. */
  readonly requests: string[];
  /** Every token and code given out, to check that none is written down anywhere. */
  readonly secrets: string[];
  stop(): Promise<void>;
}

const token = (): string => randomBytes(24).toString("base64url");

export async function createFakeTiltify(options: { now?: () => number } = {}): Promise<FakeTiltify> {
  const now = options.now ?? Date.now;
  const codes = new Set<string>();
  const access = new Map<string, number>();
  const refresh = new Set<string>();
  let made = 0;

  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      res.statusCode = 500;
      res.end();
    });
  });

  function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
    res.writeHead(status, { Date: new Date(now()).toUTCString(), "Content-Type": "application/json; charset=utf-8", ...headers });
    res.end(JSON.stringify(body));
  }
  const problem = (res: ServerResponse, status: number, message: string, headers?: Record<string, string>): void =>
    send(res, status, { error: { status, message } }, headers);

  function giveTokens(res: ServerResponse): void {
    const [a, r] = [token(), token()];
    fake.secrets.push(a, r);
    access.set(a, now() + fake.tokenSeconds * 1000);
    refresh.add(r);
    send(res, 200, {
      access_token: a,
      refresh_token: r,
      token_type: "bearer",
      expires_in: fake.tokenSeconds,
      scope: "public",
      created_at: new Date(now()).toISOString(),
    });
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    fake.requests.push(`${req.method} ${url.pathname}${url.search}`);
    const text = await bodyOf(req);
    if (fake.down) return problem(res, 503, "Service unavailable");
    if (url.pathname.startsWith("/oauth/")) return relay(req, res, url, text);

    const given = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? "";
    if ((access.get(given) ?? 0) <= now()) return problem(res, 401, "Unauthorized");
    if (fake.slowDown !== null) return problem(res, 429, "Too many requests", { "Retry-After": String(fake.slowDown) });
    const path = url.pathname.replace(/^\/api\/public/, "");
    if (path === "/current-user") return send(res, 200, { data: fake.user });
    const own = /^\/users\/([^/]+)\/(campaigns|integration_events)$/.exec(path);
    if (own) {
      if (own[1] !== fake.user.id) return problem(res, 404, "Not Found");
      // As Tiltify does: a campaign that isn't published yet is in no list (seen 2026-12-27).
      const rows = fake.campaigns.filter((c) => c.status !== "unpublished" && (own[2] === "integration_events" || !c.team)).map(campaignRow);
      return paged(res, url, rows);
    }
    const cause = /^\/causes\/cause-(.+)$/.exec(path);
    if (cause) {
      if (fake.causesDown) return problem(res, 503, "Not now");
      const of = fake.campaigns.find((c) => c.id === cause[1] && !c.team);
      return typeof of?.cause === "string" ? send(res, 200, { data: { id: `cause-${of.id}`, name: of.cause } }) : problem(res, 404, "Not Found");
    }
    const one = /^\/(campaigns|team_campaigns)\/([^/]+)(?:\/(donations|milestones))?$/.exec(path);
    const campaign = one && fake.campaigns.find((c) => c.id === one[2] && c.team === (one[1] === "team_campaigns"));
    if (!campaign) return problem(res, 404, "Not Found");
    if (one[3] === "milestones") return paged(res, url, campaign.milestones);
    if (one[3] === "donations") {
      const stumble = fake.stumbles.shift() ?? 200;
      if (stumble !== 200) return problem(res, stumble, "Not now", stumble === 429 ? { "Retry-After": "5" } : {});
      const after = Date.parse(url.searchParams.get("completed_after") ?? "1970-01-01T00:00:00Z");
      const rows = campaign.donations.filter((d) => d.completed_at === null || Date.parse(d.completed_at) > after);
      if (fake.order === "newest") rows.reverse();
      // Neither way round: every other one from the far end.
      if (fake.order === "mixed") rows.sort((a, b) => (Number(a.id.slice(2)) % 3) - (Number(b.id.slice(2)) % 3));
      return paged(res, url, rows);
    }
    return send(res, 200, { data: campaignRow(campaign) });
  }

  function relay(req: IncomingMessage, res: ServerResponse, url: URL, text: string): void {
    if (req.method === "GET" && url.pathname === "/oauth/tiltify/start") {
      // The streamer presses the button at once, and the relay sends the browser back to the app.
      const back = new URL(`http://127.0.0.1:${url.searchParams.get("port")}/donations/tiltify`);
      back.searchParams.set("state", url.searchParams.get("state") ?? "");
      if (fake.answersSignIn === "yes") {
        const code = token();
        codes.add(code);
        fake.secrets.push(code);
        back.searchParams.set("code", code);
      } else back.searchParams.set("error", "access_denied");
      res.writeHead(302, { Location: back.href });
      res.end();
      return;
    }
    if (req.method !== "POST" || url.pathname !== "/oauth/tiltify/token") return problem(res, 404, "Not Found");
    if (fake.relaySays) return send(res, fake.relaySays.status, fake.relaySays.body);
    const asked = JSON.parse(text) as { code?: string; refreshToken?: string };
    // Each code and each refresh token works once.
    if (asked.code !== undefined ? codes.delete(asked.code) : refresh.delete(asked.refreshToken ?? "")) return giveTokens(res);
    send(res, 401, { error: "invalid_grant", error_description: "The provided authorization grant is invalid, expired or revoked." });
  }

  function paged(res: ServerResponse, url: URL, rows: readonly unknown[]): void {
    const limit = Math.min(Number(url.searchParams.get("limit") ?? 10), fake.pageSize);
    const after = url.searchParams.get("after");
    const from = after === null ? 0 : Number(Buffer.from(after, "base64url").toString("utf8").replace("row:", ""));
    const to = from + limit;
    send(res, 200, {
      data: rows.slice(from, to),
      metadata: { after: to < rows.length ? Buffer.from(`row:${to}`).toString("base64url") : null, before: null, limit },
    });
  }

  function campaignRow(c: FakeTiltifyCampaign): Record<string, unknown> {
    const own = c.donations.filter((d) => d.completed_at !== null).reduce((sum, d) => sum + Number(d.amount.value), 0);
    const inMoney = (value: number): object => ({ currency: c.currency, value: value.toFixed(2) });
    return {
      id: c.id,
      name: c.name,
      slug: c.name.toLowerCase().replace(/\W+/g, "-"),
      url: `/@${fake.user.slug}/${c.name.toLowerCase().replace(/\W+/g, "-")}`,
      status: c.status,
      amount_raised: inMoney(own),
      total_amount_raised: inMoney(own + c.raisedBefore),
      goal: { currency: c.currency, value: c.goal },
      ...(c.team || c.cause === null ? {} : { cause_id: `cause-${c.id}` }),
      parent_facts: c.team && c.cause !== null ? [{ id: `cause-${c.id}`, name: c.cause, usage_type: "cause" }] : [],
      inserted_at: c.insertedAt,
    };
  }

  const fake: FakeTiltify = {
    url: "",
    user: { id: "user-1", username: "comedymonkey", slug: "comedymonkey" },
    campaigns: [],
    causesDown: false,
    addCampaign(from) {
      const campaign: FakeTiltifyCampaign = {
        id: `campaign-${++made}`,
        team: false,
        status: "published",
        currency: "GBP",
        goal: "0",
        raisedBefore: 0,
        cause: "Cats Protection",
        insertedAt: new Date(now() - 86_400_000 + made * 1000).toISOString(),
        donations: [],
        milestones: [],
        ...from,
      };
      fake.campaigns.push(campaign);
      return campaign;
    },
    donate(campaign, from) {
      const at = from.at === undefined ? now() : from.at;
      const donation: FakeTiltifyDonation = {
        id: `d-${++made}`,
        donor_name: from.name ?? "Mossy Owl",
        donor_comment: from.message ?? null,
        amount: { currency: from.currency ?? campaign.currency, value: from.amount ?? "5.00" },
        completed_at: at === null ? null : new Date(at).toISOString(),
      };
      campaign.donations.push(donation);
      return donation;
    },
    order: "newest",
    pageSize: 100,
    tokenSeconds: 7200,
    answersSignIn: "yes",
    down: false,
    relaySays: null,
    stumbles: [],
    slowDown: null,
    endSignIns() {
      access.clear();
      refresh.clear();
    },
    endAccess: () => access.clear(),
    requests: [],
    secrets: [],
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
