import { liveKeys, newKeyPair, newNonce, sealFrame, type LiveKeys, type ModKeyPair } from "@showsteward/protocol/modview-crypto";
import { MODVIEW_SOCKET, type ModAppFrame, type MvSession } from "@showsteward/protocol/modview";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./app.js";

/** The device's key pair: IndexedDB is the browser's. */
const kept = vi.hoisted((): { pair: unknown } => ({ pair: null }));
// Unit test files share their workers: another may have loaded these modules with the real part, or its own stand-in.
vi.hoisted(() => vi.resetModules());
afterAll(() => vi.resetModules());
vi.mock("./store.js", async (original) => ({ ...(await original<object>()), deviceKey: () => Promise.resolve({ pair: kept.pair, made: false }) }));

const MOD = { userId: "2001", login: "mossyowl", name: "MossyOwl" };
const CHANNEL = { userId: "1001", login: "comedymonkey", name: "ComedyMonkey" };
const OTHER = { userId: "6666", login: "somebodyelse", name: "SomebodyElse" };
const SESSION: MvSession = { session: `${MOD.userId}.${"k".repeat(43)}`, user: MOD, expiresAt: Date.now() + 60 * 60_000, channels: [], channelsNext: null };

class FakeSocket {
  static readonly OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 1;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  constructor(
    readonly url: URL,
    readonly protocols: string[],
  ) {
    FakeSocket.all.push(this);
  }
  send(text: string): void {
    this.sent.push(text);
  }
  close(): void {
    this.readyState = 3;
  }
  says(message: object): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

let device: ModKeyPair;
let showSteward: ModKeyPair;
/** The channels Twitch says this mod mods for, and what was asked of Twitch with their sign-in. */
let modded: { broadcaster_id: string; broadcaster_login: string }[];
let asked: string[];

beforeEach(async () => {
  [device, showSteward] = [await newKeyPair(false), await newKeyPair(false)];
  kept.pair = device;
  modded = [{ broadcaster_id: CHANNEL.userId, broadcaster_login: CHANNEL.login }];
  asked = [];
  FakeSocket.all = [];
  const values = new Map<string, string>([
    ["mv.session", JSON.stringify(SESSION)],
    ["mv.token", "atwitchaccesstoken00"],
  ]);
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  });
  vi.stubGlobal("location", {
    pathname: `/mods/${CHANNEL.login}`,
    hash: "",
    search: "",
    href: `https://showsteward.com/mods/${CHANNEL.login}`,
    hostname: "showsteward.com",
  });
  vi.stubGlobal("history", { replaceState: () => undefined, pushState: () => undefined });
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("fetch", (input: URL, init: { method?: string }) => {
    if (input.pathname === "/helix/moderation/channels") return Promise.resolve(Response.json({ data: modded, pagination: {} }));
    asked.push(`${init.method} ${input.pathname}${input.search}`);
    return Promise.resolve(new Response(null, { status: 204 }));
  });
});
afterEach(() => vi.unstubAllGlobals());

/** The page signed in and connected; `says` is what the relay's hello and the streamer's ShowSteward call the channel. */
async function open(says: { hello?: typeof CHANNEL; welcome?: typeof CHANNEL } = {}) {
  const app = new App(
    { channel: CHANNEL.login, clientId: "client", twitchAuthBase: "https://id.twitch.tv", twitchApiBase: "https://api.twitch.tv", redirectUri: "https://x/" },
    null,
    () => undefined,
  );
  await app.boot();
  const socket = FakeSocket.all[0]!;
  let keys: LiveKeys | null = null;
  socket.says({ type: "hello", channel: says.hello ?? CHANNEL, publicKey: showSteward.publicKey, appOn: true, at: 1 });
  await vi.waitFor(() => expect(socket.sent.length > 0 || app.m.stage.kind === "failed").toBe(true));
  if (socket.sent.length > 0) {
    const nonces = { page: (JSON.parse(socket.sent[0]!) as { nonce: string }).nonce, app: newNonce() };
    keys = (await liveKeys(showSteward.privateKey, device.publicKey, nonces, CHANNEL.login, MOD.userId, "app"))!;
    const welcome: ModAppFrame = {
      t: "welcome",
      me: { ...MOD, level: "trusted", ticks: ["chat.watch", "chat.moderate"] },
      channel: { ...(says.welcome ?? CHANNEL), live: null },
      here: [],
    };
    socket.says({ type: "ready", nonce: nonces.app, to: nonces.page });
    socket.says({ type: "frame", frame: await sealFrame(keys, welcome) });
    await vi.waitFor(() => expect(["channel", "failed"]).toContain(app.m.stage.kind));
  }
  /** Another frame from the streamer's ShowSteward. */
  const tells = async (frame: object): Promise<void> => socket.says({ type: "frame", frame: await sealFrame(keys!, frame) });
  return { app, socket, tells };
}
const ban = (app: App): Promise<boolean> => app.twitch({ call: "user.ban", userId: "9" }, null, "Banned");
const WRONG = { kind: "failed", title: "That isn't the channel you opened" };

