import type { MusicTrack } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { ALL_TICKED, isTicked, nextSort, NO_TICKS, sortedRows, tickedPlaces, tickRow, type Ticks } from "./track-list.js";

const keys = ["a", "b", "c", "d", "e"];
const keyAt = (i: number): string | null => keys[i] ?? null;
const ticked = (ticks: Ticks, count = keys.length, at = keyAt): number[] => tickedPlaces(ticks, count, at);

describe("ticking rows (UX-094)", () => {
  it("ticks and unticks one row at a time", () => {
    let t = tickRow(NO_TICKS, 5, keyAt, 1, true, false);
    t = tickRow(t, 5, keyAt, 3, true, false);
    expect(ticked(t)).toEqual([1, 3]);
    t = tickRow(t, 5, keyAt, 1, false, false);
    expect(ticked(t)).toEqual([3]);
    expect(isTicked(t, "d")).toBe(true);
    expect(isTicked(t, null)).toBe(false);
  });

  it("Shift and click ticks every row from the one ticked last, either way", () => {
    const down = tickRow(tickRow(NO_TICKS, 5, keyAt, 1, true, false), 5, keyAt, 3, true, true);
    expect(ticked(down)).toEqual([1, 2, 3]);
    const up = tickRow(tickRow(NO_TICKS, 5, keyAt, 4, true, false), 5, keyAt, 2, true, true);
    expect(ticked(up)).toEqual([2, 3, 4]);
    // With nothing ticked before, Shift ticks the one row.
    expect(ticked(tickRow(NO_TICKS, 5, keyAt, 2, true, true))).toEqual([2]);
    // Unticking with Shift clears the range.
    expect(ticked(tickRow(tickRow(ALL_TICKED, 5, keyAt, 0, false, false), 5, keyAt, 2, false, true))).toEqual([3, 4]);
  });

  it("the range follows the row ticked last to where it is now, after the list changed order", () => {
    const t = tickRow(NO_TICKS, 5, keyAt, 0, true, false);
    const moved = ["b", "c", "a", "d", "e"];
    expect(
      ticked(
        tickRow(t, 5, (i) => moved[i] ?? null, 4, true, true),
        5,
        (i) => moved[i] ?? null,
      ),
    ).toEqual([2, 3, 4]);
  });

  it("every row ticked counts the rows read later too, and keeps those unticked since", () => {
    let t = tickRow(ALL_TICKED, 5, keyAt, 1, false, false);
    expect(ticked(t)).toEqual([0, 2, 3, 4]);
    // Rows still being read are not counted until they are there.
    expect(ticked(t, 5, (i) => (i < 3 ? keys[i]! : null))).toEqual([0, 2]);
    t = tickRow(t, 5, keyAt, 1, true, false);
    expect(ticked(t)).toEqual([0, 1, 2, 3, 4]);
  });
});

const track = (title: string, artist: string, album: string | null, durationMs: number): MusicTrack => ({ title, artist, album, durationMs }) as MusicTrack;
const rows = [
  track("b side", "Zed", "Ok", 3000),
  track("A side", "", null, 1000),
  track("track 10", "alpha", "Mid", 0),
  track("Track 9", "Alpha", "Mid", 2000),
];
const titles = (list: readonly MusicTrack[]): string[] => list.map((t) => t.title);

describe("sorting by a column heading (UX-087)", () => {
  it("A to Z ignores case and reads numbers as numbers; Z to A turns it round", () => {
    expect(titles(sortedRows(rows, (t) => t, { by: "title", down: false }))).toEqual(["A side", "b side", "Track 9", "track 10"]);
    expect(titles(sortedRows(rows, (t) => t, { by: "title", down: true }))).toEqual(["track 10", "Track 9", "b side", "A side"]);
  });

  it("rows with nothing in the column go last either way, and equal rows keep their order", () => {
    expect(titles(sortedRows(rows, (t) => t, { by: "artist", down: false }))).toEqual(["track 10", "Track 9", "b side", "A side"]);
    expect(titles(sortedRows(rows, (t) => t, { by: "artist", down: true }))).toEqual(["b side", "track 10", "Track 9", "A side"]);
    expect(titles(sortedRows(rows, (t) => t, { by: "length", down: false }))).toEqual(["A side", "Track 9", "b side", "track 10"]);
  });

  it("no sort keeps the list's own order; a row's own value wins over the track's", () => {
    expect(titles(sortedRows(rows, (t) => t, null))).toEqual(titles(rows));
    const files = new Map(rows.map((t, i) => [t, `0${4 - i}.mp3`]));
    expect(
      titles(
        sortedRows(
          rows,
          (t) => t,
          { by: "name", down: false },
          (t, by) => (by === "name" ? files.get(t) : undefined),
        ),
      ),
    ).toEqual(["Track 9", "track 10", "A side", "b side"]);
  });

  it("a heading pressed goes A to Z, Z to A, then back to the list's own order", () => {
    const first = nextSort(null, "artist");
    expect(first).toEqual({ by: "artist", down: false });
    const second = nextSort(first, "artist");
    expect(second).toEqual({ by: "artist", down: true });
    expect(nextSort(second, "artist")).toBeNull();
    expect(nextSort(second, "title")).toEqual({ by: "title", down: false });
  });
});
