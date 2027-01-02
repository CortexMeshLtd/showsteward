/** Ko-fi's side of donations against a fake relay on a real socket: what is collected, when it is let go of, and every way the connection ends. */
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { createMemoryKeyringBackend, createSecretStore, type MemoryKeyringBackend } from "../secrets/index.js";
import { silentLogger, type Clock } from "../ports/index.js";
import { networkAtRest } from "../ports/testing.js";
import type { MemoryFileSystem, Settings } from "../settings/index.js";
import { createFakeTime, type FakeTime } from "../twitch-fake/index.js";
import { createFakeRelay, kofiSample, type FakeRelay } from "./fake-relay.js";
import { keptLog, newDisk, startWorld, type World } from "./harness.js";
import { createKofi, type Kofi } from "./kofi.js";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

/** The relay's clock and timers, and those of every PC in a test: they stand still while anything is on its way. */
let time: FakeTime;
beforeEach(() => {
  time = createFakeTime(Date.UTC(2026, 11, 17, 12), networkAtRest);
});
const relayNow = (): number => time.clock.now().getTime();
const containing = (text: string): string => expect.stringContaining(text) as string;
/** Looks once nothing is on its way, and after each second that has to pass for it: ShowSteward tries again by itself, within minutes. */
async function until(check: () => unknown): Promise<void> {
  await time.advance(0);
  for (let seconds = 0; ; seconds++) {
    try {
      return void check();
    } catch (err) {
      if (seconds === 600) throw err;
    }
    await time.advance(1_000);
  }
}

/** One PC: its disk, its password store and its clock outlive a restart of ShowSteward. */
class Pc {
  readonly fs: MemoryFileSystem = newDisk();
  readonly keyring: MemoryKeyringBackend = createMemoryKeyringBackend();
  readonly log = keptLog();
  readonly secrets = new Set<string>();
  /** How far this PC's clock is off. */
  clockOff = 0;
  readonly clock: Clock = { now: () => new Date(relayNow() + this.clockOff), steady: relayNow };
  world!: World;
  kofi!: Kofi;
  /** What Twitch's live events say of this PC's internet. */
  online = false;
  /** The streamer's Twitch sign-in; null when there is none. */
  twitch: string | null = "the-streamers-twitch-token";
  /** ShowSteward's own relay while it is switched off for donations (RELAY_ONLINE), in place of the fake one. */
  waiting = false;

  constructor(readonly relay: FakeRelay) {}

  async open(): Promise<void> {
    const adapters = (settings: Settings): Kofi[] => [
      (this.kofi = createKofi({
        secrets: createSecretStore({ service: "memory", logger: silentLogger, backend: this.keyring }),
        settings,
        registerSecret: (value) => void this.secrets.add(value),
        ...(this.waiting ? { relay: "on" as const, online: false } : { relay: { fake: this.relay.url } }),
        internetWorks: () => this.online,
        twitchToken: () => (this.twitch === null ? Promise.reject(new Error("not signed in")) : Promise.resolve(this.twitch)),
        clock: this.clock,
        logger: this.log.logger,
        schedule: time.schedule,
      })),
    ];
    this.world = await startWorld({ adapters, clock: this.clock, schedule: time.schedule, logger: this.log.logger, fs: this.fs });
  }
  close = (): Promise<void> => this.world.stop();

  async link(): Promise<string> {
    const made = await this.kofi.handlers["donations.kofiLink"]({});
    if (!made.ok) throw new Error(made.message);
    return made.link;
  }
  async newLink() {
    return this.kofi.handlers["donations.kofiNewLink"]({});
  }
  get card() {
    const [kofi] = this.world.donations.state().services;
    if (kofi?.provider !== "kofi") throw new Error("Ko-fi comes first");
    return kofi;
  }
  get names(): string[] {
    return this.world.published.map((p) => (p.event.payload as { donorName: string }).donorName);
  }
}

async function setUp(): Promise<{ relay: FakeRelay; pc: Pc }> {
  const relay = await createFakeRelay({ now: relayNow });
  cleanup.push(() => relay.close());
  const pc = new Pc(relay);
  await pc.open();
  cleanup.push(() => pc.close());
  return { relay, pc };
}
/** Set up, with Ko-fi having sent one message already. */
async function connected({ trusting = false }: { trusting?: boolean } = {}) {
  const { relay, pc } = await setUp();
  relay.trusting = trusting;
  const link = await pc.link();
  await until(() => expect(relay.connected()).toBe(true));
  await relay.fromKofi(link, kofiSample({ from_name: "First" }));
  await until(() => expect(relay.held()).toBe(0));
  return { relay, pc, link };
}

it("makes one link when it is asked for twice at once, and lets the relay delete each message once it is written down", async () => {
  const { relay, pc } = await setUp();
  const [link, again] = await Promise.all([pc.link(), pc.link()]);
  expect(again).toBe(link);
  expect(relay.installs()).toHaveLength(1);
  await until(() => expect(relay.connected()).toBe(true));
  for (let i = 0; i < 2; i++) await relay.fromKofi(link, kofiSample());
  await until(() => expect(relay.held()).toBe(0));
  expect(relay.acks).toEqual([1, 2]);
});

