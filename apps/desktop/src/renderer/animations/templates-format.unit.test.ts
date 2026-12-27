import { describe, expect, it } from "vitest";
import { animationsPageOf, studioTitle } from "../studio/studio-routes.js";
import { nameAfterSwitch, newAnimationId } from "./templates-format.js";

describe("S-A02 new animation", () => {
  it("makes a free id from the name, never a screen's word, and keeps a name the streamer typed", () => {
    expect(newAnimationId("My text pop", new Set())).toBe("my-text-pop");
    expect(newAnimationId("My text pop", new Set(["my-text-pop", "my-text-pop-2"]))).toBe("my-text-pop-3");
    expect(newAnimationId("Café · Raid!", new Set())).toBe("cafe-raid");
    expect(newAnimationId("New", new Set())).toBe("new-2");
    expect(newAnimationId("Assets", new Set())).toBe("assets-2");
    expect(newAnimationId("!!!", new Set())).toBe("animation");
    expect(newAnimationId("x".repeat(100), new Set())).toHaveLength(56);

    expect(nameAfterSwitch("My text pop", "My text pop", "My lower third")).toBe("My lower third");
    expect(nameAfterSwitch("", "My text pop", "My lower third")).toBe("My lower third");
    expect(nameAfterSwitch("Raid banner", "My text pop", "My lower third")).toBe("Raid banner");
  });

  it("routes Animation Studio's new animation, assets and importer screens, and names them", () => {
    expect(
      ["#animations", "#animations/", "#animations/new", "#animations/assets", "#animations/assets/add", "#animations/my-text-pop", "#animations/new-2"].map(
        animationsPageOf,
      ),
    ).toEqual(["library", "library", "new", "assets", "assets-add", "editor", "editor"]);
    const lookups = { alertLabel: () => undefined, commandName: () => undefined };
    expect(["#animations/new", "#animations/assets", "#animations/assets/add"].map((h) => studioTitle(h, lookups))).toEqual([
      "Studio · New animation",
      "Studio · Assets",
      "Studio · Add files",
    ]);
  });
});
