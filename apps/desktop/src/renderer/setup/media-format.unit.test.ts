import { describe, expect, it } from "vitest";
import type { MusicSource, OtherAppsState, PlexState } from "@showsteward/protocol";
import type { CharityService } from "../donations/donations-format.js";
import { afterMusicPage, campaignSoFar, cantPlay, choicesOf, folderLine, picksNow, pressed } from "./media-format.js";

const folder = (more: Partial<MusicSource> = {}): MusicSource => ({
  id: "local/a",
  provider: "local",
  name: "D:\\Music",
  label: "stream",
  note: "",
  tracks: 412,
  status: { state: "ready", checkedAt: 1, addedToday: 0 },
  network: false,
  unplayable: 0,
  ...more,
});
const plex = (status: "signed-out" | "signed-in"): PlexState =>
  ({ account: status === "signed-in" ? { status, name: "mossy_owl" } : { status }, servers: null, server: null, libraries: [] }) as unknown as PlexState;
const apps = (more: Partial<OtherAppsState>): OtherAppsState => ({ available: true, why: null, on: false, follow: [], found: [], now: null, ...more });

describe("Where is your music? (W-11)", () => {
  const nothing = { sources: [], plex: plex("signed-out"), otherApps: apps({}) };

  it("ticks what is set up already, and what was ticked before", () => {
    expect(choicesOf(picksNow([], false, nothing))).toEqual([]);
    expect(choicesOf(picksNow([], false, { sources: [folder()], plex: plex("signed-in"), otherApps: apps({ on: true }) }))).toEqual([
      "folders",
      "plex",
      "other-app",
    ]);
    // A Plex library is in the sources too: it is not a folder.
    expect(choicesOf(picksNow(["websites"], false, { ...nothing, sources: [folder({ provider: "plex" })] }))).toEqual(["websites"]);
    // Switched off in the Studio since, or not offered on this computer.
    expect(choicesOf(picksNow(["other-app"], false, nothing))).toEqual([]);
    expect(choicesOf(picksNow([], false, { ...nothing, otherApps: apps({ available: false, on: true }) }))).toEqual([]);
    // Nothing is known while the background service is away: what was ticked stays.
    expect(choicesOf(picksNow(["other-app"], false, { sources: null, plex: null, otherApps: null }))).toEqual(["other-app"]);
    expect(picksNow([], true, nothing).none).toBe(true);
    expect(picksNow([], true, { ...nothing, sources: [folder()] }).none).toBe(false);
  });

  it("No music for now unticks the others, and any of them unticks it", () => {
    const two = pressed(pressed({ music: new Set(), none: false }, "plex"), "folders");
    expect(choicesOf(two)).toEqual(["folders", "plex"]);
    const none = pressed(two, "none");
    expect([choicesOf(none), none.none]).toEqual([[], true]);
    const again = pressed(none, "websites");
    expect([choicesOf(again), again.none]).toEqual([["websites"], false]);
    expect(choicesOf(pressed(again, "websites"))).toEqual([]);
  });

  it("goes only to the pages that are needed, and the step is done only when there is some music", () => {
    expect(afterMusicPage("music", ["folders", "plex"], false)).toBe("music/folders");
    expect(afterMusicPage("music/folders", ["folders", "plex"], false)).toBe("music/plex");
    expect(afterMusicPage("music/folders", ["folders"], true)).toBe("done");
    expect(afterMusicPage("music/folders", ["folders"], false)).toBe("skipped");
    expect(afterMusicPage("music/plex", ["plex", "websites"], false)).toBe("done");
    expect(afterMusicPage("music", ["other-app"], false)).toBe("done");
    expect(afterMusicPage("music", [], false)).toBe("skipped");
  });
});

describe("Choose your music folders (W-12)", () => {
  it("says what is in a folder, how far reading it is, and why it can't be reached", () => {
    expect(folderLine(folder({ albums: 38 }))).toBe("412 tracks · 38 albums");
    expect(folderLine(folder({ tracks: 1, albums: 0 }))).toBe("1 track");
    expect(folderLine(folder({ tracks: 0 }))).toBe("No music in this folder");
    expect(folderLine(folder({ status: { state: "scanning", done: 148, total: 1310 } }))).toBe("Reading 148 of 1,310 files…");
    expect(folderLine(folder({ status: { state: "scanning", done: 1, total: null } }))).toBe("Reading, 1 file so far…");
    expect(folderLine(folder({ status: { state: "unreachable", why: "The drive isn't plugged in." } }))).toBe("The drive isn't plugged in.");
  });

  it("names the formats that were found, from every folder, and never calls a damaged file a format", () => {
    expect(cantPlay([folder()])).toBeNull();
    expect(cantPlay([folder({ unplayable: 5, unplayableFormats: ["ALAC"] }), folder({ unplayable: 2, unplayableFormats: ["WMA", "ALAC"] })])).toEqual({
      count: 7,
      small: "ALAC and WMA files",
      title: "7 files can't be played yet",
      text: "They are in ALAC and WMA format. Convert them to FLAC or MP3 and they appear by themselves. Everything else is ready.",
    });
    expect(cantPlay([folder({ unplayable: 1, unplayableFormats: ["Can't be read"] })])).toMatchObject({
      small: "Could not be read",
      title: "1 file can't be played yet",
      text: "ShowSteward could not read it, so it may be damaged. Everything else is ready.",
    });
    const reading = folder({ unplayable: 3, unplayableFormats: ["WMA", "Can't be read"], status: { state: "scanning", done: 1, total: 9 } });
    expect(cantPlay([reading])?.text).toBe("They are in WMA format, or could not be read. Convert them to FLAC or MP3 and they appear by themselves.");
  });
});

describe("Donations (W-15)", () => {
  it("says the campaign and how far it has got, with or without a goal", () => {
    const tiltify = (goal: number | null): CharityService =>
      ({
        provider: "tiltify",
        campaign: { name: "Build for SpecialEffect", raised: { value: 340, currency: "GBP" }, goal: goal && { value: goal, currency: "GBP" } },
      }) as unknown as CharityService;
    expect(campaignSoFar(tiltify(500))).toBe("Build for SpecialEffect · £340.00 raised of £500.00");
    expect(campaignSoFar(tiltify(null))).toBe("Build for SpecialEffect · £340.00 raised");
    expect(campaignSoFar({ provider: "twitch-charity", campaign: null } as unknown as CharityService)).toBe("No charity campaign is running on Twitch");
  });
});
