/**
 * The mod view's addresses under /v1/mods/ (decision record 64; the list is at the top of
 * packages/protocol/src/modview.ts). The Worker reads and checks each request, then hands it to the channel's object
 * (ModChannel, channel.ts) or the mod's (ModPerson, person.ts).
 *
 * Three kinds of key and a ticket, none kept, only the hashes of the second and third:
 * - "Twitch": `Authorization: Twitch <access token>`, asked of Twitch (validate) and forgotten.
 * - "Channel key": `Authorization: Bearer <channel>.<key>`, given to the streamer's ShowSteward by a claim.
 * - "Session key": `Authorization: Bearer <userId>.<key>`, given to a mod's page by a sign-in.
 * - "Ticket": `Authorization: Ticket <ticket>`, given to a ShowSteward to list its own account's channels with (D-53),
 *   and good for nothing else. Nothing is stored for it (ticket.ts).
 */
import {
  MODVIEW_CLOSE,
  MODVIEW_LIMITS,
  MODVIEW_SOCKET,
  modLoginSchema,
  mvHeldPutSchema,
  mvLinkPutSchema,
  mvSignInSchema,
  readModLiveProtocols,
  sortModChannels,
  mvAccountTicketSchema,
  type MvChannel,
  type MvChannels,
  type MvLinkAnswer,
  type MvLinkPut,
  type MvSession,
  type MvSignIn,
} from "@showsteward/protocol/modview";
import { publicKeyOf } from "@showsteward/protocol/modview-crypto";
import type { Env } from "../env.js";
import { json, notFound, readText, text, tooMany, tooManyToday, visitor, wrongMethod, wrongReadKey } from "../http.js";
import { base64Url, hashOf, newKey } from "../keys.js";
import { readTwitchToken, twitchLogin } from "../twitch.js";
import { closedSocket, FRAME_LETTERS, openingRequest, readChannelKey } from "./channel.js";
import { checkIdToken } from "./id-token.js";
import type { SessionFound } from "./person.js";
import { makeTicket, readTicket } from "./ticket.js";
import { ticketKey } from "./ticket-key.js";

export const MODS_API_PATH = "/v1/mods/";
/** 500 chosen mods of about 120 letters each. */
const LONGEST_LINK = 128 * 1024;
/** An ID token is about 1,000 letters. */
const LONGEST_SIGN_IN = 6 * 1024;
const LONGEST_HELD = 2 * FRAME_LETTERS + 300;

const done = (): Response => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

function jsonBody(body: string): unknown {
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return undefined;
  }
}

/** `?channel=`, as Twitch keeps a login; null when it can't be one. */
function channelOf(url: URL): string | null {
  return modLoginSchema.safeParse(url.searchParams.get("channel") ?? "").data ?? null;
}

/** `Authorization: Bearer <userId>.<key>`, and the session it opens; null for anything else. */
async function sessionOf(request: Request, env: Env): Promise<SessionFound | null> {
  const header = request.headers.get("authorization") ?? "";
  if (!/^bearer /i.test(header)) return null;
  const match = /^([0-9]{1,20})\.([A-Za-z0-9_-]{43})$/.exec(header.slice(7).trim());
  if (!match) return null;
  return env.MOD_PEOPLE.getByName(match[1]!).check(await hashOf(match[2]!));
}

/** `Authorization: Ticket <ticket>`: whose it is, if the relay signed it and it hasn't ended. */
async function ticketOf(request: Request, env: Env): Promise<string | null> {
  const header = request.headers.get("authorization") ?? "";
  if (!/^ticket /i.test(header)) return null;
  // Its shape first: what can't be one needs no key.
  const ticket = mvAccountTicketSchema.shape.ticket.safeParse(header.slice(7).trim()).data;
  return ticket === undefined ? null : readTicket(await ticketKey(env), ticket, Date.now());
}

/**
 * Who Twitch says a ShowSteward's token is for, or the answer to give: as for the list page of sounds, 401 is only ever
 * a wrong channel key, and a Twitch sign-in that won't do is 403. Each asks Twitch, so it counts as a sign-in.
 */
