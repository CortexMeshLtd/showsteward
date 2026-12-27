import type { ObsWindowState, QueueState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { alertQueueLook, clearedText, releasedText } from "./alert-queue-format.js";
import { warningCount } from "./obs-format.js";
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
  it("says each of the Core's warnings in D-18's words, with its one button", () => {
    const state = obs({ warnings: ALL });
    const looks = Object.fromEntries(ALL.map((w) => [w.code, warningLook(w, state)]));
    expect(looks["mic-muted"]).toMatchObject({
      tone: "bad",
      icon: "micoff",
      title: "Your microphone is muted in OBS",
      text: `"Mic/Aux" is in the scene on air but muted. Viewers can't hear you.`,
      action: "unmute",
      // Only the muted microphone heard on stream is unmuted, not the one outside the scene.
      mics: [{ name: "Mic/Aux", uuid: "mic" }],
    });
    expect(looks["network-drops"]).toMatchObject({ tone: "bad", title: "Frames are being dropped (6.4%)", action: "details" });
    expect(looks["encoder-lag"]).toMatchObject({ tone: "warn", title: "The encoder is falling behind (2.1% in the last minute)", action: "details" });
    expect(looks["render-lag"]).toMatchObject({ tone: "warn", action: "details" });
    expect(looks["cpu-high"]).toMatchObject({ tone: "warn", action: "details" });
    expect(looks.reconnecting).toMatchObject({ tone: "bad", action: "details" });
    expect(looks["disk-low"]).toMatchObject({ tone: "warn", title: "Low disk space while recording", action: "dismiss" });
    expect(looks["disk-low"]!.text).toMatch(/^4\.2 GB left\./);
    // Two muted microphones on stream.
    const two = warningLook(ALL[0]!, obs({ mics: [state.mics[0]!, { ...state.mics[1]!, live: true }] }));
    expect(two.title).toBe("Your microphones are muted in OBS");
    expect(two.text).toMatch(/^"Mic\/Aux" and "Desk mic" are in the scene/);
    // Pill: any problem counts problems; otherwise warnings.
    expect(warningCount(Object.values(looks).map((l) => l.tone))).toEqual({ label: "3 problems", tone: "bad" });
    expect(warningCount(["warn"])).toEqual({ label: "1 warning", tone: "warn" });
    expect(warningCount([])).toBeNull();
  });

  it("shows warnings only while OBS is connected; a dismissed one stays away until it clears and comes back", () => {
    const disk = { code: "disk-low" as const, message: "Low." };
    const cpu = { code: "cpu-high" as const, message: "Busy." };
    expect(visibleWarnings(obs({ status: "waiting", warnings: [disk] }), new Set())).toEqual([]);
    expect(visibleWarnings(null, new Set())).toEqual([]);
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

  it("held by the panic button: only its Undo lets them go; after it, says what arrived (D-38)", () => {
    const waiting = {
      held: true,
      heldSince: 1,
      heldCounts: { total: 3, byEventType: { "twitch.follow": 2, "twitch.sub": 1 }, test: 0 },
      heldCatchUp: {
        kinds: [
          { kind: "followers" as const, count: 2 },
          { kind: "subs" as const, count: 1 },
        ],
        names: [],
        more: 0,
        events: 3,
      },
    };
    expect(alertQueueLook(queue({ ...waiting, heldBy: "panic" }), true)).toMatchObject({ held: true, heldByPanic: true, heldStrip: null });
    const after = alertQueueLook(queue({ ...waiting, heldBy: "after-panic" }), true);
    expect(after.heldByPanic).toBe(false);
    expect(after.heldStrip).toMatchObject({ title: "3 alerts arrived while panic was on", canCatchUp: true });
    expect(after.heldStrip?.detail).toBe("2 follows and 1 sub. They wait until you let them play.");
  });

  it("while held, shows D-28's strip and marks each alert Held; after a catch-up, marks what it counted", () => {
    expect(alertQueueLook(queue({ held: true }), true).heldText).toBe("Alerts are held. New ones wait until you let them play.");
    const queued = (jobId: string, label: string) => ({ ...item(jobId, label), position: 1, ageMs: 0, awaitingApproval: false, keptForNextStream: false });
    const since = new Date(2026, 11, 18, 20, 51).getTime();
    const held = queue({
      held: true,
      heldSince: since,
      heldCounts: { total: 8, byEventType: { "twitch.follow": 3 }, test: 0 },
      heldCatchUp: {
        kinds: [
          { kind: "followers", count: 3 },
          { kind: "subs", count: 2 },
          { kind: "gifted-subs", count: 5 },
          { kind: "bits", count: 500 },
        ],
        names: ["mossy_owl"],
        more: 7,
        events: 8,
      },
      queued: [queued("j1", "Kettle_Kat followed"), queued("j2", "mossy_owl followed")],
    });
    const look = alertQueueLook(held, true);
    expect(look.heldStrip).toMatchObject({
      title: "Alerts are held: 8 are waiting until you let them play",
      detail: "3 follows, 2 subs, 5 gifted subs and 500 bits. Held since 20:51.",
      main: "catch-up",
      oneByOneTime: "about 1 minute",
      menuHeading: "Alerts are held · 8 waiting",
      catchUpHint: "1 alert",
    });
    expect(look.heldItems.map((h) => h.label)).toEqual(["mossy_owl followed", "Kettle_Kat followed"]);
    // S-18 set to one by one, or fewer than 3 held: "Play them one by one" is the main button.
    expect(alertQueueLook(held, true, "one-by-one").heldStrip?.main).toBe("one-by-one");
    expect(
      alertQueueLook(
        queue({
          held: true,
          heldCounts: { total: 2, byEventType: {}, test: 0 },
          heldCatchUp: { kinds: [{ kind: "followers", count: 2 }], names: [], more: 0, events: 2 },
        }),
        true,
      ).heldStrip?.main,
    ).toBe("one-by-one");
    expect(alertQueueLook(queue({ held: true, heldCounts: { total: 3, byEventType: {}, test: 0 }, heldPastLimit: 2 }), true).heldStrip).toMatchObject({
      canCatchUp: false,
      main: "one-by-one",
    });

    const outcome = (jobId: string, label: string, kind: "played" | "caught-up", eventId = jobId) => ({
      ...item(jobId, label),
      eventId,
      outcome: kind,
      reason: null,
      at: 0,
      waitedMs: 0,
      ranMs: 10,
    });
    const after = alertQueueLook(
      queue({
        lastCatchUp: { eventId: "cu", at: 0, events: 8, summary: "3 follows, 2 subs, 5 gifted subs and 500 bits" },
        recent: [outcome("c", "Catch-up · 8 alerts", "played", "cu"), ...["a", "b", "c2", "d"].map((x) => outcome(x, x, "caught-up"))],
      }),
      true,
    );
    expect(after.recent[0]).toMatchObject({ label: "Catch-up", catchUp: "3 follows, 2 subs, 5 gifted subs and 500 bits", chip: null });
    expect(after.recent[1]).toMatchObject({ chip: "In the catch-up", outcome: "" });

    expect([clearedText(0), clearedText(1), clearedText(4)]).toEqual(["Nothing was waiting", "Cleared 1 waiting alert", "Cleared 4 waiting alerts"]);
    expect([
      releasedText({ total: 0, test: 0 }),
      releasedText({ total: 2, test: 0 }),
      releasedText({ total: 0, test: 0, caughtUp: 8, summary: "3 follows" }),
    ]).toEqual(["Alerts play again as they come in", "2 held alerts play now", "Catching up: 8 alerts in one"]);
  });
});
