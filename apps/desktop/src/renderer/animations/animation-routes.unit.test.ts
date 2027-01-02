import { describe, expect, it } from "vitest";
import { movedAnimationRoute } from "./animation-routes.js";

describe("the addresses of the animations", () => {
  it("opens the nearest page for every address Animation Studio had", () => {
    const now = (was: string) => movedAnimationRoute(was);
    expect(now("#animations")).toBe("#overlay-themes/animations");
    expect(now("#animations/new-set")).toBe("#overlay-themes/animations");
    expect(now("#animations/set/set-1")).toBe("#overlay-themes/animations");
    expect(now("#animations/assets")).toBe("#overlay-themes/files");
    expect(now("#animations/import/opened")).toBe("#overlay-themes/animations/import/opened");
    expect(now("#animations/my-burst/timeline")).toBe("#overlay-themes/animations/base/my-burst");
    expect(now("#animations/my-burst/export")).toBe("#overlay-themes/animations/base/my-burst/export");
    expect(now("#alerts")).toBeNull();
  });
});
