import { describe, expect, it } from "vitest";
import { type ObsSourceCheck, type ObsWindowState } from "@showsteward/protocol";
import { playedWords } from "./alerts-format.js";

describe("what the set-up assistant says once an alert was tried", () => {
  it("says it is a test only where the scene on air has the overlay, and otherwise which scene hasn't", () => {
    const obs = { status: "connected", currentScene: { name: "Just chatting", uuid: "u1" } } as ObsWindowState;
    const overlayIn = (sceneUuid: string) =>
      ({ connected: true, overlay: { status: "ok" }, inScenes: [{ sceneName: "x", sceneUuid }] }) as unknown as ObsSourceCheck;
    expect(playedWords("Raid", true, obs, overlayIn("u1"))).toEqual({
      kind: "done",
      title: "Playing the Raid alert in OBS",
      text: "It is a test: nothing is sent to Twitch.",
    });
    expect(playedWords("Raid", true, obs, overlayIn("u2")).text).toContain('"Just chatting" does not have ShowSteward Overlay');
  });
});
