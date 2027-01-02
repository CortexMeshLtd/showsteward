import type { StreamEvent } from "@showsteward/protocol";
import { expect, it } from "vitest";
import type { Engine, EngineActivity, Rule } from "../engine/index.js";
import type { PlayOutcome, Scheduler } from "../scheduler/index.js";
import { createAlertDesk } from "./alert-desk.js";
import { newTime } from "./harness.js";

const event: StreamEvent = {
  id: "e1",
  type: "donation.received",
  timestamp: 1,
  source: "kofi",
  payload: { provider: "kofi", donorName: "Jo", amount: { value: 5, currency: "GBP" }, message: "" },
};
const alert = (id: string, change: object = {}): Rule =>
  ({
    id,
    name: id,
    kind: "alert",
    enabled: true,
    triggers: [{ event: "donation.received" }],
    conditions: [],
    actions: { type: "action", action: "overlay.animation", params: {} },
    ...change,
  }) as unknown as Rule;

function desk(rules: Rule[], waitingFor: string[] = []) {
  const runs: unknown[] = [];
  let listener: (run: EngineActivity) => void = () => undefined;
  let outcome: (o: PlayOutcome) => void = () => undefined;
  const engine = {
    runRule: (id: string, of: StreamEvent, options: unknown) => (runs.push([id, of.id, options]), { ruleId: id, fired: true, runId: "r" }),
    handleAlerts: (of: StreamEvent, options: unknown) => {
      runs.push([of.id, options]);
      listener({ type: "skipped", rule: { id: "a" }, eventId: of.id, reason: "Too soon." } as unknown as EngineActivity);
    },
    subscribe: (l: typeof listener) => ((listener = l), () => (listener = () => undefined)),
  } as unknown as Engine;
  const scheduler = {
    state: () => ({
      lanes: [
        {
          id: "alerts",
          queued: ["x", "y", ...waitingFor].map((eventId) => ({ eventId })),
          running: [],
          recent: [{ eventId: "e1", reason: "Skipped by the streamer." }],
        },
      ],
    }),
    onOutcome: (l: typeof outcome) => ((outcome = l), () => undefined),
  } as unknown as Scheduler;
  return {
    alerts: createAlertDesk({ rules: { list: () => rules }, engine, scheduler, notOnStream: () => null, clock: newTime().clock }),
    runs,
    said: (type: "fired" | "skipped", rule: string, reason = "") => listener({ type, rule: { id: rule }, eventId: "e1", reason } as unknown as EngineActivity),
    finished: (change: object) => listener({ rule: { id: "a" }, eventId: "e1", ...change } as unknown as EngineActivity),
    ended: (change: Partial<PlayOutcome>) =>
      outcome({ lane: "alerts", eventId: "e1", eventType: event.type, test: false, outcome: "played", ran: true, ...change }),
  };
}

it("says which alert is missing or switched off", () => {
  expect(desk([]).alerts.missing(event)).toBe("There is no alert for donations.");
  expect(desk([]).alerts.missing({ ...event, type: "donation.shop_order" })).toBe("There is no alert for shop orders.");
  expect(desk([alert("Donation", { enabled: false })]).alerts.missing(event)).toBe('Your "Donation" alert is switched off.');
  expect(desk([alert("Donation alert", { enabled: false })]).alerts.missing(event)).toBe('Your "Donation" alert is switched off.');
  expect(desk([alert("a", { enabled: false }), alert("b")]).alerts.missing(event)).toBeNull();
  // A rule that only writes in chat is no alert.
  expect(desk([alert("chat", { kind: "rule", actions: { type: "action", action: "chat.send", params: {} } })]).alerts.missing(event)).toBe(
    "There is no alert for donations.",
  );
});

it("tells how an alert ended: seen, or why not", () => {
  const { alerts, ended } = desk([]);
  const heard: unknown[] = [];
  alerts.onEnded((e) => heard.push(e));
  ended({});
  ended({ outcome: "skipped", ran: true });
  ended({ outcome: "skipped", ran: false });
  ended({ lane: "chat", outcome: "skipped", ran: false });
  expect(heard).toEqual([
    { eventId: "e1", reason: null },
    { eventId: "e1", reason: null },
    { eventId: "e1", reason: "Skipped by the streamer." },
  ]);
  expect(alerts.waiting()).toBe(2);
});

it("does not call an alert seen that had its turn with no overlay page open", () => {
  const { alerts, ended } = desk([]);
  const heard: unknown[] = [];
  alerts.onEnded((e) => heard.push(e));
  ended({ outcome: "not-shown", ran: true });
  expect(heard).toEqual([{ eventId: "e1", reason: "Skipped by the streamer." }]);
});

it("says so when a rule is over and its alert never came to the queue, and leaves one that still waits there", () => {
  const over = (waitingFor: string[], change: object) => {
    const { alerts, finished } = desk([alert("a")], waitingFor);
    const heard: unknown[] = [];
    alerts.onEnded((e) => heard.push(e));
    finished(change);
    return heard;
  };
  const failed = { type: "finished", report: { failures: [{ reason: "The alert's title was empty." }] } };
  expect(over([], failed)).toEqual([{ eventId: "e1", reason: "The alert's title was empty.", ifUnknown: true }]);
  expect(over([], { type: "finished", report: { failures: [] } })).toEqual([{ eventId: "e1", reason: "Its alert did not play.", ifUnknown: true }]);
  expect(over([], { type: "dropped", reason: "Too many were waiting." })).toEqual([{ eventId: "e1", reason: "Too many were waiting.", ifUnknown: true }]);
  expect(over(["e1"], failed)).toEqual([]);
  expect(over([], { ...failed, rule: { id: "another" } })).toEqual([]);
});

it("says why no alert started while the event went out, and nothing when one did", () => {
  const { alerts, said } = desk([alert("a"), alert("b")]);
  expect(alerts.during(event, () => said("skipped", "a", "Only while live."))).toBe("Only while live.");
  expect(alerts.during(event, () => (said("skipped", "a", "Only while live."), said("fired", "b")))).toBeNull();
  // What another rule of theirs does is no alert.
  expect(alerts.during(event, () => (said("skipped", "a", "Only while live."), said("fired", "chat")))).toBe("Only while live.");
});

it("plays again only the alerts that are on, whatever their cooldown", () => {
  const { alerts, runs } = desk([alert("off", { enabled: false }), alert("a", { conditions: [{ kind: "live" }] })]);
  expect(alerts.again(event)).toEqual({ ok: true });
  expect(runs).toEqual([["a", "e1", { replay: true, now: true }]]);
});

it("says when an alert waited too long for a turn, unless another alert of the donation is still to come", () => {
  const dropped = (waitingFor: string[]) => {
    const { alerts, ended } = desk([], waitingFor);
    const heard: unknown[] = [];
    alerts.onEnded((e) => heard.push(e));
    ended({ outcome: "timed-out", ran: false });
    return heard;
  };
  expect(dropped([])).toMatchObject([{ eventId: "e1", noTurn: true }]);
  expect(dropped(["e1"])).toEqual([]);
});
