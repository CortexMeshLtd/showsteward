import type { RegularPerson } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  agoWords,
  deleteRoleWords,
  firstSeenCell,
  firstSeenTile,
  freeColour,
  lastHereCell,
  lastHereTile,
  messagesTile,
  moreLine,
  watchCell,
  watchShort,
  watchTile,
} from "./regulars-format.js";

// Sunday 20 December 2026, 20:42 on this PC.
const NOW = new Date(2026, 11, 20, 20, 42).getTime();
const at = (y: number, m: number, d: number, h = 20, min = 0): number => new Date(y, m - 1, d, h, min).getTime();
const person = (more: Partial<RegularPerson>): RegularPerson => ({
  id: "1",
  login: "mossy_owl",
  name: "mossy_owl",
  note: "",
  firstSeen: at(2026, 3, 3),
  before: false,
  lastHere: NOW,
  lastTime: at(2026, 11, 15),
  streams: 41,
  regular: true,
  watchMinutes: 38 * 60 + 20,
  messages: 1204,
  firstChat: at(2026, 3, 3),
  streamMinutes: 70,
  streamMessages: 23,
  roles: [],
  ...more,
});

describe("D-09's With you tiles", () => {
  it("say what mossy_owl's card says in the drawing", () => {
    const p = person({});
    expect(firstSeenTile(p, NOW)).toEqual({ value: "3 Mar 2026", note: "41 streams since" });
    expect(lastHereTile(p, NOW)).toEqual({ value: "Today", note: "before that, Sun 15 Nov" });
    expect(watchTile(p)).toEqual({ value: "38 h 20 min", note: "1 h 10 min this stream" });
    expect(messagesTile(p)).toEqual({ value: "1,204", note: "23 this stream" });
  });

  it("say new_neighbour's: first message today, new here, all this stream", () => {
    const first = at(2026, 12, 20, 20, 17);
    const p = person({
      firstSeen: first,
      firstChat: at(2026, 12, 20, 20, 42),
      lastTime: null,
      streams: 1,
      watchMinutes: 25,
      streamMinutes: 25,
      messages: 3,
      streamMessages: 3,
    });
    expect(firstSeenTile(p, NOW)).toEqual({ value: "Today", note: "first message 20:42" });
    expect(lastHereTile(p, NOW)).toEqual({ value: "New here", note: null });
    expect(watchTile(p)).toEqual({ value: "25 min", note: "all this stream" });
    expect(messagesTile(p)).toEqual({ value: "3", note: "all this stream" });
  });

  it("say quiet_quill's, who only watches: never chatted", () => {
    const p = person({
      firstSeen: at(2026, 11, 2),
      firstChat: null,
      streams: 9,
      lastTime: NOW,
      watchMinutes: 14 * 60,
      streamMinutes: 120,
      messages: 0,
      streamMessages: 0,
    });
    expect(firstSeenTile(p, NOW)).toEqual({ value: "2 Nov 2026", note: "9 streams since" });
    expect(lastHereTile(p, NOW)).toEqual({ value: "Today", note: null });
    expect(watchTile(p)).toEqual({ value: "14 h", note: "2 h this stream" });
    expect(messagesTile(p)).toEqual({ value: "0", note: "never chatted" });
  });

  it("say when somebody last came, when they aren't here now, and nothing for this stream", () => {
    // Not in a visit: the Core gives lastHere again as lastTime.
    const p = person({ lastHere: at(2026, 12, 16), lastTime: at(2026, 12, 16), streamMinutes: 0, streamMessages: 0 });
    expect(lastHereTile(p, NOW)).toEqual({ value: "4 days ago", note: "Wed 16 Dec" });
    expect(lastHereTile(person({ lastHere: at(2025, 11, 15), lastTime: at(2025, 11, 15) }), NOW).note).toBe("Sat 15 Nov 2025");
    expect(watchTile(p).note).toBeNull();
    expect(messagesTile(p).note).toBeNull();
  });

  it("say so for somebody here before ShowSteward kept dates, or not seen yet", () => {
    expect(firstSeenTile(person({ before: true, firstSeen: at(2026, 1, 11), streams: 1 }), NOW)).toEqual({
      value: "Before 11 Jan 2026",
      note: "1 stream since",
    });
    const before = person({ firstSeen: at(2026, 1, 11), before: true, lastHere: null, lastTime: null, streams: 0 });
    expect(firstSeenTile(before, NOW)).toEqual({ value: "Before 11 Jan 2026", note: "when ShowSteward started keeping dates" });
    expect(lastHereTile(before, NOW)).toEqual({ value: "Not known", note: "before ShowSteward kept dates" });
    // Somebody with a note only: the card says ShowSteward hasn't seen them instead of the tiles.
    expect(firstSeenTile(person({ firstSeen: null, lastHere: null, lastTime: null }), NOW)).toBeNull();
  });
});

