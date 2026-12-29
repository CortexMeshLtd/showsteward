import { afterEach, describe, expect, it, vi } from "vitest";
import { silentLogger } from "../ports/index.js";
import { until } from "../ports/testing.js";
import {
  formatMediaDoLine,
  formatMediaLine,
  formatMusicLine,
  formatNotifyLine,
  formatStatusLine,
  liveHeading,
  parseMediaLine,
  parseTrayCommand,
  trayStatusFrom,
} from "./protocol.js";
import { ALIVE_MS, createTray, type HelperProcess, type Tray, type TrayDeps } from "./tray.js";

interface FakeHelper extends HelperProcess {
  sent: string[];
  /** How often it heard `alive`, which is left out of `sent`. */
  alive: number;
  inputClosed: boolean;
  killed: boolean;
  say(line: string): void;
  exit(code: number | null): void;
}

function fakeHelper(pid: number): FakeHelper {
  const lineListeners: ((line: string) => void)[] = [];
  const exitListeners: ((code: number | null) => void)[] = [];
  const helper: FakeHelper = {
    pid,
    sent: [],
    alive: 0,
    inputClosed: false,
    killed: false,
    send: (text) => (text === "alive\n" ? helper.alive++ : helper.sent.push(text)),
    closeInput: () => (helper.inputClosed = true),
    kill: () => (helper.killed = true),
    onLine: (listener) => lineListeners.push(listener),
    onExit: (listener) => exitListeners.push(listener),
    say: (line) => lineListeners.forEach((listener) => listener(line)),
    exit: (code) => exitListeners.forEach((listener) => listener(code)),
  };
  return helper;
}

const made: Tray[] = [];

function setup(extra: Partial<TrayDeps> = {}) {
  const helpers: FakeHelper[] = [];
  const calls: string[] = [];
  const tray = createTray({
    helper: { command: "tray-helper.exe" },
    logger: silentLogger,
    onOpen: () => calls.push("open"),
    onQuit: () => calls.push("quit"),
    onStudio: () => calls.push("studio"),
    onCompact: () => calls.push("compact"),
    onPauseAlerts: (paused) => calls.push(paused ? "pause alerts" : "resume alerts"),
    onPauseMusic: (paused) => calls.push(paused ? "pause music" : "play music"),
    spawn: () => {
      const helper = fakeHelper(100 + helpers.length);
      helpers.push(helper);
      return helper;
    },
    restarts: { max: 2, windowMs: 60_000, delayMs: 1_000 },
    stopTimeoutMs: 500,
    ...extra,
  });
  made.push(tray);
  return { tray, helpers, calls };
}

afterEach(() => {
  // Ends its "alive" every few seconds, which would go on in the next file.
  for (const tray of made.splice(0)) tray.stopping();
  vi.useRealTimers();
});

describe("tray helper protocol", () => {
  it("parses the helper's commands, writes one clean status line, and words the status from health", () => {
    expect(["open", " quit\r", "ready", "Open", "rm -rf", ""].map(parseTrayCommand)).toEqual(["open", "quit", "ready", null, null, null]);
    expect(formatStatusLine({ state: "failed", text: "line one\nline two\u0007" })).toBe("status failed line one line two\n");
    expect(formatStatusLine({ state: "ok", text: "x".repeat(300) })).toMatch(/^status ok x{99}…\n$/);

    const overlay = { host: "127.0.0.1", port: 4800, requestedPort: 4800, moved: false };
    const check = (state: "ok" | "degraded" | "failed", reason: string) => ({ name: "overlay", state, reason });
    expect(trayStatusFrom({ overall: "ok", checks: [check("ok", "fine")], checkedAt: 0 }, overlay)).toEqual({
      state: "ok",
      text: "Running · overlays on port 4800",
    });
    expect(trayStatusFrom({ overall: "failed", checks: [check("degraded", "meh"), check("failed", "No free port.")], checkedAt: 0 }, null)).toEqual({
      state: "failed",
      text: "Problem: No free port.",
    });
  });
});

