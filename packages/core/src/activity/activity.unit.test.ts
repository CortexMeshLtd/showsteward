/**
 * The dashboard's Activity list (D-19, D-28, D-31, X-18): the words for events and rule runs, and the
 * list itself (newest first, bounded, kept on disk without tests, read back after a restart).
 */
import { ACTIVITY_LIMITS, type ActivityEntry, type ChatCaught, type StreamEvent, WHEEL_LANDED_SAMPLE } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { EngineActivity, RunReport, RunStep } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem } from "../settings/index.js";
import { createActivity, describeCaught, describeEvent, describeRun } from "./index.js";

const at = Date.UTC(2026, 11, 18, 20, 43);
const viewer = (name: string) => ({ id: `id-${name}`, login: name.toLowerCase(), displayName: name });
const ev = (type: string, payload: unknown, id = `${type}-1`, timestamp = at): StreamEvent => ({ id, type, timestamp, source: "twitch", payload });
const paid = (provider: string, value: number, currency = "GBP") => ({ provider, donorName: "Ada", amount: { value, currency }, message: "" });
const text = (entry: { words: { text: string; bold: boolean }[] } | null): string | null =>
  entry ? entry.words.map((w) => (w.bold ? `*${w.text}*` : w.text)).join("") : null;

describe("Activity's words (D-19)", () => {
  it("words what no scenario meets, and leaves out what Activity doesn't list", () => {
    const cases: [StreamEvent, string | null, string?][] = [
      [ev("twitch.sub", { user: viewer("Rookwood"), tier: 1, isGift: true }), null],
      [ev("donation.membership", { ...paid("kofi", 4), tier: "", first: true }), "*Ada* became a member on Ko-fi · £4.00", "alerts"],
      [ev("donation.commission", { ...paid("kofi", 30), donorName: " " }), "*Someone* commissioned you on Ko-fi · £30.00", "alerts"],
      // Decision record 65: a gift to chat, and what supporters do that plays no alert.
      [
        ev("donation.chat_gift", { ...paid("fourthwall", 25), count: 5, item: "Hoodie" }),
        "*Ada* gave 5 gifts to chat on Fourthwall (Hoodie) · £25.00",
        "alerts",
      ],
      [
        ev("supporter.membership_ended", { provider: "fourthwall", donorName: "Rook", tier: "Gold", why: "expired" }),
        "*Rook*'s membership ended (Gold) on Fourthwall",
        "other",
      ],
      [
        ev("supporter.gift_draw_started", { provider: "fourthwall", item: "Hoodie", count: 5, durationSeconds: 60 }),
        "A draw for 5 × Hoodie started on Fourthwall",
        "other",
      ],
      [
        ev("supporter.gift_draw_ended", { provider: "fourthwall", item: "Hoodie", count: 2, winners: ["Ann", "Bo"], winnersText: "Ann and Bo" }),
        "The draw for 2 × Hoodie ended on Fourthwall · won by *Ann and Bo*",
        "other",
      ],
      [
        ev("twitch.reward.redeemed", { user: viewer("Rookwood"), redemptionId: "r", reward: { id: "h", title: "Hydrate!", cost: 300 }, input: "" }),
        "*Rookwood* redeemed *Hydrate!* · 300 points",
        "other",
      ],
      [
        ev("wheel.landed", { ...WHEEL_LANDED_SAMPLE, user: null, via: "rule", shown: false, why: "the Main layout doesn't have the wheel" }),
        "A rule spun Forfeits: *No armour* · Viewers didn't see it: the Main layout doesn't have the wheel",
        "other",
      ],
      [ev("chat.message", { messageId: "m", user: viewer("a"), text: "hi", fromShowSteward: false }), null],
      [ev("obs.scene.changed", { scene: "BRB" }), null],
    ];
    for (const [event, words, group] of cases) {
      const look = describeEvent(event);
      expect(text(look), event.type).toBe(words);
      if (group) expect(look?.group).toBe(group);
    }
  });

  it("words rule runs: a command with who typed it, a press by hand, and a step that could not run", () => {
    const command = ev("chat.command", { messageId: "m", user: viewer("tin_can_tom"), command: "hype", args: [], argsText: "" }, "cmd-1");
    const rule = { id: "r1", name: "Hype", kind: "command" as const };
    const fired: EngineActivity = { type: "fired", runId: "run-1", at, rule, eventId: "cmd-1", eventType: "chat.command", test: false, event: command };
    expect(text(describeRun(fired, {}))).toBe("*!hype* · tin_can_tom");
    const manual: EngineActivity = { ...fired, eventId: "m-1", eventType: "manual.fired" };
    expect(text(describeRun(manual, { commandName: () => "!hype" }))).toBe("*!hype* · played by hand");
    const pressed = { ...manual, event: ev("manual.fired", { ruleId: "r1", from: "deck", app: "Loupedeck" }) };
    expect(text(describeRun(pressed, { commandName: () => "!hype" }))).toBe("*!hype* · from the Loupedeck");
    // An alert's own run is not listed: the event is.
    expect(describeRun({ ...fired, rule: { id: "a", name: "Follow alert", kind: "alert" }, eventType: "twitch.follow" }, {})).toBeNull();
    const failed: EngineActivity = {
      type: "finished",
      runId: "run-2",
      at,
      rule: { id: "r2", name: "Make a clip", kind: "custom" },
      eventId: "e",
      eventType: "chat.command",
      test: false,
      report: {
        runId: "run-2",
        rule: { id: "r2", name: "Make a clip", kind: "custom" },
        eventId: "e",
        test: false,
        status: "completed-with-failures",
        failures: [{ path: "actions", action: "twitch.clip", reason: "Clips work only while the stream is live." }],
        actionsRun: 1,
        startedAt: at,
        endedAt: at + 10,
        steps: [],
      },
    };
    const look = describeRun(failed, { actionLabel: () => "Make a clip" });
    expect(text(look)).toBe('*Make a clip*: "Make a clip" didn\'t run: Clips work only while the stream is live');
    expect(look).toMatchObject({ group: "system", tone: "err" });
  });
});

