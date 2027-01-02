import type { ObsWindowState, QueueState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { alertQueueLook } from "./alert-queue-format.js";
import { keepDismissed, newWarningsSpoken, visibleWarnings, warningLook } from "./stream-warnings.js";

const readings = {
  streaming: true,
  reconnecting: false,
  streamDurationMs: 0,
  kbps: 3000,
  congestion: 0,
  droppedFrames: 900,
  totalFrames: 14_000,
  recording: true,
  recordPaused: false,
  recordDurationMs: 0,
  cpuPercent: 91,
  memoryMb: 900,
  diskFreeMb: 4300,
  fps: 60,
  frameRenderMs: 4,
  networkDropPercent: 6.4,
  renderLagPercent: 1.8,
  encoderLagPercent: 2.1,
};

const obs = (over: Partial<ObsWindowState>): ObsWindowState => ({
  status: "connected",
  problem: null,
  versionWarning: null,
  version: { obs: "33.0.3", webSocket: "5.7.6", rpc: 1 },
  connection: null,
  nextAttemptAt: null,
  scenes: [],
  currentScene: null,
  readings,
  mics: [
    { name: "Mic/Aux", uuid: "mic", muted: true, live: true },
    { name: "Desk mic", uuid: "desk", muted: true, live: false },
  ],
  warnings: [],
  available: true,
  unavailableReason: null,
  ...over,
});

const ALL = (["mic-muted", "network-drops", "encoder-lag", "render-lag", "cpu-high", "disk-low", "reconnecting"] as const).map((code) => ({
  code,
  message: `Core says ${code}.`,
}));

describe("stream warnings (D-18)", () => {
  it("puts the figure in the words, and names both of two muted microphones", () => {
    const state = obs({ warnings: ALL });
    const looks = Object.fromEntries(ALL.map((w) => [w.code, warningLook(w, state)]));
    expect(looks["network-drops"]).toMatchObject({ tone: "bad", title: "Frames are being dropped (6.4%)", action: "details" });
    expect(looks["encoder-lag"]).toMatchObject({ tone: "warn", title: "The encoder is falling behind (2.1% in the last minute)", action: "details" });
    // Two muted microphones on stream.
    const two = warningLook(ALL[0]!, obs({ mics: [state.mics[0]!, { ...state.mics[1]!, live: true }] }));
    expect(two.title).toBe("Your microphones are muted in OBS");
    expect(two.text).toMatch(/^"Mic\/Aux" and "Desk mic" are in the scene/);
  });

  it("unmutes only the muted microphone viewers hear, not one outside the scene on air", () => {
    expect(warningLook(ALL[0]!, obs({ warnings: ALL })).mics).toEqual([{ name: "Mic/Aux", uuid: "mic" }]);
  });

  it("keeps D-18's order; a dismissed one stays away until it clears and comes back", () => {
    const disk = { code: "disk-low" as const, message: "Low." };
    const cpu = { code: "cpu-high" as const, message: "Busy." };
    // D-18's order, whatever order the Core sends them in.
    expect(visibleWarnings(obs({ warnings: [...ALL].reverse() }), new Set()).map((w) => w.code)).toEqual([
      "mic-muted",
      "reconnecting",
      "network-drops",
      "encoder-lag",
      "render-lag",
      "cpu-high",
      "disk-low",
    ]);
    const dismissed = new Set(["disk-low"] as const);
    expect(visibleWarnings(obs({ warnings: [disk, cpu] }), dismissed).map((w) => w.code)).toEqual(["cpu-high"]);
    // Still active: kept (the same set, so nothing re-renders).
    expect(keepDismissed(dismissed, obs({ warnings: [disk] }))).toBe(dismissed);
    // Cleared: forgotten, so it shows again next time.
    expect([...keepDismissed(dismissed, obs({ warnings: [cpu] }))]).toEqual([]);

    // A screen reader hears a warning when it appears, without the figures that change.
    const looks = visibleWarnings(obs({ warnings: [ALL[1]!, cpu] }), new Set());
    expect(newWarningsSpoken([], looks)).toBe("Stream warnings: Frames are being dropped. OBS is using a lot of the processor.");
    expect(newWarningsSpoken(["network-drops", "cpu-high"], looks)).toBe("");
  });
});

const item = (jobId: string, label: string, over: Record<string, unknown> = {}) => ({
  jobId,
  ruleId: "r",
  ruleName: "Follow",
  ruleKind: "alert" as const,
  eventId: "e",
  eventType: "twitch.follow",
  label,
  test: false,
  priority: 0,
  ...over,
});

const queue = (over: Record<string, unknown>): QueueState => ({
  at: 0,
  stopped: false,
  live: true,
  lanes: [
    {
      id: "alerts",
      label: "Alerts",
      mode: "one-at-a-time",
      paused: false,
      held: false,
      heldBy: null,
      heldCounts: { total: 0, byEventType: {}, test: 0 },
      heldSince: null,
      heldCatchUp: null,
      heldApart: 0,
      heldPastLimit: 0,
      lastCatchUp: null,
      running: [],
      queued: [],
      recent: [],
      ...over,
    },
  ],
});

describe("alert queue controls (D-20)", () => {
  it("offers nothing to let held alerts go while panic holds them, and offers first what Taking turns is set to", () => {
    const waiting = {
      held: true,
      heldSince: 1,
      heldCounts: { total: 3, byEventType: { "twitch.follow": 3 }, test: 0 },
      heldCatchUp: { kinds: [{ kind: "followers", count: 3 }], names: [], more: 0, events: 3 },
    };
    expect(alertQueueLook(queue({ ...waiting, heldBy: "panic" }), true)).toMatchObject({ heldByPanic: true, heldStrip: null });
    expect(alertQueueLook(queue(waiting), true).heldStrip?.main).toBe("catch-up");
    expect(alertQueueLook(queue(waiting), true, "one-by-one").heldStrip?.main).toBe("one-by-one");
  });

  it("says what is playing and waiting, and lists approvals and recent alerts for Replay", () => {
    expect(alertQueueLook(null, true)).toMatchObject({ known: false, canSkip: false, canClear: false });
    const idle = alertQueueLook(queue({}), true);
    expect(idle).toMatchObject({ known: true, playing: null, waitingLabel: null, canSkip: false, canClear: false });

    const queued = (jobId: string, label: string, awaitingApproval = false) => ({
      ...item(jobId, label),
      position: 1,
      ageMs: 0,
      awaitingApproval,
      keptForNextStream: false,
    });
    const busy = alertQueueLook(
      queue({
        paused: true,
        running: [{ ...item("j1", "alexplays gifted 5"), startedAt: 0, runningMs: 0 }],
        queued: [queued("j2", "mossy_owl followed"), queued("j3", "Rookwood cheered 500", true), ...["a", "b", "c", "d"].map((x) => queued(x, x, true))],
        recent: Array.from({ length: 8 }, (_, i) => ({
          ...item(`r${i}`, `follow ${i}`, { test: i === 0 }),
          outcome: i === 1 ? "skipped" : "played",
          reason: null,
          at: 1000 * i,
          waitedMs: 0,
          ranMs: 10,
        })),
      }),
      true,
    );
    // The background service is gone: what was playing is not "Playing" any more, and no button works.
    expect(alertQueueLook(queue({ paused: true, running: [{ ...item("j1", "alexplays gifted 5"), startedAt: 0, runningMs: 0 }] }), false)).toMatchObject({
      known: false,
      playing: null,
      paused: false,
      canSkip: false,
    });
    expect(busy).toMatchObject({ playing: "alexplays gifted 5", waitingLabel: "6 waiting", paused: true, canSkip: true, canClear: true, moreApprovals: 2 });
    expect(busy.approvals.map((a) => a.label)).toEqual(["Rookwood cheered 500", "a", "b"]);
    expect(busy.recent).toHaveLength(5);
    expect(busy.recent.slice(0, 2).map((r) => r.outcome)).toEqual(["Test · Played", "Skipped"]);
  });
});
