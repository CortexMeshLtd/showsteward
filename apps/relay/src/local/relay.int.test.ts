import { createDecipheriv, createECDH, createHash, hkdfSync } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RELAY_CLOSE, RELAY_LIMITS, relayInstallSchema, relayLinkSchema, relayMessageSchema, type RelayMessage } from "@showsteward/protocol";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startLocalRelay, startTwitchVoucher, type LocalRelay, type LocalRelayOptions, type Look, type TwitchVoucher } from "./index.js";

/** The real Worker in Cloudflare's own runtime, and the WebSocket client the app uses (Core's `ws`). */
interface Client {
  on(event: "message", listener: (data: Buffer) => void): void;
  on(event: "close", listener: (code: number) => void): void;
  on(event: "open" | "error", listener: (error?: Error) => void): void;
  on(event: "unexpected-response", listener: (request: unknown, response: { statusCode: number }) => void): void;
  send(text: string): void;
  close(): void;
  terminate(): void;
}
const here = path.dirname(fileURLToPath(import.meta.url));
const { WebSocket } = createRequire(path.resolve(here, "../../../../packages/core/package.json"))("ws") as {
  WebSocket: new (url: string, options: object) => Client;
};

const relays = new Set<LocalRelay>();
const cleanups: (() => void | Promise<void>)[] = [];
async function start(options?: LocalRelayOptions): Promise<LocalRelay> {
  const started = await startLocalRelay({ twitch, ...options });
  relays.add(started);
  return started;
}
async function stop(one: LocalRelay): Promise<void> {
  relays.delete(one);
  await one.stop();
}

let relay: LocalRelay;
let twitch: TwitchVoucher;
beforeAll(async () => {
  twitch = await startTwitchVoucher();
  relay = await start();
});
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
afterAll(async () => {
  for (const one of relays) await stop(one);
  await twitch.close();
});

const until = async (what: string, ready: () => boolean | Promise<boolean>, ms = 10_000): Promise<void> => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 25))) if (await ready()) return;
  throw new Error(`Waited too long for: ${what}`);
};

let visitors = 0;
/** Each from its own address, so only the tests about the limits meet them. */
const anybody = (): string => `203.0.${++visitors >> 8}.${visitors & 255}`;
const anyKey = (): string => {
  const pair = createECDH("prime256v1");
  return pair.generateKeys("base64url");
};
let streamers = 1000;
/** Each a Twitch account of its own, so only the tests about an account's share meet it. */
const anyStreamer = (): string => `${++streamers}`;
const register = async (on = relay, address = anybody(), publicKey: unknown = anyKey(), userId = anyStreamer(), service?: string): Promise<Response> =>
  fetch(`${on.url}/v1/installs`, {
    method: "POST",
    headers: { "cf-connecting-ip": address, authorization: `Twitch streamer-${userId}` },
    body: JSON.stringify({ publicKey, service }),
  });

