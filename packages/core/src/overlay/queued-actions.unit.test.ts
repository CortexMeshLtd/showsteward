/**
 * Every queued action with the real engine and scheduler: something held waits for as long as it
 * is held (decision record 45), and a replay looks like the real thing (decision record 46).
 */
import { eventCatalogue, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createActionRegistry, createEngine, createEventBus, type EngineActivity, type Rule } from "../engine/index.js";
import { createFakeTime } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createScheduler } from "../scheduler/index.js";
import { createAnimationAction } from "./animation.js";
import { createSoundAction } from "./sound.js";

const HOUR = 3_600_000;

function setup(steps: { action: string; params: Record<string, unknown> }[], options: Partial<Rule> = {}) {
  const time = createFakeTime();
  const published: StreamEvent[] = [];
  const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue: eventCatalogue });
  const scheduler = createScheduler({
    clock: time.clock,
    logger: silentLogger,
    schedule: time.schedule,
    rerun: (ruleId, event, o) => engine.runRule(ruleId, event, o),
  });
  let n = 0;
  const deps = {
    publish: (e: StreamEvent) => void published.push(e),
    newId: () => `n${++n}`,
    now: () => time.clock.now().getTime(),
    requestPlay: scheduler.request,
  };
  const actions = createActionRegistry();
  actions.register(createAnimationAction(deps));
  actions.register(createSoundAction(deps));
  const rule = {
    id: "r",
    name: "Follow",
    kind: "custom",
    enabled: true,
    triggers: [{ event: "twitch.follow" }],
    conditions: [],
    actions: { type: "parallel", branches: steps.map((s) => ({ type: "action", ...s })) },
    whileRunning: "parallel",
    alsoPlayAlert: true,
    meta: {},
    ...options,
  } as unknown as Rule;
  const engine = createEngine({
    bus,
    rules: { list: () => [rule] },
    actions,
    clock: time.clock,
    schedule: time.schedule,
    logger: silentLogger,
    random: () => 0,
    holding: () => scheduler.holding(),
  });
  const ended: EngineActivity[] = [];
  engine.subscribe((a) => void (a.type === "finished" && ended.push(a)));
  engine.start();
  const follow = (name: string) =>
    bus.publish({ type: "twitch.follow", source: "twitch", payload: { user: { id: name, login: name.toLowerCase(), displayName: name } } });
  const shown = () => published.filter((e) => e.type.endsWith(".play")).map((e) => `${e.type} test=${String((e.payload as { test: boolean }).test)}`);
  return { time, scheduler, follow, published, shown, ended, rule };
}

const ALERT = { action: "overlay.animation", params: { animation: "marquee-follow", lane: "alerts", variables: { user: "{user}" }, durationMs: 3000 } };
const SOUND = { action: "sound.play", params: { sound: { source: "library", id: "soft-chime" } } };
const EFFECT = { action: "overlay.animation", params: { animation: "marquee-cheer", lane: "effects" } };

describe("a turn on stream", () => {
  it("is waited for as long as everything is held: an alert, an animation and a sound all still play, whole", async () => {
    const t = setup([ALERT, SOUND, EFFECT]);
    t.scheduler.hold();
    t.follow("Ann");
    await t.time.advance(5 * HOUR);
    expect(t.published).toEqual([]);
    t.scheduler.release();
    await t.time.advance(60_000);
    expect(t.shown().sort()).toEqual(["overlay.animation.play test=false", "overlay.animation.play test=false", "overlay.sound.play test=false"]);
    expect(t.published.some((e) => e.type.endsWith(".stop"))).toBe(false);
    expect(t.ended).toMatchObject([{ report: { status: "completed", failures: [] } }]);
  });

  it("is kept for every start of a rule that runs one at a time, also past the 20 that usually wait", async () => {
    const t = setup([ALERT], { whileRunning: "queue" });
    t.scheduler.hold("alerts");
    for (let i = 0; i < 40; i++) t.follow(`V${i}`);
    await t.time.advance(HOUR);
    t.scheduler.release("alerts");
    await t.time.advance(HOUR);
    const names = t.published.filter((e) => e.type === "overlay.animation.play").map((e) => (e.payload as { variables: { user: string } }).variables.user);
    expect(names).toEqual(Array.from({ length: 40 }, (_, i) => `V${i}`));
  });

  it("shows a replay without the Test tag, and says it is a replay", async () => {
    const t = setup([ALERT, SOUND, EFFECT]);
    t.follow("Ann");
    await t.time.advance(60_000);
    const lane = () => t.scheduler.state().lanes.find((l) => l.id === "alerts")!;
    t.published.length = 0;
    expect(t.scheduler.replay(lane().recent[0]!.jobId)).toMatchObject({ ok: true });
    await t.time.advance(60_000);
    expect(t.shown()).toHaveLength(3);
    expect(t.shown().every((s) => s.endsWith("test=false"))).toBe(true);
    expect(lane().recent[0]).toMatchObject({ test: true, replay: true, outcome: "played" });
  });
});

describe("a long message on an alert (O-02)", () => {
  const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
  const lengthFor = async (message: string, durationMs: number | null = null): Promise<number | null> => {
    const t = setup([{ action: "overlay.animation", params: { animation: "marquee-cheer", lane: "alerts", durationMs, variables: { message } } }]);
    t.follow("Ann");
    await t.time.advance(100);
    const play = t.published.find((e) => e.type.endsWith(".play"));
    return (play?.payload as { durationMs: number | null } | undefined)?.durationMs ?? null;
  };

  it("stays at its own length up to 15 words, then 0.3 s a word longer, never more than 6 s; a set time is kept", async () => {
    expect(await lengthFor(words(15))).toBeNull();
    const twenty = await lengthFor(words(20));
    const forty = await lengthFor(words(40));
    const sixty = await lengthFor(words(60));
    expect(twenty).not.toBeNull();
    // 5 words over is 1.5 s; 25 over would be 7.5 s, so it stops at 6 s, as does 45 over.
    expect(forty! - twenty!).toBe(4500);
    expect(sixty).toBe(forty);
    expect(await lengthFor(words(40), 3000)).toBe(3000);
  });
});
