import { describe, expect, it } from "vitest";
import { FEATURE_GROUPS, FEATURE_LINES, FEATURES, FEATURES_TO_START, featuresSetParamsSchema, STEP_FEATURES } from "./features.js";
import { SETUP_STEPS } from "./setup.js";

describe("the pages that can be left out of the Studio's menu (decision 85)", () => {
  it("are each on one of the wizard's cards, once, with a line of their own", () => {
    expect(FEATURE_GROUPS.flatMap((g) => [...g.features]).sort()).toEqual([...FEATURES].sort());
    expect(FEATURE_GROUPS).toHaveLength(12);
    for (const id of FEATURES) expect(FEATURE_LINES[id], id).toBeTruthy();
  });

  it("start with music, the mixer, sounds and voices, and what keeps a stream in control", () => {
    expect(FEATURES_TO_START).toEqual(["music", "mixer", "sounds", "read-aloud", "chat-filters", "mod-view", "warnings", "panic-button"]);
    expect(Object.keys(STEP_FEATURES).every((step) => (SETUP_STEPS as readonly string[]).includes(step))).toBe(true);
  });

  it("are the only ones a change may name", () => {
    expect(featuresSetParamsSchema.safeParse({ show: ["wheels"], hide: [] }).success).toBe(true);
    expect(featuresSetParamsSchema.safeParse({ show: ["home"], hide: [] }).success).toBe(false);
  });
});