/** An install with the app's half: what it needs to open what it is sent. */
interface Install {
  install: string;
  readKey: string;
  link: string;
  open(sealed: string): Record<string, unknown>;
}
async function newInstall(on = relay, userId = anyStreamer()): Promise<Install> {
  const pair = createECDH("prime256v1");
  pair.generateKeys();
  const made = relayInstallSchema.parse(await (await register(on, anybody(), pair.getPublicKey("base64url"), userId)).json());
  return {
    ...made,
    // Written out again here from the contract, apart from the Worker's code and the app's.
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
const bearer = (install: Install, key = install.readKey): { authorization: string } => ({ authorization: `Bearer ${install.install}.${key}` });
/** "Make a new link". */
const changeLink = async (install: Install) =>
  relayLinkSchema.parse(await (await fetch(`${relay.url}/v1/links`, { method: "POST", headers: bearer(install) })).json());

async function connect(install: Install, { on = relay, key = install.readKey } = {}) {
  const socket = new WebSocket(`${on.url.replace("http", "ws")}/v1/events`, {
    headers: bearer(install, key),
    // workerd sends its reason at once but leaves the line open, and `ws` says nothing until it has waited this long.
    closeTimeout: 500,
  });
  const messages: RelayMessage[] = [];
  const raw: string[] = [];
  const ended: { code: number | null; refused: number | null } = { code: null, refused: null };
  socket.on("message", (data) => {
    const said = data.toString("utf8");
    raw.push(said);
    if (said !== "pong") messages.push(relayMessageSchema.parse(JSON.parse(said)));
  });
  socket.on("close", (code) => (ended.code = code));
  socket.on("unexpected-response", (_request, response) => (ended.refused = response.statusCode));
  socket.on("error", () => undefined);
  cleanups.push(() => socket.terminate());
  await until("hello, or a refusal", () => messages.length > 0 || ended.refused !== null || ended.code !== null);
  const events = () => messages.filter((message) => message.type === "event");
  return {
    socket,
    ended,
    raw,
    messages,
    events,
    hello: messages[0],
    seqs: () => events().map((event) => event.seq),
    bodies: () => events().map((event) => install.open(event.sealed)),
    /** The app has learned Ko-fi's token, and says which sender is the real one. */
    trust: async (token: string) => {
      const sender = createHash("sha256").update(`${install.install}.${token}`).digest("base64url");
      socket.send(JSON.stringify({ type: "sender", sender }));
      await until("the sender to be known", async () => (await on.look(install.install)).kept.install?.sender === sender);
    },
    ack: async (seq: number) => {
      socket.send(JSON.stringify({ type: "ack", seq }));
      await until(`ack ${seq}`, async () => (await on.look(install.install)).held.every((row) => row.seq > seq));
    },
  };
}

/** A shop order as Ko-fi sends one: every field the spike saw, and what is personal in it. */
const PERSONAL = [
  "sam@private.example",
  "12 Hidden Lane",
  "AB1 2CD",
  "+44 7700 900123",
  "samdiscord#0001",
  "987654321012345678",
  "codeXYZ",
  "Large, blue",
  "ko-fi.example/home",
];
const kofi = (more: Record<string, unknown> = {}): Record<string, unknown> => ({
  verification_token: "the-token",
  message_id: "message-1",
  timestamp: "2026-12-20T10:00:00Z",
  type: "Donation",
  is_public: true,
  from_name: "Sam Lantern",
  message: "Good luck",
  amount: "3.00",
  url: "https://ko-fi.example/home",
  email: "sam@private.example",
  currency: "GBP",
  is_subscription_payment: false,
  is_first_subscription_payment: false,
  kofi_transaction_id: "00000000-1111-2222-3333-444444444444",
  shop_items: null,
  tier_name: null,
  shipping: null,
  discord_username: "samdiscord#0001",
  discord_userid: "987654321012345678",
  ...more,
});
const shopOrder = kofi({
  type: "Shop Order",
  shop_items: [{ direct_link_code: "codeXYZ", variation_name: "Large, blue", quantity: 2 }],
  shipping: { full_name: "Sam Private", street_address: "12 Hidden Lane", postal_code: "AB1 2CD", telephone: "+44 7700 900123" },
});
const post = (link: string, message: unknown, address = anybody()): Promise<Response> =>
  fetch(link, {
    method: "POST",
    headers: { "cf-connecting-ip": address },
    body: new URLSearchParams({ data: typeof message === "string" ? message : JSON.stringify(message) }),
  });
const bodies = async (install: Install): Promise<Record<string, unknown>[]> => (await relay.look(install.install)).held.map((row) => install.open(row.sealed));

/** Limits count by the clock's own minutes and days (UTC). Starts where one will not turn over halfway through. */
const roomIn = async (span: number): Promise<void> => {
  const left = span - (Date.now() % span);
  if (left < 10_000) await new Promise((resolve) => setTimeout(resolve, left + 50));
};
const roomInTheMinute = (): Promise<void> => roomIn(60_000);
const roomInTheDay = (): Promise<void> => roomIn(86_400_000);

/** What a look finds where nothing is stored. With toEqual: in toMatchObject an empty `kept` matches any. */
const nothing = { kept: {}, tables: [], alarm: null };
const storedIn = ({ kept, tables, alarm }: Look): Pick<Look, "kept" | "tables" | "alarm"> => ({ kept, tables, alarm });

describe("donations through the relay", () => {
  it("holds a donation for an app that is closed, sends the next ones at once, and deletes what the app has handled", async () => {
    const install = await newInstall();
    expect(install.link).toMatch(new RegExp(`^${relay.url}/k/${install.install}\\.[A-Za-z0-9_-]{43}$`));
    expect(install.link).not.toContain(install.readKey);

    const before = Date.now();
    expect((await post(install.link, kofi())).status).toBe(200);
    const app = await connect(install);
    expect(app.hello).toEqual({ type: "hello", protocol: 1, held: 1, missed: 0, at: expect.any(Number) as number });
    await until("the held one", () => app.events().length === 1);
    const first = app.events()[0]!;
    expect(first).toMatchObject({ seq: 1, provider: "kofi" });
    expect(first.receivedAt).toBeGreaterThanOrEqual(before);

    expect((await post(install.link, kofi({ message_id: "message-2" }))).status).toBe(200);
    await until("the live one", () => app.events().length === 2);
    expect(app.events()[1]).toMatchObject({ seq: 2 });
    expect(app.bodies()[1]).toMatchObject({ message_id: "message-2" });

    await app.ack(1);
    expect((await relay.look(install.install)).held.map((row) => row.seq)).toEqual([2]);
    await app.ack(2);
    // Numbers never start again, or a late ack could delete a donation nobody has seen.
    await post(install.link, kofi({ message_id: "message-3" }));
    await until("the third", () => app.seqs().length === 3);
    expect(app.seqs()).toEqual([1, 2, 3]);
  });

  it("sends again, in order, what the app never said it had handled", async () => {
    const install = await newInstall();
    const first = await connect(install);
    for (const id of ["a", "b", "c"]) await post(install.link, kofi({ message_id: id }));
    await until("all three", () => first.events().length === 3);
    await first.ack(1);
    first.socket.terminate();

    const second = await connect(install);
    await until("the other two", () => second.events().length === 2);
    expect(second.hello).toMatchObject({ held: 2, missed: 0 });
    expect(second.seqs()).toEqual([2, 3]);
  });

  it("ignores anything from the app that is not an ack", async () => {
    const install = await newInstall();
    await post(install.link, kofi());
    const app = await connect(install);
    for (const said of ["{", "[]", '{"type":"ack","seq":0}', '{"type":"ack","seq":"1"}', '{"type":"drop","seq":1}', "x".repeat(5000)]) app.socket.send(said);
    app.socket.send("ping");
    await until("pong", () => app.raw.includes("pong"));
    expect((await relay.look(install.install)).held).toHaveLength(1);
    expect(app.ended.code).toBeNull();
  });

  it("sleeps with the app connected, answers ping, and wakes for a donation on the same connection", async () => {
    const install = await newInstall();
    const app = await connect(install);
    const { born } = await relay.look(install.install);
    await relay.sleep(install.install);
    app.socket.send("ping");
    await until("pong", () => app.raw.includes("pong"));
    await post(install.link, kofi());
    await until("the donation", () => app.events().length === 1);
    expect((await relay.look(install.install)).born).not.toBe(born);
    await app.ack(1);
    expect(app.ended.code).toBeNull();
  });

  it("closes a connection that says more than ShowSteward ever has to, and lets the app connect again", async () => {
    const install = await newInstall();
    await post(install.link, kofi());
    const app = await connect(install);
    await until("the donation", () => app.events().length === 1);
    // 40 to begin with and 3 for the one donation it was sent. Whatever is in them counts.
    for (let i = 0; i < 43; i++) app.socket.send(i % 2 ? "x" : JSON.stringify({ type: "ack", seq: 0 }));
    app.socket.send("ping");
    await until("pong", () => app.raw.includes("pong"));
    expect(app.ended.code).toBeNull();
    // The count is in the connection, so it is still there after the object has slept.
    await relay.sleep(install.install);
    app.socket.send("x");
    await until("the connection to close", () => app.ended.code !== null);
    expect(app.ended.code).toBe(RELAY_CLOSE.tooMany);

    const again = await connect(install);
    expect(again.hello).toMatchObject({ held: 1 });
    await again.ack(1);
    expect(again.ended.code).toBeNull();
  });

  it("gives a second connection the donations and closes the first as replaced", async () => {
    const install = await newInstall();
    const first = await connect(install);
    const second = await connect(install);
    await until("the first to close", () => first.ended.code !== null);
    expect(first.ended.code).toBe(RELAY_CLOSE.replaced);
    await post(install.link, kofi());
    await until("the donation", () => second.events().length === 1);
    expect(first.events()).toHaveLength(0);
    expect(second.ended.code).toBeNull();
  });
});

describe("what the relay keeps", () => {
  it("passes on only the agreed fields, and stores nothing that can be read: no name, message, token, address or key reaches the disk", async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), "showsteward-relay-"));
    cleanups.push(() => rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
    const kept = await start({ dataDir });
    const install = await newInstall(kept);
    expect((await post(install.link, shopOrder)).status).toBe(200);

    const { held, kept: record } = await kept.look(install.install);
    expect(Object.keys(held[0]!).sort()).toEqual(["mark", "received_at", "sealed", "sender", "seq"]);
    expect(held.map((row) => install.open(row.sealed))).toEqual([
      {
        verification_token: "the-token",
        message_id: "message-1",
        timestamp: "2026-12-20T10:00:00Z",
        type: "Shop Order",
        is_public: true,
        from_name: "Sam Lantern",
        message: "Good luck",
        amount: "3.00",
        currency: "GBP",
        is_subscription_payment: false,
        is_first_subscription_payment: false,
        kofi_transaction_id: "00000000-1111-2222-3333-444444444444",
        shop_items: [{ quantity: 2 }],
      },
    ]);
    expect(Object.keys(record.install!).sort()).toEqual([
      "collectedAt",
      "id",
      "missed",
      "owner",
      "publicKey",
      "readHash",
      "sender",
      "today",
      "turnedAway",
      "writeHash",
    ]);
    // The same message again is sealed with another key, so that two copies do not even look alike.
    const twin = await newInstall(kept);
    for (const message_id of ["x", "y"]) await post(twin.link, kofi({ message_id }));
    const [one, two] = (await kept.look(twin.install)).held;
    expect(one!.sealed.slice(0, 87)).not.toBe(two!.sealed.slice(0, 87));
    expect(() => install.open(one!.sealed)).toThrow();
    await stop(kept);

    const files = readdirSync(dataDir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
    const disk = Buffer.concat(files.map((file) => readFileSync(path.join(file.parentPath, file.name))));
    expect(disk.includes(held[0]!.sealed.slice(0, 100))).toBe(true);
    const writeKey = install.link.slice(-43);
    // Each too long, or with a character base64 has not, to turn up in sealed text by chance.
    const readable = ["Sam Lantern", "Good luck", "the-token", "message-1", "Shop Order", "3.00", "verification_token", "from_name"];
    // The Twitch sign-in the install was made with, and the name on it: only the user id is kept.
    readable.push("streamer-", "streamer_");
    expect([...PERSONAL, ...readable, writeKey, install.readKey].filter((secret) => disk.includes(secret))).toEqual([]);

    // Stopping and starting again, as when Cloudflare moves it, loses nothing.
    const again = await start({ dataDir, port: kept.port });
    const app = await connect(install, { on: again });
    await until("the held one", () => app.events().length === 1);
    expect((await post(install.link, kofi({ message_id: "message-2" }))).status).toBe(200);
    await until("a new one", () => app.seqs().join() === "1,2");
    app.socket.terminate();
    await stop(again);
  });

  it("keeps the newest 200 and says how many were missed, once", async () => {
    const install = await newInstall();
    for (let i = 1; i <= RELAY_LIMITS.heldEvents + 5; i++) expect((await post(install.link, kofi({ message_id: `message-${i}` }))).status).toBe(200);
    const app = await connect(install);
    expect(app.hello).toMatchObject({ held: 200, missed: 5 });
    await until("all of them", () => app.events().length === 200);
    expect(app.seqs()).toEqual(Array.from({ length: 200 }, (_, i) => i + 6));
    expect(app.bodies()[0]).toMatchObject({ message_id: "message-6" });
    expect((await connect(install)).hello).toMatchObject({ held: 200, missed: 0 });
  });

  it("keeps a message once when Ko-fi sends it twice", async () => {
    const install = await newInstall();
    for (const message_id of ["a", "a", "b", "", ""]) expect((await post(install.link, kofi({ message_id }))).status).toBe(200);
    // Two without an id can't be told apart, so both are kept.
    expect((await bodies(install)).map((body) => body.message_id)).toEqual(["a", "b", "", ""]);
  });

  it("does not let somebody who has the link push out real donations, with one made-up token or a new one each time", async () => {
    const install = await newInstall();
    const real = Array.from({ length: 5 }, (_, i) => `real-${i}`);
    for (const message_id of real) await post(install.link, kofi({ message_id }));
    const flood = async (token: (i: number) => string): Promise<void> => {
      for (let from = 0; from < 220; from += 20)
        await Promise.all(
          Array.from({ length: 20 }, (_, i) =>
            post(install.link, kofi({ verification_token: token(from + i), message_id: `pretend-${token(from + i)}-${from + i}` })),
          ),
        );
    };
    await flood(() => "made-up");
    await flood((i) => `made-up-${i}`);
    const held = await bodies(install);
    expect(held).toHaveLength(RELAY_LIMITS.heldEvents);
    expect(held.filter((body) => body.verification_token === "the-token").map((body) => body.message_id)).toEqual(real);
    expect(new Set(held.map((body) => body.verification_token)).size).toBe(RELAY_LIMITS.heldSenders);
    expect((await connect(install)).hello).toMatchObject({ held: 200, missed: expect.any(Number) as number, turnedAway: { count: 217 } });
  });

  it("takes messages from the real sender only once the app has said who that is, and says how many it turned away", async () => {
    const install = await newInstall();
    const app = await connect(install);
    await post(install.link, kofi());
    await app.trust("the-token");
    // Answered like any other, so that nobody finds the token by trying.
    expect((await post(install.link, kofi({ verification_token: "made-up", message_id: "pretend" }))).status).toBe(200);
    await until("to hear of it", () => app.messages.some((message) => message.type === "turned-away" && message.count === 1));
    expect(app.events()).toHaveLength(1);
    app.socket.terminate();
    await until("the app to be gone", async () => (await relay.look(install.install)).sockets === 0);
    for (let i = 0; i < 3; i++) await post(install.link, kofi({ verification_token: "made-up", message_id: `${i}` }));
    await post(install.link, kofi({ message_id: "message-2" }));
    const back = await connect(install);
    expect(back.hello).toMatchObject({ held: 2, missed: 0, turnedAway: { count: 3, at: expect.any(Number) as number } });
    expect((await connect(install)).hello).not.toHaveProperty("turnedAway");

    // A new link may be for another Ko-fi page, so the sender is asked for afresh, and the app is told which messages came by the old one.
    const { link, lastSeq } = await changeLink(install);
    expect(lastSeq).toBe(2);
    await post(link, kofi({ verification_token: "another page", message_id: "message-3" }));
    expect(await bodies(install)).toHaveLength(3);
    expect(await changeLink(await newInstall())).toMatchObject({ lastSeq: 0 });
  });

  it("learns the sender once for each link: a second one said is not written, and a new link learns its own", async () => {
    const install = await newInstall();
    const app = await connect(install);
    const senderFor = (token: string): string => createHash("sha256").update(`${install.install}.${token}`).digest("base64url");
    await app.trust("the-token");
    app.socket.send(JSON.stringify({ type: "sender", sender: senderFor("another") }));
    app.socket.send("ping");
    await until("pong", () => app.raw.includes("pong"));
    expect((await relay.look(install.install)).kept.install?.sender).toBe(senderFor("the-token"));

    const { link } = await changeLink(install);
    expect((await relay.look(install.install)).kept.install?.sender).toBeNull();
    await app.trust("another page");
    await post(link, kofi({ verification_token: "another page", message_id: "theirs" }));
    await until("the new page's donation", () => app.events().length === 1);
    expect(app.bodies()[0]).toMatchObject({ message_id: "theirs" });
  });

  it("counts what one install stores in a day by the numbers used, afresh each day", async () => {
    await roomInTheDay();
    const install = await newInstall();
    await post(install.link, kofi({ message_id: "first" }));
    const { kept } = await relay.look(install.install);
    expect(kept.install?.today).toEqual({ day: Math.floor(Date.now() / 86_400_000), upTo: 50 });
    // Its account gave it a block, so there is no row for each message, and nobody is asked for each.
    await post(install.link, kofi({ message_id: "second" }));
    expect((await relay.look(install.install)).kept.install?.today).toEqual(kept.install?.today);
    await relay.pass(install.install, 24 * 60 * 60_000);
    await post(install.link, kofi({ message_id: "third" }));
    expect((await relay.look(install.install)).kept.install?.today).toEqual({ day: kept.install!.today!.day + 1, upTo: 52 });
  });

  it("makes an install only for somebody Twitch vouches for, and stores nothing for anybody else", async () => {
    const publicKey = anyKey();
    const ask = (headers: Record<string, string>, on = relay) =>
      fetch(`${on.url}/v1/installs`, { method: "POST", headers: { "cf-connecting-ip": anybody(), ...headers }, body: JSON.stringify({ publicKey }) });
    expect((await ask({})).status).toBe(401);
    expect((await ask({ authorization: `Bearer ${"a".repeat(32)}.${"A".repeat(43)}` })).status).toBe(401);
    expect((await ask({ authorization: "Twitch somebody-elses" })).status).toBe(403);
    const away = await start({ twitch: { url: "http://127.0.0.1:9", clientId: twitch.clientId } });
    expect((await ask({ authorization: "Twitch streamer-7" }, away)).status).toBe(502);
    // Made by another app than ShowSteward.
    const other = await start({ twitch: { url: twitch.url, clientId: "anotherclient" } });
    expect((await ask({ authorization: "Twitch streamer-7" }, other)).status).toBe(403);
    for (const on of [away, other]) {
      const { kept, alarm } = await on.accountLook("7");
      expect({ kept, alarm }).toEqual({ kept: {}, alarm: null });
    }
    // The sign-in itself is never kept.
    const install = await newInstall(relay, "8");
    expect(JSON.stringify([await relay.look(install.install), await relay.accountLook("8")])).not.toContain("streamer-8");
    expect((await relay.look(install.install)).kept.install?.owner).toBe("8");
  });

  it("counts all the installs of one Twitch account together, however many it makes, and nobody else's", async () => {
    await roomInTheDay();
    const [one, two, other] = [await newInstall(relay, "20"), await newInstall(relay, "20"), await newInstall()];
    const day = Math.floor(Date.now() / 86_400_000);
    // Stores what is left of the day but for one block, without sending thousands: as if earlier blocks had been handed out.
    for (const install of [one, two]) expect((await post(install.link, kofi())).status).toBe(200);
    expect((await relay.accountLook("20")).kept.today).toEqual({ day, counts: { installs: 2, messages: 100 } });
    await relay.accountSpend("20", RELAY_LIMITS.storedEachDay - 100);
    const used = await relay.look(one.install);
    for (let i = 1; i < 50; i++) await post(one.link, kofi({ message_id: `more-${i}` }));
    expect((await relay.look(one.install)).held).toHaveLength(50);
    const before = (await relay.accountLook("20")).asks;
    // Its block is used up, and the account has no more: refused, and asked about once however often it is tried.
    for (let i = 0; i < 5; i++) expect((await post(one.link, kofi({ message_id: `over-${i}` }))).status).toBe(429);
    expect((await relay.accountLook("20")).asks).toBe(before + 1);
    expect((await relay.look(one.install)).held).toHaveLength(50);
    expect((await relay.look(one.install)).kept.install?.today).toEqual(used.kept.install?.today);
    // A new install doesn't start afresh, and neither does removing one.
    const third = await newInstall(relay, "20");
    expect((await post(third.link, kofi())).status).toBe(429);
    expect((await fetch(`${relay.url}/v1/installs`, { method: "DELETE", headers: bearer(third) })).status).toBe(204);
    expect((await post((await newInstall(relay, "20")).link, kofi())).status).toBe(429);
    expect((await post(other.link, kofi())).status).toBe(200);
    // The next day it has its share again.
    for (const pass of [relay.accountPass("20", 86_400_000), relay.pass(one.install, 86_400_000)]) await pass;
    expect((await post(one.link, kofi({ message_id: "tomorrow" }))).status).toBe(200);
  });

  it("stores every one of many messages that come at once, each once", async () => {
    const install = await newInstall(relay, "21");
    const statuses = await Promise.all(Array.from({ length: 60 }, (_, i) => post(install.link, kofi({ message_id: `burst-${i % 55}` }))));
    expect(new Set(statuses.map((answer) => answer.status))).toEqual(new Set([200]));
    expect((await relay.look(install.install)).held).toHaveLength(55);
  });

  it("keeps three installs of a service for one Twitch account, the newest ones, and makes ten a day", async () => {
    await roomInTheDay();
    const made = [];
    for (let i = 0; i < 4; i++) made.push(await newInstall(relay, "22"));
    expect((await relay.accountLook("22")).kept.made?.map((one) => one.id)).toEqual(made.slice(1).map((one) => one.install));
    // The oldest is gone, with everything it held, and its app is told.
    expect(storedIn(await relay.look(made[0]!.install))).toEqual(nothing);
    expect((await post(made[0]!.link, kofi())).status).toBe(404);
    expect((await post(made[3]!.link, kofi())).status).toBe(200);
    // Another service's are counted apart.
    expect((await register(relay, anybody(), anyKey(), "22", "patreon")).status).toBe(201);
    expect((await relay.accountLook("22")).kept.made).toHaveLength(4);
    for (let i = 5; i < 10; i++) expect((await register(relay, anybody(), anyKey(), "22")).status).toBe(201);
    const refused = await register(relay, anybody(), anyKey(), "22");
    expect([refused.status, refused.headers.get("retry-after")]).toEqual([429, "3600"]);
  });

  it("forgets an account when its last install goes, at the end of the day its counts are for", async () => {
    await roomInTheDay();
    const install = await newInstall(relay, "23");
    await fetch(`${relay.url}/v1/installs`, { method: "DELETE", headers: bearer(install) });
    const left = await relay.accountLook("23");
    expect(left.kept).toEqual({ today: { day: Math.floor(Date.now() / 86_400_000), counts: { installs: 1 } } });
    expect(left.alarm).not.toBeNull();
    await relay.accountPass("23", 86_400_000);
    await until("the alarm", async () => Object.keys((await relay.accountLook("23")).kept).length === 0);
  });

  it("lets one install change its link fifty times a day", async () => {
    await roomInTheDay();
    const install = await newInstall();
    const change = () => fetch(`${relay.url}/v1/links`, { method: "POST", headers: { ...bearer(install), "cf-connecting-ip": anybody() } });
    for (let i = 0; i < RELAY_LIMITS.changesEachDay; i++) expect((await change()).status).toBe(200);
    expect((await change()).status).toBe(429);
    await relay.pass(install.install, 86_400_000);
    expect((await change()).status).toBe(200);
  });

  it("drops a donation after 72 hours by itself, and keeps a newer one", async () => {
    const install = await newInstall();
    await post(install.link, kofi({ message_id: "old" }));
    await relay.pass(install.install, RELAY_LIMITS.heldMs - 60_000);
    await post(install.link, kofi({ message_id: "new" }));
    expect(await bodies(install)).toHaveLength(2);
    await relay.pass(install.install, 60_000);
    await until("the alarm", async () => (await relay.look(install.install)).held.length === 1);
    expect(await bodies(install)).toMatchObject([{ message_id: "new" }]);
    // Counted even when the alarm dropped it, long before the app came back.
    expect((await connect(install)).hello).toMatchObject({ held: 1, missed: 1 });
  });

  it("removes an install nobody has collected from for 90 days, but not one that is connected", async () => {
    const [left, used] = [await newInstall(), await newInstall()];
    const app = await connect(used);
    for (const install of [left, used]) await relay.pass(install.install, RELAY_LIMITS.unusedMs - 60_000);
    expect((await relay.look(left.install)).kept.install).toBeDefined();
    for (const install of [left, used]) await relay.pass(install.install, 60_000);
    await until("the alarm", async () => (await relay.look(left.install)).kept.install === undefined);
    expect(storedIn(await relay.look(left.install))).toEqual(nothing);
    expect((await post(left.link, kofi())).status).toBe(404);
    expect((await connect(left)).ended.refused).toBe(401);

    await until("its alarm to be set again", async () => ((await relay.look(used.install)).alarm ?? 0) > Date.now() + RELAY_LIMITS.heldMs);
    expect((await post(used.link, kofi())).status).toBe(200);
    await until("the donation", () => app.events().length === 1);
  });

  it("removes everything when the app asks, and closes its connection", async () => {
    const install = await newInstall();
    await post(install.link, kofi());
    const app = await connect(install);
    const remove = () => fetch(`${relay.url}/v1/installs`, { method: "DELETE", headers: bearer(install) });
    expect((await remove()).status).toBe(204);
    await until("the connection to close", () => app.ended.code !== null);
    expect(app.ended.code).toBe(RELAY_CLOSE.removed);
    const after = await relay.look(install.install);
    expect(storedIn(after)).toEqual(nothing);
    expect(after).toMatchObject({ held: [], sockets: 0 });
    expect((await remove()).status).toBe(401);
    expect((await post(install.link, kofi())).status).toBe(404);
  });
});

