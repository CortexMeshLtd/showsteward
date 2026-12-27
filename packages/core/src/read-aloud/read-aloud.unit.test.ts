/**
 * Read aloud (decision record 40) with the test engine: readings in order through the alerts lane,
 * the skips Activity lists (too many waiting, the overlay away, no voices), Skip, "Only for at
 * least N", test runs, alerts' readings following their alert, and the voices: the usual one, Your
 * voices kept in a folder on this PC, and voices that have gone (X-18).
 */
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { READ_ALOUD_FEED_EVENTS, type ActionNode, type ReadAloudPlayPayload, type Rule, type StreamEvent } from "@showsteward/protocol";
import { afterEach, describe, expect, it } from "vitest";
import type { ActionContext, RuleKind } from "../engine/index.js";
import { createRunWords, type RunWords } from "../on-stream/index.js";
import { silentLogger } from "../ports/index.js";
import type { PlayGrant, PlayRequest, RequestPlay } from "../scheduler/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { readAloudArea } from "./area.js";
import { createFakeEngines, type FakeEnginesOptions } from "./fake.js";
import { createOwnVoiceStore } from "./own-voices.js";
import { createReadAloud, type ReadAloudOverlay } from "./read-aloud.js";
import type { SpeakRequest } from "./engines.js";
import { fakeTone } from "./fake.js";

const clock = { now: () => new Date(Date.UTC(2026, 11, 18, 20)) };
const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

function rule(id: string, name: string, kind: RuleKind, steps: Record<string, unknown>[]): Rule {
  const actions: ActionNode = { type: "sequence", stopOnError: false, steps: steps.map((params) => ({ type: "action", action: "read-aloud", params })) };
  return { id, name, kind, enabled: true, triggers: [], conditions: [], actions, whileRunning: "queue", alsoPlayAlert: false, meta: {} } as unknown as Rule;
}

/** One lane, one play at a time, in the order asked. */
function fakeLane() {
  const asked: PlayRequest[] = [];
  const queue: { play: PlayRequest; resolve: (answer: { ok: true; grant: PlayGrant }) => void }[] = [];
  let busy = false;
  const next = (): void => {
    if (busy) return;
    const item = queue.shift();
    if (!item) return;
    busy = true;
    item.resolve({
      ok: true,
      grant: {
        jobId: "j",
        lane: "alerts",
        short: false,
        duck: false,
        together: false,
        bundle: null,
        signal: new AbortController().signal,
        release: () => ((busy = false), next()),
      },
    });
  };
  const requestPlay: RequestPlay = (play) =>
    new Promise((resolve) => {
      asked.push(play);
      queue.push({ play, resolve });
      next();
    });
  return { asked, requestPlay };
}

async function setup(options: { engines?: FakeEnginesOptions; rules?: Rule[]; overlay?: Partial<ReadAloudOverlay>; words?: Pick<RunWords, "of"> } = {}) {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), "ss-read-aloud-"));
  dirs.push(dataRoot);
  const settings = createSettings({ root: "/s", clock, logger: silentLogger, areas: [readAloudArea], fs: createMemoryFileSystem() });
  await settings.open();
  let rules = options.rules ?? [];
  const spoken: SpeakRequest[] = [];
  const engines = createFakeEngines({ ...options.engines, onSpeak: (r) => spoken.push(r) });
  const published: StreamEvent[] = [];
  const overlay: ReadAloudOverlay = { connected: true, muted: null, onAir: null, ...options.overlay };
  const ducked: string[] = [];
  const lane = fakeLane();
  const hold = { on: false };
  const hidden = { on: false };
  const voices = createOwnVoiceStore({ dir: path.join(dataRoot, "voices"), now: () => 1_000, logger: silentLogger });
  const readAloud = createReadAloud({
    settings,
    rules: {
      list: () => rules,
      update: (id, changes) => {
        rules = rules.map((r) => (r.id === id ? { ...r, ...changes } : r));
        return Promise.resolve();
      },
      subscribe: () => () => undefined,
    },
    engines,
    voices,
    tempDir: path.join(dataRoot, "read-aloud-temp"),
    requestPlay: lane.requestPlay,
    holding: () => hold.on,
    publish: (event) => {
      published.push(event);
      return { ok: true, value: overlay.connected ? 1 : 0 };
    },
    overlay: () => overlay,
    cannotShow: () => (hidden.on ? "Not played: the overlay was hidden" : null),
    notOnStream: () => (hidden.on ? "The overlay is hidden." : null),
    duck: (key) => ducked.push(`duck ${key}`),
    restore: (key) => ducked.push(`restore ${key}`),
    blockedWords: () => ["darn"],
    ...(options.words ? { words: options.words } : {}),
    now: () => Date.now(),
    logger: silentLogger,
  });
  await readAloud.start();
  await readAloud.lookAgain();
  const plays = () => published.filter((e) => e.type === READ_ALOUD_FEED_EVENTS.play).map((e) => e.payload as ReadAloudPlayPayload);
  return { dataRoot, settings, engines, spoken, published, plays, overlay, ducked, lane, hold, hidden, voices, readAloud, rules: () => rules };
}

