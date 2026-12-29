import { DONATION_LIMITS, donationsStateSchema, donationRecordSchema, type DonationProviderId } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { schedulerArea } from "../scheduler/index.js";
import type { MemoryFileSystem } from "../settings/index.js";
import { donationLogArea } from "./area.js";
import { fakeService, keptLog, newDisk, newTime, START, startWorld } from "./harness.js";
import { OFF_STATE, type DonationAdapter, type DonationSink, type IncomingDonation } from "./types.js";

const MIN = 60_000;
const HOUR = 60 * MIN;

/** ShowSteward running with one connected service. `restart` closes it, waits, and starts it again on the same disk. */
async function running(options: { fs?: MemoryFileSystem; closed?: "list" | "play-when-live" } = {}) {
  const time = newTime();
  const fs = options.fs ?? newDisk();
  const service = fakeService();
  const open = () => startWorld({ adapters: [service.adapter], ...time, fs, logger: silentLogger });
  const r = {
    time,
    fs,
    service,
    world: await open(),
    async restart(awayMs: number): Promise<void> {
      await r.world.stop();
      await time.advance(awayMs);
      r.world = await open();
    },
  };
  if (options.closed) await r.world.settings.update(schedulerArea, (s) => ({ ...s, closedDonations: options.closed ?? "list" }));
  return r;
}
type Running = Awaited<ReturnType<typeof running>>;

const list = async (r: Running, provider: DonationProviderId = "tiltify") =>
  (await r.world.donations.handlers["donations.recent"]({ provider, limit: 500 })).events;
const card = (r: Running) => {
  const found = r.world.donations.state().services.find((s) => s.provider === "tiltify");
  if (!found) throw new Error("no card");
  return found;
};
const call = <T>(work: T | Promise<T>): Promise<T> => Promise.resolve(work);

