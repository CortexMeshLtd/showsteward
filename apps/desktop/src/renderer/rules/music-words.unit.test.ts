import { describe, expect, it } from "vitest";
import type { ActionNode } from "@showsteward/protocol";
import { musicActionGap, musicDoParams, musicNewParams } from "./music-words.js";
import { NO_LABELS, stepDetail, stepTitle } from "./rule-words.js";

const act = (action: string, params: Record<string, unknown>): Extract<ActionNode, { type: "action" }> => ({ type: "action", action, params });
const words = (node: ActionNode, labels = NO_LABELS): (string | null)[] => [stepTitle(node, labels), stepDetail(node, labels)];

describe("the music steps in the rule editor (S-17)", () => {
  it("are worded as the mock-up's, and changing what one does leaves nothing over from before", () => {
    expect(words(act("music.control", musicNewParams("music.control")!))).toEqual(["Lower the music", "To 20% on stream, over half a second"]);
    expect(words(act("music.control", musicDoParams("raise")))).toEqual(["Raise the music back", "To where it was, over 2 seconds"]);
    expect(words(act("music.control", { do: "lower", percent: 10, seconds: 0 }))).toEqual(["Lower the music", "To 10% on stream"]);
    expect(words(act("music.control", musicDoParams("next")))).toEqual(["Skip to the next track", null]);
    expect(musicDoParams("pause")).toEqual({ do: "pause", percent: undefined, seconds: undefined });
  });

  it("name the playlist or track, say when it plays, and say what is still to choose", () => {
    const labels = { ...NO_LABELS, playlistName: (id: string) => (id === "p1" ? "Cosy building" : undefined) };
    expect(words(act("music.play", { playlist: "p1", when: "now" }), labels)).toEqual(['Play the playlist "Cosy building"', "Straight away"]);
    expect(words(act("music.play", { track: { provider: "local", id: "a" }, name: "Nether Sunrise", when: "last" }))).toEqual([
      'Queue "Nether Sunrise"',
      "At the end of the queue",
    ]);
    expect(musicActionGap(act("music.play", musicNewParams("music.play")!))).toBe("Choose a playlist.");
    expect(musicActionGap(act("music.play", { when: "now" }))).toBe("Choose a track.");
    expect(musicActionGap(act("music.play", { track: { provider: "local", id: "a" }, when: "now" }))).toBeNull();
  });
});
