/**
 * Letting held alerts play (D-28): in one catch-up alert, one by one, or as S-18 says, and the two
 * rule actions. The scheduler's side (raids, the catch-up first, replay) is tested with the scheduler.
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
  it("catches up in one with the held follows, subs and bits, or plays them one by one when asked, when the Catch-up alert is off, or as Taking turns says", () => {
    const a = setup();
    expect(a.catchUp.release("catch-up")).toMatchObject({ lanes: [], total: 0, caughtUp: 0 }); // not held
    expect(a.catchUp.hold()).toBe(true);
    expect(a.catchUp.hold()).toBe(false);
    a.held("twitch.follow", "mossy_owl");
    a.held("twitch.resub", "Rookwood", { months: 7, tier: 1 });
    a.held("twitch.cheer", "tin_can_tom", { bits: 500 });
    expect(a.catchUp.release("catch-up")).toEqual({
      lanes: ["alerts"],
      total: 3,
      byEventType: { "twitch.follow": 1, "twitch.resub": 1, "twitch.cheer": 1 },
      test: 0,
      caughtUp: 3,
      summary: "1 follow, 1 sub and 500 bits",
      note: null,
    });
    expect(a.published).toEqual([
      {
        id: "cu-1",
        type: "alerts.catch_up",
        source: "showsteward",
        payload: {
          kinds: [
            { kind: "followers", count: 1 },
            { kind: "subs", count: 1 },
            { kind: "bits", count: 500 },
          ],
          names: ["mossy_owl", "Rookwood", "tin_can_tom"],
          more: 0,
          events: 3,
        },
      },
    ]);

    // The Catch-up alert turned off: one by one, and the window says why.
    const off = setup({}, false);
    off.catchUp.hold();
    off.held("twitch.follow", "a");
    expect(off.catchUp.release("catch-up")).toMatchObject({
      caughtUp: 0,
      summary: null,
      note: expect.stringContaining("Catch-up alert is turned off") as unknown,
    });
    expect(off.published).toEqual([]);

    // S-18's choice: a catch-up from three held alerts; two play one by one.
    const two = setup();
    two.catchUp.hold();
    two.held("twitch.follow", "a");
    two.held("twitch.follow", "b");
    expect(two.catchUp.release("queues-setting")).toMatchObject({ caughtUp: 0, note: null });
    const three = setup();
    three.catchUp.hold();
    for (const name of ["a", "b", "c"]) three.held("twitch.follow", name);
    expect(three.catchUp.release("queues-setting")).toMatchObject({ caughtUp: 3, summary: "3 follows" });
    const always = setup({ heldRelease: "one-by-one" });
    always.catchUp.hold();
    for (const name of ["a", "b", "c"]) always.held("twitch.follow", name);
    expect(always.catchUp.release("queues-setting")).toMatchObject({ caughtUp: 0 });
  });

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
