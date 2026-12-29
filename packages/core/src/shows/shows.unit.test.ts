/** The running order end to end with fakes (shows.harness.ts): starting, moving, trouble, panic, the stream going off, and rules. */
import type { Show } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { RuleInput } from "../engine/index.js";
import { createMemoryFileSystem } from "../settings/index.js";
import { showNowArea, showsArea } from "./areas.js";
import { act, FRIDAY, MIN, P, part, say, scene, setup, thing } from "./shows.harness.js";

const count = (did: string[], what: string): number => did.filter((d) => d === what).length;
const has = (text: string): unknown => expect.stringContaining(text);
const rule = (name: string, actions: unknown, more: object = {}): RuleInput =>
  ({ name, kind: "custom", triggers: [{ event: "manual.fired" }], conditions: [], actions, ...more }) as unknown as RuleInput;
const steps = (...all: unknown[]) => ({ type: "sequence", stopOnError: false, steps: all });

describe("starting the show", () => {
  it("runs the check, and starts when all is well: the first part's things, one after another, and a line in Activity", async () => {
    const { shows, time, check, running, sceneNow, did, notes, now } = await setup();
    expect(shows.startShow("hotkey")).toEqual({ ok: true, done: 'Starting "Friday"' });
    expect(now().starting).toBe(true);
    expect(shows.startShow("hotkey")).toMatchObject({ ok: false, reason: "The show is starting already." });
    await time.settle();
    expect(check.runs).toBe(1);
    expect(running()).toMatchObject({ show: FRIDAY.id, part: P.soon, busy: false, been: [], problems: [] });
    expect(sceneNow()).toBe("Starting Soon");
    expect(did).toEqual(["chat.send:We start soon"]);
    expect(notes).toEqual(['The show "Friday" started with a hotkey.']);
    expect(shows.startShow("deck")).toEqual({ ok: false, reason: '"Friday" is running already.' });
  });

  it("asks when the check finds something, opens a window for it, and a press meanwhile changes nothing", async () => {
    const { shows, time, now, running, windows, ask, check } = await setup({ ready: false, windowOpen: false });
    shows.startShow("deck");
    await time.settle();
    expect(now()).toMatchObject({ starting: false, asking: { kind: "not-ready", show: FRIDAY.id } });
    expect(windows.opened).toBe(1);
    const question = now().asking;
    for (const press of [() => shows.startShow("deck"), () => shows.endShow("deck"), () => shows.next("deck")]) expect(press()).toMatchObject({ ok: false });
    expect(now().asking).toEqual(question);
    expect(shows.startShow("rule")).toEqual({ ok: false, reason: "ShowSteward is asking you something. Answer that first, in its window." });
    await ask("no");
    expect(now()).toMatchObject({ asking: null, running: null });
    expect(check.startedAnyway).toEqual([]);

    shows.startShow("deck");
    await time.settle();
    const id = now().asking!.id;
    await ask("yes");
    // The check is told, and does not ask about a scene left out on purpose every time.
    expect(check.startedAnyway).toEqual([FRIDAY.id]);
    expect(running()).toMatchObject({ part: P.soon });
    // Answered already, in another window.
    expect(await shows.answer(id, "no")).toMatchObject({ ok: true });
    expect(running()).not.toBeNull();
  });

  it("asks when the check never answers, and drops the question when its show is deleted", async () => {
    const { shows, time, check, now } = await setup();
    check.hangs = true;
    shows.startShow("dashboard");
    await time.advance(30_000);
    expect(now().asking).toMatchObject({ kind: "not-ready" });
    expect(shows.remove(FRIDAY.id)).toMatchObject({ ok: true });
    await time.settle();
    expect(now()).toMatchObject({ asking: null, shows: [], picked: null });
    expect(shows.startShow("dashboard")).toMatchObject({ ok: false, reason: has("no running order yet") });
  });
});

