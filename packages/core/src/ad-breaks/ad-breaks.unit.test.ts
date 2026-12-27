/** "An ad break is about to start" and "An ad break ends" (decision record 48), on fake time. */
import { eventCatalogue, ruleTemplate, type AdSchedule, type Rule, type StreamEvent, type TwitchConnectionState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createActionRegistry, createEngine, createEventBus, createRuleStore, rulesArea } from "../engine/index.js";
import type { TwitchNotification } from "../eventsub/index.js";
import { createHelixClient } from "../helix/index.js";
import { createFakeTime } from "../obs/testing.js";
import { createOverlay, createWidgetShowAction, overlayLayoutArea } from "../overlay/index.js";
import { silentLogger } from "../ports/index.js";
import { createRehearsal } from "../rehearsal/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createStreamStats } from "../stream-stats/index.js";
import { createFakeStreamStats, createTwitchHarness } from "../twitch-fake/index.js";
import { createAdBreaks } from "./ad-breaks.js";

const MIN = 60_000;

function setup(befores: number[] = [60], ahead = 0) {
  const time = createFakeTime();
  const now = (): number => time.clock.now().getTime();
  const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue: eventCatalogue });
  const rule = (before: number, enabled = true) => ({ enabled, triggers: [{ event: "twitch.ad_break.soon", before }] }) as Rule;
  let rules = befores.map((b) => rule(b));
  let ads: AdSchedule | null = null;
  const listeners = { rules: () => undefined as void, stats: () => undefined as void };
  const said: string[] = [];
  const endedHeard: { at: number; rehearsal: boolean }[] = [];
  bus.subscribe((_e, meta) => void endedHeard.push({ at: Math.round((now() - start) / 1000), rehearsal: meta.rehearsal === true }), {
    types: ["twitch.ad_break.ended"],
  });
  const start = now();
  bus.subscribe((e: StreamEvent) => {
    const p = e.payload as { before?: number; durationSeconds?: number };
    if (e.source === "ad-breaks")
      said.push(`${Math.round((now() - start) / 1000)}: ${e.type.split(".")[2]} ${p.before ?? ""}/${p.durationSeconds}`.replace(" /", " "));
  });
  const rehearsal = createRehearsal();
  const adBreaks = createAdBreaks({
    bus,
    rules: { list: () => rules, subscribe: (l) => ((listeners.rules = () => l(rules)), () => undefined) },
    stats: { state: () => ({ ads }), subscribe: (l) => ((listeners.stats = l), () => undefined) },
    clockAhead: () => ahead,
    rehearsal,
    clock: time.clock,
    schedule: time.schedule,
    logger: silentLogger,
  });
  adBreaks.start();
  return {
    time,
    said,
    adBreaks,
    rehearsal,
    /** A rehearsal's pretend ad break, as its button sends it (rehearsal/run.ts). */
    pretend: (durationSeconds: number) =>
      bus.publish({ type: "twitch.ad_break.started", source: "rehearsal", payload: { durationSeconds, automatic: false } }, { rehearsal: true }),
    /** Every "ended" heard, and whether it was marked as a rehearsal's. */
    ended: () => endedHeard,
    /** Twitch says the next ad is this far from the start of the test; null for none. */
    next: (ms: number | null) => {
      ads = ms === null ? null : ({ nextAdAt: start + ms - ahead, durationSeconds: 90 } as AdSchedule);
      listeners.stats();
    },
    rules: (...list: [before: number, enabled?: boolean][]) => {
      rules = list.map(([b, on]) => rule(b, on));
      listeners.rules();
    },
    begin: (durationSeconds: number, test = false) =>
      bus.publish({ type: "twitch.ad_break.started", source: "twitch", timestamp: now() - ahead, payload: { durationSeconds, automatic: true } }, { test }),
    end: () => bus.publish({ type: "stream.ended", source: "twitch", payload: {} }),
  };
}

describe("an ad break is about to start", () => {
  it("is said once for each time a rule asks for, however often Twitch is read", async () => {
    const { next, time, said } = setup([60, 60, 120]);
    for (let i = 0; i < 5; i++) {
      next(5 * MIN + (i % 2) * 2_000);
      await time.advance(MIN);
    }
    expect(said).toEqual(["180: soon 120/90", "240: soon 60/90"]);
    next(null);
    next(5 * MIN + 1);
    await time.advance(MIN);
    expect(said).toHaveLength(2);
  });

  it("waits again after a snooze, and is said for the next ad", async () => {
    const { next, time, said } = setup();
    next(2 * MIN);
    await time.advance(30_000);
    next(7 * MIN);
    await time.advance(5 * MIN);
    expect(said).toEqual([]);
    await time.advance(MIN);
    expect(said).toEqual(["360: soon 60/90"]);
    next(40 * MIN);
    await time.advance(34 * MIN);
    expect(said.at(-1)).toBe("2340: soon 60/90");
  });

  it("is said at once when the ad is heard of late, but never because a rule was edited", async () => {
    const { next, time, said, rules } = setup();
    next(30_000);
    expect(said).toEqual(["0: soon 60/90"]);
    rules([60], [90], [20]);
    expect(said).toHaveLength(1);
    await time.advance(15_000);
    expect(said.at(-1)).toBe("10: soon 20/90");
    expect(said).toHaveLength(2);
  });

  it("is not said for a rule that is off, or an ad that is past", async () => {
    const { next, time, said, rules } = setup();
    next(5 * MIN);
    rules([60, false]);
    await time.advance(10 * MIN);
    rules([60]);
    next(5 * MIN);
    expect(said).toEqual([]);
  });
});

