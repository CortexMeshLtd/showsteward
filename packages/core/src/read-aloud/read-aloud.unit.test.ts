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
import { type RunWords } from "../on-stream/index.js";
import { silentLogger } from "../ports/index.js";
import { until } from "../ports/testing.js";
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
  return { dataRoot, settings, engines, spoken, plays, overlay, ducked, lane, hold, hidden, voices, readAloud, rules: () => rules };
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
  it("plays at the reading's own volume of the Read aloud volume, and gives the overlay its WAV and nothing else by such a name", async () => {
    const { readAloud, plays } = await setup();
    await readAloud.action.run(readAloud.action.parse(step({ volume: 0.5 })), context({ variables: { input: "hello" } }).ctx);
    const [play] = plays();
    expect(play).toMatchObject({ volume: 0.4, test: false });
    const served = await readAloud.resolve(play?.asset ?? "");
    expect(served?.contentType).toBe("audio/wav");
    expect((await readFile(served?.file ?? "")).toString("ascii", 0, 4)).toBe("RIFF");
    expect(await readAloud.resolve("tts-../../core.json")).toBeNull();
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

  it("the health check says when something reads aloud and there are no voices", async () => {
    const none = { engines: { bundled: false, system: [] } };
    expect((await setup(none)).readAloud.health()).toMatchObject({ state: "off", off: "not-set-up" });
    const { readAloud } = await setup({ ...none, rules: [rule("r", "!tts", "command", [step()])] });
    expect(readAloud.health()).toEqual({ state: "degraded", reason: "Read aloud: no voices" });
  });

  it("reads an alert's message after the alert without asking again, only from the amount I chose, and never a cheer's cheermotes", async () => {
    const t = await setup();
    const params = t.readAloud.action.parse(step({ minAmount: { field: "bits", min: 100 } }));
    const cheer = (bits: number) =>
      context({
        name: "Cheer alert",
        kind: "alert",
        event: { type: "twitch.cheer", payload: { bits, user: { id: "2", login: "pp", displayName: "pixel_pete" } } },
        variables: { message: "Cheer100 three hours in!" },
      });
    const small = cheer(50);
    await t.readAloud.action.run(params, small.ctx);
    expect([t.spoken, small.notes]).toEqual([[], [expect.stringContaining("Not read")]]);
    await t.readAloud.action.run(params, cheer(500).ctx);
    expect(t.spoken.map((s) => s.text)).toEqual(["three hours in!"]);
    expect(t.lane.asked).toMatchObject([{ follows: true, skipApproval: true }]);
  });

  it("marks a test run, and never says a blocked word the voice would have made by splitting a name", async () => {
    const t = await setup();
    const says = t.readAloud.action.parse(step({ read: "words", text: "{user} says hi" }));
    const test = context({ test: true, kind: "reward", name: "Say it" });
    await t.readAloud.action.run(says, test.ctx);
    expect(t.plays().at(-1)?.test).toBe(true);
    expect(test.notes).toEqual(["Test run: read it aloud on stream, marked as a test."]);
    await t.readAloud.action.run(says, context({ kind: "reward", name: "Say it", variables: { user: "darn_it" } }).ctx);
    expect(t.spoken.map((s) => s.text)).toEqual(["alexplays says hi", "it says hi"]);
  });
});

describe("read aloud voices", () => {
  it("keeps Your voices in their own folder over a restart, but no draft, and deletes the recording with the voice", async () => {
    const t = await setup();
    const draft = await t.voices.draft(fakeTone(12));
    // A draft reads as itself before it is saved (S-32 Listen).
    expect(await t.readAloud.say({ text: "Hello there", voice: draft, speed: null, where: "here" })).toMatchObject({ ok: true });
    expect(t.spoken.at(-1)).toMatchObject({ voice: draft });
    expect(t.spoken.at(-1)?.reference).toBeDefined();

    const saved = await t.readAloud.voiceSave(draft, "  Late night me ");
    await expect(t.readAloud.voiceSave(draft, "Other")).rejects.toThrow("isn't ready to save");
    const second = await t.voices.draft(fakeTone(12));
    const folder = path.join(t.dataRoot, "voices", saved.id.slice(4));
    expect((await stat(path.join(folder, "recording.wav"))).isFile()).toBe(true);
    const restarted = async () => {
      const store = createOwnVoiceStore({ dir: path.join(t.dataRoot, "voices"), now: () => 2_000, logger: silentLogger });
      await store.open();
      expect(store.has(second)).toBe(false);
      return store.list();
    };
    expect(await restarted()).toEqual([{ id: saved.id, name: "Late night me", madeAt: 1000 }]);
    await t.readAloud.voiceRename(saved.id, "Morning me");
    expect(await restarted()).toEqual([{ id: saved.id, name: "Morning me", madeAt: 1000 }]);

    await t.readAloud.saveSettings({ usualVoice: saved.id });
    await t.readAloud.voiceDelete(saved.id);
    await expect(stat(folder)).rejects.toThrow();
    // Read aloud carries on, with the first voice there is.
    expect(t.settings.get(readAloudArea).usualVoice).toBeNull();
    expect(t.readAloud.state().usualVoice?.id).toBe("fake:Stuart Bell");
  });

  it("changes only the steps that used a voice that has gone, when I keep my usual one for them", async () => {
    const t = await setup({
      rules: [
        rule("c1", "!tts", "command", [step({ voice: "fake:System Two" })]),
        rule("a1", "Cheer alert", "alert", [step(), step({ voice: "fake:System Two" })]),
        rule("x1", "Lurk", "custom", [step({ voice: "fake:Stuart Bell" })]),
      ],
    });
    expect(t.readAloud.state().gone).toEqual([]);
    t.engines.setSystem(["System One"]);
    const state = await t.readAloud.lookAgain();
    expect(state.gone).toEqual([{ id: "fake:System Two", name: "System Two", uses: [state.uses[0], state.uses[2]] }]);
    const kept = await t.readAloud.keepUsualFor("fake:System Two");
    expect(kept.gone).toEqual([]);
    expect(kept.uses.map((u) => [u.ruleId, u.voice])).toEqual([
      ["c1", null],
      ["a1", null],
      ["x1", "fake:Stuart Bell"],
    ]);
  });
});
