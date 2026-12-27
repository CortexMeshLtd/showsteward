/**
 * The shapes behind alert sets of the streamer's own and deleting animations (animation-sets.ts),
 * as a client without a window (an MCP server) would send them, and S-A15's starting cards.
 */
import { describe, expect, it } from "vitest";
import { allLayers, type TextLayer } from "./animation.js";
import { ALERT_TYPE_KEYS } from "./animation-catalogue.js";
import { builtInFont } from "./animation-look.js";
import {
  alertSetStarterDocument,
  animationSetCreateParamsSchema,
  animationSetSchema,
  animationSetUpdateParamsSchema,
  DEFAULT_SET_LOOK,
  paletteOf,
  SET_PALETTES,
} from "./animation-sets.js";
import { appContract } from "./app-contract.js";

describe("alert sets of your own: schemas", () => {
  it("checks sets, create and update params in plain words, with the defaults a short request gets", () => {
    const created = animationSetCreateParamsSchema.parse({ name: "  Pixel Party " });
    expect(created).toMatchObject({ name: "Pixel Party", start: "card", look: DEFAULT_SET_LOOK, stage: { width: 1920, height: 1080 } });
    expect(created.alerts).toEqual([...ALERT_TYPE_KEYS]);
    for (const bad of [
      { name: "" },
      { name: "x".repeat(41) },
      { name: "A", alerts: [] },
      { name: "A", alerts: ["follow", "follow"] },
      { name: "A", look: { colours: { accent: "pink" }, headingFont: "bungee", textFont: "nunito" } },
      { name: "A", look: { ...DEFAULT_SET_LOOK, headingFont: "comic-sans" } },
      { name: "A", stage: { width: 1000, height: 1000 } },
    ]) {
      expect(animationSetCreateParamsSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
    // A set's id is never a built-in set's; its members are S-09's alerts and S-11's variations only.
    const set = {
      id: "pixel-party",
      name: "Pixel Party",
      look: DEFAULT_SET_LOOK,
      members: { follow: "pixel-party-follow", "big-cheer": "big" },
      basedOn: null,
      createdAt: 1,
      updatedAt: 2,
    };
    expect(animationSetSchema.safeParse(set).success).toBe(true);
    expect(animationSetSchema.safeParse({ ...set, id: "marquee" }).error?.issues[0]?.message).toBe("is the name of a built-in set");
    expect(animationSetSchema.safeParse({ ...set, members: { "chat-message": "x" } }).success).toBe(false);
    expect(animationSetUpdateParamsSchema.safeParse({ id: "pixel-party", members: { raid: null, cheer: "Not An Id" } }).success).toBe(false);
    // The contract offers every method, and parses the remove result.
    for (const m of [
      "animations.rename",
      "animationSets.list",
      "animationSets.get",
      "animationSets.create",
      "animationSets.update",
      "animationSets.copyBuiltIn",
      "animationSets.remove",
    ])
      expect(appContract.isMethod(m)).toBe(true);
    expect(
      appContract.parseResult("animations.remove", { id: "a", changed: [{ kind: "alert", name: "Follow alert", now: "Marquee · Follow" }], sets: [] }).ok,
    ).toBe(true);
    expect(paletteOf({ colours: SET_PALETTES[3]!.colours })).toBe("neon");
    expect(paletteOf({ colours: null })).toBe("theme");
  });

  it("starts every alert from a card in the set's look, on either stage, in built-in fonts at weights they have, or blank", () => {
    for (const look of [DEFAULT_SET_LOOK, { colours: null, headingFont: "nunito" as const, textFont: "bungee" as const }]) {
      for (const stage of [
        { width: 1920, height: 1080 },
        { width: 1080, height: 1920 },
      ]) {
        for (const alert of ALERT_TYPE_KEYS) {
          const doc = alertSetStarterDocument(alert, "card", { id: `s-${alert}`, name: `S · ${alert}`, look, stage });
          // The lines an alert changes are where the built-in sets have them; it can be played for a set time.
          expect(allLayers(doc).map((l) => l.id)).toEqual(expect.arrayContaining(["small-line", "name", "message"]));
          expect(doc.markers.some((m) => m.name === "exit")).toBe(true);
          for (const l of allLayers(doc).filter((x): x is TextLayer => x.type === "text")) {
            expect(l.font.face.kind).toBe("built-in");
            const font = builtInFont((l.font.face as { id: string }).id)!;
            expect(l.font.weight >= font.weightRange[0] && l.font.weight <= font.weightRange[1]).toBe(true);
            if (look.colours === null) expect(typeof l.colour).toBe("object");
          }
        }
      }
    }
    const blank = alertSetStarterDocument("donation", "blank", { id: "b", name: "B", look: DEFAULT_SET_LOOK });
    expect(blank).toMatchObject({ layers: [], markers: [], durationMs: 8000 });
  });
});
