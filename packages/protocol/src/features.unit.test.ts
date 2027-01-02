import { describe, expect, it } from "vitest";
import { featuresSetParamsSchema } from "./features.js";

describe("the pages that can be left out of the Studio's menu (decision 85)", () => {
  it("are the only ones a change may name", () => {
    expect(featuresSetParamsSchema.safeParse({ show: ["wheels"], hide: [] }).success).toBe(true);
    expect(featuresSetParamsSchema.safeParse({ show: ["home"], hide: [] }).success).toBe(false);
  });
});
