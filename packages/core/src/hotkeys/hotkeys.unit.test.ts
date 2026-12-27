/**
 * Hotkeys in the Core (roadmap 11.2): the starting set, statuses from the window process's report,
 * "Same as", setting, adding and clearing rows, Reset all, capture, and what a press runs.
 */
import type { RemoteActionCall } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { IpcMethodError } from "../ipc/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { createHotkeys, hotkeysArea } from "./hotkeys.js";

async function setup() {
  const sent: unknown[] = [];
  const time = createFakeTime();
  const settings = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [hotkeysArea], fs: createMemoryFileSystem() });
  await settings.open();
  const ran: { call: RemoteActionCall; from: string }[] = [];
  const timers: { run: () => void; ms: number }[] = [];
  const hotkeys = createHotkeys({
    settings,
    run: (call, from) => {
      ran.push({ call, from });
      return Promise.resolve({ ok: true, done: "done" });
    },
    names: {
      command: (id) => (id === "c1" ? "hype" : undefined),
      rule: (id) => (id === "r1" ? "Big thanks" : undefined),
      animation: (id) => (id === "a1" ? "Confetti burst" : undefined),
      counter: (id) => (id === "deaths" ? { name: "Deaths", step: 1 } : undefined),
      giveaway: (id) => (id === "gv-key123" ? "Elden Ring key" : undefined),
      gameLayout: (id) => (id === "game-1" ? "Minecraft" : undefined),
      mixerChannel: (id) => (id === "mic" ? "Microphone" : undefined),
    },
    logger: silentLogger,
    onChange: (state) => sent.push(state),
    isAlive: (pid) => pid === 42,
    schedule: (run, ms) => {
      const timer = { run, ms };
      timers.push(timer);
      return () => timers.splice(timers.indexOf(timer), 1);
    },
  });
  hotkeys.start();
  const h = hotkeys.handlers;
  const row = (id: string) => hotkeys.state().rows.find((r) => r.id === id || r.action === id)!;
  return { settings, hotkeys, h, ran, timers, row, sent };
}