async function vouched(request: Request, env: Env, token: string): Promise<{ login: string; userId: string } | Response> {
  if (!(await env.SIGN_IN_LIMIT.limit({ key: visitor(request) })).success) return tooMany();
  const checked = await twitchLogin(token, env);
  if (checked === "not-set-up") return text(503, "The mod view can't be used on this relay yet.");
  if (checked === "unreachable") return text(502, "Twitch could not be reached to check the sign-in. Try again later.");
  if (checked === "refused") return text(403, "That Twitch sign-in has ended, or was not made by ShowSteward.");
  return checked;
}

// ---------------------------------------------------------------- the streamer's ShowSteward

async function putLink(request: Request, env: Env): Promise<Response> {
  const body = await readText(request, LONGEST_LINK);
  if (body === null) return text(413, "That list is too large.");
  const put = mvLinkPutSchema.safeParse(jsonBody(body)).data;
  if (!put || !(await publicKeyOf(put.publicKey))) return text(400, "That is not a mod view link.");
  const channel = env.MOD_CHANNELS.getByName(put.channel);

  const owner = readChannelKey(request);
  if (owner) {
    const notYet = owner.channel === put.channel ? await channel.update(await hashOf(owner.key), put) : null;
    return notYet ? json(200, { notYet } satisfies MvLinkAnswer) : wrongReadKey();
  }

  const token = readTwitchToken(request);
  if (!token) return wrongReadKey();
  const who = await vouched(request, env, token);
  if (who instanceof Response) return who;
  if (who.login !== put.channel) return text(403, "That Twitch sign-in is for another channel.");
  const key = newKey();
  const notYet = await channel.claim({ channel: put.channel, channelId: who.userId, keyHash: await hashOf(key), put: put satisfies MvLinkPut });
  return notYet ? json(201, { key, notYet } satisfies MvLinkAnswer) : tooManyToday();
}

async function deleteLink(request: Request, env: Env): Promise<Response> {
  const owner = readChannelKey(request);
  if (owner) return (await env.MOD_CHANNELS.getByName(owner.channel).off(await hashOf(owner.key))) ? done() : wrongReadKey();
  const token = readTwitchToken(request);
  if (!token) return wrongReadKey();
  const who = await vouched(request, env, token);
  if (who instanceof Response) return who;
  // Twitch says whose it is: only that channel's mod view goes.
  if (modLoginSchema.safeParse(who.login).success) await env.MOD_CHANNELS.getByName(who.login).off(null);
  return done();
}

async function appSocket(request: Request, env: Env): Promise<Response> {
  const owner = readChannelKey(request);
  return owner ? env.MOD_CHANNELS.getByName(owner.channel).fetch(request) : wrongReadKey();
}

// ---------------------------------------------------------------- mods

/**
 * One page of this mod's channels as each says now (from `after`, by login); a channel that no longer chooses them is
 * dropped from their list. Each channel is a call to its object, and the Cloudflare free plan allows 50 a request, so
 * a page holds MODVIEW_LIMITS.channelsPage: with Twitch's check, the mod's object and the drops, 43 calls at most.
 */
async function channelsOf(env: Env, userId: string, after: string | null, counts: boolean): Promise<(MvChannels & { next: string | null }) | null> {
  const person = env.MOD_PEOPLE.getByName(userId);
  const page = await person.channels(after, counts);
  if (!page) return null;
  const { logins, next } = page;
  const found = await Promise.all(logins.map((login) => env.MOD_CHANNELS.getByName(login).summaryFor(userId)));
  const channels: MvChannel[] = [];
  const gone: string[] = [];
  for (const [index, summary] of found.entries()) {
    if (summary) channels.push(summary);
    else gone.push(logins[index]!);
  }
  if (gone.length > 0) await person.unchosenBy(gone);
  return { channels: sortModChannels(channels), next };
}

