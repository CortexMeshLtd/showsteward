import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  MODVIEW_CLOSE,
  MODVIEW_LIMITS,
  modAppFrameSchema,
  modLiveProtocols,
  mvRelayToPageSchema,
  mvSessionSchema,
  type ModAppFrame,
  type ModChatLine,
  type ModLevel,
  type ModView,
  type MvSession,
} from "@showsteward/protocol";
import { liveKeys, newKeyPair, newNonce, openFrame, type LiveKeys, type ModKeyPair } from "@showsteward/protocol/modview-crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { systemSchedule, type Logger, type Schedule } from "../ports/index.js";
import { until as untilSo } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings, type Settings } from "../settings/index.js";
import { modViewArea, modViewHeldArea } from "./area.js";
import { createModViewLink, MODVIEW_SECRETS, type ModViewLink } from "./link.js";
import { createStandInTwitch, type ModViewTwitch } from "./twitch.js";
import type { ModDesk } from "./types.js";

/**
 * The link (link.ts) against the real relay, run on this computer by Cloudflare's own runtime (apps/relay/src/local),
 * with the relay agent's Twitch stand-in for both the streamer's Twitch (through createStandInTwitch, as
 * SHOWSTEWARD_MODVIEW_TWITCH does) and the mods' sign-ins. Each mod's page is written here from the protocol, with the
 * real seals of modview-crypto.ts: it signs in and joins with a nonce of its own, as the page in the browser does. What goes over it is in
 * tests/features/modview and sessions.unit.test.ts.
 */

// ---------------------------------------------------------------- the relay and Twitch, from apps/relay's own source

interface StandInUser {
  id: string;
  login: string;
  name: string;
}
interface TwitchStandIn {
  url: string;
  addUser(user: StandInUser): void;
  signInAs(userId: string | null): void;
  setMods(broadcasterId: string, userIds: string[]): void;
  idToken(userId: string, options?: { nonce?: string | null }): string;
  stop(): Promise<void>;
}
interface ModLook {
  kept: Record<string, unknown>;
  tables: Record<string, Record<string, unknown>[]>;
  apps?: number;
  pages?: number;
}
interface LocalRelay {
  url: string;
  modChannelLook(channel: string): Promise<ModLook>;
  modPersonLook(userId: string): Promise<ModLook>;
  stop(): Promise<void>;
}
interface RelayLocal {
  startLocalRelay(options: { twitch: { url: string; clientId: string } }): Promise<LocalRelay>;
  startTwitchStandIn(options: { clientId: string; users?: StandInUser[] }): Promise<TwitchStandIn>;
}
/** Loaded by path, so the Core's own build doesn't take in the relay's (it has its own tsconfig and Cloudflare's types). */
const RELAY_LOCAL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../apps/relay/src/local/index.ts");

const CLIENT = "showstewardclientid0000000000";
let users = 0;
/** A new Twitch user for each test, so each test has a channel at the relay of its own. */
const newUser = (role: string): StandInUser => {
  users++;
  const id = String(3000 + users);
  const login = `${role}${users}`;
  const user = { id, login, name: login.charAt(0).toUpperCase() + login.slice(1) };
  standIn.addUser(user);
  return user;
};

let standIn: TwitchStandIn;
let relay: LocalRelay;
const cleanups: (() => void | Promise<void>)[] = [];

beforeAll(async () => {
  const local = (await import(/* @vite-ignore */ RELAY_LOCAL)) as RelayLocal;
  standIn = await local.startTwitchStandIn({ clientId: CLIENT });
  relay = await local.startLocalRelay({ twitch: { url: standIn.url, clientId: CLIENT } });
}, 60_000);
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
afterAll(async () => {
  await relay.stop();
  await standIn.stop();
});

/** The relay is a program of its own, so the network is never seen at rest: what is meant is looked for until it is so. */
const until = (what: string, ready: () => boolean | Promise<boolean>): Promise<void> =>
  untilSo(async () => {
    if (!(await ready())) throw new Error(`not yet: ${what}`);
  });
