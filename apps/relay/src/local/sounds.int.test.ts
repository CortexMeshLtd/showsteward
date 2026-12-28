import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { RELAY_LIMITS } from "@showsteward/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startLocalRelay, type LocalRelay } from "./index.js";

/**
 * The list page of a channel's sounds (decision record 66, SP-01 and SP-02) on the real Worker, in
 * Cloudflare's own runtime, with a stand-in for Twitch's id.twitch.tv on this computer.
 */
const CLIENT = "showstewardclientid0000000000";
/** Twitch's own answers to /oauth2/validate, by token. */
const TOKENS: Record<string, { client_id: string; login: string; user_id: string; scopes?: string[] }> = {
  "tok-monkey": { client_id: CLIENT, login: "comedymonkey", user_id: "1" },
  "tok-monkey-2": { client_id: CLIENT, login: "comedymonkey", user_id: "1" },
  // Whoever Twitch gave the name to after its first owner let it go.
  "tok-monkey-next": { client_id: CLIENT, login: "comedymonkey", user_id: "2" },
  "tok-owl": { client_id: CLIENT, login: "mossy_owl", user_id: "3" },
  "tok-other-app": { client_id: "anotherappsclientid0000000000", login: "comedymonkey", user_id: "1" },
  "tok-escape": { client_id: CLIENT, login: "escapee", user_id: "4" },
  "tok-old": { client_id: CLIENT, login: "oldtimer", user_id: "5" },
  // From the mod view page's sign-in, which is ShowSteward's too.
  "tok-page": { client_id: CLIENT, login: "comedymonkey", user_id: "1", scopes: ["openid", "user:read:moderated_channels"] },
};

let twitch: Server;
const asked: string[] = [];
const relays: LocalRelay[] = [];
let relay: LocalRelay;

beforeAll(async () => {
  twitch = createServer((request, response) => {
    const token = /^OAuth (.+)$/.exec(request.headers.authorization ?? "")?.[1] ?? "";
    asked.push(`${request.method} ${request.url} ${token}`);
    const known = request.method === "GET" && request.url === "/oauth2/validate" ? TOKENS[token] : undefined;
    if (!known) return void response.writeHead(401, { "content-type": "application/json" }).end('{"status":401,"message":"invalid access token"}');
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ scopes: [], ...known, expires_in: 3600 }));
  });
  await new Promise<void>((resolve) => twitch.listen(0, "127.0.0.1", resolve));
  relay = await start({ url: `http://127.0.0.1:${(twitch.address() as AddressInfo).port}`, clientId: CLIENT });
});
afterAll(async () => {
  for (const one of relays) await one.stop();
  await new Promise<void>((resolve) => twitch.close(() => resolve()));
});

async function start(stand?: { url: string; clientId: string }): Promise<LocalRelay> {
  const started = await startLocalRelay(stand ? { twitch: stand } : {});
  relays.push(started);
  return started;
}

let visitors = 0;
/** Each from its own address, so no test meets the limits. */
const anybody = (): string => `192.0.2.${++visitors}`;
/** Limits count by the clock's own minutes. Starts where one will not turn over halfway through. */
const roomInTheMinute = async (): Promise<void> => {
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 10_000) await new Promise((resolve) => setTimeout(resolve, left + 50));
};

interface List {
  channel: string;
  title: string;
  picture?: string | null;
  on: boolean;
  sounds: { name: string; video: boolean; waitSeconds: number }[];
  at: number;
}
const listOf = (channel: string, names: string[], title = channel): List => ({
  channel,
  title,
  on: true,
  /** #bonk is a video that waits 45 s, #tada has no wait, the rest wait 30 s. */
  sounds: names.map((name) => ({ name, video: name === "bonk", waitSeconds: name === "bonk" ? 45 : name === "tada" ? 0 : 30 })),
  at: 1_766_400_000_000,
});

