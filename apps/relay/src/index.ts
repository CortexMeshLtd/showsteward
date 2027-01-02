/**
 * ShowSteward's relay: a Cloudflare Worker that gives Ko-fi, Patreon, Fourthwall, Throne and Buy Me a Coffee an address to
 * send to, the sign-ins of Tiltify, Streamlabs, Patreon and Fourthwall their secrets, and each channel's list of sounds a
 * page (sounds.ts). The addresses and messages are in packages/protocol/src/relay.ts; what is kept, for how long, and how
 * it is put online are in README.md.
 *
 * Donations and the sign-ins can be switched off as one (DONATIONS in wrangler.jsonc): the sounds pages and the mod view
 * went online first (owner, 2026-12-26).
 *
 * Nothing here logs: an address can hold a write key, and a body holds people's names.
 */
import {
  RELAY_LIMITS,
  RELAY_SERVICES,
  relayRegisterSchema,
  relayWebhookKeySchema,
  type RelayInstall,
  type RelayLink,
  type RelayService,
} from "@showsteward/protocol/relay";
import { readBmac } from "./bmac.js";
import { donationsOn, type Env } from "./env.js";
import type { Arrived, LinkService, SignedService } from "./install.js";
import {
  donationsOff,
  json,
  notFound,
  overHttp,
  readBytes,
  readText,
  text,
  tooMany,
  tooManyToday,
  visitor,
  withHsts,
  wrongMethod,
  wrongReadKey,
} from "./http.js";
import { bmacMarksOf, hashName, hashOf, marksOf, newInstallId, newKey, readBearer, readInstallKey } from "./keys.js";
import { readKofi } from "./kofi.js";
import { MODS_PAGE_PATH, showModViewPage } from "./modview/page-route.js";
import { MODS_API_PATH, modViewRoute } from "./modview/routes.js";
import { publicKeyOf } from "./seal.js";
import { deleteSounds, putSounds, showSounds, SOUNDS_PAGE_PATH } from "./sounds.js";
import { isSignInPath, signInRoute } from "./sign-in.js";
import { readTwitchToken, twitchLogin } from "./twitch.js";

export { DonationAccount } from "./account.js";
export { Install } from "./install.js";
export { ModChannel } from "./modview/channel.js";
export { ModPerson } from "./modview/person.js";
export { TicketKey } from "./modview/ticket-key.js";
export { SoundsPage } from "./sounds.js";

const LINK_PATH = "/k/";
/** With LINK_PATH and the sign-ins, everything donations use. */
const DONATION_PATHS: ReadonlySet<string> = new Set(["/v1/installs", "/v1/links", "/v1/events", "/v1/webhook-key"]);
/** A public key and the JSON around it. */
const LONGEST_REGISTER = 500;
/** A webhook's key and the JSON around it. */
const LONGEST_WEBHOOK_KEY = 1000;
/** Ko-fi's link is as it always was; every other service's ends in its name (decision records 65, 110 and 111). */
const linkFor = (origin: string, install: string, key: string, service: RelayService): string =>
  `${origin}${LINK_PATH}${install}.${key}${service === "kofi" ? "" : `/${service}`}`;

/** Only for somebody Twitch vouches for, whom everything the install stores is counted against (account.ts). */
async function register(request: Request, env: Env, origin: string): Promise<Response> {
  if (!(await env.REGISTER_LIMIT.limit({ key: visitor(request) })).success) return tooMany();
  const asked = await readRegister(request);
  if (!asked) return text(400, "That needs a public key.");
  const token = readTwitchToken(request);
  if (!token) return text(401, "That needs a Twitch sign-in.");
  const who = await twitchLogin(token, env);
  if (who === "not-set-up") return text(503, "This relay can't check Twitch sign-ins yet.");
  if (who === "unreachable") return text(502, "Twitch could not be reached to check the sign-in. Try again later.");
  if (who === "refused") return text(403, "That Twitch sign-in has ended, or was not made by ShowSteward.");

  const install = newInstallId();
  const writeKey = newKey();
  const readKey = newKey();
  const account = env.DONATION_ACCOUNTS.getByName(who.userId);
  const room = await account.add(install, asked.service);
  if (!room) return tooManyToday();
  for (const old of room.over) {
    await env.INSTALLS.getByName(old).replace(who.userId);
    await account.forget(old);
  }
  const { publicKey, service } = asked;
  const made = await env.INSTALLS.getByName(install).register({
    id: install,
    owner: who.userId,
    writeHash: await hashOf(writeKey),
    readHash: await hashOf(readKey),
    publicKey,
    service,
  });
  if (!made) throw new Error("That install already exists.");
  return json(201, { install, readKey, link: linkFor(origin, install, writeKey, asked.service) } satisfies RelayInstall);
}

