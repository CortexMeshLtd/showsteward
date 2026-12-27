import { eventCatalogue, type StreamEvent, type TwitchConnectionState, type TwitchConnectionStatus } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createEventBus } from "../engine/index.js";
import type { SubscriptionDeclaration, TwitchNotification } from "../eventsub/index.js";
import { createHelixClient } from "../helix/index.js";
import { silentLogger, type HttpResponse, type Logger } from "../ports/index.js";
import { createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { streamStatusArea, type LastStream } from "./last-stream.js";
import { CONFIRM_AFTER_MS, createStreamStatus } from "./stream-status.js";

const streamer: FakeUser = { id: "1001", login: "bonesy", displayName: "Bonesy" };
const STARTED = "2026-12-17T11:30:00Z";
const started = (more: object = {}, startedAt = STARTED) =>
  `stream.started ${JSON.stringify({ startedAt: Date.parse(startedAt), newStream: true, late: false, ...more })}`;
const json = (status: number, body: unknown): HttpResponse => ({ status, headers: {}, body: JSON.stringify(body) });

/** Stands in for the EventSub client: records declarations and lets a test send notifications and connection changes. */
function fakeEventSub() {
  const declared = new Set<SubscriptionDeclaration>();
  const notificationListeners = new Set<(n: TwitchNotification) => void>();
  const stateListeners = new Set<(s: TwitchConnectionState) => void>();
  let current: TwitchConnectionState = { state: "off", since: 0, reason: null, active: [], skipped: [], lastEventAt: null };
  let serial = 0;
  return {
    declared,
    declare(d: SubscriptionDeclaration) {
      declared.add(d);
      return () => void declared.delete(d);
    },
    onNotification(listener: (n: TwitchNotification) => void) {
      notificationListeners.add(listener);
      return () => void notificationListeners.delete(listener);
    },
    state: () => current,
    subscribe(listener: (s: TwitchConnectionState) => void) {
      stateListeners.add(listener);
      return () => void stateListeners.delete(listener);
    },
    setState(state: TwitchConnectionStatus) {
      current = { ...current, state };
      for (const listener of [...stateListeners]) listener(current);
    },
    notify(type: string, event: Record<string, unknown>, timestamp: number) {
      const n: TwitchNotification = { messageId: `m${++serial}`, subscriptionId: "s", type, version: "1", timestamp, event };
      for (const listener of [...notificationListeners]) listener(n);
    },
  };
}

async function setup(options: { signedIn?: boolean; live?: boolean; startedAt?: string; last?: LastStream | null } = {}) {
  const h = await createTwitchHarness();
  if (options.signedIn !== false) await h.signIn(streamer);
  const twitch = { live: options.live ?? false, failing: false, startedAt: options.startedAt ?? STARTED, title: null as string | null };
  const kept = { last: options.last ?? null };
  h.twitch.route("GET /helix/streams", (_req, url) => {
    if (twitch.failing) return json(503, { message: "Service Unavailable" });
    const id = url.searchParams.get("user_id");
    return json(200, { data: twitch.live ? [{ id: "9", user_id: id, user_login: "bonesy", type: "live", started_at: twitch.startedAt }] : [], pagination: {} });
  });
  const warnings: string[] = [];
  const logger: Logger = { ...silentLogger, warn: (message) => void warnings.push(message), child: () => logger };
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  const bus = createEventBus({ clock: h.time.clock, logger: silentLogger, catalogue: eventCatalogue });
  const events: StreamEvent[] = [];
  bus.subscribe((event) => void events.push(event));
  const eventSub = fakeEventSub();
  const liveCalls: (boolean | null)[] = [];
  const status = createStreamStatus({
    auth: h.auth,
    eventSub,
    helix,
    bus,
    setLive: (v) => void liveCalls.push(v),
    memory: { load: () => kept.last, save: (last) => void (kept.last = last) },
    title: () => twitch.title,
    clock: h.time.clock,
    logger,
    schedule: h.time.schedule,
  });
  const published = () => events.map((e) => `${e.type} ${JSON.stringify(e.payload)}`);
  const asked = () => h.twitch.count("/helix/streams");
  const now = () => h.time.clock.now().getTime();
  return { ...h, twitch, kept, fake: h.twitch, eventSub, status, liveCalls, published, asked, warnings, now };
}

describe("stream status: discovery", () => {
  it("finds a stream already live at start, and tells of a new one once, as found late", async () => {
    const t = await setup({ live: true });
    t.status.start();
    expect(t.status.state()).toEqual({ state: "unknown", reason: "checking" });
    await t.time.settle();
    expect(t.status.state()).toEqual({ state: "live", startedAt: Date.parse(STARTED) });
    expect(t.liveCalls).toEqual([true]);
    expect(t.published()).toEqual([started({ late: true })]);
    expect([...t.eventSub.declared].map((d) => `${d.type}@${d.version} ${JSON.stringify(d.condition("1001"))} ${String(d.feature)}`)).toEqual([
      'stream.online@1 {"broadcaster_user_id":"1001"} null',
      'stream.offline@1 {"broadcaster_user_id":"1001"} null',
    ]);
    expect(t.status.health()).toEqual({ state: "ok", reason: "Your stream is live." });
  });

  it("finds an offline channel, and waits for sign-in when nobody is signed in", async () => {
    const t = await setup({ signedIn: false });
    const seen: string[] = [];
    t.status.subscribe((s) => void seen.push(s.state === "unknown" ? `unknown ${s.reason}` : s.state));
    t.status.start();
    await t.time.settle();
    expect(t.asked()).toBe(0);
    expect(t.status.health()).toEqual({
      state: "off",
      off: "not-set-up",
      reason: "ShowSteward does not know yet whether your stream is live, because your Twitch channel is not connected.",
    });
    await t.signIn(streamer);
    expect(t.status.state()).toEqual({ state: "offline" });
    expect(seen).toEqual(["unknown signed-out", "unknown checking", "offline"]);
    expect(t.liveCalls).toEqual([false]);
    expect(t.published()).toEqual([]);
    expect(t.status.health()).toEqual({ state: "ok", reason: "Your stream is offline." });
  });
});

describe("stream status: notifications", () => {
  it("publishes each start and end once, ignoring repeats and other channels", async () => {
    const t = await setup();
    t.status.start();
    await t.time.settle();
    const online = { broadcaster_user_id: "1001", type: "live", started_at: STARTED };

    t.eventSub.notify("stream.online", { ...online, broadcaster_user_id: "2002" }, t.now()); // not this channel
    t.eventSub.notify("stream.online", online, t.now());
    t.eventSub.notify("stream.online", online, t.now()); // a second notice of the same start
    expect(t.status.state()).toEqual({ state: "live", startedAt: Date.parse(STARTED) });
    t.eventSub.notify("stream.offline", { broadcaster_user_id: "1001" }, t.now());
    t.eventSub.notify("stream.offline", { broadcaster_user_id: "1001" }, t.now());

    expect(t.published()).toEqual([started(), "stream.ended {}"]);
    expect(t.liveCalls).toEqual([false, true, false]);
    expect(t.status.state()).toEqual({ state: "offline" });
  });

  it("asks again when the connection comes back, and needs two answers before a contradiction counts", async () => {
    const t = await setup({ live: true });
    t.status.start();
    await t.time.settle();
    // The stream ended while the connection was down.
    t.twitch.live = false;
    t.eventSub.setState("reconnecting");
    t.eventSub.setState("connected");
    await t.time.settle();
    expect(t.asked()).toBe(2);
    expect(t.status.state().state).toBe("live"); // one answer is not enough
    await t.time.advance(CONFIRM_AFTER_MS);
    expect(t.asked()).toBe(3);
    expect(t.status.state()).toEqual({ state: "offline" });
    expect(t.published()).toEqual([started({ late: true }), "stream.ended {}"]);
    expect(t.liveCalls).toEqual([true, false]);
  });

  it("does not let a stream list that trails a fresh stream.online overturn it", async () => {
    const t = await setup();
    t.status.start();
    await t.time.settle();
    t.eventSub.notify("stream.online", { broadcaster_user_id: "1001", type: "live", started_at: STARTED }, t.now());
    // The connection drops and comes back at once; Twitch's stream list does not show the stream yet.
    t.eventSub.setState("reconnecting");
    t.eventSub.setState("connected");
    await t.time.settle();
    await t.time.advance(CONFIRM_AFTER_MS);
    expect(t.status.state().state).toBe("live"); // asked again instead
    t.twitch.live = true; // the list catches up
    await t.time.advance(CONFIRM_AFTER_MS);
    expect(t.status.state()).toEqual({ state: "live", startedAt: Date.parse(STARTED) });
    expect(t.published()).toEqual([started()]);
    expect(t.liveCalls).toEqual([false, true]);
  });
});

describe("stream status: is it a new stream?", () => {
  it("is decided once: not after a drop of up to 10 minutes, nor after a restart, and kept up to date while live", async () => {
    const t = await setup();
    t.status.start();
    t.eventSub.setState("connected");
    await t.time.settle();
    const on = (minutes: number) => {
      const started_at = new Date(t.now() + minutes * 60_000).toISOString();
      t.eventSub.notify("stream.online", { broadcaster_user_id: "1001", type: "live", started_at }, t.now());
      return started_at;
    };
    const off = () => t.eventSub.notify("stream.offline", { broadcaster_user_id: "1001" }, t.now());
    const first = on(0);
    await t.time.advance(30 * 60_000);
    off();
    await t.time.advance(9 * 60_000);
    const back = on(0);
    // It goes by the same start as before the drop: what is kept for a stream is kept with that.
    expect(t.kept.last).toMatchObject({ startedAt: Date.parse(back), since: Date.parse(first) });
    off();
    await t.time.advance(11 * 60_000);
    const next = on(0);
    expect(t.kept.last).toMatchObject({ startedAt: Date.parse(next), since: Date.parse(next) });
    expect(t.published().filter((p) => p.startsWith("stream.started"))).toEqual([started({}, first), started({ newStream: false }, back), started({}, next)]);
    t.twitch.live = true;
    t.twitch.startedAt = next;
    await t.time.advance(20 * 60_000);
    expect(t.now() - (t.kept.last?.seenAt ?? 0)).toBeLessThan(61_000);

    // Opened again during that same stream: nothing to tell.
    const again = await setup({ live: true, startedAt: next, last: t.kept.last });
    again.status.start();
    await again.time.settle();
    expect(again.status.state().state).toBe("live");
    expect(again.published()).toEqual([]);
  });

  it("reads a last stream saved before its first start was kept", () => {
    const saved = { channel: "1001", startedAt: 5, endedAt: null, seenAt: 9 };
    expect(streamStatusArea.parse({ last: saved })).toEqual({ last: { ...saved, since: 5, title: null, titleBefore: null } });
  });

  it("keeps the title each stream ended with, for the one after it", async () => {
    const t = await setup();
    t.status.start();
    t.eventSub.setState("connected");
    await t.time.settle();
    const on = () => t.eventSub.notify("stream.online", { broadcaster_user_id: "1001", type: "live", started_at: new Date(t.now()).toISOString() }, t.now());
    const off = () => t.eventSub.notify("stream.offline", { broadcaster_user_id: "1001" }, t.now());
    t.twitch.title = "Building the nether hub";
    expect(t.status.titleLastTime()).toBeNull();
    on();
    expect(t.status.titleLastTime()).toBeNull();
    t.twitch.title = "Nether hub, part 2";
    await t.time.advance(60_000);
    off();
    // It may only have dropped: this is still the stream it is now, not last time.
    await t.time.advance(9 * 60_000);
    expect(t.status.titleLastTime()).toBeNull();
    await t.time.advance(2 * 60_000);
    expect(t.status.titleLastTime()).toBe("Nether hub, part 2");
    // Another title is typed for tonight: last time stays what it was, also while live and after a drop.
    t.twitch.title = "Charity night";
    on();
    expect(t.status.titleLastTime()).toBe("Nether hub, part 2");
    off();
    on();
    expect(t.status.titleLastTime()).toBe("Nether hub, part 2");
    expect(t.kept.last).toMatchObject({ title: "Charity night", titleBefore: "Nether hub, part 2" });
  });

  it("goes by when the last stream was last seen, when it ended with ShowSteward closed", async () => {
    const seen = (minutesBefore: number): LastStream => ({
      channel: "1001",
      startedAt: Date.parse(STARTED) - 3 * 3600_000,
      since: Date.parse(STARTED) - 3 * 3600_000,
      endedAt: null,
      seenAt: Date.parse(STARTED) - minutesBefore * 60_000,
      title: null,
      titleBefore: null,
    });
    const opened = async (last: LastStream) => {
      const t = await setup({ live: true, last });
      t.status.start();
      await t.time.settle();
      return t.published();
    };
    expect(await opened(seen(5))).toEqual([]);
    expect(await opened(seen(90))).toEqual([started({ late: true })]);
    expect(await opened({ ...seen(5), channel: "2002" })).toEqual([started({ late: true })]);
  });
});

describe("stream status: failures, sign-out and stop", () => {
  it("stays unknown when Twitch fails, says so once, and tries again with backoff", async () => {
    const t = await setup();
    t.twitch.failing = true;
    t.status.start();
    await t.time.advance(1_000); // Helix itself retries a server error once
    expect(t.status.state()).toEqual({ state: "unknown", reason: "check-failed" });
    expect(t.status.health()).toEqual({
      state: "degraded",
      reason: "ShowSteward does not know yet whether your stream is live, because Twitch could not be reached. It keeps trying by itself.",
    });
    await t.time.advance(5_000 + 1_000); // first retry, fails again
    expect(t.asked()).toBe(4);
    expect(t.warnings.filter((w) => w.includes("whether the stream is live"))).toHaveLength(1);

    t.twitch.failing = false;
    t.twitch.live = true;
    await t.time.advance(15_000);
    expect(t.status.state().state).toBe("live");
    expect(t.liveCalls).toEqual([true]);
    expect(t.published()).toEqual([started({ late: true })]);
  });

  it("returns to unknown on sign-out", async () => {
    const t = await setup({ live: true });
    t.status.start();
    await t.time.settle();
    await t.auth.signOut("broadcaster");
    await t.time.settle();
    expect(t.status.state()).toEqual({ state: "unknown", reason: "signed-out" });
    expect(t.liveCalls).toEqual([true, null]);
    expect(t.published()).toEqual([started({ late: true })]);
  });

  it("stop cancels the retry and withdraws what it declared", async () => {
    const t = await setup();
    t.twitch.failing = true;
    t.status.start();
    await t.time.advance(1_000);
    const asked = t.asked();
    t.status.stop();
    await t.time.advance(10 * 60_000);
    expect(t.asked()).toBe(asked);
    expect(t.eventSub.declared.size).toBe(0);
    expect(t.status.state()).toEqual({ state: "unknown", reason: "stopped" });
    expect(t.status.health().state).toBe("degraded");
  });
});