describe("hotkeys", () => {
  it("starts with S-20's set, each row waiting until the window process says how registering went", async () => {
    const { hotkeys, h, row, sent } = await setup();
    const state = hotkeys.state();
    // Sent once on start: a window that subscribed before the Core's settings were open got none then.
    expect(sent).toEqual([state]);
    expect(state.rows.map((r) => [r.label, r.keys])).toEqual([
      ["Set off the panic button", "Ctrl+Alt+Shift+P"],
      ["Undo the panic button", null],
      ["Next part", null],
      ["Back to the part before", null],
      ["Start or end the show", null],
      ["Pause or resume alerts", "Ctrl+Alt+P"],
      ["Skip this alert", "Ctrl+Alt+S"],
      ["Replay the last alert", null],
      ["Play or pause", "Ctrl+Alt+Space"],
      ["Next track", "Ctrl+Alt+Right"],
      ["Stream volume up", "Ctrl+Alt+Up"],
      ["Stream volume down", "Ctrl+Alt+Down"],
      ["Show or hide the dashboard", "Ctrl+Alt+I"],
      ["Switch to compact mode", null],
    ]);
    expect(state.mediaKeys).toBe(true);
    expect(row("alerts.pause").status).toBe("waiting");
    expect(row("alerts.replay").status).toBe("not-set");

    h["hotkeys.report"]({
      pid: 42,
      available: true,
      results: [
        { keys: "Ctrl+Alt+P", ok: true },
        { keys: "Ctrl+Alt+S", ok: false },
      ],
    });
    expect(row("alerts.pause").status).toBe("working");
    expect(row("alerts.skip").status).toBe("taken");
    expect(hotkeys.state().host).toEqual({ running: true, available: true });

    // A report from a process that has gone counts for nothing.
    h["hotkeys.report"]({ pid: 7, available: true, results: [{ keys: "Ctrl+Alt+P", ok: true }] });
    expect(row("alerts.pause").status).toBe("waiting");
    h["hotkeys.report"]({ pid: 42, available: false, results: [] });
    expect(row("alerts.pause").status).toBe("unavailable");
  });

  it("sets keys in one spelling, refuses keys that can't be a hotkey, and flags two rows on the same keys", async () => {
    const { h, row } = await setup();
    await h["hotkeys.set"]({ id: "alerts.replay", keys: "control+alt+r" });
    expect(row("alerts.replay").keys).toBe("Ctrl+Alt+R");
    await expect(h["hotkeys.set"]({ id: "alerts.replay", keys: "R" })).rejects.toThrow(IpcMethodError);
    await expect(h["hotkeys.set"]({ id: "alerts.replay", keys: "R" })).rejects.toThrow(/Ctrl or Alt/);
    await expect(h["hotkeys.set"]({ id: "hk-gone", keys: "Ctrl+Alt+R" })).rejects.toThrow(/has gone/);

    const { id } = await h["hotkeys.add"]({ action: "commands.run", input: { target: "c1" } });
    await h["hotkeys.set"]({ id, keys: "Ctrl+Alt+H" });
    const added = await h["hotkeys.add"]({ action: "effects.play", input: { target: "a1" } });
    await h["hotkeys.set"]({ id: added.id, keys: "Ctrl+Alt+H" });
    expect(row(id).label).toBe("Run !hype");
    expect(row(added.id)).toMatchObject({ label: 'Play "Confetti burst"', status: "same", sameAs: "Run !hype" });
    // Added rows stay with their group: after the music rows, before Windows.
    const order = h["hotkeys.get"]().rows.map((r) => r.action);
    expect(order.indexOf("commands.run")).toBeGreaterThan(order.indexOf("music.volume-down"));
    expect(order.indexOf("effects.play")).toBeLessThan(order.indexOf("windows.dashboard"));

    // Giveaways (decision 68): the giveaway by name, and the raffle's pot when one is set.
    const run = await h["hotkeys.add"]({ action: "giveaways.run", input: { target: "gv-key123" } });
    expect(row(run.id).label).toBe('Run the giveaway "Elden Ring key"');
    const gone = await h["hotkeys.add"]({ action: "giveaways.run", input: { target: "gv-gone12" } });
    expect(row(gone.id)).toMatchObject({ label: "Run a giveaway that was deleted", missing: true });
    // Decision 77: a game by name.
    const game = await h["hotkeys.add"]({ action: "overlay.game", input: { target: "game-1" } });
    expect(row(game.id).label).toBe('Game layout: "Minecraft"');
    const deleted = await h["hotkeys.add"]({ action: "overlay.game", input: { target: "game-2" } });
    expect(row(deleted.id)).toMatchObject({ label: "Game layout: a game that was deleted", missing: true });
    // Decision 81: one of the mixer's sounds by name.
    const mute = await h["hotkeys.add"]({ action: "mixer.mute", input: { target: "mic" } });
    const louder = await h["hotkeys.add"]({ action: "mixer.louder", input: { target: "mic" } });
    const forMe = await h["hotkeys.add"]({ action: "mixer.ears-quieter", input: { target: "mic" } });
    const goneSound = await h["hotkeys.add"]({ action: "mixer.mute", input: { target: "app-1" } });
    expect([mute, louder, forMe].map(({ id }) => row(id).label)).toEqual([
      'Mute or unmute "Microphone"',
      "Microphone: louder",
      "Microphone: quieter in your headphones",
    ]);
    expect(row(goneSound.id)).toMatchObject({ label: "A sound no longer in the mixer", missing: true });
    const raffle = await h["hotkeys.add"]({ action: "giveaways.raffle", input: { value: 5000 } });
    expect(row(raffle.id).label).toBe("Start a Coins raffle for 5,000");
    const usual = await h["hotkeys.add"]({ action: "giveaways.raffle", input: {} });
    expect(row(usual.id).label).toBe("Start a Coins raffle");

    await expect(h["hotkeys.add"]({ action: "windows.compact", input: {} })).rejects.toThrow(/can't have a hotkey added/);
    await expect(h["hotkeys.add"]({ action: "obs.scene", input: {} })).rejects.toThrow(/needs a scene/);
  });

  it("clears starting rows, removes added ones, keeps a counter's rows by counter, and Reset all puts the starting set back", async () => {
    const { hotkeys, h, row } = await setup();
    await h["hotkeys.remove"]({ id: "alerts.pause" });
    expect(row("alerts.pause").keys).toBeNull();

    await h["hotkeys.set"]({ action: "counters.add", input: { target: "deaths" }, keys: "Ctrl+Alt+D" });
    expect(row("counters.add")).toMatchObject({ label: "Deaths: add 1", keys: "Ctrl+Alt+D", starting: false });
    await h["hotkeys.set"]({ action: "counters.add", input: { target: "deaths" }, keys: "Ctrl+Alt+E" });
    expect(hotkeys.state().rows.filter((r) => r.action === "counters.add")).toHaveLength(1);
    // Clearing a counter's row takes it away.
    await h["hotkeys.set"]({ action: "counters.add", input: { target: "deaths" }, keys: null });
    expect(hotkeys.state().rows.some((r) => r.action === "counters.add")).toBe(false);

    const { id } = await h["hotkeys.add"]({ action: "rules.run", input: { target: "gone" } });
    expect(row(id)).toMatchObject({ label: "Run a rule that was deleted", missing: true });
    await h["hotkeys.remove"]({ id });
    expect(hotkeys.state().rows.some((r) => r.id === id)).toBe(false);

    await h["hotkeys.setMediaKeys"]({ on: false });
    await h["hotkeys.add"]({ action: "commands.run", input: { target: "c1" } });
    const reset = await h["hotkeys.reset"]();
    expect(reset.rows).toHaveLength(14);
    expect(reset.mediaKeys).toBe(true);
    expect(row("alerts.pause").keys).toBe("Ctrl+Alt+P");
  });

  it("lets every hotkey go while keys are being pressed for one, for a minute at most", async () => {
    const { hotkeys, h, timers } = await setup();
    h["hotkeys.capture"]({ on: true });
    expect(hotkeys.state().capturing).toBe(true);
    expect(timers[0]?.ms).toBe(60_000);
    timers.shift()!.run();
    expect(hotkeys.state().capturing).toBe(false);
    h["hotkeys.capture"]({ on: true });
    h["hotkeys.capture"]({ on: false });
    expect(hotkeys.state().capturing).toBe(false);
    expect(timers).toHaveLength(0);
    const before = hotkeys.state().attempt;
    expect(h["hotkeys.retry"]().attempt).toBe(before + 1);
  });

  it("runs every action on the keys pressed, and the media keys only while they are on; never a window action", async () => {
    const { h, ran } = await setup();
    const { id } = await h["hotkeys.add"]({ action: "commands.run", input: { target: "c1" } });
    await h["hotkeys.set"]({ id, keys: "Ctrl+Alt+P" });
    h["hotkeys.press"]({ keys: "Ctrl+Alt+P" });
    h["hotkeys.press"]({ keys: "Ctrl+Alt+I" });
    h["hotkeys.press"]({ keys: "MediaNextTrack" });
    await new Promise((r) => setTimeout(r, 0));
    expect(ran).toHaveLength(3);
    expect(ran).toEqual(
      expect.arrayContaining([
        { call: { action: "alerts.pause", input: {} }, from: "hotkey" },
        { call: { action: "commands.run", input: { target: "c1" } }, from: "hotkey" },
        { call: { action: "music.next", input: {} }, from: "hotkey" },
      ]),
    );
    await h["hotkeys.setMediaKeys"]({ on: false });
    h["hotkeys.press"]({ keys: "MediaNextTrack" });
    await new Promise((r) => setTimeout(r, 0));
    expect(ran).toHaveLength(3);
  });
});