describe("S-46's columns", () => {
  it("say the dates as the drawing does", () => {
    expect(firstSeenCell(person({}), NOW)).toBe("3 Mar 2026");
    expect(firstSeenCell(person({ firstSeen: at(2026, 12, 20, 9) }), NOW)).toBe("Today");
    expect(firstSeenCell(person({ before: true, firstSeen: at(2026, 1, 11) }), NOW)).toBe("before 11 Jan 2026");
    expect(firstSeenCell(person({ firstSeen: null }), NOW)).toBe("Not yet");
    expect([at(2026, 12, 20, 9), at(2026, 12, 18), at(2025, 11, 15)].map((t) => lastHereCell({ lastHere: t, before: false }, NOW))).toEqual([
      "Today",
      "18 Dec",
      "15 Nov 2025",
    ]);
    expect([lastHereCell({ lastHere: null, before: false }, NOW), lastHereCell({ lastHere: null, before: true }, NOW)]).toEqual(["Not yet", "Not known"]);
  });

  it("say watch time in hours from 1 hour up, in minutes below", () => {
    expect([0, 25, 59, 60, 61, 38 * 60 + 20, 112 * 60, 1500 * 60].map(watchCell)).toEqual([
      "0 min",
      "25 min",
      "59 min",
      "1 h",
      "1 h",
      "38 h",
      "112 h",
      "1,500 h",
    ]);
    expect([25, 60, 70, 14 * 60, 38 * 60 + 20].map(watchShort)).toEqual(["25 min", "1 h", "1 h 10 min", "14 h", "38 h 20 min"]);
  });

  it("count back by the calendar", () => {
    expect(
      [at(2026, 12, 20, 0, 5), at(2026, 12, 19, 23, 59), at(2026, 12, 16), at(2026, 11, 22), at(2026, 9, 1), at(2025, 10, 1), at(2023, 1, 1)].map((t) =>
        agoWords(t, NOW),
      ),
    ).toEqual(["Today", "Yesterday", "4 days ago", "4 weeks ago", "3 months ago", "Over a year ago", "3 years ago"]);
    expect(moreLine(200, 200)).toBeNull();
    expect(moreLine(200, 4512)).toBe("Showing 200 of 4,512. Find someone to see the rest.");
  });
});

describe("S-46's roles", () => {
  it("give a new role the first colour nobody uses", () => {
    expect(freeColour([])).toBe("teal");
    expect(freeColour([{ colour: "teal" }, { colour: "purple" }])).toBe("blue");
    const all = ["teal", "blue", "purple", "green", "orange", "red", "cyan", "grey"] as const;
    expect(freeColour(all.map((colour) => ({ colour })))).toBe("teal");
  });

  it("say what deleting a role changes, as the drawing does", () => {
    expect(deleteRoleWords({ people: 8, commands: ["!hug", "!songrequest"], rules: [] })).toBe(
      "It comes off the 8 people who have it, and out of Who can use it in 2 commands (!hug and !songrequest). Those commands keep their other choices.",
    );
    expect(deleteRoleWords({ people: 1, commands: [], rules: [] })).toBe("It comes off the 1 person who has it.");
    expect(deleteRoleWords({ people: 0, commands: [], rules: [] })).toBe("Nobody has it yet.");
    expect(deleteRoleWords({ people: 0, commands: ["!hug"], rules: ["Raid party"] })).toBe(
      "Nobody has it yet. It comes out of Who can use it in 1 command (!hug), and out of 1 rule (Raid party). Those commands and rules keep their other choices.",
    );
  });
});