describe("keys", () => {
  it("answers a wrong, old or swapped key exactly as it answers an address that does not exist", async () => {
    const install = await newInstall();
    const old = install.link;
    const { link } = await changeLink(install);
    expect(link).not.toBe(old);

    const said = async (response: Response) => ({
      status: response.status,
      body: await response.text(),
      headers: [...response.headers].filter(([name]) => name !== "date"),
    });
    const nowhere = await said(await post(`${relay.url}/nothing`, kofi()));
    expect(nowhere.status).toBe(404);
    const wrong = [
      old,
      `${relay.url}/k/${install.install}.${install.readKey}`,
      `${relay.url}/k/${install.install}.${"A".repeat(43)}`,
      `${relay.url}/k/${"0".repeat(32)}.${"A".repeat(43)}`,
      `${relay.url}/k/${install.install}`,
      `${link}/`,
    ];
    for (const address of wrong) expect(await said(await post(address, kofi()))).toEqual(nowhere);
    // A wrong key is not told what is wrong with the message either.
    expect(await said(await post(old, "not json"))).toEqual(nowhere);
    expect(storedIn(await relay.look("0".repeat(32)))).toEqual(nothing);

    expect((await relay.look(install.install)).held).toHaveLength(0);
    expect((await post(link, kofi())).status).toBe(200);
  });

  it("refuses a wrong read key with 401, and the link's key collects nothing", async () => {
    const install = await newInstall();
    await post(install.link, kofi());
    for (const key of [install.link.slice(-43), "A".repeat(43), "short"]) {
      const app = await connect(install, { key });
      expect([app.ended.refused, app.raw]).toEqual([401, []]);
      for (const [method, address] of [
        ["POST", "/v1/links"],
        ["DELETE", "/v1/installs"],
      ] as const)
        expect((await fetch(relay.url + address, { method, headers: bearer(install, key) })).status).toBe(401);
    }
    expect((await fetch(`${relay.url}/v1/events`)).status).toBe(401);
    expect((await fetch(`${relay.url}/v1/events`, { headers: bearer(install) })).status).toBe(426);
    expect((await relay.look(install.install)).held).toHaveLength(1);
  });

  it("makes no install without a public key that works", async () => {
    const wrong = [null, "", "A".repeat(87), anyKey().slice(1), anyKey().repeat(2), 7, `${"A".repeat(86)}=`];
    for (const publicKey of wrong) expect((await register(relay, anybody(), publicKey)).status).toBe(400);
    for (const body of ["", "{", "x".repeat(5000)]) expect((await fetch(`${relay.url}/v1/installs`, { method: "POST", body })).status).toBe(400);
  });

  it("limits new installs by address, messages by link and address, and everything by address", async () => {
    await roomInTheMinute();
    for (let i = 0; i < 5; i++) expect((await register(relay, `2001:db8:1:2::${i}`)).status).toBe(201);
    // The same home, by another of its addresses.
    expect((await register(relay, "2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd")).status).toBe(429);
    expect((await register(relay, "2001:db8:1:3::1")).status).toBe(201);

    const [busy, quiet] = [await newInstall(), await newInstall()];
    const [somebody, kofis] = [anybody(), anybody()];
    const answers = await Promise.all(Array.from({ length: 121 }, () => post(busy.link, "not json", somebody)));
    expect(answers.filter((answer) => answer.status === 429).length).toBeGreaterThan(0);
    // Somebody else's flood does not use up Ko-fi's share of the same link, nor another link's.
    expect((await post(busy.link, kofi(), kofis)).status).toBe(200);
    expect((await post(quiet.link, kofi(), somebody)).status).toBe(200);

    // A made-up address or key each time counts as the same visitor.
    const guess = (i: number): Promise<Response> => post(`${relay.url}/k/${i.toString(16).padStart(32, "0")}.${"A".repeat(43)}`, kofi(), "198.18.0.1");
    const guesses: number[] = [];
    for (let from = 0; from < 610; from += 61)
      guesses.push(...(await Promise.all(Array.from({ length: 61 }, (_, i) => guess(from + i)))).map((answer) => answer.status));
    expect(new Set(guesses)).toEqual(new Set([404, 429]));
    expect((await fetch(relay.url, { headers: { "cf-connecting-ip": "198.18.0.1" } })).status).toBe(429);
    expect((await fetch(relay.url, { headers: { "cf-connecting-ip": kofis } })).status).toBe(200);
  });
});