let visitors = 0;
/** Each page from its own address, so the relay's limits per address are never met. */
const anybody = (): string => `198.51.${++visitors >> 8}.${visitors & 255}`;

// ---------------------------------------------------------------- the fake desk

interface FakeDesk extends ModDesk {
  given: string[];
}

function fakeDesk(): FakeDesk {
  const views = new Set<(changed: ReadonlySet<ModView>) => void>();
  const chat = new Set<(lines: ModChatLine[]) => void>();
  const desk: FakeDesk = {
    given: [],
    act: () => Promise.resolve({ ok: true, words: "Done." }),
    ask: () => Promise.resolve({ ok: false, refusal: "not-found", words: "Nothing found." }),
    view: (_actor, view) => Promise.resolve(view === "home" ? null : null),
    subscribe(listener) {
      views.add(listener);
      return () => views.delete(listener);
    },
    subscribeChat(listener) {
      chat.add(listener);
      return () => chat.delete(listener);
    },
    chat: () => [],
    copyParts: () => ({ wheels: [], games: null, rewards: null, points: null }),
    copyVersion: () => 1,
    checkHeld: () => Promise.resolve({ kind: "apply" }),
    noteHeld: () => undefined,
    undo: () => Promise.resolve({ ok: true, message: null }),
    removeNote: () => Promise.resolve({ ok: true, message: null }),
    restoreNote: () => Promise.resolve({ ok: true, message: null }),
    raidSuggestions: () => [],
    answerRaid: () => ({ ok: true, message: null }),
    subscribeRaids: () => () => undefined,
    unmuteAsks: () => [],
    answerUnmute: () => Promise.resolve({ ok: true, message: null }),
    subscribeUnmutes: () => () => undefined,
    noteGiven(channel) {
      desk.given.push(channel.login);
    },
    notePresence: () => undefined,
    noteClash: () => undefined,
  };
  return desk;
}

// ---------------------------------------------------------------- the streamer's ShowSteward

/** Everything logged, as text, to check no key or session ever reaches a log. */
function capturingLogger(lines: string[]): Logger {
  const write = (level: string) => (message: string, fields?: Record<string, unknown>) =>
    void lines.push(`${level} ${message} ${JSON.stringify(fields ?? {})}`);
  const logger: Logger = { debug: write("debug"), info: write("info"), warn: write("warn"), error: write("error"), child: () => logger };
  return logger;
}

interface Streamer {
  user: StandInUser;
  link: ModViewLink;
  desk: FakeDesk;
  settings: Settings;
  secrets: ReturnType<typeof createMemorySecretStore>;
  twitch: ModViewTwitch;
  logs: string[];
  /** Each request the link sent the relay: "PUT /v1/mods/link Bearer". */
  asked: string[];
  /** Moves the link's clock on. */
  skew(ms: number): void;
  /** What the link would do of itself in the next minute is done now, and everything it asked the relay has been answered. */
  minute(): Promise<void>;
  /** A new link on the same settings, password store and clock (ShowSteward opened again), not started. */
  make(): ModViewLink;
  /** Stops this link and starts a new one: ShowSteward closed and opened. */
  restart(): Promise<void>;
}

