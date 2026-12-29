import type { ObsRecordingActivity, StreamEvent } from "@showsteward/protocol";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { createActionRegistry, parseActionNode, startRun } from "../engine/index.js";
import { createObs, obsArea } from "../obs/index.js";
import { createFakeObs, createFakeTime, type FakeObs } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import {
  CHAPTER_NOT_HYBRID,
  CHAPTER_NOT_RECORDING,
  CHAPTER_TOO_OLD,
  createPretendObs,
  createRecordingControl,
  createReplays,
  registerObsSourceActions,
  REPLAY_BUFFER_OFF,
  ruleWhen,
} from "./index.js";
import { REPLAY_SAVED_WAIT_MS } from "./replay.js";

/** A real OBS module talking to the fake OBS, on fake time (as obs-actions.unit.test.ts). */
async function setup(change?: (fake: FakeObs) => void) {
  const time = createFakeTime();
  const fake = createFakeObs();
  fake.inputs.push(
    { name: "Game sign", uuid: "u-sign", kind: "text_gdiplus_v3", muted: false, active: true, settings: { text: "" } },
    { name: "Logo", uuid: "u-logo", kind: "image_source", muted: false, active: true, settings: { file: "C:\\Stream\\logo.png" } },
    { name: "Boss intro", uuid: "u-intro", kind: "ffmpeg_source", muted: false, active: true, settings: {} },
    { name: "Playlist", uuid: "u-vlc", kind: "vlc_source", muted: false, active: true, settings: {} },
    { name: "Game audio", uuid: "u-game", kind: "wasapi_process_output_capture", muted: false, active: true, volumeMul: 1 },
  );
  fake.inputs.find((i) => i.name === "Webcam")!.filters = [
    { name: "Red alert", kind: "color_filter_v2", enabled: false },
    { name: "Chroma key", kind: "chroma_key_filter_v2", enabled: true },
  ];
  change?.(fake);
  const settings = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas: [obsArea], fs: createMemoryFileSystem() });
  await settings.open();
  const obs = createObs({
    settings,
    secrets: createMemorySecretStore(),
    clock: time.clock,
    logger: silentLogger,
    registerSecret: () => undefined,
    socket: fake.socket,
    configFiles: { readText: () => Promise.resolve(null), listDir: () => Promise.resolve([]) },
    locations: { platform: "win32", home: "C:\\Users\\streamer" },
    processProbe: null,
    schedule: time.schedule,
  });
  await obs.start();
  await time.settle();
  let n = 0;
  const pretend = createPretendObs(time.clock);
  const recording = createRecordingControl({ obs, pretend, clock: time.clock, logger: silentLogger, schedule: time.schedule, newId: () => `id-${++n}` });
  const published: StreamEvent[] = [];
  const replays = createReplays({
    obs,
    publish: (e) => published.push(e),
    newId: () => `id-${++n}`,
    now: () => time.clock.now().getTime(),
    note: (line) => recording.note(line),
  });
  const registry = createActionRegistry();
  registerObsSourceActions(registry, obs, time.schedule);
  registry.register(recording.recordAction);
  registry.register(recording.chapterAction);
  registry.register(replays.action);
  const run = (tree: unknown, opts: { test?: boolean; rehearsal?: boolean; event?: StreamEvent; name?: string } = {}) =>
    startRun(
      { registry, clock: time.clock, schedule: time.schedule, logger: silentLogger, random: () => 0 },
      {
        runId: `run-${++n}`,
        tree: parseActionNode(tree),
        event: opts.event ?? streamStarted,
        rule: { id: "r1", name: opts.name ?? "Going live", kind: "custom" },
        test: opts.test ?? false,
        ...(opts.rehearsal ? { rehearsal: true } : {}),
        variables: { args: "Ender Dragon" },
      },
    );
  return { time, fake, obs, pretend, recording, replays, published, run };
}

/** A full path as this system writes them: on drive C on Windows, under /C on a Mac. */
const onDisk = (drive: string, ...parts: string[]) => (process.platform === "win32" ? `${drive}:\\${parts.join("\\")}` : `/${[drive, ...parts].join("/")}`);
const WINTER = onDisk("C", "Stream", "logo-winter.png");
const INTRO = onDisk("D", "Clips", "intro.mp4");

const streamStarted: StreamEvent = { id: "ev-1", type: "stream.started", timestamp: 0, source: "twitch", payload: {} };
const act = (action: string, params: Record<string, unknown>) => ({ type: "action", action, params });
const lines = (activity: ObsRecordingActivity[]) => activity.map((a) => [a.title, a.detail, a.offer]);