describe("a donation that arrives while ShowSteward is open", () => {
  it("is published once with the service's name, listed and counted, and a repeat is dropped, also after a restart", async () => {
    const r = await running();
    await r.time.advance(MIN);
    const at = r.time.now() - 1000;
    await r.service.give({ key: "a", at, amount: 12.5, charity: "Made-up Charity" });
    await Promise.all([r.service.give({ key: "a", at }), r.service.give({ key: "b", at }), r.service.give({ key: "b", at })]);
    expect(r.world.published.map((p) => [p.event.type, p.event.source, p.event.timestamp, p.test, p.quiet])).toEqual([
      ["donation.received", "tiltify", at, false, undefined],
      ["donation.received", "tiltify", at, false, undefined],
    ]);
    expect(r.world.published[0]?.event.payload).toEqual({
      provider: "tiltify",
      donorName: "Jo Example",
      amount: { value: 12.5, currency: "GBP" },
      message: "Hello",
      charity: "Made-up Charity",
    });
    expect(card(r)).toMatchObject({ thisMonth: 2, last: { outcome: "played", reason: null } });
    for (const line of await list(r)) expect(donationRecordSchema.strict().safeParse(line).success).toBe(true);
    await r.restart(MIN);
    await r.service.give({ key: "a", at: r.time.now() });
    expect(r.world.published).toEqual([]);
    expect(await list(r)).toHaveLength(2);
  });

  it("gives each kind its own event, and a private donor neither a name nor a message", async () => {
    const r = await running();
    await r.time.advance(MIN);
    const at = r.time.now();
    await r.service.give({ key: "1", at, kind: "membership", tier: "Gold", first: false });
    await r.service.give({ key: "2", at, kind: "shop-order", items: 3 });
    await r.service.give({ key: "3", at, kind: "commission", donorName: null, message: "from Sam" });
    await r.service.give({ key: "4", at, donorName: "  " });
    expect(r.world.published.map((p) => [p.event.type, p.event.payload])).toMatchObject([
      ["donation.membership", { tier: "Gold", first: false }],
      ["donation.shop_order", { items: 3 }],
      ["donation.commission", { donorName: "Someone", message: "" }],
      ["donation.received", { donorName: "Someone", message: "Hello" }],
    ]);
    // The list tells them apart too, also after a restart.
    await r.restart(MIN);
    const lines = new Map((await list(r)).map((d) => [d.kind, d]));
    expect(lines.get("membership")).toMatchObject({ tier: "Gold", first: false });
    expect(lines.get("shop-order")).toMatchObject({ items: 3 });
    expect(lines.get("commission")).toMatchObject({ anonymous: true });
    expect(lines.get("donation")?.anonymous).toBeUndefined();
  });

  it('keeps no name, only "Someone", while Hide supporters\' names is on, but keeps the message (decision record 65)', async () => {
    const r = await running();
    await r.time.advance(MIN);
    expect(card(r).hideNames).toBe(false);
    await r.world.donations.handlers["donations.set"]({ provider: "tiltify", hideNames: true });
    expect(card(r).hideNames).toBe(true);
    await r.service.give({ key: "1", at: r.time.now(), donorName: "Marlow Finch", message: "for the cats" });
    await r.world.donations.handlers["donations.set"]({ provider: "tiltify", hideNames: false });
    await r.service.give({ key: "2", at: r.time.now(), donorName: "Rookwood" });
    expect(r.world.published.map((p) => p.event.payload)).toMatchObject([{ donorName: "Someone", message: "for the cats" }, { donorName: "Rookwood" }]);
    const lines = await list(r);
    expect(lines.map((d) => d.donorName).sort()).toEqual(["Rookwood", "Someone"]);
    expect(lines.find((d) => d.donorName === "Someone")?.anonymous).toBeUndefined();
    await r.world.settings.flush();
    expect(JSON.stringify([...r.fs.files.values()])).not.toContain("Marlow");
  });

  it("is cut to length on one line, and an amount that can't be right is left out", async () => {
    const r = await running();
    await r.time.advance(MIN);
    const at = r.time.now();
    await r.service.give({ key: "1", at, donorName: `${"x".repeat(99)}\u{1F600}`, message: `one\r\ntwo\u0000 ${"y".repeat(3000)}`, currency: null });
    const [event] = r.world.published.map((p) => p.event.payload as { donorName: string; message: string; amount: { currency: string } });
    expect(event?.donorName).toBe("x".repeat(99));
    expect(event?.message.startsWith("one two yyy")).toBe(true);
    expect(event?.message).toHaveLength(1000);
    expect(event?.amount.currency).toBe("GBP");
    await r.service.give({ key: "2", at, donorName: "Jo\u202E", message: "\u2067hi\u202E there" });
    expect(r.world.published.pop()?.event.payload).toMatchObject({ donorName: "Jo", message: "hi there" });
    for (const amount of [NaN, -1, Infinity, DONATION_LIMITS.maxAmount + 1]) await r.service.give({ key: `bad ${amount}`, at, amount });
    expect(r.world.published).toHaveLength(1);
  });

  it("stays quiet under the smallest amount in the streamer's own currency, or with the alert off, and is listed and counted", async () => {
    const r = await running();
    await r.time.advance(MIN);
    const at = r.time.now();
    const set = r.world.donations.handlers["donations.set"];
    await set({ provider: "tiltify", smallest: 1 });
    await r.service.give({ key: "1", at, amount: 0.99 });
    await r.service.give({ key: "2", at, amount: 1 });
    await r.service.give({ key: "3", at, amount: 0.5, currency: "USD" });
    await set({ provider: "tiltify", playAlerts: false });
    await r.service.give({ key: "4", at, amount: 50 });
    expect(r.world.published.map((p) => p.quiet)).toEqual(["alerts", undefined, undefined, "alerts"]);
    expect((await list(r)).map((d) => [d.outcome, d.reason]).sort()).toEqual(
      [
        ["listed", "Alert switched off for Tiltify"],
        ["listed", "Under your £1.00 minimum"],
        ["played", null],
        ["played", null],
      ].sort(),
    );
    expect(card(r)).toMatchObject({ thisMonth: 4, smallest: 1, playAlerts: false });
  });

  it("is listed with the reason when its alert did not play", async () => {
    const r = await running();
    await r.time.advance(MIN);
    r.world.alerts.missing = 'Your "Donation" alert is switched off.';
    await r.service.give({ key: "1", at: r.time.now() });
    r.world.alerts.missing = null;
    r.world.alerts.slow = true;
    await r.service.give({ key: "2", at: r.time.now() });
    expect((await list(r)).map((d) => d.outcome).sort()).toEqual(["listed", "queued"]);
    const second = r.world.published[1]?.event.id ?? "";
    r.world.ended(second, "Skipped by the streamer.");
    expect((await list(r)).find((d) => d.id === second)).toMatchObject({ outcome: "listed", reason: "Skipped by the streamer." });
    r.world.ended(second, null);
    r.world.ended(second, "Skipped by the streamer.");
    expect((await list(r)).find((d) => d.id === second)).toMatchObject({ outcome: "played", reason: null });
  });

  it("plays when the disk is full, is not taken from the service until it is written, and then does not play twice", async () => {
    const r = await running();
    await r.time.advance(MIN);
    const write = r.fs.writeAtomic.bind(r.fs);
    r.fs.writeAtomic = () => Promise.reject(Object.assign(new Error("full"), { code: "ENOSPC" }));
    const donation = { key: "1", at: r.time.now() };
    await expect(r.service.give(donation)).rejects.toThrow();
    await expect(r.service.give(donation)).rejects.toThrow();
    // So does one that came late and takes its turn, once the list can be saved.
    await r.time.advance(HOUR);
    const late = { key: "2", at: r.time.now() - 5 * MIN };
    await expect(r.service.give(late)).rejects.toThrow();
    expect(r.world.published).toHaveLength(1);
    r.fs.writeAtomic = write;
    await r.service.give(donation);
    expect(r.world.published).toHaveLength(1);
    await r.service.give(late);
    await r.service.give(late);
    await r.time.advance(MIN);
    expect(r.world.published.map((p) => p.quiet)).toEqual([undefined, "later"]);
    expect(r.world.played).toHaveLength(1);
    expect([...r.fs.files.values()].join()).toContain("Jo Example");
  });

  it("is on disk before anything hears of it", async () => {
    const r = await running();
    await r.time.advance(MIN);
    let heard = -1;
    const write = r.fs.writeAtomic.bind(r.fs);
    r.fs.writeAtomic = (path, text) => {
      if (heard === -1 && path.includes("donation-log") && text.includes("Jo Example")) heard = r.world.published.length;
      return write(path, text);
    };
    await r.service.give({ key: "1", at: r.time.now() });
    expect([heard, r.world.published.length]).toEqual([0, 1]);
  });
});