/** A run's context. `hold`: the reading plays until skipped. */
function context(
  options: { name?: string; kind?: RuleKind; event?: Partial<StreamEvent>; variables?: Record<string, string>; test?: boolean; hold?: boolean } = {},
) {
  const notes: string[] = [];
  const variables = { user: "alexplays", ...options.variables };
  const event = {
    id: "e1",
    type: "chat.command",
    timestamp: 0,
    source: "twitch",
    payload: { user: { id: "1", login: "alexplays", displayName: "alexplays" } },
    ...options.event,
  } as StreamEvent;
  const ctx = {
    runId: "r1",
    event,
    rule: { id: "rule-1", name: options.name ?? "!tts", kind: options.kind ?? "command" },
    test: options.test ?? false,
    signal: new AbortController().signal,
    runSignal: new AbortController().signal,
    variables,
    render: (t: string) => t.replace(/\{(\w+)\}/g, (_m, k: string) => (variables as Record<string, string>)[k] ?? ""),
    sleep: () => Promise.resolve(true),
    sleepWith: (_ms: number, signal: AbortSignal) =>
      options.hold
        ? new Promise<boolean>((resolve) => (signal.aborted ? resolve(false) : signal.addEventListener("abort", () => resolve(false), { once: true })))
        : Promise.resolve(true),
    now: () => 0,
    logger: silentLogger,
    chain: [],
    note: (text: string) => notes.push(text),
  } as unknown as ActionContext;
  return { ctx, notes };
}

const step = (params: Record<string, unknown> = {}) => ({ voice: null, speed: 1, volume: 1, read: "message", text: "", ...params });

