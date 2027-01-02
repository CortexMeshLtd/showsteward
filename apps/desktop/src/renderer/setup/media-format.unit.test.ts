import { describe, expect, it } from "vitest";
import type { MusicSource, OtherAppsState, PlexState } from "@showsteward/protocol";
import { cantPlay, choicesOf, picksNow, pressed } from "./media-format.js";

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

  it("ticks what is set up already, and keeps what was ticked while that isn't known", () => {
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
    expect(picksNow([], true, { ...nothing, sources: [folder()] }).none).toBe(false);
  });
});

it("unticks a card of Where is your music? that is pressed again", () => {
  const ticked = pressed({ music: new Set(), none: false }, "websites");
  expect([choicesOf(ticked), choicesOf(pressed(ticked, "websites"))]).toEqual([["websites"], []]);
});

describe("Choose your music folders (W-12)", () => {
  it("never calls a damaged file a format", () => {
    expect(cantPlay([folder({ unplayable: 1, unplayableFormats: ["Can't be read"] })])).toMatchObject({
      small: "Could not be read",
      title: "1 file can't be played yet",
      text: "ShowSteward could not read it, so it may be damaged. Everything else is ready.",
    });
    const reading = folder({ unplayable: 3, unplayableFormats: ["WMA", "Can't be read"], status: { state: "scanning", done: 1, total: 9 } });
    expect(cantPlay([reading])?.text).toBe("They are in WMA format, or could not be read. Convert them to FLAC or MP3 and they appear by themselves.");
  });
});
