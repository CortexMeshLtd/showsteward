import { afterEach, describe, expect, it } from "vitest";
import type { DonationOutcome } from "@showsteward/protocol";
import { createDonorDrive, type DonorDrive } from "./donordrive.js";
import { createFakeDonorDrive, type FakeDonorDrive } from "./fake-donordrive.js";
import { createCharityHarness, newNetworkTime, type CharityHarness } from "./charity-harness.js";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

const PAGE = "https://www.extra-life.org/index.cfm?fuseaction=donordrive.participant&participantID=19265";

/** `fast`: how far this PC's clock is ahead of DonorDrive's. */
async function setup(fast = 0): Promise<{ h: CharityHarness<DonorDrive>; fake: FakeDonorDrive }> {
  const time = newNetworkTime();
  let h: CharityHarness<DonorDrive> | null = null;
  const fake = await createFakeDonorDrive({ now: () => (h ? h.time.clock : time.clock).now().getTime() - fast });
  cleanup.push(() => fake.stop());
  h = await createCharityHarness((deps) => createDonorDrive({ ...deps, mode: { fake: fake.url } }), time);
  cleanup.push(() => h.close());
  return { h, fake };
}

/** Connecting waits for its turn (one question every 15 seconds), so the clock moves meanwhile. */
async function connect(h: CharityHarness<DonorDrive>, address: string): Promise<DonationOutcome> {
  let outcome: DonationOutcome | null = null;
  void Promise.resolve(h.adapter.handlers["donations.donorDriveConnect"]({ address })).then((o) => (outcome = o));
  await h.until("an answer", () => outcome !== null, 1_000);
  return outcome!;
}

/** Their rule: one question every 15 seconds at most. */
function gentle(fake: FakeDonorDrive): void {
  const gaps = fake.requests.slice(1).map((r, i) => r.at - fake.requests[i]!.at);
  expect(Math.min(...gaps, Infinity)).toBeGreaterThanOrEqual(15_000);
}

describe("DonorDrive", () => {
  it("tells of a donation by this PC's clock, so one made now is not taken for one from before when that clock is fast", async () => {
    const { h, fake } = await setup(3_600_000);
    const page = fake.addPage({ displayName: "Bones plays for kids", id: 19_265 });
    expect(await connect(h, PAGE)).toEqual({ ok: true });
    await h.pass(60_000);
    fake.donate(page, { name: "Now", amount: 5 });
    const made = h.time.clock.now().getTime();
    await h.until("the donation", () => h.received.length === 1, 1_000);
    expect(Math.abs((h.received[0]?.at ?? 0) - made)).toBeLessThanOrEqual(1_000);
    expect(h.received[0]).toMatchObject({ charity: "Extra Life 2026", test: false });
  });

  it("asks again when the total is ahead of the list, and after a restart asks only for what is new", async () => {
    const { h, fake } = await setup();
    const page = fake.addPage({ displayName: "Bones", id: 19_265 });
    await connect(h, PAGE);
    await h.pass(60_000);
    const late = fake.donate(page, { name: "Late in the list", listed: false });
    await h.pass(40_000);
    expect(h.received).toHaveLength(0);
    late.listed = true;
    await h.until("the late one", () => h.received.length === 1, 1_000);
    await h.sleep(2 * 3_600_000);
    fake.donate(page, { name: "Last one seen" });
    await h.until("the last one", () => h.received.length === 2, 1_000);
    await h.pass(60_000);
    await h.close();
    await h.time.advance(2 * 3_600_000);
    fake.donate(page, { name: "While closed" });
    await h.time.advance(60_000);
    await h.open();
    await h.until("what came while closed", () => h.received.some((d) => d.donorName === "While closed"), 1_000);
    // The hour before the last one seen is looked at again, in case one was listed late; donations.ts drops the repeat.
    expect(h.received.map((d) => d.donorName)).toEqual(["Late in the list", "Last one seen", "Last one seen", "While closed"]);
    gentle(fake);
  });

  it("asks no address on this computer or its network, nor one a site sends it on to, and keeps the page followed before", async () => {
    const { h, fake } = await setup();
    fake.addPage({ displayName: "The Mining Crew", kind: "team", id: 77, alias: "mining-crew" });
    expect(await connect(h, "extra-life.org/mining-crew")).toEqual({ ok: true });
    expect(h.adapter.state()).toMatchObject({ status: "on", account: "The Mining Crew" });
    // Followed by its number from here on, so a new short name changes nothing.
    await h.pass(20_000);
    expect(fake.requests.at(-1)?.path).toContain("/teams/77");

    const before = fake.requests.length;
    for (const address of [
      "https://127.0.0.1/p/1",
      "https://localhost/p/1",
      "https://192.168.1.4/p/1",
      "https://site.org:8443/p/1",
      "ftp://site.org/p/1",
      "hello",
    ])
      expect(await h.adapter.handlers["donations.donorDriveConnect"]({ address })).toMatchObject({ ok: false });
    expect(fake.requests.slice(before).every((r) => r.path.includes("/teams/77"))).toBe(true);

    const no = async (address = "https://give.site.org/somebody"): Promise<string> => {
      const outcome = await connect(h, address);
      return outcome.ok ? "ok" : outcome.message;
    };
    fake.movedTo = "https://elsewhere.org/somebody";
    expect(await no()).toContain("give.site.org sends visitors on to another site.");
    fake.movedTo = "http://127.0.0.1/somebody";
    expect(await no()).toContain("didn't answer as a DonorDrive site.");
    fake.movedTo = null;
    // The page followed before is still followed.
    expect(h.adapter.state()).toMatchObject({ account: "The Mining Crew" });
  });
});
