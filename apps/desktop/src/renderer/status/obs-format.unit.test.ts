import type { ObsWindowState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  detailTiles,
  micLine,
  obsCardLook,
  obsNeverFound,
  obsPanelChip,
  percent,
  recordChip,
  sourcesLine,
  stopwatch,
  streamChip,
  summaryLine,
  type ObsSourcesPlan,
} from "./obs-format.js";

const state = (over: Partial<ObsWindowState>): ObsWindowState => ({
  status: "connected",
  problem: null,
  versionWarning: null,
  version: { obs: "33.0.3", webSocket: "5.7.6", rpc: 1 },
  connection: { port: 4455, passwordSource: "none", settingsFound: true, install: "standard" },
  nextAttemptAt: null,
  scenes: [],
  currentScene: null,
  readings: null,
  mics: [],
  warnings: [],
  available: true,
  unavailableReason: null,
  ...over,
});

const readings = {
  streaming: false,
  reconnecting: false,
  streamDurationMs: 0,
  kbps: 0,
  congestion: 0,
  droppedFrames: 0,
  totalFrames: 0,
  recording: false,
  recordPaused: false,
  recordDurationMs: 0,
  cpuPercent: 3,
  memoryMb: 900,
  diskFreeMb: null,
  fps: 60,
  frameRenderMs: 0.4,
  networkDropPercent: 0,
  renderLagPercent: 0,
  encoderLagPercent: 0,
};
const problem = (code: NonNullable<ObsWindowState["problem"]>["code"], message: string) => ({ code, message, fix: "Do this." });

describe("OBS card wording", () => {
  it("being closed is no news only where no OBS has ever been found", () => {
    const closed = state({ status: "waiting", version: null, problem: problem("not-running", "OBS is not open.") });
    expect(obsNeverFound(closed)).toBe(true);
    expect(obsNeverFound({ ...closed, foundBefore: true })).toBe(false);
    expect(obsNeverFound({ ...closed, problem: problem("wrong-password", "OBS refused the password.") })).toBe(false);
    expect(obsNeverFound(state({}))).toBe(false);
    expect(obsNeverFound(null)).toBe(false);
  });

  it("says plainly what is happening, with one next step and the password field only for password problems", () => {
    expect(
      obsCardLook(state({ available: false, status: "off", version: null, unavailableReason: "OBS control is switched off in this copy of ShowSteward." })),
    ).toMatchObject({
      title: "OBS control is off",
      text: "OBS control is switched off in this copy of ShowSteward.",
      action: null,
    });
    expect(obsCardLook(state({ status: "off", version: null }))).toMatchObject({
      title: "Not connecting to OBS",
      action: { kind: "switch-on", label: "Connect to OBS" },
    });
    expect(obsCardLook(state({ status: "connecting", version: null }))).toMatchObject({ title: "Connecting to OBS…", busy: true, action: null });

    const closed = obsCardLook(state({ status: "waiting", version: null, problem: problem("not-running", "OBS is not open.") }));
    expect(closed).toMatchObject({
      title: "OBS is not open.",
      text: "Do this.",
      tone: "neutral",
      action: { kind: "retry", label: "Try now" },
      askPassword: false,
    });
    for (const code of ["password-needed", "wrong-password"] as const) {
      expect(obsCardLook(state({ status: "waiting", version: null, problem: problem(code, "OBS asks for a password.") })), code).toMatchObject({
        tone: "warn",
        askPassword: true,
      });
    }
    expect(
      obsCardLook(state({ status: "waiting", version: null, problem: problem("too-old", "Your OBS is too old. Update OBS to use ShowSteward.") })),
    ).toMatchObject({ tone: "warn", askPassword: false });
  });

  it("when connected, gives the version, the OBS 32 warning and the scene on air", () => {
    const fine = obsCardLook(state({ readings, currentScene: { name: "Gameplay", uuid: "u1" }, scenes: [{ name: "Gameplay", uuid: "u1" }] }));
    expect(fine).toMatchObject({ title: "Connected to OBS 33.0.3", tone: "good", currentScene: "Gameplay", versionWarning: null, text: "" });
    expect(obsCardLook(state({ scenes: [] })).text).toBe("OBS has no scenes yet.");
    const old = obsCardLook(
      state({
        version: { obs: "32.0.4", webSocket: "5.6.3", rpc: 1 },
        versionWarning: "You are on OBS 32. Some things may not work. Updating OBS is recommended.",
      }),
    );
    expect(old).toMatchObject({
      title: "Connected to OBS 32.0.4",
      tone: "warn",
      versionWarning: "You are on OBS 32. Some things may not work. Updating OBS is recommended.",
    });
  });
});

