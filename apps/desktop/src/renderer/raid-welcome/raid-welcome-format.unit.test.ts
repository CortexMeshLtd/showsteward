import { raidHello, RAID_WELCOME_LIMITS, type RaidStepView } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { clipMeta, readWhole, stepLook, stepsMoving, stepWords, waitingWords } from "./raid-welcome-format.js";

const AT = Date.UTC(2026, 11, 20, 20, 51);
const step = (patch: Partial<RaidStepView>): RaidStepView => ({
  kind: "shoutout",
  status: "working",
  title: "",
  detail: null,
  waitUntil: null,
  playing: null,
  retry: false,
  stoppable: false,
  ...patch,
});

describe("raid welcome words", () => {
  it("fills in the hello once, and the clip's line as D-46 has it", () => {
    expect(raidHello("Hi {raider} ({viewers}), who played {category}. {raider}!", { raider: "Kettle_Kat", category: null, viewers: 42 })).toBe(
      "Hi Kettle_Kat (42), who played something. Kettle_Kat!",
    );
    // A name that looks like a detail is said as it is.
    expect(raidHello("{raider}", { raider: "{viewers}", category: null, viewers: 1 })).toBe("{viewers}");
    expect(raidHello("x".repeat(400) + "{category}", { raider: "a", category: "y".repeat(200), viewers: 1 })).toHaveLength(RAID_WELCOME_LIMITS.said);
    expect(clipMeta({ id: "a", title: "The chicken heist", seconds: 24, views: 1204, madeAt: Date.UTC(2026, 11, 9, 12) }, AT)).toBe(
      "0:24 · watched 1,204 times · 9 December",
    );
    expect(clipMeta({ id: "a", title: "", seconds: 61.4, views: 1, madeAt: Date.UTC(2025, 2, 3, 12) }, AT)).toBe("1:01 · watched once · 3 March 2025");
  });

  it("counts down a wait and shows how far the clip has got", () => {
    expect(
      stepWords(step({ status: "waiting", title: "The shoutout goes out in", detail: "Twitch allows one every 2 minutes", waitUntil: AT + 47_200 }), AT),
    ).toEqual({
      title: "The shoutout goes out in 0:48",
      detail: "Twitch allows one every 2 minutes",
    });
    expect(stepWords(step({ kind: "clip", title: "Playing The chicken heist", playing: { startedAt: AT - 9_400, seconds: 24 } }), AT)).toEqual({
      title: "Playing The chicken heist",
      detail: "0:09 of 0:24",
    });
    expect(stepLook(step({ status: "done" }))).toEqual({ icon: "check", tone: "ok", plain: true });
    expect(stepLook(step({ status: "failed" }))).toMatchObject({ icon: "alert", tone: "no" });
    expect(stepLook(step({ status: "waiting" }))).toMatchObject({ icon: "clock", tone: "no" });
  });

  it("counts down a shoutout of an earlier welcome, and keeps the panel ticking while one waits", () => {
    const waiting = { eventId: "raid-1", raider: { id: "555", login: "kettle_kat", name: "Kettle_Kat" }, waitUntil: AT + 47_200 };
    expect(waitingWords(waiting, AT)).toBe("Kettle_Kat's shoutout goes out in 0:48");
    expect(stepsMoving([step({ status: "done" })], [])).toBe(false);
    expect(stepsMoving([step({ status: "done" })], [waiting])).toBe(true);
  });

  it("reads a typed number, or says what is wrong with it", () => {
    expect(readWhole(" 12 ", RAID_WELCOME_LIMITS.chatMinutes, "minutes")).toBe(12);
    expect(readWhole("0", RAID_WELCOME_LIMITS.chatMinutes, "minutes")).toBe("Choose from 1 to 60 minutes.");
    expect(readWhole("ten", RAID_WELCOME_LIMITS.chatMinutes, "minutes")).toBe("Type a number of minutes.");
  });
});
