import { DONATION_LIMITS, donationsStateSchema, donationRecordSchema, type DonationProviderId } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { schedulerArea } from "../scheduler/index.js";
import type { MemoryFileSystem } from "../settings/index.js";
import { donationLogArea } from "./area.js";
import { fakeService, newDisk, newTime, START, startWorld } from "./harness.js";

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

describe("donations that come late, after the service or the relay was away", () => {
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
});

describe("the list", () => {
  it("counts what was lost, by month", async () => {
    const r = await running();
    r.service.missed(3);
    r.service.missed(1);
    expect(card(r)).toMatchObject({ missedThisMonth: 4 });
    await r.time.advance(31 * 24 * HOUR);
    expect(card(r)).not.toHaveProperty("missedThisMonth");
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
      ["throne", "off"],
      ["bmac", "off"],
    ]);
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
    expect(parsed.services.kofi).toEqual({
      connectedAt: null,
      connectedTo: "",
      donations: [line],
      notes: [],
      seen: ["a"],
      month: { id: "", count: 0, missed: 0 },
    });
    expect(parsed.services.tiltify.donations).toEqual([]);
  });

  it("from before it kept which stream the waiting ones play in is read, and they wait for the next", () => {
    expect(donationLogArea.parse({ services: {}, playingWaiting: true }).playingFor).toBeNull();
    expect(donationLogArea.parse({ services: {}, playingFor: START }).playingFor).toBe(START);
  });
});

describe("donations: what the scenarios don't show", () => {
  it("marks a private donor in the list, and never tells anyone the name or what was written", async () => {
    const r = await running();
    await r.time.advance(MIN);
    const at = r.time.now();
    await r.service.give({ key: "1", at, donorName: null, message: "from Sam" });
    await r.service.give({ key: "2", at, nameHidden: "Someone", message: "Keep it up" });
    await r.service.give({ key: "3", at, message: "Hello" });
    expect(r.world.published.map((p) => p.event.payload)).toMatchObject([
      { donorName: "Someone", message: "" },
      { donorName: "Someone", message: "Keep it up" },
      { donorName: "Jo Example", message: "Hello" },
    ]);
    const lines = new Map((await list(r)).map((d) => [d.id, d.anonymous]));
    expect(r.world.published.map((p) => lines.get(p.event.id))).toEqual([true, true, undefined]);
  });

  it("stays quiet under the smallest amount in the streamer's own currency only, with the alert off, or when it is only to be listed", async () => {
    const r = await running();
    await r.time.advance(MIN);
    const at = r.time.now();
    const set = r.world.donations.handlers["donations.set"];
    await set({ provider: "tiltify", smallest: 1 });
    await r.service.give({ key: "1", at, amount: 0.99 });
    await r.service.give({ key: "2", at, amount: 0.5, currency: "USD" });
    await r.service.give({ key: "3", at, listOnly: "Fourthwall didn't send it at the time" });
    await set({ provider: "tiltify", playAlerts: false });
    await r.service.give({ key: "4", at, amount: 50 });
    expect(r.world.published.map((p) => p.quiet)).toEqual(["alerts", undefined, "everything", "alerts"]);
    const reasons = new Map((await list(r)).map((d) => [d.id, d.reason]));
    expect(r.world.published.map((p) => reasons.get(p.event.id))).toEqual([
      "Under your £1.00 minimum",
      null,
      "Fourthwall didn't send it at the time",
      "Alert switched off for Tiltify",
    ]);
    // One choice changed leaves the others as they were.
    await set({ provider: "fourthwall", hideNames: true, noteSeen: true, smallest: 2 });
    await set({ provider: "fourthwall", playAlerts: false });
    const fourthwall = r.world.donations.state().services.find((s) => s.provider === "fourthwall");
    expect([card(r), fourthwall]).toMatchObject([{ smallest: 1 }, { hideNames: true, noteSeen: true, smallest: 2, playAlerts: false }]);
  });

  it("keeps to the streamer's choice as it is when a late one's turn comes", async () => {
    const r = await running();
    await r.time.advance(HOUR);
    r.world.alerts.waiting = 2;
    await r.service.give({ key: "a", at: r.time.now() - 30 * MIN });
    const before = card(r).changes;
    await r.world.donations.handlers["donations.set"]({ provider: "tiltify", playAlerts: false });
    r.world.alerts.waiting = 0;
    r.world.laneChanged();
    await r.time.advance(MIN);
    expect(r.world.played.map((p) => p.quiet)).toEqual(["alerts"]);
    expect(await list(r)).toMatchObject([{ outcome: "listed", reason: "Alert switched off for Tiltify" }]);
    expect(card(r).changes).toBeGreaterThan(before);
  });

  it("says that ShowSteward closed before its turn, and does not play it at the next start", async () => {
    const r = await running();
    await r.time.advance(MIN);
    r.world.alerts.slow = true;
    await r.service.give({ key: "a", at: r.time.now() });
    await r.restart(MIN);
    expect(await list(r)).toMatchObject([{ outcome: "listed", reason: "ShowSteward closed before its alert played" }]);
    expect(r.world.published).toEqual([]);
  });

  it("puts one from earlier in its place in the list, and keeps 30 days and 500 lines, but never drops one that waits for a stream", async () => {
    const r = await running({ closed: "play-when-live" });
    await r.restart(HOUR);
    for (const [key, minutes] of [
      ["b", 20],
      ["d", 40],
      ["a", 10],
      ["c", 30],
    ] as const)
      await r.service.give({ key, at: r.time.now() - minutes * MIN, donorName: key });
    expect((await list(r)).map((d) => d.donorName)).toEqual(["a", "b", "c", "d"]);
    for (let i = 0; i < DONATION_LIMITS.keptEvents; i++) await r.service.give({ key: `n${i}`, at: r.time.now() });
    // What is kept, not what the list gives: that is cut to 500 anyway.
    const kept = () => r.world.settings.get(donationLogArea).services.tiltify.donations;
    expect(kept()).toHaveLength(DONATION_LIMITS.keptEvents);
    await r.restart(29 * 24 * HOUR);
    expect(kept()).toHaveLength(DONATION_LIMITS.keptEvents);
    await r.restart(2 * 24 * HOUR);
    await r.world.settings.flush();
    expect(kept().map((d) => d.donorName)).toEqual(["a", "b", "c", "d"]);
    expect(r.world.donations.state().waiting).toBe(4);
  }, 30_000);

  it("plays a made-up one as a test without listing it, and says why when it can't", async () => {
    const r = await running();
    const test = () => Promise.resolve(r.world.donations.handlers["donations.test"]({ provider: "tiltify", kind: "donation", amount: 7, surprise: false }));
    expect([await test(), await list(r)]).toEqual([{ ok: true }, []]);
    expect(r.world.published).toMatchObject([{ test: true, event: { payload: { amount: { value: 7 } } } }]);
    r.world.alerts.skipped = "Only while you are live.";
    expect(await test()).toEqual({ ok: false, message: "No test was played. Only while you are live." });
  });

  it("keeps the list when a service is disconnected, and forgets when it was connected", async () => {
    const r = await running();
    await r.time.advance(MIN);
    await r.service.give({ key: "1", at: r.time.now() });
    await r.world.donations.handlers["donations.disconnect"]({ provider: "tiltify" });
    expect(card(r)).toMatchObject({ status: "off", connectedAt: null, thisMonth: 1 });
    expect(await list(r)).toHaveLength(1);
  });
});
