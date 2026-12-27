import { describe, expect, it } from "vitest";
import { playlistOrder, readRecentPlaylists, RECENT_KEPT, usedPlaylist } from "./playlist-menu.js";

// The audit's fill: playlists in the order they were made, some with long names.
const NAMES = [
  "Starting soon",
  "Boss fights",
  "Cosy building",
  "BRB loop",
  "Christmas stream 2026 (family friendly, no swearing in any of the tracks)",
  "Charity marathon 2026: hours 1 to 6",
  "Ending the stream",
  "Elden Ring co-op nights",
  "Charity marathon 2026: hours 7 to 12",
  "boss rush",
];
const PLAYLISTS = NAMES.map((name, i) => ({ id: `p${i}`, name }));
const id = (name: string): string => PLAYLISTS.find((p) => p.name === name)!.id;
const names = (list: readonly { name: string }[]): string[] => list.map((p) => p.name);

describe("Add to playlist: the last used first, then the rest by name", () => {
  it("puts the three added to last first, newest first, and every other one by name, ignoring case", () => {
    const recent = ["Charity marathon 2026: hours 1 to 6", "Boss fights", "Cosy building", "Starting soon"].map(id);
    const { recent: lead, rest } = playlistOrder(PLAYLISTS, recent, "");
    expect(names(lead)).toEqual(["Charity marathon 2026: hours 1 to 6", "Boss fights", "Cosy building"]);
    expect(names(rest)).toEqual([
      "boss rush",
      "BRB loop",
      "Charity marathon 2026: hours 7 to 12",
      "Christmas stream 2026 (family friendly, no swearing in any of the tracks)",
      "Elden Ring co-op nights",
      "Ending the stream",
      "Starting soon",
    ]);
    expect(lead.length + rest.length).toBe(PLAYLISTS.length);
  });

  it("leaves out a last used one that was deleted, and lets the next take its place", () => {
    const { recent: lead } = playlistOrder(PLAYLISTS, ["gone", id("Boss fights"), id("BRB loop"), id("Ending the stream")], "");
    expect(names(lead)).toEqual(["Boss fights", "BRB loop", "Ending the stream"]);
  });

  it("narrows both groups to the names with what is typed in them, in any case", () => {
    const { recent: lead, rest } = playlistOrder(PLAYLISTS, [id("Boss fights"), id("Cosy building")], "  BOSS ");
    expect(names(lead)).toEqual(["Boss fights"]);
    expect(names(rest)).toEqual(["boss rush"]);
    expect(playlistOrder(PLAYLISTS, [], "nothing like it")).toEqual({ recent: [], rest: [] });
  });
});

describe("the last used list", () => {
  it("moves a playlist added to again to the front, once, and keeps at most ten", () => {
    expect(usedPlaylist(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
    const long = Array.from({ length: RECENT_KEPT }, (_, i) => `p${i}`);
    expect(usedPlaylist(long, "new")).toEqual(["new", ...long.slice(0, RECENT_KEPT - 1)]);
  });

  it("reads back only a list of ids; anything else is an empty list", () => {
    expect(readRecentPlaylists('["a",3,"b"]')).toEqual(["a", "b"]);
    expect(readRecentPlaylists(null)).toEqual([]);
    expect(readRecentPlaylists("{")).toEqual([]);
    expect(readRecentPlaylists('{"a":1}')).toEqual([]);
  });
});
