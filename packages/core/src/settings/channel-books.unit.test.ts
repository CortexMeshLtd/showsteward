/**
 * Something kept for each channel (lesson 41): the swap when another channel signs in, and reading it back.
 */
import { describe, expect, it } from "vitest";
import { MAX_CHANNELS_ASIDE, parseChannelHeld, switchChannel, whoseBook, type ChannelHeld } from "./channel-books.js";

const empty = (): string[] => [];
const isEmpty = (held: string[]): boolean => held.length === 0;

describe("switching channel", () => {
  it("gives a book from before to the first channel, swaps books after that, and never keeps an empty one aside", () => {
    const before: ChannelHeld<string[]> = { channel: null, fromBefore: null, elsewhere: [] };
    expect(switchChannel(before, ["old"], "a", empty, isEmpty)).toEqual({ channel: "a", fromBefore: "a", elsewhere: [], active: ["old"] });

    const kept: ChannelHeld<string[]> = { channel: "a", fromBefore: "a", elsewhere: [] };
    expect(switchChannel(kept, ["old"], "a", empty, isEmpty)).toBeNull();
    const atB = switchChannel(kept, ["old"], "b", empty, isEmpty)!;
    expect(atB).toEqual({ channel: "b", fromBefore: "a", elsewhere: [{ channel: "a", held: ["old"] }], active: [] });
    // B's book is empty: back at A, it isn't kept aside.
    const { active: _, ...heldAtB } = atB;
    expect(switchChannel(heldAtB, [], "a", empty, isEmpty)).toEqual({ channel: "a", fromBefore: "a", elsewhere: [], active: ["old"] });
  });

  it("with no owner and an empty book, takes out the channel's own book kept aside", () => {
    const kept: ChannelHeld<string[]> = { channel: null, fromBefore: "a", elsewhere: [{ channel: "a", held: ["mine"] }] };
    expect(switchChannel(kept, [], "a", empty, isEmpty)).toEqual({ channel: "a", fromBefore: "a", elsewhere: [], active: ["mine"] });
  });
});

describe("reading the channels' part", () => {
  it("reads what is there, and refuses two books for one channel or too many", () => {
    const parse = (raw: unknown): string[] => (Array.isArray(raw) ? raw.map(String) : []);
    expect(parseChannelHeld({}, parse, "The quotes")).toEqual({ channel: null, fromBefore: null, elsewhere: [] });
    expect(parseChannelHeld({ channel: "a", fromBefore: "bad id!", elsewhere: [{ channel: "b", held: ["x"] }] }, parse, "The quotes")).toEqual({
      channel: "a",
      fromBefore: null,
      elsewhere: [{ channel: "b", held: ["x"] }],
    });
    expect(() => parseChannelHeld({ channel: "a", elsewhere: [{ channel: "a", held: [] }] }, parse, "The quotes")).toThrow(
      "The quotes has two books for one channel.",
    );
    const many = Array.from({ length: MAX_CHANNELS_ASIDE + 1 }, (_, i) => ({ channel: `c${i}`, held: [] }));
    expect(() => parseChannelHeld({ elsewhere: many }, parse, "The quotes")).toThrow(`at most ${MAX_CHANNELS_ASIDE}`);
  });

  it("says whose book is shown", () => {
    expect(whoseBook("a", "a")).toBe("signed-in");
    expect(whoseBook(null, "a")).toBe("last");
    expect(whoseBook(null, null)).toBe("none");
  });
});
