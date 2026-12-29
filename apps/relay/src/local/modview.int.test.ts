import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  MODVIEW_CLOSE,
  MODVIEW_LIMITS,
  MODVIEW_SEAL,
  MODVIEW_TWITCH_SCOPES,
  modLiveProtocols,
  mvAccountTicketSchema,
  mvChannelsSchema,
  mvHeldListSchema,
  mvLinkAnswerSchema,
  mvRelayToAppSchema,
  mvRelayToPageSchema,
  mvSessionSchema,
  type ModLevel,
  type MvRelayToApp,
  type MvRelayToPage,
  type MvSession,
} from "@showsteward/protocol/modview";
import {
  liveKeys,
  newKeyPair,
  newNonce,
  openFrame,
  openSealed,
  openSealedFrom,
  sealFor,
  sealFrame,
  sealFrom,
  type ModKeyPair,
} from "@showsteward/protocol/modview-crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { startLocalRelay, startTwitchStandIn, type LocalRelay, type TwitchStandIn } from "./index.js";

/**
 * The mod view (decision record 64) on the real Worker, in Cloudflare's own runtime, with the Twitch stand-in
 * (twitch-stand-in.ts) for sign-ins and ID tokens, and the real seals of modview-crypto.ts on both ends.
 */
interface Client {
  on(event: "message", listener: (data: Buffer) => void): void;
  on(event: "close", listener: (code: number, reason: Buffer) => void): void;
  on(event: "open" | "error", listener: (error?: Error) => void): void;
  on(event: "unexpected-response", listener: (request: unknown, response: { statusCode: number }) => void): void;
  send(text: string): void;
  close(): void;
  terminate(): void;
}
const here = path.dirname(fileURLToPath(import.meta.url));
const { WebSocket } = createRequire(path.resolve(here, "../../../../packages/core/package.json"))("ws") as {
  WebSocket: new (url: string, protocols: string[], options: object) => Client;
};

/** The relay's clock is held here, in the middle of a minute and of a day (UTC): its limits count by both. Only `pass` moves it. */
const NOON = Date.UTC(2026, 11, 29, 12, 0, 30);
const CLIENT = "showstewardclientid0000000000";
const STREAMER = { id: "1001", login: "comedymonkey", name: "ComedyMonkey" };
const OTHER_STREAMER = { id: "1002", login: "mossy_streams", name: "Mossy_Streams" };
/** For the tests of the relay's limits and of keys running out, which move its clock. */
const BUSY_STREAMER = { id: "1003", login: "busybee", name: "BusyBee" };
const FINCH = { id: "2005", login: "goldfinch", name: "GoldFinch" };
/** Only ever asks which channels chose them, from their own ShowSteward. */
const HERON = { id: "2007", login: "greyheron", name: "GreyHeron" };
/** Never signs in. */
const NEVER = { id: "2006", login: "neverhere", name: "NeverHere" };
const OWL = { id: "2001", login: "mossyowl", name: "MossyOwl" };
const JAY = { id: "2002", login: "nightjar", name: "NightJar" };
const STRANGER = { id: "2003", login: "passerby", name: "Passerby" };
const WREN = { id: "2004", login: "wren", name: "Wren" };
const BROADCASTER_SCOPES = ["moderation:read", "user:read:moderated_channels"];

let twitch: TwitchStandIn;
let relay: LocalRelay;
const cleanups: (() => void | Promise<void>)[] = [];

beforeAll(async () => {
  twitch = await startTwitchStandIn({
    clientId: CLIENT,
    clock: () => NOON,
    users: [STREAMER, OTHER_STREAMER, BUSY_STREAMER, OWL, JAY, STRANGER, WREN, FINCH, HERON, NEVER],
  });
  relay = await startLocalRelay({ twitch: { url: twitch.url, clientId: CLIENT }, now: NOON });
  twitch.setRedirectUris([`${relay.url}/mods/`]);
});
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
afterAll(async () => {
  await relay.stop();
  await twitch.stop();
});

const until = (what: string, ready: () => boolean | Promise<boolean>): Promise<void> =>
  vi.waitFor(
    async () => {
      if (!(await ready())) throw new Error(`Waited too long for: ${what}`);
    },
    { timeout: 10_000, interval: 25 },
  );
const DAY_MS = 24 * 60 * 60_000;
/** Until just after the next midnight (UTC), when the relay's day starts. */
const toNextDay = (): number => DAY_MS - (NOON % DAY_MS) + 1000;
let visitors = 0;
/** Each from its own address, so only a test about the limits meets them. */
const anybody = (): string => `198.51.${++visitors >> 8}.${visitors & 255}`;
const sha256Hex = (text: string): string => createHash("sha256").update(text).digest("hex");

// ---------------------------------------------------------------- the streamer's ShowSteward

type Chosen = { userId: string; login: string; name: string; level: ModLevel };
const chosen = (...mods: { id: string; login: string; name: string }[]): Chosen[] =>
  mods.map((mod) => ({ userId: mod.id, login: mod.login, name: mod.name, level: "helper" }));

interface Streamer {
  channel: string;
  key: string;
  pair: ModKeyPair;
}

const link = (body: unknown, authorization: string): Promise<Response> =>
  fetch(`${relay.url}/v1/mods/link`, {
    method: "PUT",
    headers: { "cf-connecting-ip": anybody(), "content-type": "application/json", authorization },
    body: JSON.stringify(body),
  });
const linkBody = (who: typeof STREAMER, pair: ModKeyPair, mods: Chosen[]) => ({ channel: who.login, name: who.name, publicKey: pair.publicKey, chosen: mods });

async function claim(who: typeof STREAMER, mods: Chosen[], pair?: ModKeyPair): Promise<Streamer> {
  const keys = pair ?? (await newKeyPair(true));
  const answer = await link(linkBody(who, keys, mods), `Twitch ${twitch.token(who.id, BROADCASTER_SCOPES)}`);
  expect(answer.status).toBe(201);
  const { key, notYet } = mvLinkAnswerSchema.parse(await answer.json());
  expect(notYet).toEqual([]);
  return { channel: who.login, key: key!, pair: keys };
}
/** Sends the whole list again with the channel's key. Answers who there was no room for today. */
const choose = async (
  streamer: Streamer,
  who: typeof STREAMER,
  mods: Chosen[],
  dropped?: { userId: string; why: "taken-away" | "not-a-mod" }[],
): Promise<string[]> => {
  const body = { ...linkBody(who, streamer.pair, mods), ...(dropped && { dropped }) };
  const answer = await link(body, `Bearer ${streamer.channel}.${streamer.key}`);
  expect(answer.status).toBe(200);
  return mvLinkAnswerSchema.parse(await answer.json()).notYet;
};
const switchOff = (streamer: Streamer): Promise<Response> =>
  fetch(`${relay.url}/v1/mods/link`, {
    method: "DELETE",
    headers: { "cf-connecting-ip": anybody(), authorization: `Bearer ${streamer.channel}.${streamer.key}` },
  });

interface Line<T> {
  socket: Client;
  messages: T[];
  ended: { code: number | null; reason: string; refused: number | null };
}
function open<T>(address: string, headers: Record<string, string>, read: (said: unknown) => T, protocols: string[] = []): Line<T> {
  const socket = new WebSocket(address, protocols, { headers: { "cf-connecting-ip": anybody(), ...headers }, closeTimeout: 500 });
  const line: Line<T> = { socket, messages: [], ended: { code: null, reason: "", refused: null } };
  socket.on("message", (data) => {
    const said = data.toString("utf8");
    if (said !== "pong") line.messages.push(read(JSON.parse(said)));
  });
  socket.on("close", (code, reason) => {
    line.ended.code = code;
    line.ended.reason = reason.toString("utf8");
  });
  socket.on("unexpected-response", (_request, response) => (line.ended.refused = response.statusCode));
  socket.on("error", () => undefined);
  cleanups.push(() => socket.terminate());
  return line;
}