describe("going live and ending the stream", () => {
  const LIVE: Show = { ...FRIDAY, goLive: true, endStream: true };

  it("asks, switches to the first part's scene, starts the stream, and then the show", async () => {
    const { shows, time, now, fake, sceneNow, running, ask } = await setup({ show: LIVE });
    shows.startShow("rule");
    await time.settle();
    expect(now().asking).toMatchObject({ kind: "go-live", scene: "Starting Soon", title: null, category: null });
    expect(fake.requests).not.toContain("StartStream");
    expect(sceneNow()).toBe("Live Scene");
    expect(await ask("yes")).toMatchObject({ ok: true });
    expect(fake.stream.outputActive).toBe(true);
    expect(fake.requests.indexOf("SetCurrentProgramScene")).toBeLessThan(fake.requests.indexOf("StartStream"));
    expect(fake.requests.filter((r) => r === "StartStream")).toHaveLength(1);
    expect(sceneNow()).toBe("Starting Soon");
    expect(running()).toMatchObject({ part: P.soon });
  });

  it("asks nothing when the stream is on already, starts only the show when told so, and neither in test mode", async () => {
    const on = await setup({ show: LIVE });
    on.fake.setStreaming(true);
    await on.time.settle();
    await on.started();
    const only = await setup({ show: LIVE });
    only.shows.startShow("dashboard");
    await only.time.settle();
    await only.ask("show-only");
    expect(only.running()).not.toBeNull();
    expect(only.fake.requests).not.toContain("StartStream");
    const test = await setup({ show: LIVE, testMode: true });
    await test.started();
    expect(test.fake.requests).not.toContain("StartStream");
  });

  it.each([
    ["stops", "OBS tried to go live and stopped again. Check its stream settings, then try again."],
    ["nothing", "OBS didn't go live within 20 seconds. Look at OBS: it may be asking you something."],
  ] as const)("asks again and says why when OBS %s", async (onRequest, why) => {
    const { shows, time, now, fake, running, ask } = await setup({ show: LIVE });
    fake.stream.onRequest = onRequest;
    shows.startShow("dashboard");
    await time.settle();
    expect(now().goingLive).toBe(false);
    void ask("yes");
    if (onRequest === "nothing") expect(now()).toMatchObject({ starting: true, goingLive: true });
    await time.advance(21_000);
    expect(now()).toMatchObject({ starting: false, goingLive: false, running: null, asking: { kind: "go-live", problem: why } });
    // It goes live by the streamer's own hand: nothing left to ask.
    fake.setStreaming(true);
    await time.settle();
    expect(now().asking).toBeNull();
    expect(running()).not.toBeNull();
  });

  it("says OBS is closed instead of starting", async () => {
    const { shows, time, now, fake, ask } = await setup({ show: LIVE });
    shows.startShow("dashboard");
    await time.settle();
    fake.quit();
    await time.settle();
    expect(await ask("yes")).toEqual({ ok: false, reason: "OBS isn't connected. Open OBS, then try again." });
    expect(now()).toMatchObject({ running: null, asking: { kind: "go-live", problem: has("isn't connected") } });
  });

  it("doesn't offer to end a stream that comes from another PC", async () => {
    const { shows, now, started } = await setup({ show: { ...LIVE, parts: LIVE.parts.slice(0, 1) } });
    shows.stream.obsReading(false);
    shows.stream.twitch(true);
    await started();
    expect(shows.endShow("dashboard")).toEqual({ ok: true, done: "The show has ended" });
    expect(now()).toMatchObject({ asking: null, running: null });
  });

  it("ends the stream with the show only after asking, and neither when OBS doesn't stop", async () => {
    const { shows, time, now, fake, running, notes, started, ask } = await setup({ show: LIVE });
    fake.setStreaming(true);
    await time.settle();
    await started();
    await time.advance(1_000);
    shows.endShow("hotkey");
    expect(now().asking).toMatchObject({ kind: "end-stream", viewers: 128 });
    expect(fake.stream.outputActive).toBe(true);
    fake.stream.onRequest = "nothing";
    void ask("yes");
    await time.advance(21_000);
    expect(running()).not.toBeNull();
    expect(now().asking).toMatchObject({ kind: "end-stream", problem: has("OBS is still streaming") });
    fake.stream.onRequest = "works";
    await ask("yes");
    expect(fake.stream.outputActive).toBe(false);
    expect(running()).toBeNull();
    expect(notes.at(-1)).toBe('The show "Friday" ended, and the stream with it.');
  });

  it("ends the show when the stream stops by itself while the question about it is open", async () => {
    const parts = LIVE.parts.map((p) => ({ ...p, minutes: 1, movesOn: true }));
    const { shows, time, now, fake, running, notes, started, ask, did } = await setup({ show: { ...LIVE, parts } });
    fake.setStreaming(true);
    await time.settle();
    await started();
    shows.endShow("dashboard");
    fake.stream.onRequest = "nothing";
    void ask("yes");
    await time.advance(5 * MIN);
    expect(now().asking).toMatchObject({ kind: "end-stream" });
    fake.setStreaming(false);
    await time.advance(5 * MIN);
    expect([now().asking, running()]).toEqual([null, null]);
    expect(did).toEqual(["chat.send:We start soon"]);
    expect(notes.at(-1)).toBe('The show "Friday" ended, and the stream with it.');
  });

  it("says while the answer to go live is being carried out, and only then", async () => {
    const { shows, time, now, fake, ask } = await setup({ show: LIVE });
    fake.stream.onRequest = "nothing";
    shows.startShow("dashboard");
    expect(now()).toMatchObject({ starting: true, goingLive: false });
    await time.settle();
    void ask("yes");
    await time.advance(1_000);
    expect(now()).toMatchObject({ starting: true, goingLive: true, asking: null });
    await time.advance(21_000);
    expect(now()).toMatchObject({ starting: false, goingLive: false, asking: { kind: "go-live" } });
    fake.stream.onRequest = "works";
    await ask("yes");
    expect(now()).toMatchObject({ starting: false, goingLive: false, running: { part: P.soon } });
  });
});

