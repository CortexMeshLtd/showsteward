import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { silentLogger } from "../ports/index.js";
import {
  createGoLiveOpener,
  createQuitAsker,
  createWindowLauncher,
  createWindowsRegistry,
  QUIT_ASKER_START_MS,
  QUIT_HEARD_MS,
  WINDOW_EXIT_CHECK_MS,
  WINDOW_EXIT_GRACE_MS,
} from "./shell.js";

function registry(alive: Set<number>) {
  const timers: { run: () => void; ms: number }[] = [];
  const killed: number[] = [];
  const windows = createWindowsRegistry({
    logger: silentLogger,
    isAlive: (pid) => alive.has(pid),
    kill: (pid) => killed.push(pid),
    schedule: (run, ms) => timers.push({ run, ms }),
  });
  /** Runs one round of pending checks. */
  const tick = () => timers.splice(0).forEach((t) => t.run());
  /** Runs checks until the grace period is over. */
  const elapse = () => {
    for (let i = 0; i < WINDOW_EXIT_GRACE_MS / WINDOW_EXIT_CHECK_MS; i++) tick();
  };
  return { windows, timers, killed, tick, elapse };
}

describe("starting the window program (D-26)", () => {
  it("asks for the Studio or the compact strip with its argument, once per double click", () => {
    let now = 0;
    const launched: string[][] = [];
    const launcher = createWindowLauncher({
      command: { command: "ShowSteward.exe", args: ["app"] },
      logger: silentLogger,
      clock: { now: () => new Date(now) },
      launch: ({ command, args }) => launched.push([command, ...args]),
    });
    launcher.open();
    launcher.open("studio");
    launcher.open("compact");
    launcher.open("compact"); // a double click
    now += 2_000;
    launcher.open("compact");
    expect(launched).toEqual([
      ["ShowSteward.exe", "app"],
      ["ShowSteward.exe", "app", "--studio"],
      ["ShowSteward.exe", "app", "--compact"],
      ["ShowSteward.exe", "app", "--compact"],
    ]);
  });
});

describe("Quit in the tray", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const asker = (open: boolean, o: { backup?: boolean; process?: boolean } = {}) => {
    const log: string[] = [];
    return {
      log,
      ...createQuitAsker({
        windowOpen: () => open,
        tell: () => log.push("tell"),
        quit: () => log.push("quit"),
        backupRunning: () => o.backup === true,
        windowProcess: () => o.process === true,
        startAsker: () => log.push("start asker"),
      }),
    };
  };

  it("quits straight away with no window open", () => {
    const { log, ask } = asker(false);
    ask();
    expect(log).toEqual(["quit"]);
  });

  it("asks about a backup being made with no window open: through a window process with no window, or one started to ask (decision 67)", () => {
    const staying = asker(false, { backup: true, process: true });
    staying.ask();
    staying.heard();
    vi.advanceTimersByTime(60 * 60_000);
    expect(staying.log).toEqual(["tell"]);

    const none = asker(false, { backup: true });
    none.ask();
    expect(none.log).toEqual(["start asker"]);
    none.heard(); // the window program started and is asking
    vi.advanceTimersByTime(60 * 60_000);
    expect(none.log).toEqual(["start asker"]);

    const stuck = asker(false, { backup: true });
    stuck.ask();
    vi.advanceTimersByTime(QUIT_ASKER_START_MS);
    expect(stuck.log).toEqual(["start asker", "quit"]);
  });

  it("leaves it to the open windows, for as long as their question takes, and quits by itself only when none hears it", () => {
    const heard = asker(true);
    heard.ask();
    heard.heard();
    vi.advanceTimersByTime(60 * 60_000);
    expect(heard.log).toEqual(["tell"]);
    heard.ask(); // kept editing then, and asked again later
    vi.advanceTimersByTime(QUIT_HEARD_MS);
    expect(heard.log).toEqual(["tell", "tell", "quit"]);
  });
});

describe("windows registry", () => {
  it("leaves a process with no window alone while it plays the music to the streamer, and knows it is there", () => {
    const { windows, killed, elapse } = registry(new Set([7]));
    windows.report({ pid: 7, dashboard: false, studio: false, sound: true });
    elapse();
    expect([killed, windows.running()]).toEqual([[], true]);
    windows.report({ pid: 7, dashboard: false, studio: false, hotkeys: false, sound: false });
    expect(windows.running()).toBe(false); // on its way out
    elapse();
    expect(killed).toEqual([7]);
  });

  it("leaves a process with no dashboard or Studio alone while a mod view window is open (MV-18)", () => {
    const { windows, killed, elapse } = registry(new Set([8]));
    windows.report({ pid: 8, dashboard: false, studio: false, modView: true });
    elapse();
    expect([killed, windows.running()]).toEqual([[], true]);
    windows.report({ pid: 8, dashboard: false, studio: false, modView: false });
    elapse();
    expect(killed).toEqual([8]);
  });

  it("leaves a process alone while an extra window is all that is left, asking about its unsaved work (D-61)", () => {
    const { windows, killed, elapse } = registry(new Set([9]));
    windows.report({ pid: 9, dashboard: false, studio: false, extra: true });
    elapse();
    expect([killed, windows.running(), windows.current()]).toEqual([[], true, { dashboard: false, studio: false }]);
    windows.report({ pid: 9, dashboard: false, studio: false, extra: false });
    elapse();
    expect(killed).toEqual([9]);
  });

  it("counts a report only while its process lives", () => {
    const alive = new Set([10]);
    const { windows } = registry(alive);
    windows.report({ pid: 10, dashboard: true, studio: false });
    expect(windows.current()).toEqual({ dashboard: true, studio: false });
    alive.delete(10);
    expect(windows.current()).toEqual({ dashboard: false, studio: false });
  });

  it("ends a window process still alive after its last window closed, and only then", () => {
    const alive = new Set([10, 11, 12]);
    const { windows, timers, killed, tick, elapse } = registry(alive);

    windows.report({ pid: 10, dashboard: false, studio: false }); // stuck: still alive later
    expect(timers.map((t) => t.ms)).toEqual([WINDOW_EXIT_CHECK_MS]);
    elapse();
    expect(killed).toEqual([10]);

    windows.report({ pid: 11, dashboard: false, studio: false }); // exits in time
    alive.delete(11);
    elapse();
    windows.report({ pid: 12, dashboard: false, studio: false }); // opens a window again
    windows.report({ pid: 12, dashboard: true, studio: false });
    elapse();
    expect(killed).toEqual([10]);

    windows.report({ pid: 13, dashboard: false, studio: false }); // exits, then the number is reused
    alive.add(13);
    tick();
    alive.delete(13);
    tick();
    alive.add(13);
    elapse();
    expect(killed).toEqual([10]);
  });
});

describe("opening the dashboard on going live", () => {
  it("opens it when the channel goes from offline to live, the setting is on and it is closed; never on a first live, or while open", () => {
    let enabled = true;
    let open = false;
    const opened: number[] = [];
    const setLive = createGoLiveOpener({ enabled: () => enabled, dashboardOpen: () => open, open: () => opened.push(1), logger: silentLogger });
    setLive(true); // started mid-stream
    setLive(false);
    setLive(null); // a check that failed keeps what was known
    setLive(true);
    expect(opened).toHaveLength(1);
    setLive(false);
    open = true;
    setLive(true);
    setLive(false);
    open = false;
    enabled = false;
    setLive(true);
    expect(opened).toHaveLength(1);
  });
});
