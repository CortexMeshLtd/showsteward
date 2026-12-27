/**
 * The sign-ins of Tiltify, Streamlabs, Patreon and Fourthwall (decision record 65) need a secret that cannot be inside
 * an app anyone can open. The relay sends the browser to the service, back to
 * ShowSteward on the visitor's own computer, and adds the secret when ShowSteward asks for or renews a key. It keeps
 * and logs nothing.
 *
 *   GET  /oauth/<service>/start   ?port=&state= → the service's own sign-in page
 *   GET  /oauth/<service>/return  → http://127.0.0.1:<port>/donations/<service>?code=&state=
 *   POST /oauth/<service>/token   { code } or { refreshToken } → the service's own answer, unchanged
 */
import { PATREON_SCOPES, RELAY_SIGN_INS, signInTokenRequestSchema } from "@showsteward/protocol/relay";
import type { Env } from "./env.js";
import { json, loopbackOrigin, notFound, readText, redirect, text, tooMany, visitor, wrongMethod } from "./http.js";

type Service = keyof typeof RELAY_SIGN_INS;

const MOST_ASKED = 8 * 1024;
const MOST_ANSWERED = 64 * 1024;
const PATIENCE_MS = 15_000;
/** Patreon may drop a call without one (research 20). */
const USER_AGENT = "ShowSteward relay";

interface Client {
  id: string;
  secret: string;
  /** Where the sign-in page is, and where tokens are asked for: the service's own, or a stand-in's for both. */
  pages: string;
  tokens: string;
}

interface Table {
  name: string;
  /** The service's own addresses. */
  pages: string;
  tokens: string;
  tokenPath: string;
  /** How the service reads a token question. */
  asks: "json" | "form";
  /** Fourthwall's keys last minutes, so those two are asked for more often. */
  limit: "SIGN_IN_LIMIT" | "TOKEN_LIMIT";
  client(env: Env): { id?: string | undefined; secret?: string | undefined; test?: string | undefined };
  /** The sign-in page, with what the service asks for. */
  authorise(client: Client, back: string, state: string): URL;
}

const SERVICES: Readonly<Record<Service, Table>> = {
  tiltify: {
    name: "Tiltify",
    pages: "https://v5api.tiltify.com",
    tokens: "https://v5api.tiltify.com",
    tokenPath: "/oauth/token",
    asks: "json",
    limit: "SIGN_IN_LIMIT",
    client: (env) => ({ id: env.TILTIFY_CLIENT_ID, secret: env.TILTIFY_CLIENT_SECRET, test: env.TILTIFY_TEST_URL }),
    authorise(client, back, state) {
      const to = new URL("/oauth/authorize", client.pages);
      to.search = new URLSearchParams({ client_id: client.id, redirect_uri: back, response_type: "code", state }).toString();
      return to;
    },
  },
  // Checked 2026-12-22 (research 20). After the sign-in the app listens to Streamlabs itself: no donation comes through here.
  streamlabs: {
    name: "Streamlabs",
    pages: "https://streamlabs.com",
    tokens: "https://streamlabs.com",
    tokenPath: "/api/v2.0/token",
    asks: "json",
    limit: "SIGN_IN_LIMIT",
    client: (env) => ({ id: env.STREAMLABS_CLIENT_ID, secret: env.STREAMLABS_CLIENT_SECRET, test: env.STREAMLABS_TEST_URL }),
    authorise(client, back, state) {
      const to = new URL("/api/v2.0/authorize", client.pages);
      // Only what ShowSteward needs: the token for Streamlabs' socket (GET /socket/token).
      to.search = new URLSearchParams({ client_id: client.id, redirect_uri: back, response_type: "code", scope: "socket.token", state }).toString();
      return to;
    },
  },
  patreon: {
    name: "Patreon",
    pages: "https://www.patreon.com",
    tokens: "https://www.patreon.com",
    tokenPath: "/api/oauth2/token",
    asks: "form",
    limit: "TOKEN_LIMIT",
    client: (env) => ({ id: env.PATREON_CLIENT_ID, secret: env.PATREON_CLIENT_SECRET, test: env.PATREON_TEST_URL }),
    authorise(client, back, state) {
      const to = new URL("/oauth2/authorize", client.pages);
      to.search = new URLSearchParams({ response_type: "code", client_id: client.id, redirect_uri: back, scope: PATREON_SCOPES, state }).toString();
      return to;
    },
  },
  fourthwall: {
    name: "Fourthwall",
    // "my-shop" means the shop the visitor is signed in to (research 20).
    pages: "https://my-shop.fourthwall.com",
    tokens: "https://api.fourthwall.com",
    tokenPath: "/open-api/v1.0/platform/token",
    asks: "form",
    limit: "TOKEN_LIMIT",
    client: (env) => ({ id: env.FOURTHWALL_CLIENT_ID, secret: env.FOURTHWALL_CLIENT_SECRET, test: env.FOURTHWALL_TEST_URL }),
    authorise(client, back, state) {
      const to = new URL(`/admin/platform-apps/${encodeURIComponent(client.id)}/connect`, client.pages);
      to.search = new URLSearchParams({ redirect_uri: back, state }).toString();
      return to;
    },
  },
};