describe("messages that are not quite Ko-fi's", () => {
  it("refuses what it cannot use, and never with a fault of its own", async () => {
    const install = await newInstall();
    const { link } = install;
    expect((await fetch(link)).status).toBe(405);
    expect((await fetch(link, { method: "POST" })).status).toBe(400);
    expect((await fetch(link, { method: "POST", body: JSON.stringify(kofi()) })).status).toBe(400);
    for (const wrong of ["", "null", "[]", '"text"', "{", "{}", kofi({ amount: {} }), kofi({ message_id: undefined }), kofi({ verification_token: 5 })])
      expect((await post(link, wrong)).status).toBe(400);

    // Sent in pieces, with no length given: only counting what arrives can stop it. One byte over, and no more: the
    // relay answers as soon as it has counted past the limit, and anything sent after that would still be unread when
    // it closes the connection, which then ends with a reset that can reach this end before the answer (ECONNRESET).
    let sent = 0;
    const tooLong = new ReadableStream<Uint8Array>({
      pull(controller) {
        const piece = sent === 0 ? "data=" : "x".repeat(Math.min(16 * 1024, RELAY_LIMITS.maxBodyBytes + 1 - sent));
        sent += piece.length;
        controller.enqueue(new TextEncoder().encode(piece));
        if (sent > RELAY_LIMITS.maxBodyBytes) controller.close();
      },
    });
    expect((await fetch(link, { method: "POST", body: tooLong, duplex: "half" })).status).toBe(413);
    expect(sent).toBe(RELAY_LIMITS.maxBodyBytes + 1);
    expect((await relay.look(install.install)).held).toHaveLength(0);
  });

  it("keeps a donation whose extras are odd, without the odd parts", async () => {
    const install = await newInstall();
    const odd = kofi({
      message: "m".repeat(9000),
      from_name: "n".repeat(500),
      currency: "a currency nobody has",
      tier_name: 7,
      is_public: "no",
      shop_items: [{ quantity: "2" }, "x", { quantity: 3 }],
    });
    expect((await post(install.link, odd)).status).toBe(200);
    const [stored] = await bodies(install);
    expect(stored).toMatchObject({ message: "m".repeat(8000), from_name: "n".repeat(400), is_public: false });
    expect(stored!.shop_items).toEqual([{ quantity: 1 }, { quantity: 1 }, { quantity: 3 }]);
    expect(Object.keys(stored!)).not.toEqual(expect.arrayContaining(["currency"]));
    expect(Object.keys(stored!)).not.toEqual(expect.arrayContaining(["tier_name"]));
  });
});

