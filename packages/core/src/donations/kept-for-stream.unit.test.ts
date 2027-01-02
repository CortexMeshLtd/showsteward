/** Donations kept for the next stream, with the real rules and the real alert queue on one pretend clock (decision 105). */
import { expect, it } from "vitest";
import { createActionRegistry, createEngine, createEventBus, createRuleStore, rulesArea, type RuleInput } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createScheduler, schedulerArea, takeTurn } from "../scheduler/index.js";
import { createSettings, type MemoryFileSystem } from "../settings/index.js";
import { showsAlert } from "../starter-rules/index.js";
import type { StreamStatusState } from "../stream-status/index.js";
import { createAlertDesk } from "./alert-desk.js";
import { donationLogArea, donationsArea } from "./area.js";
import { createDonations } from "./donations.js";
import { fakeService, newDisk, newTime } from "./harness.js";

const S = 1000;
const MIN = 60 * S;
const DAY = 24 * 60 * MIN;
const ALERT_MS = 10 * S;

type Offline = "clear" | "keep";

/** One run of ShowSteward. `seen` is what came on screen and `heard` the donations the streamer's other rules ran for, over every run. */
async function open(time: ReturnType<typeof newTime>, fs: MemoryFileSystem, seen: string[], heard: string[], whenOffline: Offline) {
  const { clock, schedule } = time;
  const logger = silentLogger;
  const settings = createSettings({ root: "/data", clock, logger, areas: [donationsArea, donationLogArea, schedulerArea, rulesArea], fs });
  await settings.open();
  await settings.update(schedulerArea, (s) => ({ ...s, closedDonations: "play-when-live" as const, whenOffline }));
  const bus = createEventBus({ clock, logger });
  const rules = createRuleStore({ settings, clock, logger });
  const scheduler = createScheduler({ clock, logger, schedule, rerun: (id, event, options) => engine.runRule(id, event, options) });
  scheduler.configure(settings.get(schedulerArea));
  const actions = createActionRegistry();
  actions.register<null>({
    name: "overlay.animation",
    label: "Play an alert",
    timeoutMs: MIN,
    parse: () => null,
    async run(_params, ctx) {
      const turn = await takeTurn(scheduler.request, ctx, { lane: "alerts", label: ctx.rule.name });
      if (!turn.ok) return;
      seen.push(ctx.render("{user}"));
      await ctx.sleep(ALERT_MS);
      turn.grant.release();
    },
  });
  actions.register<null>({ name: "chat.send", label: "Say it in chat", parse: () => null, run: (_params, ctx) => void heard.push(ctx.render("{user}")) });
  const engine = createEngine({ bus, rules, actions, clock, schedule, logger, showsAlert });
  if (rules.list().length === 0) {
    const on = { triggers: [{ event: "donation.received" }], conditions: [], whileRunning: "parallel" };
    const step = (action: string) => ({ type: "action", action, params: {} });
    await rules.add({ ...on, name: "Donation", kind: "alert", actions: step("overlay.animation") } as RuleInput);
    await rules.add({ ...on, name: "Thanks", kind: "custom", actions: step("chat.send") } as RuleInput);
  }
  let stream: StreamStatusState = { state: "offline" };
  const listeners = new Set<(state: StreamStatusState) => void>();
  const service = fakeService();
  const donations = createDonations({
    adapters: [service.adapter],
    settings,
    bus,
    alerts: createAlertDesk({ rules, engine, scheduler, notOnStream: () => null, clock }),
    stream: { state: () => stream, subscribe: (listener) => (listeners.add(listener), () => void listeners.delete(listener)) },
    currency: () => "GBP",
    clock,
    logger,
    schedule,
  });
  engine.start();
  await donations.start();
  /** As the Core does it: the engine and the queue hear of it first. */
  const setStream = (next: StreamStatusState): void => {
    stream = next;
    engine.setLive(next.state === "live");
    scheduler.setLive(next.state === "live");
    for (const listener of [...listeners]) listener(next);
  };
  return {
    give: (name: string, at: number) => service.give({ key: name, at, donorName: name }),
    goLive() {
      setStream({ state: "live", startedAt: time.now() });
      bus.publish({ type: "stream.started", source: "twitch", payload: { startedAt: time.now(), newStream: true, late: false } });
    },
    goOffline: () => setStream({ state: "offline" }),
    scheduler,
    approve: (on: boolean) => scheduler.configure({ ...scheduler.settings(), approveAlerts: on }),
    /** What waits in the alerts queue, by its alert's words. */
    queued: () => scheduler.state().lanes.find((l) => l.id === "alerts")!.queued,
    changes: () => donations.state().services.find((s) => s.provider === "tiltify")!.changes,
    takeOutFirst: () => scheduler.skip("alerts", scheduler.state().lanes.find((l) => l.id === "alerts")?.queued[0]?.jobId),
    /** Oldest first: who, and what "Recent events" says of theirs. */
    said: async () =>
      (await donations.handlers["donations.recent"]({ provider: "tiltify", limit: 50 })).events.map((d) => `${d.donorName} ${d.outcome}`).reverse(),
    waiting: () => donations.state().waiting,
    /** As the Core closes: donations first, then the rules, then the queue. */
    async close() {
      await donations.stop();
      engine.stop();
      scheduler.stop();
      await settings.flush();
    },
  };
}