describe("when a service was connected", () => {
  it("stays the same through trouble, a sign-in that is opened and a restart, and starts afresh after a disconnect or with another campaign", async () => {
    const r = await running();
    r.service.set("off");
    await r.time.advance(HOUR);
    expect(card(r).connectedAt).toBeNull();
    r.service.set("on");
    const connectedAt = r.time.now();
    for (const status of ["trouble", "connecting"] as const) {
      r.service.set(status);
      await r.restart(HOUR);
      r.service.set("on");
      expect(card(r).connectedAt).toBe(connectedAt);
    }
    r.service.follow("another");
    expect(card(r).connectedAt).toBe(r.time.now());
  });

  it("is kept from a list saved before it said what it was connected to", async () => {
    const r = await running();
    await r.world.settings.update(donationLogArea, (all) => ({
      ...all,
      services: { ...all.services, tiltify: { ...all.services.tiltify, connectedAt: START - HOUR, connectedTo: "" } },
    }));
    r.service.set("on");
    expect(card(r).connectedAt).toBe(START - HOUR);
    r.service.follow("another");
    expect(card(r).connectedAt).toBe(START);
  });
});

describe("an alert that has to wait its turn", () => {
  it("is said to wait until it has played, also on a line further down, and windows hear that the list changed", async () => {
    const r = await running();
    await r.time.advance(MIN);
    r.world.alerts.slow = true;
    for (const key of ["a", "b"]) await r.service.give({ key, at: r.time.now() });
    expect((await list(r)).map((d) => [d.outcome, d.reason])).toEqual([
      ["queued", null],
      ["queued", null],
    ]);
    const first = r.world.published[0]?.event.id ?? "";
    const before = card(r);
    r.world.ended(first, "It did not show on stream.");
    expect((await list(r)).find((d) => d.id === first)).toMatchObject({ outcome: "listed", reason: "It did not show on stream." });
    expect(card(r).changes).toBeGreaterThan(before.changes);
  });

  it("is listed when ShowSteward closed before its turn", async () => {
    const r = await running();
    await r.time.advance(MIN);
    r.world.alerts.slow = true;
    await r.service.give({ key: "a", at: r.time.now() });
    await r.restart(MIN);
    expect(await list(r)).toMatchObject([{ outcome: "listed", reason: "ShowSteward closed before its alert played" }]);
    expect(r.world.published).toEqual([]);
  });
});