function setup(initial: Record<string, string> = {}, rehearsing?: () => boolean) {
  const fs = createMemoryFileSystem(initial);
  let now = at;
  const timers: (() => void)[] = [];
  let n = 0;
  const make = () =>
    createActivity({
      dataRoot: "/data",
      fs,
      clock: { now: () => new Date(now) },
      logger: silentLogger,
      newId: () => `n${++n}`,
      ...(rehearsing ? { rehearsing } : {}),
      setTimer: (fn) => {
        timers.push(fn);
        return () => undefined;
      },
    });
  return {
    fs,
    make,
    tick: (ms: number) => (now += ms),
    runTimers: () => {
      for (const fn of timers.splice(0)) fn();
    },
  };
}

const saved = (fs: { files: Map<string, string> }): ActivityEntry[] => {
  const raw = [...fs.files.entries()].find(([p]) => p.endsWith("activity.json"))?.[1];
  return raw ? (JSON.parse(raw) as { entries: ActivityEntry[] }).entries : [];
};

it("says when an event was only listed, and not of one whose alert is still to come (decision record 51)", async () => {
  const activity = setup().make();
  await activity.load();
  const order = ev("donation.shop_order", { ...paid("kofi", 12), items: 1 });
  activity.noteEvent(order, { test: false, quiet: "later" });
  activity.noteEvent({ ...order, id: "2", timestamp: at + 1 }, { test: false, quiet: "alerts" });
  const said = "*Ada* bought something from your Ko-fi shop · £12.00";
  expect(activity.list().map(text)).toEqual([`${said} · Listed only`, said]);
});