describe("moving through the show", () => {
  it("takes two quick presses of Start or end the show, on a key or a deck, as one", async () => {
    const { shows, time, started, running, sceneNow, did } = await setup();
    await started();
    expect(shows.endShow("deck")).toMatchObject({ ok: false, reason: has("only just started or ended") });
    shows.goTo("dashboard", P.soon, P.end);
    await time.advance(5_000);
    expect(shows.endShow("hotkey")).toMatchObject({ ok: true, done: "The show has ended" });
    await time.advance(150);
    for (const from of ["hotkey", "deck", "rule"] as const) expect(shows.startShow(from)).toMatchObject({ ok: false });
    await time.advance(150);
    expect(running()).toBeNull();
    expect(sceneNow()).toBe("BRB");
    expect(count(did, "chat.send:We start soon")).toBe(1);
    expect(shows.startShow("dashboard")).toMatchObject({ ok: true });
  });

  it("lets nothing of a part that was left land on top of a later one, or of the next show", async () => {
    const parts = [1, 2, 3].map((n) => part(n, `Part ${n}`, [thing(n, act("sound.play", { text: `${n}` }))]));
    const { shows, time, trouble, did, started } = await setup({ show: { ...FRIDAY, parts } });
    trouble.set("sound.play:1", 2_000);
    await started();
    shows.next("dashboard");
    await time.advance(500);
    shows.next("dashboard");
    await time.advance(5_000);
    expect(did).toEqual(["sound.play:1", "sound.play:1 landed", "sound.play:3"]);

    trouble.set("sound.play:3", 2_000);
    shows.goTo("dashboard", P.game, P.soon);
    shows.goTo("dashboard", P.soon, P.game);
    await time.advance(100);
    shows.next("dashboard");
    trouble.clear();
    await started();
    await time.advance(5_000);
    expect(did.slice(3)).toEqual(["sound.play:3", "sound.play:3 landed", "sound.play:1"]);
  });

  it("waits no longer than five seconds for something that never ends, and only once", async () => {
    const parts = [1, 2, 3].map((n) => part(n, `Part ${n}`, [thing(n, act("sound.play", { text: `${n}` }))]));
    const { shows, time, trouble, did, started } = await setup({ show: { ...FRIDAY, parts } });
    trouble.set("sound.play:1", 60 * MIN);
    await started();
    shows.next("dashboard");
    await time.advance(5_100);
    expect(did).toEqual(["sound.play:1", "sound.play:2"]);
    shows.next("dashboard");
    await time.settle();
    expect(did).toEqual(["sound.play:1", "sound.play:2", "sound.play:3"]);
  });

  it("says when it moves on by itself, and gives a minute whenever a part comes to be due", async () => {
    const parts = FRIDAY.parts.slice(0, 2).map((p) => ({ ...p, minutes: 10, movesOn: true }));
    const { shows, settings, time, started, running, now, ask, setPanic } = await setup({ show: { ...FRIDAY, parts } });
    await started();
    const due = running()!.startedAt + 10 * MIN;
    expect(running()).toMatchObject({ movesAt: due });
    shows.stay(true);
    expect(running()).toMatchObject({ movesAt: null });
    shows.stay(false);
    expect(running()).toMatchObject({ movesAt: due });
    await setPanic(true);
    expect(running()).toMatchObject({ movesAt: null });
    await time.advance(12 * MIN);
    await setPanic(false);
    expect(running()).toMatchObject({ part: P.soon, movesAt: due + 3 * MIN });
    shows.endShow("dashboard");
    expect(running()).toMatchObject({ movesAt: null });
    await time.advance(5 * MIN);
    await ask("no");
    expect(running()).toMatchObject({ part: P.soon, movesAt: due + 8 * MIN });
    await time.advance(61_000);

    // The last part is long over, and another is added after it.
    expect(running()).toMatchObject({ part: P.chat, movesAt: null });
    await time.advance(30 * MIN);
    const { show, rev } = now().shows[0]!;
    expect(
      shows.save(rev, {
        ...show,
        parts: [
          ...show.parts,
          part(
            5,
            "New",
            [say("new")].map((a) => thing(9, a)),
          ),
        ],
      }),
    ).toMatchObject({ ok: true });
    await time.advance(59_000);
    expect(running()).toMatchObject({ part: P.chat });
    await time.advance(2_000);
    expect(running()).toMatchObject({ part: "pt-000005" });
    // A length typed for the part that is on, half-way through the number.
    await settings.set(showsArea, { shows: [{ ...FRIDAY, parts: [part(5, "New", [], { minutes: 1, movesOn: true }), FRIDAY.parts[3]!] }], picked: FRIDAY.id });
    await time.advance(50_000);
    expect(running()).toMatchObject({ part: "pt-000005" });
  });

  it("goes on, back and to any part; a second press for the same part does nothing; what can't be taken back is done once", async () => {
    const { shows, time, started, running, sceneNow, did, notes } = await setup();
    await started();
    expect(shows.next("dashboard", P.soon)).toEqual({ ok: true, done: "On to Chat" });
    expect(shows.next("dashboard", P.soon)).toEqual({ ok: true, done: "The show has moved already" });
    await time.settle();
    expect(running()).toMatchObject({ part: P.chat, been: [P.soon] });
    expect(did).toEqual(["chat.send:We start soon", "chat.send:Hello"]);
    expect(shows.goTo("studio", P.chat, P.game)).toMatchObject({ ok: true });
    await time.settle();
    expect(sceneNow()).toBe("Gameplay");
    await time.advance(1_500);
    expect(shows.back("deck")).toMatchObject({ ok: true, done: "Back to Chat" });
    await time.settle();
    expect(sceneNow()).toBe("Live Scene");
    expect(running()).toMatchObject({ part: P.chat, been: [P.soon, P.game] });
    expect(did).toEqual(["chat.send:We start soon", "chat.send:Hello", "twitch.marker"]);
    expect(notes).toEqual([
      'The show "Friday" started.',
      "The show moved on to Chat.",
      "The show went to Gameplay.",
      "The show went back to Chat from a deck.",
    ]);
    // A key that bounces, or is pressed twice.
    expect(shows.next("deck")).toMatchObject({ ok: false, reason: has("only just moved") });
    await time.advance(1_500);
    expect(shows.next("deck")).toMatchObject({ ok: true });

    // Past the last part is the end. A new show does everything again.
    shows.goTo("dashboard", P.game, P.end);
    await time.settle();
    expect(shows.next("dashboard")).toEqual({ ok: true, done: "The show has ended" });
    await started();
    expect(count(did, "chat.send:We start soon")).toBe(2);
  });

  it("drops what is left of a part when the show moves on while it is busy", async () => {
    const one = part(1, "One", [thing(1, act("sound.play", { text: "long" })), thing(2, say("never")), thing(3, scene("BRB"))]);
    const { shows, time, trouble, running, did, sceneNow, started } = await setup({ show: { ...FRIDAY, parts: [one, FRIDAY.parts[2]!] } });
    trouble.set("sound.play:long", "wait");
    await started();
    expect(running()).toMatchObject({ busy: true });
    expect(shows.next("dashboard")).toMatchObject({ ok: true });
    await time.settle();
    expect(running()).toMatchObject({ part: P.game, busy: false, problems: [] });
    expect(sceneNow()).toBe("Gameplay");
    expect(did).toEqual(["sound.play:long", "twitch.marker"]);
    // What never began may still be said when the show comes back to it.
    trouble.clear();
    shows.back("dashboard");
    await time.settle();
    expect(did).toContain("chat.send:never");
  });

  it("moves on by itself when the time is up, unless told to stay; without that a part only runs over", async () => {
    const parts = FRIDAY.parts.map((p) => (p.id === P.chat ? { ...p, movesOn: true } : p.id === P.game ? { ...p, minutes: 5 } : p));
    const { shows, time, started, running, notes } = await setup({ show: { ...FRIDAY, parts } });
    await started();
    shows.next("dashboard");
    await time.advance(9 * MIN);
    expect(shows.stay(true)).toMatchObject({ ok: true });
    expect(shows.stay(true)).toMatchObject({ ok: true });
    await time.advance(5 * MIN);
    expect(running()).toMatchObject({ part: P.chat, staying: true });
    expect(shows.remote()).toMatchObject({
      name: "Friday",
      part: "Chat",
      number: 2,
      parts: 4,
      movesOn: false,
      partEndsAt: running()!.partStartedAt + 10 * MIN,
    });
    // Moving on by itself again: not at once, although the time is long up.
    shows.stay(false);
    await time.advance(59_000);
    expect(running()).toMatchObject({ part: P.chat });
    await time.advance(2_000);
    expect(running()).toMatchObject({ part: P.game });
    expect(notes.at(-1)).toBe("The show moved on to Gameplay by itself.");
    await time.advance(30 * MIN);
    expect(running()).toMatchObject({ part: P.game });
  });

  it("never ends by itself: the last part waits for End show, and a question leaves a minute to say Stay here", async () => {
    const parts = FRIDAY.parts.map((p) => ({ ...p, minutes: 5, movesOn: true }));
    const { shows, time, started, running, now, ask } = await setup({ show: { ...FRIDAY, parts } });
    await started();
    shows.endShow("dashboard");
    await time.advance(8 * MIN);
    expect(running()).toMatchObject({ part: P.soon, movesAt: null });
    await ask("no");
    expect(running()!.movesAt! - time.clock.now().getTime()).toBe(MIN);
    await time.advance(59_000);
    expect(running()).toMatchObject({ part: P.soon });
    await time.advance(2_000);
    expect(running()).toMatchObject({ part: P.chat });
    await time.advance(60 * MIN);
    expect(running()).toMatchObject({ part: FRIDAY.parts.at(-1)!.id });
    expect(now().asking).toBeNull();
    expect(shows.remote()).toMatchObject({ number: 4, movesOn: false });
  });

  it("asks before it ends early, and goes on when told to keep going", async () => {
    const { shows, time, started, now, running, ask, notes } = await setup();
    await started();
    await time.advance(1_000);
    expect(shows.endShow("hotkey")).toMatchObject({ ok: true, done: has("asks you first") });
    expect(now().asking).toMatchObject({ kind: "end-early", part: "Starting soon", partsLeft: 3 });
    expect(shows.next("dashboard")).toMatchObject({ ok: false });
    await ask("no");
    expect(running()).not.toBeNull();
    shows.endShow("hotkey");
    await ask("yes");
    expect(running()).toBeNull();
    expect(notes.at(-1)).toBe('The show "Friday" ended.');
    expect(shows.endShow("hotkey")).toEqual({ ok: false, reason: "No show is running." });
  });
});

