import { OVERLAY_THEMES, OWN_THEME_PARTS, type ThemeKnob } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { partUses, usesIn } from "./uses.js";

const knob = (key: string): ThemeKnob => ({ key, label: key, kind: "colour", value: "#ffffff" });

describe("what a theme's part uses of its settings", () => {
  it("is what its CSS names, and never one that is only in a comment or starts the same", () => {
    const css = "/* no var(--ss-corners) here */ b { color: var(--ss-card-text); font: 1px var(--ss-font); background: var(--ss-x-paint-two) }";
    const { settings, knobs } = usesIn(css, [knob("paint"), knob("paint-two")]);
    expect([...settings]).toEqual(["text", "font"]);
    expect(knobs.map((k) => k.key)).toEqual(["paint-two"]);
    expect([...usesIn("b { border: var(--ss-border) }", []).settings]).toEqual(["border"]);
    expect([...usesIn("b { background: linear-gradient(var(--ss-fill-top), red) }", []).settings]).toEqual(["background"]);
  });

  it("has a setting the theme's own shadow is made of, where there is a shadow", () => {
    const edge = [knob("edge")];
    expect(usesIn("b { box-shadow: var(--ss-shadow) }", edge, "cosy").knobs).toEqual(edge);
    expect(usesIn("b { color: var(--ss-main) }", edge, "cosy").knobs).toEqual([]);
  });

  it("has the settings of the alerts it has, where those are another theme's", () => {
    const keys = (set?: "clean" | "neon"): string[] => partUses("marquee", "alerts", set).knobs.map((k) => k.key);
    expect(keys()).toEqual(expect.arrayContaining(["name", "bulbs"]));
    expect(keys("clean")).toEqual([]);
    expect(partUses("marquee", "alerts", "clean").settings).toContain("background");
    expect(partUses("marquee", "chat", "clean")).toEqual(partUses("marquee", "chat"));
  });

  it("shows every one of every theme's own settings in some part of it", () => {
    for (const { id, knobs } of OVERLAY_THEMES) {
      const shown = new Set(OWN_THEME_PARTS.flatMap((part) => partUses(id, part).knobs.map((k) => k.key)));
      expect([...shown].sort(), id).toEqual(knobs.map((k) => k.key).sort());
    }
  });
});