describe("tray menu (D-26) and notifications (X-08)", () => {
  it("words the live heading, sends notifications on one line, and acts on Open Studio and Pause alerts", () => {
    expect(liveHeading(null, 0)).toEqual({ live: false, text: "" });
    expect(liveHeading(0, (60 + 42) * 60_000 + 59_000)).toEqual({ live: true, text: "live 1:42" });
    expect(formatNotifyLine("Frames\nare dropping", "6%\tof frames", true)).toBe("notify sound Frames are dropping\t6% of frames\n");
    expect(formatNotifyLine("", "", false)).toBe("notify silent ShowSteward\t\n");

    const { tray, helpers, calls } = setup();
    tray.setLive({ live: true, text: "live 0:05" });
    tray.setAlertsPaused(true);
    tray.start();
    const helper = helpers[0]!;
    expect(helper.sent).toEqual(expect.arrayContaining(["live on live 0:05\n", "alerts paused\n"]));
    tray.notify("Lost the connection to OBS", "ShowSteward keeps trying.", false);
    expect(helper.sent.at(-1)).toBe("notify silent Lost the connection to OBS\tShowSteward keeps trying.\n");
    for (const line of ["studio", "compact", "pause-alerts", "resume-alerts"]) helper.say(line);
    expect(calls).toEqual(["studio", "compact", "pause alerts", "resume alerts"]);
  });
});

describe("tray menu (D-26): Pause music", () => {
  it("says the track and whether it plays, once for each change and again after a restart, and acts on both", () => {
    vi.useFakeTimers();
    expect(formatMusicLine(null)).toBe("music none\n");
    expect(formatMusicLine({ playing: false, title: "Ash\nand Juniper" })).toBe("music paused Ash and Juniper\n");
    expect(formatMusicLine({ playing: true, title: "x".repeat(90) })).toMatch(/^music playing x{39}…\n$/);

    const { tray, helpers, calls } = setup();
    tray.setMusic({ playing: true, title: "Paperweight Waltz" });
    tray.start();
    tray.setMusic({ playing: true, title: "Paperweight Waltz" });
    tray.setMusic({ playing: false, title: "Paperweight Waltz" });
    expect(helpers[0]!.sent).toEqual(["music playing Paperweight Waltz\n", "music paused Paperweight Waltz\n"]);
    for (const line of ["pause-music", "play-music"]) helpers[0]!.say(line);
    expect(calls).toEqual(["pause music", "play music"]);

    helpers[0]!.exit(1);
    vi.advanceTimersByTime(1_000);
    expect(helpers[1]!.sent).toEqual(["music paused Paperweight Waltz\n"]);
  });
});

describe("tray supervisor", () => {
  it("sends the status, acts on open and quit, and ignores anything else", () => {
    const { tray, helpers, calls } = setup();
    tray.setStatus({ state: "ok", text: "Running" });
    tray.start();
    const helper = helpers[0]!;
    expect(helper.sent).toEqual(["status ok Running\n"]);
    tray.setStatus({ state: "degraded", text: "Settings restored" });
    expect(helper.sent.at(-1)).toBe("status degraded Settings restored\n");

    for (const line of ["ready", "open", "something new", "quit"]) helper.say(line);
    expect(calls).toEqual(["open", "quit"]);
  });

  it("restarts a helper that dies, up to the cap, then gives up and reports it in health", () => {
    vi.useFakeTimers();
    const { tray, helpers } = setup();
    tray.setStatus({ state: "ok", text: "Running" });
    tray.start();

    helpers[0]!.exit(1);
    expect(tray.health().state).toBe("degraded");
    vi.advanceTimersByTime(1_000);
    expect(helpers).toHaveLength(2);
    expect(helpers[1]!.sent).toEqual(["status ok Running\n"]); // the new icon gets the current status at once
    expect(tray.health().state).toBe("ok");

    helpers[1]!.exit(1);
    vi.advanceTimersByTime(1_000);
    helpers[2]!.exit(1); // third exit inside the window: the cap of 2 restarts is spent
    vi.advanceTimersByTime(10_000);
    expect(helpers).toHaveLength(3);
    expect(tray.health()).toEqual({ state: "degraded", reason: expect.stringContaining("not restarted") as unknown });
  });

  it("tells the helper every few seconds that it is there, a new one too, until it says that it is stopping (FIXC3-5)", () => {
    vi.useFakeTimers();
    const { tray, helpers } = setup();
    tray.start();
    vi.advanceTimersByTime(4 * ALIVE_MS);
    expect(helpers[0]!.alive).toBe(5);
    helpers[0]!.exit(1);
    vi.advanceTimersByTime(1_000);
    expect(helpers[1]!.alive).toBe(1);
    tray.stopping();
    vi.advanceTimersByTime(10 * ALIVE_MS);
    void tray.stop();
    expect(helpers[1]!.sent).toEqual(["stopping\n"]);
    expect(helpers[1]!.alive).toBe(1);
  });

  it("stops by closing the helper's input, kills it if it hangs, and never restarts after stop", async () => {
    vi.useFakeTimers();
    const { tray, helpers } = setup();
    tray.start();
    const stopped = tray.stop();
    expect(helpers[0]!.inputClosed).toBe(true);
    helpers[0]!.exit(0);
    await stopped;
    expect(helpers[0]!.killed).toBe(false);
    vi.advanceTimersByTime(10_000); // well past the second a restart waits
    expect(helpers).toHaveLength(1);

    const hung = setup();
    hung.tray.start();
    const stopping = hung.tray.stop(); // the fake never exits: killed after stopTimeoutMs
    await vi.advanceTimersByTimeAsync(500);
    await stopping;
    expect(hung.helpers[0]!.killed).toBe(true);
    hung.helpers[0]!.exit(null);
    vi.advanceTimersByTime(10_000);
    expect(hung.helpers).toHaveLength(1);
  });
});

