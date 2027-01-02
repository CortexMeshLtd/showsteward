import type { LookSummary, OwnTheme, ThemeAlert } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { themeAlertLook } from "./theme-alerts-format.js";

const alert = (more: Partial<ThemeAlert> = {}): ThemeAlert => ({
  key: "alert-cheer",
  alert: "alert-cheer",
  variation: null,
  label: "Cheer",
  enabled: true,
  slot: "cheer",
  own: "cosy-cheer",
  pick: null,
  pickGone: false,
  name: "Cosy · Cheer",
  durationMs: 6_000,
  sound: "Coins",
  ownSound: false,
  hasCard: true,
  ownHtml: false,
  ...more,
});
const big = alert({ key: "alert-cheer/2", variation: 2, label: "Cheer, 1,000 bits or more", own: "cosy-big-cheer" });

describe("a theme's alerts", () => {
  it("have the nearest HTML the theme has for them", () => {
    const theme = { looks: { alert: "look-all" }, ones: { widgets: {}, alerts: { "alert-cheer": "look-cheer" } } } as unknown as OwnTheme;
    const looks = ["look-all", "look-cheer"].map((id) => ({ id, hash: `${id}-hash`, held: false, passes: true, fault: null }) as LookSummary);
    expect(themeAlertLook(theme, big, "cheer", looks)).toEqual({ id: "look-cheer", hash: "look-cheer-hash" });
    const raid = { alert: "alert-raid", variation: null, label: "Raid", hasCard: true };
    expect(themeAlertLook(theme, raid, "raid", looks)).toEqual({ id: "look-all", hash: "look-all-hash" });
    expect(themeAlertLook(null, big, "cheer", looks)).toBe("built-in");
    // Viewers see none of its words in a raid.
    const without = looks.map((l) => ({ ...l, hides: ["raid *"] }));
    expect([themeAlertLook(theme, raid, "raid", without), themeAlertLook(theme, big, "cheer", without)]).toEqual([
      "built-in",
      { id: "look-cheer", hash: "look-cheer-hash" },
    ]);
  });
});