describe("donations that come late, after the service or the relay was away", () => {
  it("are heard of everywhere at once, and their alerts are let in a few at a time, whether or not a stream is on", async () => {
    const r = await running();
    await r.time.advance(HOUR);
    r.world.alerts.waiting = 2;
    const at = r.time.now() - 30 * MIN;
    for (let i = 9; i >= 0; i--) await r.service.give({ key: `${i}`, at: at + i * 1000, donorName: `${i}` });
    await r.time.advance(MIN);
    const names = new Map(r.world.published.map((p) => [p.event.id, (p.event.payload as { donorName: string }).donorName]));
    expect([...names.values()]).toEqual([..."9876543210"]);
    expect(r.world.published.every((p) => p.quiet === "later")).toBe(true);
    expect(r.world.played).toEqual([]);
    expect((await list(r)).every((d) => d.outcome === "queued")).toBe(true);
    expect(r.world.donations.state().waiting).toBe(0);
    // One made just now does not stand behind them.
    await r.service.give({ key: "new", at: r.time.now(), donorName: "new" });
    expect(r.world.published.slice(10).map((p) => p.quiet)).toEqual([undefined]);
    r.world.alerts.waiting = 0;
    r.world.laneChanged();
    await r.time.advance(MIN);
    expect(r.world.played.map((p) => names.get(p.id))).toEqual([..."0123456789"]);
    expect(r.world.published).toHaveLength(11);
    expect((await list(r)).every((d) => d.outcome === "played")).toBe(true);
  });

  it("keep to the streamer's choices as they are when their turn comes", async () => {
    const r = await running();
    await r.time.advance(HOUR);
    r.world.alerts.waiting = 2;
    await r.service.give({ key: "a", at: r.time.now() - 30 * MIN });
    await r.world.donations.handlers["donations.set"]({ provider: "tiltify", playAlerts: false });
    r.world.alerts.waiting = 0;
    r.world.laneChanged();
    await r.time.advance(MIN);
    expect(r.world.played.map((p) => p.quiet)).toEqual(["alerts"]);
    expect(r.world.published).toHaveLength(1);
    expect(await list(r)).toMatchObject([{ outcome: "listed", reason: "Alert switched off for Tiltify" }]);
  });

  it("are counted once, and play at the next stream, when ShowSteward closed before their turn", async () => {
    const r = await running({ closed: "play-when-live" });
    await r.time.advance(HOUR);
    r.world.alerts.waiting = 2;
    await r.service.give({ key: "a", at: r.time.now() - 30 * MIN });
    expect(r.world.published.map((p) => p.quiet)).toEqual(["later"]);
    await r.restart(HOUR);
    await r.service.give({ key: "a", at: r.time.now() - 30 * MIN });
    expect(r.world.donations.state().waiting).toBe(1);
    r.world.goLive(r.time.now());
    await r.time.advance(1000);
    expect(r.world.published).toEqual([]);
    expect(r.world.played).toHaveLength(1);
    expect(await list(r)).toMatchObject([{ outcome: "played" }]);
  });

  it("are listed at the next start when ShowSteward closed before their turn, and not counted again", async () => {
    const r = await running();
    await r.time.advance(HOUR);
    r.world.alerts.waiting = 2;
    await r.service.give({ key: "a", at: r.time.now() - 30 * MIN });
    await r.restart(HOUR);
    await r.time.advance(1000);
    expect(r.world.published).toEqual([]);
    expect(await list(r)).toMatchObject([{ outcome: "listed" }]);
  });

  it("are counted at the next start when the version that kept them had not", async () => {
    const r = await running();
    await r.time.advance(HOUR);
    r.world.alerts.waiting = 2;
    await r.service.give({ key: "a", at: r.time.now() - 30 * MIN });
    await r.world.settings.update(donationLogArea, (all) => ({
      ...all,
      services: { ...all.services, tiltify: { ...all.services.tiltify, donations: all.services.tiltify.donations.map(({ counted: _, ...d }) => d) } },
    }));
    await r.restart(HOUR);
    await r.time.advance(1000);
    expect(r.world.published.map((p) => p.quiet)).toEqual(["everything"]);
  });
});

