/**
 * The Heist card and the Leaderboard (O-28, O-29; decision record 60) as the Core publishes them: a widget
 * as Add widget makes it, its own settings, the theme's look, the props the points engine fills in, and
 * viewers' names covered for a family-friendly stream. The overlay page refuses props it can't read and
 * shows nothing (lesson 166), so the published props must pass the page's own check.
 */
import { defaultRegistry } from "@showsteward/player";
import {
  HEIST_CARD_DEFAULTS,
  HEIST_CARD_PROP,
  HEIST_CARD_WIDGET,
  LEADERBOARD_DEFAULTS,
  LEADERBOARD_PROP,
  LEADERBOARD_WIDGET,
  overlayThemeSettingsSchema,
  sampleHeistGathering,
  sampleHeistResult,
  sampleLeaderboard,
  ownProps,
  drawnProps,
  type PlayerState,
  type PlayerStateWidget,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { coverState } from "../on-stream/index.js";
import { NEW_WIDGETS } from "./layout-edit.js";
import { withTheme } from "./theme.js";

const cover = { on: () => true, text: (t: string) => t, parts: (t: string) => [{ text: t }], name: () => "A viewer" } as unknown as Parameters<
  typeof coverState
>[1];
const registry = defaultRegistry();

/** What the overlay page gets for this widget, through the Core's own steps. */
function published(type: string, filled: Record<string, unknown>, own: Record<string, unknown> = {}): Record<string, unknown> {
  const widget: PlayerStateWidget = {
    id: "w",
    type,
    x: 0,
    y: 0,
    width: 600,
    height: 700,
    layer: 1,
    visible: true,
    props: { ...NEW_WIDGETS[type as keyof typeof NEW_WIDGETS].props, ...own },
    live: filled,
  };
  const state: PlayerState = { layout: { canvas: { width: 1920, height: 1080 }, widgets: [widget] } };
  const themed = withTheme(state, overlayThemeSettingsSchema.parse({ theme: "neon" }));
  return drawnProps(coverState(themed, cover).layout.widgets[0]!);
}
const pageTakes = (type: string, props: Record<string, unknown>) => registry.get(type)!.props!(props);

describe("the points widgets as published (O-28, O-29)", () => {
  it("the page takes the heist card while the crew gathers and while it shows who got away, in the theme's look, with names covered", () => {
    for (const heist of [sampleHeistGathering(1_000_000), sampleHeistResult(1_000_000)]) {
      const props = published(HEIST_CARD_WIDGET, { [HEIST_CARD_PROP]: heist }, { ...HEIST_CARD_DEFAULTS, namesAtMost: 4 });
      expect(props.look).toBe("neon");
      const taken = pageTakes(HEIST_CARD_WIDGET, props);
      expect(taken.ok).toBe(true);
      expect(JSON.stringify(props)).not.toContain('"displayName":"alexplays"');
      expect(JSON.stringify(props)).toContain('"displayName":"A viewer"');
    }
    // No heist running: the engine fills in null and the card is not on the overlay.
    expect(pageTakes(HEIST_CARD_WIDGET, published(HEIST_CARD_WIDGET, { [HEIST_CARD_PROP]: null })).ok).toBe(true);
  });

  it("the page takes the leaderboard as the engine fills it in, with each setting", () => {
    const props = published(LEADERBOARD_WIDGET, { [LEADERBOARD_PROP]: sampleLeaderboard() }, { ...LEADERBOARD_DEFAULTS, title: "Richest", howMany: 10 });
    expect(pageTakes(LEADERBOARD_WIDGET, props).ok).toBe(true);
    expect(pageTakes(LEADERBOARD_WIDGET, published(LEADERBOARD_WIDGET, { [LEADERBOARD_PROP]: { currency: "Gems", rows: [], movedUp: null } })).ok).toBe(true);
  });

  it("a widget's own settings never keep what the engine fills in, or the look", () => {
    expect(ownProps(HEIST_CARD_WIDGET, { title: "Heist", look: "neon", heist: null })).toEqual({ title: "Heist" });
    expect(ownProps(LEADERBOARD_WIDGET, { howMany: 3, look: "cosy", board: sampleLeaderboard() })).toEqual({ howMany: 3 });
  });
});