describe("things that don't work", () => {
  it("become problems in words, never stop the rest, and one can be tried again by itself", async () => {
    const gone = part(1, "One", [thing(1, scene("Later")), thing(2, say("We start soon"))]);
    const { shows, time, trouble, running, did, started, sceneNow, fake } = await setup({ show: { ...FRIDAY, parts: [gone, ...FRIDAY.parts.slice(1)] } });
    const needs = Object.assign(new Error("Twitch needs your permission."), { cause: { code: "missing-permission", feature: "chat-send" } });
    trouble.set("chat.send:Hello", needs);
    await started();
    expect(did).toEqual(["chat.send:We start soon"]);
    expect(running()!.problems).toEqual([
      {
        thing: "th-000001",
        title: "The scene didn't change.",
        why: expect.stringMatching(/no scene called "Later".* in this part\.$/) as unknown,
        fix: "try-again",
        feature: null,
      },
    ]);
    fake.addScene("Later");
    await time.settle();
    expect(shows.retry("th-000001")).toEqual({ ok: true, done: "Trying again" });
    expect(shows.retry("th-000001")).toMatchObject({ ok: true });
    await time.settle();
    expect(running()).toMatchObject({ problems: [], busy: false });
    expect(sceneNow()).toBe("Later");
    expect(did).toEqual(["chat.send:We start soon"]);

    shows.next("dashboard");
    await time.settle();
    expect(running()!.problems).toMatchObject([{ thing: "th-000004", title: "The chat message wasn't sent.", fix: "allow", feature: "chat-send" }]);
    // It was certainly not sent, so coming back sends it.
    trouble.clear();
    shows.next("dashboard");
    await time.settle();
    shows.back("dashboard");
    await time.settle();
    expect(count(did, "chat.send:Hello")).toBe(2);
  });

  it("never sends again by itself what may have been sent, but lets the streamer", async () => {
    const { shows, time, trouble, did, started, running } = await setup();
    trouble.set("chat.send:Hello", Object.assign(new Error("Twitch gave no answer."), { unsure: true }));
    await started();
    shows.next("dashboard");
    await time.settle();
    trouble.clear();
    shows.next("dashboard");
    await time.settle();
    shows.back("dashboard");
    await time.settle();
    expect(count(did, "chat.send:Hello")).toBe(1);

    const other = await setup();
    other.trouble.set("chat.send:We start soon", Object.assign(new Error("Twitch gave no answer."), { unsure: true }));
    await other.started();
    other.trouble.clear();
    other.shows.retry("th-000002");
    await other.time.settle();
    expect(other.did).toHaveLength(2);
    expect(other.running()!.problems).toEqual([]);
    expect(running()).not.toBeNull();
  });

  it("says why a rule didn't run or failed, and Back does it again once that is put right", async () => {
    const { store, settings, time, shows, trouble, running, did, started } = await setup();
    const off = await store.add(rule("Greet", say("hi"), { enabled: false }));
    const refused = await store.add(rule("Wave", say("wave")));
    const later = await store.add(rule("Later", steps({ type: "wait", ms: 2_000 }, say("later"))));
    const run = (n: number, id: string, more = {}) => thing(n, act("rule.run", { rule: id, ...more }));
    const parts = [part(1, "One", [run(1, off.id), run(2, refused.id), run(3, later.id, { wait: false })]), FRIDAY.parts[3]!];
    await settings.set(showsArea, { shows: [{ ...FRIDAY, parts }], picked: FRIDAY.id });
    trouble.set("chat.send:wave", new Error("Twitch refused it in this rule."));
    trouble.set("chat.send:later", Object.assign(new Error("Twitch needs your permission."), { code: "missing-permission", feature: "chat-send" }));
    await started();
    expect(running()).toMatchObject({ busy: false });
    const [first, second] = running()!.problems;
    expect(first).toMatchObject({ title: "The rule didn't run.", why: '"Greet": Turned off.', fix: "try-again" });
    expect(second).toMatchObject({ title: "The chat message wasn't sent.", why: 'In "Wave": Twitch refused it in this rule.', fix: "try-again" });
    await time.advance(2_000);
    expect(running()!.problems[2]).toMatchObject({ thing: "th-000003", why: 'In "Later": Twitch needs your permission.', fix: "allow", feature: "chat-send" });

    await store.update(off.id, { enabled: true });
    trouble.clear();
    did.length = 0;
    shows.next("dashboard");
    await time.settle();
    shows.back("dashboard");
    await time.advance(3_000);
    expect(did).toEqual(["chat.send:hi", "chat.send:wave", "chat.send:later"]);
    expect(running()!.problems).toEqual([]);
    // Now they have been done, so they are not again.
    shows.next("dashboard");
    await time.settle();
    shows.back("dashboard");
    await time.advance(3_000);
    expect(did).toHaveLength(3);
  });

  it("never sends a rule's message twice by itself because something else in the rule failed, but lets the streamer", async () => {
    const { store, settings, time, shows, trouble, running, did, started } = await setup();
    const both = await store.add(rule("Both", steps(say("out"), act("twitch.marker"))));
    const parts = [part(1, "One", [thing(1, act("rule.run", { rule: both.id }))]), FRIDAY.parts[3]!];
    await settings.set(showsArea, { shows: [{ ...FRIDAY, parts }], picked: FRIDAY.id });
    trouble.set("twitch.marker", new Error("You are not live."));
    await started();
    expect(running()!.problems).toMatchObject([{ why: 'In "Both": You are not live.' }]);
    shows.next("dashboard");
    await time.settle();
    shows.back("dashboard");
    await time.settle();
    expect(count(did, "chat.send:out")).toBe(1);

    const other = await setup();
    const again = await other.store.add(rule("Both", steps(say("out"), act("twitch.marker"))));
    await other.settings.set(showsArea, {
      shows: [{ ...FRIDAY, parts: [part(1, "One", [thing(1, act("rule.run", { rule: again.id }))])] }],
      picked: FRIDAY.id,
    });
    other.trouble.set("twitch.marker", new Error("You are not live."));
    await other.started();
    other.trouble.clear();
    other.shows.retry("th-000001");
    await other.time.settle();
    expect(other.did).toEqual(["chat.send:out", "twitch.marker", "chat.send:out", "twitch.marker"]);
    expect(other.running()!.problems).toEqual([]);
  });

  it("changes title and category in one go", async () => {
    const steps = [act("twitch.set-title", { title: "A" }), act("twitch.set-category", { category: "Chess" })];
    const { trouble, did, started, running } = await setup({
      show: { ...FRIDAY, parts: [part(1, "One", [thing(1, { type: "sequence", stopOnError: false, steps })])] },
    });
    trouble.set("twitch.set-title", new Error("Twitch said no."));
    await started();
    expect(did).toEqual(["twitch.set-title"]);
    expect(running()!.problems).toMatchObject([{ title: "The title and category didn't change." }]);
  });
});

