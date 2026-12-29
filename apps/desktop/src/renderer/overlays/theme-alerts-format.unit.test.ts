import type { OwnTheme, ThemeAlert } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { looksLine, openAlert, plays, playsIn, playsLine, soundLine, themeAlertLook } from "./theme-alerts-format.js";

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
  ownHtml: false,
  ...more,
});
const big = alert({ key: "alert-cheer/2", variation: 2, label: "Cheer, 1,000 bits or more", own: "cosy-big-cheer" });

describe("a theme's alerts", () => {
  it("play the pick while there is one, and the theme's own when it has gone", () => {
    const picked = alert({ pick: "gold-rain", name: "Gold rain", durationMs: 4_500 });
    expect([plays(alert()), plays(picked), plays({ ...picked, pickGone: true })]).toEqual(["cosy-cheer", "gold-rain", "cosy-cheer"]);
    expect([playsLine(alert(), "Cosy"), playsLine(picked, "Cosy"), playsLine({ ...picked, pickGone: true }, "Cosy")]).toEqual([
      "Cosy's own · 6 s",
      "Gold rain · 4.5 s",
      "Cosy's own · 4.5 s",
    ]);
    expect([looksLine(alert()), looksLine(picked), looksLine(alert({ ownHtml: true }))]).toEqual([
      "The theme's own animation",
      "Your pick: Gold rain",
      "HTML of its own",
    ]);
    expect(soundLine(picked)).toBe("Comes with the animation: Coins. An alert can have another.");
    expect(soundLine(alert({ ownSound: true, sound: null }))).toBe("The alert's own: none. It is the same in every theme.");
  });

  it("are tried in this theme, a variation as itself, unless an animation was asked for", () => {
    const alerts = [alert(), big];
    expect(playsIn({ kind: "cheer" }, alerts)).toEqual({ animation: "cosy-cheer" });
    expect(playsIn({ kind: "cheer", id: "alert-cheer", variation: 2 }, alerts)).toEqual({ animation: "cosy-big-cheer" });
    expect(playsIn({ kind: "cheer", id: "alert-cheer", animation: "neon-cheer" }, alerts)).toEqual({});
    expect(playsIn({ kind: "raid" }, alerts)).toEqual({});
    expect(openAlert(alerts, "alert-cheer/2")).toBe(big);
    expect(openAlert(alerts, "alert-gone")).toBe(alerts[0]);
  });

  it("have the nearest HTML the theme has for them", () => {
    const theme = { looks: { alert: "look-all" }, ones: { widgets: {}, alerts: { "alert-cheer": "look-cheer" } } } as unknown as OwnTheme;
    const looks = ["look-all", "look-cheer"].map((id) => ({ id, hash: `${id}-hash`, held: false, passes: true }));
    expect(themeAlertLook(theme, big, looks)).toEqual({ id: "look-cheer", hash: "look-cheer-hash" });
    expect(themeAlertLook(theme, { alert: "alert-raid", variation: null }, looks)).toEqual({ id: "look-all", hash: "look-all-hash" });
    expect(themeAlertLook(null, big, looks)).toBe("built-in");
  });
});