describe("a donation made while ShowSteward was closed", () => {
  it('is listed, with no alert and no rule, by "list"', async () => {
    const r = await running();
    await r.restart(HOUR);
    await r.service.give({ key: "1", at: r.time.now() - 30 * MIN });
    expect(r.world.published.map((p) => p.quiet)).toEqual(["everything"]);
    expect((await list(r))[0]).toMatchObject({ outcome: "listed", reason: "Arrived while ShowSteward was closed" });
    expect(r.world.donations.state().waiting).toBe(0);
  });

  it("waits for the next stream, plays in the order they were made, a few at a time, and once, also when ShowSteward restarts in the middle", async () => {
    const r = await running({ closed: "play-when-live" });
    await r.restart(HOUR);
    const at = r.time.now() - 30 * MIN;
    for (const [key, later] of [
      ["c", 3],
      ["a", 1],
      ["d", 4],
      ["b", 2],
    ] as const)
      await r.service.give({ key, at: at + later * 1000, donorName: key });
    expect(r.world.published).toEqual([]);
    expect(r.world.donations.state().waiting).toBe(4);
    expect((await list(r)).every((d) => d.outcome === "waiting" && d.reason === null)).toBe(true);
    // Still there after another restart, and nothing plays until a stream starts.
    await r.restart(HOUR);
    await r.time.advance(MIN);
    expect(r.world.published).toEqual([]);
    const started = r.time.now();
    r.world.goLive(started);
    await r.time.advance(300);
    r.world.alerts.waiting = 2;
    await r.time.advance(MIN);
    const names = () => r.world.published.map((p) => (p.event.payload as { donorName: string }).donorName);
    const before = names();
    expect(before[0]).toBe("a");
    expect(before.length).toBeLessThan(4);
    await r.restart(MIN);
    r.world.foundLive(started);
    await r.time.advance(MIN);
    expect([...before, ...names()]).toEqual(["a", "b", "c", "d"]);
    expect(r.world.published.every((p) => p.quiet === undefined)).toBe(true);
    expect(r.world.donations.state().waiting).toBe(0);
    expect((await list(r)).every((d) => d.outcome === "played")).toBe(true);
  });

  it("keeps the rest for the next stream when this one ends", async () => {
    const r = await running({ closed: "play-when-live" });
    await r.restart(HOUR);
    for (const key of ["a", "b"]) await r.service.give({ key, at: r.time.now() - MIN });
    r.world.alerts.waiting = 5;
    r.world.goLive(r.time.now());
    await r.time.advance(MIN);
    r.world.goOffline();
    r.world.alerts.waiting = 0;
    r.world.laneChanged();
    await r.time.advance(MIN);
    expect(r.world.published).toEqual([]);
    r.world.goLive(r.time.now(), { late: true });
    await r.time.advance(MIN);
    expect(r.world.published).toHaveLength(2);
  });

  it("plays in a stream that was already running when ShowSteward opened, though the service hands it over a moment after", async () => {
    const r = await running({ closed: "play-when-live" });
    await r.restart(HOUR);
    r.world.goLive(r.time.now() - 5 * MIN, { late: true });
    await r.time.advance(1000);
    await r.service.give({ key: "last night", at: r.time.now() - 30 * MIN });
    await r.time.advance(1000);
    expect(r.world.published.map((p) => p.quiet)).toEqual([undefined]);
    expect(r.world.donations.state().waiting).toBe(0);
  });

  it("waits again when ShowSteward closed in the middle of a stream and is opened with none on", async () => {
    const r = await running({ closed: "play-when-live" });
    await r.restart(HOUR);
    for (const key of ["a", "b"]) await r.service.give({ key, at: r.time.now() - MIN });
    r.world.alerts.waiting = 5;
    r.world.goLive(r.time.now());
    await r.time.advance(MIN);
    await r.restart(24 * HOUR);
    // Twitch has not said yet whether a stream is on.
    await r.time.advance(MIN);
    expect(r.world.published).toEqual([]);
    r.world.goLive(r.time.now());
    await r.time.advance(MIN);
    expect(r.world.published).toHaveLength(2);
  });

  it("goes on playing when the stream drops and comes back", async () => {
    const r = await running({ closed: "play-when-live" });
    await r.restart(HOUR);
    for (const key of ["a", "b"]) await r.service.give({ key, at: r.time.now() - MIN });
    r.world.alerts.waiting = 5;
    r.world.goLive(r.time.now());
    await r.time.advance(MIN);
    r.world.goOffline();
    r.world.alerts.waiting = 0;
    r.world.laneChanged();
    await r.time.advance(MIN);
    expect(r.world.published).toEqual([]);
    r.world.goLive(r.time.now(), { newStream: false });
    await r.time.advance(MIN);
    expect(r.world.published).toHaveLength(2);
  });

  it("plays at once when it was made during the stream that is still running", async () => {
    const r = await running({ closed: "play-when-live" });
    const started = r.time.now();
    r.world.goLive(started);
    await r.restart(5 * MIN);
    r.world.foundLive(started);
    await r.service.give({ key: "a", at: r.time.now() - MIN });
    await r.time.advance(1000);
    expect(r.world.published).toHaveLength(1);
  });

  it("is listed when the streamer changes their mind, and follows the smallest amount as it is then", async () => {
    const r = await running({ closed: "play-when-live" });
    await r.restart(HOUR);
    await r.service.give({ key: "a", at: r.time.now() - MIN, amount: 2 });
    await r.world.donations.handlers["donations.set"]({ provider: "tiltify", smallest: 3 });
    r.world.goLive(r.time.now());
    await r.time.advance(1000);
    expect(r.world.published.map((p) => p.quiet)).toEqual(["alerts"]);
    r.world.goOffline();
    await r.restart(HOUR);
    await r.service.give({ key: "b", at: r.time.now() - MIN, amount: 4 });
    expect(r.world.donations.state().waiting).toBe(1);
    await r.world.settings.update(schedulerArea, (s) => ({ ...s, closedDonations: "list" as const }));
    await r.time.settle();
    expect(r.world.published.map((p) => p.quiet)).toEqual(["everything"]);
    expect(r.world.donations.state().waiting).toBe(0);
  });

  it("is only listed when it is the service's own test", async () => {
    const r = await running({ closed: "play-when-live" });
    await r.restart(HOUR);
    await r.service.give({ key: "t", at: r.time.now() - MIN, test: true });
    expect(r.world.donations.state()).toMatchObject({ waiting: 0 });
    expect((await list(r))[0]).toMatchObject({ outcome: "listed", test: true });
    expect(card(r).thisMonth).toBe(0);
  });
});