describe("an ad break ends", () => {
  it("is said when the break Twitch announced is over", async () => {
    const { begin, time, said } = setup();
    begin(90);
    await time.advance(89_000);
    expect(said).toEqual([]);
    await time.advance(2_000);
    expect(said).toEqual(["90: ended 90"]);
  });

  it.each([4 * MIN, 30_000, -4 * MIN])("is said at the right time with this PC's clock %i ms ahead of Twitch's, and so is an ad coming", async (ahead) => {
    const { begin, next, time, said } = setup([60], ahead);
    begin(90);
    next(5 * MIN);
    await time.advance(5 * MIN);
    expect(said).toEqual(["90: ended 90", "240: soon 60/90"]);
  });

  it("is later when another break follows, and at once when the stream ends", async () => {
    const { begin, end, time, said } = setup();
    begin(90);
    await time.advance(60_000);
    begin(90);
    await time.advance(60_000);
    expect(said).toEqual([]);
    end();
    expect(said).toEqual(["120: ended 90"]);
    end();
    await time.advance(5 * MIN);
    expect(said).toHaveLength(1);
  });

  it("is not said for a test", async () => {
    const { begin, time, said } = setup();
    begin(30, true);
    await time.advance(MIN);
    expect(said).toEqual([]);
  });
});

it("says nothing once stopped", async () => {
  const { adBreaks, begin, next, time, said } = setup();
  next(2 * MIN);
  begin(30);
  adBreaks.stop();
  await time.advance(10 * MIN);
  expect(said).toEqual([]);
});

/** The whole way: Twitch's own schedule and notifications (a fake Twitch), the real rules and engine, and the overlay. The next ad is in 5 minutes. */
async function live() {
  const h = await createTwitchHarness();
  await h.signIn({ id: "1001", login: "comedymonkey", displayName: "comedymonkey", broadcasterType: "affiliate" }, ["ads"]);
  const { clock, schedule } = h.time;
  const logger = silentLogger;
  const sec = (): number => Math.floor(clock.now().getTime() / 1000);
  const fake = createFakeStreamStats(h.twitch, clock);
  fake.state.stream = { viewers: 12, startedAt: "2026-12-17T11:00:00Z" };
  fake.state.ads = { nextAdAt: sec() + 300, duration: 90, lastAdAt: 0, prerollFreeTime: 0, snoozeCount: 2, snoozeRefreshAt: 0 };
  const settings = createSettings({ root: "/s", clock, logger, areas: [rulesArea, overlayLayoutArea], fs: createMemoryFileSystem() });
  await settings.open();
  const rules = createRuleStore({ settings, clock, logger });
  const sent: StreamEvent[] = [];
  const seen = (type: string) =>
    sent.filter((e) => e.type === `overlay.animation.${type}`).map((e) => e.payload as { id: string; animation: string; countdownTo: number });
  const bus = createEventBus({ clock, logger, catalogue: eventCatalogue });
  const overlay = createOverlay({
    settings,
    bus,
    publishState: () => undefined,
    publishEvent: (event) => (sent.push(event), { ok: true, value: 1 }),
    clock,
    schedule,
    logger,
  });
  const actions = createActionRegistry();
  actions.register(createWidgetShowAction(overlay));
  actions.register(overlay.animationAction);
  actions.register(overlay.animationHideAction);
  const engine = createEngine({ bus, rules, actions, clock, schedule, logger });
  const notified = new Set<(n: TwitchNotification) => void>();
  const connected = { state: "connected", since: 0, reason: null, active: [], skipped: [], lastEventAt: null } as TwitchConnectionState;
  const eventSub = {
    declare: () => undefined,
    state: () => connected,
    subscribe: () => () => undefined,
    onNotification: (l: (n: TwitchNotification) => void) => (notified.add(l), () => void notified.delete(l)),
  };
  const stats = createStreamStats({
    auth: h.auth,
    eventSub,
    helix: createHelixClient({ tokens: h.auth, http: h.twitch, clock, logger, schedule }),
    live: { state: () => ({ state: "live", startedAt: 0 }), subscribe: () => () => undefined },
    category: () => Promise.resolve(null),
    clock,
    logger,
    schedule,
  });
  const adBreaks = createAdBreaks({ bus, rules, stats, clockAhead: () => 0, clock, schedule, logger });
  const start = async (): Promise<void> => {
    overlay.start();
    engine.start();
    stats.start();
    adBreaks.start();
    await h.time.settle();
  };
  const advance = (ms: number) => h.time.advance(ms);
  const ad = () => bus.publish({ type: "twitch.ad_break.started", source: "twitch", payload: { durationSeconds: 90, automatic: true } });
  return { advance, ad, start, rules, overlay, stats, fake, seen, now: () => clock.now().getTime() };
}

