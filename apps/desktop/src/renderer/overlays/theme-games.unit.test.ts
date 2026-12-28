import { describe, expect, it } from "vitest";
import { OVERLAY_THEMES, THEMES_BY_GAME } from "@showsteward/protocol";
import { gameOfTheme, themesShown } from "./theme-games.js";

describe("the built-in themes by kind of game", () => {
  it("has every theme under one kind and no kind empty, with the first four for any game", () => {
    expect(THEMES_BY_GAME.flatMap((g) => g.themes.map((t) => t.id)).sort()).toEqual(OVERLAY_THEMES.map((t) => t.id).sort());
    expect(THEMES_BY_GAME.filter((g) => g.themes.length === 0)).toEqual([]);
    expect(themesShown("any")).toEqual(["marquee", "clean", "neon", "cosy"]);
  });

  it("starts at the kind of the theme in use, and at any game for one of the streamer's own", () => {
    expect([gameOfTheme("bramble"), gameOfTheme("own-1a2b"), gameOfTheme(null)]).toEqual(["horror", "any", "any"]);
    expect(themesShown("horror")).toEqual(["night-tape", "bramble"]);
    expect(themesShown("all")).toHaveLength(OVERLAY_THEMES.length);
  });
});
