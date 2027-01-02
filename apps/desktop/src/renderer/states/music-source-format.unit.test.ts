import { describe, expect, it } from "vitest";
import type { MusicRouting, OverlayLayoutsState } from "@showsteward/protocol";
import { dbWords, musicPutBackWorks, musicTestFailed, musicSceneChips, musicSourceChip, sceneList, musicPutBackLook, vodLook } from "./music-source-format.js";

const routing = (over: Partial<MusicRouting> = {}): MusicRouting => ({
  source: "connected",
  scenes: ["Gameplay"],
  missingScenes: [],
  monitoring: false,
  listening: false,
  problem: null,
  ...over,
});

describe("ShowSteward Music in OBS, in words", () => {
  it("says what still works while it is put back only when it does", () => {
    const [all, none] = [
      { chat: true, alerts: true },
      { chat: false, alerts: false },
    ];
    const layout = (answering: boolean): object => ({ obs: { source: "ShowSteward Overlay", scenes: [{}], answering } });
    const state = (layouts: object[], over: object = {}): OverlayLayoutsState =>
      ({ perLayout: true, obsOpen: true, layouts, ...over }) as unknown as OverlayLayoutsState;
    expect(musicPutBackWorks(state([layout(true), layout(true), layout(true)]), all)).toEqual(["Your 3 overlay layouts", "Alerts", "Chat"]);
    expect(musicPutBackWorks(state([layout(true)]), none)).toEqual(["Your overlay layout"]);
    // Donations still come while Twitch can't be reached.
    expect(musicPutBackWorks(state([layout(true)]), { chat: false, alerts: true })).toEqual(["Your overlay layout", "Alerts"]);
    expect(musicPutBackWorks(state([layout(true), layout(false)]), all)).toEqual(["1 of your 2 overlay layouts", "Alerts", "Chat"]);
    expect(musicPutBackWorks(state([layout(false)]), all)).toEqual(["Chat"]);
    expect(musicPutBackWorks(state([layout(true)], { obsOpen: false }), all)).toEqual(["Chat"]);
    expect(musicPutBackWorks(state([], { perLayout: false }), none)).toEqual([]);
  });

  it("says where the button is that a failed test names, as the dialog has none of them", () => {
    expect(musicTestFailed({ ok: false, message: "It has not loaded. Press Repair.", onRouting: true })).toBe(
      "It has not loaded. Press Repair. That is on Music, Audio routing.",
    );
    expect(musicTestFailed({ ok: false, message: "It is muted in the OBS mixer." })).toBe("It is muted in the OBS mixer.");
    expect(musicTestFailed({ ok: false, message: null })).toBeUndefined();
  });

  it("names its scenes, and why it is not in the others", () => {
    expect(sceneList(["Gameplay", "BRB", "Raid"])).toBe('"Gameplay", "BRB" and "Raid"');
    expect(dbWords(-12)).toBe("−12 dB");
    expect(dbWords(-3.26)).toBe("−3.3 dB");
    const r = routing({
      missingScenes: ["BRB", "Raid", "Chat", "Old", "Q&A"],
      hiddenScenes: ["BRB"],
      takenOut: ["Raid"],
      newScenes: ["Chat"],
      leftOut: ["Old"],
    });
    expect(musicSceneChips(r).map((c) => c.label)).toEqual([
      "Gameplay",
      "Hidden in BRB",
      "Missing from Raid",
      "New scene: Chat",
      "Left out of Old",
      "Not in Q&A",
    ]);
    // Scenes left out on purpose are not counted as missing.
    expect(musicSourceChip(r)).toEqual({ tone: "warn", label: "Missing from 4 scenes" });
    expect(musicSourceChip(routing({ missingScenes: ["Old"], leftOut: ["Old"] }))).toEqual({ tone: "good", label: "In every scene" });
    expect(musicSourceChip(routing({ source: "missing", removed: true }))).toEqual({ tone: "neutral", label: "Removed by you" });
    expect(musicSourceChip(routing({ source: "missing" }))).toEqual({ tone: "warn", label: "Not in OBS" });
    expect(musicSourceChip(null).label).toBe("OBS not connected");
  });
});

it("puts the whole music source back as it was, or only into the scenes that lost it", () => {
  expect(musicPutBackLook({ whole: true }, routing())).toMatchObject({ repair: "before", leaveOut: [] });
  expect(musicPutBackLook({ whole: false, scenes: ["BRB"] }, routing())).toMatchObject({ repair: ["BRB"], leaveOut: ["BRB"] });
});

it("says nothing of music in VODs while that is off, or before OBS was read", () => {
  const off = routing({ vodTrack: 2, vod: { on: true, state: "off", others: [] } });
  expect([vodLook(off), vodLook(routing({ source: "unknown", vod: null }))]).toEqual([null, null]);
});