describe("read aloud readings", () => {
  it("reads each in its turn in the alerts lane, cleaned up, at the Read aloud volume, with the music lowered", async () => {
    const t = await setup();
    const { readAloud } = t;
    const first = context({ variables: { input: "hello there www.example.com darn it" } });
    const second = context({ variables: { input: "second one" } });
    await Promise.all([
      readAloud.action.run(readAloud.action.parse(step({ volume: 0.5 })), first.ctx),
      readAloud.action.run(readAloud.action.parse(step()), second.ctx),
    ]);
    expect(t.spoken.map((s) => s.text)).toEqual(["hello there it", "second one"]);
    expect(t.lane.asked.map((p) => [p.label, p.skipApproval, p.follows])).toEqual([
      ["!tts · alexplays", true, undefined],
      ["!tts · alexplays", true, undefined],
    ]);
    const [a, b] = t.plays();
    expect(a).toMatchObject({ volume: 0.4, test: false });
    expect(b?.volume).toBeCloseTo(0.8);
    expect(t.ducked).toEqual([`duck read-aloud:${a?.id}`, `restore read-aloud:${a?.id}`, `duck read-aloud:${b?.id}`, `restore read-aloud:${b?.id}`]);
    expect(first.notes).toEqual(["Read it aloud on stream."]);
    // The overlay gets the WAV from /assets/<asset>, and nothing else under that name.
    const served = await readAloud.resolve(a?.asset ?? "");
    expect(served?.contentType).toBe("audio/wav");
    expect((await readFile(served?.file ?? "")).toString("ascii", 0, 4)).toBe("RIFF");
    expect(await readAloud.resolve("tts-../../core.json")).toBeNull();
    // The usual voice is the first there is: Comes with ShowSteward first.
    expect(t.spoken[0]?.voice).toBe("fake:Stuart Bell");
  });

  it("reads a name with a swear word in it as A viewer while swear words are covered, and as it is when they are not", async () => {
    const cover = {
      on: () => true,
      text: (t: string) => t,
      name: (n: string) => (n === "Damn_Dave" ? "A viewer" : n),
      subscribe: () => () => undefined,
    };
    const dave = (): ActionContext =>
      context({
        variables: { user: "Damn_Dave" },
        event: { payload: { user: { id: "1", login: "damn_dave", displayName: "Damn_Dave" } } },
      }).ctx;
    const says = step({ read: "words", text: "{user} is here" });
    const covered = await setup({ words: createRunWords(cover) });
    await covered.readAloud.action.run(covered.readAloud.action.parse(says), dave());
    expect(covered.spoken.map((s) => s.text)).toEqual(["A viewer is here"]);
    const off = await setup({ words: createRunWords({ ...cover, on: () => false }) });
    await off.readAloud.action.run(off.readAloud.action.parse(says), dave());
    expect(off.spoken.map((s) => s.text)).not.toEqual(["A viewer is here"]);
  });

  it("skips when too many are waiting, the overlay isn't connected or there are no voices, and Activity lists each", async () => {
    const t = await setup();
    await t.settings.set(readAloudArea, { ...t.settings.get(readAloudArea), maxWaiting: 1 });
    const playing = context({ hold: true, variables: { input: "first" } });
    const run1 = t.readAloud.action.run(t.readAloud.action.parse(step()), playing.ctx);
    await until(() => t.plays().length === 1);
    const run2 = t.readAloud.action.run(t.readAloud.action.parse(step()), context({ variables: { input: "second" } }).ctx);
    await until(() => t.readAloud.state().waiting === 1);
    const third = context({ variables: { input: "third" } });
    await t.readAloud.action.run(t.readAloud.action.parse(step()), third.ctx);
    expect(third.notes[0]).toContain("too many readings are waiting");
    expect(t.readAloud.state().activity[0]?.text).toBe("Didn't read !tts from alexplays: too many waiting");

    // Skip stops the reading on stream now; the waiting one plays next.
    expect(t.readAloud.state().reading).toEqual({ label: "!tts · alexplays", test: false });
    expect(t.readAloud.skip()).toBe(1);
    await Promise.all([run1, run2]);
    expect(playing.notes).toEqual(["The reading was skipped."]);
    const stop = t.published.find((e) => e.type === READ_ALOUD_FEED_EVENTS.stop);
    expect(stop?.payload).toEqual({ id: t.plays()[0]?.id });
    expect(t.plays()).toHaveLength(2);
    expect(t.readAloud.skip()).toBe(0);

    t.overlay.connected = false;
    await t.readAloud.action.run(t.readAloud.action.parse(step()), context({ variables: { input: "anyone?" } }).ctx);
    expect(t.readAloud.state().activity[0]?.text).toBe("Didn't read !tts from alexplays: the overlay isn't connected");
    // A test run is not listed.
    await t.readAloud.action.run(t.readAloud.action.parse(step()), context({ test: true, variables: { input: "test" } }).ctx);
    expect(t.readAloud.state().activity).toHaveLength(2);

    const none = await setup({ engines: { bundled: false, system: [] }, rules: [rule("r", "!tts", "command", [step()])] });
    const quiet = context({ variables: { input: "hello" } });
    await none.readAloud.action.run(none.readAloud.action.parse(step()), quiet.ctx);
    expect(none.readAloud.state().activity[0]?.text).toBe("Didn't read !tts from alexplays: no voices");
    expect(none.readAloud.health()).toEqual({ state: "degraded", reason: "Read aloud: no voices" });
    expect(none.plays()).toHaveLength(0);
  });

  it("plays nothing while the overlay is hidden: the music stays, and Activity and the rule's run say so", async () => {
    const t = await setup();
    await t.settings.set(readAloudArea, { ...t.settings.get(readAloudArea), duckMusic: true });
    const first = context({ hold: true, variables: { input: "first" } });
    const run1 = t.readAloud.action.run(t.readAloud.action.parse(step()), first.ctx);
    await until(() => t.plays().length === 1);
    const waits = context({ variables: { input: "second" } });
    const run2 = t.readAloud.action.run(t.readAloud.action.parse(step()), waits.ctx);
    // Hidden while the second waits its turn.
    t.hidden.on = true;
    t.readAloud.skip();
    await Promise.all([run1, run2]);
    expect(waits.notes).toEqual(["Not played: the overlay was hidden"]);
    expect(t.plays()).toHaveLength(1);
    expect(t.ducked).toHaveLength(2);
    expect(t.readAloud.state().activity[0]?.text).toBe("Didn't read !tts from alexplays: the overlay was hidden");
    expect(await t.readAloud.say({ text: "hello", voice: null, speed: null, where: "obs" })).toEqual({ ok: false, reason: "The overlay is hidden." });
    expect(await t.readAloud.say({ text: "hello", voice: null, speed: null, where: "here" })).toMatchObject({ ok: true });
    // A test run says it, and is not listed.
    const test = context({ test: true, variables: { input: "test" } });
    await t.readAloud.action.run(t.readAloud.action.parse(step()), test.ctx);
    expect(test.notes).toEqual(["Not played: the overlay was hidden"]);
    expect(t.readAloud.state().activity).toHaveLength(1);
  });

  it("loses no reading while alerts are held, makes the audio of the many only when their turn comes, and a replay has no Test tag", async () => {
    const t = await setup();
    await t.settings.set(readAloudArea, { ...t.settings.get(readAloudArea), maxWaiting: 1 });
    const playing = context({ hold: true, variables: { input: "first" } });
    const runs = [t.readAloud.action.run(t.readAloud.action.parse(step()), playing.ctx)];
    await until(() => t.plays().length === 1);
    t.hold.on = true;
    for (const input of ["two", "three", "four"]) runs.push(t.readAloud.action.run(t.readAloud.action.parse(step()), context({ variables: { input } }).ctx));
    await until(() => t.readAloud.state().waiting === 3);
    await until(() => t.spoken.length === 2);
    t.hold.on = false;
    t.readAloud.skip();
    await Promise.all(runs.map((r) => Promise.resolve(r)));
    expect(t.spoken.map((s) => s.text)).toEqual(["first", "two", "three", "four"]);
    expect(t.plays()).toHaveLength(4);

    const again = context({ test: true, variables: { input: "again" } });
    await t.readAloud.action.run(t.readAloud.action.parse(step()), { ...again.ctx, replay: true });
    expect(t.plays().at(-1)?.test).toBe(false);
  });

  it("pauses: what is heard stops and is read again from the start once resumed, the rest wait with none lost, and Skip still skips", async () => {
    const t = await setup();
    await t.settings.set(readAloudArea, { ...t.settings.get(readAloudArea), maxWaiting: 1 });
    const first = context({ hold: true, variables: { input: "first" } });
    const run1 = t.readAloud.action.run(t.readAloud.action.parse(step()), first.ctx);
    await until(() => t.plays().length === 1);
    expect(t.readAloud.pause(true)).toBe(true);
    // Stopped on stream at once.
    await until(() => t.published.some((e) => e.type === READ_ALOUD_FEED_EVENTS.stop));
    const runs = ["two", "three"].map((input) => t.readAloud.action.run(t.readAloud.action.parse(step()), context({ variables: { input } }).ctx));
    await until(() => t.readAloud.state().waiting === 3);
    expect(t.readAloud.state()).toMatchObject({ paused: true, reading: null });
    expect(t.plays()).toHaveLength(1);
    // More than "Most waiting at once", and none was dropped.
    expect(t.readAloud.state().activity).toHaveLength(0);
    expect(t.readAloud.pause(false)).toBe(false);
    // The first is read again from the start, then the others in turn.
    await until(() => t.plays().length === 2);
    expect(t.readAloud.state()).toMatchObject({ paused: false, reading: { label: "!tts · alexplays" } });
    expect(t.readAloud.skip()).toBe(1);
    await Promise.all([run1, ...runs]);
    expect(t.plays()).toHaveLength(4);
    expect(first.notes).toEqual(["The reading was skipped."]);
    expect(t.readAloud.pause(false)).toBe(false);
  });

  it("reads an alert's message after its alert, only from the amount asked for, never a cheer's cheermotes; test runs are marked", async () => {
    const t = await setup();
    const cheer = (bits: number) =>
      context({
        name: "Cheer alert",
        kind: "alert",
        event: { type: "twitch.cheer", payload: { bits, user: { id: "2", login: "pp", displayName: "pixel_pete" } } },
        variables: { message: "Cheer100 3 hours in!" },
      });
    const params = t.readAloud.action.parse(step({ minAmount: { field: "bits", min: 100 } }));
    const small = cheer(50);
    await t.readAloud.action.run(params, small.ctx);
    expect(small.notes[0]).toContain("Not read");
    await t.readAloud.action.run(params, cheer(500).ctx);
    expect(t.spoken.map((s) => s.text)).toEqual(["three hours in!"]);
    expect(t.lane.asked[0]).toMatchObject({ follows: true, skipApproval: true, label: "Cheer alert · pixel_pete" });

    // Words of my own, with variables; a test run reads on the overlay marked as a test.
    const words = context({ test: true, kind: "reward", name: "Say it", variables: { user: "alexplays" } });
    await t.readAloud.action.run(t.readAloud.action.parse(step({ read: "words", text: "{user} says hi" })), words.ctx);
    expect(t.spoken.at(-1)?.text).toBe("alexplays says hi");
    expect(t.plays().at(-1)?.test).toBe(true);
    expect(words.notes).toEqual(["Test run: read it aloud on stream, marked as a test."]);

    // A blocked word the voice would have made by splitting a name never reaches it.
    const sneaky = context({ kind: "reward", name: "Say it", variables: { user: "darn_it" } });
    await t.readAloud.action.run(t.readAloud.action.parse(step({ read: "words", text: "{user} says hi" })), sneaky.ctx);
    expect(t.spoken.at(-1)?.text).toBe("it says hi");

    // Nothing left after the clean-up: nothing happens.
    const empty = context({ variables: { input: "https://example.com" } });
    await t.readAloud.action.run(t.readAloud.action.parse(step()), empty.ctx);
    expect(empty.notes).toEqual(["Nothing was left to read after the clean-up."]);
    expect(() => t.readAloud.action.parse({ speed: 5 })).toThrow("Read aloud: speed");
  });
});

