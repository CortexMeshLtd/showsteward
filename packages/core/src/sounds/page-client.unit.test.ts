import { RELAY_URL, type SoundsPageList } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger, type SecretStore } from "../ports/index.js";
import { createSoundsPageClient, SOUNDS_PAGE_SECRET, type SoundsPageClientDeps, type SoundsPageOutcome } from "./page-client.js";

/** Why it failed; null when it worked. */
const reasonOf = (outcome: SoundsPageOutcome): string | null => (outcome.ok ? null : outcome.reason);

/**
 * A stand-in for the relay's /v1/sounds, written from its contract (apps/relay/src/sounds.ts), not from
 * the client: a page per channel with a key's hash, claimed with a Twitch token it checks itself. The
 * real relay and this client are tested together in apps/relay/src/local/sounds.int.test.ts.
 */
function fakeRelay() {
  const pages = new Map<string, { key: string; list: unknown }>();
  /** Token → the channel Twitch says it is for. */
  const twitch = new Map<string, string>([
    ["tok-monkey", "comedymonkey"],
    ["tok-owl", "mossy_owl"],
  ]);
  const calls: { method: string; url: string; authorization: string; body: string | null; redirect: string | undefined }[] = [];
  let next = 0;
  const newKey = (): string => `k${String(++next).padStart(42, "0")}`;
  let down = false;
  /** Holds every answer until let go. */
  let gate: Promise<void> | null = null;
  /** Answers 429 with this `retry-after` instead of doing anything. */
  let busy: { retryAfter: string | null } | null = null;

  const answer = (status: number, body = ""): Response => new Response(status === 204 ? null : body, { status });

  const fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(init?.headers);
    const authorization = headers.get("authorization") ?? "";
    const body = typeof init?.body === "string" ? init.body : null;
    calls.push({ method: init?.method ?? "GET", url, authorization, body, redirect: init?.redirect });
    if (gate) await gate;
    if (down) throw new TypeError("fetch failed");
    if (busy) return new Response("Too many requests.\n", { status: 429, headers: busy.retryAfter === null ? {} : { "retry-after": busy.retryAfter } });
    const owner = /^Bearer ([a-z0-9_]+)\.(\S+)$/.exec(authorization);
    if (url !== `${RELAY_URL}/v1/sounds`) return answer(404);
    const vouched = /^Twitch (\S+)$/.exec(authorization);
    const login = vouched ? (twitch.get(vouched[1]!) ?? null) : null;
    if (init?.method === "PUT") {
      const list = JSON.parse(body ?? "") as { channel: string };
      if (owner) {
        const page = pages.get(list.channel);
        if (owner[1] !== list.channel || !page || page.key !== owner[2]) return answer(401);
        page.list = list;
        return answer(204);
      }
      if (!vouched) return answer(401);
      if (login !== list.channel) return answer(403, "That Twitch sign-in is for another channel.\n");
      const key = newKey();
      pages.set(list.channel, { key, list });
      return answer(201, JSON.stringify({ key }));
    }
    if (init?.method === "DELETE") {
      if (owner) {
        if (pages.get(owner[1]!)?.key !== owner[2]) return answer(401);
        pages.delete(owner[1]!);
        return answer(204);
      }
      if (!vouched) return answer(401);
      if (login === null) return answer(403);
      pages.delete(login);
      return answer(204);
    }
    return answer(405);
  }) as typeof globalThis.fetch;

  return {
    fetch,
    pages,
    calls,
    set down(value: boolean) {
      down = value;
    },
    set busy(value: { retryAfter: string | null } | null) {
      busy = value;
    },
    hold(): () => void {
      let release!: () => void;
      gate = new Promise((resolve) => (release = resolve));
      return () => {
        gate = null;
        release();
      };
    },
  };
}

function secretStore() {
  const values = new Map<string, string>();
  let unreadable = false;
  const store: SecretStore = {
    get: (name) => (unreadable ? Promise.reject(new Error("locked")) : Promise.resolve(values.get(name) ?? null)),
    set: (name, value) => Promise.resolve(void values.set(name, value)),
    delete: (name) => Promise.resolve(void values.delete(name)),
  };
  return {
    store,
    values,
    set unreadable(value: boolean) {
      unreadable = value;
    },
  };
}

