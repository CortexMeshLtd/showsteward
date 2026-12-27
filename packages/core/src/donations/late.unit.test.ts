/** A donation that came late, with the real rules, goal, latest donation, event list and tops listening; only the alert queue is made up. */
import { expect, it } from "vitest";
import { createActionRegistry, createEngine, createEventBus, createRuleStore, rulesArea, type RuleInput } from "../engine/index.js";
import {
  createOverlayEvents,
  createOverlayLatest,
  createStreamTops,
  overlayEventsArea,
  overlayLatestArea,
  streamTopsArea,
  type OverlayLatestDeps,
} from "../overlay/index.js";
import { silentLogger } from "../ports/index.js";
import { schedulerArea, type Scheduler } from "../scheduler/index.js";
import { createSettings, type MemoryFileSystem } from "../settings/index.js";
import { showsAlert } from "../starter-rules/index.js";
import { createAlertDesk } from "./alert-desk.js";
import { donationLogArea, donationsArea } from "./area.js";
import { createDonations } from "./donations.js";
import { fakeService, newDisk, newTime } from "./harness.js";

const MIN = 60_000;

async function start(time: ReturnType<typeof newTime>, fs: MemoryFileSystem, goal: { props: Record<string, unknown> }) {
  const { clock, schedule } = time;
  const logger = silentLogger;
  const areas = [donationsArea, donationLogArea, schedulerArea, rulesArea, overlayLatestArea, overlayEventsArea, streamTopsArea];
  const settings = createSettings({ root: "/data", clock, logger, areas, fs });
  await settings.open();
  const bus = createEventBus({ clock, logger });
  const rules = createRuleStore({ settings, clock, logger });
  const actions = createActionRegistry();
  const done: string[] = [];
  for (const name of ["overlay.animation", "chat.send"])
    actions.register<null>({
      name,
      label: name,
      parse: () => null,
      run: (_params, ctx) => void done.push(`${name} ${ctx.render("{user}")}`),
    });
  const engine = createEngine({ bus, rules, actions, clock, schedule, logger, showsAlert });
  let queued = 0;
  const listeners = new Set<() => void>();
  const scheduler = {
    state: () => ({ lanes: [{ id: "alerts", queued: Array.from({ length: queued }, (_, i) => ({ eventId: `other ${i}` })), running: [], recent: [] }] }),
    subscribe: (listener: () => void) => (listeners.add(listener), () => listeners.delete(listener)),
    onOutcome: () => () => undefined,
  } as unknown as Scheduler;
  const overlay = {
    saved: () => ({ layouts: [{ id: "main", widgets: [{ id: "goal", type: "goal", ...goal }] }] }),
    updateWidget: (_id: string, change: { props: Record<string, unknown> }) => Promise.resolve(void (goal.props = change.props)),
  } as unknown as OverlayLatestDeps["overlay"];
  const latest = createOverlayLatest({ settings, bus, overlay, clock, logger });
  const events = createOverlayEvents({ settings, bus, queue: scheduler, clock, schedule, logger });
  const tops = createStreamTops({ settings, bus, clock, logger });
  const service = fakeService();
  const donations = createDonations({
    adapters: [service.adapter],
    settings,
    bus,
    alerts: createAlertDesk({ rules, engine, scheduler, notOnStream: () => null, clock }),
    stream: { state: () => ({ state: "offline" }) as never, subscribe: () => () => undefined },
    currency: () => "GBP",
    clock,
    logger,
    schedule,
  });
  for (const part of [engine, latest, events, tops]) part.start();
  await donations.start();
  return {
    service,
    done,
    rules,
    latest: () => latest.values().donation?.name,
    listed: () => events.values().items.map((e) => e.name),
    top: () => tops.variables().top_donation,
    /** How many other alerts stand in front. */
    async queue(count: number) {
      queued = count;
      for (const listener of listeners) listener();
      await time.advance(1000);
    },
    async stop() {
      await donations.stop();
      for (const part of [engine, latest, events, tops]) part.stop();
      await settings.flush();
    },
  };
}

it("is counted and listed everywhere at once and only once, and only its alert waits, also over a restart", async () => {
  const time = newTime();
  const fs = newDisk();
  const goal = { props: { counts: "donations", currency: "GBP", current: 0, target: 100 } as Record<string, unknown> };
  const first = await start(time, fs, goal);
  const on = { triggers: [{ event: "donation.received" }], conditions: [] };
  const step = (action: string) => ({ type: "action", action, params: {} });
  await first.rules.add({ ...on, name: "Donation", kind: "alert", actions: step("overlay.animation") } as RuleInput);
  await first.rules.add({ ...on, name: "Thanks", kind: "custom", actions: step("chat.send") } as RuleInput);
  await time.advance(60 * MIN);
  await first.queue(2);
  await first.service.give({ key: "live", at: time.now(), donorName: "Live", amount: 5 });
  await time.advance(2000);
  for (const [key, minutes] of [
    ["Late", 20],
    ["Later", 10],
  ] as const)
    await first.service.give({ key, at: time.now() - minutes * MIN, donorName: key, amount: 20 });
  await time.advance(0);
  expect(goal.props.current).toBe(45);
  expect([first.latest(), first.listed(), first.top()]).toEqual(["Live", ["Live", "Later", "Late"], "Late (£20.00)"]);
  expect(first.done.sort()).toEqual(["chat.send Late", "chat.send Later", "chat.send Live", "overlay.animation Live"]);
  await first.queue(0);
  expect(first.done.slice(4)).toEqual(["overlay.animation Late", "overlay.animation Later"]);
  expect(goal.props.current).toBe(45);

  await first.queue(2);
  await first.service.give({ key: "last", at: time.now() - 5 * MIN, donorName: "Last", amount: 1 });
  await first.stop();
  const second = await start(time, fs, goal);
  await second.service.give({ key: "last", at: time.now() - 5 * MIN, donorName: "Last", amount: 1 });
  await time.advance(5000);
  expect(goal.props.current).toBe(46);
  expect([second.latest(), second.listed()]).toEqual(["Live", ["Live", "Last", "Later", "Late"]]);
  expect(second.done).toEqual([]);
  await second.stop();
});