describe("the panic button", () => {
  it("holds the show: Next waits, time counts, and it goes on after Undo", async () => {
    const parts = FRIDAY.parts.map((p) => (p.id === P.chat ? { ...p, movesOn: true } : p));
    const { shows, time, started, running, setPanic, did, trouble } = await setup({ show: { ...FRIDAY, parts } });
    trouble.set("chat.send:We start soon", "wait");
    await started();
    await setPanic(true);
    expect(running()).toMatchObject({ waitsForPanic: true, problems: [{ thing: "th-000002", why: has("The panic button stopped it.") }] });
    for (const press of [() => shows.next("dashboard"), () => shows.back("dashboard"), () => shows.retry("th-000002"), () => shows.goTo("deck", P.soon, P.end)])
      expect(press()).toMatchObject({ ok: false });
    expect(shows.next("hotkey")).toEqual({ ok: false, reason: "The panic button is on, so the show waits. Undo it first." });
    await setPanic(false);
    trouble.clear();
    shows.next("dashboard");
    await time.settle();

    await setPanic(true);
    await time.advance(15 * MIN);
    expect(running()).toMatchObject({ part: P.chat });
    await setPanic(false);
    expect(running()).toMatchObject({ part: P.chat, waitsForPanic: false });
    expect(running()!.movesAt! - time.clock.now().getTime()).toBe(MIN);
    await time.advance(61_000);
    expect(running()).toMatchObject({ part: P.game });
    expect(did.at(-1)).toBe("twitch.marker");
  });

  it("set off before a part is done, leaves the rest of it for after Undo", async () => {
    const one = part(1, "One", [thing(1, act("sound.play", { text: "long" })), thing(2, say("later"))]);
    const { started, setPanic, did, trouble, running } = await setup({ show: { ...FRIDAY, parts: [one, FRIDAY.parts[3]!] } });
    trouble.set("sound.play:long", "wait");
    await started();
    await setPanic(true);
    expect(did).toEqual(["sound.play:long"]);
    expect(running()).toMatchObject({ busy: true });
    await setPanic(false);
    expect(did).toEqual(["sound.play:long", "chat.send:later"]);
    expect(running()).toMatchObject({ busy: false });
  });

  it("set off while a message is being written down, keeps it back until Undo", async () => {
    const { fs, started, time, setPanic, did, shows } = await setup();
    await started();
    const write = fs.writeAtomic.bind(fs);
    fs.writeAtomic = async (path, text) => {
      await new Promise<void>((resolve) => void time.schedule(resolve, 500));
      return write(path, text);
    };
    did.length = 0;
    shows.next("dashboard");
    await time.advance(100);
    expect(did).toEqual([]);
    await setPanic(true);
    await time.advance(5_000);
    expect(did).toEqual([]);
    await setPanic(false);
    expect(did).toEqual(["chat.send:Hello"]);
  });

  it("starts no show while it is on, and takes no answer to start one", async () => {
    const { shows, time, setPanic, ask, now } = await setup({ ready: false });
    shows.startShow("dashboard");
    await time.settle();
    await setPanic(true);
    expect(await ask("yes")).toMatchObject({ ok: false });
    expect(now().asking).not.toBeNull();
    await ask("no");
    expect(shows.startShow("dashboard")).toMatchObject({ ok: false });
  });
});

