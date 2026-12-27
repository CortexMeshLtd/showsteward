import { describe, expect, it } from "vitest";
import { hintsFrom, namesFrom, kindOf, unmangle } from "./read-tags.js";
import { isInside, isNetworkPath, refusal } from "./rules.js";

const windows = { platform: "win32" as const, env: { SystemRoot: "C:\\Windows" }, dataRoot: "C:\\Users\\a\\AppData\\Local\\ShowSteward" };
const no = (folder: string, real = folder, watched: { name: string; real: string | null }[] = []) => refusal(folder, real, watched, windows);

describe("which folders may be added", () => {
  it("not a drive, but a network share's top", () => {
    expect(no("D:\\")).toContain("whole drive");
    expect(no("N:\\", "\\\\nas\\music\\")).toBeNull();
    expect(no("D:\\Music")).toBeNull();
    expect(no("C:\\windows\\Media")).toContain("belongs to Windows");
    expect(no("C:\\Windows stuff")).toBeNull();
  });
  it("not twice, however it is written", () => {
    const watched = [{ name: "N:\\Music", real: "\\\\nas\\share\\Music" }];
    expect(no("\\\\NAS\\share\\music", "\\\\NAS\\share\\music", watched)).toContain("already watches that folder");
    expect(no("\\\\nas\\share\\Music\\Old", "\\\\nas\\share\\Music\\Old", watched)).toContain("is inside N:\\Music");
    expect(no("N:\\", "\\\\nas\\share\\", watched)).toContain("is inside that folder");
    expect(no("N:\\Music 2", "\\\\nas\\share\\Music 2", watched)).toBeNull();
  });
  it("knows the system's folders on a Mac", () => {
    const mac = { platform: "darwin" as const, env: {}, dataRoot: "/Users/a/Library/ShowSteward" };
    expect(refusal("/System/x", "/System/x", [], mac)).toContain("belongs to the system");
    expect(refusal("/Users/a/Music", "/Users/a/Music", [], mac)).toBeNull();
    expect(refusal("/Volumes/USB", "/Volumes/USB", [], mac)).toBeNull();
  });
  it("tells a network path from another way to write a local one", () => {
    expect([isNetworkPath("\\\\nas\\music"), isNetworkPath("\\\\?\\C:\\x"), isNetworkPath("D:\\x")]).toEqual([true, false, false]);
    expect(isInside("D:\\Music", "d:\\music\\A", "win32")).toBe(true);
    expect(isInside("/m", "/M/a", "linux")).toBe(false);
  });
});

/** Every name in a folder as the library would show it: [title, artist, number]. */
const folder = (names: string[]): [string, string, number | null][] => {
  const hint = hintsFrom(names);
  return names.map((name) => {
    const { title, artist, number } = namesFrom(name, hint(name));
    return [title, artist, number];
  });
};

