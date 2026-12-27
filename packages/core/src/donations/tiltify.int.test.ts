import { request } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { createFakeTime } from "../twitch-fake/index.js";
import { charitiesArea } from "./charities-area.js";
import { createFakeTiltify, type FakeTiltify, type FakeTiltifyCampaign } from "./fake-tiltify.js";
import { createCharityHarness, type CharityHarness } from "./charity-harness.js";
import { createTiltify, type Tiltify } from "./tiltify.js";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

type Harness = CharityHarness<Tiltify>;

/** `fast`: how far this PC's clock is ahead of Tiltify's. */
async function setup(fast = 0, relayReady = true): Promise<{ h: Harness; fake: FakeTiltify }> {
  const time = createFakeTime();
  let h: Harness | null = null;
  const fake = await createFakeTiltify({ now: () => (h ? h.time.clock : time.clock).now().getTime() - fast });
  cleanup.push(() => fake.stop());
  h = await createCharityHarness((deps) => createTiltify({ ...deps, mode: { fake: fake.url }, relay: fake.url, relayReady }), time);
  cleanup.push(() => h.close());
  return { h, fake };
}

const call = <R>(asked: unknown): Promise<R> => Promise.resolve(asked as R);
const signInUrl = async (h: Harness): Promise<string> => {
  const started = await call<{ ok: boolean; url: string }>(h.adapter.handlers["donations.tiltifySignIn"]({}));
  expect(started.ok).toBe(true);
  return started.url;
};
/** What the streamer's browser does with the address: follows it, and shows the last page. */
async function signIn(h: Harness): Promise<string> {
  const page = await (await fetch(await signInUrl(h))).text();
  await h.time.settle();
  return page;
}
async function follow(h: Harness, campaign: FakeTiltifyCampaign): Promise<void> {
  await signIn(h);
  await h.until("the list of campaigns", () => h.adapter.state().campaigns !== null);
  expect(await call(h.adapter.handlers["donations.tiltifyCampaign"]({ id: campaign.id }))).toEqual({ ok: true });
  await h.until("the campaign", () => h.adapter.state().status === "on");
}
const about = (fake: FakeTiltify, part: string): string[] => fake.requests.filter((r) => r.includes(part));