async function streamer(
  mods: StandInUser[],
  schedule: Schedule = systemSchedule,
  /** Stands between the link and its Twitch, for what the stand-in can't do. */
  through: (twitch: ModViewTwitch) => ModViewTwitch = (twitch) => twitch,
): Promise<Streamer> {
  const user = newUser("streamer");
  standIn.setMods(
    user.id,
    mods.map((m) => m.id),
  );
  standIn.signInAs(user.id);
  let skew = 0;
  const clock = { now: () => new Date(Date.now() + skew), steady: () => performance.now() };
  const logs: string[] = [];
  const logger = capturingLogger(logs);
  const signedIn = createStandInTwitch({ url: standIn.url, clientId: CLIENT, clock, logger });
  await until("the stand-in sign-in", () => signedIn.me() !== null);
  const twitch = through(signedIn);
  const asked: string[] = [];
  let unanswered = 0;
  /** How much time `minute` has gone through early. */
  let early = 0;
  const timers = new Set<{ at: number; run: () => void }>();
  const kept: Schedule = (run, ms) => {
    const timer = { at: early + ms, run: () => (stop(), run()) };
    const cancel = schedule(timer.run, ms);
    const stop = (): void => (timers.delete(timer), cancel());
    timers.add(timer);
    return stop;
  };
  // Each streamer from their own address, so the relay's limits per address are never met.
  const address = anybody();
  const fromHere = ((input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const url = input instanceof Request ? input.url : String(input);
    asked.push(`${init?.method ?? "GET"} ${new URL(url).pathname} ${(headers.get("authorization") ?? "").split(" ")[0]}`);
    headers.set("cf-connecting-ip", address);
    unanswered++;
    return fetch(input, { ...init, headers }).finally(() => unanswered--);
  }) as typeof fetch;
  const settings = createSettings({ root: "/s", clock, logger, areas: [modViewArea, modViewHeldArea], fs: createMemoryFileSystem() });
  await settings.open();
  const secrets = createMemorySecretStore();
  const desk = fakeDesk();
  const make = (): ModViewLink =>
    createModViewLink({
      settings,
      secrets,
      registerSecret: () => undefined,
      desk,
      twitch,
      relay: { fake: relay.url },
      relayOnline: false,
      live: () => null,
      clock,
      logger,
      schedule: kept,
      fetch: fromHere,
    });
  const made: Streamer = {
    user,
    link: make(),
    desk,
    settings,
    secrets,
    twitch,
    logs,
    asked,
    skew: (ms) => void (skew += ms),
    async minute() {
      const end = early + 60_000;
      for (let quiet = 0; quiet < 20; quiet++) {
        await new Promise((resolve) => setImmediate(resolve));
        if (unanswered > 0) quiet = 0;
        const [next] = quiet < 19 ? [] : [...timers].filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at);
        if (!next) continue;
        early = Math.max(early, next.at);
        next.run();
        quiet = 0;
      }
      early = end;
    },
    make,
    async restart() {
      await made.link.stop();
      made.link = make();
      await made.link.start();
    },
  };
  await made.link.start();
  cleanups.push(async () => {
    await made.link.stop();
    await made.link.setOn(false).catch(() => undefined);
  });
  return made;
}

/** Switched on, with these mods chosen at this level, and the line up. */
async function chooseMods(s: Streamer, chosen: { user: StandInUser; level: ModLevel }[]): Promise<void> {
  await until("Twitch's list of mods", () => chosen.every((c) => s.link.state().mods.some((m) => m.userId === c.user.id)));
  expect((await s.link.setOn(true)).ok).toBe(true);
  for (const { user, level } of chosen) expect((await s.link.setMod({ userId: user.id, on: true, level })).ok).toBe(true);
  await until("the line to the relay", () => s.link.lineUp() && s.link.state().relay === "connected");
}

// ---------------------------------------------------------------- a mod's page

interface Page {
  user: StandInUser;
  device: ModKeyPair;
  session: MvSession;
  socket: WebSocket;
  /** The channel's public key, from the relay's hello. */
  channelKey: string | null;
  /** This page's nonce, in the "join" not answered yet. */
  nonce: string | null;
  keys: LiveKeys | null;
  /** Frames from the Core, opened. */
  frames: ModAppFrame[];
  closed: { code: number } | null;
}

async function signIn(user: StandInUser, device: ModKeyPair): Promise<MvSession> {
  const nonce = randomBytes(18).toString("base64url");
  const answer = await fetch(`${relay.url}/v1/mods/sessions`, {
    method: "POST",
    headers: { "cf-connecting-ip": anybody(), "content-type": "application/json" },
    body: JSON.stringify({ idToken: standIn.idToken(user.id, { nonce }), nonce, device: { publicKey: device.publicKey, kind: "phone" } }),
  });
  expect(answer.status).toBe(201);
  return mvSessionSchema.parse(await answer.json());
}