describe("OBS source actions (decision record 38)", () => {
  it("turn a filter on for a while, set text, change a file, restart media and fade a volume; a test run only says what it would do", async () => {
    const { time, fake, run } = await setup();
    const webcam = fake.inputs.find((i) => i.name === "Webcam")!;
    const tree = {
      type: "sequence",
      stopOnError: false,
      steps: [
        act("obs.set-filter", { source: "Webcam", filter: "Red alert", to: "on", backAfterMs: 120_000 }),
        act("obs.set-text", { source: "Game sign", text: "Boss: {args}" }),
        act("obs.set-file", { source: "Logo", file: WINTER }),
        act("obs.set-file", { source: "Boss intro", file: INTRO }),
        act("obs.media", { source: "Boss intro", do: "restart" }),
        act("obs.set-volume", { source: "Game audio", percent: 60, overMs: 1000 }),
      ],
    };
    const test = run(tree, { test: true });
    await time.advance(120_000);
    expect((await test.done).steps.map((s) => s.note)).toEqual([
      'Test run: would turn on "Red alert" on "Webcam", then turn it back after 120 s.',
      'Test run: would set "Game sign" to "Boss: Ender Dragon".',
      'Test run: would change "Logo" to "logo-winter.png".',
      'Test run: would change "Boss intro" to "intro.mp4".',
      'Test run: would restart "Boss intro" in OBS.',
      'Test run: would set "Game audio" to 60% over 1 second.',
    ]);
    expect(webcam.filters![0]!.enabled).toBe(false);

    // The rule carries on while the filter is on; it goes back by itself 2 minutes later.
    const real = run(tree);
    await time.advance(1_500);
    expect(await real.done).toMatchObject({ status: "completed", failures: [] });
    expect(webcam.filters![0]!.enabled).toBe(true);
    const sign = fake.inputs.find((i) => i.name === "Game sign")!;
    expect(sign.settings).toEqual({ text: "Boss: Ender Dragon" });
    expect(fake.inputs.find((i) => i.name === "Logo")!.settings).toEqual({ file: WINTER });
    expect(fake.inputs.find((i) => i.name === "Boss intro")!.settings).toEqual({ local_file: INTRO, is_local_file: true });
    expect(fake.inputs.find((i) => i.name === "Boss intro")!.mediaActions).toEqual(["OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART"]);
    expect(fake.inputs.find((i) => i.name === "Game audio")!.volumeMul).toBeCloseTo(0.6);
    // A fade goes through the volumes in between.
    expect(fake.requests.filter((r) => r === "SetInputVolume").length).toBe(10);
    await time.advance(120_000);
    expect(webcam.filters![0]!.enabled).toBe(false);
  });

  it("leave a filter on for good when that is asked for while a timed one waits", async () => {
    const { time, fake, run } = await setup();
    const filter = fake.inputs.find((i) => i.name === "Webcam")!.filters![0]!;
    await run(act("obs.set-filter", { source: "Webcam", filter: "Red alert", to: "on", backAfterMs: 10_000 })).done;
    await run(act("obs.set-filter", { source: "Webcam", filter: "Red alert", to: "on" })).done;
    await time.advance(11_000);
    expect(filter.enabled).toBe(true);
  });

  it("fail with plain reasons: no such filter, the wrong kind of source, and a VLC source for a file", async () => {
    const { fake, run } = await setup();
    const reasons = async (tree: unknown) => (await run(tree).done).failures.map((f) => f.reason);
    expect(await reasons(act("obs.set-filter", { source: "Webcam", filter: "Blur", to: "toggle" }))).toEqual([
      'ShowSteward could not switch the filter "Blur" on "Webcam". "Webcam" has no filter called "Blur"; it may have been renamed or removed. Choose it again in this rule.',
    ]);
    expect(await reasons(act("obs.set-text", { source: "Logo", text: "hi" }))).toEqual([
      'ShowSteward could not set the text of "Logo". "Logo" is not a text source in OBS. Choose a Text source in this rule.',
    ]);
    expect(await reasons(act("obs.set-file", { source: "Playlist", file: onDisk("C", "a.mp4") }))).toEqual([
      'ShowSteward could not change the file of "Playlist". "Playlist" is a VLC Video Source, which plays a list. Use an Image or Media Source in OBS for this step.',
    ]);
    expect(await reasons(act("obs.media", { source: "Logo", do: "play" }))).toEqual([
      'ShowSteward could not play "Logo". "Logo" is not a media source in OBS. Choose a Media Source in this rule.',
    ]);
    const logo = JSON.stringify(fake.inputs.find((i) => i.name === "Logo")!.settings);
    // Only Windows opens another computer's file by its name; to a Mac this isn't a path.
    if (process.platform === "win32")
      expect(await reasons(act("obs.set-file", { source: "Logo", file: "\\\\\\\\somebody.example\\\\share\\\\logo.png" }))).toEqual([
        'ShowSteward could not change the file of "Logo". Its file is on a computer outside your own network. Copy the file to this PC and choose it again in this rule.',
      ]);
    expect(JSON.stringify(fake.inputs.find((i) => i.name === "Logo")!.settings)).toBe(logo);
    expect(await reasons(act("obs.set-file", { source: "Logo", file: "logo.png" }))).toEqual([
      `Its settings are not valid: file must be the full path of a file on this computer, such as ${process.platform === "win32" ? WINTER : "/Users/you/Stream/logo-winter.png"}`,
    ]);
  });
});

