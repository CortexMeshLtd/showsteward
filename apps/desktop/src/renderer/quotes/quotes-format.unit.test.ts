import { quoteDate } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { dateFromBox, readDate, channelNote, closeGapsBody, countLine, gapsLine, quotedWords, rolesTail, shownLine, subLine } from "./quotes-format.js";

describe("S-52's words", () => {
  it("read a typed date back, keeping the time when the day is unchanged", () => {
    const at = readDate("14 Dec 2026");
    expect(at).toBeTypeOf("number");
    expect(quoteDate(at as number)).toBe("14 Dec 2026");
    expect(quoteDate(readDate("14 december 2026") as number)).toBe("14 Dec 2026");
    expect(quoteDate(readDate("14/12/2026") as number)).toBe("14 Dec 2026");
    expect(readDate("")).toBeNull();
    expect(readDate("31 Feb 2026")).toBeUndefined();
    expect(readDate("yesterday")).toBeUndefined();
    const kept = new Date(2026, 11, 14, 20, 41).getTime();
    expect(dateFromBox("14 Dec 2026", kept)).toBe(kept);
    expect(dateFromBox("15 Dec 2026", kept)).not.toBe(kept);
  });
});

describe("what the scenarios of Quotes don't show", () => {
  it("counts the quotes and names the gaps, a few of them by number", () => {
    expect([countLine({ count: 1, lowest: 7, highest: 7 }), countLine({ count: 0, lowest: null, highest: null })]).toEqual(["1 quote, number 7", ""]);
    expect([gapsLine({ gaps: [4], gapCount: 1 }), gapsLine({ gaps: [13, 15, 208], gapCount: 3 }), gapsLine({ gaps: [1, 2], gapCount: 30 })]).toEqual([
      "4 was deleted, so that number is a gap.",
      "13, 15 and 208 were deleted, so those numbers are gaps.",
      "1, 2 and 28 more were deleted, so those numbers are gaps.",
    ]);
    expect(shownLine(3, 3, { gaps: [], gapCount: 0 })).toBe("Showing 3 of 3.");
    expect(closeGapsBody({ count: 2, highest: 5, gaps: [1, 2, 3], gapCount: 3 })).toContain("quote 4 becomes 1");
  });

  it("puts quotation marks around the words once, and leaves out a game there isn't", () => {
    expect(["Tea first.", '"Tea first."'].map(quotedWords)).toEqual(['"Tea first."', '"Tea first."']);
    expect(subLine({ game: "", addedBy: "PixelWarden" })).toBe("added by PixelWarden");
  });

  it("names the roles that can add too, and whose book it is when nobody is signed in", () => {
    expect([[], ["Friend"], ["Friend", "Artist", "Helper"]].map(rolesTail)).toEqual([
      "",
      ", or anyone with Friend",
      ", or anyone with Friend, Artist or Helper",
    ]);
    expect(channelNote("signed-in", "quotes")).toBeNull();
    expect([channelNote("none", "quotes")?.text, channelNote("none", "balances")?.text, channelNote("last", "balances")?.text]).toEqual([
      "These quotes go with the first channel you sign in to. Each channel has its own quote book.",
      "These balances go with the first channel you sign in to. Each channel has its own.",
      "These are the balances of the channel you signed in to last. Each channel you sign in to has its own balances.",
    ]);
  });
});