const put = (body: unknown, authorization?: string, on = relay, address = anybody()): Promise<Response> =>
  fetch(`${on.url}/v1/sounds`, {
    method: "PUT",
    headers: { "cf-connecting-ip": address, "content-type": "application/json", ...(authorization && { authorization }) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const remove = (authorization?: string, on = relay, address = anybody()): Promise<Response> =>
  fetch(`${on.url}/v1/sounds`, { method: "DELETE", headers: { "cf-connecting-ip": address, ...(authorization && { authorization }) } });
const page = async (channel: string, on = relay) => {
  const response = await fetch(`${on.url}/sounds/${channel}`, { headers: { "cf-connecting-ip": anybody() } });
  return { status: response.status, headers: response.headers, html: await response.text() };
};
/** A page with its nonce taken out, to compare two answers. */
const withoutNonce = (html: string): string => html.replaceAll(/nonce="[^"]+"/g, 'nonce=""');

/** Claims the channel's page with a Twitch token and answers the key. */
async function claim(list: List, token: string, on = relay): Promise<string> {
  const answer = await put(list, `Twitch ${token}`, on);
  expect(answer.status).toBe(201);
  const { key } = (await answer.json()) as { key: string };
  expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
  return key;
}
const bearer = (channel: string, key: string): string => `Bearer ${channel}.${key}`;

describe("the list page of sounds", () => {
  it("is claimed with the streamer's Twitch sign-in, and then shows the names A to Z", async () => {
    const key = await claim(listOf("comedymonkey", ["tada", "airhorn", "bonk"], "ComedyMonkey"), "tok-monkey");
    expect(asked.at(-1)).toBe("GET /oauth2/validate tok-monkey");

    const shown = await page("comedymonkey");
    expect(shown.status).toBe(200);
    expect(shown.html).toContain("<h1>ComedyMonkey's sounds</h1>");
    expect(shown.html).toContain("3 sounds anyone in chat can play");
    expect(shown.html).toContain('<span id="changed"> · Changed just now</span>');
    const names = [...shown.html.matchAll(/<b>#([a-z0-9-]+)<\/b>/g)].map((match) => match[1]);
    expect(names).toEqual(["airhorn", "bonk", "tada"]);
    expect(shown.html).toMatch(/<b>#bonk<\/b><span class="kind"><svg[^]*?<\/svg> video · waits 45 s<\/span>/);
    expect(shown.html).toContain('<b>#airhorn</b><span class="kind">waits 30 s</span>');
    expect(shown.html).toContain('<b>#tada</b><span class="copied"');
    expect(shown.html).toContain("Type one at the start of a message in ComedyMonkey's chat on Twitch to play it");
    expect(shown.html).toContain('href="https://www.twitch.tv/comedymonkey"');
    expect(shown.html).not.toMatch(/—/);

    // What is kept: the list and a hash of the key. Never the key, never the token.
    const look = await relay.soundsLook("comedymonkey");
    expect(look.kept.page?.keyHash).toBe(createHash("sha256").update(key).digest("hex"));
    expect(look.kept.page?.list).toEqual(listOf("comedymonkey", ["tada", "airhorn", "bonk"], "ComedyMonkey"));
    expect(JSON.stringify(look)).not.toContain(key);
    expect(JSON.stringify(look)).not.toContain("tok-monkey");
  });

  it("is kept for a day by the visitor's browser alone, and asks for nothing while it is open", async () => {
    const key = await claim(listOf("comedymonkey", ["airhorn"]), "tok-monkey");
    const shown = await page("comedymonkey");
    expect(shown.headers.get("cache-control")).toBe("private, max-age=86400");
    expect(shown.html).not.toMatch(/fetch\(|setInterval|location\.reload/);
    // What would hide the list for a day is never kept: off for now, nothing to play, and no page.
    for (const list of [{ ...listOf("comedymonkey", ["airhorn"]), on: false }, listOf("comedymonkey", [])]) {
      expect((await put(list, bearer("comedymonkey", key))).status).toBe(204);
      expect((await page("comedymonkey")).headers.get("cache-control")).toBe("no-store");
    }
    expect((await page("nobodyhere")).headers.get("cache-control")).toBe("no-store");
  });

  it("is sent with headers that let nothing else run", async () => {
    await claim(listOf("comedymonkey", ["airhorn"]), "tok-monkey");
    for (const shown of [await page("comedymonkey"), await page("nobodyhere")]) {
      const policy = shown.headers.get("content-security-policy") ?? "";
      const nonce = /script-src 'nonce-([^']+)'/.exec(policy)?.[1];
      expect(nonce).toBeTruthy();
      expect(policy).toContain("default-src 'none'");
      expect(policy).not.toContain("unsafe");
      expect(policy).toContain("frame-ancestors 'none'");
      expect(shown.headers.get("content-type")).toBe("text/html; charset=utf-8");
      expect(policy).not.toContain("connect-src");
      expect(shown.headers.get("x-robots-tag")).toBe("noindex");
      expect(shown.headers.get("referrer-policy")).toBe("no-referrer");
      expect(shown.headers.get("set-cookie")).toBeNull();
      // One script and one style, each with this answer's nonce; nothing loaded from anywhere.
      expect(shown.html.match(/<script/g)).toHaveLength(1);
      expect(shown.html).toContain(`<script nonce="${nonce}">`);
      expect(shown.html).toContain(`<style nonce="${nonce}">`);
      expect(shown.html).not.toMatch(/\ssrc=|<link|style="/);
    }
    // A new nonce each time.
    const [first, second] = [await page("comedymonkey"), await page("comedymonkey")];
    expect(first.headers.get("content-security-policy")).not.toBe(second.headers.get("content-security-policy"));
  });

  it("is replaced by each list sent with its key, without asking Twitch again", async () => {
    const key = await claim(listOf("comedymonkey", ["airhorn"]), "tok-monkey");
    const before = asked.length;
    const answer = await put(listOf("comedymonkey", ["oof", "rimshot"]), bearer("comedymonkey", key));
    expect(answer.status).toBe(204);
    expect(asked.length).toBe(before);
    const shown = await page("comedymonkey");
    expect([...shown.html.matchAll(/<b>#([a-z0-9-]+)<\/b>/g)].map((match) => match[1])).toEqual(["oof", "rimshot"]);
  });

  it("says how long ago it changed, by the relay's clock", async () => {
    await claim(listOf("oldtimer", ["airhorn"]), "tok-old");
    await relay.soundsPass("oldtimer", 5 * 60_000 + 1000);
    expect((await page("oldtimer")).html).toContain("Changed 5 minutes ago");
    await relay.soundsPass("oldtimer", 3 * 60 * 60_000);
    expect((await page("oldtimer")).html).toContain("Changed 3 hours ago");
  });

  it("is deleted when nobody has sent it for 90 days", async () => {
    await claim(listOf("oldtimer", ["airhorn"]), "tok-old");
    const look = await relay.soundsLook("oldtimer");
    expect(look.alarm).not.toBeNull();
    await relay.soundsPass("oldtimer", RELAY_LIMITS.unusedMs - 60_000);
    expect((await page("oldtimer")).status).toBe(200);
    await relay.soundsPass("oldtimer", 60_000);
    for (const end = Date.now() + 10_000; Date.now() < end && (await relay.soundsLook("oldtimer")).kept.page;)
      await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await relay.soundsLook("oldtimer")).toMatchObject({ alarm: null });
    expect((await relay.soundsLook("oldtimer")).kept).toEqual({});
    expect((await page("oldtimer")).status).toBe(404);
  });

  it("asks who it is again after 30 days: the key changes nothing then, the list stays up, and it can still be taken down", async () => {
    const key = await claim(listOf("oldtimer", ["airhorn"]), "tok-old");
    await relay.soundsPass("oldtimer", RELAY_LIMITS.pageKeyMs - 60_000);
    expect((await put(listOf("oldtimer", ["oof"]), bearer("oldtimer", key))).status).toBe(204);
    await relay.soundsPass("oldtimer", 60_000);
    expect((await put(listOf("oldtimer", ["tada"]), bearer("oldtimer", key))).status).toBe(401);
    expect((await page("oldtimer")).html).toContain("<b>#oof</b>");
    const next = await claim(listOf("oldtimer", ["tada"]), "tok-old");
    expect((await put(listOf("oldtimer", ["rimshot"]), bearer("oldtimer", next))).status).toBe(204);
    await relay.soundsPass("oldtimer", RELAY_LIMITS.pageKeyMs);
    expect((await remove(bearer("oldtimer", next))).status).toBe(204);
  });

  it("starts afresh for another Twitch account that has the name now", async () => {
    const before = await claim(listOf("comedymonkey", ["airhorn"]), "tok-monkey");
    expect((await relay.soundsLook("comedymonkey")).kept.page?.channelId).toBe("1");
    const now = await claim(listOf("comedymonkey", ["oof"]), "tok-monkey-next");
    expect((await relay.soundsLook("comedymonkey")).kept.page?.channelId).toBe("2");
    expect((await put(listOf("comedymonkey", ["airhorn"]), bearer("comedymonkey", before))).status).toBe(401);
    expect((await remove(bearer("comedymonkey", before))).status).toBe(401);
    expect((await put(listOf("comedymonkey", ["oof"]), bearer("comedymonkey", now))).status).toBe(204);
  });

  it("lets one address read 20 lists a minute, guesses at names too, and wakes no channel's page for more", async () => {
    const key = await claim(listOf("comedymonkey", ["airhorn"]), "tok-monkey");
    await roomInTheMinute();
    const [busy, other] = [anybody(), anybody()];
    const read = (channel: string, address = busy): Promise<Response> => fetch(`${relay.url}/sounds/${channel}`, { headers: { "cf-connecting-ip": address } });
    const names = ["comedymonkey", "nobodyhere", "Not%20a%20channel"];
    for (let i = 0; i < 20; i++) expect((await read(names[i % 3]!)).status).toBe(i % 3 === 0 ? 200 : 404);

    const { reads } = await relay.soundsLook("comedymonkey");
    const refused = await read("comedymonkey");
    expect([refused.status, refused.headers.get("retry-after"), refused.headers.get("cache-control")]).toEqual([429, "60", "no-store"]);
    expect(refused.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const html = await refused.text();
    expect(html).toContain("<h2>Too many lists were opened from here</h2><p>Try again in a minute.</p>");
    expect(html).not.toContain("#airhorn");
    // The same words for a name nobody has, so the limit says nothing about who uses ShowSteward.
    expect(withoutNonce(await (await read("nobodyhere")).text())).toBe(withoutNonce(html));
    expect((await relay.soundsLook("comedymonkey")).reads).toBe(reads);
    expect((await read("comedymonkey", other)).status).toBe(200);

    // It is for reading lists alone: the mod view, a donation and ShowSteward's own list go on from the same address.
    const from = { headers: { "cf-connecting-ip": busy } };
    expect((await fetch(`${relay.url}/mods`, from)).status).toBe(200);
    expect((await fetch(`${relay.url}/v1/mods/channels`, from)).status).toBe(401);
    expect((await fetch(`${relay.url}/k/${"0".repeat(32)}.${"A".repeat(43)}`, { method: "POST", ...from })).status).toBe(404);
    expect((await put(listOf("comedymonkey", ["oof"]), bearer("comedymonkey", key), relay, busy)).status).toBe(204);
  });

  it("lets one address send or remove 10 lists a minute, more than ShowSteward ever does", async () => {
    const key = await claim(listOf("comedymonkey", ["airhorn"]), "tok-monkey");
    await roomInTheMinute();
    const busy = anybody();
    // Wrong keys count as right ones do.
    for (let i = 0; i < 9; i++) expect((await put(listOf("comedymonkey", ["hacked"]), bearer("comedymonkey", "x".repeat(43)), relay, busy)).status).toBe(401);
    expect((await remove(bearer("comedymonkey", "x".repeat(43)), relay, busy)).status).toBe(401);
    const refused = await put(listOf("comedymonkey", ["oof"]), bearer("comedymonkey", key), relay, busy);
    expect([refused.status, refused.headers.get("retry-after")]).toEqual([429, "60"]);
    expect((await remove(bearer("comedymonkey", key), relay, busy)).status).toBe(429);
    expect((await put(listOf("comedymonkey", ["oof"]), bearer("comedymonkey", key))).status).toBe(204);
  });

  it("goes at once when deleted with its key, and only with its key", async () => {
    const key = await claim(listOf("comedymonkey", ["airhorn"]), "tok-monkey");
    expect((await remove(bearer("comedymonkey", "A".repeat(43)))).status).toBe(401);
    expect((await page("comedymonkey")).status).toBe(200);

    expect((await remove(bearer("comedymonkey", key))).status).toBe(204);
    const gone = await page("comedymonkey");
    expect(gone.status).toBe(404);
    expect(gone.html).toContain("This list isn't available right now");
    // The day's counts stay until midnight, or taking it down and putting it up again would start them afresh.
    const { kept, alarm } = await relay.soundsLook("comedymonkey");
    expect([Object.keys(kept), alarm !== null]).toEqual([["today"], true]);
    // Gone means gone: the key opens nothing now.
    expect((await put(listOf("comedymonkey", ["airhorn"]), bearer("comedymonkey", key))).status).toBe(401);
  });

  it("goes when deleted with the channel's Twitch sign-in, key or no key, and only that channel's", async () => {
    await claim(listOf("comedymonkey", ["airhorn"]), "tok-monkey");
    await claim(listOf("mossy_owl", ["hoot"]), "tok-owl");
    expect((await remove("Twitch tok-monkey")).status).toBe(204);
    expect((await page("comedymonkey")).status).toBe(404);
    expect((await page("mossy_owl")).status).toBe(200);
    expect((await remove("Twitch not-a-real-token")).status).toBe(403);
    expect((await remove()).status).toBe(401);
  });

  it("says the same for a channel never claimed, one taken down, and an address that can't be a channel", async () => {
    expect((await remove("Twitch tok-monkey")).status).toBe(204);
    const answers = await Promise.all(["nobodyhere", "comedymonkey", "Not%20a%20channel", "", "a".repeat(26)].map((channel) => page(channel)));
    await claim(listOf("comedymonkey", ["airhorn"]), "tok-monkey");
    expect((await remove("Twitch tok-monkey")).status).toBe(204);
    answers.push(await page("comedymonkey"));
    for (const answer of answers) {
      expect(answer.status).toBe(404);
      expect(withoutNonce(answer.html)).toBe(withoutNonce(answers[0]!.html));
    }
    expect(answers[0]!.html).toContain("Try again later, or ask in chat.");
    // A channel's name in capitals is the same channel.
    await claim(listOf("comedymonkey", ["airhorn"]), "tok-monkey");
    expect((await page("ComedyMonkey")).status).toBe(200);
    expect((await page("comedymonkey/")).status).toBe(200);
  });

  it("refuses a key that isn't the page's, a key for another channel, and no key", async () => {
    const monkeyKey = await claim(listOf("comedymonkey", ["airhorn"]), "tok-monkey");
    const owlKey = await claim(listOf("mossy_owl", ["hoot"]), "tok-owl");
    const list = listOf("comedymonkey", ["hacked"]);
    expect((await put(list, bearer("comedymonkey", owlKey))).status).toBe(401);
    expect((await put(list, bearer("mossy_owl", owlKey))).status).toBe(401);
    expect((await put(list, bearer("comedymonkey", "x".repeat(43)))).status).toBe(401);
    expect((await put(list, `Bearer comedymonkey.${monkeyKey}x`)).status).toBe(401);
    expect((await put(list)).status).toBe(401);
    expect((await page("comedymonkey")).html).not.toContain("#hacked");
  });

  it("is claimed only with a sign-in Twitch says is ShowSteward's, for that channel", async () => {
    const list = listOf("comedymonkey", ["hacked"]);
    expect((await put(list, "Twitch tok-owl")).status).toBe(403);
    expect((await put(list, "Twitch tok-other-app")).status).toBe(403);
    expect((await put(list, "Twitch tok-nobody")).status).toBe(403);
    // A mod's page signs in with ShowSteward's client ID too, and its sign-in may not put anything up.
    expect((await put(list, "Twitch tok-page")).status).toBe(403);
    expect((await put(list, "Twitch bad token")).status).toBe(401);
    expect(asked.filter((line) => line.endsWith("tok-other-app"))).toHaveLength(1);
    const shown = await page("comedymonkey");
    expect(shown.html).not.toContain("#hacked");
  });

  it("can't be held by whoever claimed it first: the channel's streamer takes it back", async () => {
    const first = await claim(listOf("comedymonkey", ["airhorn"]), "tok-monkey");
    const second = await claim(listOf("comedymonkey", ["oof"]), "tok-monkey-2");
    expect(second).not.toBe(first);
    expect((await put(listOf("comedymonkey", ["airhorn"]), bearer("comedymonkey", first))).status).toBe(401);
    expect((await put(listOf("comedymonkey", ["tada"]), bearer("comedymonkey", second))).status).toBe(204);
  });

  it("says so when Twitch can't be asked, and when claims aren't set up", async () => {
    const list = listOf("comedymonkey", ["airhorn"]);
    const away = await start({ url: "http://127.0.0.1:9", clientId: CLIENT });
    expect((await put(list, "Twitch tok-monkey", away)).status).toBe(502);
    const elsewhere = await start({ url: "http://id.twitch.example", clientId: CLIENT });
    expect((await put(list, "Twitch tok-monkey", elsewhere)).status).toBe(503);
    const bare = await start();
    const answer = await put(list, "Twitch tok-monkey", bare);
    expect(answer.status).toBe(503);
    expect(await answer.text()).toBe("Lists of sounds can't be put on this relay yet.\n");
    expect((await page("comedymonkey", bare)).status).toBe(404);
  });

  it("refuses what isn't a list, before looking at the key", async () => {
    const before = asked.length;
    const tooMany = listOf(
      "comedymonkey",
      Array.from({ length: 501 }, (_, i) => `s${i}`),
    );
    for (const body of [
      "not json",
      "[]",
      JSON.stringify({ ...listOf("ComedyMonkey", ["airhorn"]) }),
      JSON.stringify(tooMany),
      JSON.stringify(listOf("comedymonkey", ["air horn"])),
    ])
      expect((await put(body, "Twitch tok-monkey")).status).toBe(400);
    expect((await put("x".repeat(64 * 1024 + 1))).status).toBe(413);
    expect(asked.length).toBe(before);
  });

  it("takes what is a list, and refuses what is not", async () => {
    const good = listOf("comedymonkey", ["airhorn", "bonk"], "ComedyMonkey");
    const lists: unknown[] = [
      good,
      { ...good, extra: "dropped" },
      { ...good, sounds: [] },
      { ...good, on: false },
      { ...good, sounds: [{ name: "airhorn", video: false, waitSeconds: 0 }] },
      { ...good, sounds: [{ name: "airhorn", video: false, waitSeconds: 86_400 }] },
      { ...good, title: "" },
      { ...good, title: "x".repeat(25) },
      { ...good, title: "日本語の名前" },
      { ...good, channel: "a" },
      { ...good, channel: "comedy_monkey" },
      { ...good, at: 0 },
      { ...good, sounds: [{ name: "a".repeat(25), video: false, waitSeconds: 30 }] },
      { ...good, sounds: [{ name: "airhorn", video: true, waitSeconds: 30, more: 1 }] },
      { ...good, sounds: Array.from({ length: 500 }, (_, i) => ({ name: `s${i}`, video: false, waitSeconds: 30 })) },
      { ...good, picture: null },
      { ...good, picture: "https://static-cdn.jtvnw.net/jtv_user_pictures/a1b2-profile_image-300x300.png" },
      { ...good, picture: "https://static-cdn.jtvnw.net/user-default-pictures-uv/ead5c8b2-a4c9-4724-b1dd-9f00b46cbd3d-profile_image-300x300.png" },
    ];
    const notLists: unknown[] = [
      { ...good, on: "true" },
      { channel: good.channel, title: good.title, sounds: good.sounds, at: good.at },
      { ...good, sounds: [{ name: "airhorn", video: false, waitSeconds: 86_401 }] },
      { ...good, sounds: [{ name: "airhorn", video: false, waitSeconds: -1 }] },
      { ...good, sounds: [{ name: "airhorn", video: false, waitSeconds: 1.5 }] },
      { ...good, sounds: [{ name: "airhorn", video: false, waitSeconds: "30" }] },
      { ...good, sounds: [{ name: "airhorn", video: false }] },
      { ...good, title: "x".repeat(26) },
      { ...good, channel: "" },
      { ...good, channel: "x".repeat(26) },
      { ...good, channel: "comedy-monkey" },
      { ...good, at: -1 },
      { ...good, at: 1.5 },
      { ...good, at: "1" },
      { ...good, sounds: [{ name: "a".repeat(26), video: false, waitSeconds: 30 }] },
      { ...good, sounds: [{ name: "Airhorn", video: false, waitSeconds: 30 }] },
      { ...good, sounds: [{ name: "air_horn", video: false, waitSeconds: 30 }] },
      { ...good, sounds: [{ name: "airhorn" }] },
      { ...good, sounds: [{ name: "airhorn", video: "yes", waitSeconds: 30 }] },
      { ...good, sounds: Array.from({ length: 501 }, (_, i) => ({ name: `s${i}`, video: false, waitSeconds: 30 })) },
      { ...good, sounds: "airhorn" },
      { channel: "comedymonkey", sounds: [], at: 0 },
      { ...good, picture: "https://static-cdn.jtvnw.net/emoticons/v2/1/default/dark/1.0" },
      { ...good, picture: "https://example.com/a.png" },
      { ...good, picture: "" },
      { ...good, picture: 1 },
      null,
      "list",
    ];
    // A list with no sign-in gets as far as being asked for one.
    for (const [samples, status] of [
      [lists, 401],
      [notLists, 400],
    ] as const)
      for (const sample of samples) expect({ sample, status: (await put(JSON.stringify(sample))).status }).toEqual({ sample, status });
  });

  it("escapes everything ShowSteward sends", async () => {
    const title = `"><script>x</script>'&`;
    await claim(listOf("escapee", ["airhorn"], title), "tok-escape");
    const shown = await page("escapee");
    expect(shown.status).toBe(200);
    expect(shown.html).not.toContain("<script>x");
    expect(shown.html).toContain("&quot;&gt;&lt;script&gt;x&lt;/script&gt;&#39;&amp;'s sounds");
    expect(shown.html.match(/<script/g)).toHaveLength(1);
  });

  it("puts letters over a long list, and says so when no sound can be played from chat", async () => {
    const names = Array.from({ length: 41 }, (_, i) => `${"abc"[i % 3]}sound-${i}`).concat(["9lives"]);
    await claim(listOf("comedymonkey", names), "tok-monkey");
    const long = (await page("comedymonkey")).html;
    expect([...long.matchAll(/<div class="letter">([^<]+)<\/div>/g)].map((match) => match[1])).toEqual(["0 to 9", "A", "B", "C"]);
    expect(long).toContain('placeholder="Find one of 42 sounds"');

    await claim(listOf("comedymonkey", names.slice(0, 40)), "tok-monkey");
    expect((await page("comedymonkey")).html).not.toContain('class="letter"');

    await claim(listOf("comedymonkey", []), "tok-monkey");
    const none = (await page("comedymonkey")).html;
    expect(none).toContain("No sounds to play from chat yet");
    expect(none).not.toContain("anyone in chat can play");
    expect(none).toContain("comedymonkey's sounds are played with channel points or Coins for now.");
    expect(none).not.toContain('class="sn"');
  });

  it("says sounds are off for now, and shows no names, while the streamer has them switched off", async () => {
    await claim({ ...listOf("comedymonkey", ["airhorn", "bonk"]), on: false }, "tok-monkey");
    const off = await page("comedymonkey");
    expect(off.status).toBe(200);
    expect(off.html).toContain("<h2>Sounds are off for now</h2>");
    expect(off.html).toContain("comedymonkey has switched sounds off, so typing one in chat won't play it. The list comes back when they're on again.");
    expect(off.html).not.toContain('class="sn"');
    expect(off.html).not.toContain("#airhorn");
    expect(off.html).not.toContain("No sounds to play from chat yet");
  });

  it("words each wait as SP-01 draws it", async () => {
    const waits = [0, 1, 30, 59, 60, 90, 120, 3600, 5400, 86_400];
    await claim({ ...listOf("comedymonkey", []), sounds: waits.map((waitSeconds, i) => ({ name: `s${i}`, video: false, waitSeconds })) }, "tok-monkey");
    const html = (await page("comedymonkey")).html;
    const words = waits.map((_, i) => new RegExp(`<b>#s${i}</b>(?:<span class="kind">([^<]+)</span>)?`).exec(html)?.[1] ?? null);
    expect(words).toEqual([
      null,
      "waits 1 s",
      "waits 30 s",
      "waits 59 s",
      "waits 1 min",
      "waits 1 min 30 s",
      "waits 2 min",
      "waits 1 h",
      "waits 1 h 30 min",
      "waits 24 h",
    ]);
  });

  it("answers only the methods each address takes", async () => {
    expect((await fetch(`${relay.url}/sounds/comedymonkey`, { method: "POST", headers: { "cf-connecting-ip": anybody() } })).status).toBe(405);
    expect((await fetch(`${relay.url}/v1/sounds`, { headers: { "cf-connecting-ip": anybody() } })).status).toBe(405);
  });

  it("says nothing about whether the channel is streaming: a copy kept for a day couldn't know", async () => {
    await claim(listOf("comedymonkey", ["airhorn"]), "tok-monkey");
    expect((await page("comedymonkey")).html).not.toMatch(/streaming|right now/);
    const { page: stored, ...rest } = (await relay.soundsLook("comedymonkey")).kept;
    expect([Object.keys(stored!).sort(), Object.keys(rest)]).toEqual([["channelId", "keyHash", "list", "provenAt", "storedAt"], ["today"]]);
  });

  it("shows the channel's picture from Twitch's picture server, over its first letter, and nothing from anywhere else", async () => {
    const picture = "https://static-cdn.jtvnw.net/jtv_user_pictures/a1b2c3-profile_image-300x300.png";
    await claim({ ...listOf("comedymonkey", ["airhorn"], "ComedyMonkey"), picture }, "tok-monkey");
    const shown = await page("comedymonkey");
    expect(shown.html).toContain(
      `<div class="avatar" aria-hidden="true">C<img src="${picture}" alt="" width="48" height="48" referrerpolicy="no-referrer"></div>`,
    );
    expect(shown.html.match(/\ssrc=/g)).toHaveLength(1);
    const policy = shown.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("img-src https://static-cdn.jtvnw.net;");
    expect((await relay.soundsLook("comedymonkey")).kept.page?.list.picture).toBe(picture);

    // No picture: the letter alone.
    await claim({ ...listOf("comedymonkey", ["airhorn"], "ComedyMonkey"), picture: null }, "tok-monkey");
    expect((await page("comedymonkey")).html).toContain('<div class="avatar" aria-hidden="true">C</div>');

    // Any other address is not a list, and nothing changes.
    const before = asked.length;
    for (const other of [
      "https://evil.example/jtv_user_pictures/a.png",
      "http://static-cdn.jtvnw.net/jtv_user_pictures/a.png",
      "https://static-cdn.jtvnw.net.evil.example/jtv_user_pictures/a.png",
      "https://static-cdn.jtvnw.net/jtv_user_pictures/a.png?x=1",
      'https://static-cdn.jtvnw.net/jtv_user_pictures/a".png',
      "javascript:alert(1)",
    ])
      expect((await put({ ...listOf("comedymonkey", ["airhorn"]), picture: other }, "Twitch tok-monkey")).status).toBe(400);
    expect(asked.length).toBe(before);
    expect((await page("comedymonkey")).html).not.toContain("<img");
  });
});

describe("ShowSteward's own client, against the real relay", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  /** Imported by its address: the relay's tests are type-checked apart from Core. */
  interface Client {
    send(list: List): Promise<{ ok: boolean; reason?: string }>;
    drop(): Promise<{ ok: boolean; reason?: string }>;
    here(on: boolean): Promise<{ ok: boolean; reason?: string }>;
  }
  type Make = (deps: object) => Client;

  it("puts the page up, changes it, and takes it down", async () => {
    const { createSoundsPageClient } = (await import(pathToFileURL(path.resolve(here, "../../../../packages/core/src/sounds/page-client.ts")).href)) as {
      createSoundsPageClient: Make;
    };
    const secrets = new Map<string, string>();
    const quiet = { debug() {}, info() {}, warn() {}, error() {}, child: () => quiet };
    const client = createSoundsPageClient({
      relay: { fake: relay.url },
      secrets: {
        get: (name: string) => Promise.resolve(secrets.get(name) ?? null),
        set: (name: string, value: string) => Promise.resolve(void secrets.set(name, value)),
        delete: (name: string) => Promise.resolve(void secrets.delete(name)),
      },
      registerSecret: () => undefined,
      twitchToken: () => Promise.resolve("tok-owl"),
      logger: quiet,
    });

    expect(await client.send(listOf("mossy_owl", ["hoot", "bonk"], "Mossy_Owl"))).toEqual({ ok: true });
    expect((await page("mossy_owl")).html).toContain("2 sounds anyone in chat can play");
    const claims = asked.length;
    expect(await client.send(listOf("mossy_owl", ["hoot"], "Mossy_Owl"))).toEqual({ ok: true });
    expect(asked.length).toBe(claims);
    expect((await page("mossy_owl")).html).toContain("1 sound anyone in chat can play");
    expect(asked.length).toBe(claims);
    expect(await client.drop()).toEqual({ ok: true });
    expect((await page("mossy_owl")).status).toBe(404);
    expect(secrets.size).toBe(0);
  });
});