async function openPage(user: StandInUser, channel: string): Promise<Page> {
  const device = await newKeyPair(true);
  const session = await signIn(user, device);
  const socket = new WebSocket(`${relay.url.replace("http", "ws")}/v1/mods/live?channel=${channel}`, modLiveProtocols(session.session, device.publicKey), {
    headers: { "cf-connecting-ip": anybody() },
  });
  const page: Page = {
    user,
    device,
    session,
    socket,
    channelKey: null,
    nonce: null,
    keys: null,
    frames: [],
    closed: null,
  };
  let inbox = Promise.resolve();
  let appOn = false;
  const join = (): void => {
    page.keys = null;
    page.nonce = newNonce();
    socket.send(JSON.stringify({ type: "join", nonce: page.nonce }));
  };
  socket.on("message", (data: Buffer) => {
    const text = data.toString("utf8");
    if (text === "pong") return;
    const said = mvRelayToPageSchema.parse(JSON.parse(text));
    inbox = inbox.then(async () => {
      if (said.type === "hello") {
        page.channelKey = said.publicKey;
        appOn = said.appOn;
        if (appOn) join();
      } else if (said.type === "app") {
        if (said.on) join();
      } else if (said.type === "ready" && said.to === page.nonce) {
        page.keys = await liveKeys(device.privateKey, page.channelKey!, { page: said.to, app: said.nonce }, channel, user.id, "mod");
      } else if (said.type === "frame" && page.keys) {
        const body = await openFrame(page.keys, said.frame);
        if (body !== null) page.frames.push(modAppFrameSchema.parse(body));
      }
    });
  });
  socket.on("close", (code: number) => void (page.closed = { code }));
  socket.on("error", () => undefined);
  cleanups.push(() => socket.terminate());
  await until(
    "the relay's hello and ShowSteward's answer, or a close",
    () => (page.channelKey !== null && (!appOn || page.keys !== null)) || page.closed !== null,
  );
  return page;
}

const framesOf = <T extends ModAppFrame["t"]>(page: Page, t: T): Extract<ModAppFrame, { t: T }>[] =>
  page.frames.filter((frame): frame is Extract<ModAppFrame, { t: T }> => frame.t === t);
/** The channels that chose this account, as the relay has them. */
const chosenIn = async (userId: string): Promise<string[]> => ((await relay.modPersonLook(userId)).kept.channels as string[] | undefined) ?? [];

/** No key, token or session in any log line. */
async function noSecretsLogged(s: Streamer, pages: Page[] = []): Promise<void> {
  const link = JSON.parse((await s.secrets.get(MODVIEW_SECRETS.link)) ?? "{}") as { key?: string };
  const pair = JSON.parse((await s.secrets.get(MODVIEW_SECRETS.channelKey)) ?? "{}") as { privateKey?: string };
  const secrets = [link.key, pair.privateKey, ...pages.map((p) => p.session.session)].filter((v): v is string => typeof v === "string");
  expect(secrets.length).toBeGreaterThan(0);
  const all = s.logs.join("\n");
  for (const secret of secrets) expect(all).not.toContain(secret);
}

// ---------------------------------------------------------------- the tests

