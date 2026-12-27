import { describe, expect, it } from "vitest";
import { recapTooOld, type Recap } from "@showsteward/protocol";
import {
  discordLine,
  entryLine,
  momentsNote,
  momentWords,
  partWords,
  readRecapsRoute,
  readyKey,
  readyLine,
  recapDay,
  recapShortDay,
  recapSubtitle,
  recapText,
  recapTiles,
} from "./recaps-format.js";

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
    expect(recapShortDay(START, NOW)).toBe("Fri 18 December");
    expect(recapDay(START, new Date(2027, 0, 2).getTime())).toBe("Friday 18 December 2026");
    expect(recapSubtitle(recap())).toBe("19:02 to 22:14 · Building the nether hub · Minecraft");
    expect(recapSubtitle(recap({ title: "", category: "" }))).toBe("19:02 to 22:14");
    expect(entryLine({ minutes: 192, followers: 14 })).toBe("3 h 12 min · 14 followers");
    expect(entryLine({ minutes: 48, followers: 1 })).toBe("48 min · 1 follower");
    expect(readyLine({ minutes: 192, followers: 14 })).toBe("3 h 12 min, 14 new followers");
  });

  it("fills the tiles as drawn, and says when nothing was counted", () => {
    expect(recapTiles(recap())).toEqual([
      { label: "Viewers, most at once", value: "143", small: "96 on average" },
      { label: "New followers", value: "14", small: null },
      { label: "Subs", value: "9", small: "5 were gifts" },
      { label: "Donations", value: "£42.00", small: "and 1,200 bits" },
    ]);
    const quiet = recapTiles(recap({ viewers: { most: null, average: null }, gifted: 1, money: [], bits: 0 }));
    expect(quiet[0]).toMatchObject({ value: "Not counted", small: null });
    expect(quiet[2]?.small).toBe("1 was a gift");
    expect(quiet[3]).toMatchObject({ value: "None", small: null });
    expect(recapTiles(recap({ money: [] }))[3]).toMatchObject({ value: "1,200 bits", small: null });
  });

  it("words each moment at its place in the stream", () => {
    const [wild, raid, marker] = recap().moments.map((m) => momentWords(m, START));
    expect(wild).toEqual({ clock: "0:42:10", title: "Chat went wild", text: '"THE CHICKEN" · "noooo" · 5 times busier than usual' });
    expect(raid).toEqual({ clock: "1:15:33", title: "Kettle_Kat raided with 42 viewers", text: "You welcomed them" });
    expect(marker).toEqual({ clock: "2:58:20", title: "Marker added", text: '"try the long bridge again"' });
    expect(momentsNote(recap())).toMatch(/^Each is a place in your past stream/);
    expect(momentsNote(recap({ noPastStreams: true }))).toMatch(/times alone/);
    expect(momentsNote(recap({ pastStreamGone: true }))).toMatch(/deleted/);
  });

  it("says where its post to Discord is, and tells one end of a stream from the next", () => {
    expect(discordLine(recap(), false, NOW)).toBeNull();
    expect(discordLine(recap(), true, NOW)).toBe("On its way to Discord");
    expect(discordLine(recap({ postedAt: new Date(2026, 11, 20, 9, 5).getTime() }), false, NOW)).toBe("Posted to Discord at 09:05");
    expect(discordLine(recap({ postedAt: new Date(2026, 11, 18, 22, 41).getTime() }), false, NOW)).toBe("Posted to Discord on Fri 18 December at 22:41");
    expect(readyKey({ id: "rc-abc123", endedAt: 1 })).not.toBe(readyKey({ id: "rc-abc123", endedAt: 2 }));
  });

  it("counts a recap too old by when it ended, as the Core lets it go", () => {
    const day = 86_400_000;
    // Started before the 3 months, ended after: kept, so not counted in the question.
    expect(recapTooOld({ endedAt: NOW - 91 * day + MIN }, "quarter", NOW)).toBe(false);
    expect(recapTooOld({ endedAt: NOW - 91 * day - MIN }, "quarter", NOW)).toBe(true);
    expect(recapTooOld({ endedAt: 0 }, "forever", NOW)).toBe(false);
  });

  it("gives planned and done for each part, and reads the address", () => {
    expect(recap().parts.map(partWords)).toEqual(["10 min planned, 12 min done", "2 h planned, 2 h 24 min done", "8 min done"]);
    expect(readRecapsRoute("#recaps/rc-abc123")).toBe("rc-abc123");
    expect(readRecapsRoute("#recaps")).toBeNull();
    expect(readRecapsRoute("#recaps/nope")).toBeNull();
  });

  it("copies the whole recap as plain text, with no amounts left out", () => {
    const text = recapText(recap({ thankMore: 3 }), NOW);
    expect(text.split("\n")).toEqual([
      "Friday 18 December, 19:02 to 22:14 · Building the nether hub · Minecraft",
      "On air for 3 h 12 min",
      "",
      "Viewers, most at once: 143 (96 on average)",
      "New followers: 14",
      "Subs: 9 (5 were gifts)",
      "Donations: £42.00 (and 1,200 bits)",
      "",
      "Moments",
      '0:42:10 Chat went wild: "THE CHICKEN" · "noooo" · 5 times busier than usual',
      "1:15:33 Kettle_Kat raided with 42 viewers: You welcomed them",
      '2:58:20 Marker added: "try the long bridge again"',
      "",
      "To thank",
      "alexplays · 5 gift subs",
      "DeeDeeBricks · £20.00",
      "and 3 more",
      "",
      "Your show",
      "Starting soon: 10 min planned, 12 min done",
      "Gameplay: 2 h planned, 2 h 24 min done",
      "Just chatting: 8 min done",
    ]);
  });
});