describe("Recording from a rule (D-31)", () => {
  it("a rehearsal's, once allowed, is OBS's to say as the rehearsal's (D-47)", async () => {
    const { time, fake, pretend, recording, run } = await setup();
    const first = run(act("obs.recording", { start: true }), { rehearsal: true });
    await time.settle();
    recording.answer(recording.state().questions[0]!.id, true);
    await first.done;
    expect(fake.record.outputActive).toBe(true);
    expect([pretend.take("obs.recording.started", {}), pretend.take("obs.recording.started", {})]).toEqual([true, false]);
    const second = run(act("obs.recording", { start: false }));
    await time.settle();
    recording.answer(recording.state().questions[0]!.id, true);
    await second.done;
    expect(pretend.take("obs.recording.stopped", {})).toBe(false);
  });

  it("asks first: Allow starts it, Not now and no answer leave it, and a second question waits its turn", async () => {
    const { time, fake, recording, run } = await setup();
    const first = run(act("obs.recording", { start: true }));
    await time.settle();
    const [q] = recording.state().questions;
    expect(q).toMatchObject({ start: true, ruleName: "Going live", ruleWhen: "runs when the stream starts", expiresAt: time.clock.now().getTime() + 60_000 });
    expect(fake.record.outputActive).toBe(false);
    const second = run(act("obs.recording", { start: true }), { name: "Backup" });
    await time.settle();
    expect(recording.state().questions.map((x) => x.expiresAt === null)).toEqual([false, true]);

    // Not now on the first: the second shows, with its own 60 seconds from now.
    await time.advance(10_000);
    expect(recording.answer(q!.id, false)).toEqual({ ok: true, message: "Not done." });
    await first.done;
    expect(recording.state().questions[0]).toMatchObject({ ruleName: "Backup", expiresAt: time.clock.now().getTime() + 60_000 });
    await time.advance(60_000);
    expect((await second.done).status).toBe("completed");
    expect(fake.record.outputActive).toBe(false);
    expect(recording.answer(q!.id, true).ok).toBe(false);

    const third = run(act("obs.recording", { start: true }));
    await time.settle();
    recording.answer(recording.state().questions[0]!.id, true);
    await third.done;
    expect(fake.record.outputActive).toBe(true);

    // Already recording: nothing is asked.
    await run(act("obs.recording", { start: true })).done;
    expect(recording.state().questions).toEqual([]);

    expect(lines(recording.state().activity)).toEqual([
      ['"Going live" asked to start recording, but OBS was already recording, so nothing was asked', null, null],
      ["Recording started", 'you allowed "Going live"', null],
      ["Recording not started", 'no answer to "Backup" in 60 seconds', "start"],
      ["Recording not started", 'you chose Not now for "Going live"', "start"],
    ]);
  });

  it("does not ask for the streamer's own press, says why OBS refused, and never runs in a test run", async () => {
    const { fake, recording, run } = await setup((f) => (f.record.startFails = "The recording folder can't be written to."));
    const test = await run(act("obs.recording", { start: true }), { test: true }).done;
    expect(test.steps[0]?.note).toBe("Test run: would ask you on the dashboard to start recording in OBS.");
    await expect(recording.press(true)).rejects.toThrow(/^ShowSteward could not start recording\./);
    fake.record.startFails = null;
    await recording.press(true);
    expect(fake.record.outputActive).toBe(true);
    await expect(recording.press(true)).rejects.toThrow("OBS is already recording.");
    expect(lines(recording.state().activity)).toEqual([
      ["Recording started", "you pressed Start recording", null],
      ["Recording didn't start", "OBS says the recording folder can't be written to", null],
    ]);
    expect(recording.state().questions).toEqual([]);
  });

  it("stops asking when the rule is cancelled, and words the trigger plainly", async () => {
    const { time, recording, run } = await setup();
    const going = run(act("obs.recording", { start: true }));
    await time.settle();
    going.cancel();
    await going.done;
    expect(recording.state().questions).toEqual([]);
    const command: StreamEvent = { id: "e", type: "chat.command", timestamp: 0, source: "twitch", payload: { command: "boss" } };
    expect(ruleWhen(command)).toBe("runs when someone types !boss");
    expect(ruleWhen({ ...command, type: "twitch.raid" }, "Someone raids")).toBe('runs on "Someone raids"');
  });

  it("adds chapters without asking, only while recording as Hybrid MP4 with a new enough OBS", async () => {
    const { time, fake, recording, run } = await setup();
    const chapter = act("obs.chapter", { name: "Boss: {args}" });
    expect((await run(chapter).done).failures[0]?.reason).toBe(`ShowSteward could not add the chapter. ${CHAPTER_NOT_RECORDING}`);
    fake.setRecording(true);
    await time.settle();
    await run(chapter).done;
    expect(fake.record.chapters).toEqual(["Boss: Ender Dragon"]);
    fake.record.format = "mkv";
    expect((await run(chapter).done).failures[0]?.reason).toBe(`ShowSteward could not add the chapter. ${CHAPTER_NOT_HYBRID}`);
    expect(recording.state().questions).toEqual([]);
    expect(lines(recording.state().activity).slice(0, 2)).toEqual([
      ['Chapter "Boss: Ender Dragon" not added', CHAPTER_NOT_HYBRID, null],
      ['Chapter "Boss: Ender Dragon" added to the recording', 'from "Going live"', null],
    ]);
  });

  it("gives the real reason when OBS is not there, not the recording format", async () => {
    const { time, fake, run } = await setup();
    fake.setRecording(true);
    await time.settle();
    // OBS closes just as it is asked for the chapter.
    Object.defineProperty(fake.record, "format", { get: () => (fake.quit(), "mkv") });
    const going = run(act("obs.chapter", { name: "Boss" }));
    await time.settle();
    const reason = (await going.done).failures[0]?.reason;
    expect(reason).toMatch(/^ShowSteward could not add the chapter\. .*OBS/);
    expect(reason).not.toContain(CHAPTER_NOT_HYBRID);
  });

  it("says OBS is too old for chapters", async () => {
    const { time, fake, run } = await setup((f) => (f.webSocketVersion = "5.4.2"));
    fake.setRecording(true);
    await time.settle();
    expect((await run(act("obs.chapter", { name: "" })).done).failures[0]?.reason).toBe(`ShowSteward could not add the chapter. ${CHAPTER_TOO_OLD}`);
  });
});

