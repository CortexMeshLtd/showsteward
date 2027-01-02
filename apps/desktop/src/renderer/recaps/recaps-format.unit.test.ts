import { describe, expect, it } from "vitest";
import { type Recap } from "@showsteward/protocol";
import { canWatch, discordLine, entryLine, momentsNote, momentWords, readyKey, recapDay, recapSubtitle, recapText, recapTiles } from "./recaps-format.js";

// Local times, so the words are the same in every time zone.
const START = new Date(2026, 11, 18, 19, 2).getTime();
const NOW = new Date(2026, 11, 20, 12, 0).getTime();
const MIN = 60_000;

const recap = (over: Partial<Recap> = {}): Recap => ({
  id: "rc-abc123",
  channel: "1",
  startedAt: START,
  endedAt: START + 192 * MIN,
  minutes: 192,
  title: "Building the nether hub",
  category: "Minecraft",
  viewers: { most: 143, average: 96 },
  followers: 14,
  subs: 9,
  gifted: 5,
  money: [{ currency: "GBP", value: 42 }],
  bits: 1200,
  moments: [
    { kind: "wild", at: START + (42 * 60 + 10) * 1000, quotes: ["THE CHICKEN", "noooo"], times: 5 },
    { kind: "raid", at: START + (75 * 60 + 33) * 1000, name: "Kettle_Kat", viewers: 42, welcomed: true },
    { kind: "marker", at: START + (178 * 60 + 20) * 1000, note: "try the long bridge again" },
  ],
  thank: [
    { kind: "gift", name: "alexplays", words: "5 gift subs" },
    { kind: "donation", name: "DeeDeeBricks", words: "£20.00" },
  ],
  thankMore: 0,
  parts: [
    { name: "Starting soon", plannedMinutes: 10, doneMinutes: 12 },
    { name: "Gameplay", plannedMinutes: 120, doneMinutes: 144 },
    { name: "Just chatting", plannedMinutes: null, doneMinutes: 8 },
  ],
  segments: [{ startedAt: START, endedAt: START + 192 * MIN, video: null }],
  noPastStreams: false,
  pastStreamGone: false,
  postedAt: null,
  ...over,
});

describe("the Recaps page's words (S-45)", () => {
  it("names the stream by its day and times, with the year only when it isn't this one", () => {
    expect(recapDay(START, NOW)).toBe("Friday 18 December");
    expect(recapDay(START, new Date(2027, 0, 2).getTime())).toBe("Friday 18 December 2026");
    expect(recapSubtitle(recap({ title: "", category: "" }))).toBe("19:02 to 22:14");
    expect(entryLine({ minutes: 48, followers: 1 })).toBe("48 min · 1 follower");
  });

  it("says in the tiles when nothing was counted", () => {
    const quiet = recapTiles(recap({ viewers: { most: null, average: null }, gifted: 1, money: [], bits: 0 }));
    expect(quiet[0]).toMatchObject({ value: "Not counted", small: null });
    expect(quiet[2]?.small).toBe("1 was a gift");
    expect(quiet[3]).toMatchObject({ value: "None", small: null });
    expect(recapTiles(recap({ money: [] }))[3]).toMatchObject({ value: "1,200 bits", small: null });
  });

  it("says in the copied text how many more there are to thank", () => {
    expect(recapText(recap({ thankMore: 3 }), NOW)).toContain("DeeDeeBricks · £20.00\nand 3 more\n");
  });

  it("words each moment at its place in the stream", () => {
    const [wild, raid, marker] = recap().moments.map((m) => momentWords(m, START));
    expect(wild).toEqual({ clock: "0:42:10", title: "Chat went wild", text: '"THE CHICKEN" · "noooo" · 5 times busier than usual' });
    expect(raid).toEqual({ clock: "1:15:33", title: "Kettle_Kat raided with 42 viewers", text: "You welcomed them" });
    expect(marker).toEqual({ clock: "2:58:20", title: "Marker added", text: '"try the long bridge again"' });
  });

  it("offers Watch on Twitch for the moments in the past stream that is still there, after a drop", () => {
    const watched = (over: Partial<Recap>): boolean[] => recap(over).moments.map((m) => canWatch(recap(over), m));
    expect(watched({})).toEqual([true, true, true]);
    expect(watched({ noPastStreams: true })).toEqual([false, false, false]);
    expect(watched({ pastStreamGone: true })).toEqual([false, false, false]);

    const two = (gone: "first" | "second" | "both"): Partial<Recap> => ({
      segments: [
        { startedAt: START, endedAt: START + 70 * MIN, video: "3001", ...(gone !== "second" && { gone: true }) },
        { startedAt: START + 74 * MIN, endedAt: START + 192 * MIN, video: "3002", ...(gone !== "first" && { gone: true }) },
      ],
      pastStreamGone: gone === "both",
    });
    expect(watched(two("first"))).toEqual([false, true, true]);
    expect(watched(two("second"))).toEqual([true, false, false]);
    expect(watched(two("both"))).toEqual([false, false, false]);
    expect(momentsNote(recap(two("first")))).toBe("Twitch has deleted part of this past stream, so the moments from that part have their times alone.");
    expect(momentsNote(recap(two("both")))).toBe("Twitch has deleted this past stream, so here are the times alone.");
    // Kept before each past stream was told apart: which one has gone isn't known, so Twitch is asked again.
    const before = { ...two("both"), segments: two("both").segments!.map(({ gone: _gone, ...s }) => s) };
    expect(watched(before)).toEqual([true, true, true]);
    expect(momentsNote(recap(before))).toMatch(/^Each is a place in your past stream/);
  });

  it("says where its post to Discord is, and tells one end of a stream from the next", () => {
    expect(discordLine(recap(), false, NOW)).toBeNull();
    expect(discordLine(recap(), true, NOW)).toBe("On its way to Discord");
    expect(discordLine(recap({ postedAt: new Date(2026, 11, 20, 9, 5).getTime() }), false, NOW)).toBe("Posted to Discord at 09:05");
    expect(discordLine(recap({ postedAt: new Date(2026, 11, 18, 22, 41).getTime() }), false, NOW)).toBe("Posted to Discord on Fri 18 December at 22:41");
    expect(readyKey({ id: "rc-abc123", endedAt: 1 })).not.toBe(readyKey({ id: "rc-abc123", endedAt: 2 }));
  });
});