async function connectApp(streamer: Streamer, key = streamer.key): Promise<Line<MvRelayToApp>> {
  const app = open(`${relay.url.replace("http", "ws")}/v1/mods/app`, { authorization: `Bearer ${streamer.channel}.${key}` }, (said) =>
    mvRelayToAppSchema.parse(said),
  );
  await until("the app's hello, or a refusal", () => app.messages.length > 0 || app.ended.refused !== null || app.ended.code !== null);
  return app;
}
const ofType = <K extends MvRelayToApp["type"]>(app: Line<MvRelayToApp>, type: K) =>
  app.messages.filter((message): message is Extract<MvRelayToApp, { type: K }> => message.type === type);

// ---------------------------------------------------------------- mods

interface Mod {
  user: typeof OWL;
  device: ModKeyPair;
  session: MvSession;
}

/** Twitch's implicit OpenID sign-in, as the page does it: the stand-in sends the browser back with the tokens in the fragment. */
async function twitchSignIn(userId: string, nonce: string): Promise<URLSearchParams> {
  twitch.signInAs(userId);
  const to = new URL("/oauth2/authorize", twitch.url);
  to.search = new URLSearchParams({
    client_id: CLIENT,
    redirect_uri: `${relay.url}/mods/`,
    response_type: "token id_token",
    scope: MODVIEW_TWITCH_SCOPES.join(" "),
    nonce,
    state: "state-1",
    claims: JSON.stringify({ id_token: { preferred_username: null } }),
  }).toString();
  const answer = await fetch(to, { redirect: "manual" });
  expect(answer.status).toBe(302);
  const back = new URL(answer.headers.get("location") ?? "");
  expect(`${back.origin}${back.pathname}`).toBe(`${relay.url}/mods/`);
  return new URLSearchParams(back.hash.slice(1));
}