describe("Tiltify", () => {
  it("refuses to start a sign-in while ShowSteward's relay isn't online, and asks nothing of anyone", async () => {
    const { h, fake } = await setup(0, false);
    expect(h.adapter.state()).toMatchObject({ status: "off", relayReady: false });
    expect(await call(h.adapter.handlers["donations.tiltifySignIn"]({}))).toEqual({
      ok: false,
      message: "Tiltify can't be connected yet: its sign-in goes through ShowSteward's relay. Works once ShowSteward's relay is online.",
    });
    expect(h.adapter.state()).toMatchObject({ status: "off", problem: null });
    expect(fake.requests).toEqual([]);
  });

  it("signs in through the relay, lists the campaigns live and newest first with teams marked, and follows the one chosen", async () => {
    const { h, fake } = await setup();
    expect(h.adapter.state()).toMatchObject({ status: "off", account: "", campaigns: null, campaign: null });
    await h.pass(60_000);
    expect(fake.requests).toEqual([]); // nothing is asked before the streamer connects
    fake.addCampaign({ name: "Old one", status: "retired" });
    const cats = fake.addCampaign({ name: "Cats in hats", goal: "1000.00", raisedBefore: 200 });
    fake.addCampaign({ name: "Our team", team: true });
    fake.addCampaign({ name: "Not published", status: "unpublished" });
    cats.milestones = [
      { name: "Shave my head", active: true, amount: { currency: "GBP", value: "500.00" } },
      { name: "Hidden", active: false, amount: { currency: "GBP", value: "50.00" } },
      { name: "Sing", active: true, amount: { currency: "GBP", value: "100.00" } },
    ];
    fake.donate(cats, { name: "Before", amount: "10.00" });
    await h.pass(5_000);

    expect(await signIn(h)).toContain("You&#39;re signed in to Tiltify");
    await h.until("the list", () => h.adapter.state().campaigns !== null);
    expect(h.adapter.state()).toMatchObject({
      status: "connecting",
      problem: null,
      account: "comedymonkey",
      campaigns: [
        { name: "Our team", live: true, team: true },
        { name: "Cats in hats", live: true, team: false, raised: { value: 210, currency: "GBP" } },
        { name: "Old one", live: false, team: false },
      ],
    });

    expect(await call(h.adapter.handlers["donations.tiltifyCampaign"]({ id: cats.id }))).toEqual({ ok: true });
    await h.until("milestones", () => h.adapter.campaign()?.milestones.length === 2);
    expect(h.adapter.state()).toMatchObject({
      status: "on",
      campaign: {
        name: "Cats in hats",
        charity: "Cats Protection",
        raised: { value: 210 },
        goal: { value: 1000, currency: "GBP" },
        milestones: [{ name: "Sing" }, { name: "Shave my head" }],
        url: "https://tiltify.com/@comedymonkey/cats-in-hats",
      },
    });
    const made = h.time.clock.now().getTime() + 1_000;
    await h.pass(1_000);
    fake.donate(cats, { name: "Mossy Owl", amount: "12.50", message: "For the cats", at: made });
    await h.pass(1_000);
    fake.donate(cats, { name: "Anonymous", amount: "3.00", currency: "USD" });
    fake.donate(cats, { name: "Not paid yet", at: null });
    await h.until("both donations", () => h.received.length === 2, 1_000);
    expect(h.received[0]).toEqual({
      key: "d-6",
      kind: "donation",
      at: made,
      donorName: "Mossy Owl",
      amount: 12.5,
      currency: "GBP",
      message: "For the cats",
      charity: "Cats Protection",
      test: false,
    });
    expect(h.received[1]).toMatchObject({ donorName: null, amount: 3, currency: "USD" });
    await h.until("the new total", () => h.adapter.campaign()?.raised.value === 225.5, 1_000);
    await h.pass(60_000);
    expect(h.received).toHaveLength(2); // "Before" never played, and nothing twice
    expect(about(fake, "/causes/")).toHaveLength(1); // the charity's name is asked for once
  });

  it("follows a campaign whose charity's name can't be read, and names it once it can; a team's has it already", async () => {
    const { h, fake } = await setup();
    const cats = fake.addCampaign({ name: "Cats" });
    const dogs = fake.addCampaign({ name: "Dogs", team: true, cause: "Dogs Trust" });
    fake.causesDown = true;
    await follow(h, cats);
    expect(h.adapter.campaign()).toMatchObject({ name: "Cats", charity: "" });
    fake.causesDown = false;
    await h.until("the charity's name", () => h.adapter.campaign()?.charity === "Cats Protection", 5_000);
    expect(await call(h.adapter.handlers["donations.tiltifyCampaign"]({ id: dogs.id }))).toEqual({ ok: true });
    await h.until("the team's campaign", () => h.adapter.campaign()?.name === "Dogs", 1_000);
    expect(h.adapter.campaign()?.charity).toBe("Dogs Trust");
  });

  it.each(["newest", "oldest", "mixed"] as const)("reads every page whatever the order (%s), and hands donations on oldest first", async (order) => {
    const { h, fake } = await setup();
    const cats = fake.addCampaign({ name: "Cats" });
    await follow(h, cats);
    Object.assign(fake, { order, pageSize: 2 });
    const start = h.time.clock.now().getTime();
    await h.pass(8_000);
    for (let i = 0; i < 7; i++) fake.donate(cats, { name: `Donor ${i}`, at: start + 1_000 + i * 1_000 });
    await h.until("all seven", () => h.received.length === 7, 1_000);
    expect(h.received.map((d) => d.donorName)).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => `Donor ${i}`));
  });

  it("carries on over more pages than one round reads, and what came while ShowSteward was closed is handed on once it opens", async () => {
    const { h, fake } = await setup();
    const cats = fake.addCampaign({ name: "Cats" });
    await follow(h, cats);
    await h.pass(2_000);
    fake.donate(cats, { name: "First" });
    await h.until("the first", () => h.received.length === 1, 1_000);
    await h.pass(1_000);
    await h.close();
    Object.assign(fake, { pageSize: 1, order: "newest" });
    const closed = h.time.clock.now().getTime();
    await h.time.advance(30 * 60_000);
    for (let i = 0; i < 13; i++) fake.donate(cats, { name: `Away ${i}`, at: closed + 20 * 60_000 + i * 1000 });
    const before = fake.requests.length;
    await h.open();
    await h.until("the thirteen", () => h.received.filter((d) => d.donorName?.startsWith("Away")).length === 13, 1_000);
    // Asked from a little before the newest one seen, not from the beginning.
    const asked = new URL(`http://x${about({ ...fake, requests: fake.requests.slice(before) }, "/donations")[0]!.slice(4)}`);
    expect(Date.parse(asked.searchParams.get("completed_after") ?? "")).toBeGreaterThan(closed - 20 * 60_000);
    expect(h.received.filter((d) => d.donorName === "First").length).toBeLessThanOrEqual(2); // the framework drops the repeat
  });

  describe.each(["newest", "oldest"] as const)("loses nothing while catching up, with the %s first,", (order) => {
    /** 350 donations to read, made over six hours while nobody looked: they take four pages. */
    async function behind() {
      const { h, fake } = await setup();
      const cats = fake.addCampaign({ name: "Cats" });
      await follow(h, cats);
      fake.order = order;
      const start = h.time.clock.now().getTime();
      const names = Array.from({ length: 350 }, (_, i) => `Donor ${i}`);
      names.forEach((name, i) => fake.donate(cats, { name, at: start + (i + 1) * 60_000 }));
      await h.sleep(6 * 3_600_000);
      return { h, fake, all: [...names].sort(), got: () => h.received.map((d) => d.donorName ?? "").sort() };
    }

    it.each([1, 2, 3, 4])("when page %i is refused once", async (page) => {
      const { h, fake, all, got } = await behind();
      fake.stumbles = [...Array<number>(page - 1).fill(200), page % 2 === 0 ? 429 : 503];
      await h.until("all of them", () => h.received.length >= 350, 1_000);
      await h.pass(30_000);
      expect(got()).toEqual(all);
      expect(h.adapter.state()).toMatchObject({ status: "on", campaign: { raised: { value: 1750 } } });
    });

    it.each([0, 120, 349])("when one can't be written down after %i of them", async (after) => {
      const { h, all, got } = await behind();
      h.failsAfter = after;
      await h.until("all of them", () => h.received.length >= 350, 1_000);
      await h.pass(30_000);
      expect(got()).toEqual(all);
    });
  });

  it("tells of a donation by this PC's clock, so one made now is not taken for one from before when that clock is fast", async () => {
    const { h, fake } = await setup(3_600_000);
    const cats = fake.addCampaign({ name: "Cats" });
    await follow(h, cats);
    await h.pass(60_000);
    fake.donate(cats, { name: "Now" });
    const made = h.time.clock.now().getTime();
    await h.until("the donation", () => h.received.length === 1, 1_000);
    expect(Math.abs((h.received[0]?.at ?? 0) - made)).toBeLessThanOrEqual(1_000);
  });

  it("refreshes the sign-in, keeps each new refresh token, and asks to sign in again only when it has really ended", async () => {
    const { h, fake } = await setup();
    const cats = fake.addCampaign({ name: "Cats" });
    fake.tokenSeconds = 600;
    await follow(h, cats);
    await h.pass(11 * 60_000);
    expect(about(fake, "POST /oauth/tiltify/token").length).toBeGreaterThanOrEqual(3);
    expect(h.adapter.state().status).toBe("on");
    // Tiltify stops taking the access token before its time: refreshed at once, nothing said.
    fake.endAccess();
    fake.donate(cats, { name: "After" });
    await h.until("the donation", () => h.received.length === 1, 1_000);

    // The relay is away when the token runs out: it keeps trying, and the sign-in is kept.
    // Nor is it lost when the relay refuses for a reason of its own, or Tiltify refuses the relay.
    for (const [status, error] of [
      [502, "tiltify_unreachable"],
      [400, "bad_request"],
      [401, "invalid_client"],
    ] as const) {
      fake.relaySays = { status, body: { error, message: "Not about the streamer." } };
      await h.until("trouble", () => h.adapter.state().status === "trouble", 5_000);
      expect(h.adapter.state().problem).toBe("ShowSteward can't reach Tiltify just now. It keeps trying, and donations made meanwhile are not lost.");
      fake.relaySays = null;
      await h.until("on again", () => h.adapter.state().status === "on", 5_000);
    }

    fake.endSignIns();
    await h.until("needs-you", () => h.adapter.state().status === "needs-you", 1_000);
    expect(h.adapter.state()).toMatchObject({
      problem: expect.stringContaining("Tiltify ended ShowSteward's sign-in") as string,
      needs: "sign-in",
      campaign: { name: "Cats" },
      campaigns: null,
    });
    await h.pass(1_000);
    const quiet = fake.requests.length;
    await h.pass(5 * 60_000);
    expect(fake.requests.length).toBe(quiet); // nothing is asked with a sign-in that has ended
    expect(await h.secrets.get("tiltify.session")).toBeNull();

    // Signing in again as the same person carries on with the same campaign, from where it was.
    fake.donate(cats, { name: "Meanwhile" });
    await signIn(h);
    await h.until("on again", () => h.adapter.state().status === "on" && h.received.some((d) => d.donorName === "Meanwhile"), 1_000);
  });

  it("waits as long as Tiltify asks, tries again after a failure, and starts again at once after the computer slept", async () => {
    const { h, fake } = await setup();
    const cats = fake.addCampaign({ name: "Cats" });
    await follow(h, cats);
    fake.slowDown = 300;
    await h.until("told to wait", () => h.adapter.state().status === "trouble", 1_000);
    expect(h.adapter.state().problem).toBe("Tiltify asked ShowSteward to wait before asking again. It carries on by itself.");
    const asked = fake.requests.length;
    await h.pass(250_000);
    expect(fake.requests.length).toBe(asked);
    fake.slowDown = null;
    await h.until("on again", () => h.adapter.state().status === "on", 5_000);

    fake.down = true;
    await h.until("trouble", () => h.adapter.state().status === "trouble", 1_000);
    await h.pass(10 * 60_000); // by now it only tries every five minutes
    fake.down = false;
    fake.donate(cats, { name: "While away" });
    await h.sleep(3 * 3_600_000);
    await h.pass(35_000);
    await h.until("the donation", () => h.received.length === 1);
    expect(h.adapter.state().status).toBe("on");
  });

  it("a campaign that has ended says so and cannot be chosen, and another is followed from when it is chosen", async () => {
    const { h, fake } = await setup();
    const cats = fake.addCampaign({ name: "Cats" });
    const dogs = fake.addCampaign({ name: "Dogs", team: true });
    const old = fake.addCampaign({ name: "Old", status: "retired" });
    await follow(h, cats);
    expect(await call(h.adapter.handlers["donations.tiltifyCampaign"]({ id: old.id }))).toEqual({
      ok: false,
      message: '"Old" has ended on Tiltify. Choose a campaign that is still running.',
    });
    expect(await call(h.adapter.handlers["donations.tiltifyCampaign"]({ id: "nobody's" }))).toMatchObject({ ok: false });
    expect(h.adapter.campaign()?.name).toBe("Cats");
    cats.status = "retired";
    await h.until("ended", () => h.adapter.state().status === "needs-you", 5_000);
    expect(h.adapter.state()).toMatchObject({ problem: expect.stringContaining('"Cats" has ended on Tiltify') as string, needs: "campaign" });

    fake.donate(dogs, { name: "Before", at: h.time.clock.now().getTime() - 60_000 });
    expect(await call(h.adapter.handlers["donations.tiltifyCampaign"]({ id: dogs.id }))).toEqual({ ok: true });
    await h.pass(2_000);
    fake.donate(dogs, { name: "To the team" });
    await h.until("the team's donation", () => h.received.length === 1, 1_000);
    expect(h.received[0]).toMatchObject({ donorName: "To the team" });
    expect(h.adapter.state()).toMatchObject({ status: "on", campaign: { name: "Dogs" } });
    expect(about(fake, `/team_campaigns/${dogs.id}/donations`).length).toBeGreaterThan(0);

    fake.campaigns = fake.campaigns.filter((c) => c !== dogs);
    await h.until("gone", () => h.adapter.state().status === "needs-you", 1_000);
    expect(h.adapter.state().problem).toBe('ShowSteward can\'t find "Dogs" on Tiltify any more. Choose another campaign.');
  });

  it("a sign-in that is stopped, late, refused or forged signs nobody in, and says what happened", async () => {
    const { h, fake } = await setup();
    fake.answersSignIn = "no";
    expect(await signIn(h)).toContain("The sign-in was stopped on Tiltify");
    expect(h.adapter.state()).toMatchObject({ status: "off", problem: "The sign-in was stopped on Tiltify. Try again if you want to connect it." });

    // A page that guesses the port but not the state, or uses another name for this computer, changes nothing.
    const url = new URL(await signInUrl(h));
    const port = url.searchParams.get("port")!;
    const back = `http://127.0.0.1:${port}/donations/tiltify`;
    expect((await fetch(`${back}?code=stolen&state=guess`)).status).toBe(403);
    expect((await fetch(`http://127.0.0.1:${port}/?state=${url.searchParams.get("state")}`)).status).toBe(404);
    const renamed = await new Promise<number>((resolve, reject) =>
      request(`${back}?code=stolen&state=${url.searchParams.get("state")}`, { headers: { Host: `evil.example:${port}` } }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      })
        .on("error", reject)
        .end(),
    );
    expect(renamed).toBe(403);
    expect(h.adapter.state().status).toBe("connecting");
    // The right state with a code Tiltify does not know.
    expect(await (await fetch(`${back}?code=stolen&state=${url.searchParams.get("state")}`)).text()).toContain("didn&#39;t accept that sign-in");
    expect(h.adapter.state()).toMatchObject({ status: "off", problem: "Tiltify didn't accept that sign-in. Try again." });
    // The log says which step was refused and why (lesson 65), and not with what.
    expect(h.logged()).toContain("did not accept a sign-in");
    expect(h.logged()).toContain("invalid_grant");
    expect(h.logged()).not.toContain("stolen");
    await expect(fetch(`${back}?code=x&state=${url.searchParams.get("state")}`)).rejects.toThrow(); // closed

    await signInUrl(h);
    await h.time.advance(10 * 60_000);
    expect(h.adapter.state()).toMatchObject({ status: "off", problem: "The Tiltify sign-in wasn't finished in time. Try again." });
    const third = new URL(await signInUrl(h));
    await h.adapter.handlers["donations.tiltifyCancel"]({});
    expect(h.adapter.state()).toMatchObject({ status: "off", problem: null });
    await expect(fetch(`http://127.0.0.1:${third.searchParams.get("port")}/donations/tiltify`)).rejects.toThrow();
    expect(await h.secrets.get("tiltify.session")).toBeNull();
  });

  it("disconnecting forgets everything, and no token or code is in the settings, the log or the state", async () => {
    const { h, fake } = await setup();
    const cats = fake.addCampaign({ name: "Cats" });
    await follow(h, cats);
    await h.pass(60_000);
    const said = h.logged() + JSON.stringify(h.adapter.state()) + JSON.stringify(h.settings().get(charitiesArea));
    expect(fake.secrets.length).toBeGreaterThanOrEqual(3);
    for (const secret of fake.secrets) expect(said).not.toContain(secret);
    for (const secret of fake.secrets.slice(1)) expect(h.registered.has(secret)).toBe(true);
    expect(await h.adapter.disconnect()).toEqual({ ok: true });
    expect(h.adapter.state()).toMatchObject({ status: "off", account: "", campaigns: null, campaign: null });
    expect(await h.secrets.get("tiltify.session")).toBeNull();
    expect(h.settings().get(charitiesArea).tiltify).toEqual({ account: null, follow: null });
    await h.pass(1_000);
    const asked = fake.requests.length;
    await h.pass(10 * 60_000);
    expect(fake.requests.length).toBe(asked);
  });
});