it("hides the overlay before an ad Twitch has scheduled and shows it after, a snooze included", async () => {
  const { advance, ad, start, rules, overlay, stats } = await live();
  const rule = (name: string, trigger: Rule["triggers"][number], to: string) =>
    rules.add({
      name,
      kind: "custom",
      triggers: [trigger],
      conditions: [],
      actions: { type: "action", action: "overlay.widget.show", params: { widget: "*", to } },
    } as unknown as Parameters<typeof rules.add>[0]);
  await rule("Before", { event: "twitch.ad_break.soon", before: 30 }, "off");
  await rule("After", { event: "twitch.ad_break.ended" }, "on");
  await start();

  // Snoozed from the dashboard at 4 minutes: nothing at 4:30, and it happens 5 minutes later.
  await advance(240_000);
  await stats.snooze();
  await advance(60_000);
  expect(overlay.hidden()).toBe(false);
  await advance(268_000);
  expect(overlay.hidden()).toBe(false);
  await advance(4_000);
  expect(overlay.hidden()).toBe(true);
  await advance(28_000);
  ad();
  await advance(89_000);
  expect(overlay.hidden()).toBe(true);
  await advance(2_000);
  expect(overlay.hidden()).toBe(false);
});

it("counts down to the ad and through it with Automation's two templates, each going by itself (decision record 49)", async () => {
  const { advance, ad, start, rules, seen, fake, now } = await live();
  for (const id of ["ad-starting", "ad-playing"]) {
    const { label: name, triggers, conditions, actions, whileRunning } = ruleTemplate(id)!;
    await rules.add({ name, kind: "custom", triggers, conditions, actions, whileRunning });
  }
  await start();
  const due = fake.state.ads.nextAdAt * 1000;
  await advance(due - now() - 11_000);
  expect(seen("play")).toEqual([]);
  await advance(2_000);
  expect(seen("play")).toMatchObject([{ animation: "ad-starting", countdownTo: due }]);
  // Twitch starts it two seconds early: the warning goes, then the bar for the ad comes.
  await advance(7_000);
  ad();
  const over = now() + 90_000;
  await advance(1_000);
  const [warning, playing] = seen("play");
  expect(playing).toMatchObject({ animation: "ad-playing", countdownTo: over });
  expect(seen("hide").map((p) => p.id)).toEqual([warning!.id]);
  await advance(88_000);
  expect(seen("hide")).toHaveLength(1);
  await advance(1_000);
  expect(seen("hide").map((p) => p.id)).toEqual([warning!.id, playing!.id]);
});

describe("a rehearsal's pretend ad break (D-47, REH4-2)", () => {
  it("ends once, marked, and ends quietly with the rehearsal; a real break takes its place and a real end never ends it", async () => {
    const h = setup([]);
    h.rehearsal.set(true);
    h.pretend(60);
    await h.time.advance(0);
    expect(h.adBreaks.playing()).not.toBeNull();
    await h.time.advance(61_000);
    expect(h.ended()).toEqual([{ at: 60, rehearsal: true }]);
    expect(h.adBreaks.playing()).toBeNull();

    // Ended ten seconds in, with the rehearsal: no "ended" then or later.
    h.pretend(60);
    await h.time.advance(10_000);
    h.rehearsal.set(false);
    expect(h.adBreaks.playing()).toBeNull();
    await h.time.advance(120_000);
    expect(h.ended()).toHaveLength(1);
    // Sent after the rehearsal ended: nothing.
    h.pretend(60);
    await h.time.advance(0);
    expect(h.adBreaks.playing()).toBeNull();

    // A real break during a rehearsal is real: it takes a pretend one's place and ends unmarked.
    h.rehearsal.set(true);
    h.pretend(30);
    await h.time.advance(1_000);
    h.begin(90);
    await h.time.advance(0);
    expect(h.ended()).toHaveLength(1);
    // A pretend one meanwhile never touches it.
    h.pretend(300);
    h.end();
    await h.time.advance(0);
    expect(h.ended().slice(1)).toEqual([{ at: expect.any(Number) as unknown, rehearsal: false }]);
    expect(h.adBreaks.playing()).toBeNull();
  });
});