describe("the mod's own Twitch sign-in", () => {
  it("is used at the channel in the address, by the id Twitch gave the relay", async () => {
    const { app, socket } = await open();
    expect(app.m.stage).toEqual({ kind: "channel" });
    expect(await ban(app)).toBe(true);
    expect(asked).toEqual([`POST /helix/moderation/bans?broadcaster_id=${CHANNEL.userId}&moderator_id=${MOD.userId}`]);
    // The session is given in the subprotocols: nothing secret in the address.
    expect(socket.url.search).toBe(`?channel=${CHANNEL.login}`);
    expect(socket.protocols).toEqual([MODVIEW_SOCKET, `session.${SESSION.session}`, `device.${device.publicKey}`]);
  });

  it("is never turned on another channel by a ShowSteward that says it is another one", async () => {
    for (const welcome of [OTHER, { ...CHANNEL, userId: OTHER.userId }, { ...OTHER, userId: CHANNEL.userId }]) {
      FakeSocket.all = [];
      const { app, socket } = await open({ welcome });
      expect(app.m.stage).toMatchObject(WRONG);
      expect(socket.readyState).toBe(3);
      expect(await ban(app)).toBe(false);
    }
    expect(asked).toEqual([]);
  });

  it("is not used when the relay answers for another channel, or Twitch knows the name by another id", async () => {
    const elsewhere = await open({ hello: OTHER });
    expect(elsewhere.app.m.stage).toMatchObject(WRONG);
    expect(elsewhere.socket.sent).toEqual([]);
    expect(await ban(elsewhere.app)).toBe(false);

    FakeSocket.all = [];
    modded = [{ broadcaster_id: OTHER.userId, broadcaster_login: CHANNEL.login }];
    const { app } = await open();
    expect(await ban(app)).toBe(false);
    expect(app.m.stage).toMatchObject(WRONG);
    expect(asked).toEqual([]);
  });
});

describe("Mods here now", () => {
  const me = { ...MOD, level: "trusted", device: "computer", me: true };
  const rook = { userId: "2002", login: "rookwood", name: "Rookwood", level: "helper", device: "phone", me: false };

  it("follows who comes and goes, and a frame from a newer ShowSteward that the page doesn't know changes nothing", async () => {
    const { app, tells } = await open();
    expect(app.m.welcome?.here).toEqual([]);
    await tells({ t: "here", here: [me, rook] });
    await vi.waitFor(() => expect(app.m.welcome?.here).toEqual([me, rook]));
    expect(app.m.welcome?.me.level).toBe("trusted");
    await tells({ t: "not-known-here", words: "from a newer one" });
    await tells({ t: "here", here: [me] });
    await vi.waitFor(() => expect(app.m.welcome?.here).toEqual([me]));
  });
});

describe("the channels the page lists", () => {
  it("are only those Twitch says this mod mods for, by login and id, whoever chose them", async () => {
    const chose = (channel: typeof CHANNEL) => ({ ...channel, level: "helper" as const, live: false, appOn: false, held: 0 });
    sessionStorage.setItem(
      "mv.session",
      JSON.stringify({ ...SESSION, channels: [chose(CHANNEL), chose(OTHER), chose({ userId: "7777", login: "twitch", name: "Twitch" })] }),
    );
    modded.push({ broadcaster_id: "7778", broadcaster_login: "twitch" });
    const { app } = await open();
    await vi.waitFor(() => expect(app.m.channels.map((channel) => channel.login)).toEqual([CHANNEL.login]));
    expect(app.m.channelsUnchecked).toBe(false);
  });
});
