import { raidHello, RAID_WELCOME_LIMITS, type RaidStepView } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { clipMeta, stepLook, stepWords } from "./raid-welcome-format.js";

const AT = Date.UTC(2026, 11, 20, 20, 51);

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
});

describe("a welcome's steps while they run", () => {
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

  it("counts a wait down, says how far the clip has got and no further than its end, and marks one that failed", () => {
    expect(stepWords(step({ status: "waiting", title: "The shoutout goes out in", waitUntil: AT + 47_200 }), AT).title).toBe("The shoutout goes out in 0:48");
    const clip = (gone: number) => stepWords(step({ kind: "clip", title: "Playing it", playing: { startedAt: AT - gone, seconds: 24 } }), AT);
    expect([clip(9_400), clip(60_000), clip(-5_000)].map((w) => w.detail)).toEqual(["0:09 of 0:24", "0:24 of 0:24", "0:00 of 0:24"]);
    expect(stepLook(step({ status: "failed" }))).toMatchObject({ icon: "alert", tone: "no" });
  });
});
