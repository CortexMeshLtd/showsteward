/** The recap's "You welcomed them" (raid welcome, RAID4-15): the raid that came then, not the newest by that name. */
import { describe, expect, it } from "vitest";
import { countEvent, countWelcome, newRecord } from "./record.js";

const KAT = { id: "555", login: "kettle_kat", displayName: "Kettle_Kat" };

describe("You welcomed them", () => {
  it("marks the raid that came when raid welcome noted it, when the same channel raided twice", () => {
    let r = newRecord("rc-abcdef", "1001", 0);
    r = countEvent(r, { type: "twitch.raid", payload: { user: KAT, viewers: 5 } }, 10 * 60_000);
    r = countEvent(r, { type: "twitch.raid", payload: { user: KAT, viewers: 9 } }, 90 * 60_000);
    expect(countWelcome(r, "Kettle_Kat", 10 * 60_000).moments.map((m) => m.kind === "raid" && m.welcomed)).toEqual([true, false]);
    expect(countWelcome(r, "kettle_kat", 90 * 60_000).moments.map((m) => m.kind === "raid" && m.welcomed)).toEqual([false, true]);
    // No raid by that name then: nothing is marked.
    expect(countWelcome(r, "Kettle_Kat", 40 * 60_000)).toBe(r);
  });
});