describe("the list", () => {
  it("keeps 30 days and 500 lines, and never drops one that waits for a stream", async () => {
    const r = await running({ closed: "play-when-live" });
    await r.restart(HOUR);
    await r.service.give({ key: "waits", at: r.time.now() - MIN });
    await r.time.advance(1000);
    for (let i = 0; i < DONATION_LIMITS.keptEvents + 5; i++) await r.service.give({ key: `n${i}`, at: r.time.now() });
    // What is kept, not what the list gives: that is cut to 500 anyway.
    expect(r.world.settings.get(donationLogArea).services.tiltify.donations).toHaveLength(DONATION_LIMITS.keptEvents);
    await r.restart(31 * 24 * HOUR);
    expect((await list(r)).filter((d) => d.outcome !== "waiting")).toEqual([]);
    expect(r.world.donations.state().waiting).toBe(1);
  }, 30_000);

  it("counts what was lost, by month", async () => {
    const r = await running();
    r.service.missed(3);
    r.service.missed(1);
    expect(card(r)).toMatchObject({ missedThisMonth: 4 });
    await r.time.advance(31 * 24 * HOUR);
    expect(card(r)).not.toHaveProperty("missedThisMonth");
  });

  it("has names in neither the logs nor the settings that can be exported", async () => {
    const { logger, text } = keptLog();
    const service = fakeService();
    const time = newTime();
    const fs = newDisk();
    const world = await startWorld({ adapters: [service.adapter], ...time, fs, logger });
    await time.advance(MIN);
    // A choice of the streamer's, so there is a settings file that can be exported.
    await world.donations.handlers["donations.set"]({ provider: "tiltify", smallest: 1 });
    await service.give({ key: "secret-key", at: time.now(), message: "a private word" });
    await expect(service.give({ key: "x", at: time.now(), amount: NaN })).resolves.toBeUndefined();
    for (const hidden of ["Jo Example", "a private word", "secret-key"]) expect(text()).not.toContain(hidden);
    await world.settings.flush();
    const exported = [...fs.files].filter(([file]) => !file.includes("donation-log"));
    expect(exported.length).toBeGreaterThan(0);
    for (const [, content] of exported) expect(content).not.toContain("Jo Example");
  });
});

