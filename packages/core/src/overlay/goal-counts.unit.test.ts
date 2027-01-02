/**
 * Goal bars with a target of their own (S-O16): each kind counted, tests and a rehearsal's audience
 * kept off what is saved, "Start again" and "Hide", and "Goal reached" once as a bar fills.
 */
import {
  combineEventCatalogues,
  eventCatalogue,
  GOAL_REACHED_EVENT,
  overlayEventCatalogue,
  drawnProps,
  type PlayerState,
  type PlayerWidget,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { countersArea, createCounters } from "../counters/index.js";
import { createEventBus, type PublishOptions } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createRehearsal } from "../rehearsal/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { withOwnGoals } from "./goal-counts.js";
import { createOverlayLatest, overlayLatestArea, withLatestValues, type OverlayLatestDeps } from "./latest.js";

const viewer = { id: "1", login: "mossy_owl", displayName: "mossy_owl" };

async function setup(goals: Record<string, Record<string, unknown>>) {
  const time = createFakeTime();
  const settings = createSettings({
    root: "/s",
    clock: time.clock,
    logger: silentLogger,
    areas: [overlayLatestArea, countersArea],
    fs: createMemoryFileSystem(),
  });
  await settings.open();
  const rehearsal = createRehearsal();
  // The Core's catalogue, so "Goal reached" is checked as the bus checks it in the app.
  const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue: combineEventCatalogues(eventCatalogue, overlayEventCatalogue) });
  const reached: { payload: unknown; rehearsal: boolean }[] = [];
  bus.subscribe((event, meta) => void reached.push({ payload: event.payload, rehearsal: meta.rehearsal === true }), { types: [GOAL_REACHED_EVENT] });
  const widgets: PlayerWidget[] = Object.entries(goals).map(([id, props]) => ({
    id,
    type: "goal",
    x: 0,
    y: 0,
    width: 560,
    height: 212,
    layer: 1,
    visible: true,
    props,
  }));
  const overlay = {
    saved: () => ({ layouts: [{ id: "main", widgets }] }),
    updateWidget: (id: string, change: { props: Record<string, unknown> }) => {
      const at = widgets.findIndex((w) => w.id === id);
      widgets[at] = { ...widgets[at]!, props: change.props };
      return Promise.resolve(widgets[at]);
    },
  } as unknown as OverlayLatestDeps["overlay"];
  const counters = createCounters({ settings, logger: silentLogger, clock: time.clock, rehearsal });
  const latest = createOverlayLatest({ settings, bus, overlay, counters, rehearsal, clock: time.clock, logger: silentLogger });
  latest.start();
  const send = async (type: string, payload: unknown, options: PublishOptions = {}) => {
    expect(bus.publish({ type, source: "twitch", payload }, options).ok).toBe(true);
    await time.advance(0);
  };
  const saved = (id: string) => widgets.find((w) => w.id === id)?.props.current;
  /** What the overlay page is given for a goal bar. */
  const shown = (id: string) => {
    const state = { layout: { canvas: { width: 1920, height: 1080 }, widgets } } as PlayerState;
    const { current, hidden } = drawnProps(
      withLatestValues(state, latest.values(), latest.goalsOnTop(), counters.list()).layout.widgets.find((w) => w.id === id)!,
    );
    return { current, hidden: hidden === true };
  };
  const set = (id: string, props: Record<string, unknown>) => {
    const at = widgets.findIndex((w) => w.id === id);
    widgets[at] = { ...widgets[at]!, props: { ...widgets[at]!.props, ...props } };
  };
  return { time, settings, rehearsal, counters, latest, reached, send, saved, shown, set };
}

const donation = (value: number, currency = "GBP") => ({ provider: "kofi", donorName: "Bea", amount: { value, currency }, message: "" });

describe("goal bars with a target of their own (S-O16)", () => {
  it("moved by hand are not moved by a donation", async () => {
    const t = await setup({ byHand: { target: 100, current: 7, currency: "GBP" } });
    await t.send("donation.received", donation(5));
    expect(t.saved("byHand")).toBe(7);
  });

  it("move on only on what is shown for a rehearsal's audience, whose Goal reached has the rehearsal's mark", async () => {
    const t = await setup({ fund: { label: "Nether fund", target: 100, current: 95, counts: "donations", currency: "GBP" } });
    t.rehearsal.set(true);
    await t.send("donation.received", donation(10), { rehearsal: true });
    // No bar counts followers, so nothing is kept for them.
    await t.send("twitch.follow", { user: viewer }, { rehearsal: true });
    await t.send("donation.received", donation(10), { rehearsal: true });
    expect(t.saved("fund")).toBe(95);
    expect(t.latest.goalsOnTop()).toEqual({ GBP: 20 });
    expect(t.shown("fund")).toEqual({ current: 115, hidden: false });
    expect(t.reached).toEqual([
      { payload: { widget: "fund", name: "Nether fund", counts: "donations", amount: { value: 105, currency: "GBP" }, target: 100 }, rehearsal: true },
    ]);
    // A real one meanwhile is saved, and the pretend money stays on top.
    await t.send("donation.received", donation(1));
    expect([t.saved("fund"), t.shown("fund").current]).toEqual([96, 116]);
    t.rehearsal.set(false);
    expect(t.latest.goalsOnTop()).toEqual({});
    expect(t.shown("fund")).toEqual({ current: 96, hidden: false });
    // The real £1 took it from 95 to 96: not reached for real.
    expect(t.reached).toHaveLength(1);
  });

  it("shows money only on a bar that counts donations: one changed to followers is plain numbers, whatever currency it had", () => {
    const bar = (props: Record<string, unknown>): PlayerWidget => ({
      id: "g",
      type: "goal",
      x: 0,
      y: 0,
      width: 560,
      height: 212,
      layer: 1,
      visible: true,
      props,
    });
    const state = (props: Record<string, unknown>): PlayerState => ({ layout: { widgets: [bar(props)] } }) as unknown as PlayerState;
    const props = (s: PlayerState): Record<string, unknown> => drawnProps(s.layout.widgets[0]!);
    expect(props(withOwnGoals(state({ target: 2, counts: "follows", currency: "GBP" }), {}, []))).toMatchObject({ currency: "" });
    expect(props(withOwnGoals(state({ target: 100, counts: "donations", currency: "GBP" }), {}, []))).toMatchObject({ currency: "GBP" });
    // Moved by hand: it keeps the currency it was given.
    expect(props(withOwnGoals(state({ target: 100, currency: "EUR" }), {}, []))).toMatchObject({ currency: "EUR" });
  });
});
