/**
 * The dashboard's Activity list (D-19, D-28, D-31, X-18): the words for events and rule runs, and the
 * list itself (newest first, bounded, kept on disk without tests, read back after a restart).
 */
import { ACTIVITY_LIMITS, type ActivityEntry, type ChatCaught, type StreamEvent, WHEEL_LANDED_SAMPLE } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { EngineActivity, RunReport } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem } from "../settings/index.js";
import { createActivity, describeEvent, describeCaught, describeRecording, describeRun } from "./index.js";

const at = Date.UTC(2026, 11, 18, 20, 43);
const viewer = (name: string) => ({ id: `id-${name}`, login: name.toLowerCase(), displayName: name });
const ev = (type: string, payload: unknown, id = `${type}-1`, timestamp = at): StreamEvent => ({ id, type, timestamp, source: "twitch", payload });
const paid = (provider: string, value: number, currency = "GBP") => ({ provider, donorName: "Ada", amount: { value, currency }, message: "" });
const text = (entry: { words: { text: string; bold: boolean }[] } | null): string | null =>
  entry ? entry.words.map((w) => (w.bold ? `*${w.text}*` : w.text)).join("") : null;

describe("Activity's words (D-19)", () => {
  it("words each event as the mock-up does, in its tab, and leaves out what Activity doesn't list", () => {
    const cases: [StreamEvent, string | null, string?][] = [
      [ev("twitch.follow", { user: viewer("mossy_owl") }), "*mossy_owl* followed", "alerts"],
      [ev("twitch.gift.batch", { user: viewer("alexplays"), tier: 1, count: 5, cumulativeTotal: null }), "*alexplays* gifted 5 Tier 1 subs", "alerts"],
      [ev("twitch.sub", { user: viewer("Rookwood"), tier: 1, isGift: true }), null],
      [ev("twitch.sub", { user: viewer("Rookwood"), tier: 2, isGift: false }), "*Rookwood* subscribed at Tier 2", "alerts"],
      [ev("twitch.cheer", { user: viewer("tin_can_tom"), bits: 500, message: "well played" }), '*tin_can_tom* cheered 500 bits · "well played"', "alerts"],
      [ev("twitch.raid", { user: viewer("BlockByBlockBea"), viewers: 42 }), "*BlockByBlockBea* raided with 42 viewers", "alerts"],
      [
        ev("donation.received", { provider: "kofi", donorName: "DeeDeeBricks", amount: { value: 5, currency: "GBP" }, message: "for the nether fund" }),
        '*DeeDeeBricks* donated £5.00 on Ko-fi · "for the nether fund"',
        "alerts",
      ],
      [ev("donation.received", { ...paid("tiltify", 10, "USD"), charity: "SpecialEffect" }), "*Ada* gave US$10.00 to SpecialEffect through Tiltify", "alerts"],
      [ev("donation.membership", { ...paid("kofi", 4), tier: "Gold", first: true }), "*Ada* became a Gold member on Ko-fi · £4.00", "alerts"],
      [ev("donation.membership", { ...paid("kofi", 4), tier: "", first: true }), "*Ada* became a member on Ko-fi · £4.00", "alerts"],
      [ev("donation.membership", { ...paid("kofi", 4), tier: "Iron Tier", first: false }), "*Ada* renewed their Iron membership on Ko-fi · £4.00", "alerts"],
      [ev("donation.shop_order", { ...paid("kofi", 12), items: 2 }), "*Ada* bought 2 things from your Ko-fi shop · £12.00", "alerts"],
      [ev("donation.commission", { ...paid("kofi", 30), donorName: " " }), "*Someone* commissioned you on Ko-fi · £30.00", "alerts"],
      // Decision record 65: a gift to chat, and what supporters do that plays no alert.
      [
        ev("donation.chat_gift", { ...paid("fourthwall", 25), count: 5, item: "Hoodie" }),
        "*Ada* gave 5 gifts to chat on Fourthwall (Hoodie) · £25.00",
        "alerts",
      ],
      [
        ev("supporter.membership_changed", { provider: "patreon", donorName: "Rook", tier: "Gold", amount: { value: 10, currency: "GBP" }, change: "up" }),
        "*Rook* moved up to Gold on Patreon · £10.00",
        "other",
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
        ev("twitch.ban", { user: viewer("buy_f0llowers"), moderator: viewer("PixelWarden"), reason: "", permanent: false, durationSeconds: 600 }),
        "*buy_f0llowers* was timed out for 10 minutes by *PixelWarden*",
        "mod",
      ],
      [ev("chat.message.deleted", { messageId: "m", user: viewer("buy_f0llowers") }), "A message from *buy_f0llowers* was deleted", "mod"],
      [ev("stream.started", { startedAt: at }), "Stream started", "system"],
      [ev("alerts.catch_up", { kinds: [{ kind: "followers", count: 3 }], names: [], more: 0, events: 3 }), "*Catch-up* · 3 follows", "alerts"],
      [ev("wheel.landed", { ...WHEEL_LANDED_SAMPLE, user: viewer("tin_can_tom") }), "*tin_can_tom* spun Forfeits: *No armour*", "other"],
      [ev("wheel.landed", { ...WHEEL_LANDED_SAMPLE, user: viewer("Bones"), via: "you" }), "You spun Forfeits: *No armour*", "other"],
      [
        ev("wheel.landed", { ...WHEEL_LANDED_SAMPLE, user: null, via: "rule", shown: false, why: "the Main layout doesn't have the wheel" }),
        "A rule spun Forfeits: *No armour* · Viewers didn't see it: the Main layout doesn't have the wheel",
        "other",
      ],
      // Decision record 60's big wins.
      [
        ev("points.slots_jackpot", { user: viewer("Kettle_Kat"), won: 1000, bet: 50, currency: "Coins" }),
        "*Kettle_Kat* hit the slots jackpot: *1,000 Coins* on a bet of 50",
        "alerts",
      ],
      [
        ev("points.big_heist", { user: viewer("alexplays"), won: 6400, currency: "Gems", crew: 3, winners: "alexplays, mossy_owl and Rookwood" }),
        "*alexplays*'s heist took home *6,400 Gems* · 3 got away",
        "alerts",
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

describe("Activity and rule runs", () => {
  it("says when an event was only listed (decision record 51)", async () => {
    const activity = setup().make();
    await activity.load();
    const order = ev("donation.shop_order", { ...paid("kofi", 12), items: 1, message: "ta" });
    activity.noteEvent(order, { test: false, quiet: "alerts" });
    activity.noteEvent({ ...order, id: "2", timestamp: at + 1 }, { test: false });
    const said = '*Ada* bought something from your Ko-fi shop · £12.00 · "ta"';
    expect(activity.list().map(text)).toEqual([said, `${said} · Listed only`]);
    expect(activity.list()[0]).toMatchObject({ icon: "package", tone: "don" });
    // Its alert is still to come.
    activity.noteEvent({ ...order, id: "3", timestamp: at + 2 }, { test: false, quiet: "later" });
    expect(text(activity.list()[0]!)).toBe(said);
  });

  it("says when a rule that kept setting itself off is switched off, and lists of a replay only a step that failed", async () => {
    const activity = setup().make();
    await activity.load();
    const rule = { id: "r1", name: "Scene swap", kind: "custom" as const };
    const base = { at, rule, eventId: "e1", eventType: "obs.scene.changed", test: false };
    activity.noteRun({ ...base, type: "switched-off", reason: "ran 20 times in 10 seconds, so it is off for a minute.", until: at + 60_000 });
    expect(text(activity.list()[0] ?? null)).toBe("*Scene swap* ran 20 times in 10 seconds, so it is off for a minute.");
    expect(activity.list()[0]).toMatchObject({ group: "system", tone: "warn", test: false });

    const follow = ev("twitch.follow", { user: viewer("a") }, "old-one");
    const replay = { ...base, runId: "run-r", test: true, replay: true as const };
    activity.noteRun({ ...replay, type: "fired", event: follow });
    expect(activity.list()).toHaveLength(1);
    const run = { runId: "run-r", rule, eventId: "e1", test: true, actionsRun: 1, startedAt: at, endedAt: at + 10, steps: [] };
    const report: RunReport = { ...run, status: "completed", failures: [] };
    activity.noteRun({ ...replay, type: "finished", report });
    expect(activity.list()).toHaveLength(1);
    const failures = [{ path: "actions", action: "obs.switch-scene", reason: "OBS is closed." }];
    activity.noteRun({ ...replay, type: "finished", report: { ...report, status: "completed-with-failures", failures } });
    expect(activity.list()).toHaveLength(2);
    expect(text(activity.list()[0]!)).toBe('*Scene swap*: "obs.switch-scene" didn\'t run: OBS is closed');
    // What didn't work is real, though the run was a replay.
    expect(activity.list()[0]).toMatchObject({ group: "system", tone: "err", test: false });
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

  it("a raid of spam has a share of its own: 600 caught messages and what Twitch says of them leave the evening's follows", async () => {
    const { make } = setup();
    const activity = make();
    await activity.load();
    for (let i = 0; i < 30; i++) activity.noteEvent(ev("twitch.follow", { user: viewer(`f${i}`) }, `f${i}`, at + i));
    activity.noteEvent(ev("stream.started", { startedAt: at }, "s1", at));
    const caught: ChatCaught = {
      messageId: "",
      at: 0,
      userId: "u",
      name: "spammer",
      filter: "links",
      site: "imgur.com",
      status: "deleted",
      reason: null,
      feature: null,
      timeoutSeconds: 0,
      timeoutUndone: false,
      letThrough: false,
    };
    for (let i = 0; i < 600; i++) {
      activity.noteCaught({ ...caught, messageId: `c${i}`, at: at + 1000 + i });
      activity.noteEvent(ev("chat.message.deleted", { messageId: `c${i}`, user: viewer("spammer") }, `d${i}`, at + 1000 + i));
    }
    activity.noteFlood();
    const list = activity.list();
    expect(list.filter((e) => e.group === "alerts")).toHaveLength(30);
    expect(list.some((e) => e.id === "s1")).toBe(true);
    expect(list.filter((e) => e.id.startsWith("caught:"))).toHaveLength(ACTIVITY_LIMITS.maxCaught);
    expect(list.filter((e) => e.group === "mod")).toHaveLength(ACTIVITY_LIMITS.maxCaught + ACTIVITY_LIMITS.maxMod);
  });

  it("says once that a flood was too much to delete one by one, and offers shield mode", async () => {
    const activity = setup().make();
    await activity.load();
    activity.noteFlood();
    expect(activity.list()).toMatchObject([{ group: "mod", tone: "warn", offer: "shield-mode" }]);
  });

  it("lists a redemption that didn't spin the wheel with the viewer in bold, and forgets it with them", async () => {
    const activity = setup().make();
    await activity.load();
    const person = { id: "id-alice", login: "alice", name: "alice" };
    activity.noteWheel({
      who: "alice",
      text: `'s "Spin the wheel" didn't spin Forfeits. It is switched off. Their 2,000 points were given back.`,
      ok: true,
      test: false,
      person,
    });
    activity.noteWheel({ who: "bob", text: `'s "Spin the wheel" didn't spin Forfeits. It is switched off. Refund it on Twitch.`, ok: false, test: true });
    expect(activity.list().map((e) => [text(e), e.tone, e.test])).toEqual([
      [`*bob*'s "Spin the wheel" didn't spin Forfeits. It is switched off. Refund it on Twitch.`, "warn", true],
      [`*alice*'s "Spin the wheel" didn't spin Forfeits. It is switched off. Their 2,000 points were given back.`, null, false],
    ]);
    activity.forgetPerson("id-alice");
    expect(activity.list().map((e) => e.words[0]?.text)).toEqual(["bob"]);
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

  it("adds each skipped reading and recording line once, and a title changed from chat is listed once, with who did it", async () => {
    const { make, tick } = setup();
    const activity = make();
    await activity.load();
    const reading = { id: "r1", at, reason: "too-many" as const, text: "Didn't read !tts from alexplays: too many waiting" };
    activity.noteReadings([reading]);
    activity.noteReadings([{ ...reading, id: "r2", at: at + 1 }, reading]);
    const line = {
      id: "c1",
      at,
      kind: "recording" as const,
      outcome: "not-done" as const,
      title: "Recording not started",
      detail: 'you chose Not now for "Going live"',
      offer: "start" as const,
    };
    activity.noteRecording([line]);
    activity.noteRecording([line]);
    expect(activity.list().filter((e) => e.id.startsWith("ra:") || e.id.startsWith("rec:"))).toHaveLength(3);
    expect(activity.list().find((e) => e.id === "rec:c1")).toMatchObject({
      offer: "start-recording",
      words: [{ text: 'Recording not started · you chose Not now for "Going live"', bold: false }],
    });
    // D-31's wording: a recording that started is bold; one that failed says why and offers OBS settings.
    expect(describeRecording({ ...line, outcome: "done", title: "Recording started", detail: 'you allowed "Going live"', offer: null })).toMatchObject({
      tone: "rec",
      offer: null,
      words: [
        { text: "Recording started", bold: true },
        { text: ' · you allowed "Going live"', bold: false },
      ],
    });
    expect(
      describeRecording({ ...line, outcome: "failed", title: "Recording didn't start", detail: "OBS says the folder can't be written to", offer: null }),
    ).toMatchObject({
      tone: "err",
      offer: "obs-settings",
      words: [{ text: "Recording didn't start: OBS says the folder can't be written to", bold: false }],
    });

    tick(1000);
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

it("lists what a chat filter did, never what the message said (D-40)", () => {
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
  const said = (l: ReturnType<typeof describeCaught>) => l.words.map((w) => w.text).join("");
  expect(said(describeCaught(caught))).toBe("Deleted a link from alexplays and timed them out for 10 minutes");
  expect(said(describeCaught({ ...caught, filter: "capitals", timeoutSeconds: 60 }))).toBe(
    "Deleted a message in capitals from alexplays and timed them out for 1 minute",
  );
  expect(describeCaught({ ...caught, status: "failed", timeoutSeconds: 0, reason: "Twitch didn't answer." })).toMatchObject({ group: "mod", tone: "warn" });
  expect(said(describeCaught({ ...caught, status: "failed", reason: "Twitch didn't answer." }))).toBe(
    "Twitch did not delete a link from alexplays: Twitch didn't answer.",
  );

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
