import { quoteDate } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  channelNote,
  closeGapsBody,
  closeGapsButton,
  countLine,
  dateFromBox,
  gapsLine,
  importedBanner,
  quotedWords,
  readDate,
  rolesTail,
  shownLine,
  subLine,
} from "./quotes-format.js";

describe("S-52's words", () => {
  it("say how many quotes there are and which numbers are gaps, as drawn", () => {
    const state = { count: 209, lowest: 1, highest: 212, gaps: [13, 15, 208], gapCount: 3 };
    expect(countLine(state)).toBe("209 quotes, numbered 1 to 212");
    expect(countLine({ count: 1, lowest: 7, highest: 7 })).toBe("1 quote, number 7");
    expect(countLine({ count: 0, lowest: null, highest: null })).toBe("");
    expect(shownLine(5, 209, state)).toBe("Showing 5 of 209. 13, 15 and 208 were deleted, so those numbers are gaps.");
    expect(gapsLine({ gaps: [4], gapCount: 1 })).toBe("4 was deleted, so that number is a gap.");
    expect(gapsLine({ gaps: [1, 2], gapCount: 30 })).toBe("1, 2 and 28 more were deleted, so those numbers are gaps.");
    expect(shownLine(3, 3, { gaps: [], gapCount: 0 })).toBe("Showing 3 of 3.");
  });

  it("ask before closing the gaps, naming the first quote that moves", () => {
    expect(closeGapsBody({ count: 209, highest: 212, gaps: [13, 15, 208], gapCount: 3 })).toBe(
      "3 quotes were deleted, so 209 quotes use the numbers 1 to 212. Closing the gaps numbers them 1 to 209 in the same order: quote 14 becomes 13, and so on. Numbers people remember from chat will then find other quotes.",
    );
    expect(closeGapsBody({ count: 2, highest: 5, gaps: [1, 2, 3], gapCount: 3 })).toContain("quote 4 becomes 1");
  });

  it("put the game and who added it under who said it, and the words in quotation marks", () => {
    expect(subLine({ game: "Minecraft", addedBy: "PixelWarden" })).toBe("Minecraft · added by PixelWarden");
    expect(subLine({ game: "", addedBy: "PixelWarden" })).toBe("added by PixelWarden");
    expect(quotedWords("Tea first.")).toBe('"Tea first."');
    expect(quotedWords('"Tea first."')).toBe('"Tea first."');
  });

  it("say what an import brought across", () => {
    const at = new Date(2026, 11, 19, 21).getTime();
    expect(importedBanner({ source: "firebot", at, count: 212, kept: true }, 213, "Firebot")).toEqual({
      title: "212 quotes brought across from Firebot on 19 December",
      text: "They keep their numbers, so !quote 17 still finds the same quote. New ones carry on from 213.",
    });
    expect(importedBanner({ source: "firebot", at, count: 1, kept: false }, 9, "Firebot").title).toBe("1 quote brought across from Firebot on 19 December");
  });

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

describe("Close the gaps while a quote is open (QUOTE5-1)", () => {
  it("is off while a quote is open, so renumbering never puts what is typed over another quote (QUOTE5-1)", () => {
    expect(closeGapsButton({ gapCount: 3 }, null)).toEqual({ label: "Close the gaps", disabled: false, why: null });
    expect(closeGapsButton({ gapCount: 3 }, 17)).toEqual({ label: "Close the gaps", disabled: true, why: "Finish changing quote 17 first." });
    expect(closeGapsButton({ gapCount: 0 }, 17)).toEqual({ label: "No gaps to close", disabled: true, why: null });
  });
});

describe("S-52's words for roles and channels", () => {
  it("add the roles after who can add, and say whose book it is when nobody is signed in", () => {
    expect(rolesTail([])).toBe("");
    expect(rolesTail(["Friend"])).toBe(", or anyone with Friend");
    expect(rolesTail(["Friend", "Artist", "Helper"])).toBe(", or anyone with Friend, Artist or Helper");
    expect(channelNote("signed-in", "quotes")).toBeNull();
    expect(channelNote("last", "quotes")).toEqual({
      title: "You're not signed in to Twitch",
      text: "These are the quotes of the channel you signed in to last. Each channel you sign in to has its own quote book.",
    });
    expect(channelNote("none", "quotes")?.text).toBe("These quotes go with the first channel you sign in to. Each channel has its own quote book.");
    expect(channelNote("last", "balances")?.text).toBe(
      "These are the balances of the channel you signed in to last. Each channel you sign in to has its own balances.",
    );
    expect(channelNote("none", "balances")?.text).toBe("These balances go with the first channel you sign in to. Each channel has its own.");
  });
});