const sessions = (body: unknown, headers: Record<string, string> = {}): Promise<Response> =>
  fetch(`${relay.url}/v1/mods/sessions`, {
    method: "POST",
    headers: { "cf-connecting-ip": anybody(), "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

async function signIn(user: typeof OWL): Promise<Mod> {
  const keys = await newKeyPair(true);
  const nonce = randomBytes(18).toString("base64url");
  const fragment = await twitchSignIn(user.id, nonce);
  expect(fragment.get("state")).toBe("state-1");
  const answer = await sessions({
    idToken: fragment.get("id_token"),
    nonce,
    device: { publicKey: keys.publicKey, kind: "phone" },
  });
  expect(answer.status).toBe(201);
  return { user, device: keys, session: mvSessionSchema.parse(await answer.json()) };
}
const sessionKey = (mod: Mod): { authorization: string } => ({ authorization: `Bearer ${mod.session.session}` });
const get = (address: string, headers: Record<string, string>): Promise<Response> =>
  fetch(`${relay.url}${address}`, { headers: { "cf-connecting-ip": anybody(), ...headers } });
/** The channels that chose this person, as their own object has them. */
const chosenIn = async (user: typeof OWL): Promise<string[]> => ((await relay.modPersonLook(user.id)).kept.channels as string[] | undefined) ?? [];
const channelsOf = async (mod: Mod) => mvChannelsSchema.parse(await (await get("/v1/mods/channels", sessionKey(mod))).json()).channels;

async function connectPage(mod: Mod, channel: string, options: { publicKey?: string; session?: string } = {}): Promise<Line<MvRelayToPage>> {
  const page = open(
    `${relay.url.replace("http", "ws")}/v1/mods/live?channel=${channel}`,
    {},
    (said) => mvRelayToPageSchema.parse(said),
    modLiveProtocols(options.session ?? mod.session.session, options.publicKey ?? mod.device.publicKey),
  );
  await until("the page's hello, or a close", () => page.messages.length > 0 || page.ended.refused !== null || page.ended.code !== null);
  return page;
}
const pageMessages = <K extends MvRelayToPage["type"]>(page: Line<MvRelayToPage>, type: K) =>
  page.messages.filter((message): message is Extract<MvRelayToPage, { type: K }> => message.type === type);

/** The page and the streamer's ShowSteward start with each other: a nonce from each. Answers the session's id and both ends' keys. */
async function start(streamer: Streamer, app: Line<MvRelayToApp>, mod: Mod, page: Line<MvRelayToPage>) {
  const nonces = { page: newNonce(), app: newNonce() };
  page.socket.send(JSON.stringify({ type: "join", nonce: nonces.page }));
  const joins = () => ofType(app, "join").filter((message) => message.nonce === nonces.page);
  await until("the join", () => joins().length > 0);
  const join = joins()[0]!;
  app.socket.send(JSON.stringify({ type: "ready", session: join.session, nonce: nonces.app, to: nonces.page }));
  await until("ShowSteward's own nonce", () => pageMessages(page, "ready").some((message) => message.to === nonces.page && message.nonce === nonces.app));
  return {
    join,
    nonces,
    page: (await liveKeys(mod.device.privateKey, streamer.pair.publicKey, nonces, streamer.channel, mod.user.id, "mod"))!,
    app: (await liveKeys(streamer.pair.privateKey, mod.device.publicKey, nonces, streamer.channel, mod.user.id, "app"))!,
  };
}

describe("the mod view: claiming a channel", () => {
  it("is claimed only with that channel's own Twitch sign-in made by ShowSteward, and a newer claim replaces the key", async () => {
    const pair = await newKeyPair(true);
    const body = linkBody(STREAMER, pair, chosen(OWL));
    // Another channel's token, another app's token, a token Twitch doesn't know, no sign-in at all.
    expect((await link(body, `Twitch ${twitch.token(OTHER_STREAMER.id, [])}`)).status).toBe(403);
    expect((await link(body, `Twitch ${twitch.token(STREAMER.id, [], "anotherappsclientid0000000000")}`)).status).toBe(403);
    expect((await link(body, "Twitch notatokentwitchknows")).status).toBe(403);
    expect((await link(body, "")).status).toBe(401);
    // The streamer's own sign-in on somebody's mod page: the same client ID, and not enough.
    expect((await link(body, `Twitch ${twitch.token(STREAMER.id, MODVIEW_TWITCH_SCOPES)}`)).status).toBe(403);
    // Not a link: refused before any key is looked at.
    expect((await link({ ...body, extra: 1 }, `Twitch ${twitch.token(STREAMER.id, [])}`)).status).toBe(400);
    expect((await link({ ...body, publicKey: "A".repeat(87) }, `Twitch ${twitch.token(STREAMER.id, [])}`)).status).toBe(400);

    const first = await claim(STREAMER, chosen(OWL), pair);
    const app = await connectApp(first);
    expect(app.messages[0]).toMatchObject({ type: "hello", held: 0 });
    const second = await claim(STREAMER, chosen(OWL), pair);
    expect(second.key).not.toBe(first.key);
    // The copy connected with the old key is closed, and the old key opens nothing.
    await until("the old app to be closed", () => app.ended.code === MODVIEW_CLOSE.replaced);
    expect((await link(body, `Bearer ${STREAMER.login}.${first.key}`)).status).toBe(401);
    expect((await connectApp(first)).ended.refused).toBe(401);
    expect((await link(body, `Bearer ${STREAMER.login}.${second.key}`)).status).toBe(200);
    // A channel key works only for its own channel.
    expect((await link(linkBody(OTHER_STREAMER, pair, []), `Bearer ${STREAMER.login}.${second.key}`)).status).toBe(401);

    // Only a hash of the key is kept, and nothing of the Twitch token.
    const look = await relay.modChannelLook(STREAMER.login);
    const kept = look.kept.link as { keyHash: string; channelId: string; publicKey: string };
    expect(kept.keyHash).toBe(sha256Hex(second.key));
    expect(kept.channelId).toBe(STREAMER.id);
    expect(JSON.stringify(look)).not.toContain(second.key);
    expect(await switchOff(second)).toHaveProperty("status", 204);
  });

  it("taking the mod view off deletes everything, closes every page, and the mod's list forgets the channel", async () => {
    const streamer = await claim(STREAMER, chosen(OWL));
    const owl = await signIn(OWL);
    await until("the mod's list to have the channel", async () => (await channelsOf(owl)).length === 1);
    const app = await connectApp(streamer);
    const page = await connectPage(owl, STREAMER.login);
    expect(page.messages[0]).toMatchObject({ type: "hello", appOn: true });
    const id = randomUUID();
    expect((await postHeld(owl, STREAMER.login, id)).status).toBe(201);

    expect((await switchOff(streamer)).status).toBe(204);
    await until("the page and the app to close", () => page.ended.code !== null && app.ended.code !== null);
    expect(page.ended.code).toBe(MODVIEW_CLOSE.takenAway);
    await until("nothing of the channel to be left", async () => {
      const look = await relay.modChannelLook(STREAMER.login);
      return look.kept.link === undefined && Object.values(look.tables).every((rows) => rows.length === 0);
    });
    // The day's counts stay until midnight, or off and on again would start them afresh. The channel's name goes with them.
    const left = await relay.modChannelLook(STREAMER.login);
    expect(Object.keys(left.kept).sort()).toEqual(["channel", "today"]);
    expect(left.alarm).not.toBeNull();
    await until("the mod's object to forget the channel", async () => (await chosenIn(OWL)).length === 0);
    expect(await channelsOf(owl)).toEqual([]);
    // Now it is off: anybody, the mod who was chosen included, is turned away as not given.
    expect((await connectPage(owl, STREAMER.login)).ended.code).toBe(MODVIEW_CLOSE.notGiven);
    expect((await connectApp(streamer)).ended.refused).toBe(401);
    expect((await get(`/v1/mods/held?channel=${STREAMER.login}`, sessionKey(owl))).status).toBe(404);
  });
});

async function postHeld(mod: Mod, channel: string, id: string, streamer?: ModKeyPair): Promise<Response> {
  const forChannel = streamer?.publicKey ?? (await newKeyPair(false)).publicKey;
  const sealed = await sealFrom(mod.device, forChannel, MODVIEW_SEAL.held + channel, {
    id,
    userId: mod.user.id,
    at: NOON,
    action: { type: "wheels.setOn", wheelId: "w1", on: true },
    copyAt: 1,
  });
  const mine = await sealFor(mod.device.publicKey, `${MODVIEW_SEAL.mine}${channel} ${mod.user.id}`, { words: "Wheels: switch on Punishments", at: NOON });
  return fetch(`${relay.url}/v1/mods/held?channel=${channel}`, {
    method: "POST",
    headers: { "cf-connecting-ip": anybody(), "content-type": "application/json", ...sessionKey(mod) },
    body: JSON.stringify({ id, sealed, mine }),
  });
}

describe("the mod view: who gets in", () => {
  let streamer: Streamer;
  beforeAll(async () => {
    streamer = await claim(STREAMER, chosen(OWL, JAY));
  });
  afterAll(async () => {
    await switchOff(streamer);
  });

  it("a chosen mod signs in with Twitch, sees the channel, gets in, and frames pass sealed both ways", async () => {
    const app = await connectApp(streamer);
    await until("the mod to have been told", async () => (await chosenIn(OWL)).length === 1);
    const owl = await signIn(OWL);
    expect(owl.session.user).toEqual({ userId: OWL.id, login: OWL.login, name: OWL.name });
    expect(owl.session.expiresAt).toBe(NOON + MODVIEW_LIMITS.sessionMs);
    // Chosen before: the channel is in the list that comes with the sign-in.
    expect(owl.session.channels.map((channel) => channel.login)).toEqual([STREAMER.login]);
    // The streamer hears of no device of somebody who hasn't opened their channel with it.
    expect(ofType(app, "device").filter((message) => message.device.publicKey === owl.device.publicKey)).toEqual([]);
    expect(JSON.stringify(await relay.modChannelLook(STREAMER.login))).not.toContain(owl.device.publicKey);
    expect(await channelsOf(owl)).toEqual([
      { userId: STREAMER.id, login: STREAMER.login, name: STREAMER.name, level: "helper", live: false, appOn: true, held: 0 },
    ]);
    // In pages (MODVIEW_LIMITS.channelsPage): one page here, so no next; after the last login, none; a bad start, refused.
    expect(mvChannelsSchema.parse(await (await get("/v1/mods/channels", sessionKey(owl))).json()).next ?? null).toBeNull();
    expect(mvChannelsSchema.parse(await (await get(`/v1/mods/channels?after=${STREAMER.login}`, sessionKey(owl))).json()).channels).toEqual([]);
    expect((await get("/v1/mods/channels?after=Not%20a%20login", sessionKey(owl))).status).toBe(400);

    const page = await connectPage(owl, STREAMER.login);
    // The channel's Twitch id comes from what Twitch told the relay at the claim, not from anything ShowSteward says later.
    expect(page.messages[0]).toEqual({
      type: "hello",
      channel: { userId: STREAMER.id, login: STREAMER.login, name: STREAMER.name },
      publicKey: streamer.pair.publicKey,
      appOn: true,
      at: NOON,
    });
    // Now the streamer's ShowSteward hears of the device, to seal a copy for it.
    await until("the device message", () => ofType(app, "device").some((message) => message.device.publicKey === owl.device.publicKey));
    const first = await start(streamer, app, owl, page);
    const { join, page: pageKeys, app: appKeys } = first;
    expect(join.mod).toEqual({ userId: OWL.id, login: OWL.login, name: OWL.name });
    expect(join.device).toEqual({ publicKey: owl.device.publicKey, kind: "phone" });

    page.socket.send(JSON.stringify({ type: "frame", frame: await sealFrame(pageKeys, { t: "watch", views: ["home"] }) }));
    await until("the frame at the app", () => ofType(app, "frame").length > 0);
    const arrived = ofType(app, "frame")[0]!;
    expect(arrived.session).toBe(join.session);
    expect(await openFrame(appKeys, arrived.frame)).toEqual({ t: "watch", views: ["home"] });
    // The same frame again (a replay) is not opened.
    expect(await openFrame(appKeys, arrived.frame)).toBeNull();

    app.socket.send(JSON.stringify({ type: "frame", session: join.session, frame: await sealFrame(appKeys, { t: "note", words: "Hello" }) }));
    await until("the frame at the page", () => page.messages.some((message) => message.type === "frame"));
    const back = page.messages.find((message) => message.type === "frame")!;
    expect(back.type === "frame" && (await openFrame(pageKeys, back.frame))).toEqual({ t: "note", words: "Hello" });

    // A new connection starts with a new nonce from each end: a frame sealed for the last one can't be opened on it.
    const again = await connectPage(owl, STREAMER.login);
    await until("the old page to be replaced", () => page.ended.code === MODVIEW_CLOSE.replaced);
    const second = await start(streamer, app, owl, again);
    const old = await sealFrame(pageKeys, { t: "watch", views: ["chat"] });
    expect(await openFrame(second.app, old)).toBeNull();
    // And the relay, which never has a private key, can't make one that opens: anything it could send is refused.
    const forged = await sealFrame(
      (await liveKeys((await newKeyPair(false)).privateKey, owl.device.publicKey, second.nonces, STREAMER.login, OWL.id, "mod"))!,
      { t: "watch", views: ["chat"] },
    );
    expect(await openFrame(second.app, forged)).toBeNull();
    // An answer to a join that is not the page's last goes nowhere.
    const readies = pageMessages(again, "ready").length;
    app.socket.send(JSON.stringify({ type: "ready", session: join.session, nonce: newNonce(), to: first.nonces.page }));
    app.socket.send(JSON.stringify({ type: "frame", session: join.session, frame: await sealFrame(second.app, { t: "note", words: "After it" }) }));
    await until("the frame after it", () => pageMessages(again, "frame").length > 0);
    expect(pageMessages(again, "ready")).toHaveLength(readies);

    // When the app goes, the page hears; when the page goes, the app hears.
    again.socket.close();
    await until("the leave", () => ofType(app, "leave").some((message) => message.session === join.session));
  });

  it("someone not chosen is turned away with 4007 and nothing else, as at a channel without the mod view", async () => {
    const stranger = await signIn(STRANGER);
    expect(stranger.session.channels).toEqual([]);
    const page = await connectPage(stranger, STREAMER.login);
    expect(page.messages).toEqual([]);
    expect(page.ended).toMatchObject({ code: MODVIEW_CLOSE.notGiven, reason: "" });
    const nowhere = await connectPage(stranger, "nobodyhere");
    expect(nowhere.messages).toEqual([]);
    expect(nowhere.ended.code).toBe(MODVIEW_CLOSE.notGiven);
    // Nothing is stored for a channel nobody has claimed.
    expect(await relay.modChannelLook("nobodyhere")).toEqual({ kept: {}, tables: {}, alarm: null, apps: 0, pages: 0 });
    expect((await get(`/v1/mods/copy?channel=${STREAMER.login}`, sessionKey(stranger))).status).toBe(404);
    expect((await get(`/v1/mods/held?channel=${STREAMER.login}`, sessionKey(stranger))).status).toBe(404);
    expect((await postHeld(stranger, STREAMER.login, randomUUID())).status).toBe(404);
  });

  it("a removed mod is cut off at once and can't come back in until chosen again, and the page learns when", async () => {
    const app = await connectApp(streamer);
    const jay = await signIn(JAY);
    const phone = await connectPage(jay, STREAMER.login);
    const laptop = await connectPage(await signIn(JAY), STREAMER.login);
    expect(phone.messages[0]?.type).toBe("hello");
    expect(laptop.messages[0]?.type).toBe("hello");

    app.socket.send(JSON.stringify({ type: "drop", userId: JAY.id, why: "taken-away" }));
    await until("both pages to close", () => phone.ended.code !== null && laptop.ended.code !== null);
    expect(phone.ended.code).toBe(MODVIEW_CLOSE.takenAway);
    expect(laptop.ended.code).toBe(MODVIEW_CLOSE.takenAway);
    const at = Number(phone.ended.reason);
    expect(at).toBe(NOON);

    // Trying again gets the same answer, with the same time, and nothing else.
    const retry = await connectPage(jay, STREAMER.login);
    expect(retry.messages).toEqual([]);
    expect(retry.ended).toMatchObject({ code: MODVIEW_CLOSE.takenAway, reason: String(at) });
    await until("the channel to leave the mod's list", async () => (await channelsOf(jay)).length === 0);

    // There is nothing to take from somebody not chosen: no note is stored for them, nor another for JAY.
    const notes = async () => (await relay.modChannelLook(STREAMER.login)).tables.dropped ?? [];
    app.socket.send(JSON.stringify({ type: "drop", userId: "999999", why: "not-a-mod" }));
    app.socket.send(JSON.stringify({ type: "drop", userId: JAY.id, why: "not-a-mod" }));
    app.socket.send(JSON.stringify({ type: "live", live: true }));
    await until("the message after them", async () => ((await relay.modChannelLook(STREAMER.login)).kept.link as { live: boolean }).live);
    expect(await notes()).toEqual([{ user_id: JAY.id, why: "taken-away", at }]);

    // The streamer chooses them again: they get in, and the note is gone.
    await choose(streamer, STREAMER, chosen(OWL, JAY));
    expect(await notes()).toEqual([]);
    expect((await connectPage(jay, STREAMER.login)).messages[0]?.type).toBe("hello");
    // Twitch took their mod status away: 4004.
    app.socket.send(JSON.stringify({ type: "drop", userId: JAY.id, why: "not-a-mod" }));
    await until("the note", async () => (await notes()).some((row) => row.why === "not-a-mod"));
    expect((await connectPage(jay, STREAMER.login)).ended.code).toBe(MODVIEW_CLOSE.notAMod);

    // Taken off with a reason in the list itself, as when ShowSteward was closed or offline at the time.
    await choose(streamer, STREAMER, chosen(OWL, JAY));
    const later = await connectPage(jay, STREAMER.login);
    await choose(streamer, STREAMER, chosen(OWL), [{ userId: JAY.id, why: "taken-away" }]);
    await until("the page to close", () => later.ended.code !== null);
    expect(later.ended.code).toBe(MODVIEW_CLOSE.takenAway);
    expect((await connectPage(jay, STREAMER.login)).ended.code).toBe(MODVIEW_CLOSE.takenAway);
    await choose(streamer, STREAMER, chosen(OWL, JAY));

    // Left off the list without a drop (the per-mod switch): turned away as not given.
    const page = await connectPage(jay, STREAMER.login);
    await choose(streamer, STREAMER, chosen(OWL));
    await until("the page to close", () => page.ended.code !== null);
    expect(page.ended.code).toBe(MODVIEW_CLOSE.notGiven);
    expect((await connectPage(jay, STREAMER.login)).ended.code).toBe(MODVIEW_CLOSE.notGiven);
    await choose(streamer, STREAMER, chosen(OWL, JAY));
  });

  it("a stolen session key used with another device's key is refused, as is a wrong or missing one, the same at every channel", async () => {
    const owl = await signIn(OWL);
    const thief = await newKeyPair(false);
    expect((await connectPage(owl, STREAMER.login, { publicKey: thief.publicKey })).ended.code).toBe(MODVIEW_CLOSE.wrongKey);
    const [userId] = owl.session.session.split(".");
    expect((await connectPage(owl, STREAMER.login, { session: `${userId}.${"A".repeat(43)}` })).ended.code).toBe(MODVIEW_CLOSE.wrongKey);
    // Another mod's user id with this key.
    expect((await connectPage(owl, STREAMER.login, { session: `${JAY.id}.${owl.session.session.split(".")[1]}` })).ended.code).toBe(MODVIEW_CLOSE.wrongKey);
    expect((await get("/v1/mods/channels", { authorization: `Bearer ${userId}.${"B".repeat(43)}` })).status).toBe(401);
    expect((await get("/v1/mods/channels", {})).status).toBe(401);

    // Without a session that works, a channel with the mod view and one nobody has heard of are the same.
    const live = `${relay.url.replace("http", "ws")}/v1/mods/live?channel=`;
    const nobody = `9999.${"C".repeat(43)}`;
    for (const channel of [STREAMER.login, "nobodyhere"]) {
      const guess = await connectPage(owl, channel, { session: nobody });
      expect([guess.messages, guess.ended]).toEqual([[], { code: MODVIEW_CLOSE.wrongKey, reason: "", refused: null }]);
      // No session at all, or one in the address: not even a connection.
      for (const address of [`${live}${channel}`, `${live}${channel}&session=${owl.session.session}`]) {
        const bare = open(address, {}, (said) => mvRelayToPageSchema.parse(said));
        await until("a refusal", () => bare.ended.refused !== null);
        expect([bare.ended.refused, bare.messages]).toEqual([400, []]);
      }
    }
    expect((await relay.modPersonLook("9999")).kept).toEqual({});
  });

  it("a page or a ShowSteward that sends more than either ever would is closed, and nobody else is", async () => {
    const app = await connectApp(streamer);
    const owl = await signIn(OWL);
    const jay = await connectPage(await signIn(JAY), STREAMER.login);
    const page = await connectPage(owl, STREAMER.login);
    for (let i = 0; i < 200; i++) page.socket.send(JSON.stringify({ type: "join", nonce: newNonce() }));
    await until("the page to be closed", () => page.ended.code !== null);
    expect(page.ended.code).toBe(MODVIEW_CLOSE.tooMany);
    // Sent on after the last of those: once ShowSteward has it, it has them all.
    const last = newNonce();
    jay.socket.send(JSON.stringify({ type: "join", nonce: last }));
    await until("the other page's message", () => ofType(app, "join").some((join) => join.nonce === last));
    // All it had to begin with, and no more has come since: the clock is held.
    expect(ofType(app, "join").findIndex((join) => join.nonce === last)).toBe(120);
    expect(jay.ended.code).toBeNull();
    expect((await connectPage(owl, STREAMER.login)).messages[0]?.type).toBe("hello");

    for (let i = 0; i < 1500; i++) app.socket.send("x");
    await until("ShowSteward to be closed", () => app.ended.code !== null);
    expect(app.ended.code).toBe(MODVIEW_CLOSE.tooMany);
    expect((await connectApp(streamer)).messages[0]).toMatchObject({ type: "hello" });
  });

  it("keeps only who chose them for somebody who never signed in, nothing once nobody does, and no channel can change what they are called", async () => {
    await choose(streamer, STREAMER, [
      ...chosen(OWL, JAY),
      ...chosen(NEVER),
      { userId: FINCH.id, login: "notgoldfinch", name: "Not Goldfinch", level: "helper" },
    ]);
    const told = () => until("the mods to have been told", async () => ((await relay.modChannelLook(STREAMER.login)).tables.outbox ?? []).length === 0);
    await told();
    // One value, with no name, no table and no alarm.
    expect(await relay.modPersonLook(NEVER.id)).toEqual({ kept: { channels: [STREAMER.login] }, tables: {}, alarm: null });

    // Chosen before they ever signed in: the channel is in their first list, and their name is Twitch's.
    const finch = await signIn(FINCH);
    expect(finch.session.user).toEqual({ userId: FINCH.id, login: FINCH.login, name: FINCH.name });
    expect(finch.session.channels.map((channel) => channel.login)).toEqual([STREAMER.login]);
    expect((await relay.modPersonLook(FINCH.id)).kept.who).toEqual({ userId: FINCH.id, login: null, name: FINCH.name });
    await choose(streamer, STREAMER, chosen(OWL, JAY));
    await told();
    expect(await relay.modPersonLook(NEVER.id)).toEqual({ kept: {}, tables: {}, alarm: null });
  });

  it("the copy is kept for each device and given only to that device's session", async () => {
    const app = await connectApp(streamer);
    const owl = await signIn(OWL);
    const copy = { at: NOON, level: "helper", ticks: [], wheels: null, games: null, rewards: null, points: null, outcomes: [] };
    const sealed = await sealFor(owl.device.publicKey, `${MODVIEW_SEAL.copy}${STREAMER.login} ${OWL.id}`, copy);
    const sendCopy = () => app.socket.send(JSON.stringify({ type: "copy", userId: OWL.id, publicKey: owl.device.publicKey, sealed }));
    // For a device that never opened the channel: not stored. Another message shows when it has been read.
    const live = async () => ((await relay.modChannelLook(STREAMER.login)).kept.link as { live: boolean }).live;
    const before = await live();
    sendCopy();
    app.socket.send(JSON.stringify({ type: "live", live: !before }));
    await until("the message after it", async () => (await live()) !== before);
    await connectPage(owl, STREAMER.login);
    await until("the device message", () => ofType(app, "device").some((message) => message.device.publicKey === owl.device.publicKey));
    expect((await get(`/v1/mods/copy?channel=${STREAMER.login}`, sessionKey(owl))).status).toBe(404);
    sendCopy();
    await until("the copy", async () => (await get(`/v1/mods/copy?channel=${STREAMER.login}`, sessionKey(owl))).status === 200);
    const answer = (await (await get(`/v1/mods/copy?channel=${STREAMER.login}`, sessionKey(owl))).json()) as { sealed: string; storedAt: number };
    expect(await openSealed(owl.device, `${MODVIEW_SEAL.copy}${STREAMER.login} ${OWL.id}`, answer.sealed)).toEqual(copy);
    // Another device of the same mod has none yet.
    const other = await signIn(OWL);
    expect((await get(`/v1/mods/copy?channel=${STREAMER.login}`, sessionKey(other))).status).toBe(404);
  });
});

describe("the mod view: Twitch's ID tokens", () => {
  const device = async () => ({ publicKey: (await newKeyPair(false)).publicKey, kind: "phone" as const });

  it("refuses a forged ID token: another key, another audience, another issuer, expired, the wrong nonce, alg none, and one used twice", async () => {
    const nonce = randomBytes(18).toString("base64url");
    const now = Math.floor(NOON / 1000);
    const refused = async (idToken: string, withNonce = nonce): Promise<number> =>
      (await sessions({ idToken, nonce: withNonce, device: await device() })).status;
    expect(await refused(twitch.idToken(OWL.id, { nonce, forged: true }))).toBe(401);
    expect(await refused(twitch.idToken(OWL.id, { nonce, aud: "anotherappsclientid0000000000" }))).toBe(401);
    expect(await refused(twitch.idToken(OWL.id, { nonce, iss: "https://example.com/oauth2" }))).toBe(401);
    expect(await refused(twitch.idToken(OWL.id, { nonce, exp: now - 120, iat: now - 1000 }))).toBe(401);
    expect(await refused(twitch.idToken(OWL.id, { nonce, iat: now + 3600 }))).toBe(401);
    expect(await refused(twitch.idToken(OWL.id, { nonce: "someoneelsesnonce0000" }))).toBe(401);
    expect(await refused(twitch.idToken(OWL.id, { nonce: null }))).toBe(401);
    expect(await refused(twitch.idToken(OWL.id, { nonce, kid: "9" }))).toBe(401);
    // "alg": "none" with the signature taken off.
    const [, body] = twitch.idToken(OWL.id, { nonce }).split(".");
    const none = `${Buffer.from(JSON.stringify({ alg: "none", typ: "JWT", kid: "1" })).toString("base64url")}.${body}.`;
    expect(await refused(none)).toBe(401);
    expect(await refused(`${Buffer.from(JSON.stringify({ alg: "none", typ: "JWT", kid: "1" })).toString("base64url")}.${body}.AAAA`)).toBe(401);

    // The real thing works once; the same token and nonce again (a replay) is refused.
    const good = twitch.idToken(OWL.id, { nonce });
    expect(await refused(good)).toBe(201);
    expect(await refused(good)).toBe(401);
    // Nothing of the token is kept, only a hash of the nonce until the token ends.
    expect(JSON.stringify(await relay.modPersonLook(OWL.id))).not.toContain(good.split(".")[2]!);
    expect(JSON.stringify(await relay.modPersonLook(OWL.id))).not.toContain(nonce);
  });

  it("MV-18: a ShowSteward window signs in with its own Twitch sign-in, as a ShowSteward device only", async () => {
    const token = twitch.token(OWL.id, ["user:read:moderated_channels"]);
    const own = await newKeyPair(false);
    const made = await sessions({ device: { publicKey: own.publicKey, kind: "showsteward" } }, { authorization: `Twitch ${token}` });
    expect(made.status).toBe(201);
    expect(mvSessionSchema.parse(await made.json()).user.login).toBe(OWL.login);
    expect((await sessions({ device: { publicKey: own.publicKey, kind: "phone" } }, { authorization: `Twitch ${token}` })).status).toBe(400);
    expect(
      (
        await sessions(
          { device: { publicKey: own.publicKey, kind: "showsteward" } },
          { authorization: `Twitch ${twitch.token(OWL.id, [], "anotherappsclientid0000000000")}` },
        )
      ).status,
    ).toBe(401);
    // Nor can the token a mod's page has: it isn't ShowSteward's own sign-in.
    expect(
      (
        await sessions(
          { device: { publicKey: own.publicKey, kind: "showsteward" } },
          { authorization: `Twitch ${twitch.token(OWL.id, MODVIEW_TWITCH_SCOPES)}` },
        )
      ).status,
    ).toBe(401);
    // An ID token can't make a ShowSteward device.
    const nonce = randomBytes(18).toString("base64url");
    expect((await sessions({ idToken: twitch.idToken(OWL.id, { nonce }), nonce, device: { publicKey: own.publicKey, kind: "showsteward" } })).status).toBe(400);
  });

  it("a sign-out closes that session's pages, and a session ends after 12 hours", async () => {
    const streamer = await claim(OTHER_STREAMER, chosen(WREN));
    await until("the mod to have been told", async () => (await chosenIn(WREN)).length === 1);
    const wren = await signIn(WREN);
    expect(await channelsOf(wren)).toHaveLength(1);
    const page = await connectPage(wren, OTHER_STREAMER.login);
    // Signing out reaches the channels the session was opened in, once they have told the mod's object.
    await until("the opening to be noted", async () => ((await relay.modPersonLook(WREN.id)).tables.opened ?? []).length === 1);
    const out = await fetch(`${relay.url}/v1/mods/sessions`, { method: "DELETE", headers: { "cf-connecting-ip": anybody(), ...sessionKey(wren) } });
    expect(out.status).toBe(204);
    await until("the page to close", () => page.ended.code !== null);
    expect(page.ended.code).toBe(MODVIEW_CLOSE.signedOut);
    expect((await get("/v1/mods/channels", sessionKey(wren))).status).toBe(401);

    const again = await signIn(WREN);
    const open2 = await connectPage(again, OTHER_STREAMER.login);
    await relay.modPersonPass(WREN.id, MODVIEW_LIMITS.sessionMs + 1000);
    expect((await get("/v1/mods/channels", sessionKey(again))).status).toBe(401);
    await relay.modChannelPass(OTHER_STREAMER.login, MODVIEW_LIMITS.sessionMs + 1000);
    await until("the page to close", () => open2.ended.code !== null);
    expect(open2.ended.code).toBe(MODVIEW_CLOSE.signedOut);
    await switchOff(streamer);
  });
});

describe("the mod view: a ShowSteward's own account (D-53)", () => {
  const ticketFor = (authorization: string): Promise<Response> =>
    fetch(`${relay.url}/v1/mods/tickets`, { method: "POST", headers: { "cf-connecting-ip": anybody(), authorization } });

  it("lists its channels with a ticket that does nothing else, given for its Twitch sign-in, and keeps nothing for it", async () => {
    const token = `Twitch ${twitch.token(HERON.id, ["user:read:moderated_channels"])}`;
    // The sign-in itself lists nothing any more, and a mod page's sign-in gets no ticket.
    expect((await get("/v1/mods/channels", { authorization: token })).status).toBe(401);
    expect((await ticketFor(`Twitch ${twitch.token(HERON.id, MODVIEW_TWITCH_SCOPES)}`)).status).toBe(403);
    expect((await ticketFor("")).status).toBe(401);

    const made = await ticketFor(token);
    expect(made.status).toBe(201);
    const { ticket, until: ends } = mvAccountTicketSchema.parse(await made.json());
    expect(ends).toBe(NOON + MODVIEW_LIMITS.ticketMs);
    const account = { authorization: `Ticket ${ticket}` };
    const listed = async (headers = account): Promise<string[]> => {
      const answer = await get("/v1/mods/channels", headers);
      expect(answer.status).toBe(200);
      return mvChannelsSchema.parse(await answer.json()).channels.map((channel) => channel.login);
    };
    await relay.modPersonPass(HERON.id, toNextDay());
    // No channel chose this account: the relay has nothing about it, however often it is asked.
    const nothing = { kept: {}, tables: {}, alarm: null };
    for (let i = 0; i < 3; i++) expect(await listed()).toEqual([]);
    expect(await relay.modPersonLook(HERON.id)).toEqual(nothing);

    // A channel chooses it, though it never signed in here: the same ticket finds it.
    const streamer = await claim(OTHER_STREAMER, chosen(HERON));
    await until("the account to have been told", async () => (await chosenIn(HERON)).length === 1);
    expect(await listed()).toEqual([OTHER_STREAMER.login]);

    // Not a session: it opens no channel, no copy and no held changes, whichever way it is given.
    for (const headers of [account, { authorization: `Bearer ${ticket}` }]) {
      expect((await get(`/v1/mods/copy?channel=${OTHER_STREAMER.login}`, headers)).status).toBe(401);
      expect((await get(`/v1/mods/held?channel=${OTHER_STREAMER.login}`, headers)).status).toBe(401);
    }
    const refused = async (authorization: string): Promise<number> => (await get("/v1/mods/channels", { authorization })).status;
    expect(await refused(`Bearer ${ticket}`)).toBe(401);
    // Another account's words with this one's signature, and no signature that works.
    const [said = "", signature = ""] = ticket.split(".");
    const others = Buffer.from(Buffer.from(said, "base64url").toString("utf8").replace(HERON.id, OWL.id)).toString("base64url");
    expect(others).not.toBe(said);
    for (const forged of [`${others}.${signature}`, `${said}.${"A".repeat(43)}`, said, "", `${HERON.id}.${"A".repeat(43)}`])
      expect(await refused(`Ticket ${forged}`), forged).toBe(401);

    // Let go again: nothing is left but the count of the day it asked on, and the ticket brings nothing back.
    await switchOff(streamer);
    await until("the account to have been let go", async () => (await chosenIn(HERON)).length === 0);
    expect(await listed()).toEqual([]);
    const left = await relay.modPersonLook(HERON.id);
    expect([Object.keys(left.kept), left.tables]).toEqual([["today"], {}]);
    expect(left.alarm).not.toBeNull();
    await relay.modPersonPass(HERON.id, DAY_MS);
    expect(await relay.modPersonLook(HERON.id)).toEqual(nothing);
    expect(await listed()).toEqual([]);
    expect(await relay.modPersonLook(HERON.id)).toEqual(nothing);
  });
});

describe("the mod view: what one streamer can make the relay store", () => {
  const many = (from: number, count: number): Chosen[] =>
    Array.from({ length: count }, (_, i) => ({ userId: String(from + i), login: `mod${from + i}`, name: `Mod${from + i}`, level: "helper" as const }));

  it(`takes ${MODVIEW_LIMITS.chosenEachDay} new mods a day, one put back counted again, and says who has to wait`, async () => {
    const first = many(500_000, 500);
    // Claimed with nobody chosen first: only a claimed channel's clock can be moved.
    const streamer = await claim(BUSY_STREAMER, []);
    await relay.modChannelPass(BUSY_STREAMER.login, toNextDay());
    expect(await choose(streamer, BUSY_STREAMER, first)).toEqual([]);
    const second = many(600_000, 150);
    // 500 and 100 more: the last 50 have to wait. Everybody taken off is noted, with a reason.
    const notYet = await choose(
      streamer,
      BUSY_STREAMER,
      second,
      first.map((mod) => ({ userId: mod.userId, why: "taken-away" as const })),
    );
    expect(notYet).toEqual(second.slice(100).map((mod) => mod.userId));
    const tables = async () => (await relay.modChannelLook(BUSY_STREAMER.login)).tables;
    expect((await tables()).chosen).toHaveLength(100);
    expect((await tables()).dropped).toHaveLength(500);
    // Taking somebody off always works, and putting them back is new again. Of the notes, the newest 500 are kept.
    expect(
      await choose(
        streamer,
        BUSY_STREAMER,
        [],
        second.slice(0, 100).map((mod) => ({ userId: mod.userId, why: "not-a-mod" as const })),
      ),
    ).toEqual([]);
    const notes = (await tables()).dropped!;
    expect(notes).toHaveLength(500);
    expect(notes.filter((row) => row.why === "not-a-mod")).toHaveLength(100);
    expect(await choose(streamer, BUSY_STREAMER, second.slice(0, 1))).toEqual([second[0]!.userId]);

    // Switched off and claimed again on the same day, the count goes on.
    expect((await switchOff(streamer)).status).toBe(204);
    const again = await link(linkBody(BUSY_STREAMER, streamer.pair, second.slice(0, 1)), `Twitch ${twitch.token(BUSY_STREAMER.id, BROADCASTER_SCOPES)}`);
    const { key, notYet: waiting } = mvLinkAnswerSchema.parse(await again.json());
    expect(waiting).toEqual([second[0]!.userId]);
    // The next day there is room.
    await relay.modChannelPass(BUSY_STREAMER.login, DAY_MS);
    const today = { ...streamer, key: key! };
    expect(await choose(today, BUSY_STREAMER, second.slice(0, 1))).toEqual([]);
    expect((await tables()).chosen).toHaveLength(1);

    // The channel's key ends 30 days after Twitch vouched for it, and taking the mod view off with it still works.
    await relay.modChannelPass(BUSY_STREAMER.login, MODVIEW_LIMITS.keyMs);
    expect((await link(linkBody(BUSY_STREAMER, streamer.pair, []), `Bearer ${BUSY_STREAMER.login}.${key}`)).status).toBe(401);
    expect((await connectApp(today)).ended.refused).toBe(401);
    expect((await switchOff(today)).status).toBe(204);
  }, 60_000);
});

describe("with donations switched off, as the relay first goes online (DONATIONS)", () => {
  it("refuses every address donations use, storing nothing, while the sounds page and the mod view work", async () => {
    const quiet = await startLocalRelay({ twitch: { url: twitch.url, clientId: CLIENT }, donations: "off", now: NOON });
    cleanups.push(() => quiet.stop());
    const ask = (method: string, address: string, authorization = "", body?: unknown): Promise<Response> =>
      fetch(`${quiet.url}${address}`, {
        method,
        redirect: "manual",
        headers: { "cf-connecting-ip": anybody(), "content-type": "application/json", ...(authorization && { authorization }) },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
    const install = "a".repeat(32);
    const key = `${install}.${"A".repeat(43)}`;
    const { publicKey } = await newKeyPair(false);
    for (const answer of [
      // One that would make an install, and those that need one.
      await ask("POST", "/v1/installs", "", { publicKey }),
      await ask("DELETE", "/v1/installs", `Bearer ${key}`),
      await ask("POST", "/v1/links", `Bearer ${key}`),
      await ask("GET", "/v1/events", `Bearer ${key}`),
      await ask("PUT", "/v1/webhook-key", `Bearer ${key}`, { secret: "s".repeat(32) }),
      await ask("POST", `/k/${key}`, "", {}),
      await ask("POST", `/k/${key}/patreon`, "", {}),
      await ask("GET", "/k/"),
      await ask("GET", "/oauth/tiltify/start?port=8400&state=abc"),
      await ask("POST", "/oauth/patreon/token", "", {}),
      await ask("GET", "/oauth/nobody"),
    ])
      expect([answer.status, await answer.text()], answer.url).toEqual([503, "This relay does not take donations yet.\n"]);
    const look = await quiet.look(install);
    expect([look.kept, look.tables, look.held, look.alarm]).toEqual([{}, [], [], null]);

    const token = `Twitch ${twitch.token(STREAMER.id, BROADCASTER_SCOPES)}`;
    const list = { channel: STREAMER.login, title: STREAMER.name, picture: null, on: true, sounds: [{ name: "airhorn", video: false, waitSeconds: 0 }], at: 1 };
    expect((await ask("PUT", "/v1/sounds", token, list)).status).toBe(201);
    const page = await ask("GET", `/sounds/${STREAMER.login}`);
    expect([page.status, (await page.text()).includes("airhorn")]).toEqual([200, true]);
    expect((await ask("PUT", "/v1/mods/link", token, linkBody(STREAMER, await newKeyPair(false), chosen(OWL)))).status).toBe(201);
    expect((await ask("POST", "/v1/mods/tickets", token)).status).toBe(201);
    expect((await ask("GET", "/mods")).status).toBe(200);
  }, 60_000);
});

describe("the mod view: held changes", () => {
  it(`keeps at most ${MODVIEW_LIMITS.heldPerMod} for a mod, for 7 days; the app hears of them, and the mod sees what happened`, async () => {
    const streamer = await claim(STREAMER, chosen(OWL, JAY));
    const owl = await signIn(OWL);
    const ids = Array.from({ length: MODVIEW_LIMITS.heldPerMod }, () => randomUUID());
    for (const id of ids) expect((await postHeld(owl, STREAMER.login, id, streamer.pair)).status).toBe(201);
    // Sent again (an answer lost on the way): already there.
    expect((await postHeld(owl, STREAMER.login, ids[0]!, streamer.pair)).status).toBe(201);
    expect((await postHeld(owl, STREAMER.login, randomUUID(), streamer.pair)).status).toBe(409);
    // Another mod can't take an id that is somebody else's.
    expect((await postHeld(await signIn(JAY), STREAMER.login, ids[1]!, streamer.pair)).status).toBe(409);
    // Too large.
    const big = await fetch(`${relay.url}/v1/mods/held?channel=${STREAMER.login}`, {
      method: "POST",
      headers: { "cf-connecting-ip": anybody(), "content-type": "application/json", ...sessionKey(owl) },
      body: JSON.stringify({ id: randomUUID(), sealed: "A".repeat(MODVIEW_LIMITS.frameBytes * 2), mine: "A" }),
    });
    expect(big.status).toBe(413);

    // Withdrawn: room for one more.
    expect(
      (
        await fetch(`${relay.url}/v1/mods/held/${ids[49]}?channel=${STREAMER.login}`, {
          method: "DELETE",
          headers: { "cf-connecting-ip": anybody(), ...sessionKey(owl) },
        })
      ).status,
    ).toBe(204);
    expect(
      (
        await fetch(`${relay.url}/v1/mods/held/${ids[49]}?channel=${STREAMER.login}`, {
          method: "DELETE",
          headers: { "cf-connecting-ip": anybody(), ...sessionKey(owl) },
        })
      ).status,
    ).toBe(404);
    const list = mvHeldListSchema.parse(await (await get(`/v1/mods/held?channel=${STREAMER.login}`, sessionKey(owl))).json());
    expect(list.held.map((item) => item.id)).toEqual(ids.slice(0, 49));
    expect(await openSealed(owl.device, `${MODVIEW_SEAL.mine}${STREAMER.login} ${OWL.id}`, list.held[0]!.mine)).toMatchObject({
      words: "Wheels: switch on Punishments",
    });
    expect(await channelsOf(owl)).toMatchObject([{ login: STREAMER.login, held: 49, appOn: false }]);

    // The streamer's ShowSteward starts: it gets them all, oldest first, each with the mod the relay checked, and can open them.
    const app = await connectApp(streamer);
    expect(app.messages[0]).toMatchObject({ type: "hello", held: 49 });
    await until("the held changes", () => ofType(app, "held").flatMap((message) => message.items).length === 49);
    const items = ofType(app, "held").flatMap((message) => message.items);
    expect(items.map((item) => item.id)).toEqual(ids.slice(0, 49));
    expect(items[0]!.mod).toEqual({ userId: OWL.id, login: OWL.login, name: OWL.name });
    const heldInfo = MODVIEW_SEAL.held + STREAMER.login;
    expect(await openSealedFrom(streamer.pair, [owl.device.publicKey], heldInfo, items[0]!.sealed)).toMatchObject({ id: ids[0], userId: OWL.id });
    // Only for the device that made it: not one the relay could have brought along.
    expect(await openSealedFrom(streamer.pair, [(await newKeyPair(false)).publicKey], heldInfo, items[0]!.sealed)).toBeNull();

    app.socket.send(
      JSON.stringify({
        type: "handled",
        items: [
          { id: ids[0], made: true },
          { id: ids[1], made: false },
        ],
      }),
    );
    await until(
      "two handled",
      async () => mvHeldListSchema.parse(await (await get(`/v1/mods/held?channel=${STREAMER.login}`, sessionKey(owl))).json()).handled.length === 2,
    );
    const after = mvHeldListSchema.parse(await (await get(`/v1/mods/held?channel=${STREAMER.login}`, sessionKey(owl))).json());
    expect(after.held).toHaveLength(47);
    expect(after.handled.map((item) => [item.id, item.made, item.expired]).sort()).toEqual(
      [
        [ids[0], true, false],
        [ids[1], false, false],
      ].sort(),
    );
    app.socket.close();
    await until("the app to go", async () => (await relay.modChannelLook(STREAMER.login)).apps === 0);

    // Seven days on, the rest were never made: dropped, and the mod is told they expired.
    await relay.modChannelPass(STREAMER.login, MODVIEW_LIMITS.heldMs + 1000);
    await until(
      "the held changes to expire",
      async () => mvHeldListSchema.parse(await (await get(`/v1/mods/held?channel=${STREAMER.login}`, sessionKey(owl))).json()).held.length === 0,
    );
    const expired = mvHeldListSchema.parse(await (await get(`/v1/mods/held?channel=${STREAMER.login}`, sessionKey(owl))).json());
    // The two handled a week ago have gone by now; the 47 that expired are each told.
    expect(expired.handled).toHaveLength(47);
    expect(expired.handled.every((item) => item.expired && !item.made)).toBe(true);
    expect(expired.handled.map((item) => item.id).sort()).toEqual(ids.slice(2, 49).sort());
    // A week after that, what happened is forgotten too.
    await relay.modChannelPass(STREAMER.login, MODVIEW_LIMITS.heldMs + 1000);
    await until(
      "the outcomes to go",
      async () => mvHeldListSchema.parse(await (await get(`/v1/mods/held?channel=${STREAMER.login}`, sessionKey(owl))).json()).handled.length === 0,
    );
    await switchOff(streamer);
  }, 60_000);
});

describe("the mod view's page", () => {
  const page = (address: string) => fetch(`${relay.url}${address}`, { headers: { "cf-connecting-ip": anybody() }, redirect: "manual" });

  it("is served at /mods and /mods/<channel>[/<area>] with a new nonce, a strict policy and nothing kept", async () => {
    const one = await page("/mods/ComedyMonkey/wheels");
    expect(one.status).toBe(200);
    const csp = one.headers.get("content-security-policy") ?? "";
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce).toBeTruthy();
    expect(csp).toBe(
      `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self' ${twitch.url}; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    );
    expect(one.headers.get("cache-control")).toBe("no-store");
    expect(one.headers.get("x-frame-options")).toBe("DENY");
    expect(one.headers.get("x-robots-tag")).toBe("noindex");
    expect(one.headers.get("referrer-policy")).toBe("no-referrer");
    expect(one.headers.get("set-cookie")).toBeNull();
    const html = await one.text();
    expect(html).toContain(`nonce="${nonce}"`);
    const options = JSON.parse(/<script type="application\/json" id="mv-options">([^<]*)<\/script>/.exec(html)?.[1] ?? "null") as Record<string, unknown>;
    expect(options).toEqual({
      channel: "comedymonkey",
      clientId: CLIENT,
      twitchAuthBase: twitch.url,
      twitchApiBase: twitch.url,
      redirectUri: `${relay.url}/mods/`,
    });

    const two = await page("/mods/comedymonkey");
    expect(/'nonce-([^']+)'/.exec(two.headers.get("content-security-policy") ?? "")?.[1]).not.toBe(nonce);
    for (const address of ["/mods", "/mods/", "/mods/comedymonkey/", "/mods/comedymonkey/live/"]) expect((await page(address)).status).toBe(200);
    for (const address of ["/modsx", "/mods/not-a-login!", "/mods/comedymonkey/live/more", "/mods//live", "/mods/comedymonkey/Wheels1"])
      expect((await page(address)).status).toBe(404);
    expect((await fetch(`${relay.url}/mods/comedymonkey`, { method: "POST", headers: { "cf-connecting-ip": anybody() } })).status).toBe(405);
  });
});

describe("the Twitch stand-in", () => {
  it("checks the token, its client, the scope and the moderator id as Twitch does, and records each call", async () => {
    twitch.setMods(STREAMER.id, [OWL.id]);
    const helix = (method: string, address: string, token: string, body?: unknown, client = CLIENT) =>
      fetch(`${twitch.url}/helix${address}`, {
        method,
        headers: { authorization: `Bearer ${token}`, "client-id": client, ...(body !== undefined && { "content-type": "application/json" }) },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
    const owl = twitch.token(OWL.id, MODVIEW_TWITCH_SCOPES);
    const ban = (token: string, moderator = OWL.id, user = STRANGER.id) =>
      helix("POST", `/moderation/bans?broadcaster_id=${STREAMER.id}&moderator_id=${moderator}`, token, {
        data: { user_id: user, duration: 600, reason: "spam" },
      });
    expect((await ban(owl)).status).toBe(200);
    expect(twitch.state().banned[STREAMER.id]).toEqual([STRANGER.id]);
    expect((await ban(owl, JAY.id)).status).toBe(401);
    expect((await ban(twitch.token(OWL.id, ["openid"]))).status).toBe(401);
    expect((await ban(twitch.token(JAY.id, MODVIEW_TWITCH_SCOPES), JAY.id)).status).toBe(403);
    expect((await ban(owl, OWL.id, STREAMER.id)).status).toBe(400);
    expect(
      (await helix("POST", `/moderation/bans?broadcaster_id=${STREAMER.id}&moderator_id=${OWL.id}`, owl, { data: { user_id: STRANGER.id } }, "anotherclient"))
        .status,
    ).toBe(401);
    expect((await helix("DELETE", `/moderation/bans?broadcaster_id=${STREAMER.id}&moderator_id=${OWL.id}&user_id=${STRANGER.id}`, owl)).status).toBe(204);
    expect((await helix("DELETE", `/moderation/bans?broadcaster_id=${STREAMER.id}&moderator_id=${OWL.id}&user_id=${STRANGER.id}`, owl)).status).toBe(400);
    expect((await helix("PUT", `/moderation/shield_mode?broadcaster_id=${STREAMER.id}&moderator_id=${OWL.id}`, owl, { is_active: true })).status).toBe(200);
    expect(twitch.state().shield[STREAMER.id]).toBe(true);
    expect((await helix("POST", "/chat/messages", owl, { broadcaster_id: STREAMER.id, sender_id: OWL.id, message: "hi" })).status).toBe(200);
    expect((await helix("POST", "/chat/messages", owl, { broadcaster_id: STREAMER.id, sender_id: JAY.id, message: "hi" })).status).toBe(403);
    expect(
      (await helix("POST", `/chat/shoutouts?from_broadcaster_id=${STREAMER.id}&to_broadcaster_id=${STREAMER.id}&moderator_id=${OWL.id}`, owl)).status,
    ).toBe(400);
    expect(
      (await helix("POST", `/chat/shoutouts?from_broadcaster_id=${STREAMER.id}&to_broadcaster_id=${OTHER_STREAMER.id}&moderator_id=${OWL.id}`, owl)).status,
    ).toBe(204);
    expect(
      (await helix("POST", `/chat/shoutouts?from_broadcaster_id=${STREAMER.id}&to_broadcaster_id=${OTHER_STREAMER.id}&moderator_id=${OWL.id}`, owl)).status,
    ).toBe(429);
    const moderated = await (await helix("GET", `/moderation/channels?user_id=${OWL.id}`, owl)).json();
    expect(moderated).toEqual({ data: [{ broadcaster_id: STREAMER.id, broadcaster_login: STREAMER.login, broadcaster_name: STREAMER.name }], pagination: {} });
    expect((await helix("GET", `/moderation/channels?user_id=${JAY.id}`, owl)).status).toBe(400);

    // Get Moderators, paged, with the broadcaster's own token only.
    twitch.setMods(STREAMER.id, [OWL.id, JAY.id, WREN.id]);
    const streamerToken = twitch.token(STREAMER.id, ["moderation:read"]);
    const first = (await (await helix("GET", `/moderation/moderators?broadcaster_id=${STREAMER.id}&first=2`, streamerToken)).json()) as {
      data: { user_id: string }[];
      pagination: { cursor?: string };
    };
    expect(first.data.map((mod) => mod.user_id)).toEqual([OWL.id, JAY.id]);
    const rest = (await (
      await helix("GET", `/moderation/moderators?broadcaster_id=${STREAMER.id}&first=2&after=${first.pagination.cursor}`, streamerToken)
    ).json()) as typeof first;
    expect(rest).toEqual({ data: [{ user_id: WREN.id, user_login: WREN.login, user_name: WREN.name }], pagination: {} });
    expect((await helix("GET", `/moderation/moderators?broadcaster_id=${STREAMER.id}`, owl)).status).toBe(401);
    const users = (await (await helix("GET", `/users?login=${OWL.login}&id=${JAY.id}`, owl)).json()) as { data: { id: string }[] };
    expect(users.data.map((user) => user.id).sort()).toEqual([OWL.id, JAY.id]);

    // The sign-in: a refusal comes back in the query; a redirect address not registered gets no redirect at all.
    twitch.signInAs(null);
    const refused = await fetch(
      `${twitch.url}/oauth2/authorize?${String(new URLSearchParams({ client_id: CLIENT, redirect_uri: `${relay.url}/mods/`, response_type: "token id_token", scope: "openid", state: "s" }))}`,
      { redirect: "manual" },
    );
    expect(new URL(refused.headers.get("location") ?? "").searchParams.get("error")).toBe("access_denied");
    const elsewhere = await fetch(
      `${twitch.url}/oauth2/authorize?${String(new URLSearchParams({ client_id: CLIENT, redirect_uri: "http://127.0.0.1:1/other/", response_type: "token", scope: "openid" }))}`,
      { redirect: "manual" },
    );
    expect(elsewhere.status).toBe(400);
    expect(twitch.calls.some((call) => call.path === "/helix/moderation/bans" && call.status === 200 && call.userId === OWL.id)).toBe(true);
    expect(JSON.stringify(twitch.calls)).not.toContain(owl);
  });
});