describe("what windows ask for", () => {
  it("always gives every service, in a form the contract accepts, at once and after a change", async () => {
    const r = await running();
    const states: unknown[] = [];
    r.world.donations.subscribe((state) => states.push(state));
    await r.time.advance(MIN);
    for (let i = 0; i < 20; i++) await r.service.give({ key: `${i}`, at: r.time.now() });
    expect(states.length).toBeLessThan(5);
    await r.time.advance(1000);
    expect(states.at(-1)).toEqual(r.world.donations.state());
    expect(donationsStateSchema.safeParse(states.at(-1)).error).toBeUndefined();
    expect(r.world.donations.state().services.map((s) => [s.provider, s.status])).toEqual([
      ["kofi", "off"],
      ["tiltify", "on"],
      ["donordrive", "off"],
      ["twitch-charity", "off"],
      ["streamelements", "off"],
      ["streamlabs", "off"],
      ["patreon", "off"],
      ["fourthwall", "off"],
    ]);
  });

  it("plays a made-up donation as a test, without listing it, and says why when it can't", async () => {
    const r = await running();
    const test = (kind: "donation" | "membership") => call(r.world.donations.handlers["donations.test"]({ provider: "tiltify", kind, amount: 7 }));
    await r.world.donations.handlers["donations.setCurrency"]({ currency: "EUR" });
    expect(await test("membership")).toEqual({ ok: true });
    expect(r.world.published).toMatchObject([
      { test: true, event: { type: "donation.membership", source: "tiltify", payload: { provider: "tiltify", amount: { value: 7, currency: "EUR" } } } },
    ]);
    expect(await list(r)).toEqual([]);
    r.world.alerts.skipped = "Only while you are live.";
    expect(await test("donation")).toEqual({ ok: false, message: "No test was played. Only while you are live." });
    r.world.alerts.notOnStream = "The overlay is hidden.";
    expect(await test("donation")).toEqual({ ok: false, message: "No test was played. The overlay is hidden." });
    expect(r.world.published).toHaveLength(2);
  });

  it("plays the same alert again and nothing else", async () => {
    const r = await running();
    await r.time.advance(MIN);
    await r.service.give({ key: "1", at: r.time.now() });
    const id = r.world.published[0]?.event.id ?? "";
    const replay = (of: string) => call(r.world.donations.handlers["donations.replay"]({ id: of }));
    expect(await replay(id)).toEqual({ ok: true });
    expect(r.world.alerts.again).toEqual([id]);
    expect(r.world.published).toHaveLength(1);
    expect(card(r).thisMonth).toBe(1);
    expect(await replay("gone")).toMatchObject({ ok: false });
  });

  it("disconnecting keeps the list and forgets when it was connected", async () => {
    const r = await running();
    await r.time.advance(MIN);
    await r.service.give({ key: "1", at: r.time.now() });
    expect(await call(r.world.donations.handlers["donations.disconnect"]({ provider: "tiltify" }))).toEqual({ ok: true });
    expect(card(r)).toMatchObject({ status: "off", connectedAt: null, thisMonth: 1 });
    expect(await list(r)).toHaveLength(1);
    // One that is not built yet has nothing to disconnect.
    expect(await call(r.world.donations.handlers["donations.disconnect"]({ provider: "donordrive" }))).toEqual({ ok: true });
  });
});

describe("the saved list", () => {
  it("drops a line that can't be read and keeps the rest", () => {
    const line = {
      id: "1",
      provider: "kofi",
      kind: "donation",
      at: START,
      donorName: "Jo",
      amount: { value: 1, currency: "GBP" },
      message: "",
      outcome: "played",
      reason: null,
      test: false,
    };
    const parsed = donationLogArea.parse({ services: { kofi: { connectedAt: "x", donations: [line, { ...line, at: -1 }, 7], seen: ["a", 4], month: null } } });
    expect(parsed.services.kofi).toEqual({ connectedAt: null, connectedTo: "", donations: [line], seen: ["a"], month: { id: "", count: 0, missed: 0 } });
    expect(parsed.services.tiltify.donations).toEqual([]);
  });

  it("from before it kept which stream the waiting ones play in is read, and they wait for the next", () => {
    expect(donationLogArea.parse({ services: {}, playingWaiting: true }).playingFor).toBeNull();
    expect(donationLogArea.parse({ services: {}, playingFor: START }).playingFor).toBe(START);
  });
});

