/**
 * S-20's table, banner and "Add a hotkey" choices, and reading keys pressed (hotkeys-format.ts).
 */
import { STARTING_HOTKEYS_SETTINGS, type HotkeyRow, type HotkeysState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { addChoices, hotkeyLines, pairedCaps, readPot, readPress } from "./hotkeys-format.js";

const rows = (over: Partial<Record<string, Partial<HotkeyRow>>> = {}): HotkeyRow[] =>
  STARTING_HOTKEYS_SETTINGS.bindings.map((b) => ({
    ...b,
    label: b.action,
    status: b.keys === null ? "not-set" : "working",
    sameAs: null,
    starting: true,
    missing: false,
    ...over[b.id],
  }));
const state = (r: HotkeyRow[]): HotkeysState => ({ rows: r, mediaKeys: true, capturing: false, attempt: 0, host: { running: true, available: true } });
const press = (code: string, mods: string[] = [], key = "") => ({
  code,
  key,
  altGraph: mods.includes("altgr"),
  ctrlKey: mods.includes("ctrl"),
  altKey: mods.includes("alt"),
  shiftKey: mods.includes("shift"),
  metaKey: mods.includes("meta"),
});

describe("S-20's table", () => {
  it("shows the worse of a paired row's two, and shares only the keys both have", () => {
    const lines = hotkeyLines(state(rows({ "music.volume-down": { status: "taken" } })));
    expect(lines.find((l) => l.kind === "row" && l.key === "music.volume")).toMatchObject({ status: "taken" });
    expect(pairedCaps("Ctrl+Alt+Up", "Ctrl+Shift+Down").shared).toEqual([]);
  });

  it("offers each of the streamer's own things, leaving out what already has a row and the mixer's sliders", () => {
    const groups = addChoices(
      {
        commands: [{ id: "c1", name: "hype" }],
        rules: [],
        animations: [],
        scenes: ["Gaming"],
        inputs: [],
        counters: [],
        playlists: [],
        wheels: [{ id: "wh-forfeits1", name: "Forfeits" }],
        giveaways: [{ id: "gv-sticker01", name: "Sticker pack" }],
        gameLayouts: [{ id: "g-minecraft", name: "Minecraft" }],
        mixerChannels: [{ id: "mic", name: "Microphone" }],
        layouts: [],
        widgets: [],
      },
      [...rows(), { ...rows()[0]!, id: "hk-1", action: "commands.run", input: { target: "c1" }, starting: false }],
    );
    const all = groups.flatMap((g) => g.options.map((o) => o.label));
    for (const label of ['Switch to "Gaming"', 'Spin "Forfeits"', 'Run the giveaway "Sticker pack"', "Game layout: Minecraft"]) expect(all).toContain(label);
    expect(groups.find((g) => g.label === "Mixer")?.options.map((o) => o.label)).toEqual([
      "Microphone: louder",
      "Microphone: quieter",
      'Mute or unmute "Microphone"',
      "Microphone: louder in your headphones",
      "Microphone: quieter in your headphones",
      'Mute or unmute "Microphone" in your headphones',
    ]);
    expect(all).not.toContain("Run !hype");
    expect(all).not.toContain("Pause or resume alerts");
  });
});

describe("a Coins raffle hotkey's pot (decision 68)", () => {
  it("is empty for the raffle's own, or a whole number in range", () => {
    expect(readPot("", 1, 1_000_000)).toEqual({ value: undefined });
    expect(readPot(" 5,000 ", 1, 1_000_000)).toEqual({ value: 5000 });
    expect(readPot("lots", 1, 1_000_000)).toEqual({ problem: "Type a whole number, or leave it empty." });
    expect(readPot("0", 1, 1_000_000)).toEqual({ problem: "Between 1 and 1,000,000." });
  });
});

describe("reading the keys pressed", () => {
  it("waits through modifiers, reads the number pad, and refuses a key that can't be one", () => {
    expect(readPress(press("ControlLeft", ["ctrl"]))).toEqual({ kind: "modifiers", held: ["Ctrl"] });
    expect(readPress(press("Numpad5", ["alt"]))).toEqual({ kind: "keys", keys: "Alt+num5", types: null });
    expect(readPress(press("CapsLock", ["ctrl"]))).toMatchObject({ kind: "problem" });
  });

  it("reads Alt Gr as Ctrl + Alt, and says what the keys type on this keyboard", () => {
    // A Polish keyboard's ś: the browser says AltGraph, with Ctrl and Alt left out.
    expect(readPress(press("KeyS", ["altgr"], "ś"))).toEqual({ kind: "keys", keys: "Ctrl+Alt+S", types: '"ś"' });
    expect(readPress(press("Quote", ["altgr"], "Dead"))).toMatchObject({ types: "an accent" });
    expect(readPress(press("ArrowUp", ["altgr"], "ArrowUp"))).toEqual({ kind: "keys", keys: "Ctrl+Alt+Up", types: null });
    expect(readPress(press("AltRight", ["altgr"], "AltGraph"))).toEqual({ kind: "modifiers", held: ["Ctrl", "Alt"] });
  });
});
