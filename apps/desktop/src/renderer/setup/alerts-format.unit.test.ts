import { describe, expect, it } from "vitest";
import type { ObsSourceCheck, ObsWindowState } from "@showsteward/protocol";
import { playedWords } from "./alerts-format.js";

describe("pressing play on W-09", () => {
  const scene = { name: "Just chatting", uuid: "u1" };
  const obs = (connected: boolean) => ({ status: connected ? "connected" : "off", currentScene: connected ? scene : null }) as ObsWindowState;
  const check = (status: "ok" | "missing", scenes: string[]) =>
    ({ connected: true, overlay: { status }, inScenes: scenes.map((sceneUuid) => ({ sceneName: "x", sceneUuid })) }) as unknown as ObsSourceCheck;

  it("says it is playing only when the overlay's page is open, and when the scene on air has no overlay", () => {
    expect(playedWords("Raid", true, obs(true), check("ok", ["u1"]))).toEqual({
      kind: "done",
      title: "Playing the Raid alert in OBS",
      text: "It is a test: nothing is sent to Twitch.",
    });
    expect(playedWords("Raid", true, obs(true), check("ok", ["u2"])).text).toContain('"Just chatting" does not have ShowSteward Overlay');
  });

  it("says why nothing played", () => {
    expect(playedWords("Raid", false, obs(false), null).title).toBe("Nothing played: OBS is not connected");
    expect(playedWords("Raid", false, obs(true), check("missing", [])).title).toBe("Nothing played: ShowSteward Overlay is not in OBS yet");
    expect(playedWords("Raid", false, obs(true), check("ok", ["u1"])).title).toBe("Nothing played: the overlay is not open in OBS");
    expect(playedWords("Raid", false, obs(true), null).title).toBe("Nothing played: the overlay is not open in OBS");
  });
});