describe("media sessions through the helper (S-M10)", () => {
  const line = [
    "media",
    "Spotify.exe#1\u001fSpotify.exe\u001fSpotify\u001fplaying\u001fA; song\u001fBand\u001fspotify.exe",
    "x\u001fchrome.exe\u001f\u001fpaused\u001f\u001f",
    "broken",
  ].join("\u001e");

  it("reads the helper's line and writes one clean line for what to read and the keys to send", () => {
    expect(parseMediaLine(line)).toEqual([
      { id: "Spotify.exe#1", app: "Spotify.exe", name: "Spotify", playing: true, title: "A; song", artist: "Band", exe: "spotify.exe" },
      { id: "x", app: "chrome.exe", name: "chrome.exe", playing: false, title: "", artist: "" },
    ]);
    expect([parseMediaLine("media"), parseMediaLine("media-none"), parseMediaLine("open")]).toEqual([[], null, undefined]);
    expect(formatMediaLine(null)).toBe("media off\n");
    expect(formatMediaLine({ apps: ["a b.exe", "c\nd"], nameOthers: false })).toBe("media only a b.exe\tc d\n");
    expect(formatMediaDoLine("next", "x\ny")).toBe("media-do next x y\n");
  });

  it("asks a restarted helper again, and forgets what the old one said", () => {
    vi.useFakeTimers();
    const { tray, helpers } = setup();
    const seen: (number | null)[] = [];
    tray.onMedia((sessions) => seen.push(sessions?.length ?? null));
    tray.start();
    expect(helpers[0]!.sent.join("")).not.toContain("media");
    tray.setMedia({ apps: ["Spotify.exe"], nameOthers: false });
    expect(helpers[0]!.sent.at(-1)).toBe("media only Spotify.exe\n");
    helpers[0]!.say(line);
    helpers[0]!.exit(1);
    expect(seen).toEqual([2, 0]);
    vi.advanceTimersByTime(1_000);
    expect(helpers[1]!.sent).toContain("media only Spotify.exe\n");
    tray.mediaDo("pause", "Spotify.exe#1");
    expect(helpers[1]!.sent.at(-1)).toBe("media-do pause Spotify.exe#1\n");
  });
});

it("saves when Windows says it is ending, and lets it go on once that is done, whether or not it worked (REL-21)", async () => {
  let done = (_ok: boolean): void => undefined;
  const { tray, helpers } = setup({
    onSessionEnding: () => new Promise((resolve, reject) => (done = (ok) => (ok ? resolve() : reject(new Error("disk full"))))),
  });
  tray.start();
  for (const ok of [true, false]) {
    helpers[0]!.sent.length = 0;
    helpers[0]!.say("ending");
    // A "saved" that waits for nothing takes a few turns to be sent.
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
    expect(helpers[0]!.sent).toEqual([]);
    done(ok);
    await until(() => expect(helpers[0]!.sent).toEqual(["saved\n"]));
  }
});
