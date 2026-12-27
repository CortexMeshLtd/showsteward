import type { TwitchConnectionState, TwitchConnectionStatus } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { TwitchNotification } from "../eventsub/index.js";
import { createHelixClient } from "../helix/index.js";
import { silentLogger } from "../ports/index.js";
import type { StreamStatusState } from "../stream-status/index.js";
import { createFakeStreamStats, createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { adTime, COUNTS_MS, createStreamStats, POLL_MS } from "./index.js";

const affiliate: FakeUser = { id: "1001", login: "comedymonkey", displayName: "comedymonkey", broadcasterType: "affiliate" };
const STARTED = "2026-12-17T11:00:00Z";

/** Stands in for the EventSub client: a test sends notifications and connection changes. */
function fakeEventSub() {
  const notified = new Set<(n: TwitchNotification) => void>();
  const changed = new Set<(s: TwitchConnectionState) => void>();
  let current: TwitchConnectionState = { state: "connected", since: 0, reason: null, active: [], skipped: [], lastEventAt: null };
  let serial = 0;
  return {
    onNotification: (l: (n: TwitchNotification) => void) => (notified.add(l), () => void notified.delete(l)),
    state: () => current,
    subscribe: (l: (s: TwitchConnectionState) => void) => (changed.add(l), () => void changed.delete(l)),
    setState(state: TwitchConnectionStatus) {
      current = { ...current, state };
      for (const l of [...changed]) l(current);
    },
    notify(type: string, event: Record<string, unknown>, timestamp = 0) {
      const n: TwitchNotification = {
        messageId: `m${++serial}`,
        subscriptionId: "s",
        type,
        version: "1",
        timestamp,
        event: { broadcaster_user_id: "1001", ...event },
      };
      for (const l of [...notified]) l(n);
    },
  };
}

/** Stands in for stream-status. */
function fakeLive() {
  const listeners = new Set<(s: StreamStatusState) => void>();
  let current: StreamStatusState = { state: "offline" };
  return {
    state: () => current,
    subscribe: (l: (s: StreamStatusState) => void) => (listeners.add(l), () => void listeners.delete(l)),
    set(live: boolean) {
      current = live ? { state: "live", startedAt: Date.parse(STARTED) } : { state: "offline" };
      for (const l of [...listeners]) l(current);
    },
  };
}

async function setup(options: { user?: FakeUser | null; features?: ("ads" | "alerts")[]; scopes?: string[]; live?: boolean } = {}) {
  const h = await createTwitchHarness();
  const user = options.user === undefined ? affiliate : options.user;
  if (user) await h.signIn(user, options.features ?? ["ads"], options.scopes);
  const fake = createFakeStreamStats(h.twitch, h.time.clock);
  const now = (): number => h.time.clock.now().getTime();
  const sec = (): number => Math.floor(now() / 1000);
  if (options.live) {
    fake.state.stream = { viewers: 128, startedAt: STARTED };
    fake.state.ads = { nextAdAt: sec() + 760, duration: 90, lastAdAt: sec() - 1800, prerollFreeTime: 2280, snoozeCount: 2, snoozeRefreshAt: sec() + 1200 };
  }
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  const eventSub = fakeEventSub();
  const live = fakeLive();
  if (options.live) live.set(true);
  const stats = createStreamStats({
    auth: h.auth,
    eventSub,
    helix,
    live,
    category: async () => {
      const { body } = await helix.request<{ data: { game_name: string }[] }>("broadcaster", { path: "channels", query: { broadcaster_id: affiliate.id } });
      return body.data[0]?.game_name || null;
    },
    clock: h.time.clock,
    logger: silentLogger,
    schedule: h.time.schedule,
  });
  const asked = (path: string): number => h.twitch.count(`/helix/${path}`);
  return { ...h, fake, stats, eventSub, live, now, sec, asked };
}

describe("stream stats: keeping the figures current", () => {
  it("reads everything while live, asks for viewers and ads once a minute and the counts every five, and stops polling offline", async () => {
    const t = await setup({ live: true });
    t.stats.start();
    await t.time.settle();
    const start = t.now();
    expect(t.stats.state()).toEqual({
      signedIn: true,
      viewers: 128,
      followers: 4812,
      subs: { total: 96, points: 112 },
      subsWhy: null,
      category: "Minecraft",
      ads: {
        nextAdAt: (Math.floor(start / 1000) + 760) * 1000,
        durationSeconds: 90,
        lastAdAt: (Math.floor(start / 1000) - 1800) * 1000,
        prerollFreeUntil: start + 2_280_000,
        snoozeCount: 2,
        snoozeRefreshAt: (Math.floor(start / 1000) + 1200) * 1000,
        breakEndsAt: null,
        runAgainAt: null,
      },
      adsWhy: null,
    });

    // A minute on: new viewers and category from Get Streams; the counts wait for five minutes.
    t.fake.state.stream = { viewers: 140, startedAt: STARTED };
    t.fake.state.category = "Just Chatting";
    t.fake.state.followers = 4900;
    await t.time.advance(POLL_MS);
    expect(t.stats.state()).toMatchObject({ viewers: 140, category: "Just Chatting", followers: 4812 });
    expect([t.asked("streams"), t.asked("channels/ads"), t.asked("channels/followers")]).toEqual([2, 2, 1]);
    await t.time.advance(COUNTS_MS - POLL_MS);
    expect(t.stats.state().followers).toBe(4900);

    // Offline: no viewers, no ad schedule, the category from the channel, and nothing more is asked.
    t.fake.state.stream = null;
    t.fake.state.category = "Art";
    t.live.set(false);
    await t.time.settle();
    expect(t.stats.state()).toMatchObject({ viewers: null, ads: null, adsWhy: "offline", category: "Art", followers: 4900 });
    const asked = [t.asked("streams"), t.asked("channels/ads"), t.asked("channels/followers"), t.asked("subscriptions")];
    await t.time.advance(30 * 60_000);
    expect([t.asked("streams"), t.asked("channels/ads"), t.asked("channels/followers"), t.asked("subscriptions")]).toEqual(asked);

    // Stopping cancels everything and forgets the figures.
    t.live.set(true);
    await t.time.settle();
    t.stats.stop();
    const streams = t.asked("streams");
    await t.time.advance(10 * 60_000);
    expect(t.asked("streams")).toBe(streams);
    expect(t.stats.state()).toMatchObject({ signedIn: false, viewers: null, followers: null });
  });

  it("counts follows and subs from events, follows category changes and ad breaks, and reads the schedule again after a break", async () => {
    const t = await setup({ live: true });
    t.stats.start();
    await t.time.settle();
    t.eventSub.notify("channel.follow", { user_name: "mossy_owl" });
    t.eventSub.notify("channel.subscribe", { tier: "1000", is_gift: false });
    t.eventSub.notify("channel.subscribe", { tier: "3000", is_gift: true });
    t.eventSub.notify("channel.subscription.gift", { total: 1, tier: "3000" }); // its recipient was the subscribe above: not counted twice
    t.eventSub.notify("channel.update", { title: "Nether tonight", category_name: "Minecraft Dungeons" });
    t.eventSub.notify("channel.follow", { broadcaster_user_id: "999" }); // another channel's
    expect(t.stats.state()).toMatchObject({ followers: 4813, subs: { total: 98, points: 119 }, category: "Minecraft Dungeons" });

    // The scheduled ad starts: a break of 90 seconds; the next is read from Twitch once it ends.
    const ads = t.asked("channels/ads");
    const later = t.sec() + 3600;
    t.fake.state.ads.nextAdAt = later;
    t.eventSub.notify("channel.ad_break.begin", { duration_seconds: 90, started_at: new Date(t.now()).toISOString(), is_automatic: false });
    expect(t.stats.state().ads?.breakEndsAt).toBe(t.now() + 90_000);
    await t.time.advance(90_000 + 10_000);
    expect(t.asked("channels/ads")).toBeGreaterThan(ads);
    expect(t.stats.state().ads).toMatchObject({ breakEndsAt: null, nextAdAt: later * 1000 });

    // Back after a gap in the event connection: read again, as follows may have been missed.
    const followers = t.asked("channels/followers");
    t.eventSub.setState("reconnecting");
    t.eventSub.setState("connected");
    await t.time.settle();
    expect(t.asked("channels/followers")).toBe(followers + 1);
  });

  it("leaves subs and ads out for a channel that is not an Affiliate or Partner, and asks Twitch for neither", async () => {
    const t = await setup({ user: { ...affiliate, broadcasterType: "" }, live: true });
    t.stats.start();
    await t.time.settle();
    expect(t.stats.state()).toMatchObject({ viewers: 128, followers: 4812, subs: null, subsWhy: "not-affiliate", ads: null, adsWhy: "not-affiliate" });
    expect([t.asked("subscriptions"), t.asked("channels/ads")]).toEqual([0, 0]);
  });

  it("says when Twitch's permission is missing instead of showing a number, and asks nothing without a sign-in", async () => {
    // Signed in without the ads permission, and without the subscriptions scope.
    const scopes = ["user:read:chat", "user:write:chat", "moderator:read:followers", "bits:read", "moderator:read:chatters"];
    const t = await setup({ features: [], scopes, live: true });
    t.stats.start();
    await t.time.settle();
    expect(t.stats.state()).toMatchObject({ followers: 4812, subs: null, subsWhy: "permission", ads: null, adsWhy: "permission" });
    expect([t.asked("subscriptions"), t.asked("channels/ads")]).toEqual([0, 0]); // refused before anything was sent
    await expect(t.stats.snooze()).rejects.toThrow("ShowSteward does not have Twitch's permission to snooze ads yet.");

    const out = await setup({ user: null, live: true });
    out.stats.start();
    await out.time.advance(10 * 60_000);
    expect(out.stats.state()).toMatchObject({ signedIn: false, viewers: null, followers: null, ads: null });
    expect(out.twitch.calls.filter((c) => c.path.startsWith("/helix/") && c.path !== "/helix/users")).toEqual([]);
    await expect(out.stats.snooze()).rejects.toThrow("Connect Twitch first");
  });
});

describe("stream stats: D-14's controls", () => {
  it("snoozes the next ad, says plainly when none are left, and counts down Twitch's cooldown after an ad is run", async () => {
    const t = await setup({ live: true });
    t.stats.start();
    await t.time.settle();
    const next = t.stats.state().ads!.nextAdAt!;
    expect(await t.stats.snooze()).toMatchObject({ nextAdAt: next + 300_000, snoozeCount: 1 });
    expect(t.stats.state().ads).toMatchObject({ nextAdAt: next + 300_000, snoozeCount: 1 });
    await t.stats.snooze();
    await expect(t.stats.snooze()).rejects.toThrow("You have no snoozes left. Twitch gives you another one later.");

    t.stats.noteAdStarted({ lengthSeconds: 90, retryAfterSeconds: 480, message: "" });
    expect(t.stats.state().ads).toMatchObject({ breakEndsAt: t.now() + 90_000, runAgainAt: t.now() + 480_000, lastAdAt: t.now() });
    // Reading the schedule again keeps what Twitch does not report while it is still ahead.
    await t.time.advance(POLL_MS);
    expect(t.stats.state().ads?.runAgainAt).toBe(t.now() - POLL_MS + 480_000);

    t.fake.state.stream = null;
    await expect(t.stats.snooze()).rejects.toThrow("Twitch only snoozes ads while you are live.");
  });

  it("reads Twitch's ad times as Unix seconds, with 0 for none", () => {
    expect([adTime(1690931298), adTime(0), adTime("1690931298"), adTime("2023-08-01T23:08:18Z"), adTime(null)]).toEqual([
      1690931298000,
      null,
      1690931298000,
      1690931298000,
      null,
    ]);
  });
});
