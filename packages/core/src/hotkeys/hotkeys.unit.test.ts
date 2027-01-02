/**
 * Hotkeys in the Core (roadmap 11.2): the starting set, statuses from the window process's report,
 * "Same as", setting, adding and clearing rows, Reset all, capture, and what a press runs.
 */
import type { RemoteActionResult } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { createHotkeys, hotkeysArea } from "./hotkeys.js";

async function setup(answer: RemoteActionResult = { ok: true, done: "done" }) {
  const refused: [label: string, reason: string][] = [];
  const ran: string[] = [];
  const time = createFakeTime();
  const settings = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [hotkeysArea], fs: createMemoryFileSystem() });
  await settings.open();
  const hotkeys = createHotkeys({
    settings,
    run: (call) => (ran.push(call.action), Promise.resolve(answer)),
    refused: (label, reason) => void refused.push([label, reason]),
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
    onChange: () => undefined,
    isAlive: (pid) => pid === 42,
    schedule: time.schedule,
  });
  hotkeys.start();
  const h = hotkeys.handlers;
  const row = (id: string) => hotkeys.state().rows.find((r) => r.id === id || r.action === id)!;
  return { settings, hotkeys, h, row, refused, ran };
}

describe("hotkeys", () => {
  it("counts nothing a window process that has gone reported", async () => {
    const { h, row } = await setup();
    const results = [{ keys: "Ctrl+Alt+P", ok: true }];
    h["hotkeys.report"]({ pid: 42, available: true, results });
    expect(row("alerts.pause").status).toBe("working");
    h["hotkeys.report"]({ pid: 7, available: true, results });
    expect(row("alerts.pause").status).toBe("waiting");
  });

  it("names the giveaway, the pot, the game or the sound a row is for, so two rows can be told apart", async () => {
    const { h, row } = await setup();
    for (const [action, input, label] of [
      ["giveaways.run", { target: "gv-key123" }, 'Run the giveaway "Elden Ring key"'],
      ["giveaways.raffle", { value: 5000 }, "Start a Coins raffle for 5,000"],
      ["overlay.game", { target: "game-1" }, 'Game layout: "Minecraft"'],
      ["mixer.mute", { target: "mic" }, 'Mute or unmute "Microphone"'],
    ] as const)
      expect(row((await h["hotkeys.add"]({ action, input })).id).label).toBe(label);
  });

  it("leaves the media keys to other players while they are switched off here", async () => {
    const { h, ran } = await setup();
    h["hotkeys.press"]({ keys: "MediaNextTrack" });
    await h["hotkeys.setMediaKeys"]({ on: false });
    h["hotkeys.press"]({ keys: "MediaNextTrack" });
    expect(ran).toEqual(["music.next"]);
  });

  it("says a giveaway, a game or a sound of the mixer is gone, and refuses a hotkey that could do nothing", async () => {
    const { h, row } = await setup();
    const gone = async (action: Parameters<(typeof h)["hotkeys.add"]>[0]["action"], target: string) =>
      row((await h["hotkeys.add"]({ action, input: { target } })).id);
    expect(await gone("giveaways.run", "gv-gone12")).toMatchObject({ label: "Run a giveaway that was deleted", missing: true });
    expect(await gone("overlay.game", "game-2")).toMatchObject({ label: "Game layout: a game that was deleted", missing: true });
    expect(await gone("mixer.mute", "app-1")).toMatchObject({ label: "A sound no longer in the mixer", missing: true });
    await expect(h["hotkeys.set"]({ id: "hk-gone", keys: "Ctrl+Alt+R" })).rejects.toThrow(/has gone/);
    await expect(h["hotkeys.add"]({ action: "windows.compact", input: {} })).rejects.toThrow(/can't have a hotkey added/);
    await expect(h["hotkeys.add"]({ action: "obs.scene", input: {} })).rejects.toThrow(/needs a scene/);
  });

  it("says why a hotkey did nothing, and nothing about a media button, which may be meant for another player", async () => {
    const { h, refused } = await setup({ ok: false, reason: "Nothing is playing, so there is nothing to exclude." });
    const { id } = await h["hotkeys.add"]({ action: "music.exclude", input: {} });
    await h["hotkeys.set"]({ id, keys: "Ctrl+Alt+E" });
    h["hotkeys.press"]({ keys: "MediaNextTrack" });
    h["hotkeys.press"]({ keys: "Ctrl+Alt+E" });
    await new Promise((r) => setImmediate(r));
    expect(refused).toEqual([["Exclude this track and skip", "Nothing is playing, so there is nothing to exclude."]]);
  });
});
