import { describe, expect, it } from "vitest";
import type { MusicRouting } from "@showsteward/protocol";
import { dbWords, musicPutBackLook, musicSceneChips, musicSourceChip, sceneList, vodLook } from "./music-source-format.js";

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

  it("says what Put it back will do: the whole source with its volume, or the scenes it was taken out of", () => {
    const whole = musicPutBackLook({ whole: true }, routing({ volumeDb: -12 }));
    expect(whole).toMatchObject({ title: "ShowSteward Music is missing from OBS", repair: "before", leaveOut: [] });
    expect(whole.steps).toContain("Set its mixer volume to where it was (−12 dB)");
    const one = musicPutBackLook({ whole: false, scenes: ["BRB"] }, routing({ volumeDb: -12 }));
    expect(one).toMatchObject({ title: 'ShowSteward Music is missing from the scene "BRB"', repair: ["BRB"], leaveOut: ["BRB"] });
    expect(one.steps.join(" ")).not.toContain("volume");
  });

  it("says whether music is kept out of VODs, with a button only where one press puts it right", () => {
    const look = (state: NonNullable<MusicRouting["vod"]>["state"]) => vodLook(routing({ vodTrack: 2, vod: { on: true, state, others: [] } }));
    expect(look("working")).toMatchObject({ tone: "good", fix: null });
    expect(look("music-on-track")).toMatchObject({ tone: "warn", fix: "Keep music off Track 2" });
    expect(look("switched-off")).toMatchObject({ tone: "warn", fix: "Switch it on" });
    for (const state of ["next-stream", "same-track", "not-twitch"] as const) expect(look(state)?.fix, state).toBeNull();
    expect(vodLook(routing({ vod: { on: false, state: "off", others: [] } }))).toBeNull();
    expect(vodLook(routing({ vod: null }))?.tone).toBe("neutral");
    expect(vodLook(routing({ source: "unknown", vod: null }))).toBeNull();
  });
});