/** ShowSteward was closed for an hour; four people donated meanwhile, and now it is open with no stream on. */
async function withFourWaiting(whenOffline: Offline, daysAgo = 0) {
  const time = newTime();
  const fs = newDisk();
  const seen: string[] = [];
  const heard: string[] = [];
  const start = () => open(time, fs, seen, heard, whenOffline);
  await (await start()).close();
  await time.advance(60 * MIN);
  const app = await start();
  for (const [i, name] of ["Ann", "Bo", "Cy", "Di"].entries()) await app.give(name, time.now() - daysAgo * DAY - (10 - i) * MIN);
  expect(app.waiting()).toBe(4);
  return { time, seen, heard, app, start };
}

it("doesn't come back when the streamer takes it out of the queue", async () => {
  const { time, seen, app } = await withFourWaiting("clear");
  app.goLive();
  await time.advance(5 * S);
  app.takeOutFirst();
  app.goOffline();
  await time.advance(MIN);
  expect(await app.said()).toEqual(["Ann played", "Bo listed", "Cy waiting", "Di waiting"]);
  app.goLive();
  await time.advance(5 * MIN);
  expect(seen).toEqual(["Ann", "Cy", "Di"]);
  await app.close();
});

it.each(["paused", "held by the panic button"])("none is lost while the alerts are %s when the stream starts", async (how) => {
  // Bug: two at a time were let in, waited 5 minutes, and were only listed (decision 105).
  const { time, seen, heard, app } = await withFourWaiting("clear");
  if (how === "paused") app.scheduler.pause("alerts");
  else app.scheduler.panicHold();
  app.goLive();
  await time.advance(20 * MIN);
  expect(app.queued()).toEqual([]);
  expect(await app.said()).toEqual(["Ann waiting", "Bo waiting", "Cy waiting", "Di waiting"]);
  if (how === "paused") app.scheduler.resume("alerts");
  else app.scheduler.panicLetGo({ drop: true });
  await time.advance(5 * MIN);
  expect(seen).toEqual(["Ann", "Bo", "Cy", "Di"]);
  expect(heard).toEqual(["Ann", "Bo", "Cy", "Di"]);
  await app.close();
});

it("waits for the next stream when it waited too long in the queue, and the others go on", async () => {
  const { time, seen, heard, app } = await withFourWaiting("clear");
  app.goLive();
  await time.advance(5 * S);
  app.scheduler.pause("alerts");
  await time.advance(10 * MIN);
  expect(await app.said()).toEqual(["Ann played", "Bo waiting", "Cy waiting", "Di waiting"]);
  app.scheduler.resume("alerts");
  await time.advance(5 * MIN);
  expect(seen).toEqual(["Ann", "Di"]);
  app.goOffline();
  await time.advance(MIN);
  app.goLive();
  await time.advance(5 * MIN);
  expect(seen).toEqual(["Ann", "Di", "Bo", "Cy"]);
  expect(heard).toEqual(["Ann", "Bo", "Cy", "Di"]);
  await app.close();
});

it("waits for the next stream when nobody approved it in time, and is done when it was turned down", async () => {
  const { time, seen, app } = await withFourWaiting("clear");
  app.approve(true);
  app.goLive();
  await time.advance(5 * S);
  app.scheduler.reject(app.queued()[0]!.jobId);
  await time.advance(20 * MIN);
  expect(seen).toEqual([]);
  expect(await app.said()).toEqual(["Ann listed", "Bo waiting", "Cy waiting", "Di waiting"]);
  // Asked about once in a stream, not again every five minutes.
  expect(app.queued()).toEqual([]);
  app.approve(false);
  app.goOffline();
  await time.advance(MIN);
  app.goLive();
  await time.advance(5 * MIN);
  expect(seen).toEqual(["Bo", "Cy", "Di"]);
  await app.close();
});

it("is done when the panic button threw it away", async () => {
  const { time, seen, app } = await withFourWaiting("clear");
  app.goLive();
  await time.advance(5 * S);
  app.scheduler.panicHold();
  app.scheduler.panicLetGo({ drop: true });
  await time.advance(5 * MIN);
  expect(await app.said()).toEqual(["Ann played", "Bo listed", "Cy listed", "Di played"]);
  expect(seen).toEqual(["Ann", "Di"]);
  await app.close();
});

it("plays although it was made over 30 days ago, also after the stream dropped while it was in the queue", async () => {
  // Bug: once in the queue it was no longer spared by the list's limits, so there was nothing to send back to waiting.
  const { time, seen, app } = await withFourWaiting("clear", 31);
  app.goLive();
  await time.advance(5 * S);
  expect(await app.said()).toEqual(["Ann queued", "Bo queued", "Cy queued", "Di waiting"]);
  app.goOffline();
  await time.advance(MIN);
  app.goLive();
  await time.advance(5 * MIN);
  expect(seen).toEqual(["Ann", "Bo", "Cy", "Di"]);
  await app.close();
});

it("says that it plays when I go live while the queue keeps it for the next stream", async () => {
  const { time, app } = await withFourWaiting("keep");
  app.goLive();
  await time.advance(5 * S);
  const before = app.changes();
  app.goOffline();
  await time.advance(MIN);
  expect(await app.said()).toEqual(["Ann played", "Bo waiting", "Cy waiting", "Di waiting"]);
  // A window hears that the lines have changed.
  expect(app.changes()).toBeGreaterThan(before + 1);
  await app.close();
});