describe("closing ShowSteward and opening it again", () => {
  it("is in the same part, with nothing done twice", async () => {
    const first = await setup();
    await first.started();
    first.shows.next("dashboard");
    await first.time.settle();
    const at = first.running()!.partStartedAt;
    const second = await first.reopen(3 * MIN);
    expect(second.running()).toMatchObject({ part: P.chat, partStartedAt: at, been: [P.soon], problems: [], busy: false });
    second.shows.back("dashboard");
    await second.time.settle();
    expect(second.did).toEqual([]);
    expect(second.sceneNow()).toBe("Starting Soon");
  });

  it("takes what a window kept while it was away, also when that comes before it has started", async () => {
    let answer: unknown;
    const { now } = await setup({
      before: (shows) => {
        const [entry] = shows.state().shows;
        answer = shows.save(entry!.rev, { ...FRIDAY, name: "Typed meanwhile" });
      },
    });
    expect(answer).toMatchObject({ ok: true });
    expect(now().shows[0]!.show.name).toBe("Typed meanwhile");
  });

  it("offers what was cut short again, and never does it by itself", async () => {
    const one = part(1, "One", [thing(1, say("slow")), thing(2, say("after"))]);
    const first = await setup({ show: { ...FRIDAY, parts: [one, FRIDAY.parts[1]!] } });
    first.trouble.set("chat.send:slow", "wait");
    await first.started();
    const second = await first.reopen(1_000);
    await second.time.advance(5_000);
    expect(second.did).toEqual([]);
    expect(second.running()!.problems).toMatchObject([
      { thing: "th-000001", why: "ShowSteward closed while this was being done, so it may have been done." },
      { thing: "th-000002", why: "ShowSteward closed before this was done." },
    ]);
    second.shows.retry("th-000002");
    await second.time.settle();
    second.shows.retry("th-000001");
    await second.time.settle();
    expect(second.did).toEqual(["chat.send:after", "chat.send:slow"]);
    expect(second.running()!.problems).toEqual([]);
  });

  it("moves one part on when a part's time ran out meanwhile, after a minute, not several at once", async () => {
    const first = await setup({ show: { ...FRIDAY, parts: FRIDAY.parts.map((p) => ({ ...p, minutes: 5, movesOn: true })) } });
    await first.started();
    const second = await first.reopen(60 * MIN);
    expect(second.running()).toMatchObject({ part: P.soon });
    expect(second.running()!.movesAt! - second.time.clock.now().getTime()).toBe(MIN);
    await second.time.advance(61_000);
    expect(second.running()).toMatchObject({ part: P.chat });
    await second.time.advance(4 * MIN);
    expect(second.running()).toMatchObject({ part: P.chat });
  });

  it("does not carry on with a rehearsal from long ago, and says so", async () => {
    const parts = FRIDAY.parts.map((p) => ({ ...p, minutes: 5, movesOn: true }));
    const first = await setup({ show: { ...FRIDAY, parts } });
    await first.started();
    const second = await first.reopen(20 * 60 * MIN);
    expect(second.running()).toBeNull();
    second.shows.stream.obsReading(false);
    await second.time.advance(30 * MIN);
    expect(second.running()).toBeNull();
    expect(second.did).toEqual([]);
    expect(second.notes).toEqual(['The show "Friday" ended, as it was last running more than 2 hours ago.']);
    const third = await second.reopen(1_000);
    await third.time.advance(2 * MIN);
    expect([third.running(), third.notes]).toEqual([null, []]);
  });

  it("does when nobody can say within a minute whether a stream is on, or when a show is started", async () => {
    const first = await setup();
    await first.started();
    first.fake.quit();
    const second = await first.reopen(3 * 60 * MIN);
    await second.time.advance(59_000);
    expect(second.notes).toEqual([]);
    // Closed before that was clear: no different next time.
    const third = await second.reopen(1_000);
    expect(third.running()).toBeNull();
    await third.time.advance(61_000);
    expect(third.notes).toEqual([has("more than 2 hours ago")]);

    const other = await setup();
    await other.started();
    other.fake.quit();
    const next = await other.reopen(3 * 60 * MIN);
    await next.started();
    expect(next.notes).toEqual([has("more than 2 hours ago"), 'The show "Friday" started.']);
  });

  it("carries on after hours when the stream is still on", async () => {
    const first = await setup();
    first.fake.setStreaming(true);
    await first.time.settle();
    await first.started();
    const at = first.running()!.partStartedAt;
    const second = await first.reopen(3 * 60 * MIN);
    second.shows.stream.twitch(true);
    await second.time.settle();
    expect(second.running()).toMatchObject({ part: P.soon, partStartedAt: at });
    expect(second.notes).toEqual([]);
  });

  it("starts nothing again from a backup", async () => {
    const first = await setup();
    await first.started();
    await first.time.advance(61 * MIN);
    first.shows.goTo("dashboard", P.soon, P.end);
    await first.time.advance(5_000);
    first.shows.endShow("dashboard");
    await first.settings.flush();
    const file = [...first.fs.files.keys()].find((p) => p.endsWith("show-now.json"))!;
    first.fs.files.set(file, "{ damaged");
    const second = await first.reopen(1_000);
    expect(second.settings.status(showNowArea)).toMatchObject({ state: "restored" });
    await second.time.advance(5_000);
    expect(second.running()).toBeNull();
    expect(second.notes).toEqual(['The show "Friday" was not started again, as the file that says where it was is damaged.']);

    // Nor when an old copy is put back by hand.
    const { backup } = second.settings.status(showNowArea) as { backup: string };
    expect((await second.settings.readBackup(backup)).value).toMatchObject({ running: { show: FRIDAY.id } });
    await second.settings.restoreBackups([backup]);
    const third = await second.reopen(1_000);
    expect([third.running(), third.notes]).toEqual([null, []]);
  });

  it("is back in its part once its file can be read", async () => {
    const first = await setup();
    await first.started();
    const { fs } = first;
    const read = fs.readText.bind(fs);
    let locked = true;
    fs.readText = (path) => (locked && path.endsWith("show-now.json") ? Promise.reject(Object.assign(new Error("busy"), { code: "EBUSY" })) : read(path));
    const second = await first.reopen(1_000);
    expect(second.running()).toBeNull();
    locked = false;
    await second.time.advance(5_000);
    expect(second.running()).toMatchObject({ part: P.soon });
    expect(second.notes).toEqual([]);
  });

  it.each([
    ["an hour", 60, P.soon],
    ["three hours", 180, undefined],
  ])("reads what the version before kept, %s old, by the part it was in", async (_, minutes, expected) => {
    const first = await setup();
    await first.started();
    await first.settings.flush();
    const file = [...first.fs.files.keys()].find((p) => p.endsWith("show-now.json"))!;
    const { data } = JSON.parse(first.fs.files.get(file)!) as { data: { running: { seenAt?: number } } };
    delete data.running.seenAt;
    first.fs.files.set(file, JSON.stringify({ schemaVersion: 1, data }));
    const second = await first.reopen(minutes * MIN);
    expect(second.settings.status(showNowArea)).toMatchObject({ state: "migrated", fromVersion: 1 });
    expect(second.running()?.part).toBe(expected);
  });

  it("gives a minute after the PC's sleep, and is over after a long one", async () => {
    const parts = FRIDAY.parts.map((p) => ({ ...p, minutes: 5, movesOn: true }));
    const { time, started, running, notes, shows } = await setup({ show: { ...FRIDAY, parts } });
    await started();
    time.sleep(30 * MIN);
    await time.advance(59_000);
    expect(running()).toMatchObject({ part: P.soon });
    await time.advance(2_000);
    expect(running()).toMatchObject({ part: P.chat });
    // Something else is heard of first.
    time.sleep(30 * MIN);
    shows.stay(false);
    shows.stream.twitch(true);
    await time.advance(59_000);
    expect(running()).toMatchObject({ part: P.chat });
    shows.stream.twitch(null);
    time.sleep(9 * 60 * MIN);
    await time.advance(1_000);
    expect(running()).toBeNull();
    expect(notes.at(-1)).toContain("more than 2 hours ago");
  });

  it("is over when the part it was in has gone", async () => {
    const { settings, started, running, notes } = await setup();
    await started();
    await settings.set(showsArea, { shows: [{ ...FRIDAY, parts: FRIDAY.parts.slice(1) }], picked: FRIDAY.id });
    expect(running()).toBeNull();
    expect(notes.at(-1)).toContain("no longer there");
  });
});

