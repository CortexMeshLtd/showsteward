/**
 * The two rule actions that hold alerts and let them play (D-28), with a test run that only says what it would do.
 * Letting held alerts play is in tests/features/alerts.
 */
import { describe, expect, it } from "vitest";
import { ok, parseQueueSettings, type QueueSettingsInput } from "@showsteward/protocol";
import type { ActionContext, PublishInput } from "../engine/index.js";
import { silentLogger, type Schedule } from "../ports/index.js";
import { createScheduler } from "../scheduler/index.js";
import { createCatchUp } from "./catch-up.js";

function setup(settings: QueueSettingsInput = {}, alertOn = true) {
  const schedule: Schedule = () => () => undefined;
  let n = 0;
  const scheduler = createScheduler({
    clock: { now: () => new Date(0) },
    logger: silentLogger,
    schedule,
    newId: () => `j${++n}`,
    settings: parseQueueSettings(settings),
  });
  const published: PublishInput[] = [];
  const catchUp = createCatchUp({
    scheduler,
    publish: (input) => {
      published.push(input);
      return ok({ id: input.id ?? "", type: input.type, timestamp: 0, source: input.source, payload: input.payload });
    },
    catchUpAlertOn: () => alertOn,
    logger: silentLogger,
    newId: () => "cu-1",
  });
  const held = (type: string, name: string, payload: Record<string, unknown> = {}) =>
    void scheduler.request({
      lane: "alerts",
      rule: { id: `r-${name}`, name, kind: "alert" },
      event: { id: `e-${name}`, type, timestamp: 0, source: "twitch", payload: { user: { id: name, login: name, displayName: name }, ...payload } },
      runId: `run-${name}`,
      test: false,
      label: name,
    });
  return { scheduler, catchUp, published, held };
}

const notes = () => {
  const said: string[] = [];
  return { said, ctx: (test: boolean) => ({ test, note: (text: string) => said.push(text) }) as unknown as ActionContext };
};

describe("catch-up: letting held alerts play (D-28)", () => {
  it("holds and lets alerts play from a rule, catching up by default, and only says what it would do in a test run", async () => {
    const { catchUp, scheduler, held, published } = setup();
    const { said, ctx } = notes();
    expect(catchUp.releaseAction.parse({})).toEqual({ how: "catch-up" });
    expect(() => catchUp.releaseAction.parse({ how: "later" })).toThrow("how must be catch-up, one-by-one or queues-setting");
    await catchUp.holdAction.run({}, ctx(true));
    expect(scheduler.state().lanes[0]?.held).toBe(false);
    await catchUp.holdAction.run({}, ctx(false));
    held("twitch.follow", "mossy_owl");
    held("twitch.follow", "Kettle_Kat");
    await catchUp.releaseAction.run({ how: "catch-up" }, ctx(true));
    await catchUp.releaseAction.run({ how: "catch-up" }, ctx(false));
    await catchUp.releaseAction.run({ how: "catch-up" }, ctx(false));
    expect(said).toEqual([
      "Test run: would hold alerts. New ones would wait until they are let play.",
      "Alerts are held. New ones wait until they are let play; raids still play.",
      "Test run: would catch up in one.",
      "Caught up in one: 2 follows.",
      "Alerts were not held, so there was nothing to let play.",
    ]);
    expect(published).toHaveLength(1);
  });
});
