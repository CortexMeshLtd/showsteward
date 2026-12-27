import { describe, expect, it } from "vitest";
import { builtInAnimation } from "./animation-catalogue.js";
import { MARQUEE_THEME_COLOURS, matchThemeColour, resolveColour } from "./animation-look.js";
import { animationUsage, animationUsedBy } from "./animation-usage.js";
import { ruleSchema, type Rule } from "./rules.js";

describe("theme colours (S-A05)", () => {
  const neon = { accent: "#39f3ff", "accent-2": "#ff4fd8", text: "#f6ff5c", card: "#0b0b1a" };

  it("resolves a role from the theme it is given, with its own opacity, and leaves written-out colours alone", () => {
    expect(resolveColour({ theme: "accent" }, neon)).toBe("#39f3ff");
    expect(resolveColour({ theme: "card", alpha: 0.5 }, neon)).toBe("#0b0b1a80");
    expect(resolveColour({ theme: "accent" })).toBe(MARQUEE_THEME_COLOURS.accent);
    expect(resolveColour("#FF5FA8", neon)).toBe("#ff5fa8");
    expect(resolveColour({ theme: "text" }, { ...neon, text: "not a colour" })).toBe(MARQUEE_THEME_COLOURS.text);
  });

  it("matches a written-out colour to its role for Match my theme, keeping its opacity", () => {
    expect(matchThemeColour("#6FD8EE")).toEqual({ theme: "accent-2" });
    expect(matchThemeColour("#150a18cc")).toEqual({ theme: "card", alpha: 0.8 });
    expect(matchThemeColour("#123456")).toBe("#123456");
  });
});

describe("who uses an animation (S-A05, S-A10, S-A11)", () => {
  const rule = (id: string, kind: string, event: string, animation: string | null, tags: string[] = []): Rule =>
    ruleSchema.parse({
      id,
      name: `${id} rule`,
      kind,
      triggers: [{ event, ...(event === "chat.command" ? { command: { name: "hype" } } : {}) }],
      actions: animation
        ? { type: "first", cases: [{ when: [], action: { type: "action", action: "overlay.animation", params: { animation } } }], otherwise: null }
        : { type: "sequence", steps: [] },
      meta: { tags },
    });
  const rules = [
    rule("follow", "alert", "twitch.follow", "marquee-cheer", ["alert:follow"]),
    rule("cheer", "alert", "twitch.cheer", "marquee-follow", ["alert:cheer"]),
    rule("hype", "command", "chat.command", "marquee-cheer"),
    rule("raid", "alert", "twitch.raid", null, ["alert:raid"]),
  ];

  it("lists every rule that plays it, wherever the action sits", () => {
    expect(animationUsedBy(rules, "marquee-cheer").map((u) => [u.where, u.id])).toEqual([
      ["alert", "follow"],
      ["command", "hype"],
    ]);
  });

  it("says what would be left blank and what would not be shown, for each alert, command and reward", () => {
    const usage = animationUsage(rules, "marquee-cheer", builtInAnimation("marquee-cheer"));
    const fit = (id: string) => usage.fits.find((f) => f.id === id);
    expect(usage.known).toBe(true);
    // S-A10: "A follow has no amount or message, so those chips would be left blank there".
    expect(fit("follow")?.fit?.blank).toEqual(expect.arrayContaining(["bits", "message"]));
    expect(fit("follow")?.uses).toEqual(["marquee-cheer"]);
    expect(fit("raid")).toMatchObject({ uses: [] });
    // S-A11: a cheer playing the follow card would not show the amount or the message.
    const follow = animationUsage(rules, "marquee-follow", builtInAnimation("marquee-follow"));
    expect(follow.fits.find((f) => f.id === "cheer")?.fit).toEqual({ blank: [], notShown: ["amount", "message"] });
    expect(animationUsage(rules, "nobody-knows", undefined)).toMatchObject({ known: false });
  });
});