describe("Activity and rule runs", () => {
  it("lists of a replay only a step that failed", async () => {
    const activity = setup().make();
    await activity.load();
    const rule = { id: "r1", name: "Scene swap", kind: "custom" as const };
    const base = { at, rule, eventId: "e1", eventType: "obs.scene.changed", test: false };
    const follow = ev("twitch.follow", { user: viewer("a") }, "old-one");
    const replay = { ...base, runId: "run-r", test: true, replay: true as const };
    activity.noteRun({ ...replay, type: "fired", event: follow });
    const run = { runId: "run-r", rule, eventId: "e1", test: true, actionsRun: 1, startedAt: at, endedAt: at + 10, steps: [] };
    const report: RunReport = { ...run, status: "completed", failures: [] };
    activity.noteRun({ ...replay, type: "finished", report });
    expect(activity.list()).toEqual([]);
    const failures = [{ path: "actions", action: "obs.switch-scene", reason: "OBS is closed." }];
    activity.noteRun({ ...replay, type: "finished", report: { ...report, status: "completed-with-failures", failures } });
    expect(activity.list()).toHaveLength(1);
    expect(text(activity.list()[0]!)).toBe('*Scene swap*: "obs.switch-scene" didn\'t run: OBS is closed');
    // What didn't work is real, though the run was a replay.
    expect(activity.list()[0]).toMatchObject({ group: "system", tone: "err", test: false });
  });

  it("says a step the panic button kept from being done, and how many more", () => {
    const activity = setup().make();
    const rule = { id: "r1", name: "Hello", kind: "custom" as const };
    const step = (action: string, heldBack = true): RunStep => ({
      ...{ path: action, type: "action" as const, action, status: "done" as const, startMs: 0, endMs: 0, reason: null },
      note: heldBack ? "The panic button is on." : null,
      ...(heldBack ? { heldBack: true as const } : {}),
    });
    const run = { at, runId: "run-1", rule, eventId: "e1", eventType: "twitch.follow", test: false };
    const over = (id: string, steps: RunStep[]): void => {
      const report: RunReport = {
        ...{ runId: id, rule, eventId: "e1", test: false, status: "completed", failures: [] },
        actionsRun: 1,
        startedAt: at,
        endedAt: at,
        steps,
      };
      activity.noteRun({ ...run, runId: id, type: "finished", report });
    };
    over("run-1", [step("chat.send", false)]);
    expect(activity.list()).toEqual([]);
    over("run-2", [step("chat.send", false), step("sound.play")]);
    expect(text(activity.list()[0]!)).toBe('*Hello*: "sound.play" wasn\'t done. The panic button is on.');
    expect(activity.list()[0]).toMatchObject({ group: "system", tone: "warn", test: false });
    over("run-3", [step("sound.play"), step("obs.switch-scene")]);
    expect(text(activity.list()[0]!)).toBe('*Hello*: "sound.play" wasn\'t done. The panic button is on. (And 1 more step.)');
  });
});

describe("Activity during a rehearsal (D-47, REH4-3)", () => {
  it("marks what the pretend audience did as a test, and keeps real events and real runs from the same time", async () => {
    let on = true;
    const { fs, make, runTimers } = setup({}, () => on);
    const activity = make();
    await activity.load();
    const pretend = ev("twitch.follow", { user: viewer("pretend_penny") }, "p1", at);
    const real = ev("twitch.follow", { user: viewer("RealFollower") }, "r1", at + 1000);
    activity.noteEvent(pretend, { test: false, rehearsal: true });
    activity.noteEvent(real, { test: false });
    // A command each: one typed by the pretend audience, one by a real viewer.
    const rule = { id: "c1", name: "Hype", kind: "command" as const };
    const command = (id: string, name: string, t: number) =>
      ev("chat.command", { messageId: id, user: viewer(name), command: "hype", args: [], argsText: "" }, id, t);
    const run = (id: string, name: string, t: number, rehearsal: boolean) =>
      activity.noteRun({
        type: "fired",
        runId: `run-${id}`,
        at: t,
        rule,
        eventId: id,
        eventType: "chat.command",
        test: false,
        event: command(id, name, t),
        ...(rehearsal ? { rehearsal } : {}),
      });
    run("cp", "pretend_penny", at, true);
    run("cr", "RealViewer", at + 1000, false);
    // A line that has no mark of its own goes by the switch.
    activity.noteReadings([{ id: "x", at: at + 2000, reason: "no-voices", text: "Didn't read !tts from alexplays: no voices" }]);
    on = false;
    expect(activity.list().map((e) => [e.id, e.test])).toEqual([
      ["ra:x", true],
      ["run:fired:run-cr", false],
      ["r1", false],
      ["run:fired:run-cp", true],
      ["p1", true],
    ]);
    runTimers();
    await activity.flush();
    expect(saved(fs).map((e) => e.id)).toEqual(["run:fired:run-cr", "r1"]);
  });
});

