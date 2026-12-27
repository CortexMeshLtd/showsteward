import { describe, expect, it } from "vitest";
import { createHealthMonitor, type ObsMic, type ObsSample, type ObsWarningCode } from "./health-rules.js";

/** A quiet 60 fps OBS, streaming, polled every 2 seconds: 120 frames per poll. */
function recorder() {
  let at = Date.UTC(2026, 11, 17, 20);
  let last: ObsSample = {
    at,
    streaming: true,
    reconnecting: false,
    streamDurationMs: 0,
    streamBytes: 0,
    streamDropped: 0,
    streamTotal: 0,
    congestion: 0,
    recording: false,
    recordPaused: false,
    recordDurationMs: 0,
    cpuPercent: 10,
    memoryMb: 1400,
    diskFreeMb: 200_000,
    fps: 60,
    frameRenderMs: 0.5,
    renderSkipped: 0,
    renderTotal: 0,
    encoderSkipped: 0,
    encoderTotal: 0,
  };
  const monitor = createHealthMonitor();
  /** One poll. `lost` frames of 120 are dropped on the chosen counter; `change` overrides the rest. */
  function poll(change: Partial<ObsSample> = {}, lost: { network?: number; render?: number; encoder?: number } = {}, mics: ObsMic[] = []) {
    at += 2_000;
    last = {
      ...last,
      at,
      streamDurationMs: last.streamDurationMs + 2_000,
      streamBytes: last.streamBytes + 1_500_000, // 6000 kbps
      streamTotal: last.streamTotal + 120,
      streamDropped: last.streamDropped + (lost.network ?? 0),
      renderTotal: last.renderTotal + 120,
      renderSkipped: last.renderSkipped + (lost.render ?? 0),
      encoderTotal: last.encoderTotal + 120,
      encoderSkipped: last.encoderSkipped + (lost.encoder ?? 0),
      ...change,
    };
    return monitor.add(last, mics);
  }
  const codes = (result: { warnings: { code: ObsWarningCode }[] }): ObsWarningCode[] => result.warnings.map((w) => w.code);
  return { poll, codes, monitor };
}

describe("obs health: readings", () => {
  it("works out bitrate and the last minute's drop rates like V1", () => {
    const { poll } = recorder();
    poll();
    const { readings } = poll({}, { network: 6 });
    expect(readings).toMatchObject({ streaming: true, kbps: 6000, droppedFrames: 6, totalFrames: 240, cpuPercent: 10, diskFreeMb: 200_000 });
    expect(readings.networkDropPercent).toBeCloseTo(5); // 6 of the 120 frames since the first poll
  });

  it("forgets what came before the clock was put back, so old drops do not count for an hour", () => {
    const { poll } = recorder();
    poll();
    poll({}, { network: 60 });
    const hourAgo = Date.UTC(2026, 11, 17, 19);
    poll({ at: hourAgo });
    expect(poll({ at: hourAgo + 2_000 }).readings.networkDropPercent).toBe(0);
  });
});

describe("obs health: warnings trigger and clear", () => {
  it("dropped frames on the network: on at 1%, held until under 0.5%, off when the stream ends", () => {
    const { poll, codes } = recorder();
    expect(codes(poll({}, { network: 6 }))).toEqual([]); // one poll: nothing to compare yet
    expect(codes(poll({}, { network: 6 }))).toEqual(["network-drops"]); // 6 / 120 = 5%
    const held = poll();
    expect(codes(held)).toEqual(["network-drops"]); // 6 / 240 = 2.5%
    expect(held.warnings[0]!.message).toMatch(/^Frames are being dropped on the way to the streaming service \(2\.5% in the last minute\)/);
    for (let i = 0; i < 6; i++) poll();
    expect(codes(poll())).toEqual(["network-drops"]); // 6 / 1080 = 0.56%: under 1% but not yet under 0.5%
    poll(); // 6 / 1200 = 0.5%
    expect(codes(poll())).toEqual([]); // 6 / 1320 = 0.45%
    expect(codes(poll({}, { network: 60 }))).toEqual(["network-drops"]);
    expect(codes(poll({ streaming: false }))).toEqual([]);
  });

  it("render and encoder lag, CPU, reconnecting", () => {
    const { poll, codes } = recorder();
    poll();
    expect(codes(poll({}, { render: 10, encoder: 10 }))).toEqual(["render-lag", "encoder-lag"]); // 10 / 120 = 8.3%
    for (let i = 0; i < 30; i++) poll();
    expect(codes(poll())).toEqual([]); // the lag has left the one-minute window

    for (let i = 0; i < 4; i++) poll({ cpuPercent: 95 });
    expect(codes(poll({ cpuPercent: 95 }))).toEqual(["cpu-high"]); // five polls averaging 95%
    expect(codes(poll({ cpuPercent: 40 }))).toEqual(["cpu-high"]); // average 86%
    poll({ cpuPercent: 40 });
    poll({ cpuPercent: 40 });
    expect(codes(poll({ cpuPercent: 40 }))).toEqual([]); // average 51%

    expect(codes(poll({ reconnecting: true }))).toEqual(["reconnecting"]);
    expect(codes(poll({ reconnecting: false }))).toEqual([]);
  });

  it("low disk only while recording, with a gap between on and off; muted live mic only while streaming", () => {
    const { poll, codes, monitor } = recorder();
    expect(codes(poll({ diskFreeMb: 3_000 }))).toEqual([]); // not recording
    const low = poll({ recording: true, diskFreeMb: 3_000 });
    expect(codes(low)).toEqual(["disk-low"]);
    expect(low.warnings[0]!.message).toBe(
      "Only 2.9 GB of disk space is left for the recording. Free some space, or the recording stops when the disk is full.",
    );
    expect(codes(poll({ recording: true, diskFreeMb: 5_500 }))).toEqual(["disk-low"]);
    expect(codes(poll({ recording: true, diskFreeMb: 7_000 }))).toEqual([]);

    const mic: ObsMic = { name: "Mic/Aux", uuid: "u1", muted: true, live: true };
    expect(codes(poll({}, {}, [mic]))).toEqual(["mic-muted"]);
    expect(monitor.recheckMics([{ ...mic, muted: false }]).map((w) => w.code)).toEqual([]);
    expect(codes(poll({}, {}, [{ ...mic, live: false }]))).toEqual([]); // not in the scene on air
    expect(codes(poll({ streaming: false }, {}, [mic]))).toEqual([]);
  });
});