describe("the stream going off", () => {
  it("ends the show after ten minutes, but only a stream that was on, and not for a short break", async () => {
    const { fake, time, started, running, notes } = await setup();
    await started();
    await time.advance(30 * MIN);
    expect(running()).not.toBeNull(); // Never live: a rehearsal.
    fake.setStreaming(true);
    await time.advance(MIN);
    fake.setStreaming(false);
    await time.advance(9 * MIN);
    expect(running()).not.toBeNull();
    fake.setStreaming(true);
    await time.advance(5 * MIN);
    fake.setStreaming(false);
    await time.advance(10 * MIN + 1_000);
    expect(running()).toBeNull();
    expect(notes.at(-1)).toBe('The show "Friday" ended, as the stream has been off for 10 minutes.');
  });

  it("doesn't take OBS and Twitch dropping out for the stream ending", async () => {
    const { shows, fake, time, started, running } = await setup();
    fake.setStreaming(true);
    shows.stream.twitch(true);
    await time.settle();
    await started();
    fake.quit();
    await time.settle();
    shows.stream.obsReading(null);
    shows.stream.twitch(null);
    await time.advance(60 * MIN);
    expect(running()).not.toBeNull();
  });

  it("counts from when it was last seen on, when it went off while ShowSteward was closed", async () => {
    const first = await setup();
    first.fake.setStreaming(true);
    await first.time.settle();
    await first.started();
    await first.time.advance(5 * MIN);
    const second = await first.reopen(60 * MIN);
    second.fake.stream.outputActive = false;
    expect(second.running()).not.toBeNull();
    second.shows.stream.obsReading(false);
    await second.time.advance(1_000);
    expect(second.running()).toBeNull();
  });
});

describe("rules", () => {
  it("press the same buttons, and say what they did or why not", async () => {
    const { store, runRule, time, running } = await setup();
    const start = await store.add(rule("Go", act("show.start")));
    const next = await store.add(rule("On", act("show.next")));
    const none = await runRule(next.id);
    expect(none?.failures[0]?.reason).toBe("No show is running.");
    await runRule(start.id);
    await time.settle();
    expect(running()).toMatchObject({ part: P.soon });
    await time.advance(2_000);
    const test = await runRule(next.id, true);
    expect(test?.steps[0]?.note).toBe("Test run: would move the show on to its next part.");
    expect(running()).toMatchObject({ part: P.soon });
    await runRule(next.id);
    expect(running()).toMatchObject({ part: P.chat });
  });

  it("can't make the show run away: not from a part, not through the scene it switches to, and not for ever", async () => {
    const { store, settings, time, started, running, shows } = await setup();
    // Late enough that the two-presses-are-one rule doesn't catch it.
    const later = { type: "sequence", stopOnError: true, steps: [{ type: "wait", ms: 2_000 }, act("show.next")] };
    const next = await store.add(rule("On", later));
    await store.add(rule("Scene", later, { triggers: [{ event: "obs.scene.changed" }] }));
    const parts = FRIDAY.parts.map((p, i) => ({ ...p, things: [...p.things, { id: `th-90000${i}`, action: act("rule.run", { rule: next.id }) }] }));
    await settings.set(showsArea, { shows: [{ ...FRIDAY, parts }], picked: FRIDAY.id });
    await started();
    await time.advance(10_000);
    expect(running()).toMatchObject({ part: P.soon });

    let moved = 0;
    for (let i = 0; i < 30; i++) {
      await time.advance(1_500);
      if ((i % 2 === 0 ? shows.next("rule") : shows.back("rule")).ok) moved++;
    }
    expect(moved).toBe(10);
  });
});

describe("what rules hear (decision record 55)", () => {
  it("the show starting, each part starting and the show ending, with names and the running order in the chain", async () => {
    const { shows, time, started, ask, told } = await setup();
    await started();
    await time.advance(2_000);
    expect(shows.next("dashboard")).toMatchObject({ ok: true });
    await time.advance(2_000);
    expect(shows.back("dashboard")).toMatchObject({ ok: true });
    await time.advance(2_000);
    shows.endShow("dashboard");
    await ask("yes");
    expect(told.map((t) => t.type)).toEqual(["show.started", "show.part_started", "show.part_started", "show.part_started", "show.ended"]);
    expect(told[0]?.payload).toEqual({ show: { id: FRIDAY.id, name: "Friday" }, parts: 4 });
    expect(told[2]?.payload).toEqual({ show: { id: FRIDAY.id, name: "Friday" }, part: { id: P.chat, name: "Chat", number: 2 }, parts: 4 });
    expect(told[4]?.payload).toMatchObject({ show: { id: FRIDAY.id }, part: { id: P.soon, number: 1 } });
    expect(told.every((t) => t.chain.includes("running-order") && !t.rehearsal)).toBe(true);
  });

  it("starts a rule for one part, fills in {show} and {part}, and that rule can't move the show", async () => {
    const { store, shows, time, started, running, did } = await setup();
    const chat = { event: "show.part_started", show: FRIDAY.id, part: P.chat };
    await store.add(rule("Hello", say("{show}: {part}"), { triggers: [chat] }));
    const later = { type: "sequence", stopOnError: true, steps: [{ type: "wait", ms: 2_000 }, act("show.next")] };
    await store.add(rule("Onward", later, { triggers: [{ event: "show.started" }, { event: "show.part_started" }] }));
    await started();
    await time.advance(10_000);
    expect(running()).toMatchObject({ part: P.soon });
    expect(count(did, "chat.send:Friday: Chat")).toBe(0);
    expect(shows.next("dashboard")).toMatchObject({ ok: true });
    await time.advance(10_000);
    expect(running()).toMatchObject({ part: P.chat });
    expect(count(did, "chat.send:Friday: Chat")).toBe(1);
  });

  it("carries the pretend mark from a rehearsal, says nothing when the rehearsal stops it, nor after a restart", async () => {
    const pretend = await setup({ rehearsing: true, testMode: true });
    await pretend.started();
    pretend.shows.endForRehearsal();
    await pretend.time.settle();
    expect(pretend.told.map((t) => [t.type, t.rehearsal])).toEqual([
      ["show.started", true],
      ["show.part_started", true],
    ]);

    const real = await setup();
    await real.started();
    const again = await real.reopen(MIN);
    expect(again.running()).toMatchObject({ part: P.soon });
    expect(again.told).toEqual([]);
  });
});

