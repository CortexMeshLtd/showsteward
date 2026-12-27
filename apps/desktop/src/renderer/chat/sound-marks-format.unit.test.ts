/** The marks beside chat messages that named a sound (D-05, D-54; decision record 66). */
import type { SoundMark } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { markFor, marksByMessage, ordinal, soundMarkLook, waitLeft } from "./sound-marks-format.js";

const mark = (messageId: string, over: Partial<SoundMark>): SoundMark => ({
  messageId,
  name: "airhorn",
  mark: "played",
  place: null,
  seconds: null,
  why: null,
  ...over,
});

describe("sound marks in chat (D-54)", () => {
  it("words each mark as drawn", () => {
    expect(soundMarkLook(mark("m1", {}))).toEqual({ text: "played", title: "#airhorn played", played: true });
    expect(soundMarkLook(mark("m2", { name: "bonk", mark: "queued", place: 2 })).text).toBe("in the queue, 2nd");
    expect(soundMarkLook(mark("m3", { mark: "waiting", seconds: 22 })).text).toBe("waiting, 22 s");
    expect(soundMarkLook(mark("m3", { mark: "waiting", seconds: 22 })).title).toBe("#airhorn had 22 s of its wait between plays left");
    expect(soundMarkLook(mark("m4", { name: "crickets", mark: "away", why: "queue full" })).text).toBe("turned away, queue full");
    // Missing details still say something true.
    expect(soundMarkLook(mark("m5", { mark: "queued" })).text).toBe("in the queue");
    expect(soundMarkLook(mark("m6", { mark: "waiting" })).text).toBe("waiting");
    expect(soundMarkLook(mark("m7", { mark: "away" })).text).toBe("turned away");
    // Only "played" has the played look.
    expect(["queued", "waiting", "away"].map((m) => soundMarkLook(mark("x", { mark: m as SoundMark["mark"] })).played)).toEqual([false, false, false]);
  });

  it("counts places and waits in plain words", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
      "23rd",
      "101st",
      "111th",
    ]);
    expect([0, 59, 60, 89, 90, 3599, 3600, 86_400].map(waitLeft)).toEqual(["0 s", "59 s", "1 min", "1 min", "2 min", "1 h", "1 h", "24 h"]);
  });

  it("puts each mark on its message, replacing the whole list each time, and keeps a mark that did not change", () => {
    const first = marksByMessage([mark("m1", { mark: "queued", place: 1 }), mark("m2", { mark: "away", why: "off stream" })]);
    expect(markFor(["m1"], first)?.text).toBe("in the queue, 1st");
    // A line can join up to three messages: the first with a mark.
    expect(markFor(["x", "m2"], first)?.text).toBe("turned away, off stream");
    expect(markFor(["nothing"], first)).toBeNull();

    // The mark moves from waiting to played; m2's is the same, so it keeps its object; one no longer sent goes.
    const next = marksByMessage([mark("m1", {}), mark("m2", { mark: "away", why: "off stream" })], first);
    expect(markFor(["m1"], next)?.text).toBe("played");
    expect(next.get("m2")).toBe(first.get("m2"));
    expect(marksByMessage([mark("m1", {})], next).has("m2")).toBe(false);
    expect(marksByMessage(null).size).toBe(0);
  });
});
