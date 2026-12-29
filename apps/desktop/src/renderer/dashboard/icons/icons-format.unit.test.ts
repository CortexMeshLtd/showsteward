// What the main window's icons say (D-62 to D-70).
import { describe, expect, it } from "vitest";
import type { MusicRouting, MusicStateView } from "@showsteward/protocol";
import { asleepLabel, infoLabel, musicLook, notReaching, rewardsLabel, songPercent } from "./icons-format.js";

const track: NonNullable<MusicStateView["track"]> = {
  provider: "local",
  id: "a",
  source: null,
  title: "Slow Tide",
  artist: "Kettle & Fern",
  album: "Evening Light",
  albumId: null,
  artistId: null,
  durationMs: 200_000,
  artwork: null,
  label: "stream",
  available: true,
  why: null,
  favourite: false,
  excluded: false,
};
const playing: MusicStateView = {
  status: "playing",
  track,
  positionSec: 50,
  durationSec: 200,
  at: 1_000,
  onStream: true,
  playingFrom: "queue",
  requestedBy: null,
  sendToStream: true,
  streamVolume: 0.45,
  listenVolume: 0.7,
  shuffle: false,
  repeat: "off",
  ducked: false,
  playlist: null,
  queueCount: 0,
  hasMusic: true,
  problem: null,
};
const inObs: MusicRouting = { source: "connected", scenes: [], missingScenes: [], monitoring: false, listening: true, problem: null };

describe("the music icon (D-63)", () => {
  it("moves while a song plays, and stands still with a pause sign while it doesn't", () => {
    expect(musicLook(playing, inObs, true)).toEqual({ mark: "playing", badge: null, label: "Music. Playing: Slow Tide, Kettle & Fern" });
    expect(musicLook({ ...playing, status: "paused" }, inObs, true)).toEqual({
      mark: "paused",
      badge: null,
      label: "Music. Paused: Slow Tide, Kettle & Fern",
    });
  });

  it("is the plain icon with nothing playing, and while it isn't known", () => {
    const plain = { mark: "none", badge: null, label: "Music" };
    expect(musicLook(null, null, true)).toEqual(plain);
    expect(musicLook({ ...playing, track: null, status: "idle" }, inObs, true)).toEqual(plain);
    expect(musicLook(playing, inObs, false)).toEqual(plain);
  });

  it("says when only the streamer hears it, by their own choice, apart from when it should reach the stream and doesn't", () => {
    const mine = { ...playing, onStream: false, sendToStream: false };
    expect(musicLook(mine, inObs, true)).toMatchObject({ badge: "me", label: expect.stringContaining("Only you hear it") as string });
    expect(notReaching(mine, inObs)).toBeNull();
    const lost = { ...playing, onStream: false };
    expect(musicLook(lost, { ...inObs, source: "missing" }, true)).toMatchObject({
      badge: "bad",
      label: expect.stringContaining("It isn't reaching your stream") as string,
    });
    expect(notReaching(lost, { ...inObs, source: "missing" })).toBe('"ShowSteward Music" is missing from OBS');
  });

  it("fills its ring as the song goes, and leaves it empty for one with no length", () => {
    expect(songPercent(playing, 1_000)).toBe(25);
    expect(songPercent(playing, 11_000)).toBe(30);
    expect(songPercent(playing, 999_000)).toBe(100);
    expect(songPercent({ ...playing, durationSec: 0 }, 11_000)).toBe(0);
  });
});

describe("the other icons' names", () => {
  it("say what is going on in them", () => {
    expect(asleepLabel("Giveaway")).toBe("Giveaway. Wakes up when you go live");
    expect([rewardsLabel(0), rewardsLabel(3)]).toEqual(["Reward requests", "Reward requests, 3 waiting"]);
    expect(infoLabel("Copper castle")).toBe("Stream info: Copper castle");
    expect(infoLabel(null)).toBe("Stream info");
  });
});
