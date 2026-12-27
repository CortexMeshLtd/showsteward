import { describe, expect, it } from "vitest";
import { musicActionGap } from "../rules/music-words.js";
import { musicChoice, musicChoices, musicFor, type MusicChoice } from "./show-music.js";

const playlist = { type: "action" as const, action: "music.play", params: { playlist: "pl1", when: "now" } };
const lists = [{ id: "pl1", name: "Wind down" }];

describe("the music row", () => {
  it("reads back every choice it offers", () => {
    for (const { value } of musicChoices(lists, "playlist:pl1")) {
      const action = musicFor(value, playlist);
      expect(action.type === "action" && musicChoice(action)).toBe(value);
    }
  });
  it("keeps what was set when the same is chosen again", () => {
    const lower = { type: "action" as const, action: "music.control", params: { do: "lower", percent: 35, seconds: 3 } };
    expect(musicFor("lower", lower)).toBe(lower);
  });
  it("asks for a track when that is wanted and no playlist was chosen", () => {
    const track = musicFor("more", { type: "action", action: "music.control", params: { do: "pause" } });
    expect(track.type === "action" && musicActionGap(track)).toBe("Choose a track.");
  });
  it("still shows a playlist that has gone, and a choice only a rule can have made", () => {
    const labels = (now: MusicChoice) => musicChoices(lists, now).map((c) => c.label);
    expect(labels("playlist:old")).toContain("A playlist that has gone");
    expect(labels("playlist:pl1")).not.toContain("Play or pause it");
    expect(labels("toggle")).toContain("Play or pause it");
  });
});
