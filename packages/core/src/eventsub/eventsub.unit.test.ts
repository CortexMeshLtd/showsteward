import { describe, expect, it } from "vitest";
import type { TwitchFeature } from "@showsteward/protocol";
import { createHelixClient } from "../helix/index.js";
import { silentLogger } from "../ports/index.js";
import { createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { createEventSub, KEEPALIVE_GRACE_MS, KEEPALIVE_SECONDS, type TwitchNotification } from "./client.js";
import { ALERT_SUBSCRIPTIONS, DEFAULT_SUBSCRIPTIONS } from "./subscriptions.js";

const streamer: FakeUser = { id: "1001", login: "bonesy", displayName: "Bonesy" };
/** What a streamer granted before Hype Trains, redemptions and bans were read: the alerts of the time and sending chat, not reading chat. */
const OLD_GRANT = ["bits:read", "channel:read:subscriptions", "moderator:read:chatters", "moderator:read:followers", "user:write:chat"];
const ALL = DEFAULT_SUBSCRIPTIONS.length;

async function setup(options: { clientId?: string | null } = {}) {
  const h = await createTwitchHarness(options);
  // Everything the default declarations need: the core features plus ads, moderation, shout-outs and creator goals.
  const signIn = (user: FakeUser, features: TwitchFeature[] = ["ads", "moderation", "shoutouts", "goals"], scopes?: string[], switchAccount = false) =>
    h.signIn(user, features, scopes, switchAccount);
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  const client = createEventSub({ auth: h.auth, helix, connect: h.eventSub.connect, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  const withdraw = DEFAULT_SUBSCRIPTIONS.map((d) => client.declare(d));
  const received: TwitchNotification[] = [];
  client.onNotification((n) => received.push(n));
  client.start();
  await h.time.settle();
  const creates = (): number => h.twitch.calls.filter((c) => c.method === "POST" && c.path === "/helix/eventsub/subscriptions").length;
  return { ...h, signIn, client, received, withdraw, creates, ids: () => received.map((n) => n.messageId) };
}

describe("eventsub: connection", () => {
  it("runs only while the channel is signed in, subscribes to what is declared, and delivers each event once", async () => {
    // No Twitch in this copy: nothing connects.
    const none = await setup({ clientId: null });
    await none.time.advance(60_000);
    expect(none.eventSub.sockets()).toEqual([]);
    // Nobody signed in: not set up, grey apart from "ok" (decision 62).
    expect(none.client.health()).toMatchObject({ state: "off", off: "not-set-up" });

    const { client, eventSub, time, signIn, received, ids, auth } = await setup();
    expect(eventSub.sockets()).toEqual([]);
    expect(client.state()).toMatchObject({ state: "off", active: [], skipped: [] });

    await signIn(streamer);
    expect(eventSub.openSockets()).toHaveLength(1);
    expect(eventSub.openSockets()[0]!.url).toContain(`keepalive_timeout_seconds=${KEEPALIVE_SECONDS}`);
    expect(client.state()).toMatchObject({ state: "connected", skipped: [] });
    expect(client.state().active).toHaveLength(ALL);
    expect(eventSub.subscriptions().find((s) => s.type === "channel.follow")).toMatchObject({
      version: "2",
      condition: { broadcaster_user_id: "1001", moderator_user_id: "1001" },
    });
    expect(client.health()).toMatchObject({ state: "ok", reason: expect.stringContaining(`${ALL} kinds`) as unknown });

    const follow = eventSub.notify("channel.follow", { user_login: "viewer1" });
    eventSub.redeliver(follow); // Twitch delivers at least once
    eventSub.notify("channel.bits.use", { bits: 100 }, { timestamp: time.clock.now().getTime() - 11 * 60_000 }); // too old
    expect(received).toEqual([
      {
        messageId: follow,
        subscriptionId: expect.any(String) as unknown,
        type: "channel.follow",
        version: "2",
        timestamp: time.clock.now().getTime(),
        event: { user_login: "viewer1" },
      },
    ]);
    expect(client.state().lastEventAt).toBe(time.clock.now().getTime());
    expect(JSON.stringify(client.state())).not.toContain("viewer1"); // the state never carries event contents

    await auth.signOut("broadcaster");
    expect(eventSub.openSockets()).toEqual([]);
    expect(client.state()).toMatchObject({ state: "off", active: [] });
    await time.advance(120_000);
    expect(eventSub.sockets()).toHaveLength(1);
    expect(ids()).toEqual([follow]);
  });

  it("listens to the new channel only when another one signs in", async () => {
    const h = await setup();
    await h.signIn(streamer);
    await h.signIn({ id: "1002", login: "other", displayName: "Other" }, undefined, undefined, true);
    await h.time.settle();
    expect(h.eventSub.openSockets()).toHaveLength(1);
    expect(new Set(h.eventSub.subscriptions().flatMap((s) => Object.values(s.condition)))).toEqual(new Set(["1002"]));
    expect(h.client.state().active).toHaveLength(ALL);
  });

  it("follows Twitch's reconnect message: new connection first, old one closed after its welcome, nothing lost or repeated", async () => {
    const { client, eventSub, time, signIn, ids, creates } = await setup();
    await signIn(streamer);
    const before = creates();
    eventSub.welcomeDelayMs = 1_000;

    eventSub.sendReconnect();
    await time.settle();
    expect(eventSub.openSockets()).toHaveLength(2); // the old one stays open until the new one says hello
    const a = eventSub.notify("channel.subscribe", { tier: "1000" }); // still arrives on the old connection
    expect(client.state().state).toBe("connected");

    await time.advance(1_000); // the new connection's welcome
    const [old, next] = eventSub.sockets();
    expect(old).toMatchObject({ open: false, closedBy: "client", closeCode: 1000 });
    expect(next).toMatchObject({ open: true });
    const b = eventSub.notify("channel.subscribe", { tier: "2000" });
    eventSub.redeliver(a); // Twitch sends it again on the new connection
    expect(ids()).toEqual([a, b]);
    expect(creates()).toBe(before); // subscriptions carried over
    expect(client.state()).toMatchObject({ state: "connected" });
    expect(client.state().active).toHaveLength(ALL);
  });

  it("counts only the tries that failed, so one quick drop is none, whether or not it was ever connected", async () => {
    const { client, eventSub, time, signIn } = await setup();
    await signIn(streamer);
    eventSub.drop();
    await time.settle();
    expect(client.state()).toMatchObject({ state: "reconnecting", attempts: 0 });
    await time.advance(1_000); // the first try gets it back
    expect(client.state()).toMatchObject({ state: "connected", attempts: 0 });

    eventSub.offline = true;
    eventSub.drop();
    await time.advance(1_000); // the first try fails
    expect(client.state()).toMatchObject({ state: "reconnecting", attempts: 1 });
    await time.advance(2_000); // and the second
    expect(client.state()).toMatchObject({ state: "reconnecting", attempts: 2 });
    eventSub.offline = false;
    await time.advance(5_000); // the third gets it back, and the count starts again
    expect(client.state()).toMatchObject({ state: "connected", attempts: 0 });

    // Never connected: the first connection is itself a try.
    const fresh = await setup();
    fresh.eventSub.offline = true;
    await fresh.signIn(streamer);
    expect(fresh.client.state()).toMatchObject({ state: "reconnecting", attempts: 1 });
  });

  it("recovers from a dropped network with backoff and from silence, subscribing again each time", async () => {
    const { client, eventSub, time, signIn, ids, creates } = await setup();
    await signIn(streamer);
    const a = eventSub.notify("channel.raid", { viewers: 5 });

    eventSub.offline = true;
    eventSub.drop();
    await time.settle();
    expect(client.state()).toMatchObject({ state: "reconnecting", active: [], reason: expect.stringContaining("dropped") as unknown });
    expect(client.health().state).toBe("degraded");
    await time.advance(1_000); // first retry after 1 s fails
    expect(eventSub.sockets()).toHaveLength(2);
    await time.advance(1_900); // the next waits 2 s
    expect(eventSub.sockets()).toHaveLength(2);
    await time.advance(100);
    expect(eventSub.sockets()).toHaveLength(3);
    await time.advance(5_000 + 10_000 + 30_000); // still offline: repeated failure
    expect(client.health().state).toBe("failed");
    // X-01's countdown and attempt count: the next try is a minute away.
    expect(client.state()).toMatchObject({ state: "reconnecting", attempts: 5, nextAttemptAt: time.clock.now().getTime() + 60_000 });

    // "Try now" tries at once instead of waiting out the minute.
    const before = creates();
    eventSub.offline = false;
    const tried = eventSub.sockets().length;
    client.retryNow();
    await time.settle();
    expect(eventSub.sockets()).toHaveLength(tried + 1);
    await time.advance(1_000);
    expect(client.state()).toMatchObject({ state: "connected" });
    expect(client.health().state).toBe("ok");
    expect(creates() - before).toBe(ALL); // a new session needs new subscriptions
    const b = eventSub.notify("channel.raid", { viewers: 7 });
    expect(ids()).toEqual([a, b]);

    // Silence: no keepalive within the time from the welcome (plus a little grace) means reconnect.
    eventSub.silent = true;
    const sockets = eventSub.sockets().length;
    await time.advance(KEEPALIVE_SECONDS * 1000 + KEEPALIVE_GRACE_MS);
    expect(eventSub.sockets().at(-1)).toMatchObject({ open: false, closedBy: "client" });
    expect(client.state().state).toBe("reconnecting");
    eventSub.silent = false;
    await time.advance(1_000);
    expect(eventSub.sockets()).toHaveLength(sockets + 1);
    expect(client.state()).toMatchObject({ state: "connected" });
    expect(eventSub.subscriptions()).toHaveLength(ALL);
  });
});

describe("eventsub: subscription registry", () => {
  it("skips what lacks permission with the feature named, subscribes once it is added, and records revocations", async () => {
    const { client, eventSub, time, signIn, creates, withdraw } = await setup();
    await signIn(streamer, [], OLD_GRANT);
    const state = client.state();
    expect(state.state).toBe("connected");
    // What the old grant covers keeps working, although "alerts" now has two more scopes.
    expect(state.active.map((k) => k.type).sort()).toEqual(
      [
        "channel.bits.use",
        "channel.follow",
        "channel.raid",
        "channel.raid",
        "channel.subscribe",
        "channel.subscription.gift",
        "channel.subscription.message",
        // Needs no permission (decision record 38's "Title or category changed").
        "channel.update",
      ].sort(),
    );
    // The rest is reported with the feature to add, so the Status view offers a new sign-in.
    const skippedBy = (feature: string) => state.skipped.filter((s) => s.feature === feature).map((s) => s.type);
    expect(skippedBy("alerts").sort()).toEqual(
      ALERT_SUBSCRIPTIONS.map((d) => d.type)
        .filter((t) => t.startsWith("channel.hype_train.") || t.startsWith("channel.channel_points_"))
        .sort(),
    );
    expect(skippedBy("ads")).toEqual(["channel.ad_break.begin"]);
    expect(skippedBy("moderation")).toEqual(["channel.ban"]);
    expect(skippedBy("shoutouts")).toEqual(["channel.shoutout.receive"]);
    expect(skippedBy("goals")).toEqual(["channel.goal.begin", "channel.goal.progress", "channel.goal.end"]);
    expect(skippedBy("chat-read").every((t) => t.startsWith("channel.chat."))).toBe(true);
    expect(state.skipped).toHaveLength(ALL - state.active.length);
    expect(state.skipped.find((s) => s.feature === "chat-read")?.reason).toBe("Needs permission for reading chat.");
    expect(creates()).toBe(state.active.length); // nothing sent that would be refused

    // The streamer signs in again with the permissions offered: the same connection subscribes to the rest.
    await signIn(streamer, ["chat-read", "ads", "moderation", "shoutouts", "goals"]);
    await time.settle();
    expect(eventSub.sockets()).toHaveLength(1);
    expect(client.state()).toMatchObject({ state: "connected", skipped: [] });
    expect(client.state().active).toHaveLength(ALL);

    // Twitch ends one (as adding a permission may): recorded with the reason, and asked for again soon after.
    eventSub.revoke("channel.bits.use", "authorization_revoked");
    expect(client.state().skipped).toEqual([
      { type: "channel.bits.use", version: "1", feature: "alerts", reason: expect.stringContaining("withdrew") as unknown },
    ]);
    expect(client.health().state).toBe("degraded");
    await time.advance(3_000);
    expect(client.state().skipped).toEqual([]);
    expect(eventSub.subscriptions().some((s) => s.type === "channel.bits.use")).toBe(true);

    // When the permission has really gone, Twitch says so, and it is not asked for until the sign-in changes.
    eventSub.refuse = (type) => (type === "channel.bits.use" ? { status: 403, message: "subscription missing proper authorization" } : null);
    await time.advance(11 * 60_000);
    eventSub.revoke("channel.bits.use", "authorization_revoked");
    await time.advance(3_000);
    const asked = creates();
    await time.advance(60 * 60_000);
    expect(creates()).toBe(asked);
    expect(client.state().skipped).toEqual([
      { type: "channel.bits.use", version: "1", feature: "alerts", reason: expect.stringContaining("needs a permission") as unknown },
    ]);
    expect(client.health().state).toBe("ok");

    // A module withdraws its declaration: deleted on Twitch too.
    withdraw[0]!(); // channel.follow
    await time.settle();
    expect(eventSub.subscriptions().some((s) => s.type === "channel.follow")).toBe(false);
    expect(client.state().active.some((k) => k.type === "channel.follow")).toBe(false);

    // Nothing left that may be listened for: the connection closes rather than sit unused.
    for (const w of withdraw) w();
    await time.settle();
    expect(eventSub.openSockets()).toEqual([]);
    expect(client.state()).toMatchObject({ state: "idle", active: [] });
  });
});

describe("eventsub: what Twitch turns down", () => {
  const limit = { status: 429, message: "number of websocket transports limit exceeded" };

  it("comes back by itself after every kind is answered with 'too many connections', and Try now works meanwhile", async () => {
    const { client, eventSub, time, signIn } = await setup();
    await signIn(streamer);
    eventSub.refuse = () => limit;
    eventSub.drop();
    await time.advance(1_000);
    expect(client.state()).toMatchObject({ state: "reconnecting", attempts: 1, reason: expect.stringContaining("too many live event connections") as unknown });
    expect(client.health().state).toBe("degraded");
    expect(eventSub.openSockets()).toEqual([]); // nothing left open to count against the limit

    client.retryNow(); // still over the limit
    await time.settle();
    expect(client.state()).toMatchObject({ state: "reconnecting", attempts: 2 });

    eventSub.refuse = null;
    client.retryNow();
    await time.settle();
    expect(client.state()).toMatchObject({ state: "connected", skipped: [] });

    // With nobody pressing anything, too.
    eventSub.refuse = () => limit;
    eventSub.drop();
    await time.advance(10 * 60_000);
    eventSub.refuse = null;
    await time.advance(60_000);
    expect(client.state().active).toHaveLength(ALL);
    expect(client.health().state).toBe("ok");
  });

  it("asks again, with growing waits, for one kind Twitch oddly refused, and says so in health until it works", async () => {
    const { client, eventSub, time, signIn } = await setup();
    for (const status of [400, 403]) {
      const asked: number[] = [];
      eventSub.refuse = (type) => {
        if (type !== "channel.chat.message") return null;
        asked.push(time.clock.now().getTime());
        return { status, message: "something odd" };
      };
      if (status === 400) await signIn(streamer);
      else {
        eventSub.drop();
        await time.advance(1_000);
      }
      expect(client.state()).toMatchObject({ state: "connected", skipped: [{ type: "channel.chat.message", feature: null }] });
      expect(client.health()).toMatchObject({ state: "degraded", reason: expect.stringContaining("1 kind can't be received") as unknown });
      await time.advance(30_000 + 60_000 + 120_000);
      expect(asked.slice(1).map((at, i) => at - asked[i]!)).toEqual([30_000, 60_000, 120_000]);
      eventSub.refuse = null;
      if (status === 400) await time.advance(5 * 60_000);
      else {
        client.retryNow();
        await time.settle();
      }
      expect(client.state()).toMatchObject({ skipped: [] });
      expect(client.health().state).toBe("ok");
    }
  });
});

describe("eventsub: a PC clock that is wrong", () => {
  it("measures it from Twitch's own times, so nothing is dropped, and says so in health", async () => {
    const { client, eventSub, time, signIn, received } = await setup();
    eventSub.pcAheadMs = 60 * 60_000;
    await signIn(streamer);
    eventSub.notify("channel.follow", { user_login: "viewer1" });
    expect(received).toHaveLength(1);
    expect(client.health()).toMatchObject({ state: "degraded", reason: expect.stringContaining("about 1 hour fast") as unknown });
    expect(client.clockAhead()).toBe(60 * 60_000);
    const old = time.clock.now().getTime() - 60 * 60_000 - 11 * 60_000;
    eventSub.notify("channel.follow", { user_login: "viewer2" }, { timestamp: old });
    expect(received).toHaveLength(1); // really old, by Twitch's clock

    // Put right while connected: the next keepalive says so.
    eventSub.pcAheadMs = 0;
    await time.advance(KEEPALIVE_SECONDS * 1000);
    expect(client.health().state).toBe("ok");

    // Set wrong on a channel too busy for keepalives: the third event in a row corrects it.
    eventSub.pcAheadMs = 60 * 60_000;
    for (let i = 0; i < 4; i++) eventSub.notify("channel.follow", { user_login: `busy${i}` });
    expect(received.map((n) => n.event.user_login)).toEqual(["viewer1", "busy2", "busy3"]);
  });
});