describe("read aloud voices", () => {
  it("keeps Your voices in their own folder, and a deleted usual voice falls back to the first there is", async () => {
    const t = await setup();
    const draft = await t.voices.draft(fakeTone(12));
    expect(draft).toMatch(/^draft:/);
    // A draft reads as itself before it is saved (S-32 Listen).
    const listen = await t.readAloud.say({ text: "Hello there", voice: draft, speed: null, where: "here" });
    expect(listen).toMatchObject({ ok: true, said: "Hello there" });
    expect(t.spoken.at(-1)).toMatchObject({ voice: draft });
    expect(t.spoken.at(-1)?.reference).toBeDefined();

    const saved = await t.readAloud.voiceSave(draft, "  Late night me ");
    expect(saved).toMatchObject({ name: "Late night me", group: "own", available: true });
    await expect(t.readAloud.voiceSave(draft, "Other")).rejects.toThrow("isn't ready to save");
    const second = await t.voices.draft(fakeTone(12));
    await expect(t.readAloud.voiceSave(second, "late NIGHT me")).rejects.toThrow("already have a voice called");
    const uuid = saved.id.slice(4);
    expect((await stat(path.join(t.dataRoot, "voices", uuid, "recording.wav"))).isFile()).toBe(true);
    expect(JSON.parse(await readFile(path.join(t.dataRoot, "voices", uuid, "voice.json"), "utf8"))).toEqual({ name: "Late night me", madeAt: 1000 });
    expect((await t.readAloud.voiceRename(saved.id, "Morning me")).name).toBe("Morning me");

    // Read again from disk: the voice is there, the unsaved draft is not.
    const again = createOwnVoiceStore({ dir: path.join(t.dataRoot, "voices"), now: () => 2_000, logger: silentLogger });
    await again.open();
    expect(again.list()).toEqual([{ id: saved.id, name: "Morning me", madeAt: 1000 }]);
    expect(again.has(second)).toBe(false);

    await t.readAloud.saveSettings({ usualVoice: saved.id });
    expect(t.readAloud.state().usualVoice?.id).toBe(saved.id);
    await t.readAloud.voiceDelete(saved.id);
    expect(t.settings.get(readAloudArea).usualVoice).toBeNull();
    expect(t.readAloud.state().usualVoice?.id).toBe("fake:Stuart Bell");
    await expect(stat(path.join(t.dataRoot, "voices", uuid))).rejects.toThrow();
  });

  it("lists who uses Read aloud, and a voice on this PC that has gone once, until kept as the usual voice", async () => {
    const t = await setup({
      rules: [
        rule("c1", "!tts", "command", [step({ voice: "fake:System Two" })]),
        rule("a1", "Cheer alert", "alert", [step(), step({ voice: "fake:System Two" })]),
        rule("x1", "Lurk", "custom", [step({ voice: "fake:Stuart Bell" })]),
      ],
    });
    expect(t.readAloud.state().uses).toEqual([
      { ruleId: "c1", name: "!tts", kind: "command", voice: "fake:System Two" },
      { ruleId: "a1", name: "Cheer alert", kind: "alert", voice: null },
      { ruleId: "a1", name: "Cheer alert", kind: "alert", voice: "fake:System Two" },
      { ruleId: "x1", name: "Lurk", kind: "rule", voice: "fake:Stuart Bell" },
    ]);
    expect(t.readAloud.state().gone).toEqual([]);
    t.engines.setSystem(["System One"]);
    const state = await t.readAloud.lookAgain();
    expect(state.gone).toEqual([{ id: "fake:System Two", name: "System Two", uses: [state.uses[0], state.uses[2]] }]);
    // Until then its steps read with the usual voice.
    await t.readAloud.action.run(t.readAloud.action.parse(step({ voice: "fake:System Two" })), context({ variables: { input: "hi" } }).ctx);
    expect(t.spoken.at(-1)?.voice).toBe("fake:Stuart Bell");

    const kept = await t.readAloud.keepUsualFor("fake:System Two");
    expect(kept.gone).toEqual([]);
    expect(kept.uses.filter((u) => u.voice === "fake:System Two")).toEqual([]);
    expect(t.rules().find((r) => r.id === "x1")).toBeDefined();

    // "Leave it muted" lasts until the stream next goes live.
    expect((await t.readAloud.dismiss({ card: "muted" })).overlay.mutedWarningOff).toBe(true);
    t.readAloud.setLive(true);
    expect(t.readAloud.state().overlay.mutedWarningOff).toBe(false);

    // "Not for this scene" is kept in the settings, for that scene only.
    t.overlay.onAir = { scene: "Just Chatting", hasOverlay: false };
    expect(t.readAloud.state().overlay.sceneWarningOff).toBe(false);
    expect((await t.readAloud.dismiss({ card: "not-in-scene", scene: "Just Chatting" })).overlay.sceneWarningOff).toBe(true);
    expect(t.readAloud.state().settings.notForScenes).toEqual(["Just Chatting"]);
    t.overlay.onAir = { scene: "Gameplay", hasOverlay: false };
    expect(t.readAloud.state().overlay.sceneWarningOff).toBe(false);
  });
});

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  if (!check()) throw new Error("timed out");
}