describe("other visitors", () => {
  it("shows a line of text, and lets no web page read an answer", async () => {
    const home = await fetch(relay.url, { headers: { origin: "https://example.com" } });
    expect([home.status, home.headers.get("content-type")]).toEqual([200, "text/plain; charset=utf-8"]);
    expect(home.headers.get("strict-transport-security")).toBe("max-age=31536000");
    expect((await fetch(`${relay.url}/nothing`)).headers.get("strict-transport-security")).toBe("max-age=31536000");
    const asked = await fetch(`${relay.url}/v1/links`, {
      method: "OPTIONS",
      headers: { origin: "https://example.com", "access-control-request-method": "POST" },
    });
    expect(asked.status).toBe(405);
    for (const answer of [home, asked]) expect([...answer.headers.keys()].filter((name) => name.startsWith("access-control"))).toEqual([]);
  });

  it("has every kind of Cloudflare log off in what would go online", () => {
    const wrangler = createRequire(path.resolve(here, "../../package.json"))("wrangler") as {
      unstable_readConfig(this: void, args: { config: string }): Record<string, unknown>;
    };
    const config = wrangler.unstable_readConfig({ config: path.resolve(here, "../../wrangler.jsonc") });
    expect(config).toMatchObject({
      observability: { enabled: false, issues: { enabled: false }, logs: { enabled: false, invocation_logs: false }, traces: { enabled: false } },
      logpush: false,
      send_metrics: false,
      workers_dev: false,
      preview_urls: false,
    });
    expect(config.tail_consumers ?? []).toEqual([]);
  });
});