describe("OBS panel (D-17)", () => {
  it("heads the panel with a state chip, and the stream and REC timers that keep counting between messages", () => {
    expect(obsPanelChip(state({}), true)).toEqual({ label: "Healthy", tone: "good" });
    // One warning is named (UX-034); more are counted.
    expect(obsPanelChip(state({ warnings: [{ code: "render-lag", message: "x" }] }), true)).toEqual({ label: "Render lag", tone: "warn" });
    expect(obsPanelChip(state({ warnings: [{ code: "mic-muted", message: "x" }] }), true)).toEqual({ label: "Mic muted", tone: "bad" });
    expect(
      obsPanelChip(
        state({
          warnings: [
            { code: "mic-muted", message: "x" },
            { code: "network-drops", message: "y" },
            { code: "cpu-high", message: "z" },
          ],
        }),
        true,
      ),
    ).toEqual({ label: "2 problems", tone: "bad" });
    expect(obsPanelChip(state({ status: "waiting", problem: problem("not-running", "OBS is not open.") }), true).label).toBe("Not found");
    expect(obsPanelChip(state({ status: "waiting", problem: problem("wrong-password", "Wrong.") }), true).tone).toBe("warn");
    expect(obsPanelChip(state({ available: false, status: "off" }), true).label).toBe("Off");
    expect(obsPanelChip(state({}), false)).toEqual({ label: "Not known", tone: "neutral" });

    expect([stopwatch(0), stopwatch(58 * 60_000 + 12_000), stopwatch(3 * 3_600_000 + 5_000)]).toEqual(["0:00:00", "0:58:12", "3:00:05"]);
    expect(recordChip(readings, 0)).toBeNull();
    expect(recordChip({ ...readings, recording: true, recordDurationMs: 58 * 60_000 }, 12_000)).toEqual({ label: "REC", time: "0:58:12", tone: "bad" });
    // Paused: the time stands still.
    expect(recordChip({ ...readings, recording: true, recordPaused: true, recordDurationMs: 60_000 }, 30_000)).toEqual({
      label: "REC paused",
      time: "0:01:00",
      tone: "warn",
    });
    expect(streamChip(readings, 0)).toBeNull();
    expect(streamChip({ ...readings, streaming: true, streamDurationMs: 1_000 }, 2_000)).toEqual({ label: "Streaming", time: "0:00:03", tone: "accent" });
    expect(streamChip({ ...readings, streaming: true, reconnecting: true }, 0)).toMatchObject({ label: "Reconnecting", tone: "warn" });
  });

  it("Details: six figures, coloured when the Core warns, then the mic and ShowSteward's source", () => {
    const live = {
      ...readings,
      streaming: true,
      kbps: 5980,
      droppedFrames: 41,
      networkDropPercent: 0.1,
      cpuPercent: 6.24,
      memoryMb: 812,
      fps: 60,
      frameRenderMs: 4.1,
      renderLagPercent: 1.8,
    };
    expect(detailTiles(live, [{ code: "render-lag", message: "x" }])).toEqual([
      { label: "Bitrate", value: "5,980", note: "kbps", tone: "neutral" },
      { label: "Dropped", value: "0.1%", note: "41 frames", tone: "neutral" },
      { label: "FPS", value: "60", note: "4.1 ms a frame", tone: "neutral" },
      { label: "CPU", value: "6.2%", note: "812 MB memory", tone: "neutral" },
      { label: "Encoder lag", value: "0%", note: "last minute", tone: "neutral" },
      { label: "Render lag", value: "1.8%", note: "last minute", tone: "warn" },
    ]);
    const offAir = detailTiles(readings, [{ code: "network-drops", message: "x" }]);
    expect(offAir.slice(0, 2).map((t) => [t.value, t.note])).toEqual([
      ["–", "Not streaming"],
      ["–", "Not streaming"],
    ]);
    expect(offAir[1]!.tone).toBe("bad");
    expect([percent(0), percent(0.04), percent(12.46)]).toEqual(["0%", "0%", "12.5%"]);

    expect(micLine([])).toEqual({ text: "No microphone found in OBS", tone: "neutral" });
    expect(micLine([{ name: "Mic/Aux", uuid: "m", muted: false, live: false }]).text).toBe("No microphone in the scene on air");
    expect(
      micLine([
        { name: "Mic/Aux", uuid: "m", muted: false, live: true },
        { name: "Headset", uuid: "h", muted: true, live: true },
      ]),
    ).toEqual({ text: '"Mic/Aux" live, "Headset" muted', tone: "bad" });
    // The mixer keeps it out of the scene on air: it isn't live, and being muted as well is no fault.
    expect(micLine([{ name: "Mic/Aux", uuid: "m", muted: true, live: false, notInScene: true }])).toEqual({
      text: '"Mic/Aux" not in this scene',
      tone: "neutral",
    });

    const plan = (status: "missing" | "ok" | "needs-repair" | "name-taken", contains: boolean): ObsSourcesPlan => ({
      ok: true,
      error: null,
      overlayUrl: "http://127.0.0.1:8787/overlay/",
      canvas: { width: 1920, height: 1080 },
      source: {
        status,
        name: "ShowSteward Overlay",
        uuid: "src",
        seen: null,
        changes: [],
        message: status === "name-taken" ? "Another source has that name." : null,
      },
      scenes: [{ sceneName: "Gameplay", sceneUuid: "u1", contains }],
    });
    expect(sourcesLine(null, "u1").text).toMatch(/Checking/);
    expect(sourcesLine("failed", "u1")).toMatchObject({ tone: "warn", canAdd: false });
    expect(sourcesLine(plan("ok", true), "u1")).toEqual({ text: '"ShowSteward Overlay" connected', tone: "good", canAdd: false });
    expect(sourcesLine(plan("ok", false), "u1")).toEqual({ text: '"ShowSteward Overlay" is not in the scene on air', tone: "warn", canAdd: true });
    const hidden = plan("ok", true);
    expect(sourcesLine({ ...hidden, scenes: hidden.scenes.map((s) => ({ ...s, hidden: true })) }, "u1")).toMatchObject({
      text: expect.stringContaining("is hidden in this scene") as unknown,
      tone: "warn",
      canAdd: false,
    });
    expect(sourcesLine(plan("missing", false), "u1")).toMatchObject({ canAdd: true });
    expect(sourcesLine(plan("needs-repair", true), "u1")).toMatchObject({ text: '"ShowSteward Overlay" needs fixing', canAdd: true });
    expect(sourcesLine(plan("name-taken", false), "u1")).toEqual({ text: "Another source has that name.", tone: "warn", canAdd: false });
  });
});

describe("the OBS panel's summary line (UX-042)", () => {
  it("names the stream's time, dropped frames, fps and CPU while streaming", () => {
    expect(summaryLine({ ...readings, streaming: true, streamDurationMs: 4_504_000, networkDropPercent: 0 }, 0)).toBe(
      "Streaming 1:15:04 · 0% dropped · 60 fps · CPU 3%",
    );
  });
  it("says Not streaming, and leaves dropped frames out, when OBS isn't streaming", () => {
    expect(summaryLine(readings, 0)).toBe("Not streaming · 60 fps · CPU 3%");
  });
});