describe("Instant replay (O-14)", () => {
  it("says plainly when the replay buffer is off, a format the overlay can't play, or a file it can't read; serves nothing else", async () => {
    const { time, fake, recording, replays, published, run } = await setup();
    const replay = act("obs.replay", {});
    expect((await run(replay).done).failures[0]?.reason).toBe(REPLAY_BUFFER_OFF);

    fake.replayBuffer.active = true;
    fake.replayBuffer.nextPath = onDisk("C", "Videos", "Replay.flv");
    expect((await run(replay).done).failures[0]?.reason).toMatch(/^OBS saved the replay as a \.flv file, which the overlay can't play\./);

    // No ReplayBufferSaved event: ShowSteward asks OBS where it saved it.
    fake.replayBuffer.sendsSavedEvent = false;
    fake.replayBuffer.nextPath = onDisk("Z", "nowhere", "Replay 2026-12-18.mp4");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    const going = run(replay);
    await time.settle();
    expect(fake.requests).toContain("SaveReplayBuffer");
    expect(fake.requests).not.toContain("GetLastReplayBufferReplay");
    vi.advanceTimersByTime(REPLAY_SAVED_WAIT_MS);
    expect((await going.done).failures[0]?.reason).toBe("ShowSteward can't read the replay OBS saved (Replay 2026-12-18.mp4). Check OBS's recording folder.");
    expect(fake.requests).toContain("GetLastReplayBufferReplay");

    // Only saving: no file is read and nothing plays.
    const saving = run(act("obs.replay", { play: false }));
    await time.settle();
    vi.advanceTimersByTime(REPLAY_SAVED_WAIT_MS);
    expect((await saving.done).steps[0]?.note).toBe('Saved the replay as "Replay 2026-12-18.mp4".');
    expect(published).toEqual([]);
    expect(await replays.resolve("replay-00000000-0000-4000-8000-000000000000")).toBeNull();
    expect(await replays.resolve("../secret.txt")).toBeNull();
    expect(recording.state().activity.map((a) => [a.title, a.outcome])).toEqual([
      ["Replay saved", "done"],
      ["Replay saved but not played", "failed"],
      ["Replay saved but not played", "failed"],
      ["Replay not saved", "failed"],
    ]);
  });
});
