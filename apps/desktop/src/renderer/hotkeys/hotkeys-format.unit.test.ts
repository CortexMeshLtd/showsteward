/**
 * S-20's table, banner and "Add a hotkey" choices, and reading keys pressed (hotkeys-format.ts).
 */
import { STARTING_HOTKEYS_SETTINGS, type HotkeyRow, type HotkeysState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { addChoices, hotkeyLines, pairedCaps, readPot, readPress, takenBanner } from "./hotkeys-format.js";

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
  it("draws the mock-up's groups, one volume row, the media keys after Music and Add after Commands", () => {
    const lines = hotkeyLines(state(rows({ "music.volume-down": { status: "taken" } })));
    expect(lines.map((l) => (l.kind === "row" ? l.label : l.kind === "group" ? `# ${l.label}` : l.kind))).toEqual([
      "# Panic button",
      "panic.press",
      "panic.undo",
      "# Running order",
      "shows.next",
      "shows.back",
      "shows.start-end",
      "# Alerts",
      "alerts.pause",
      "alerts.skip",
      "alerts.replay",
      "# Music",
      "music.play-pause",
      "music.next",
      "Stream volume up / down",
      "media",
      "# Commands and effects",
      "add",
      "# Windows",
      "windows.dashboard",
      "windows.compact",
    ]);
    // The paired row shows the worse of its two.
    expect(lines.find((l) => l.kind === "row" && l.key === "music.volume")).toMatchObject({ status: "taken" });
    expect(pairedCaps("Ctrl+Alt+Up", "Ctrl+Alt+Down")).toEqual({ shared: ["Ctrl", "Alt"], first: ["↑"], second: ["↓"] });
    expect(pairedCaps("Ctrl+Alt+Up", "Ctrl+Shift+Down").shared).toEqual([]);
  });

  it("names the taken shortcut in the banner, or counts several", () => {
    const one = takenBanner(state(rows({ "alerts.skip": { status: "taken", label: "Skip this alert" } })), "Windows");
    expect(one?.title).toBe("Ctrl + Alt + S is already taken by another program");
    expect(one?.text).toContain('so "Skip this alert" won\'t work at the moment');
    const two = takenBanner(state(rows({ "alerts.skip": { status: "taken" }, "alerts.pause": { status: "taken" } })), "Windows");
    expect(two?.title).toBe("2 shortcuts are already taken by other programs");
    expect(takenBanner(state(rows()), "Windows")).toBeNull();
  });

  it("offers commands, effects and rules first, then the rest, leaving out what already has a row", () => {
    const groups = addChoices(
      {
        commands: [{ id: "c1", name: "hype" }],
        rules: [],
        animations: [{ id: "a1", name: "Confetti burst" }],
        scenes: ["Gaming"],
        inputs: [],
        counters: [{ id: "deaths", name: "Deaths", step: 1, min: 0 }],
        playlists: [],
        wheels: [{ id: "wh-forfeits1", name: "Forfeits" }],
        giveaways: [{ id: "gv-sticker01", name: "Sticker pack" }],
        gameLayouts: [
          { id: "default", name: "Default" },
          { id: "g-minecraft", name: "Minecraft" },
        ],
        mixerChannels: [{ id: "mic", name: "Microphone" }],
        layouts: [{ id: "main", name: "Main" }],
        widgets: [{ id: "chat", name: "Chat", layouts: ["main"] }],
      },
      [...rows(), { ...rows()[0]!, id: "hk-1", action: "commands.run", input: { target: "c1" }, starting: false }],
    );
    expect(groups.map((g) => g.label).slice(0, 3)).toEqual(["Effects", "Warnings", "Alerts"]);
    const all = groups.flatMap((g) => g.options.map((o) => o.label));
    expect(all).toContain('Play "Confetti burst"');
    expect(all).toContain('Switch to "Gaming"');
    expect(all).toContain("Deaths: add 1");
    expect(all).toContain('Spin "Forfeits"');
    // Decision 68: Run for each saved giveaway, and the giveaway actions.
    expect(all).toContain('Run the giveaway "Sticker pack"');
    expect(all).toContain("Draw a winner");
    expect(all).toContain("Start a Coins raffle");
    expect(all).not.toContain("Run a giveaway");
    // Decision 77: Default and each game.
    expect(all.filter((label) => label.startsWith("Game layout"))).toEqual(["Game layout: Default", "Game layout: Minecraft"]);
    // Decision 81: louder, quieter and mute for each of the mixer's sounds; its sliders need a deck.
    expect(groups.find((g) => g.label === "Mixer")?.options.map((o) => o.label)).toEqual([
      "Microphone: louder",
      "Microphone: quieter",
      'Mute or unmute "Microphone"',
      "Microphone: louder in your headphones",
      "Microphone: quieter in your headphones",
      'Mute or unmute "Microphone" in your headphones',
    ]);
    expect(all).toContain('Show or hide "Chat"');
    expect(all).toContain("Hide or show the whole overlay");
    expect(all).toContain("Shield mode on or off");
    expect(all).toContain("Mute alert sounds");
    expect(all).toContain("I'm being quiet (no microphone warning for 30 minutes)");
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
  it("waits through modifiers, cancels on Esc, and spells a whole shortcut", () => {
    expect(readPress(press("ControlLeft", ["ctrl"]))).toEqual({ kind: "modifiers", held: ["Ctrl"] });
    expect(readPress(press("Escape"))).toEqual({ kind: "cancel" });
    expect(readPress(press("KeyH", ["ctrl", "alt"]))).toEqual({ kind: "keys", keys: "Ctrl+Alt+H", types: null });
    expect(readPress(press("ArrowUp", ["ctrl", "alt"]))).toEqual({ kind: "keys", keys: "Ctrl+Alt+Up", types: null });
    expect(readPress(press("Numpad5", ["alt"]))).toEqual({ kind: "keys", keys: "Alt+num5", types: null });
    expect(readPress(press("KeyH"))).toMatchObject({ kind: "problem" });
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
