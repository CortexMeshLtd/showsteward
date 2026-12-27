import { expect, it } from "vitest";
import { donationsOn } from "./env.js";

it("takes donations only when the setting is exactly on", () => {
  expect(donationsOn({ DONATIONS: "on" })).toBe(true);
  for (const DONATIONS of ["off", "", "On", "ON", "on ", "true", "1", "yes"]) expect(donationsOn({ DONATIONS }), DONATIONS).toBe(false);
  expect(donationsOn({})).toBe(false);
});