describe("the mod view's link: when the relay is used", () => {
  it("sends nothing for its own mod view while off or with nobody chosen, claims when a mod is chosen, and lets go when switched off", async () => {
    const owl = newUser("owl");
    const s = await streamer([owl]);
    await until("Twitch's list of mods", () => s.link.state().mods.length === 1);
    expect(s.link.state().mods[0]).toMatchObject({ userId: owl.id, on: false, notAModSince: null });
    // Off: only D-53's look at start (which channels chose this account; owner, 2026-12-22): a ticket for it, then the
    // list with that ticket. No line, and the relay keeps nothing at all about somebody no channel chose.
    await until("D-53's look", () => s.link.relayRequests() === 2);
    await s.minute();
    expect(s.asked).toEqual(["POST /v1/mods/tickets Twitch", "GET /v1/mods/channels Ticket"]);
    expect(await relay.modPersonLook(s.user.id)).toEqual({ kept: {}, tables: {}, alarm: null });
    expect(s.link.lineUp()).toBe(false);
    expect(s.link.state().relay).toBe("off");
    // On, with nobody chosen: still nothing.
    expect((await s.link.setOn(true)).ok).toBe(true);
    await s.minute();
    expect(s.link.relayRequests()).toBe(2);
    expect(s.link.lineUp()).toBe(false);
    expect(s.link.state().relay).toBe("waiting");
    expect((await relay.modChannelLook(s.user.login)).kept).toEqual({});

    // A mod chosen: claimed with Twitch, and the line comes up.
    expect((await s.link.setMod({ userId: owl.id, on: true, level: "helper" })).ok).toBe(true);
    await until("the line", () => s.link.lineUp() && s.link.state().relay === "connected");
    expect(s.link.relayRequests()).toBe(3);
    const look = await relay.modChannelLook(s.user.login);
    expect((look.tables.chosen ?? []).map((row) => row.user_id)).toEqual([owl.id]);
    // The relay's key is in the password store, never in settings.
    expect(await s.secrets.get(MODVIEW_SECRETS.link)).toContain(s.user.login);
    expect(JSON.stringify(s.settings.get(modViewArea))).not.toContain((JSON.parse((await s.secrets.get(MODVIEW_SECRETS.link))!) as { key: string }).key);

    // Switched off: the channel goes from the relay and every page closes.
    const page = await openPage(owl, s.user.login);
    await until("the welcome", () => framesOf(page, "welcome").length === 1);
    expect((await s.link.setOn(false)).ok).toBe(true);
    await until("the page to close", () => page.closed !== null);
    expect(page.closed?.code).toBe(MODVIEW_CLOSE.takenAway);
    expect(s.link.lineUp()).toBe(false);
    // Only how much the channel used today is kept until the day is over (budget.ts).
    await until("the channel to be gone at the relay", async () => (await relay.modChannelLook(s.user.login)).kept.link === undefined);
    expect(await s.secrets.get(MODVIEW_SECRETS.link)).toBeNull();
    // Off again: nothing more is sent.
    const sent = s.link.relayRequests();
    await s.link.readMods();
    await s.minute();
    expect(s.link.relayRequests()).toBe(sent);
    await noSecretsLogged(s, [page]);
  });
});

