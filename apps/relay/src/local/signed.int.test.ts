/** Patreon's, Fourthwall's and Throne's webhooks, and the first two's sign-ins, through the real Worker (decision records 65 and 110). */
import { createDecipheriv, createECDH, createHmac, generateKeyPairSync, hkdfSync, sign } from "node:crypto";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { relayInstallSchema, relayLinkSchema, relayMessageSchema } from "@showsteward/protocol/relay";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { startLocalRelay, startTwitchVoucher, type LocalRelay, type LocalRelayOptions, type TwitchVoucher } from "./index.js";

/** The WebSocket client the app uses (Core's `ws`). */
interface Client {
  on(event: "message", listener: (data: Buffer) => void): void;
  terminate(): void;
}
const { WebSocket } = createRequire(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../packages/core/package.json"))("ws") as {
  WebSocket: new (url: string, options: object) => Client;
};

/** The relay's clock is held here, in the middle of a minute and of a day (UTC): its limits count by both. Only `pass` moves it. */
const NOON = Date.UTC(2026, 11, 29, 12, 0, 30);
const APP_KEY = "the app-wide fourthwall key";
const HOUR = 60 * 60 * 1000;
/** Nobody but Throne can sign as Throne, so this relay is given a key of the test's own. */
const throneKeys = generateKeyPairSync("ed25519");
const throneKey = throneKeys.publicKey.export({ type: "spki", format: "der" }).toString("base64");
const relays = new Set<LocalRelay>();
async function start(options?: LocalRelayOptions): Promise<LocalRelay> {
  const started = await startLocalRelay({ twitch, now: NOON, ...options });
  relays.add(started);
  return started;
}
async function stop(one: LocalRelay): Promise<void> {
  relays.delete(one);
  await one.stop();
}
/** No app-wide Fourthwall key: only a webhook's own. */
let relay: LocalRelay;
let twitch: TwitchVoucher;
/** With FOURTHWALL_WEBHOOK_KEY. */
let appWide: LocalRelay;
beforeAll(async () => {
  twitch = await startTwitchVoucher();
  [relay, appWide] = await Promise.all([start({ throneKey }), start({ fourthwallWebhookKey: APP_KEY })]);
});
afterAll(async () => {
  for (const one of relays) await stop(one);
  await twitch.close();
});

let visitors = 0;
const anybody = (): string => `198.18.${++visitors >> 8}.${visitors & 255}`;

interface Install {
  install: string;
  readKey: string;
  link: string;
  open(sealed: string): Record<string, unknown>;
}
async function newInstall(service?: string, on = relay): Promise<Install> {
  const pair = createECDH("prime256v1");
  pair.generateKeys();
  const body = JSON.stringify({ publicKey: pair.getPublicKey("base64url"), ...(service && { service }) });
  const made = relayInstallSchema.parse(
    await (
      await fetch(`${on.url}/v1/installs`, { method: "POST", headers: { "cf-connecting-ip": anybody(), authorization: `Twitch streamer-${++visitors}` }, body })
    ).json(),
  );
  return {
    ...made,
    open(sealed) {
      const all = Buffer.from(sealed, "base64url");
      const point = all.subarray(0, 65);
      const salt = Buffer.concat([point, pair.getPublicKey()]);
      const key = Buffer.from(hkdfSync("sha256", pair.computeSecret(point), salt, `showsteward-relay 1 ${made.install}`, 32));
      const cipher = createDecipheriv("aes-256-gcm", key, all.subarray(65, 77));
      cipher.setAuthTag(all.subarray(-16));
      return JSON.parse(cipher.update(all.subarray(77, -16), undefined, "utf8") + cipher.final("utf8")) as Record<string, unknown>;
    },
  };
}
const bearer = (install: Install, key = install.readKey) => ({ authorization: `Bearer ${install.install}.${key}` });
const setKey = (install: Install, body: unknown, on = relay, key = install.readKey): Promise<Response> =>
  fetch(`${on.url}/v1/webhook-key`, { method: "PUT", headers: bearer(install, key), body: typeof body === "string" ? body : JSON.stringify(body) });
const send = (link: string, body: string, headers: Record<string, string | undefined>): Promise<Response> =>
  fetch(link, {
    method: "POST",
    headers: Object.fromEntries(
      Object.entries({ "content-type": "application/json", "cf-connecting-ip": anybody(), ...headers }).filter(([, value]) => value !== undefined),
    ) as Record<string, string>,
    body,
  });
