import type { RegularPerson } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  agoWords,
  firstSeenTile,
  lastHereTile,
  moreLine,
  watchCell,
  watchShort,
  deleteRoleWords,
  firstSeenCell,
  freeColour,
  lastHereCell,
  messagesTile,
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

describe("what the scenarios of Regulars don't show", () => {
  it("writes the year only when it is another one, and says nothing of this stream for who isn't here", () => {
    expect(lastHereTile(person({}), NOW).note).toBe("before that, Sun 15 Nov");
    expect(lastHereTile(person({ lastTime: at(2025, 11, 15) }), NOW).note).toBe("before that, Sat 15 Nov 2025");
    const gone = person({ lastHere: at(2026, 12, 16), lastTime: at(2026, 12, 16), streamMinutes: 0, streamMessages: 0 });
    expect([lastHereTile(gone, NOW), watchTile(gone).note, messagesTile(gone).note]).toEqual([{ value: "4 days ago", note: "Wed 16 Dec" }, null, null]);
    expect([watchTile(person({ watchMinutes: 25, streamMinutes: 25 })).note, messagesTile(person({ messages: 3, streamMessages: 3 })).note]).toEqual([
      "all this stream",
      "all this stream",
    ]);
    const quiet = person({ firstSeen: at(2026, 11, 2), lastTime: NOW });
    expect(lastHereTile(quiet, NOW)).toEqual({ value: "Today", note: null });
  });

  it("says in the list when somebody was first and last here", () => {
    expect(
      [{}, { firstSeen: at(2026, 12, 20, 9) }, { before: true, firstSeen: at(2026, 1, 11) }, { firstSeen: null }].map((p) => firstSeenCell(person(p), NOW)),
    ).toEqual(["3 Mar 2026", "Today", "before 11 Jan 2026", "Not yet"]);
    expect([at(2026, 12, 20, 9), at(2026, 12, 18), at(2025, 11, 15), null].map((lastHere) => lastHereCell({ lastHere, before: true }, NOW))).toEqual([
      "Today",
      "18 Dec",
      "15 Nov 2025",
      "Not known",
    ]);
    expect(lastHereCell({ lastHere: null, before: false }, NOW)).toBe("Not yet");
  });

  it("gives a new role the first colour nobody uses, and names what deleting one changes", () => {
    expect([freeColour([]), freeColour([{ colour: "teal" }, { colour: "purple" }])]).toEqual(["teal", "blue"]);
    const all = ["teal", "blue", "purple", "green", "orange", "red", "cyan", "grey"] as const;
    expect(freeColour(all.map((colour) => ({ colour })))).toBe("teal");
    expect(deleteRoleWords({ people: 1, commands: [], rules: [] })).toBe("It comes off the 1 person who has it.");
    expect(deleteRoleWords({ people: 8, commands: ["!hug", "!sr", "!so"], rules: ["Raid party"] })).toBe(
      "It comes off the 8 people who have it, and out of Who can use it in 3 commands (!hug, !sr and !so), and out of 1 rule (Raid party). Those commands and rules keep their other choices.",
    );
  });
});
