/** Ko-fi's side of donations against a fake relay on a real socket: what is collected, when it is let go of, and every way the connection ends. */
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { createMemoryKeyringBackend, createSecretStore, type MemoryKeyringBackend } from "../secrets/index.js";
import { schedulerArea } from "../scheduler/index.js";
import { silentLogger, type Clock } from "../ports/index.js";
import { networkAtRest } from "../ports/testing.js";
import type { MemoryFileSystem, Settings } from "../settings/index.js";
import { createFakeTime, type FakeTime } from "../twitch-fake/index.js";
import { createFakeRelay, kofiSample, type FakeRelay } from "./fake-relay.js";
import { keptLog, newDisk, startWorld, type World } from "./harness.js";
import { createKofi, type Kofi } from "./kofi.js";
import { KOFI_TEST_TRANSACTION } from "./kofi-messages.js";
import { newPrivateKey } from "./sealed.js";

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

it("gives one link however often it is asked, waits for Ko-fi, then plays what Ko-fi sends and lets the relay delete it", async () => {
  const { relay, pc } = await setUp();
  expect(pc.card).toMatchObject({ status: "off", relay: "idle", heardFrom: false });
  const [link, again] = await Promise.all([pc.link(), pc.link()]);
  expect(again).toBe(link);
  expect(await pc.link()).toBe(link);
  expect(relay.installs()).toHaveLength(1);
  await until(() => expect(pc.card).toMatchObject({ status: "connecting", relay: "online", heardFrom: false }));
  // Ko-fi's own "Send test" finishes step 2, plays, and is marked as a test.
  expect(await relay.fromKofi(link, kofiSample({ kofi_transaction_id: KOFI_TEST_TRANSACTION }))).toBe(200);
  await until(() => expect(pc.card).toMatchObject({ status: "on", heardFrom: true, last: { test: true, outcome: "played" }, thisMonth: 0 }));
  await relay.fromKofi(link, kofiSample({ type: "Subscription", tier_name: "Gold", from_name: "Sam" }));
  await until(() => expect(relay.held()).toBe(0));
  expect(pc.world.published).toMatchObject([
    { test: true, event: { type: "donation.received", source: "kofi" } },
    {
      test: false,
      event: { type: "donation.membership", payload: { provider: "kofi", donorName: "Sam", tier: "Gold", amount: { value: 3, currency: "GBP" } } },
    },
  ]);
  expect(relay.acks).toEqual([1, 2]);
  expect(pc.kofi.health()).toMatchObject({ state: "ok" });
});

it.each([
  ["by the relay, once it knows the right one", false],
  ["here, while the relay does not know the right one", true],
])("ignores messages with another verification token, %s, and lets a bad amount go by", async (_name, trusting) => {
  const { relay, pc, link } = await connected({ trusting });
  await relay.fromKofi(link, kofiSample({ verification_token: "pretend", from_name: "Pretender" }));
  await relay.fromKofi(link, kofiSample({ amount: "lots", from_name: "Odd" }));
  await relay.fromKofi(link, kofiSample({ from_name: "Second" }));
  await until(() => expect(pc.names).toEqual(["First", "Second"]));
  await until(() => expect(relay.held()).toBe(0));
  // The right token came since, so Ko-fi's page and this one belong together.
  expect(pc.card).toMatchObject({ status: "on", problem: null });
});

