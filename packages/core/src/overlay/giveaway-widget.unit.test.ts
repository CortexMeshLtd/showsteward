/**
 * The Giveaway card (O-32, decision 68) as the Core publishes it: a widget as Add widget makes it, its own settings
 * (S-O30), the theme's look, the giveaway the giveaways module fills in, and viewers' names covered for a
 * family-friendly stream. The overlay page refuses props it can't read and shows nothing (lesson 166), so the
 * published props must pass the page's own check in every phase.
 */
import { defaultRegistry } from "@showsteward/player";
import {
  ADDABLE_WIDGET_TYPES,
  GIVEAWAY_CARD_DEFAULTS,
  GIVEAWAY_CARD_PROP,
  GIVEAWAY_CARD_WIDGET,
  ownProps,
  WIDGET_TYPES,
  overlayThemeSettingsSchema,
  sampleGiveawayOpen,
  widgetLabel,
  drawnProps,
  type GiveawayOnStream,
  type PlayerState,
  type PlayerWidget,
  type PlayerStateWidget,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { coverState } from "../on-stream/index.js";
import { homeBox, NEW_WIDGETS } from "./layout-edit.js";
import { withTheme } from "./theme.js";

const cover = { on: () => true, text: (t: string) => t, parts: (t: string) => [{ text: t }], name: () => "A viewer" } as unknown as Parameters<
  typeof coverState
>[1];
const registry = defaultRegistry();

/** What the overlay page gets for the card, through the Core's own steps. */
function published(giveaway: GiveawayOnStream, own: Record<string, unknown> = {}): Record<string, unknown> {
  const widget: PlayerStateWidget = {
    id: "w",
    type: GIVEAWAY_CARD_WIDGET,
    x: 0,
    y: 0,
    width: 706,
    height: 720,
    layer: 1,
    visible: true,
    props: { ...NEW_WIDGETS[GIVEAWAY_CARD_WIDGET].props, ...own },
    live: { [GIVEAWAY_CARD_PROP]: giveaway },
  };
  const state: PlayerState = { layout: { canvas: { width: 1920, height: 1080 }, widgets: [widget] } };
  const themed = withTheme(state, overlayThemeSettingsSchema.parse({ theme: "cosy" }));
  return drawnProps(coverState(themed, cover).layout.widgets[0]!);
}
const pageTakes = (props: Record<string, unknown>) => registry.get(GIVEAWAY_CARD_WIDGET)!.props!(props);

const base = { id: "gr-run001", prize: "Elden Ring key (Steam)", test: false } as const;
const PHASES: NonNullable<GiveawayOnStream>[] = [
  sampleGiveawayOpen(1_000_000),
  { ...base, phase: "closed", count: 231 },
  { ...base, phase: "drawing", count: 231, shuffle: ["Kettle_Kat", "Rookwood", "mossy_owl"], winner: "mossy_owl", startedAt: 1, onWheel: false },
  { ...base, phase: "winner", winner: "mossy_owl", claimUntil: 60_000, place: 1, of: 3 },
  { ...base, phase: "accepted", winner: "mossy_owl", place: 1, of: 1, showUntil: 15_000 },
];

describe("the Giveaway card as published (O-32)", () => {
  it("is one of the widgets Add widget offers, one per layout, themed, and called the Giveaway card", () => {
    expect(ADDABLE_WIDGET_TYPES).toContain(GIVEAWAY_CARD_WIDGET);
    // After Sounds in the menu's order (decision 68).
    expect(ADDABLE_WIDGET_TYPES.indexOf(GIVEAWAY_CARD_WIDGET)).toBe(ADDABLE_WIDGET_TYPES.indexOf("sounds") + 1);
    expect(WIDGET_TYPES[GIVEAWAY_CARD_WIDGET]).toMatchObject({ onePerLayout: true, themed: true });
    expect(widgetLabel({ type: GIVEAWAY_CARD_WIDGET, props: {} } as PlayerWidget)).toBe("Giveaway card");
    expect(registry.get(GIVEAWAY_CARD_WIDGET)).toBeDefined();
  });

  it("goes in at the top right, with the card 2.5% in from the side and 5% down", () => {
    const box = homeBox({ type: GIVEAWAY_CARD_WIDGET, ...NEW_WIDGETS[GIVEAWAY_CARD_WIDGET] }, { width: 1920, height: 1080 });
    expect(box).toEqual({ x: 1350, y: 36, width: 540, height: 380 });
    // The card's own edge: the box less the glow's room (18 px).
    expect(1920 - (box.x + box.width - 18)).toBe(48);
    expect(box.y + 18).toBe(54);
  });

  it("the page takes every phase in the theme's look, with viewers' names covered and the streamer's words left", () => {
    for (const giveaway of PHASES) {
      const props = published(giveaway, { ...GIVEAWAY_CARD_DEFAULTS, names: 5, title: "Damn good giveaway" });
      expect(props.look).toBe("cosy");
      const taken = pageTakes(props);
      expect(taken.ok, giveaway.phase).toBe(true);
      const shown = JSON.stringify(props[GIVEAWAY_CARD_PROP]);
      for (const name of ["Peat_and_Moss", "DeeDeeBricks", "new_neighbour", "Kettle_Kat", "Rookwood", "mossy_owl"]) expect(shown).not.toContain(name);
      // The prize, the ways in and the title are the streamer's own.
      expect(shown).toContain("Elden Ring key (Steam)");
      expect(props.title).toBe("Damn good giveaway");
    }
    const open = published(sampleGiveawayOpen(1_000_000))[GIVEAWAY_CARD_PROP] as Extract<GiveawayOnStream, { phase: "open" }>;
    expect(open.last.map((e) => e.name)).toEqual(["A viewer", "A viewer", "A viewer"]);
    expect(open.enter).toEqual({ command: "!join", reward: "Enter the giveaway", word: null });
    const drawn = published(PHASES[2]!)[GIVEAWAY_CARD_PROP] as Extract<GiveawayOnStream, { phase: "drawing" }>;
    expect([drawn.shuffle, drawn.winner]).toEqual([["A viewer", "A viewer", "A viewer"], "A viewer"]);
    // No giveaway running: the module fills in null and the card is not on the overlay.
    expect(pageTakes(published(null)).ok).toBe(true);
  });

  it("a card's own settings never keep the giveaway or the look", () => {
    expect(ownProps(GIVEAWAY_CARD_WIDGET, { title: "Giveaway", names: 5, look: "neon", giveaway: sampleGiveawayOpen(1) })).toEqual({
      title: "Giveaway",
      names: 5,
    });
  });
});