describe("the mod view's link: this ShowSteward as a mod elsewhere (D-53, MV-18)", () => {
  it("looks at start and hourly for the channels that chose it, sending its Twitch sign-in once and a ticket for the list after that, and says a new one in Activity", async () => {
    // The hourly timers are held here and run by hand.
    const hourly: (() => void)[] = [];
    const s = await streamer([], (run, ms) => (ms === MODVIEW_LIMITS.modsEveryMs ? (hourly.push(run), () => undefined) : systemSchedule(run, ms)));
    await until("the first look", () => s.link.relayRequests() === 2);
    expect(s.link.state().channels.channels).toEqual([]);
    // Another channel chooses this streamer: the hourly look finds it, with a quiet line.
    const theirs = await streamer([s.user]);
    await chooseMods(theirs, [{ user: s.user, level: "helper" }]);
    await until("the channel in the mod's list at the relay", async () => (await chosenIn(s.user.id)).length === 1);
    for (const run of hourly.splice(0)) run();
    await until("the shield's list", () => s.link.state().channels.channels.some((c) => c.login === theirs.user.login));
    expect(s.desk.given).toEqual([theirs.user.login]);
    // No session was made for it, and all the relay keeps about this account is which channel chose it, and how often it asked today.
    const look = await relay.modPersonLook(s.user.id);
    expect(look.tables).toEqual({});
    expect(Object.keys(look.kept).sort()).toEqual(["channels", "today"]);
    // Opened again, with the ticket it kept: Twitch's sign-in went to the relay once in all.
    await s.restart();
    await until("the look at the next start", () => s.asked.filter((each) => each === "GET /v1/mods/channels Ticket").length === 3);
    expect(s.asked.filter((each) => each.endsWith(" Twitch"))).toEqual(["POST /v1/mods/tickets Twitch"]);
    const kept = JSON.parse((await s.secrets.get(MODVIEW_SECRETS.accountTicket))!) as { ticket: string };
    expect(s.logs.join("\n")).not.toContain(kept.ticket.split(".")[1]!);
  });

  it("asks for a new ticket when the relay no longer takes the one it kept, and when the one it kept ends soon", async () => {
    const s = await streamer([]);
    await until("the first look", () => s.link.relayRequests() === 2);
    const kept = JSON.parse((await s.secrets.get(MODVIEW_SECRETS.accountTicket))!) as { userId: string; ticket: string; until: number };
    expect(kept.userId).toBe(s.user.id);
    expect(kept.until - Date.now()).toBeGreaterThan(MODVIEW_LIMITS.ticketMs - 60_000);
    // One the relay didn't sign, as every ticket is once the relay signs with a new key.
    await s.link.stop();
    const strange = `${kept.ticket.split(".")[0]}.${"A".repeat(43)}`;
    await s.secrets.set(MODVIEW_SECRETS.accountTicket, JSON.stringify({ v: 1, ...kept, ticket: strange }));
    s.asked.length = 0;
    await s.restart();
    await until("the look", () => s.asked.length === 3);
    expect(s.asked).toEqual(["GET /v1/mods/channels Ticket", "POST /v1/mods/tickets Twitch", "GET /v1/mods/channels Ticket"]);
    await until("the new one kept", async () => !(await s.secrets.get(MODVIEW_SECRETS.accountTicket))!.includes(strange));

    s.skew(MODVIEW_LIMITS.ticketMs - MODVIEW_LIMITS.ticketRenewMs + 60_000);
    s.asked.length = 0;
    await s.restart();
    await until("the look", () => s.asked.length === 2);
    expect(s.asked).toEqual(["POST /v1/mods/tickets Twitch", "GET /v1/mods/channels Ticket"]);
  });

  it("drops the ticket when the Twitch account signs out, and shows nothing of it", async () => {
    let out = false;
    const listeners = new Set<() => void>();
    const s = await streamer([], systemSchedule, (twitch) => ({
      ...twitch,
      me: () => (out ? null : twitch.me()),
      signedOut: () => out,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    }));
    const theirs = await streamer([s.user]);
    await chooseMods(theirs, [{ user: s.user, level: "helper" }]);
    await until("the channel in the list", async () => (await s.link.channels()).ok && s.link.state().channels.channels.length === 1);
    await until("the ticket", async () => (await s.secrets.get(MODVIEW_SECRETS.accountTicket)) !== null);

    out = true;
    for (const listener of listeners) listener();
    await until("the ticket gone", async () => (await s.secrets.get(MODVIEW_SECRETS.accountTicket)) === null);
    expect(s.link.state().channels.channels).toEqual([]);
  });

  it("shows nothing of a channel that chose this account when Twitch doesn't say it mods there, and opens no window for it", async () => {
    // Bug: any streamer could put any account on their list, under any name, and it showed in that person's ShowSteward.
    const s = await streamer([]);
    const stranger = await streamer([s.user]);
    await chooseMods(stranger, [{ user: s.user, level: "trusted" }]);
    await until("the channel in the list at the relay", async () => (await chosenIn(s.user.id)).length === 1);
    standIn.setMods(stranger.user.id, []);

    expect((await s.link.channels()).ok).toBe(true);
    expect(s.link.state().channels).toMatchObject({ asked: true, channels: [], unchecked: false });
    expect(s.desk.given).toEqual([]);
    const device = await newKeyPair(true);
    expect(await s.link.windowSession(stranger.user.login, device.publicKey)).toMatchObject({ ok: false, session: null });
    expect(await s.link.windowCall({ channel: stranger.user.login, call: "chat.send", text: "hello" })).toMatchObject({ ok: false });
  });
});
