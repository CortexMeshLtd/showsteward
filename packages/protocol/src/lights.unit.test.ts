/** The lights steps' settings: what a rule file may say, refused with a reason rather than changed (lesson 26). */
import { describe, expect, it } from "vitest";
import { haStepSchema, hueStepSchema, putBackMs, putBackSchema } from "./lights.js";

describe("the lights steps' settings", () => {
  it("say a put back over 60 minutes is too long, rather than cutting it (LIGHT5-4)", () => {
    expect(putBackMs(putBackSchema.parse({ on: true, after: 60, unit: "minutes" }))).toBe(3_600_000);
    expect(putBackMs(putBackSchema.parse({ on: true, after: 3600, unit: "seconds" }))).toBe(3_600_000);
    const long = putBackSchema.safeParse({ on: true, after: 120, unit: "minutes" });
    expect(long.success).toBe(false);
    expect(long.error?.issues[0]).toMatchObject({ path: ["after"], message: "must be 60 minutes or less" });
    expect(hueStepSchema.safeParse({ putBack: { on: true, after: 120, unit: "minutes" } }).success).toBe(false);
    expect(haStepSchema.safeParse({ putBack: { on: true, after: 90, unit: "minutes" } }).success).toBe(false);
  });

  it("take only a Hue id that can go into the bridge's path (HUE5-2)", () => {
    expect(hueStepSchema.safeParse({ do: "scene", scene: { id: "3f1c2a7e-0b4d-4e2f-9a61-5c8d7e9f0a12", name: "Relax" } }).success).toBe(true);
    expect(hueStepSchema.safeParse({ do: "scene", scene: { id: "../light/x", name: "Relax" } }).success).toBe(false);
    expect(hueStepSchema.safeParse({ target: { kind: "room", id: "a/b", name: "Office" } }).success).toBe(false);
  });
});
