import { MUSIC_SETTINGS_DEFAULTS, type PlayerWidget, resolveOverlayTheme } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { cardPreviewState } from "./now-playing-format.js";

describe("the Now playing widget's preview", () => {
  it("shows the made-up track where the layout has it, with the card's settings, in the overlay's theme", () => {
    const widget: PlayerWidget = {
      id: "np",
      type: "now-playing",
      x: 1058,
      y: 772,
      width: 860,
      height: 300,
      layer: 4,
      visible: false,
      props: { textSize: 120 },
    };
    const card = { ...MUSIC_SETTINGS_DEFAULTS.card, artist: false, artwork: false };
    const theme = resolveOverlayTheme({ theme: "clean", tweaks: {}, picks: {} }, []);
    const shown = cardPreviewState(widget, { width: 1920, height: 1080 }, card, theme);
    expect(shown.theme).toEqual(theme);
    expect(shown.layout.widgets).toMatchObject([
      { x: 1058, visible: true, props: { textSize: 120, theme, playing: { title: "Paperweight Waltz", artist: "", art: false } } },
    ]);
  });
});
