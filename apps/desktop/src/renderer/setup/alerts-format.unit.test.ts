import { describe, expect, it } from "vitest";
import { ALERT_SETS, ALERT_TYPES, setAnimationFor, type AlertsList, type ObsSourceCheck, type ObsWindowState } from "@showsteward/protocol";
import { changesFor, keptNote, moreKinds, playedWords } from "./alerts-format.js";

/** Every alert playing a set's own animation, with some changed. */
function list(set: string, changed: Record<string, string> = {}, named: string | null = set): AlertsList {
  const alerts = ALERT_TYPES.map((t) => {
    const id = changed[t.key] ?? setAnimationFor(set, t.key)!.id;
    return {
      id: t.key,
      type: t.key,
      name: `${t.label} alert`,
      enabled: true,
      builtIn: true,
      editable: true,
      problem: null,
      animation: { id, name: id },
      sound: null,
      variations: { count: 0, by: null },
    };
  });
  return { alerts, set: named, enabledCount: alerts.length };
}

describe("W-09's alert sets", () => {
  it("counts every alert a set covers beyond the six named", () => {
    for (const s of ALERT_SETS) expect(moreKinds(s.id)).toBe(ALERT_TYPES.length - 6);
  });

  it("asks nothing when every alert plays what its set gave it, and nothing changes for the set in use", () => {
    expect(changesFor(list("marquee"), "marquee")).toEqual({ changes: [], chosen: false });
    const { changes, chosen } = changesFor(list("marquee"), "neon");
    expect(changes).toHaveLength(ALERT_TYPES.length);
    expect(chosen).toBe(false);
  });

  it("asks when one alert plays something chosen for it: another set's, any other, or one that borrows", () => {
    expect(changesFor(list("marquee", { follow: "confetti-burst" }, null), "neon")).toMatchObject({
      chosen: true,
      changes: expect.arrayContaining([{ title: "Follow", from: "confetti-burst" }]) as unknown,
    });
    // A watch streak is not counted in the list's set, so the set still reads "marquee".
    expect(changesFor(list("marquee", { "watch-streak": "confetti-burst" }), "neon").chosen).toBe(true);
  });

  it("says the alerts are kept when they are on none of the four", () => {
    expect(keptNote(list("cosy"), null)).toBeNull();
    expect(keptNote(list("marquee", { follow: "confetti-burst" }, null), null)?.title).toBe("Your alerts are a mix you chose yourself");
    expect(keptNote(list("marquee", {}, "pixel-party"), "Pixel party")?.title).toBe("Your alerts use your own set, Pixel party");
  });
});

describe("pressing play on W-09", () => {
  const scene = { name: "Just chatting", uuid: "u1" };
  const obs = (connected: boolean) => ({ status: connected ? "connected" : "off", currentScene: connected ? scene : null }) as ObsWindowState;
  const check = (status: "ok" | "missing", scenes: string[]) =>
    ({ connected: true, overlay: { status }, inScenes: scenes.map((sceneUuid) => ({ sceneName: "x", sceneUuid })) }) as unknown as ObsSourceCheck;

  it("says it is playing only when an overlay page got it, and when the scene on air has no overlay", () => {
    expect(playedWords("Arcade", "Raid", 1, obs(true), check("ok", ["u1"]))).toEqual({
      kind: "done",
      title: "Playing Arcade in OBS",
      text: "The Raid alert, as a test.",
    });
    expect(playedWords("Arcade", "Raid", 1, obs(true), check("ok", ["u2"])).text).toContain('"Just chatting" does not have ShowSteward Overlay');
  });

  it("says why nothing played", () => {
    expect(playedWords("Arcade", "Raid", 0, obs(false), null).title).toBe("Nothing played: OBS is not connected");
    expect(playedWords("Arcade", "Raid", 0, obs(true), check("missing", [])).title).toBe("Nothing played: ShowSteward Overlay is not in OBS yet");
    expect(playedWords("Arcade", "Raid", 0, obs(true), check("ok", ["u1"])).title).toBe("Nothing played: the overlay is not open in OBS");
    expect(playedWords("Arcade", "Raid", 0, obs(true), null).title).toBe("Nothing played: the overlay is not open in OBS");
  });
});