it("says that the relay can't be reached before anything about messages it ignored", async () => {
  const { relay, pc, link } = await connected();
  await relay.fromKofi(link, kofiSample({ verification_token: "pretend" }));
  await until(() => expect(pc.card.status).toBe("needs-you"));
  await relay.goAway();
  await until(() => expect(pc.card).toMatchObject({ status: "trouble", relay: "offline", problem: containing("can't reach its relay") }));
  expect(pc.card.arriving).toBeUndefined();
  await relay.comeBack();
  await until(() => expect(pc.card).toMatchObject({ status: "needs-you", problem: containing("One message") }));
});

it("does not let pretend messages that came by the old link decide whose the new one is", async () => {
  const { relay, pc, link } = await connected({ trusting: true });
  relay.feedDown = true;
  relay.drop();
  await relay.fromKofi(link, kofiSample({ verification_token: "pretend", from_name: "Pretender" }));
  await relay.fromKofi(link, kofiSample({ from_name: "By the old link" }));
  const made = await pc.newLink();
  if (!made.ok) throw new Error(made.message);
  relay.feedDown = false;
  await pc.world.donations.handlers["donations.retry"]({ provider: "kofi" });
  await until(() => expect(relay.held()).toBe(0));
  // Ko-fi's token is known from before, so the real one is taken, and the link is confirmed by it.
  expect(pc.names).toEqual(["First", "By the old link"]);
  expect(pc.card).toMatchObject({ status: "on", heardFrom: true });
  await relay.fromKofi(made.link, kofiSample({ from_name: "By the new one" }));
  await until(() => expect(pc.names).toEqual(["First", "By the old link", "By the new one"]));
});

it("asks for a new link when the password store has one from before messages were sealed, and works with it", async () => {
  const { relay, pc, link } = await connected();
  await pc.close();
  const [[account, entry]] = [...pc.keyring.entries] as [[string, string]];
  const { install, leaving } = JSON.parse(entry) as { install: Record<string, unknown>; leaving: unknown };
  const { install: id, readKey, link: old, token } = install;
  pc.keyring.entries.set(account, JSON.stringify({ v: 1, install: { install: id, readKey, link: old, token }, leaving }));
  // It stays said, however often ShowSteward is opened.
  for (let i = 0; i < 2; i++) {
    await pc.open();
    await until(() => expect(pc.card).toMatchObject({ status: "needs-you", needs: "new-link", problem: containing("Make a new link") }));
    expect(pc.kofi.health()).toMatchObject({ state: "degraded" });
    expect(await pc.kofi.handlers["donations.kofiLink"]({})).toMatchObject({ ok: false, message: containing("Make a new link") });
    await pc.close();
  }
  await pc.open();
  const made = await pc.newLink();
  if (!made.ok) throw new Error(made.message);
  expect(made.link).not.toBe(link);
  await until(() => expect(pc.card).toMatchObject({ status: "connecting", relay: "online", problem: null }));
  await relay.fromKofi(made.link, kofiSample({ from_name: "Back" }));
  await until(() => expect(pc.names).toEqual(["Back"]));
  // Given up for good, it is off and nothing is missing.
  await pc.world.donations.handlers["donations.disconnect"]({ provider: "kofi" });
  await pc.close();
  await pc.open();
  expect(pc.card).toMatchObject({ status: "off", problem: null });
});

it("plays what was held while ShowSteward was open but could not connect, when the relay doesn't say what time it has", async () => {
  const { relay, pc, link } = await connected();
  relay.quietClock = true;
  relay.feedDown = true;
  relay.drop();
  await until(() => expect(pc.card).toMatchObject({ status: "trouble" }));
  await relay.fromKofi(link, kofiSample({ from_name: "Held" }));
  expect(relay.held()).toBe(1);
  relay.feedDown = false;
  await until(() => expect(relay.held()).toBe(0));
  expect(pc.names).toEqual(["First", "Held"]);
  expect(pc.world.published.map((p) => p.quiet)).toEqual([undefined, undefined]);
});

it("plays one once when its ack is lost and the relay sends it again", async () => {
  const { relay, pc, link } = await connected();
  relay.deaf = true;
  await relay.fromKofi(link, kofiSample({ from_name: "Twice" }));
  await until(() => expect(pc.names).toEqual(["First", "Twice"]));
  expect(relay.held()).toBe(1);
  relay.deaf = false;
  relay.drop();
  await until(() => expect(relay.held()).toBe(0));
  expect(pc.names).toEqual(["First", "Twice"]);
});