const patreonSignature = (secret: string, body: string): string => createHmac("md5", secret).update(body).digest("hex");
const fourthwallSignature = (secret: string, body: string): string => createHmac("sha256", secret).update(body).digest("base64");

/** What reached the store, opened, and the events an app would be sent. */
async function collected(install: Install, on = relay) {
  const { held, kept } = await on.look(install.install);
  return { bodies: held.map((row) => install.open(row.sealed)), held, kept: kept.install! };
}
async function events(install: Install, on = relay) {
  const socket = new WebSocket(`${on.url.replace("http", "ws")}/v1/events`, { headers: bearer(install) });
  const seen: unknown[] = [];
  socket.on("message", (data) => seen.push(relayMessageSchema.parse(JSON.parse(data.toString("utf8")))));
  const held = (await on.look(install.install)).held.length;
  await vi.waitFor(() => expect(seen).toHaveLength(held + 1), { timeout: 10_000, interval: 25 });
  socket.terminate();
  return seen.filter((message): message is { type: "event"; provider: string } => (message as { type: string }).type === "event");
}

/** A member as Patreon sends one, with what is personal in it. */
const PERSONAL = ["pat@private.example", "1 Private Road", "AB1 2CD", "07700 900000", "private note", "utm_source", "https://claim.example"];
const member = (id = "member-1") =>
  JSON.stringify({
    data: {
      id,
      type: "member",
      attributes: {
        full_name: "Pat",
        email: "pat@private.example",
        note: "private note",
        patron_status: "active_patron",
        currently_entitled_amount_cents: 500,
      },
      relationships: { campaign: { data: { id: "campaign-1", type: "campaign" } }, address: { data: { id: "a1", type: "address" } } },
    },
    included: [
      { id: "campaign-1", type: "campaign", attributes: { currency: "GBP" } },
      { id: "a1", type: "address", attributes: { line_1: "1 Private Road", postal_code: "AB1 2CD", phone_number: "07700 900000" } },
    ],
  });
const fourthwall = (type: string, id: string, data: unknown = {}) =>
  JSON.stringify({ id, webhookId: "wh_1", shopId: "sh_1", type, apiVersion: "V1", createdAt: "2026-12-20T10:00:00Z", testMode: false, data });
const order = (id: string) =>
  fourthwall("ORDER_PLACED", id, {
    email: "pat@private.example",
    emailMarketingOptIn: true,
    username: "Pat",
    status: "CONFIRMED",
    offers: [{ variant: { quantity: 2 } }],
    amounts: { total: { value: 30, currency: "GBP" } },
    shipping: { address: { address1: "1 Private Road", zip: "AB1 2CD", phone: "07700 900000" } },
    trackingParams: { utm_source: "x" },
    metadata: { note: "private note" },
  });

/** What Throne sends for a gift, signed at this moment. */
interface FromThrone {
  id: string;
  creator?: string;
  at?: number;
  data?: object;
}
const throneGift = ({ id, creator = "creator-1", data }: FromThrone): string =>
  JSON.stringify({
    contract_version: "1",
    event_id: id,
    event_type: "gift_purchased",
    data: {
      creator_id: creator,
      creator_username: "kettletv",
      gifter_username: "Pat",
      message: "Happy birthday!",
      item_name: "Mug",
      item_thumbnail_url: "https://pictures.throne.example/mug.png",
      price: 900,
      currency: "GBP",
      is_surprise_gift: false,
      ...data,
    },
  });
function throneHeaders(body: string, at = NOON): Record<string, string> {
  const timestamp = String(Math.floor(at / 1000));
  return { "x-signature-timestamp": timestamp, "x-signature-ed25519": sign(null, Buffer.from(`${timestamp}.${body}`), throneKeys.privateKey).toString("hex") };
}
async function throneSends(install: Install, gift: FromThrone): Promise<number> {
  const body = throneGift(gift);
  return (await send(install.link, body, throneHeaders(body, gift.at))).status;
}

