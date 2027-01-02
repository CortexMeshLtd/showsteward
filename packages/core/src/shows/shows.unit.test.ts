/** The running order end to end with fakes (shows.harness.ts): starting, moving, trouble, panic, the stream going off, and rules. */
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

describe("moving through the show", () => {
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
});

describe("things that don't work", () => {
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
});

describe("the panic button", () => {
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

  it("does nothing again while it is on, however it is asked", async () => {
    const { shows, trouble, started, running, setPanic } = await setup();
    trouble.set("chat.send:We start soon", "wait");
    await started();
    await setPanic(true);
    expect(running()!.problems).toMatchObject([{ thing: "th-000002" }]);
    expect(shows.retry("th-000002")).toMatchObject({ ok: false });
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

describe("a show started or moved from a key, a deck or a rule", () => {
  it("opens a window for its question when none is open, and tells the check what was started anyway", async () => {
    const { shows, time, windows, check, ask } = await setup({ ready: false, windowOpen: false });
    shows.startShow("deck");
    await time.settle();
    expect(windows.opened).toBe(1);
    await ask("yes");
    expect(check.startedAnyway).toEqual([FRIDAY.id]);
  });

  it("moves on once when Next is pressed twice for the same part, so no part is skipped", async () => {
    const { shows, time, started, running } = await setup();
    await started();
    expect(shows.next("dashboard", P.soon)).toEqual({ ok: true, done: "On to Chat" });
    await time.advance(1_500);
    expect(shows.next("dashboard", P.soon)).toEqual({ ok: true, done: "The show has moved already" });
    expect(running()).toMatchObject({ part: P.chat });
  });

  it("isn't moved by a rule's test run", async () => {
    const { store, runRule, started, running } = await setup();
    const next = await store.add(rule("On", act("show.next")));
    await started();
    const test = await runRule(next.id, true);
    expect(test?.steps[0]?.note).toBe("Test run: would move the show on to its next part.");
    expect(running()).toMatchObject({ part: P.soon });
  });
});

describe("closing ShowSteward and opening it again", () => {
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

  it("starts nothing again from a backup", async () => {
    const first = await setup();
    await first.started();
    await first.time.advance(61 * MIN);
    first.shows.goTo("dashboard", P.soon, P.end);
    await first.time.advance(5_000);
    first.shows.endShow("dashboard");
    await first.settings.flush();
    const file = [...first.fs.files.keys()].find((p) => p.endsWith("show-now.json"))!;
    // The copy of what was saved last too, which knows that the show has ended: what is left is from while it was on.
    for (const one of [...first.fs.files.keys()].filter((p) => p === file || /show-now\..*\.latest\./.test(p))) first.fs.files.set(one, "{ damaged");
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

  it("is over when the part it was in has gone", async () => {
    const { settings, started, running, notes } = await setup();
    await started();
    await settings.set(showsArea, { shows: [{ ...FRIDAY, parts: FRIDAY.parts.slice(1) }], picked: FRIDAY.id });
    expect(running()).toBeNull();
    expect(notes.at(-1)).toContain("no longer there");
  });
});

describe("the stream going off", () => {
  it("goes on while the stream is off for nine minutes", async () => {
    const { fake, time, started, running } = await setup();
    fake.setStreaming(true);
    await started();
    await time.advance(MIN);
    fake.setStreaming(false);
    await time.advance(9 * MIN);
    expect(running()).not.toBeNull();
    await time.advance(2 * MIN);
    expect(running()).toBeNull();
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

describe("what rules hear (decision record 55)", () => {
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
