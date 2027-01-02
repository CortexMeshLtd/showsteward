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
  const host = startHotkeyHost({
    registrar,
    core,
    pid: 42,
    windowAction: (a) => windows.push(a),
    now: () => 0,
    setTimer: () => () => undefined,
  });
  return { registrar, sent, windows, host, push: (s: HotkeysState) => listener(s) };
}

describe("the hotkey host", () => {
  it("lets every key go while a window waits for new keys, and takes them back after", () => {
    const { registrar, sent, push } = setup();
    push(base);
    const before = registrar.registered();
    push({ ...base, capturing: true });
    expect(registrar.registered()).toEqual([]);
    push(base);
    expect(registrar.registered()).toEqual(before);
    // Never that the system refused them all.
    expect(sent.filter((s) => s.method === "hotkeys.report").flatMap((s) => (s.params as { results: unknown[] }).results.length)).not.toContain(0);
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
