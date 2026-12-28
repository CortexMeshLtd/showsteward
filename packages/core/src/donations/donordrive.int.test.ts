import { afterEach, describe, expect, it } from "vitest";
import type { DonationOutcome } from "@showsteward/protocol";
import { createFakeTime } from "../twitch-fake/index.js";
import { createDonorDrive, type DonorDrive } from "./donordrive.js";
import { createFakeDonorDrive, type FakeDonorDrive } from "./fake-donordrive.js";
import { createCharityHarness, type CharityHarness } from "./charity-harness.js";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

const PAGE = "https://www.extra-life.org/index.cfm?fuseaction=donordrive.participant&participantID=19265";

/** `fast`: how far this PC's clock is ahead of DonorDrive's. */
async function setup(fast = 0): Promise<{ h: CharityHarness<DonorDrive>; fake: FakeDonorDrive }> {
  const time = createFakeTime();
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
  });

  it("follows a fundraising page: its total, and donations made after it was connected, with one question every 15 seconds", async () => {
    const { h, fake } = await setup();
    const page = fake.addPage({ displayName: "Bones plays for kids", id: 19_265, raisedBefore: 100 });
    fake.donate(page, { name: "Before", amount: 10 });
    await h.pass(60_000);
    expect(fake.requests).toEqual([]);
    expect(await connect(h, PAGE)).toEqual({ ok: true });
    expect(h.adapter.state()).toMatchObject({
      status: "on",
      account: "Bones plays for kids",
      campaign: {
        name: "Bones plays for kids",
        charity: "Extra Life 2026",
        raised: { value: 110, currency: "GBP" }, // DonorDrive names no currency: the streamer's own
        goal: { value: 500, currency: "GBP" },
        url: "https://www.example-charity.org/index.cfm?fuseaction=donordrive.participant&participantID=19265",
      },
    });
    await h.pass(2_000);
    const at = h.time.clock.now().getTime();
    fake.donate(page, { name: "Tin Can Tom", amount: 25, message: "Go on!" });
    fake.donate(page, { name: "Fee", amount: 15, isRegFee: true });
    await h.pass(1_000);
    fake.donate(page, { name: null, amount: 5 });
    fake.donate(page, { name: "Hides it", amount: null });
    await h.until("the donations", () => h.received.length === 2, 1_000);
    expect(h.received[0]).toEqual({
      key: "www.extra-life.org:DD1002",
      kind: "donation",
      at,
      donorName: "Tin Can Tom",
      amount: 25,
      currency: null,
      message: "Go on!",
      charity: "Extra Life 2026",
      test: false,
    });
    expect(h.received[1]).toMatchObject({ donorName: null, amount: 5 });
    await h.until("the new total", () => h.adapter.campaign()?.raised.value === 155, 1_000);
    await h.pass(5 * 60_000);
    expect(h.received).toHaveLength(2);
    gentle(fake);
    // Nothing new: "not modified", and the donations are left alone until the page changes.
    const quiet = fake.requests.slice(-8);
    expect(quiet.every((r) => r.status === 304 && !r.path.includes("/donations"))).toBe(true);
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

  it("honours Retry-After, tries again after a failure and after sleep, and says when the page has gone", async () => {
    const { h, fake } = await setup();
    const page = fake.addPage({ displayName: "Bones", id: 19_265 });
    await connect(h, PAGE);
    fake.slowDown = 120;
    await h.until("told to wait", () => h.adapter.state().status === "trouble", 1_000);
    expect(h.adapter.state().problem).toBe("www.extra-life.org asked ShowSteward to wait before asking again. It carries on by itself.");
    const asked = fake.requests.length;
    await h.pass(100_000);
    expect(fake.requests.length).toBe(asked);
    fake.slowDown = null;
    await h.until("on again", () => h.adapter.state().status === "on", 5_000);

    fake.answers = "down";
    await h.until("trouble", () => h.adapter.state().status === "trouble", 1_000);
    await h.pass(10 * 60_000);
    fake.answers = "properly";
    fake.donate(page, { name: "While away" });
    await h.sleep(3_600_000);
    await h.until("the donation", () => h.received.length === 1, 5_000);

    fake.pages = [];
    await h.until("gone", () => h.adapter.state().status === "needs-you", 1_000);
    expect(h.adapter.state()).toMatchObject({
      problem: "Your fundraising page is no longer on www.extra-life.org. Paste the address of your new page to follow that one.",
      needs: "page",
    });
  });

  it("takes a team's page and a short name, and says in plain words why an address was not taken", async () => {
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
    expect(await no()).toBe("give.site.org has no fundraising page at that address. Open your page in a browser and copy its address again.");
    fake.answers = "web-page";
    expect(await no()).toContain("give.site.org didn't answer as a DonorDrive site.");
    fake.answers = "odd";
    expect(await no()).toContain("didn't answer as a DonorDrive site.");
    fake.answers = "down";
    expect(await no()).toBe("give.site.org is busy just now. Wait a minute, then try again.");
    fake.answers = "properly";
    fake.movedTo = "https://elsewhere.org/somebody";
    expect(await no()).toContain("give.site.org sends visitors on to another site.");
    fake.movedTo = "http://127.0.0.1/somebody";
    expect(await no()).toContain("didn't answer as a DonorDrive site.");
    fake.movedTo = null;
    // The page followed before is still followed.
    expect(h.adapter.state()).toMatchObject({ account: "The Mining Crew" });
    gentle(fake);

    expect(await h.adapter.disconnect()).toEqual({ ok: true });
    expect(h.adapter.state()).toMatchObject({ status: "off", campaign: null });
    await h.pass(1_000);
    const asked = fake.requests.length;
    await h.pass(60_000);
    expect(fake.requests.length).toBe(asked);
  });
});