describe("the Activity list", () => {
  it("keeps the newest first and at most the limit, tells subscribers, and saves real entries a moment later, not tests", async () => {
    const { fs, make, runTimers } = setup();
    const activity = make();
    await activity.load();
    const heard: string[] = [];
    activity.subscribe((added) => heard.push(...added.map((e) => e.id)));
    activity.noteEvent(ev("twitch.follow", { user: viewer("a") }, "f1", at));
    activity.noteEvent(ev("twitch.follow", { user: viewer("b") }, "f2", at + 1000));
    activity.noteEvent(ev("twitch.follow", { user: viewer("c") }, "f0", at - 1000));
    activity.noteEvent(ev("twitch.follow", { user: viewer("b") }, "f2", at + 1000)); // the same event again
    // A test alert (D-21) runs a sample event that never reaches the bus: the engine's run lists it, marked Test.
    const sample = ev("twitch.follow", { user: viewer("t") }, "t1", at + 2000);
    const rule = { id: "a1", name: "Follow alert", kind: "alert" as const };
    activity.noteRun({ type: "fired", runId: "run-t", at: at + 2000, rule, eventId: "t1", eventType: "twitch.follow", test: true, event: sample });
    expect(activity.list().map((e) => e.id)).toEqual(["t1", "f2", "f1", "f0"]);
    expect(heard).toEqual(["f1", "f2", "f0", "t1"]);
    expect(activity.list()[0]).toMatchObject({ test: true, eventId: "t1", icon: "heart", tone: "alert" });
    expect(saved(fs)).toEqual([]);
    runTimers();
    await activity.flush();
    expect(saved(fs).map((e) => e.id)).toEqual(["f2", "f1", "f0"]);

    for (let i = 0; i < ACTIVITY_LIMITS.maxEntries + 5; i++) activity.noteEvent(ev("twitch.follow", { user: viewer("x") }, `x${i}`, at + 10_000 + i));
    expect(activity.list()).toHaveLength(ACTIVITY_LIMITS.maxEntries);
    expect(activity.list()[0]?.id).toBe(`x${ACTIVITY_LIMITS.maxEntries + 4}`);

    // A reading older than everything in the full list, noted again with each new one: not told, not listed.
    heard.length = 0;
    activity.noteReadings([{ id: "old", at: at - 5_000, reason: "no-voices", text: "Didn't read !tts from alexplays: no voices" }]);
    expect(heard).toEqual([]);
  });

  it("lists a giveaway's winner with Their card (D-56), a mod's in the Mod tab, and a Try it's pretend winner with no card", async () => {
    const activity = setup().make();
    await activity.load();
    const person = { id: "id-mossy", login: "mossy_owl", name: "mossy_owl" };
    activity.noteGiveaway({ words: [["mossy_owl"], " won Elden Ring key (Steam). 1 of 209 in the draw."], test: false, person });
    activity.noteGiveaway({
      words: [["Rookwood"], " closed entries for Elden Ring key: 214 in."],
      test: false,
      mod: { login: "rookwood", name: "Rookwood", how: "mod view" },
    });
    activity.noteGiveaway({
      words: [["PretendPat"], " won Elden Ring key (Steam)."],
      test: true,
      person: { id: "pretend-1", login: "pretendpat", name: "PretendPat" },
    });
    expect(activity.list().map((e) => [e.group, e.icon, e.offer ?? null, e.test])).toEqual([
      ["other", "gift", null, true],
      ["mod", "gift", null, false],
      ["other", "gift", "open-card", false],
    ]);
    activity.forgetPerson("id-mossy");
    expect(activity.list()).toHaveLength(2);
  });

  it("lists a redemption that didn't spin the wheel, a test's as a test, and forgets it with the viewer", async () => {
    const activity = setup().make();
    await activity.load();
    const didNot = `'s "Spin the wheel" didn't spin Forfeits. It is switched off.`;
    activity.noteWheel({ who: "alice", text: didNot, ok: true, test: false, person: { id: "id-alice", login: "alice", name: "alice" } });
    activity.noteWheel({ who: "bob", text: `${didNot} Refund it on Twitch.`, ok: false, test: true });
    expect(activity.list().map((e) => [text(e), e.tone, e.test])).toEqual([
      [`*bob*${didNot} Refund it on Twitch.`, "warn", true],
      [`*alice*${didNot}`, null, false],
    ]);
    activity.forgetPerson("id-alice");
    expect(activity.list().map((e) => e.words[0]?.text)).toEqual(["bob"]);
  });

  it("lists a recording once, however often it is told of it", async () => {
    const activity = setup().make();
    await activity.load();
    const line = {
      id: "c1",
      at,
      kind: "recording" as const,
      outcome: "not-done" as const,
      title: "Recording not started",
      detail: "",
      offer: "start" as const,
    };
    activity.noteRecording([line]);
    activity.noteRecording([line]);
    expect(activity.list().map((e) => e.id)).toEqual(["rec:c1"]);
  });

  it("reads the kept list back after a restart, dropping entries that no longer fit, and starts empty from a bad file", async () => {
    const first = setup();
    const before = first.make();
    await before.load();
    before.noteEvent(ev("stream.started", { startedAt: at }, "s1"));
    before.noteReadings([{ id: "r1", at: at + 5, reason: "no-voices", text: "Didn't read !tts from alexplays: no voices" }]);
    await before.stop();
    const file = [...first.fs.files.entries()].find(([p]) => p.endsWith("activity.json"))!;
    const kept = JSON.parse(file[1]) as { version: 1; entries: unknown[] };
    kept.entries.push({ id: "broken", at: -1 });
    const again = setup({ [file[0]]: JSON.stringify(kept) }).make();
    await again.load();
    expect(again.list().map((e) => [e.id, e.icon, e.offer])).toEqual([
      ["ra:r1", "micoff", "read-aloud"],
      ["s1", "play", null],
    ]);
    const bad = setup({ "/data/activity.json": "{not json" }).make();
    await bad.load();
    expect(bad.list()).toEqual([]);
  });

  it("a title changed somewhere else after one from chat is listed, and so is how a deck's press went", async () => {
    const { make, tick } = setup();
    const activity = make();
    await activity.load();
    activity.noteBuiltin({ command: "title", by: "PixelWarden", value: "Nether tonight" });
    const update = {
      title: "Nether tonight",
      category: { id: "1", name: "Minecraft" },
      oldTitle: "Cosy",
      oldCategory: "Minecraft",
      titleChanged: true,
      categoryChanged: false,
    };
    activity.noteEvent(ev("twitch.channel.updated", update, "u1", at + 2000));
    expect(activity.list().map((e) => text(e))).toContain("Title changed to *Nether tonight* · by PixelWarden in chat");
    expect(activity.list().some((e) => e.id === "u1")).toBe(false);
    // Changed somewhere else later: listed.
    activity.noteEvent(ev("twitch.channel.updated", { ...update, title: "Boss fight" }, "u2", at + 120_000));
    expect(text(activity.list().find((e) => e.id === "u2") ?? null)).toBe("Title changed to *Boss fight*");

    // A clip asked for from a deck: how it went comes later.
    tick(300_000);
    activity.noteRemote({ ok: true, label: "Make a clip", text: "Clip saved.", how: "from the Loupedeck" });
    expect(text(activity.list()[0] ?? null)).toBe("Clip saved · from the Loupedeck");
    tick(1000);
    activity.noteRemote({ ok: false, label: "Make a clip", text: "You are not live.", how: "from the Loupedeck" });
    expect(text(activity.list()[0] ?? null)).toBe("*Make a clip* didn't work: You are not live.");
    expect(activity.list()[0]).toMatchObject({ group: "system", tone: "err" });
  });
});