const list = (sounds: string[], channel = "comedymonkey"): SoundsPageList => ({
  channel,
  title: channel === "comedymonkey" ? "ComedyMonkey" : channel,
  on: true,
  sounds: sounds.map((name) => ({ name, video: name === "bonk", waitSeconds: 30 })),
  at: 1_766_400_000_000,
});

function setUp(overrides: Partial<SoundsPageClientDeps> = {}) {
  const relay = fakeRelay();
  const secrets = secretStore();
  const registered: string[] = [];
  let token: string | null = "tok-monkey";
  let at = 0;
  const client = createSoundsPageClient({
    relay: "on",
    secrets: secrets.store,
    registerSecret: (value) => registered.push(value),
    twitchToken: () => (token === null ? Promise.reject(new Error("signed out")) : Promise.resolve(token)),
    logger: silentLogger,
    fetch: relay.fetch,
    steady: () => at,
    ...overrides,
  });
  const saved = (): { v: number; channel: string; key: string } | null => {
    const entry = secrets.values.get(SOUNDS_PAGE_SECRET);
    return entry === undefined ? null : (JSON.parse(entry) as { v: number; channel: string; key: string });
  };
  return {
    client,
    relay,
    secrets,
    registered,
    saved,
    signInAs: (next: string | null) => (token = next),
    pass: (ms: number) => (at += ms),
  };
}

