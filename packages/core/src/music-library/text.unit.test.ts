import { describe, expect, it } from "vitest";
import { clean, fold, isVarious, mainArtist, sortKey, words } from "./text.js";

describe("text for finding and sorting", () => {
  it("leaves accents, capitals and punctuation out, and never ends up with nothing", () => {
    expect(fold("Björk – Début!")).toBe("bjork debut");
    expect(fold("Sigur Rós & Æther, Straße")).toBe("sigur ros aether strasse");
    expect(fold("Don’t Stop")).toBe(fold("dont stop"));
    expect(fold("!!!")).toBe("!!!");
    expect(fold("名前 Ёлка")).toBe("名前 елка");
    expect(words("  The the  SEA ")).toEqual(["the", "sea"]);
  });
  it("sorts numbers as numbers", () => {
    expect(["Track 10", "track 2", "Track 1"].sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1))).toEqual(["Track 1", "track 2", "Track 10"]);
  });
  it("puts a guest's song under the main artist, and leaves names that only look like it", () => {
    expect(mainArtist("Hold Music Heroes feat. Wren")).toBe("Hold Music Heroes");
    expect(mainArtist("Hold Music Heroes (ft. Wren)")).toBe("Hold Music Heroes");
    expect(mainArtist("Little Feat")).toBe("Little Feat");
    expect(mainArtist("AC/DC")).toBe("AC/DC");
    expect(isVarious("VARIOUS artists")).toBe(true);
  });
  it("keeps text to one line and never cuts a character in half", () => {
    expect(clean("a\u0000b\nc ")).toBe("a b c");
    expect(clean("ab😀", 3)).toBe("ab");
  });
});