async function signIn(request: Request, env: Env): Promise<Response> {
  if (!(await env.SIGN_IN_LIMIT.limit({ key: visitor(request) })).success) return tooMany();
  const body = await readText(request, LONGEST_SIGN_IN);
  if (body === null) return text(413, "That is too large.");
  const given: MvSignIn | undefined = mvSignInSchema.safeParse(jsonBody(body)).data;
  if (!given || !(await publicKeyOf(given.device.publicKey))) return text(400, "That is not a sign-in.");

  const token = readTwitchToken(request);
  let who: { userId: string; login: string | null; name: string | null };
  let once: { hash: string; until: number } | null = null;
  if (token) {
    // A ShowSteward window (MV-18): its own Twitch sign-in, never an ID token, and only as a ShowSteward device.
    if (given.idToken !== undefined || given.device.kind !== "showsteward") return text(400, "That is not a sign-in.");
    const checked = await twitchLogin(token, env);
    if (checked === "not-set-up") return text(503, "The mod view can't be used on this relay yet.");
    if (checked === "unreachable") return text(502, "Twitch could not be reached to check the sign-in. Try again later.");
    if (checked === "refused") return text(401, "That Twitch sign-in has ended, or was not made by ShowSteward.", { "www-authenticate": "Twitch" });
    who = { userId: checked.userId, login: checked.login, name: null };
  } else {
    if (given.idToken === undefined || given.nonce === undefined || given.device.kind === "showsteward") return text(400, "That is not a sign-in.");
    const checked = await checkIdToken(given.idToken, given.nonce, env);
    if (checked === "not-set-up") return text(503, "The mod view can't be used on this relay yet.");
    if (checked === "unreachable") return text(502, "Twitch could not be reached to check the sign-in. Try again later.");
    if (checked === "refused") return text(401, "That Twitch sign-in could not be checked. Sign in with Twitch again.", { "www-authenticate": "Twitch" });
    who = { userId: checked.userId, login: null, name: checked.name };
    // An ID token works once: a copy of it, sent again before it ends, is refused.
    once = { hash: base64Url(new Uint8Array(await hashOf(`${checked.userId} ${given.nonce}`))), until: checked.expiresAt + 60_000 };
  }

  const key = newKey();
  const made = await env.MOD_PEOPLE.getByName(who.userId).signIn({ ...who, keyHash: await hashOf(key), device: given.device, once });
  if (made === "replayed") return text(401, "That Twitch sign-in was used already. Sign in with Twitch again.", { "www-authenticate": "Twitch" });
  if (made === "too-many") return tooManyToday();
  const first = await channelsOf(env, who.userId, null, false);
  const session: MvSession = {
    session: `${who.userId}.${key}`,
    user: made.user,
    expiresAt: made.expiresAt,
    channels: first?.channels ?? [],
    channelsNext: first?.next ?? null,
  };
  return json(201, session);
}

async function signOut(request: Request, env: Env): Promise<Response> {
  const header = request.headers.get("authorization") ?? "";
  const match = /^bearer ([0-9]{1,20})\.([A-Za-z0-9_-]{43})$/i.exec(header.trim());
  if (!match) return wrongReadKey();
  return (await env.MOD_PEOPLE.getByName(match[1]!).signOut(await hashOf(match[2]!))) ? done() : wrongReadKey();
}

/**
 * A ticket a ShowSteward lists its own account's channels with (D-53). Its Twitch sign-in is asked for here only: the
 * list at start and each hour goes by the ticket, which can do nothing else if it gets out. Nothing is stored for it.
 */
async function giveTicket(request: Request, env: Env): Promise<Response> {
  const token = readTwitchToken(request);
  if (!token) return wrongReadKey();
  const who = await vouched(request, env, token);
  return who instanceof Response ? who : json(201, await makeTicket(await ticketKey(env), who, Date.now()));
}

/** The channels that chose a mod: with a session key, or with the ticket of their own ShowSteward (D-53, owner 2026-12-22). */
async function channels(request: Request, env: Env, url: URL): Promise<Response> {
  // `?after=`: the next page, from where the last ended (MODVIEW_LIMITS.channelsPage).
  const given = url.searchParams.get("after");
  const after = given === null ? null : (modLoginSchema.safeParse(given).data ?? undefined);
  if (after === undefined) return text(400, "That isn't a channel to carry on from.");
  const userId = (await ticketOf(request, env)) ?? (await sessionOf(request, env))?.userId ?? null;
  if (userId === null) return wrongReadKey();
  const list = await channelsOf(env, userId, after, true);
  return list ? json(200, list) : tooManyToday();
}

async function copy(request: Request, env: Env, url: URL): Promise<Response> {
  const session = await sessionOf(request, env);
  if (!session) return wrongReadKey();
  const channel = channelOf(url);
  if (!channel) return text(400, "That needs a channel.");
  const found = await env.MOD_CHANNELS.getByName(channel).copyFor(session.userId, session.publicKey);
  return found ? json(200, found) : notFound();
}