/** The app's public key and what the install is for, or null when there is no key that works. */
async function readRegister(request: Request): Promise<{ publicKey: string; service: RelayService } | null> {
  const body = await readText(request, LONGEST_REGISTER);
  let sent: unknown;
  try {
    sent = JSON.parse(body ?? "");
  } catch {
    return null;
  }
  const asked = relayRegisterSchema.safeParse(sent).data;
  return asked !== undefined && (await publicKeyOf(asked.publicKey)) !== null ? asked : null;
}

/** PUT /v1/webhook-key: the key Patreon or Fourthwall signs the install's webhook with. */
async function webhookKey(request: Request, env: Env): Promise<Response> {
  if (!(await env.SIGN_IN_LIMIT.limit({ key: `webhook-key ${visitor(request)}` })).success) return tooMany();
  const given = readBearer(request);
  if (!given) return wrongReadKey();
  let sent: unknown = null;
  try {
    sent = JSON.parse((await readText(request, LONGEST_WEBHOOK_KEY)) ?? "null");
  } catch {
    // Not JSON: refused below.
  }
  const asked = relayWebhookKeySchema.safeParse(sent);
  if (!asked.success) return text(400, "That needs the webhook's key.");
  const outcome = await env.INSTALLS.getByName(given.install).setWebhookKey(await hashOf(given.key), asked.data.secret);
  if (outcome === "wrong-key") return wrongReadKey();
  if (outcome === "too-many") return tooManyToday();
  if (outcome === "not-signed") return text(400, "This install is for a service that gives ShowSteward no key.");
  return new Response(null, { status: 204 });
}

async function changeLink(request: Request, env: Env, origin: string): Promise<Response> {
  if (!(await env.SIGN_IN_LIMIT.limit({ key: `link ${visitor(request)}` })).success) return tooMany();
  const given = readBearer(request);
  if (!given) return wrongReadKey();
  const writeKey = newKey();
  const changed = await env.INSTALLS.getByName(given.install).changeLink(await hashOf(given.key), await hashOf(writeKey));
  if (changed === "too-many") return tooManyToday();
  return changed === null
    ? wrongReadKey()
    : json(200, { link: linkFor(origin, given.install, writeKey, changed.service), lastSeq: changed.lastSeq } satisfies RelayLink);
}

async function remove(request: Request, env: Env): Promise<Response> {
  const given = readBearer(request);
  if (!given || !(await env.INSTALLS.getByName(given.install).remove(await hashOf(given.key)))) return wrongReadKey();
  return new Response(null, { status: 204 });
}

/** What the link alone lets in, read and marked; null for what can't be read, or isn't used. */
const readFrom: Readonly<Record<LinkService, (install: string, body: string) => Promise<Arrived | null>>> = {
  kofi: async (install, body) => {
    const message = readKofi(body);
    return message && { message, ...(await marksOf(install, message)) };
  },
  bmac: async (install, body) => {
    const message = readBmac(body);
    return message && { message, ...(await bmacMarksOf(install, message)) };
  },
};

async function receive(request: Request, env: Env, path: string): Promise<Response> {
  const [keys = "", service = null, ...more] = path.slice(LINK_PATH.length).split("/");
  const from = service === null ? "kofi" : RELAY_SERVICES.find((s) => s !== "kofi" && s === service);
  const given = readInstallKey(keys);
  if (!given || more.length > 0 || !from) return notFound();
  const writeHash = await hashOf(given.key);
  // By the whole link, so whoever has an old one cannot use up the new one's share.
  if (!(await env.WEBHOOK_LIMIT.limit({ key: `${visitor(request)} ${given.install}.${hashName(writeHash)}` })).success) return tooMany();
  if (from !== "kofi" && from !== "bmac") return receiveSigned(request, env, given.install, writeHash, from);
  const body = await readText(request, RELAY_LIMITS.maxBodyBytes);
  const arrived = body === null ? null : await readFrom[from](given.install, body);
  // What is wrong with the message is said only to the right key; any other gets "nothing here".
  const outcome = await env.INSTALLS.getByName(given.install).receive(writeHash, given.install, from, arrived);
  if (outcome === "unknown") return notFound();
  if (outcome === "too-many") return tooManyToday();
  // Also when it was turned away: nobody can find out the right token by trying.
  if (outcome === "taken") return text(200, "Thank you.");
  // Buy Me a Coffee would try it again, and after enough of those stop sending to the link at all.
  if (from === "bmac") return text(200, "Thank you.");
  return body === null ? text(413, "That message is too large.") : text(400, "That is not a message from Ko-fi.");
}

