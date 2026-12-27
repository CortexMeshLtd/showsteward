/** Twitch charity with the real sign-in, Helix client and EventSub client against the fake Twitch. */
import { describe, expect, it } from "vitest";
import { createEventSub } from "../eventsub/index.js";
import { createHelixClient } from "../helix/index.js";
import { silentLogger, type HttpResponse } from "../ports/index.js";
import { createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { createCharityHarness } from "./charity-harness.js";
import { createTwitchCharity, readTwitchCampaign, twitchMoney } from "./twitch-charity.js";

const streamer: FakeUser = { id: "1001", login: "comedymonkey", displayName: "comedymonkey" };
const ok = (body: unknown): HttpResponse => ({ status: 200, headers: {}, body: JSON.stringify(body) });
const money = (value: number, currency = "GBP"): object => ({ value, decimal_places: 2, currency });
const whose = { broadcaster_user_id: "1001", broadcaster_user_login: "comedymonkey", broadcaster_user_name: "comedymonkey" };
const campaign = (current: number, target = 100_000, id = "c-1"): Record<string, unknown> => ({
  id,
  charity_name: "Cats Protection",
  charity_description: "Cats",
  charity_logo: "https://example.org/cat.png",
  charity_website: "https://www.example.org",
  current_amount: money(current),
  target_amount: money(target),
});
const gift = (id: string, value: number, from: object = {}): Record<string, unknown> => ({
  ...whose,
  id,
  campaign_id: "c-1",
  user_id: "2002",
  user_login: "mossy_owl",
  user_name: "Mossy_Owl",
  charity_name: "Cats Protection",
  charity_website: "https://www.example.org",
  amount: money(value),
  ...from,
});

async function setup(features: "charity"[] = ["charity"]) {
  const t = await createTwitchHarness();
  let running: object[] = [];
  let broken = false;
  t.twitch.route("GET /helix/charity/campaigns", (_req, url, owner) => {
    if (broken) return { status: 500, headers: {}, body: "" };
    if (!owner.scopes.includes("channel:read:charity")) return { status: 401, headers: {}, body: "{}" };
    return ok({ data: url.searchParams.get("broadcaster_id") === owner.user.id ? running : [] });
  });
  await t.signIn(streamer, features);
  const helix = createHelixClient({ tokens: t.auth, http: t.twitch, clock: t.time.clock, logger: silentLogger, schedule: t.time.schedule });
  const eventSub = createEventSub({ auth: t.auth, helix, connect: t.eventSub.connect, clock: t.time.clock, logger: silentLogger, schedule: t.time.schedule });
  const h = await createCharityHarness((deps) => createTwitchCharity({ ...deps, auth: t.auth, helix, eventSub }), t.time);
  eventSub.start();
  await t.time.advance(5_000);
  return {
    ...t,
    h,
    service: eventSub,
    running: (list: object[]) => (running = list),
    breaks: (on: boolean) => (broken = on),
    asked: () => t.eventSub.subscriptions().filter((s) => s.type.startsWith("channel.charity_campaign")),
    lists: () => t.twitch.calls.filter((c) => c.path === "/helix/charity/campaigns").length,
  };
}

describe("Twitch charity", () => {
  it("is off and asks for nothing until Twitch allows it, and is on from then", async () => {
    const t = await setup([]);
    expect(t.h.adapter.state()).toMatchObject({ status: "off", allowed: false, campaign: null, problem: null });
    expect(t.asked()).toEqual([]);
    // Nobody who does not use it hears of a missing permission.
    expect(t.service.state().skipped.filter((k) => k.type.includes("charity"))).toEqual([]);
    t.running([campaign(41_200)]);
    await t.signIn(streamer, ["charity"]);
    await t.time.advance(5_000);
    expect(t.h.adapter.state()).toMatchObject({
      status: "on",
      allowed: true,
      account: "comedymonkey",
      campaign: {
        name: "Cats Protection",
        charity: "Cats Protection",
        raised: { value: 412, currency: "GBP" },
        goal: { value: 1000 },
        url: "https://www.example.org/",
      },
    });
    expect(t.asked()).toHaveLength(4);
  });

  it("hands each donation on once, as made now whatever this PC's clock says, and nothing from another channel", async () => {
    const t = await setup();
    // Twitch's own time for it is behind this PC's: the PC's clock is fast.
    const now = t.time.clock.now().getTime();
    const id = t.eventSub.notify("channel.charity_campaign.donate", gift("don-1", 1250), { timestamp: now - 300_000 });
    t.eventSub.redeliver(id);
    t.eventSub.notify("channel.charity_campaign.donate", gift("don-2", 500, { broadcaster_user_id: "9999" }));
    t.eventSub.notify("channel.charity_campaign.donate", gift("don-3", 500, { amount: { value: "lots" } }));
    t.eventSub.notify("channel.charity_campaign.donate", gift("don-4", 300, { amount: { value: 300, decimal_places: 0, currency: "JPY" } }));
    await t.time.settle();
    expect(t.h.received).toEqual([
      {
        key: "don-1",
        kind: "donation",
        at: now,
        donorName: "Mossy_Owl",
        amount: 12.5,
        currency: "GBP",
        message: "",
        charity: "Cats Protection",
        test: false,
      },
      expect.objectContaining({ key: "don-4", amount: 300, currency: "JPY" }),
    ]);
  });

  it("keeps the total current: progress before the start, an end with its last total, and nothing late brings it back", async () => {
    const t = await setup();
    const { adapter } = t.h;
    const event = (type: string, c: object) => t.eventSub.notify(`channel.charity_campaign.${type}`, { ...whose, ...c });
    expect(adapter.campaign()).toBeNull();
    event("progress", campaign(5_000, 0));
    await t.time.settle();
    expect(adapter.campaign()).toMatchObject({ raised: { value: 50 }, goal: null }); // 0 is "no goal set"
    event("start", campaign(5_000, 20_000));
    event("progress", campaign(7_500, 20_000));
    await t.time.settle();
    expect(adapter.campaign()).toMatchObject({ raised: { value: 75 }, goal: { value: 200 } });
    event("stop", campaign(8_000, 20_000));
    event("progress", campaign(7_900, 20_000));
    await t.time.settle();
    expect(adapter.campaign()).toBeNull();
    expect(adapter.state()).toMatchObject({ status: "on", campaign: null });
    expect(adapter.lastCampaign()).toMatchObject({ raised: { value: 80 } });
  });

  it("reads the campaign again after the connection dropped, and keeps asking when Twitch does not answer", async () => {
    const t = await setup();
    t.running([campaign(10_000)]);
    t.eventSub.drop();
    await t.time.settle();
    expect(t.h.adapter.state()).toMatchObject({ status: "trouble", problem: expect.stringContaining("can't reach Twitch") as string });
    await t.time.advance(20_000);
    expect(t.h.adapter.state()).toMatchObject({ status: "on", campaign: { raised: { value: 100 } } });
    t.breaks(true);
    t.running([campaign(30_000)]);
    await t.time.advance(11 * 60_000);
    t.breaks(false);
    const before = t.lists();
    await t.time.advance(5 * 60_000);
    expect(t.lists()).toBeGreaterThan(before);
    expect(t.h.adapter.campaign()).toMatchObject({ raised: { value: 300 } });
    // It ended while nothing said so.
    t.running([]);
    await t.time.advance(11 * 60_000);
    expect(t.h.adapter.campaign()).toBeNull();
    expect(t.h.adapter.lastCampaign()).toMatchObject({ raised: { value: 300 } });
  });

  it("says when Twitch stops allowing it or the sign-in ends, and stays off once disconnected until it is turned on again", async () => {
    const t = await setup();
    t.running([campaign(10_000)]);
    await t.signIn(streamer, [], ["user:read:chat"]);
    await t.time.advance(5_000);
    expect(t.h.adapter.state()).toMatchObject({
      status: "needs-you",
      allowed: false,
      problem: expect.stringContaining("Allow it again") as string,
      needs: "allow",
    });
    await t.signIn(streamer, ["charity"]);
    await t.time.advance(5_000);
    expect(t.h.adapter.state().status).toBe("on");

    await t.h.adapter.disconnect();
    await t.time.advance(5_000);
    expect(t.h.adapter.state()).toMatchObject({ status: "off", allowed: true, campaign: null, problem: null });
    expect(t.asked()).toEqual([]);
    await t.h.close();
    await t.h.open();
    await t.time.advance(5_000);
    expect(t.h.adapter.state().status).toBe("off");
    t.h.adapter.retry();
    await t.time.advance(5_000);
    expect(t.h.adapter.state()).toMatchObject({ status: "on", campaign: { raised: { value: 100 } } });

    // Another channel signs in: the first one's campaign is not theirs.
    t.running([]);
    await t.signIn({ id: "3003", login: "rookwood", displayName: "Rookwood" }, ["charity"], undefined, true);
    await t.time.advance(5_000);
    expect(t.h.adapter.state()).toMatchObject({ status: "on", account: "Rookwood", campaign: null });
    expect(t.h.adapter.lastCampaign()).toBeNull();
  });
});

describe("Twitch's amounts", () => {
  it("are whole numbers with a number of decimals beside them, and anything else is no amount", () => {
    expect(twitchMoney({ value: 10000, decimal_places: 2, currency: "USD" })).toEqual({ value: 100, currency: "USD" });
    expect(twitchMoney({ value: 1500, decimal_places: 0, currency: "JPY" })).toEqual({ value: 1500, currency: "JPY" });
    for (const odd of [
      null,
      { value: 1.5, decimal_places: 2, currency: "USD" },
      { value: -1, decimal_places: 2, currency: "USD" },
      { value: 1, currency: "USD" },
    ])
      expect(twitchMoney(odd)).toBeNull();
    expect(twitchMoney({ value: 1, decimal_places: 2, currency: "dollars" })).toBeNull();
    expect(readTwitchCampaign({ ...campaign(1), charity_website: "javascript:alert(1)", target_amount: null }, 5)).toMatchObject({ url: null, goal: null });
    expect(readTwitchCampaign({ ...campaign(1), current_amount: null }, 5)).toBeNull();
  });
});