describe("signing in to Tiltify", () => {
  const tiltify = { clientId: "client-id", clientSecret: "client-secret" };
  let server: Server;
  let broker: LocalRelay;
  let asked: { path: string; type: string | undefined; body: unknown }[] = [];
  // Another program on this PC can ask at this port before a test has said what it answers.
  let answer: { status: number; headers?: Record<string, string>; body: string } = { status: 404, body: "" };

  beforeAll(async () => {
    server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk: Buffer) => (body += chunk.toString("utf8")));
      request.on("end", () => {
        asked.push({ path: `${request.method} ${request.url}`, type: request.headers["content-type"], body: JSON.parse(body || "null") });
        response.writeHead(answer.status, { "content-type": "application/json", ...answer.headers }).end(answer.body);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    broker = await start({ tiltify: { ...tiltify, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` } });
  });
  afterEach(() => void (asked = []));
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const go = async (address: string, on = broker) => {
    const response = await fetch(on.url + address, { redirect: "manual" });
    return { status: response.status, to: response.headers.get("location"), text: await response.text() };
  };
  const token = (body: unknown, on = broker): Promise<Response> =>
    fetch(`${on.url}/oauth/tiltify/token`, { method: "POST", headers: { "cf-connecting-ip": `198.51.100.${++visitors}` }, body: JSON.stringify(body) });

  it("goes to Tiltify and comes back to the app's own port with its state", async () => {
    const start = await go("/oauth/tiltify/start?port=43210&state=app.state-1_~");
    expect(start.status).toBe(302);
    const there = new URL(start.to!);
    expect(there.origin + there.pathname).toBe(`http://127.0.0.1:${(server.address() as AddressInfo).port}/oauth/authorize`);
    const state = there.searchParams.get("state")!;
    expect(Object.fromEntries(there.searchParams)).toEqual({
      client_id: "client-id",
      redirect_uri: `${broker.url}/oauth/tiltify/return`,
      response_type: "code",
      state,
    });

    const back = await go(`/oauth/tiltify/return?${new URLSearchParams({ code: "a code&x=1", state }).toString()}`);
    expect([back.status, back.to]).toEqual([302, "http://127.0.0.1:43210/donations/tiltify?code=a+code%26x%3D1&state=app.state-1_%7E"]);
    const said = await go(`/oauth/tiltify/return?error=access_denied&error_description=No&state=${state}`);
    expect(said.to).toBe("http://127.0.0.1:43210/donations/tiltify?error=access_denied&state=app.state-1_%7E");
  });

  it("only ever comes back to this computer", async () => {
    for (const state of [
      "",
      "43210",
      "80.s",
      "70000.s",
      "43210.",
      "43210@evil.example.s",
      "43210.s/../x",
      "evil.example.s",
      "043210.s",
      "43210.s?x=1",
      "43210.s\r\nx: y",
    ]) {
      const back = await go(`/oauth/tiltify/return?${new URLSearchParams({ code: "c", state }).toString()}`);
      expect([state, back.status, back.to]).toEqual([state, 400, null]);
    }
    expect((await go("/oauth/tiltify/return?state=43210.s")).status).toBe(400);
    expect((await go("/oauth/tiltify/return?state=43210.s&error=%3Cscript%3E")).to).toBe("http://127.0.0.1:43210/donations/tiltify?error=server_error&state=s");
    for (const query of ["", "port=43210", "state=s", "port=evil.example&state=s", "port=99999&state=s", "port=43210&state=a%20b"])
      expect((await go(`/oauth/tiltify/start?${query}`)).status).toBe(400);
  });

  it("adds the secret to a code or a renewal and passes Tiltify's answer on", async () => {
    answer = { status: 200, body: '{"access_token":"t","refresh_token":"r","expires_in":7200}' };
    const signedIn = await token({ code: "the-code" });
    expect([signedIn.status, await signedIn.text()]).toEqual([200, answer.body]);
    await token({ refreshToken: "the-refresh" });
    const who = { client_id: "client-id", client_secret: "client-secret" };
    expect(asked).toEqual([
      {
        path: "POST /oauth/token",
        type: "application/json",
        body: { grant_type: "authorization_code", ...who, redirect_uri: `${broker.url}/oauth/tiltify/return`, code: "the-code" },
      },
      { path: "POST /oauth/token", type: "application/json", body: { grant_type: "refresh_token", ...who, refresh_token: "the-refresh" } },
    ]);

    answer = { status: 401, body: '{"error":"invalid_grant"}' };
    const refused = await token({ code: "used" });
    expect([refused.status, await refused.json()]).toEqual([401, { error: "invalid_grant" }]);
  });

  it("stops at a bad question, a huge answer, a redirect, and a Tiltify that is away", async () => {
    const error = async (response: Response) => [response.status, ((await response.json()) as { error: string }).error];
    for (const wrong of [{}, { code: "" }, { code: "c", refreshToken: "r" }, { code: "c", client_id: "other" }, "x", { code: "c".repeat(20_000) }])
      expect(await error(await token(wrong))).toEqual([400, "bad_request"]);
    expect(asked).toEqual([]);

    answer = { status: 200, body: `{"x":"${"x".repeat(100_000)}"}` };
    expect(await error(await token({ code: "c" }))).toEqual([502, "tiltify_bad_answer"]);
    answer = { status: 307, headers: { location: "/elsewhere" }, body: "" };
    expect(await error(await token({ code: "c" }))).toEqual([502, "tiltify_bad_answer"]);
    expect(asked.map((one) => one.path)).toEqual(["POST /oauth/token", "POST /oauth/token"]);

    const away = await start({ tiltify: { ...tiltify, url: "http://127.0.0.1:9" } });
    expect(await error(await token({ code: "c" }, away))).toEqual([502, "tiltify_unreachable"]);
    await stop(away);
  });

  it("says so when it is not set up, and refuses a stand-in that is not on this computer", async () => {
    const elsewhere = await start({ tiltify: { ...tiltify, url: "http://tiltify.example" } });
    for (const on of [relay, elsewhere]) {
      const page = await go("/oauth/tiltify/start?port=43210&state=s", on);
      expect([page.status, page.to]).toEqual([503, null]);
      expect(page.text).toContain("not set up yet");
      const refused = await token({ code: "c" }, on);
      expect([refused.status, await refused.json()]).toMatchObject([503, { error: "tiltify_not_set_up" }]);
    }
    await stop(elsewhere);
  });
});

describe("signing in to Streamlabs (decision record 65)", () => {
  const streamlabs = { clientId: "sl-client-id", clientSecret: "sl-client-secret" };
  let server: Server;
  let broker: LocalRelay;
  let asked: { path: string; type: string | undefined; body: unknown }[] = [];
  let answer: { status: number; headers?: Record<string, string>; body: string };

  beforeAll(async () => {
    server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk: Buffer) => (body += chunk.toString("utf8")));
      request.on("end", () => {
        asked.push({ path: `${request.method} ${request.url}`, type: request.headers["content-type"], body: JSON.parse(body || "null") });
        response.writeHead(answer.status, { "content-type": "application/json", ...answer.headers }).end(answer.body);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    broker = await start({ streamlabs: { ...streamlabs, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` } });
  });
  afterEach(() => void (asked = []));
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const go = async (address: string, on = broker) => {
    const response = await fetch(on.url + address, { redirect: "manual" });
    return { status: response.status, to: response.headers.get("location"), text: await response.text() };
  };
  const token = (body: unknown, on = broker): Promise<Response> =>
    fetch(`${on.url}/oauth/streamlabs/token`, { method: "POST", headers: { "cf-connecting-ip": `198.51.101.${++visitors}` }, body: JSON.stringify(body) });

  it("goes to Streamlabs asking only for the socket token, and comes back to the app's own port with its state", async () => {
    const start = await go("/oauth/streamlabs/start?port=43210&state=app.state-1_~");
    expect(start.status).toBe(302);
    const there = new URL(start.to!);
    expect(there.origin + there.pathname).toBe(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v2.0/authorize`);
    const state = there.searchParams.get("state")!;
    expect(state).toBe("43210.app.state-1_~");
    expect(Object.fromEntries(there.searchParams)).toEqual({
      client_id: "sl-client-id",
      redirect_uri: `${broker.url}/oauth/streamlabs/return`,
      response_type: "code",
      scope: "socket.token",
      state,
    });

    const back = await go(`/oauth/streamlabs/return?${new URLSearchParams({ code: "a code&x=1", state }).toString()}`);
    expect([back.status, back.to]).toEqual([302, "http://127.0.0.1:43210/donations/streamlabs?code=a+code%26x%3D1&state=app.state-1_%7E"]);
    const said = await go(`/oauth/streamlabs/return?error=access_denied&error_description=No&state=${state}`);
    expect(said.to).toBe("http://127.0.0.1:43210/donations/streamlabs?error=access_denied&state=app.state-1_%7E");
  });

  it("only ever comes back to this computer, and only by GET", async () => {
    for (const state of ["", "43210", "80.s", "70000.s", "43210.", "43210@evil.example.s", "43210.s/../x", "evil.example.s", "43210.s\r\nx: y"]) {
      const back = await go(`/oauth/streamlabs/return?${new URLSearchParams({ code: "c", state }).toString()}`);
      expect([state, back.status, back.to]).toEqual([state, 400, null]);
    }
    expect((await go("/oauth/streamlabs/return?state=43210.s&error=%3Cscript%3E")).to).toBe(
      "http://127.0.0.1:43210/donations/streamlabs?error=server_error&state=s",
    );
    for (const query of ["", "port=43210", "state=s", "port=99999&state=s", "port=43210&state=a%20b"])
      expect((await go(`/oauth/streamlabs/start?${query}`)).status).toBe(400);
    expect((await fetch(`${broker.url}/oauth/streamlabs/start?port=43210&state=s`, { method: "POST" })).status).toBe(405);
    expect((await fetch(`${broker.url}/oauth/streamlabs/token`)).status).toBe(405);
    expect((await go("/oauth/streamlabs/elsewhere")).status).toBe(404);
  });

  it("adds the secret to a code or a renewal, as JSON, and passes Streamlabs' answer on", async () => {
    answer = { status: 200, body: '{"access_token":"t","refresh_token":"r","token_type":"Bearer","expires_in":3600}' };
    const signedIn = await token({ code: "the-code" });
    expect([signedIn.status, await signedIn.text()]).toEqual([200, answer.body]);
    await token({ refreshToken: "the-refresh" });
    const who = { client_id: "sl-client-id", client_secret: "sl-client-secret" };
    expect(asked).toEqual([
      {
        path: "POST /api/v2.0/token",
        type: "application/json",
        body: { grant_type: "authorization_code", ...who, redirect_uri: `${broker.url}/oauth/streamlabs/return`, code: "the-code" },
      },
      { path: "POST /api/v2.0/token", type: "application/json", body: { grant_type: "refresh_token", ...who, refresh_token: "the-refresh" } },
    ]);
    answer = { status: 401, body: '{"error":"invalid_grant"}' };
    const refused = await token({ code: "used" });
    expect([refused.status, await refused.json()]).toEqual([401, { error: "invalid_grant" }]);
  });

  it("stops at a bad question, a huge answer, a redirect, and a Streamlabs that is away", async () => {
    const error = async (response: Response) => [response.status, ((await response.json()) as { error: string }).error];
    for (const wrong of [{}, { code: "" }, { code: "c", refreshToken: "r" }, { code: "c", client_secret: "mine" }, "x", { code: "c".repeat(20_000) }])
      expect(await error(await token(wrong))).toEqual([400, "bad_request"]);
    expect(asked).toEqual([]);
    answer = { status: 200, body: `{"x":"${"x".repeat(100_000)}"}` };
    expect(await error(await token({ code: "c" }))).toEqual([502, "streamlabs_bad_answer"]);
    answer = { status: 302, headers: { location: "https://elsewhere.example/" }, body: "" };
    expect(await error(await token({ code: "c" }))).toEqual([502, "streamlabs_bad_answer"]);
    const away = await start({ streamlabs: { ...streamlabs, url: "http://127.0.0.1:9" } });
    expect(await error(await token({ code: "c" }, away))).toEqual([502, "streamlabs_unreachable"]);
    await stop(away);
  });

  it("says so when it is not set up, and refuses a stand-in that is not on this computer", async () => {
    const elsewhere = await start({ streamlabs: { ...streamlabs, url: "http://streamlabs.example" } });
    for (const on of [relay, elsewhere]) {
      const page = await go("/oauth/streamlabs/start?port=43210&state=s", on);
      expect([page.status, page.to]).toEqual([503, null]);
      expect(page.text).toContain("not set up yet");
      const refused = await token({ code: "c" }, on);
      expect([refused.status, await refused.json()]).toMatchObject([503, { error: "streamlabs_not_set_up" }]);
    }
    await stop(elsewhere);
  });
});