describe("installs for a service", () => {
  it("knows its service, puts it on the end of the link, and keeps it when the link is changed", async () => {
    const kofi = await newInstall();
    const named = await newInstall("kofi");
    const patreon = await newInstall("patreon");
    const shop = await newInstall("fourthwall");
    expect(kofi.link).toMatch(new RegExp(`^${relay.url}/k/${kofi.install}\\.[A-Za-z0-9_-]{43}$`));
    expect(named.link).toMatch(/\/k\/[^/]+$/);
    expect(patreon.link).toMatch(new RegExp(`^${relay.url}/k/${patreon.install}\\.[A-Za-z0-9_-]{43}/patreon$`));
    expect(shop.link.endsWith("/fourthwall")).toBe(true);
    expect((await collected(kofi)).kept.service).toBeUndefined();
    expect((await collected(shop)).kept.service).toBe("fourthwall");

    const changed = relayLinkSchema.parse(await (await fetch(`${relay.url}/v1/links`, { method: "POST", headers: bearer(patreon) })).json());
    expect(changed.link).toMatch(/\/patreon$/);
    expect(changed.link).not.toBe(patreon.link);
    const refused = await fetch(`${relay.url}/v1/installs`, {
      method: "POST",
      headers: { "cf-connecting-ip": anybody(), authorization: `Twitch streamer-${++visitors}` },
      body: JSON.stringify({ publicKey: "x", service: "kofi" }),
    });
    expect(refused.status).toBe(400);
    const unknown = await fetch(`${relay.url}/v1/installs`, {
      method: "POST",
      headers: { "cf-connecting-ip": anybody(), authorization: `Twitch streamer-${++visitors}` },
      body: JSON.stringify({ publicKey: createECDH("prime256v1").generateKeys("base64url"), service: "streamlabs" }),
    });
    expect(unknown.status).toBe(400);
  });

  it("answers a link with the wrong service, or none, as one that does not exist", async () => {
    const kofi = await newInstall();
    const patreon = await newInstall("patreon");
    expect((await setKey(patreon, { secret: "s" })).status).toBe(204);
    const signed = { "x-patreon-signature": patreonSignature("s", member()), "x-patreon-event": "members:create" };
    const nothing = await fetch(`${relay.url}/k/nothing.here`, { method: "POST" });
    const none = [nothing.status, await nothing.text()];
    for (const link of [
      `${kofi.link}/patreon`,
      patreon.link.replace(/\/patreon$/, ""),
      patreon.link.replace(/patreon$/, "fourthwall"),
      `${patreon.link}/more`,
      patreon.link.replace(/patreon$/, "x"),
    ]) {
      const answer = await send(link, member(), signed);
      expect([link, answer.status, await answer.text()]).toEqual([link, ...none]);
    }
    expect((await collected(patreon)).held).toEqual([]);
    expect((await collected(kofi)).held).toEqual([]);
  });

  it("takes a webhook's key only for a signed service, with the read key, and replaces the one before", async () => {
    const kofi = await newInstall();
    const patreon = await newInstall("patreon");
    expect([(await setKey(kofi, { secret: "s" })).status, (await collected(kofi)).kept.webhookKey]).toEqual([400, undefined]);
    expect((await setKey(patreon, { secret: "s" }, relay, "A".repeat(43))).status).toBe(401);
    for (const wrong of [{}, { secret: "" }, { secret: "x".repeat(501) }, { secret: "s", more: 1 }, "not json"])
      expect((await setKey(patreon, wrong)).status).toBe(400);
    expect((await collected(patreon)).kept.webhookKey).toBeUndefined();
    expect((await setKey(patreon, { secret: "first" })).status).toBe(204);
    expect((await setKey(patreon, { secret: "second" })).status).toBe(204);
    expect((await collected(patreon)).kept.webhookKey).toBe("second");
    expect((await fetch(`${relay.url}/v1/webhook-key`, { method: "POST", headers: bearer(patreon) })).status).toBe(405);
  });
});