describe("Patreon and Fourthwall's payments (decision record 65)", () => {
  /** A Patreon adapter that does as it is told, beside the usual one. */
  async function withPatreon() {
    let sink: DonationSink | null = null;
    const patreon: DonationAdapter<"patreon"> = {
      provider: "patreon",
      connectedTo: () => "me/campaign",
      state: () => ({
        provider: "patreon",
        ...OFF_STATE,
        status: "on",
        relay: "online",
        relayReady: true,
        page: "",
        signingIn: false,
        linked: 0,
        notes: [],
        unpausedAt: null,
      }),
      start(to) {
        sink = to;
        return Promise.resolve();
      },
      stop: () => Promise.resolve(),
      retry: () => undefined,
      disconnect: () => Promise.resolve({ ok: true }),
    };
    const time = newTime();
    const service = fakeService();
    const world = await startWorld({ adapters: [service.adapter, patreon], ...time, fs: newDisk(), logger: silentLogger });
    await time.advance(MIN);
    const give = (d: Partial<IncomingDonation> & { key: string }): Promise<void> =>
      sink!.receive({ kind: "membership", at: time.now(), donorName: "Rookwood", amount: 5, currency: "GBP", message: "", test: false, ...d });
    return { world, give, service, time };
  }

  it("gives a gift to chat its count and item, keeps a hidden supporter's message, and only lists what was caught up with", async () => {
    const r = await running();
    await r.time.advance(MIN);
    const at = r.time.now();
    await r.service.give({ key: "1", at, kind: "chat-gift", items: 5, item: "Hoodie", amount: 25 });
    await r.service.give({ key: "2", at, nameHidden: "Someone", message: "Keep it up" });
    await r.service.give({ key: "3", at, listOnly: "Fourthwall didn't send it at the time" });
    expect(r.world.published.map((p) => [p.event.type, p.quiet, p.event.payload])).toMatchObject([
      ["donation.chat_gift", undefined, { donorName: "Jo Example", count: 5, item: "Hoodie", amount: { value: 25, currency: "GBP" } }],
      ["donation.received", undefined, { donorName: "Someone", message: "Keep it up" }],
      ["donation.received", "everything", {}],
    ]);
    const lines = new Map((await list(r)).map((d) => [d.id, d]));
    const [gift, hidden, caught] = r.world.published.map((p) => lines.get(p.event.id));
    expect(gift).toMatchObject({ kind: "chat-gift", items: 5, item: "Hoodie" });
    expect(hidden).toMatchObject({ donorName: "Someone", message: "Keep it up", anonymous: true });
    expect(caught).toMatchObject({ outcome: "listed", reason: "Fourthwall didn't send it at the time" });
  });

  it("lists a Patreon renewal without its alert, and its rules still run", async () => {
    const r = await withPatreon();
    await r.give({ key: "new", tier: "Gold", first: true });
    await r.give({ key: "again", tier: "Gold", first: false });
    expect(r.world.published.map((p) => [p.event.type, p.quiet, (p.event.payload as { first: boolean }).first])).toEqual([
      ["donation.membership", undefined, true],
      ["donation.membership", "alerts", false],
    ]);
    const lines = (await r.world.donations.handlers["donations.recent"]({ provider: "patreon", limit: 10 })).events;
    expect(lines.find((d) => d.first === false)).toMatchObject({ outcome: "listed", reason: "No alert for renewals" });
    await r.world.stop();
  });

  it("keeps Hide supporters' names and the Fourthwall note as the streamer's choices", async () => {
    const r = await running();
    await r.world.donations.handlers["donations.set"]({ provider: "fourthwall", hideNames: true, noteSeen: true });
    await r.world.donations.handlers["donations.set"]({ provider: "fourthwall", playAlerts: false });
    expect(r.world.donations.state().services.find((s) => s.provider === "fourthwall")).toMatchObject({ hideNames: true, noteSeen: true, playAlerts: false });
  });
});