describe("what the names in a folder say", () => {
  it("reads the owner's folder as Title - Artist, with the track numbers taken off", () => {
    const names = [
      "30 Lofi music 001 - Luisalvaz.wav",
      "31 Everything You Ever Dreamed - HoliznaCC0.mp3",
      "32 Pretty Little Lies - HoliznaCC0.mp3",
      "33 Lullabies - HoliznaCC0.mp3",
      "46 Cellar Door - HoliznaCC0.mp3",
    ];
    expect(folder(names)).toEqual([
      ["Lofi music 001", "Luisalvaz", 30],
      ["Everything You Ever Dreamed", "HoliznaCC0", 31],
      ["Pretty Little Lies", "HoliznaCC0", 32],
      ["Lullabies", "HoliznaCC0", 33],
      ["Cellar Door", "HoliznaCC0", 46],
    ]);
  });
  it("keeps an album of Artist - Title as it is, and a case or a space doesn't hide the artist", () => {
    expect(folder(["01 Nora Vale - Low Tide.mp3", "02 nora vale  - High Tide.mp3", "03 Nora Vale - Harbour.flac"])).toEqual([
      ["Low Tide", "Nora Vale", 1],
      ["High Tide", "nora vale", 2],
      ["Harbour", "Nora Vale", 3],
    ]);
    expect(folder(["Low Tide - Nora Vale.mp3", "High Tide - NORA VALE.mp3"])).toEqual([
      ["Low Tide", "Nora Vale", null],
      ["High Tide", "NORA VALE", null],
    ]);
  });
  it("reads a file alone, or a folder where nothing repeats, as Artist - Title", () => {
    expect(folder(["Everything You Ever Dreamed - HoliznaCC0.mp3"])).toEqual([["HoliznaCC0", "Everything You Ever Dreamed", null]]);
    expect(folder(["Nora Vale - Low Tide.mp3", "Sam Reed - Harbour.mp3", "notes about.mp3"])).toEqual([
      ["Low Tide", "Nora Vale", null],
      ["Harbour", "Sam Reed", null],
      ["notes about", "", null],
    ]);
  });
  it("in a folder of both kinds, goes by the artist each name shares", () => {
    const names = [
      "Nora Vale - Low Tide.mp3",
      "Nora Vale - High Tide.mp3",
      "Cellar Door - HoliznaCC0.mp3",
      "Lullabies - HoliznaCC0.mp3",
      "Pretty Little Lies - HoliznaCC0.mp3",
      "Lofi music 001 - Luisalvaz.wav",
      "ES_Harbour - Sam Reed.mp3",
    ];
    expect(folder(names)).toEqual([
      ["Low Tide", "Nora Vale", null],
      ["High Tide", "Nora Vale", null],
      ["Cellar Door", "HoliznaCC0", null],
      ["Lullabies", "HoliznaCC0", null],
      ["Pretty Little Lies", "HoliznaCC0", null],
      // Neither half shared: the folder's own way, which is Title - Artist here.
      ["Lofi music 001", "Luisalvaz", null],
      ["Harbour", "Sam Reed", null],
    ]);
  });
  it("keeps the number that is part of a title", () => {
    expect(folder(["7 Rings - Ariana Grande.mp3", "Thank U, Next - Ariana Grande.mp3"])).toEqual([
      ["7 Rings", "Ariana Grande", null],
      ["Thank U, Next", "Ariana Grande", null],
    ]);
    expect(folder(["7 Rings.mp3", "1999.mp3"])).toEqual([
      ["7 Rings", "", null],
      ["1999", "", null],
    ]);
    // Two names with the same number: not track numbers.
    expect(folder(["3 Little Birds - Bob Marley.mp3", "3 Libras - Bob Marley.mp3"])).toEqual([
      ["3 Little Birds", "Bob Marley", null],
      ["3 Libras", "Bob Marley", null],
    ]);
  });
  it("leaves Epidemic Sound's names to their own rule", () => {
    expect(folder(["ES_Low Tide - Nora Vale.mp3", "ES_High Tide - Sam Reed.mp3", "Sam Reed - Harbour.mp3"])).toEqual([
      ["Low Tide", "Nora Vale", null],
      ["High Tide", "Sam Reed", null],
      ["Harbour", "Sam Reed", null],
    ]);
  });
});

describe("what a file's name says", () => {
  it.each([
    ["Nora Vale - Low Tide.mp3", "Low Tide", "Nora Vale", null],
    ["03 Nora Vale - Low Tide.mp3", "Low Tide", "Nora Vale", 3],
    ["12 - Low Tide.flac", "Low Tide", "", 12],
    ["7 Rings.mp3", "7 Rings", "", null],
    ["1999.mp3", "1999", "", null],
    ["ES_Low Tide - Nora Vale.mp3", "Low Tide", "Nora Vale", null],
    ["low_tide.ogg", "low tide", "", null],
  ])("%s", (file, title, artist, number) => {
    expect(namesFrom(file)).toEqual({ title, artist, number });
  });
  it("keeps the same names for a file read alone", () => {
    expect(namesFrom("31 Everything You Ever Dreamed - HoliznaCC0.mp3")).toEqual({
      title: "HoliznaCC0",
      artist: "31 Everything You Ever Dreamed",
      number: null,
    });
  });
  it("puts right what a WAV file can't say", () => {
    expect(unmangle("CafÃ©")).toBe("Café");
    expect(unmangle("Café")).toBe("Café");
  });
  it("plays AAC in an M4A and not ALAC", () => {
    expect(kindOf("M4A/isom/iso2", "MPEG-4/AAC", "a.m4a")).toEqual({ playable: true, format: "AAC" });
    expect(kindOf("M4A/isom/iso2", "ALAC", "a.m4a")).toEqual({ playable: false, format: "ALAC" });
    expect(kindOf("", "", "a.mp3").playable).toBe(false);
  });
});