/** Patreon's, Fourthwall's or Throne's webhook (decision records 65 and 110). What is wrong is said only to the right link. */
async function receiveSigned(request: Request, env: Env, install: string, writeHash: ArrayBuffer, service: SignedService): Promise<Response> {
  const body = await readBytes(request, RELAY_LIMITS.maxBodyBytes);
  const header = (name: string): string | null => request.headers.get(name);
  const outcome = await env.INSTALLS.getByName(install).receiveSigned(writeHash, install, service, body, {
    patreon: header("x-patreon-signature"),
    patreonEvent: header("x-patreon-event"),
    fourthwall: [header("x-fourthwall-hmac-apps-sha256"), header("x-fourthwall-hmac-sha256")],
    throne: { timestamp: header("x-signature-timestamp"), signature: header("x-signature-ed25519") },
  });
  switch (outcome) {
    case "unknown":
      return notFound();
    case "too-many":
      return tooManyToday();
    case "taken":
    case "dropped":
      return text(200, "Thank you.");
    case "unsigned":
      return text(401, "That message is not signed by the service.");
    case "unreadable":
      return body === null ? text(413, "That message is too large.") : text(400, "That is not a message ShowSteward can read.");
  }
}

async function route(request: Request, env: Env): Promise<Response> {
  if (!(await env.ADDRESS_LIMIT.limit({ key: visitor(request) })).success) return tooMany();
  const url = new URL(request.url);
  const { method } = request;
  // Before any object is woken: with donations off, nobody can make an install or have anything stored for one.
  if (!donationsOn(env) && (url.pathname.startsWith(LINK_PATH) || isSignInPath(url.pathname) || DONATION_PATHS.has(url.pathname))) return donationsOff();
  if (url.pathname.startsWith(LINK_PATH)) return method === "POST" ? receive(request, env, url.pathname) : wrongMethod("POST");
  if (url.pathname.startsWith(SOUNDS_PAGE_PATH)) return method === "GET" ? showSounds(request, env, url.pathname) : wrongMethod("GET");
  if (url.pathname.startsWith(MODS_API_PATH)) return modViewRoute(request, env, url);
  if (url.pathname === MODS_PAGE_PATH || url.pathname.startsWith(`${MODS_PAGE_PATH}/`))
    return method === "GET" ? showModViewPage(env, url) : wrongMethod("GET");
  if (isSignInPath(url.pathname)) return signInRoute(request, url, env);
  switch (url.pathname) {
    case "/":
      return text(200, "This is ShowSteward's relay. The ShowSteward app uses it. There is nothing to see here.");
    case "/v1/installs":
      if (method === "POST") return register(request, env, url.origin);
      return method === "DELETE" ? remove(request, env) : wrongMethod("POST, DELETE");
    case "/v1/links":
      return method === "POST" ? changeLink(request, env, url.origin) : wrongMethod("POST");
    case "/v1/sounds":
      if (method === "PUT") return putSounds(request, env);
      return method === "DELETE" ? deleteSounds(request, env) : wrongMethod("PUT, DELETE");
    case "/v1/webhook-key":
      return method === "PUT" ? webhookKey(request, env) : wrongMethod("PUT");
    case "/v1/events": {
      if (method !== "GET") return wrongMethod("GET");
      const given = readBearer(request);
      return given ? env.INSTALLS.getByName(given.install).fetch(request) : wrongReadKey();
    }
    default:
      return notFound();
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    try {
      return withHsts(overHttp(request) ?? (await route(request, env)));
    } catch {
      // Storage said no, most likely Cloudflare's daily free limit. The app tries again, and Ko-fi does once.
      return withHsts(text(503, "The relay cannot do that just now. Try again later.", { "retry-after": "60" }));
    }
  },
} satisfies ExportedHandler<Env>;
