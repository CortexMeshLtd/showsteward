import type { StreamEvent } from "@showsteward/protocol";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { createActionRegistry, parseActionNode, startRun } from "../engine/index.js";
import { createObs, obsArea } from "../obs/index.js";
import { createFakeObs, createFakeTime, type FakeObs } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { CHAPTER_NOT_HYBRID, createPretendObs, createRecordingControl, createReplays, registerObsSourceActions, REPLAY_BUFFER_OFF, ruleWhen } from "./index.js";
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

const streamStarted: StreamEvent = { id: "ev-1", type: "stream.started", timestamp: 0, source: "twitch", payload: {} };
const act = (action: string, params: Record<string, unknown>) => ({ type: "action", action, params });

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
