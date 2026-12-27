import { describe, expect, it } from "vitest";
import type { MusicRouting, MusicStateView } from "@showsteward/protocol";
import { musicWarnings, onlyYou, positionNow, REPEAT, underTitle } from "./music-format.js";

const track = {
  provider: "local" as const,
  id: "a",
  source: null,
  title: "Paperweight Waltz",
  artist: "Hold Music Heroes",
  album: "Evening Light",
  albumId: null,
  artistId: null,
  durationMs: 211_000,
  artwork: null,
  label: "stream" as const,
  available: true,
  why: null,
  favourite: false,
  excluded: false,
};
const state: MusicStateView = {
  status: "playing",
  track,
  positionSec: 72,
  durationSec: 211,
  at: 1_000,
  onStream: true,
  playingFrom: "queue",
  requestedBy: null,
  sendToStream: true,
  streamVolume: 0.45,
  listenVolume: 0.7,
  shuffle: false,
  repeat: "all",
  ducked: false,
  playlist: null,
  queueCount: 0,
  hasMusic: true,
  problem: null,
};

describe("the Music panel's figures (D-15)", () => {
  it("counts on while the track plays, stops at its end, and stands still when paused", () => {
    expect(positionNow(state, 11_000)).toBe(82);
    expect(positionNow(state, 1_000_000)).toBe(211);
    expect(positionNow({ ...state, durationSec: 0 }, 301_000)).toBe(372); // length not known
    expect(positionNow({ ...state, status: "paused" }, 11_000)).toBe(72);
    expect(positionNow(state, 0)).toBe(72); // a clock behind the Core's never goes backwards
  });

  it("says who asked for a track, and why only the streamer hears it", () => {
    expect(underTitle(track, "mossy_owl")).toBe("Hold Music Heroes · Evening Light · requested by mossy_owl");
    expect(onlyYou(state)).toBeNull();
    expect(onlyYou({ ...state, onStream: false, track: { ...track, label: "listen-only" } })).toContain('labelled "Do not stream"');
    expect(onlyYou({ ...state, onStream: false, sendToStream: false })).toContain('"Send music to stream" is off');
    // Not on stream for another reason (the source is missing): the warning strip says that.
    expect(onlyYou({ ...state, onStream: false })).toBeNull();
    expect(onlyYou({ ...state, onStream: false, sendToStream: false, status: "paused" })).toBeNull();
  });

  it("goes round all three repeats", () => {
    expect([REPEAT.off.next, REPEAT.all.next, REPEAT.one.next]).toEqual(["all", "one", "off"]);
  });

  it("warns about the missing source only when the streamer's music goes to the stream, and not after Remove from OBS (D-18)", () => {
    const routing: MusicRouting = { source: "missing", scenes: [], missingScenes: [], monitoring: false, listening: true, problem: null };
    expect(musicWarnings(routing, state)).toMatchObject([{ code: "music-missing", action: "put-back" }]);
    expect(musicWarnings(routing, { ...state, hasMusic: false })).toEqual([]);
    expect(musicWarnings(routing, { ...state, sendToStream: false })).toEqual([]);
    expect(musicWarnings({ ...routing, removed: true }, state)).toEqual([]);
    expect(musicWarnings({ ...routing, source: "unknown" }, state)).toEqual([]);
    expect(musicWarnings(null, null)).toEqual([]);
  });

  it("names the scenes it was taken out of (X-05) and asks about one new scene at a time (decision record 3)", () => {
    const routing: MusicRouting = {
      source: "connected",
      scenes: ["Live"],
      missingScenes: ["Gameplay", "Raid", "Outro"],
      monitoring: false,
      listening: true,
      problem: null,
      takenOut: ["Gameplay"],
      newScenes: ["Raid", "Outro"],
    };
    expect(musicWarnings(routing, state)).toEqual([
      expect.objectContaining({
        code: "music-taken-out",
        title: '"ShowSteward Music" is missing from the scene "Gameplay"',
        action: "put-back",
        scenes: ["Gameplay"],
      }),
      expect.objectContaining({ code: "music-new-scene", title: 'New scene "Raid": add your music to it?', action: "music-new-scene", scenes: ["Raid"] }),
    ]);
    expect(musicWarnings({ ...routing, takenOut: ["A", "B"], newScenes: [] }, state)).toEqual([
      expect.objectContaining({ title: '"ShowSteward Music" is missing from 2 scenes', text: 'Viewers don\'t hear your music in "A" and "B".' }),
    ]);
  });
});
