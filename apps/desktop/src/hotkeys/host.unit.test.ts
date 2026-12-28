/**
 * The window process's hotkey host with a recording registrar (never the system's keys): what it
 * registers and reports, letting go while a window captures keys, and where a press goes.
 */
import { STARTING_HOTKEYS_SETTINGS, type HotkeyRow, type HotkeysState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { recordingRegistrar, startHotkeyHost, type HotkeyCore } from "./host.js";

const rows: HotkeyRow[] = STARTING_HOTKEYS_SETTINGS.bindings.map((b) => ({
  ...b,
  label: b.action,
  status: "waiting",
  sameAs: null,
  starting: true,
  missing: false,
}));
const base: HotkeysState = { rows, mediaKeys: true, capturing: false, attempt: 0, host: { running: false, available: true } };

function setup() {
  const registrar = recordingRegistrar();
  const sent: { method: string; params: unknown }[] = [];
  let listener: (state: HotkeysState) => void = () => undefined;
  const core: HotkeyCore = {
    request: (method: string, params: unknown) => {
      sent.push({ method, params });
      return Promise.resolve(null);
    },
    subscribe: (_topic, l) => {
      listener = l;
      return () => undefined;
    },
  };
  const windows: string[] = [];
  let at = 0;
  let timers: { due: number; fn: () => void }[] = [];
  /** Moves the clock on, running what falls due. */
  const pass = (ms: number): void => {
    at += ms;
    const due = timers.filter((t) => t.due <= at);
    timers = timers.filter((t) => t.due > at);
    for (const t of due) t.fn();
  };
  const host = startHotkeyHost({
    registrar,
    core,
    pid: 42,
    windowAction: (a) => windows.push(a),
    now: () => at,
    setTimer: (fn, ms) => {
      const timer = { due: at + ms, fn };
      timers.push(timer);
      return () => void (timers = timers.filter((t) => t !== timer));
    },
  });
  return { registrar, sent, windows, host, pass, push: (s: HotkeysState) => listener(s) };
}

describe("the hotkey host", () => {
  it("registers every set shortcut and the media keys, and reports which the system refused", () => {
    const { registrar, sent, push } = setup();
    registrar.refuse(["Ctrl+Alt+S"]);
    push(base);
    expect(registrar.registered()).toEqual(expect.arrayContaining(["Ctrl+Alt+P", "Ctrl+Alt+Space", "Ctrl+Alt+I", "MediaPlayPause", "MediaNextTrack"]));
    expect(registrar.registered()).not.toContain("Ctrl+Alt+S");
    const report = sent.find((s) => s.method === "hotkeys.report")?.params as { pid: number; results: { keys: string; ok: boolean }[] };
    expect(report.pid).toBe(42);
    expect(report.results).toContainEqual({ keys: "Ctrl+Alt+S", ok: false });
    expect(report.results).toContainEqual({ keys: "Ctrl+Alt+P", ok: true });

    // Nothing changed and the Core has the report: no second one.
    const reports = () => sent.filter((s) => s.method === "hotkeys.report").length;
    push({ ...base, host: { running: true, available: true } });
    expect(reports()).toBe(1);
    // "Try again" registers and reports again.
    registrar.refuse([]);
    push({ ...base, attempt: 1, host: { running: true, available: true } });
    expect(reports()).toBe(2);
    expect(registrar.registered()).toContain("Ctrl+Alt+S");
  });

  it("lets every key go while a window captures keys, without reporting", () => {
    const { registrar, sent, push } = setup();
    push(base);
    push({ ...base, capturing: true });
    expect(registrar.registered()).toEqual([]);
    const reports = () => sent.filter((s) => s.method === "hotkeys.report").map((s) => s.params);
    expect(reports()).toHaveLength(1);
    // The window has its keys: the hotkeys are back, and reported (the media keys were switched off meanwhile).
    push({ ...base, mediaKeys: false });
    const keys = rows.flatMap((row) => row.keys ?? []);
    expect(keys).toContain("Ctrl+Alt+P");
    expect(registrar.registered()).toEqual(keys);
    expect(reports()).toHaveLength(2);
    expect(reports()[1]).toEqual({ pid: 42, available: true, results: keys.map((k) => ({ keys: k, ok: true })) });
  });

  it("counts a held shortcut as one press, keeps the volume going, and still takes quick presses", () => {
    const { registrar, sent, push, pass } = setup();
    push(base);
    const presses = (keys: string) => sent.filter((s) => s.method === "hotkeys.press" && (s.params as { keys: string }).keys === keys).length;
    /** Held as Windows reports it: the press, half a second, then about 30 a second. */
    const hold = (keys: string, repeats: number): void => {
      registrar.press(keys);
      pass(500);
      for (let i = 0; i < repeats; i++) {
        registrar.press(keys);
        pass(33);
      }
      pass(1000);
    };
    hold("Ctrl+Alt+P", 40);
    expect(presses("Ctrl+Alt+P")).toBe(1);
    hold("Ctrl+Alt+Up", 10);
    expect(presses("Ctrl+Alt+Up")).toBe(11);
    // Three presses in a row, fast and not so fast, are three presses.
    pass(2000);
    for (const gap of [90, 400, 400]) {
      registrar.press("Ctrl+Alt+S");
      pass(gap);
    }
    expect(presses("Ctrl+Alt+S")).toBe(3);
  });

  it("runs window actions itself and sends the rest to the Core", () => {
    const { registrar, sent, windows, push, host } = setup();
    push(base);
    registrar.press("Ctrl+Alt+I");
    registrar.press("Ctrl+Alt+P");
    registrar.press("MediaNextTrack");
    expect(windows).toEqual(["windows.dashboard"]);
    expect(sent.filter((s) => s.method === "hotkeys.press").map((s) => s.params)).toEqual([{ keys: "Ctrl+Alt+P" }, { keys: "MediaNextTrack" }]);
    // The recording registrar holds nothing real, so the process never stays open for it.
    expect(host.holding()).toBe(false);
    host.stop();
    expect(registrar.registered()).toEqual([]);
  });
});
