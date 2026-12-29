import { describe, expect, it } from "vitest";
import { animationPageOf, animationRoute, animationTitle, movedAnimationRoute } from "./animation-routes.js";

describe("the addresses of the animations", () => {
  it("reads its own, and leaves the rest of Themes to the theme pages", () => {
    expect(animationPageOf("#overlay-themes/animations")).toEqual({ page: "folders" });
    expect(animationPageOf("#overlay-themes/animations/base")).toEqual({ page: "folder" });
    expect(animationPageOf(animationRoute({ id: "my-burst", folder: "base" }))).toEqual({ page: "animation", folder: "base", id: "my-burst", sub: null });
    expect(animationPageOf(animationRoute({ id: "my-burst", folder: "own-quilt" }, "versions"))).toEqual({
      page: "animation",
      folder: "own-quilt",
      id: "my-burst",
      sub: "versions",
    });
    expect(animationPageOf("#overlay-themes/files/add")).toEqual({ page: "files-add" });
    for (const theirs of [
      "#overlay-themes",
      "#overlay-themes/cosy",
      "#overlay-themes/cosy/animations",
      "#overlay-themes/cosy/files",
      "#overlay-themes/own-x/alert/alert-raid/html",
    ])
      expect(animationPageOf(theirs), theirs).toBeNull();
  });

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

  it("names the page in the title bar", () => {
    expect(animationTitle("#overlay-themes/animations/base/my-burst/versions", () => "My burst")).toBe("My burst · Versions");
    expect(animationTitle("#overlay-themes/cosy", () => undefined)).toBeNull();
  });
});