it("asks for a new link on Ko-fi's own page when the token there has changed, also after a restart, and works with it", async () => {
  const { relay, pc, link } = await connected();
  const changed = (change: object = {}) => kofiSample({ verification_token: "a new token", from_name: "New", ...change });
  for (let i = 0; i < 2; i++) await relay.fromKofi(link, changed());
  const asks = { status: "needs-you", needs: "new-link", problem: containing("had the wrong verification token") };
  await until(() => expect(pc.card).toMatchObject({ ...asks, problem: containing("2 messages") }));
  expect(pc.kofi.health()).toMatchObject({ state: "degraded", reason: containing("2 messages") });
  await pc.close();
  await until(() => expect(relay.connected()).toBe(false));
  // More while it was closed are counted too.
  await relay.fromKofi(link, changed());
  await pc.open();
  expect(pc.card).toMatchObject(asks);
  await until(() => expect(pc.card.problem).toContain("3 messages"));
  expect(pc.names).toEqual([]);

  const made = await pc.newLink();
  if (!made.ok) throw new Error(made.message);
  expect(pc.card).toMatchObject({ status: "connecting", problem: null });
  // The token that was ignored on the old link is the right one on the new.
  await relay.fromKofi(made.link, changed());
  await until(() => expect(pc.names).toEqual(["New"]));
  expect(pc.card).toMatchObject({ status: "on", problem: null });
});

