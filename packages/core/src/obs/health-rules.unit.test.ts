import { describe, expect, it } from "vitest";
import { createHealthMonitor, losingFrames, type ObsMic, type ObsSample, type ObsWarningCode } from "./health-rules.js";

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
  return { poll, codes };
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
  it("warns of a full disk only while recording to it, and of the processor only when it stays busy", () => {
    const { poll, codes } = recorder();
    expect(codes(poll({ diskFreeMb: 3_000 }))).toEqual([]);
    expect(codes(poll({ recording: true, diskFreeMb: 3_000 }))).toEqual(["disk-low"]);
    poll({ recording: false });
    expect(codes(poll({ cpuPercent: 95 }))).toEqual([]);
    for (let i = 0; i < 3; i++) poll({ cpuPercent: 95 });
    expect(codes(poll({ cpuPercent: 95 }))).toEqual(["cpu-high"]);
  });

  it("says frames are being lost for any of the three ways OBS loses them, and for nothing else", () => {
    const warned = (...codes: ObsWarningCode[]) => losingFrames(codes.map((code) => ({ code, message: "" })));
    expect([warned("network-drops"), warned("render-lag"), warned("mic-muted", "encoder-lag")]).toEqual([true, true, true]);
    expect([warned(), warned("cpu-high", "disk-low", "reconnecting", "mic-muted")]).toEqual([false, false]);
  });
});
