/**
 * The one action list (remote-actions.ts) and the hotkey spelling (hotkeys.ts): the checks on an action's input, what is
 * read of an older or newer copy, and reading shortcuts.
 */
import { describe, expect, it } from "vitest";
import { ADDABLE_HOTKEY_ACTIONS, hotkeyWords, parseHotkey } from "./hotkeys.js";
import {
  mixerActionParts,
  readRemoteChoices,
  readRemoteState,
  REMOTE_ACTIONS,
  remoteAction,
  remoteActionCallSchema,
  remoteActionLit,
  remoteChoicesSchema,
  remoteInputProblem,
} from "./remote-actions.js";

describe("the action list", () => {
  it("says plainly what an action's input is missing", () => {
    expect(remoteInputProblem(remoteAction("obs.scene")!, {})).toBe('"Switch scene" needs a scene chosen.');
    expect(remoteInputProblem(remoteAction("obs.mic")!, {})).toBeNull();
    expect(remoteInputProblem(remoteAction("chat.slow")!, { value: 500 })).toBe("Seconds must be from 3 to 120.");
    expect(remoteInputProblem(remoteAction("music.stream-volume")!, {})).toMatch(/slider needs a level/);
    // A poll and a prediction are saved in the button itself: there is nothing else to choose for it.
    const poll = { question: "Which map?", choices: ["Docks", "Castle"], seconds: 60, pointsPerVote: null };
    const prediction = { question: "Do we win?", outcomes: ["Yes", "No"], seconds: 120 };
    expect(remoteInputProblem(remoteAction("polls.start")!, { poll })).toBeNull();
    expect(remoteInputProblem(remoteAction("predictions.start")!, { prediction })).toBeNull();
    expect(remoteInputProblem(remoteAction("polls.start")!, {})).toBe("This button has no poll saved in it yet.");
    expect(remoteInputProblem(remoteAction("predictions.start")!, {})).toBe("This button has no prediction saved in it yet.");
  });

  it("lights a toggle from the state it is in", () => {
    const state = { shield: true } as Parameters<typeof remoteActionLit>[2];
    expect(remoteActionLit("shield.toggle", {}, state)).toBe(true);
    expect(remoteActionLit("twitch.clip", {}, state)).toBeNull();
    // A part that could not be read is not known, never off.
    expect(remoteActionLit("alerts.pause", {}, { ...state, alerts: null })).toBeNull();
  });

  it("lights a sound's Mute while it is muted on that side, and never while the mixer is off (decision 81)", () => {
    const mic = { id: "mic", name: "Microphone", icon: "mic", volume: 80, muted: true, ears: { volume: 60, muted: false } };
    const view = (on: boolean) => readRemoteState({ mixer: { on, channels: [mic] } })!;
    expect(remoteActionLit("mixer.mute", { target: "mic" }, view(true))).toBe(true);
    expect(remoteActionLit("mixer.ears-mute", { target: "mic" }, view(true))).toBe(false);
    expect(remoteActionLit("mixer.mute", { target: "gone" }, view(true))).toBeNull();
    expect(remoteActionLit("mixer.mute", { target: "mic" }, view(false))).toBe(false);
    // An older ShowSteward sends no mixer: not known.
    expect(remoteActionLit("mixer.mute", { target: "mic" }, readRemoteState({ shield: true })!)).toBeNull();
    expect(remoteInputProblem(remoteAction("mixer.volume")!, { value: 40 })).toBe('"Sound\'s volume slider" needs a sound chosen.');
    // Each of the mixer's actions is read as one of the four, on one side.
    const mixer = REMOTE_ACTIONS.filter((a) => a.group === "mixer").map((a) => mixerActionParts(a.id));
    expect(mixer).toEqual([false, true].flatMap((ears) => (["volume", "louder", "quieter", "mute"] as const).map((does) => ({ does, ears }))));
    const hotkeys = ADDABLE_HOTKEY_ACTIONS.filter((a) => a.group === "mixer").map((a) => a.id);
    expect(hotkeys).toEqual(["mixer.louder", "mixer.quieter", "mixer.mute", "mixer.ears-louder", "mixer.ears-quieter", "mixer.ears-mute"]);
  });

  it("reads a newer ShowSteward's state and choices: what it doesn't understand is left out, and the rest works", () => {
    const view = readRemoteState({
      at: 5,
      alerts: { paused: true, held: false, heldCount: 0, soundsMuted: false, extra: 1 },
      prediction: { status: "under-review", question: "Win?" },
      counters: [{ id: "deaths", name: "Deaths", value: 3 }, { id: "odd" }],
      something: "new",
    });
    expect(view).toMatchObject({ alerts: { paused: true }, prediction: null, music: null, counters: [{ id: "deaths", value: 3 }] });
    expect(readRemoteState({ music: "loud" })).toBeNull();
    const choices = readRemoteChoices({ scenes: ["Gaming", 4], counters: [{ id: "deaths", name: "Deaths", step: 1 }] });
    expect(choices).toMatchObject({ scenes: ["Gaming"], commands: [], counters: [{ id: "deaths", min: null }] });
  });

  it("takes any name it lists: one limit for the choices, the feed and a press", () => {
    const name = "s".repeat(256);
    expect(remoteChoicesSchema.shape.scenes.safeParse([name]).success).toBe(true);
    expect(remoteActionCallSchema.safeParse({ action: "obs.scene", input: { target: name } }).success).toBe(true);
    expect(remoteActionCallSchema.safeParse({ action: "obs.scene", input: { target: `${name}s` } }).success).toBe(false);
  });
});

describe("hotkey spelling", () => {
  it("reads shortcuts into one spelling", () => {
    expect(parseHotkey("control+alt+p")).toMatchObject({ ok: true, keys: "Ctrl+Alt+P" });
    expect(parseHotkey("Shift + Ctrl + ArrowUp")).toMatchObject({ ok: true, keys: "Ctrl+Shift+Up" });
    expect(parseHotkey("Ctrl+Alt++")).toMatchObject({ ok: true, keys: "Ctrl+Alt+Plus" });
    expect(parseHotkey("Meta+F5")).toMatchObject({ ok: true, keys: "Super+F5" });
    expect(parseHotkey("F13")).toMatchObject({ ok: true, keys: "F13" });
    expect(hotkeyWords("Ctrl+Alt+Up", false)).toBe("Ctrl + Alt + ↑");
  });

  it("refuses what could go off while typing, and what isn't one key", () => {
    const reason = (text: string): string | null => {
      const parsed = parseHotkey(text);
      return parsed.ok ? null : parsed.reason;
    };
    expect(reason("P")).toMatch(/Ctrl or Alt/);
    expect(reason("Shift+P")).toMatch(/Ctrl or Alt/);
    expect(reason("Ctrl+Alt")).toMatch(/Add a letter/);
    expect(reason("Ctrl+A+B")).toMatch(/one key/);
    expect(reason("Ctrl+Banana")).toMatch(/can't use "Banana"/);
    expect(reason("")).toBe("Press the keys you want.");
  });
});