it("a caught message deleted on trying again changes its own line, in its place", () => {
  const caught = {
    messageId: "m1",
    at: 1,
    userId: "5",
    name: "alexplays",
    filter: "links" as const,
    site: "imgur.com",
    status: "deleted" as const,
    reason: null,
    feature: null,
    timeoutSeconds: 600,
    timeoutUndone: false,
    letThrough: false,
  };
  // What Twitch did not delete is never said to be gone.
  const said = (c: ChatCaught) =>
    describeCaught(c)
      .words.map((w) => w.text)
      .join("");
  expect(said(caught)).toBe("Deleted a link from alexplays and timed them out for 10 minutes");
  expect(said({ ...caught, status: "failed", reason: "Twitch didn't answer." })).toBe("Twitch did not delete a link from alexplays: Twitch didn't answer.");

  // "Try again" worked: the same line says so, in its place, and windows hear of it.
  const activity = createActivity({ dataRoot: "/a", fs: createMemoryFileSystem(), clock: { now: () => new Date(at) }, logger: silentLogger });
  const told: string[][] = [];
  activity.subscribe((entries) => told.push(entries.map((e) => e.id)));
  activity.noteCaught({ ...caught, status: "failed", reason: "Twitch didn't answer." });
  activity.noteCaught({ ...caught, messageId: "m2", at: 2 });
  activity.noteCaught(caught);
  expect(activity.list().map((e) => [e.id, e.tone])).toEqual([
    ["caught:m2", null],
    ["caught:m1", null],
  ]);
  expect(told).toEqual([["caught:m1"], ["caught:m2"], ["caught:m1"]]);
});