/** Null when the service is not set up, or when the tests' address is anywhere but this computer. */
function clientOf(table: Table, env: Env): Client | null {
  const { id, secret, test } = table.client(env);
  if (!id || !secret) return null;
  if (!test) return { id, secret, pages: table.pages, tokens: table.tokens };
  const base = loopbackOrigin(test);
  return base ? { id, secret, pages: base, tokens: base } : null;
}

/**
 * A service gives `state` back exactly as it was sent, so it carries the app's port along with the app's own state:
 * "<port>.<state>". The app checks its state; the relay only ever goes to this path on the visitor's own computer,
 * whatever `state` says.
 */
function readState(port: string | null, state: string | null): { port: number; state: string } | null {
  if (!port || !state || !/^[1-9]\d{3,4}$/.test(port) || !/^[A-Za-z0-9._~-]{1,200}$/.test(state)) return null;
  return Number(port) <= 65535 ? { port: Number(port), state } : null;
}

const notSetUp = (table: Table): string => `Signing in to ${table.name} is not set up yet. Nothing is wrong with your account.`;
const TRY_AGAIN = "That sign-in did not come from ShowSteward. Go back to ShowSteward and press Sign in again.";
const returnPath = (service: Service): string => `/oauth/${service}/return`;

function start(service: Service, url: URL, env: Env): Response {
  const table = SERVICES[service];
  const client = clientOf(table, env);
  if (!client) return text(503, notSetUp(table));
  const from = readState(url.searchParams.get("port"), url.searchParams.get("state"));
  if (!from) return text(400, TRY_AGAIN);
  return redirect(table.authorise(client, url.origin + returnPath(service), `${from.port}.${from.state}`).href);
}

function back(service: Service, url: URL): Response {
  const [, port = null, state = null] = /^(\d+)\.(.*)$/.exec(url.searchParams.get("state") ?? "") ?? [];
  const from = readState(port, state);
  const code = url.searchParams.get("code") ?? "";
  const error = url.searchParams.get("error");
  if (!from || (error === null && (code === "" || code.length > 2000))) return text(400, TRY_AGAIN);
  // Not the sentence the service may send with an error: the app has its own words.
  const answer: Record<string, string> = error === null ? { code } : { error: /^[a-z_]{1,64}$/.test(error) ? error : "server_error" };
  return redirect(`http://127.0.0.1:${from.port}${RELAY_SIGN_INS[service]}?${new URLSearchParams({ ...answer, state: from.state }).toString()}`);
}

async function token(service: Service, request: Request, url: URL, env: Env): Promise<Response> {
  const table = SERVICES[service];
  if (!(await env[table.limit].limit({ key: visitor(request) })).success) return tooMany();
  const client = clientOf(table, env);
  if (!client) return json(503, { error: `${service}_not_set_up`, message: notSetUp(table) });

  let asked: unknown = null;
  try {
    asked = JSON.parse((await readText(request, MOST_ASKED)) ?? "null");
  } catch {
    // Not JSON: refused below.
  }
  const wanted = signInTokenRequestSchema.safeParse(asked);
  if (!wanted.success) return json(400, { error: "bad_request", message: "Send a code or a refreshToken, as JSON." });

  const who = { client_id: client.id, client_secret: client.secret };
  const grant =
    "code" in wanted.data
      ? { grant_type: "authorization_code", code: wanted.data.code, ...who, redirect_uri: url.origin + returnPath(service) }
      : { grant_type: "refresh_token", refresh_token: wanted.data.refreshToken, ...who };
  let status: number;
  let type: string;
  let answer: string | null;
  try {
    const from = await fetch(new URL(table.tokenPath, client.tokens).href, {
      method: "POST",
      headers: {
        "content-type": table.asks === "json" ? "application/json" : "application/x-www-form-urlencoded",
        accept: "application/json",
        "user-agent": USER_AGENT,
      },
      body: table.asks === "json" ? JSON.stringify(grant) : new URLSearchParams(grant).toString(),
      // Followed, a redirect would carry the secret somewhere else.
      redirect: "manual",
      signal: AbortSignal.timeout(PATIENCE_MS),
    });
    status = from.status;
    type = /^application\/json\b/i.test(from.headers.get("content-type") ?? "") ? "application/json" : "text/plain; charset=utf-8";
    answer = await readText(from, MOST_ANSWERED);
  } catch {
    return json(502, { error: `${service}_unreachable`, message: `${table.name} did not answer.` });
  }
  if (answer === null || (status >= 300 && status < 400) || status === 204) {
    return json(502, { error: `${service}_bad_answer`, message: `${table.name} sent an answer the relay does not pass on.` });
  }
  return new Response(answer, { status, headers: { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}

const PATH = /^\/oauth\/([a-z]+)\/(start|return|token)$/;

/** Whether the address is one of these sign-ins'. */
export const isSignInPath = (path: string): boolean => path.startsWith("/oauth/");

export async function signInRoute(request: Request, url: URL, env: Env): Promise<Response> {
  const [, service, step] = PATH.exec(url.pathname) ?? [];
  if (!service || !step || !Object.hasOwn(SERVICES, service)) return notFound();
  const which = service as Service;
  if (step === "token") return request.method === "POST" ? token(which, request, url, env) : wrongMethod("POST");
  if (request.method !== "GET") return wrongMethod("GET");
  return step === "start" ? start(which, url, env) : back(which, url);
}