it("never loses or repeats one when ShowSteward stops before its ack arrives", async () => {
  const { relay, pc, link } = await connected();
  relay.deaf = true;
  await relay.fromKofi(link, kofiSample({ from_name: "Second" }));
  await until(() => expect(pc.names).toContain("Second"));
  await pc.close();
  expect(relay.held()).toBe(1);
  relay.deaf = false;
  await pc.open();
  await until(() => expect(relay.held()).toBe(0));
  expect(pc.names).toEqual([]);
  expect(pc.card).toMatchObject({ status: "on", thisMonth: 2 });
});

it("does not let the relay delete a donation that could not be written down, and tries again by itself", async () => {
  const { relay, pc, link } = await connected();
  const write = pc.fs.writeAtomic.bind(pc.fs);
  pc.fs.writeAtomic = () => Promise.reject(Object.assign(new Error("full"), { code: "ENOSPC" }));
  await relay.fromKofi(link, kofiSample({ from_name: "Second" }));
  await relay.fromKofi(link, kofiSample({ from_name: "Third" }));
  await until(() => expect(pc.names).toEqual(["First", "Second", "Third"]));
  expect(relay.held()).toBe(2);
  pc.fs.writeAtomic = write;
  await until(() => expect(relay.held()).toBe(0));
  expect(pc.names).toEqual(["First", "Second", "Third"]);
});

it.each([
  ["two days slow", -48 * 60 * 60_000],
  ["two days fast", 48 * 60 * 60_000],
])("with this PC's clock %s, a live donation plays, and only one from while it was closed is listed", async (_name, off) => {
  const relay = await createFakeRelay({ now: relayNow });
  cleanup.push(() => relay.close());
  const pc = new Pc(relay);
  pc.clockOff = off;
  await pc.open();
  cleanup.push(() => pc.close());
  const link = await pc.link();
  await until(() => expect(relay.connected()).toBe(true));
  await relay.fromKofi(link, kofiSample({ from_name: "Live" }));
  await until(() => expect(pc.names).toEqual(["Live"]));
  expect(pc.world.published[0]?.quiet).toBeUndefined();
  await until(() => expect(relay.held()).toBe(0));
  await pc.close();
  await relay.fromKofi(link, kofiSample({ from_name: "Closed" }));
  await time.advance(60_000);
  await pc.open();
  await until(() => expect(pc.names).toEqual(["Closed"]));
  expect(pc.world.published[0]?.quiet).toBe("everything");
});

it("does not fight another copy of ShowSteward for the donations, and takes them back when asked, when the relay leaves the line open", async () => {
  const { relay, pc } = await connected();
  relay.leavesLineOpen = true;
  // How long a line may take to close is the socket library's own timer.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => void vi.useRealTimers());
  const other = new Pc(relay);
  for (const [account, value] of pc.keyring.entries) other.keyring.entries.set(account, value);
  await other.open();
  cleanup.push(() => other.close());
  await time.settle();
  vi.advanceTimersByTime(1_000);
  await until(() => expect(pc.card).toMatchObject({ status: "needs-you", problem: containing("Another copy"), needs: "connect-again" }));
  const { connections } = relay;
  await time.advance(60 * 60_000);
  expect(relay.connections).toBe(connections);
  expect(other.card).toMatchObject({ status: "on" });
  await pc.world.donations.handlers["donations.retry"]({ provider: "kofi" });
  await until(() => expect(pc.card).toMatchObject({ status: "on", problem: null }));
});

it("keeps the link, the keys, the token and donors' details out of the logs, the state, Diagnostics and the settings", async () => {
  const { relay, pc, link } = await connected();
  await relay.fromKofi(link, kofiSample({ verification_token: "pretend-token" }));
  await relay.goAway();
  await until(() => expect(pc.card.relay).toBe("offline"));
  const saved = [...pc.keyring.entries.values()].join();
  const { install } = JSON.parse(saved) as { install: { install: string; readKey: string; token: string; link: string; privateKey: string } };
  const hidden = [install.install, install.readKey, install.token, install.link, install.privateKey, "pretend-token", "jo.example@example.com"];
  const said = [pc.log.text(), JSON.stringify(pc.world.donations.state()), JSON.stringify(pc.kofi.health()), [...pc.fs.files.values()].join()].join();
  for (const secret of hidden) expect(said).not.toContain(secret);
  expect(pc.log.text()).not.toContain("First");
  for (const secret of hidden.slice(0, 5)) expect(pc.secrets.has(secret)).toBe(true);
});

it("plays no pretend donation with another verification token, and lets one that can't be read go by", async () => {
  const { relay, pc, link } = await connected({ trusting: true });
  await relay.fromKofi(link, kofiSample({ verification_token: "pretend", from_name: "Pretender" }));
  await relay.fromKofi(link, kofiSample({ amount: "lots", from_name: "Odd" }));
  await relay.fromKofi(link, kofiSample({ from_name: "Second" }));
  await until(() => expect(pc.names).toEqual(["First", "Second"]));
  await until(() => expect(relay.held()).toBe(0));
});