describe("the sounds page client", () => {
  it("claims the page with the Twitch sign-in once, then uses only its own key", async () => {
    const { client, relay, saved, registered } = setUp();

    expect(await client.send(list(["airhorn", "bonk"]))).toEqual({ ok: true });
    expect(relay.calls).toHaveLength(1);
    expect(relay.calls[0]).toMatchObject({ method: "PUT", url: `${RELAY_URL}/v1/sounds`, authorization: "Twitch tok-monkey", redirect: "error" });
    const key = relay.pages.get("comedymonkey")!.key;
    expect(saved()).toEqual({ v: 1, channel: "comedymonkey", key });
    expect(registered).toContain(key);
    expect(registered).toContain(`comedymonkey.${key}`);

    expect(await client.send(list(["airhorn", "bonk", "tada"]))).toEqual({ ok: true });
    expect(relay.calls).toHaveLength(2);
    expect(relay.calls[1]!.authorization).toBe(`Bearer comedymonkey.${key}`);
    expect(relay.pages.get("comedymonkey")!.list).toEqual(list(["airhorn", "bonk", "tada"]));
  });

  it("claims the page again when the relay no longer takes its key", async () => {
    const { client, relay, saved } = setUp();
    await client.send(list(["airhorn"]));
    // Another copy of ShowSteward signed in to the same channel claimed it since.
    relay.pages.set("comedymonkey", { key: "x".repeat(43), list: null });

    expect(await client.send(list(["oof"]))).toEqual({ ok: true });
    expect(relay.calls.map((call) => call.authorization.split(" ")[0])).toEqual(["Twitch", "Bearer", "Twitch"]);
    expect(saved()!.key).toBe(relay.pages.get("comedymonkey")!.key);
    expect(relay.pages.get("comedymonkey")!.list).toEqual(list(["oof"]));
  });

  it("takes the old channel's page down before putting up the new one's", async () => {
    const { client, relay, saved, signInAs } = setUp();
    await client.send(list(["airhorn"]));
    const oldKey = saved()!.key;
    signInAs("tok-owl");

    expect(await client.send(list(["hoot"], "mossy_owl"))).toEqual({ ok: true });
    expect(relay.calls.slice(1).map((call) => `${call.method} ${call.authorization}`)).toEqual([`DELETE Bearer comedymonkey.${oldKey}`, "PUT Twitch tok-owl"]);
    expect([...relay.pages.keys()]).toEqual(["mossy_owl"]);
    expect(saved()!.channel).toBe("mossy_owl");
  });

  it("keeps the old channel's key when taking its page down got no answer, and says so", async () => {
    const { client, relay, saved, signInAs } = setUp();
    await client.send(list(["airhorn"]));
    const before = saved();
    signInAs("tok-owl");
    relay.down = true;

    const outcome = await client.send(list(["hoot"], "mossy_owl"));
    expect(reasonOf(outcome)).toContain("can't tell whether your list page changed");
    expect(saved()).toEqual(before);
    relay.down = false;
    expect(await client.send(list(["hoot"], "mossy_owl"))).toEqual({ ok: true });
    expect([...relay.pages.keys()]).toEqual(["mossy_owl"]);
  });

  it("refuses a sign-in for another channel, in the relay's words for the streamer", async () => {
    const { client, relay, saved, signInAs } = setUp();
    signInAs("tok-owl");
    const outcome = await client.send(list(["airhorn"]));
    expect(reasonOf(outcome)).toContain("Sign in to Twitch again");
    expect(relay.pages.size).toBe(0);
    expect(saved()).toBeNull();
  });

  it("asks for a Twitch sign-in when it has no key and nobody is signed in, and sends nothing", async () => {
    const { client, relay, signInAs } = setUp();
    signInAs(null);
    expect(reasonOf(await client.send(list(["airhorn"])))).toContain("Sign in to Twitch, so");
    expect(reasonOf(await client.drop())).toContain("Sign in to Twitch, so");
    expect(relay.calls).toHaveLength(0);
  });

  it("takes the page down with its key, and forgets the key", async () => {
    const { client, relay, saved } = setUp();
    await client.send(list(["airhorn"]));
    const key = saved()!.key;

    expect(await client.drop()).toEqual({ ok: true });
    expect(relay.calls.at(-1)).toMatchObject({ method: "DELETE", authorization: `Bearer comedymonkey.${key}`, body: null });
    expect(relay.pages.size).toBe(0);
    expect(saved()).toBeNull();
  });

  it("takes the page down with the Twitch sign-in when it has no key for it", async () => {
    const { client, relay, saved } = setUp();
    relay.pages.set("comedymonkey", { key: "y".repeat(43), list: list(["airhorn"]) });

    expect(await client.drop()).toEqual({ ok: true });
    expect(relay.calls).toHaveLength(1);
    expect(relay.calls[0]).toMatchObject({ method: "DELETE", authorization: "Twitch tok-monkey" });
    expect(relay.pages.size).toBe(0);
    expect(saved()).toBeNull();
  });

  it("says it can't tell when the relay gave no answer, and keeps the key", async () => {
    const { client, relay, saved } = setUp();
    await client.send(list(["airhorn"]));
    const before = saved();
    relay.down = true;

    expect(reasonOf(await client.send(list(["oof"])))).toContain("can't tell whether");
    expect(reasonOf(await client.drop())).toContain("can't tell whether");
    expect(saved()).toEqual(before);
  });

  it("sends nothing when the password store can't be read, and doesn't claim the page afresh", async () => {
    const { client, relay, secrets } = setUp();
    secrets.unreadable = true;
    expect(reasonOf(await client.send(list(["airhorn"])))).toContain("password store");
    expect(reasonOf(await client.drop())).toContain("password store");
    expect(relay.calls).toHaveLength(0);
  });

  it("contacts nothing when the relay is off in this copy", async () => {
    const { client, relay } = setUp({ relay: "off" });
    expect(reasonOf(await client.send(list(["airhorn"])))).toContain("can't be used");
    expect(reasonOf(await client.drop())).toContain("can't be used");
    expect(relay.calls).toHaveLength(0);
  });

  it("sends nothing that isn't a list the page can show", async () => {
    const { client, relay } = setUp();
    expect(reasonOf(await client.send({ ...list([]), sounds: [{ name: "Not A Name", video: false, waitSeconds: 30 }] }))).toContain("isn't one");
    expect(relay.calls).toHaveLength(0);
  });

  it("sends one at a time, joining lists that wait into the newest", async () => {
    const { client, relay } = setUp();
    await client.send(list(["airhorn"]));
    const release = relay.hold();

    const first = client.send(list(["a1"]));
    await Promise.resolve();
    const second = client.send(list(["a2"]));
    const third = client.send(list(["a3"]));
    release();

    expect(await Promise.all([first, second, third])).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(relay.calls.slice(1).map((call) => (JSON.parse(call.body!) as SoundsPageList).sounds[0]!.name)).toEqual(["a1", "a3"]);
    expect(relay.pages.get("comedymonkey")!.list).toEqual(list(["a3"]));
  });

  it("takes the page down after a list on its way, and never sends one still waiting", async () => {
    const { client, relay } = setUp();
    await client.send(list(["airhorn"]));
    const release = relay.hold();
    const onItsWay = client.send(list(["a1"]));
    await Promise.resolve();
    const waiting = client.send(list(["a2"]));
    const dropped = client.drop();
    release();
    expect(await Promise.all([onItsWay, waiting, dropped])).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(relay.calls.slice(1).map((call) => call.method)).toEqual(["PUT", "DELETE"]);
    expect(relay.pages.size).toBe(0);
  });

  it("never sends more than 9 lists in any minute, one under the relay's limit, and says how long the rest must wait", async () => {
    const { client, relay, pass } = setUp();
    const sentAt: number[] = [];
    // A streamer who changes something every second for five minutes.
    for (let second = 0; second < 300; second++, pass(1000)) {
      const before = relay.calls.length;
      const outcome = await client.send(list([`s${second}`]));
      if (relay.calls.length > before) sentAt.push(second);
      else {
        expect(outcome).toMatchObject({ ok: false, waiting: { asked: false } });
        const { ms } = (outcome as { waiting: { ms: number } }).waiting;
        expect(ms).toBeGreaterThan(0);
        expect(ms).toBeLessThanOrEqual(12_000);
      }
    }
    expect(sentAt.slice(0, 4)).toEqual([0, 1, 2, 3]);
    expect(sentAt[4]).toBeLessThanOrEqual(13);
    for (const from of sentAt) expect(sentAt.filter((at) => at >= from && at < from + 60).length).toBeLessThanOrEqual(9);
    // Taking the page down is not held back.
    expect(await client.drop()).toEqual({ ok: true });
    expect(relay.pages.size).toBe(0);
  });

  it("waits as long as the relay asks when it says too many, up to ten minutes, and keeps the key", async () => {
    const { client, relay, saved, pass } = setUp();
    await client.send(list(["airhorn"]));
    const before = saved();
    for (const [retryAfter, ms] of [
      ["60", 60_000],
      ["3600", 600_000],
      [null, 60_000],
    ] as const) {
      relay.busy = { retryAfter };
      expect(await (retryAfter === null ? client.drop() : client.send(list(["oof"])))).toMatchObject({ ok: false, waiting: { ms, asked: true } });
      // Another change meanwhile isn't sent, and says when it can be.
      const asked = relay.calls.length;
      pass(2000);
      expect(await client.send(list(["bonk"]))).toMatchObject({ ok: false, waiting: { ms: ms - 2000, asked: false } });
      expect(relay.calls).toHaveLength(asked);
      pass(ms - 2000);
    }
    expect(saved()).toEqual(before);
    relay.busy = null;
    expect(await client.send(list(["oof"]))).toEqual({ ok: true });
  });

  it("keeps a send and a drop in the order they were asked", async () => {
    const { client, relay } = setUp();
    await client.send(list(["airhorn"]));
    const release = relay.hold();
    const sent = client.send(list(["oof"]));
    const dropped = client.drop();
    release();
    expect(await Promise.all([sent, dropped])).toEqual([{ ok: true }, { ok: true }]);
    expect(relay.calls.slice(1).map((call) => call.method)).toEqual(["PUT", "DELETE"]);
    expect(relay.pages.size).toBe(0);
  });
});