describe("Patreon's webhook", () => {
  it("keeps a signed member, sealed, with only the agreed parts, once, and says it came from Patreon", async () => {
    const install = await newInstall("patreon");
    await setKey(install, { secret: "the secret" });
    const body = member();
    const headers = { "x-patreon-signature": patreonSignature("the secret", body), "x-patreon-event": "members:pledge:create" };
    for (let i = 0; i < 2; i++) expect((await send(install.link, body, headers)).status).toBe(200);
    const { bodies, held, kept } = await collected(install);
    expect(bodies).toEqual([
      {
        service: "patreon",
        event: "members:pledge:create",
        memberId: "member-1",
        campaignId: "campaign-1",
        name: "Pat",
        status: "active_patron",
        entitledCents: 500,
        willPayCents: null,
        cadence: null,
        lastChargeDate: null,
        lastChargeStatus: null,
        nextChargeDate: null,
        freeTrial: null,
        gifted: null,
        tiers: [],
        currency: "GBP",
      },
    ]);
    expect(PERSONAL.filter((secret) => JSON.stringify(bodies).includes(secret))).toEqual([]);
    expect(held[0]!.sender).not.toBe("");
    expect(kept.turnedAway).toBeNull();
    expect((await events(install)).map((event) => event.provider)).toEqual(["patreon"]);
  });

  it("stores nothing unsigned or wrongly signed, says so, and counts it as turned away", async () => {
    const install = await newInstall("patreon");
    const body = member();
    const unsigned = await send(install.link, body, { "x-patreon-event": "members:create" });
    expect([unsigned.status, await unsigned.text()]).toEqual([401, "That message is not signed by the service.\n"]);
    await setKey(install, { secret: "the secret" });
    for (const headers of [
      { "x-patreon-event": "members:create" },
      { "x-patreon-event": "members:create", "x-patreon-signature": patreonSignature("another secret", body) },
      { "x-patreon-event": "members:create", "x-patreon-signature": patreonSignature("the secret", member("member-2")) },
    ])
      expect((await send(install.link, body, headers)).status).toBe(401);
    const { held, kept } = await collected(install);
    expect(held).toEqual([]);
    expect(kept.turnedAway?.count).toBe(4);
    // Signed, but not something ShowSteward can read.
    const odd = JSON.stringify({ data: { type: "campaign", id: "c" } });
    expect((await send(install.link, odd, { "x-patreon-event": "members:create", "x-patreon-signature": patreonSignature("the secret", odd) })).status).toBe(
      400,
    );
    expect((await send(install.link, body, { "x-patreon-signature": patreonSignature("the secret", body) })).status).toBe(400);
  });
});

describe("Fourthwall's webhook", () => {
  it("takes one signed with the webhook's own key, or with the app-wide key, and nothing else", async () => {
    const own = await newInstall("fourthwall");
    await setKey(own, { secret: "webhook key" });
    const body = order("weve_1");
    expect((await send(own.link, body, { "x-fourthwall-hmac-sha256": fourthwallSignature("webhook key", body) })).status).toBe(200);
    // Without FOURTHWALL_WEBHOOK_KEY, the app-wide key means nothing here.
    expect((await send(own.link, order("weve_2"), { "x-fourthwall-hmac-apps-sha256": fourthwallSignature(APP_KEY, order("weve_2")) })).status).toBe(401);

    const wide = await newInstall("fourthwall", appWide);
    expect((await send(wide.link, body, { "x-fourthwall-hmac-apps-sha256": fourthwallSignature(APP_KEY, body) })).status).toBe(200);
    expect((await send(wide.link, order("weve_3"), { "x-fourthwall-hmac-sha256": fourthwallSignature(APP_KEY, order("weve_3")) })).status).toBe(200);
    for (const headers of [{}, { "x-fourthwall-hmac-apps-sha256": fourthwallSignature("guess", body) }, { "x-fourthwall-hmac-sha256": "" }])
      expect((await send(wide.link, order("weve_4"), headers)).status).toBe(401);

    expect((await collected(own)).bodies.map((one) => one.id)).toEqual(["weve_1"]);
    expect((await collected(own)).kept.turnedAway?.count).toBe(1);
    expect((await collected(wide, appWide)).bodies.map((one) => one.id)).toEqual(["weve_1", "weve_3"]);
    expect((await collected(wide, appWide)).kept.turnedAway?.count).toBe(3);
  });

  it("keeps an order without emails, addresses, telephone numbers or tracking, once, and says it came from Fourthwall", async () => {
    const install = await newInstall("fourthwall");
    await setKey(install, { secret: "k" });
    const body = order("weve_1");
    // Fourthwall sends again with the same id; the body may differ.
    for (const again of [body, body.replace('"CONFIRMED"', '"CONFIRMED" ')])
      expect((await send(install.link, again, { "x-fourthwall-hmac-sha256": fourthwallSignature("k", again) })).status).toBe(200);
    const { bodies } = await collected(install);
    expect(bodies).toEqual([
      {
        service: "fourthwall",
        id: "weve_1",
        type: "ORDER_PLACED",
        ref: null,
        createdAt: "2026-12-20T10:00:00Z",
        testMode: false,
        name: "Pat",
        message: null,
        amount: { value: 30, currency: "GBP" },
        status: "CONFIRMED",
        count: 2,
        item: null,
        source: null,
        memberId: null,
        subscription: null,
        tierId: null,
        interval: null,
        durationSeconds: null,
        winners: null,
      },
    ]);
    expect(PERSONAL.filter((secret) => JSON.stringify(bodies).includes(secret))).toEqual([]);
    expect((await events(install)).map((event) => event.provider)).toEqual(["fourthwall"]);
  });

  it("thanks Fourthwall for a thank-you and the kinds it does not use, and keeps none of them", async () => {
    const install = await newInstall("fourthwall");
    await setKey(install, { secret: "k" });
    for (const type of ["THANK_YOU_SENT", "ORDER_UPDATED", "NEWSLETTER_SUBSCRIBED"]) {
      const body = fourthwall(type, `weve_${type}`, { email: "pat@private.example" });
      const answer = await send(install.link, body, { "x-fourthwall-hmac-sha256": fourthwallSignature("k", body) });
      expect([type, answer.status]).toEqual([type, 200]);
    }
    expect((await collected(install)).held).toEqual([]);
    // Unsigned, it is refused all the same.
    expect((await send(install.link, fourthwall("THANK_YOU_SENT", "weve_x"), {})).status).toBe(401);
  });
});

