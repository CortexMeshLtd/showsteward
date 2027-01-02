import { describe, expect, it } from "vitest";
import { playlistOrder, readRecentPlaylists } from "./playlist-menu.js";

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
  it("leaves out a last used one that was deleted, and lets the next take its place", () => {
    const { recent: lead } = playlistOrder(PLAYLISTS, ["gone", id("Boss fights"), id("BRB loop"), id("Ending the stream")], "");
    expect(names(lead)).toEqual(["Boss fights", "BRB loop", "Ending the stream"]);
  });
});

describe("the last used list", () => {
  it("reads back only a list of ids; anything else is an empty list", () => {
    expect(readRecentPlaylists('["a",3,"b"]')).toEqual(["a", "b"]);
    expect(readRecentPlaylists(null)).toEqual([]);
    expect(readRecentPlaylists("{")).toEqual([]);
    expect(readRecentPlaylists('{"a":1}')).toEqual([]);
  });
});