it("says that nothing is lost after one pretend message, and takes the real donations all the same", async () => {
  const { relay, pc, link } = await connected();
  await relay.fromKofi(link, kofiSample({ verification_token: "pretend", from_name: "Pretender" }));
  await until(() => expect(pc.card).toMatchObject({ status: "needs-you", problem: containing("nothing was lost and real donations still arrive") }));
  await relay.fromKofi(link, kofiSample({ from_name: "Real" }));
  await until(() => expect(pc.card).toMatchObject({ status: "on", problem: null }));
  expect(pc.names).toContain("Real");
  expect(pc.names).not.toContain("Pretender");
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

it("gives the relay nothing that can be read without the key in the password store", async () => {
  const { relay, pc, link } = await connected();
  relay.deaf = true;
  await relay.fromKofi(link, kofiSample({ from_name: "Second", message: "Only for you" }));
  await until(() => expect(pc.names).toContain("Second"));
  for (const word of ["Second", "Only for you", "11111111-2222-3333-4444-555555555555", "Donation"]) expect(relay.stored()).not.toContain(word);
});

it.each([
  ["is empty", (): string | null => null],
  [
    "has a link from before messages were sealed",
    (entry: string): string => {
      const { install, leaving } = JSON.parse(entry) as { install: Record<string, unknown>; leaving: unknown };
      const { install: id, readKey, link, token } = install;
      return JSON.stringify({ v: 1, install: { install: id, readKey, link, token }, leaving });
    },
  ],
])("asks for a new link when the password store %s, and works with it", async (_name, change) => {
  const { relay, pc, link } = await connected();
  await pc.close();
  const [[account, entry]] = [...pc.keyring.entries] as [[string, string]];
  const left = change(entry);
  if (left === null) pc.keyring.entries.delete(account);
  else pc.keyring.entries.set(account, left);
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

it("says so, and counts it as lost, when a message can't be opened with the key there is", async () => {
  const { relay, pc } = await connected();
  await pc.close();
  const [[account, entry]] = [...pc.keyring.entries] as [[string, string]];
  const saved = JSON.parse(entry) as { install: { privateKey: string; link: string } };
  saved.install.privateKey = newPrivateKey();
  pc.keyring.entries.set(account, JSON.stringify(saved));
  await relay.fromKofi(saved.install.link, kofiSample({ from_name: "Nobody can read" }));
  await pc.open();
  await until(() =>
    expect(pc.card).toMatchObject({ status: "needs-you", needs: "new-link", problem: containing("no longer has the key"), missedThisMonth: 1 }),
  );
  await until(() => expect(relay.held()).toBe(0));
  const made = await pc.newLink();
  if (!made.ok) throw new Error(made.message);
  await until(() => expect(relay.connected()).toBe(true));
  await relay.fromKofi(made.link, kofiSample({ from_name: "Back" }));
  await until(() => expect(pc.names).toEqual(["Back"]));
});

it("plays a donation that came late because the connection dropped or the relay was away, with the alert", async () => {
  const { relay, pc, link } = await connected();
  relay.drop();
  await until(() => expect(relay.connections).toBeGreaterThan(1));
  await until(() => expect(relay.connected()).toBe(true));
  await relay.fromKofi(link, kofiSample({ from_name: "After a drop" }));
  await until(() => expect(pc.names).toEqual(["First", "After a drop"]));
  await relay.goAway();
  await until(() => expect(pc.card).toMatchObject({ status: "trouble", relay: "offline", problem: containing("with their alerts") }));
  expect(pc.kofi.health()).toMatchObject({ state: "degraded" });
  await relay.comeBack();
  await pc.world.donations.handlers["donations.retry"]({ provider: "kofi" });
  await until(() => expect(pc.card).toMatchObject({ status: "on", relay: "online", problem: null }));
  expect(pc.world.published.every((p) => p.quiet === undefined)).toBe(true);
});

it.each([
  ["says what time it has", false],
  ["does not", true],
])("plays what was held while ShowSteward was open but could not connect, when the relay %s", async (_name, quietClock) => {
  const { relay, pc, link } = await connected();
  relay.quietClock = quietClock;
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

it("keeps what came while ShowSteward was closed until the next stream, and says how many were lost", async () => {
  const { relay, pc, link } = await connected();
  await pc.world.settings.update(schedulerArea, (s) => ({ ...s, closedDonations: "play-when-live" as const }));
  await pc.close();
  for (const from_name of ["A", "B"]) await relay.fromKofi(link, kofiSample({ from_name }));
  relay.loseSome(3);
  await time.advance(60_000);
  await pc.open();
  await until(() => expect(relay.held()).toBe(0));
  expect(pc.world.donations.state().waiting).toBe(2);
  expect(pc.card).toMatchObject({ missedThisMonth: 3 });
  expect(pc.names).toEqual([]);
  pc.world.goLive(pc.clock.now().getTime());
  await until(() => expect(pc.names).toEqual(["A", "B"]));
  expect(pc.world.donations.state().waiting).toBe(0);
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

it.each([
  ["closes the line", false],
  ["leaves the line open", true],
])("does not fight another copy of ShowSteward for the donations, and takes them back when asked, when the relay %s", async (_name, leavesLineOpen) => {
  const { relay, pc } = await connected();
  relay.leavesLineOpen = leavesLineOpen;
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

it.each([
  ["no longer knows its key", false],
  ["removed it", true],
])("asks for a new link when the relay %s, and works with it", async (_name, removed) => {
  const { relay, pc, link } = await connected();
  const id = relay.installs()[0] as string;
  if (removed) relay.removeInstall(id);
  else {
    relay.forgetReadKey(id);
    relay.drop();
  }
  await until(() => expect(pc.card).toMatchObject({ status: "needs-you", problem: containing("Make a new link"), needs: "new-link" }));
  expect(await pc.kofi.handlers["donations.kofiLink"]({})).toMatchObject({ ok: false });
  const made = await pc.newLink();
  if (!made.ok) throw new Error(made.message);
  expect(made.link).not.toBe(link);
  await until(() => expect(pc.card).toMatchObject({ status: "connecting", relay: "online", problem: null }));
  await relay.fromKofi(made.link, kofiSample({ from_name: "Back" }));
  await until(() => expect(pc.names).toEqual(["First", "Back"]));
});

it("stops the old link at once when a new one is made, and learns the new link's token", async () => {
  const { relay, pc, link } = await connected();
  const made = await pc.newLink();
  if (!made.ok) throw new Error(made.message);
  expect(await relay.fromKofi(link, kofiSample())).toBe(404);
  expect(pc.card).toMatchObject({ status: "connecting", heardFrom: false });
  await relay.fromKofi(made.link, kofiSample({ verification_token: "another", from_name: "New" }));
  await until(() => expect(pc.names).toEqual(["First", "New"]));
  expect(pc.card).toMatchObject({ status: "on" });
  // It is the link after a restart too.
  await pc.close();
  await pc.open();
  expect(await pc.link()).toBe(made.link);
});

it("disconnects at once when the relay can't be reached, and has it remove the link later", async () => {
  const { relay, pc } = await connected();
  await relay.goAway();
  expect(await pc.world.donations.handlers["donations.disconnect"]({ provider: "kofi" })).toEqual({ ok: true });
  expect(pc.card).toMatchObject({ status: "off", relay: "idle", connectedAt: null, thisMonth: 1 });
  expect([...pc.keyring.entries.values()].join()).not.toContain("/k/");
  await pc.close();
  await relay.comeBack();
  expect(relay.installs()).toHaveLength(1);
  await pc.open();
  await until(() => expect(relay.installs()).toEqual([]));
  await until(() => expect(pc.keyring.entries.size).toBe(0));
  expect(pc.card).toMatchObject({ status: "off" });
});

it("says in plain words why no link could be made, and never keeps half of one", async () => {
  const { relay, pc } = await setUp();
  const asked = () => pc.kofi.handlers["donations.kofiLink"]({});
  relay.busy = true;
  expect(await asked()).toMatchObject({ ok: false, message: containing("Wait a few minutes") });
  relay.busy = "today";
  expect(await asked()).toMatchObject({ ok: false, message: containing("Try again tomorrow") });
  relay.busy = false;
  // The relay makes a link only for a Twitch account: without a sign-in it isn't even asked.
  pc.twitch = null;
  expect(await asked()).toMatchObject({ ok: false, message: containing("Sign in to Twitch first") });
  pc.twitch = "the-streamers-twitch-token";
  relay.twitch = "refused";
  expect(await asked()).toMatchObject({ ok: false, message: containing("Sign in to Twitch first") });
  relay.twitch = "away";
  expect(await asked()).toMatchObject({ ok: false, message: containing("couldn't reach Twitch") });
  relay.twitch = "fine";
  expect(relay.installs()).toEqual([]);
  pc.keyring.failWith = new Error("locked");
  expect(await asked()).toMatchObject({ ok: false, message: containing("password store") });
  pc.keyring.failWith = null;
  await until(() => expect(relay.installs()).toEqual([]));
  await relay.goAway();
  // Nothing says whether this PC is online: the streamer is told how to tell.
  expect(await asked()).toMatchObject({ ok: false, message: containing("If other sites work on this PC, the relay is down") });
  // Twitch is connected, so it is the relay: the streamer's internet is not blamed.
  pc.online = true;
  expect(await asked()).toMatchObject({ ok: false, message: containing("Your internet connection is working") });
  expect(pc.card).toMatchObject({ status: "off", relayReady: true });
});

it("makes no link and sends nothing while ShowSteward's relay isn't online, and says so", async () => {
  const relay = await createFakeRelay({ now: relayNow });
  cleanup.push(() => relay.close());
  const pc = new Pc(relay);
  pc.waiting = true;
  await pc.open();
  cleanup.push(() => pc.close());
  expect(pc.card).toMatchObject({ status: "off", relayReady: false });
  for (const asked of [pc.kofi.handlers["donations.kofiLink"]({}), pc.newLink()])
    expect(await asked).toEqual({ ok: false, message: "Ko-fi can't be connected yet. Works once ShowSteward's relay is online." });
  expect(relay.installs()).toEqual([]);
  expect(pc.card).toMatchObject({ status: "off" });
});

it("says so when the password store can't be read, and carries on once it can", async () => {
  const { relay, pc, link } = await connected();
  await pc.close();
  pc.keyring.failWith = new Error("locked");
  await pc.open();
  expect(pc.card).toMatchObject({ status: "needs-you", problem: containing("password store") });
  expect(await pc.kofi.handlers["donations.kofiLink"]({})).toMatchObject({ ok: false });
  pc.keyring.failWith = null;
  await until(() => expect(pc.card).toMatchObject({ status: "on", relay: "online" }));
  expect(await pc.link()).toBe(link);
  expect(relay.installs()).toHaveLength(1);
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