describe("Throne's webhook", () => {
  it("keeps a signed gift, sealed, with only the agreed parts, once, and says it came from Throne", async () => {
    const install = await newInstall("throne");
    expect(install.link).toMatch(/\/throne$/);
    for (let i = 0; i < 2; i++) expect(await throneSends(install, { id: "gift-1" })).toBe(200);
    const { bodies, held, kept } = await collected(install);
    expect(bodies).toEqual([
      {
        service: "throne",
        id: "gift-1",
        type: "gift_purchased",
        name: "Pat",
        message: "Happy birthday!",
        surprise: false,
        item: "Mug",
        picture: "https://pictures.throne.example/mug.png",
        cents: 900,
        currency: "GBP",
      },
    ]);
    // Whose wishlist it is can't be read either.
    expect(JSON.stringify({ held, kept })).not.toMatch(/creator-1|kettletv|Pat|Mug/);
    expect((await events(install)).map((event) => event.provider)).toEqual(["throne"]);
  });

  it("never stores what a surprise is, not even sealed", async () => {
    const install = await newInstall("throne");
    expect(await throneSends(install, { id: "gift-1", data: { is_surprise_gift: true } })).toBe(200);
    expect((await collected(install)).bodies).toMatchObject([{ surprise: true, item: null, picture: null, cents: null, currency: null }]);
  });

  it("belongs to the account of its first gift, until the link is changed, and says when it turned another's away", async () => {
    const install = await newInstall("throne");
    expect(await throneSends(install, { id: "gift-1" })).toBe(200);
    // Answered as any other, so nobody finds out whose it is by trying.
    expect(await throneSends(install, { id: "gift-2", creator: "creator-2" })).toBe(200);
    expect(await throneSends(install, { id: "gift-3" })).toBe(200);
    const before = await collected(install);
    expect(before.bodies.map(({ id }) => id)).toEqual(["gift-1", "gift-3"]);
    expect(before.kept.turnedAway).toEqual({ count: 1, at: NOON });

    const { link } = relayLinkSchema.parse(await (await fetch(`${relay.url}/v1/links`, { method: "POST", headers: bearer(install) })).json());
    const changed = { ...install, link };
    expect(await throneSends(install, { id: "gift-4" })).toBe(404);
    expect(await throneSends(changed, { id: "gift-5", creator: "creator-2" })).toBe(200);
    expect(await throneSends(changed, { id: "gift-6" })).toBe(200);
    const after = await collected(changed);
    expect(after.bodies.map(({ id }) => id)).toEqual(["gift-1", "gift-3", "gift-5"]);
    expect(after.kept.turnedAway?.count).toBe(1);
  });

  it("knows one account when the first two gifts for two of them come together", async () => {
    const install = await newInstall("throne");
    await Promise.all([throneSends(install, { id: "gift-1" }), throneSends(install, { id: "gift-2", creator: "creator-2" })]);
    const { held, kept } = await collected(install);
    expect(held).toHaveLength(1);
    expect(held[0]!.sender).toBe(kept.sender);
    expect(kept.turnedAway?.count).toBe(1);
  });

  it("stores nothing that Throne didn't sign, or signed more than a day ago by the relay's own clock, and doesn't count it", async () => {
    const install = await newInstall("throne");
    const body = throneGift({ id: "gift-1" });
    const other = generateKeyPairSync("ed25519");
    const good = throneHeaders(body);
    const byAnother = sign(null, Buffer.from(`${good["x-signature-timestamp"]}.${body}`), other.privateKey).toString("hex");
    for (const headers of [{}, { ...good, "x-signature-ed25519": byAnother }, { ...good, "x-signature-timestamp": "1" }]) {
      const answer = await send(install.link, body, headers);
      expect([answer.status, await answer.text()]).toEqual([401, "That message is not signed by the service.\n"]);
    }
    await relay.pass(install.install, 24 * HOUR);
    expect((await send(install.link, body, good)).status).toBe(200);
    await relay.pass(install.install, HOUR);
    const next = throneGift({ id: "gift-2" });
    expect((await send(install.link, next, throneHeaders(next))).status).toBe(401);
    const { bodies, kept } = await collected(install);
    expect(bodies.map(({ id }) => id)).toEqual(["gift-1"]);
    expect(kept.turnedAway).toBeNull();
  });

  it("is checked with Throne's own key where no other is given: nothing of a test's gets in", async () => {
    const install = await newInstall("throne", appWide);
    expect(await throneSends(install, { id: "gift-1" })).toBe(401);
  });

  it("thanks Throne for a kind it does not use, and refuses one it can't read or that is a byte too large", async () => {
    const install = await newInstall("throne");
    const answers = [];
    for (const body of ['{"event_id":"e","event_type":"wishlist_viewed","data":{"creator_id":"creator-1"}}', '{"event_id":"e"}', "x".repeat(64 * 1024 + 1)])
      answers.push((await send(install.link, body, throneHeaders(body))).status);
    expect(answers).toEqual([200, 400, 413]);
    const { held, kept } = await collected(install);
    // None of them was a gift, so the link is nobody's yet.
    expect([held, kept.sender]).toEqual([[], null]);
  });

  it("takes no webhook key, as Throne has one for everybody", async () => {
    const install = await newInstall("throne");
    expect([(await setKey(install, { secret: "s" })).status, (await collected(install)).kept.webhookKey]).toEqual([400, undefined]);
  });
});