async function held(request: Request, env: Env, url: URL, id: string | null): Promise<Response> {
  const session = await sessionOf(request, env);
  if (!session) return wrongReadKey();
  const channelName = channelOf(url);
  if (!channelName) return text(400, "That needs a channel.");
  const channel = env.MOD_CHANNELS.getByName(channelName);
  const { method } = request;
  if (id !== null) {
    if (method !== "DELETE") return wrongMethod("DELETE");
    return (await channel.heldWithdraw(session.userId, id)) ? done() : notFound();
  }
  if (method === "GET") {
    const list = await channel.heldList(session.userId);
    return list ? json(200, list) : notFound();
  }
  if (method !== "POST") return wrongMethod("GET, POST");
  const body = await readText(request, LONGEST_HELD);
  if (body === null) return text(413, "That change is too large.");
  const item = mvHeldPutSchema.safeParse(jsonBody(body)).data;
  if (!item) return text(400, "That is not a held change.");
  if (item.sealed.length > FRAME_LETTERS || item.mine.length > FRAME_LETTERS) return text(413, "That change is too large.");
  const outcome = await channel.heldPut(session.userId, item);
  if (outcome === "not-given") return notFound();
  if (outcome === "too-many") return tooManyToday();
  if (outcome === "full") return text(409, `There are ${MODVIEW_LIMITS.heldPerMod} changes waiting already. Withdraw one first.`);
  if (outcome === "taken") return text(409, "That change is somebody else's.");
  return new Response(null, { status: 201, headers: { "cache-control": "no-store" } });
}

/**
 * A mod's page. The session is checked first, and the channel is asked nothing for a wrong one: the answer is the same
 * whether the channel has the mod view or has never been heard of, and takes as long. The connection opens only to
 * close with the reason, as a browser tells a page nothing about one that didn't open.
 */
async function live(request: Request, env: Env, url: URL): Promise<Response> {
  const channel = channelOf(url);
  if (!channel) return text(400, "That needs a channel.");
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return text(426, "This address is for the mod view's page.", { upgrade: "websocket" });
  const given = readModLiveProtocols(request.headers.get("sec-websocket-protocol"));
  if (!given) return text(400, `That needs the ${MODVIEW_SOCKET} protocol.`);
  const [userId = "", key = ""] = given.session.split(".");
  const session = await env.MOD_PEOPLE.getByName(userId).check(await hashOf(key));
  // A session key with another device's key is somebody else's key: refused as a wrong key.
  if (!session || session.publicKey !== given.publicKey) return closedSocket(MODVIEW_CLOSE.wrongKey);
  return env.MOD_CHANNELS.getByName(channel).fetch(openingRequest(session));
}

/** Everything under /v1/mods/. Rate limited by address before it gets here (index.ts). */
export async function modViewRoute(request: Request, env: Env, url: URL): Promise<Response> {
  const { method } = request;
  const heldId = /^\/v1\/mods\/held\/([0-9a-f-]{36})$/.exec(url.pathname)?.[1] ?? null;
  if (heldId !== null) return held(request, env, url, heldId);
  switch (url.pathname) {
    case "/v1/mods/link":
      if (method === "PUT") return putLink(request, env);
      return method === "DELETE" ? deleteLink(request, env) : wrongMethod("PUT, DELETE");
    case "/v1/mods/app":
      return method === "GET" ? appSocket(request, env) : wrongMethod("GET");
    case "/v1/mods/sessions":
      if (method === "POST") return signIn(request, env);
      return method === "DELETE" ? signOut(request, env) : wrongMethod("POST, DELETE");
    case "/v1/mods/tickets":
      return method === "POST" ? giveTicket(request, env) : wrongMethod("POST");
    case "/v1/mods/channels":
      return method === "GET" ? channels(request, env, url) : wrongMethod("GET");
    case "/v1/mods/live":
      return method === "GET" ? live(request, env, url) : wrongMethod("GET");
    case "/v1/mods/copy":
      return method === "GET" ? copy(request, env, url) : wrongMethod("GET");
    case "/v1/mods/held":
      return held(request, env, url, null);
    default:
      return notFound();
  }
}