describe('"Try this part"', () => {
  it("switches the scene for real and only lists chat and Twitch", async () => {
    const { shows, did, sceneNow, notes, running, setPanic } = await setup();
    expect(await shows.tryPart(FRIDAY.id, P.soon, false)).toEqual({
      ok: true,
      lines: [
        { text: 'Switch OBS to "Starting Soon"', done: "done" },
        { text: 'Send in chat: "We start soon"', done: "listed" },
      ],
    });
    expect(sceneNow()).toBe("Starting Soon");
    expect([did, notes, running()]).toEqual([[], [], null]);
    await setPanic(true);
    expect(await shows.tryPart(FRIDAY.id, P.soon, false)).toMatchObject({ ok: false, live: false });
  });

  it("asks first while live, says what failed, and answers before something long is over", async () => {
    const one = part(1, "One", [thing(1, scene("Gone")), thing(2, act("sound.play", { text: "long" }))]);
    const { shows, fake, time, trouble } = await setup({ show: { ...FRIDAY, parts: [one] } });
    fake.setStreaming(true);
    await time.settle();
    expect(await shows.tryPart(FRIDAY.id, P.soon, false)).toEqual({ ok: false, reason: "You are live, so your viewers will see it.", live: true });
    trouble.set("sound.play:long", "wait");
    const tried = shows.tryPart(FRIDAY.id, P.soon, true);
    await time.advance(8_000);
    expect(await tried).toMatchObject({ ok: true, lines: [{ done: "failed", text: has('no scene called "Gone"') }, { done: "done" }] });
    expect(await shows.tryPart(FRIDAY.id, P.soon, true)).toMatchObject({ ok: false, live: false });
  });

  it("stops at the panic button", async () => {
    const one = part(1, "One", [thing(1, act("sound.play", { text: "long" })), thing(2, scene("Gameplay")), thing(3, say("hi"))]);
    const { shows, trouble, setPanic, sceneNow } = await setup({ show: { ...FRIDAY, parts: [one] } });
    const before = sceneNow();
    trouble.set("sound.play:long", "wait");
    const tried = shows.tryPart(FRIDAY.id, P.soon, false);
    await setPanic(true);
    const stopped = { done: "failed", text: has("The panic button stopped it.") };
    expect(await tried).toMatchObject({ ok: true, lines: [stopped, stopped, { done: "listed" }] });
    expect(sceneNow()).toBe(before);
  });

  it("only lists a rule that changes Twitch, however deep, and says why another didn't run", async () => {
    const { shows, store, settings, did } = await setup();
    const titles = await store.add(rule("Titles", act("twitch.set-title", { title: "A" })));
    const outer = await store.add(rule("Outer", steps(act("sound.play"), act("rule.run", { rule: titles.id }))));
    const off = await store.add(rule("Off", act("sound.play"), { enabled: false }));
    const things = [outer.id, off.id].map((id, i) => thing(i + 1, act("rule.run", { rule: id })));
    await settings.set(showsArea, { shows: [{ ...FRIDAY, parts: [part(1, "One", things)] }], picked: FRIDAY.id });
    expect(await shows.tryPart(FRIDAY.id, P.soon, false)).toEqual({
      ok: true,
      lines: [
        { text: 'Run "Outer"', done: "listed" },
        { text: 'Run "Off". "Off": Turned off.', done: "failed" },
      ],
    });
    expect(did).toEqual([]);
  });
});

describe("changing shows that can't be saved over", () => {
  it.each([
    ["can't be read", "keeps trying"],
    ["is from a newer ShowSteward", "Update ShowSteward"],
  ])("says so when their file %s, and nothing has changed", async (what, why) => {
    const fs = createMemoryFileSystem();
    const first = await setup({ fs });
    await first.settings.set(showsArea, { shows: [FRIDAY], picked: FRIDAY.id });
    const file = [...fs.files.keys()].find((p) => p.endsWith("shows.json"))!;
    const read = fs.readText.bind(fs);
    if (what === "can't be read") {
      // A backup to run on until then.
      await first.settings.backupNow();
      fs.readText = (path) => (path.endsWith("shows.json") ? Promise.reject(Object.assign(new Error("busy"), { code: "EBUSY" })) : read(path));
    } else fs.files.set(file, JSON.stringify({ schemaVersion: 99, data: {} }));
    const { shows, now } = await first.reopen(1_000);
    const before = now();
    expect(shows.create({ template: "normal" })).toMatchObject({ ok: false, reason: has(why) });
    expect(shows.restore({ ...FRIDAY, id: "sh-000009", parts: [] }, 0)).toMatchObject({ ok: false, reason: has(why) });
    if (what === "can't be read") {
      expect(shows.save(before.shows[0]!.rev, { ...FRIDAY, name: "New" })).toMatchObject({ ok: false, reason: has(why) });
      expect(shows.pick(FRIDAY.id)).toMatchObject({ ok: false, reason: has(why) });
      expect(shows.remove(FRIDAY.id)).toMatchObject({ ok: false, reason: has(why) });
    }
    expect(now()).toEqual(before);
  });
});