describe.each([
  {
    service: "patreon",
    authorise: "/oauth2/authorize",
    query: (back: string, state: string) => ({
      response_type: "code",
      client_id: "client-id",
      redirect_uri: back,
      scope: "identity campaigns campaigns.members w:campaigns.webhook",
      state,
    }),
    tokenPath: "/api/oauth2/token",
  },
  {
    service: "fourthwall",
    authorise: "/admin/platform-apps/client-id/connect",
    query: (back: string, state: string) => ({ redirect_uri: back, state }),
    tokenPath: "/open-api/v1.0/platform/token",
  },
] as const)("signing in to $service", ({ service, authorise, query, tokenPath }) => {
  const client = { clientId: "client-id", clientSecret: "client-secret" };
  const standIn = (url: string): LocalRelayOptions => (service === "patreon" ? { patreon: { ...client, url } } : { fourthwall: { ...client, url } });
  let server: Server;
  let broker: LocalRelay;
  let asked: { path: string; type: string | undefined; agent: string | undefined; body: Record<string, string> }[] = [];
  // Another program on this PC can ask at this port before a test has said what it answers.
  let answer: { status: number; headers?: Record<string, string>; body: string } = { status: 404, body: "" };

  beforeAll(async () => {
    server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk: Buffer) => (body += chunk.toString("utf8")));
      request.on("end", () => {
        asked.push({
          path: `${request.method} ${request.url}`,
          type: request.headers["content-type"],
          agent: request.headers["user-agent"],
          body: Object.fromEntries(new URLSearchParams(body)),
        });
        response.writeHead(answer.status, { "content-type": "application/json", ...answer.headers }).end(answer.body);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    broker = await start(standIn(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
  });
  afterEach(() => void (asked = []));
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const go = async (address: string, on = broker) => {
    const response = await fetch(on.url + address, { redirect: "manual" });
    return { status: response.status, to: response.headers.get("location"), text: await response.text() };
  };
  const token = (body: unknown, on = broker): Promise<Response> =>
    fetch(`${on.url}/oauth/${service}/token`, { method: "POST", headers: { "cf-connecting-ip": anybody() }, body: JSON.stringify(body) });
  const error = async (response: Response) => [response.status, ((await response.json()) as { error: string }).error];

  it("goes to the service and comes back to the app's own port with its state, and only to this computer", async () => {
    const started = await go(`/oauth/${service}/start?port=43210&state=app.state-1`);
    expect(started.status).toBe(302);
    const there = new URL(started.to!);
    expect(there.origin + there.pathname).toBe(`http://127.0.0.1:${(server.address() as AddressInfo).port}${authorise}`);
    const state = there.searchParams.get("state")!;
    expect(state).toBe("43210.app.state-1");
    expect(Object.fromEntries(there.searchParams)).toEqual(query(`${broker.url}/oauth/${service}/return`, state));

    const back = await go(`/oauth/${service}/return?${new URLSearchParams({ code: "a code", state }).toString()}`);
    expect([back.status, back.to]).toEqual([302, `http://127.0.0.1:43210/donations/${service}?code=a+code&state=app.state-1`]);
    const denied = await go(`/oauth/${service}/return?error=access_denied&state=${state}`);
    expect(denied.to).toBe(`http://127.0.0.1:43210/donations/${service}?error=access_denied&state=app.state-1`);
    for (const wrong of ["", "43210", "80.s", "70000.s", "43210.s/../x", "evil.example.s"])
      expect((await go(`/oauth/${service}/return?${new URLSearchParams({ code: "c", state: wrong }).toString()}`)).status).toBe(400);
    for (const wrong of ["", "port=43210", "port=evil.example&state=s"]) expect((await go(`/oauth/${service}/start?${wrong}`)).status).toBe(400);
  });

  it("adds the secret to a code or a renewal, form-encoded, and passes the answer on", async () => {
    answer = { status: 200, body: '{"access_token":"t","refresh_token":"r","expires_in":300}' };
    const signedIn = await token({ code: "the-code" });
    expect([signedIn.status, await signedIn.text()]).toEqual([200, answer.body]);
    await token({ refreshToken: "the-refresh" });
    const who = { client_id: "client-id", client_secret: "client-secret" };
    const form = "application/x-www-form-urlencoded";
    expect(asked).toEqual([
      {
        path: `POST ${tokenPath}`,
        type: form,
        agent: "ShowSteward relay",
        body: { grant_type: "authorization_code", code: "the-code", ...who, redirect_uri: `${broker.url}/oauth/${service}/return` },
      },
      { path: `POST ${tokenPath}`, type: form, agent: "ShowSteward relay", body: { grant_type: "refresh_token", refresh_token: "the-refresh", ...who } },
    ]);
    answer = { status: 400, body: '{"error":"invalid_grant"}' };
    const refused = await token({ code: "used" });
    expect([refused.status, await refused.json()]).toEqual([400, { error: "invalid_grant" }]);
  });

  it("stops at a bad question, a redirect, a service that is away, and when it is not set up", async () => {
    for (const wrong of [{}, { code: "" }, { code: "c", refreshToken: "r" }, "x"]) expect(await error(await token(wrong))).toEqual([400, "bad_request"]);
    expect(asked).toEqual([]);
    answer = { status: 307, headers: { location: "/elsewhere" }, body: "" };
    expect(await error(await token({ code: "c" }))).toEqual([502, `${service}_bad_answer`]);

    const away = await start(standIn("http://127.0.0.1:9"));
    expect(await error(await token({ code: "c" }, away))).toEqual([502, `${service}_unreachable`]);
    await stop(away);
    const elsewhere = await start(standIn(`http://${service}.example`));
    for (const on of [relay, elsewhere]) {
      const page = await go(`/oauth/${service}/start?port=43210&state=s`, on);
      expect([page.status, page.to]).toEqual([503, null]);
      expect(await error(await token({ code: "c" }, on))).toEqual([503, `${service}_not_set_up`]);
    }
    await stop(elsewhere);
  });
});
