import { MUSIC_SETTINGS_DEFAULTS, OVERLAY_THEMES, type OwnTheme, type PlayerWidget } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { cardPreviewState, cornerOf, cornerPlace, CORNERS, pickedTheme, themeChoices, themeInUse } from "./display-format.js";

const HD = { width: 1920, height: 1080 };
const widget: PlayerWidget = { id: "np", type: "now-playing", x: 1058, y: 772, width: 860, height: 300, layer: 1, visible: true, props: { textSize: 100 } };
const settings = { theme: "clean", tweaks: {} };
const mine = { id: "own-1", name: "My look", look: "cosy" } as unknown as OwnTheme;

describe("S-M11 Now-playing display", () => {
  it("puts the widget in each corner, inside the canvas, and says which one it is in", () => {
    for (const canvas of [HD, { width: 1080, height: 1920 }]) {
      for (const corner of CORNERS) {
        const at = cornerPlace(corner, widget, canvas);
        const room = { left: at.x, right: canvas.width - at.x - widget.width, top: at.y, bottom: canvas.height - at.y - widget.height };
        expect(Math.min(...Object.values(room))).toBeGreaterThanOrEqual(0);
        const [edge, side] = corner.split("-") as ["top" | "bottom", "left" | "right"];
        expect(room[side], `${corner}, from the ${side}`).toBeLessThanOrEqual(canvas.width * 0.025);
        expect(room[edge], `${corner}, from the ${edge}`).toBeLessThanOrEqual(canvas.height * 0.05);
        expect(cornerOf({ ...widget, ...at }, canvas)).toBe(corner);
      }
    }
    expect(cornerOf({ ...widget, x: 500 }, HD)).toBeNull();
  });

  it("offers every built-in theme and the streamer's own one in use, and follows the overlay when its theme is picked", () => {
    expect(themeChoices(settings, null, [mine]).map((t) => t.label)).toEqual(OVERLAY_THEMES.map((t) => t.name));
    expect(themeChoices(settings, "own-1", [mine]).at(-1)).toEqual({ id: "own-1", label: "My look" });
    expect([themeInUse(settings, null, []), themeInUse(settings, "neon", []), themeInUse(settings, "own-gone", [])]).toEqual(["clean", "neon", "clean"]);
    expect([pickedTheme("clean", settings), pickedTheme("neon", settings)]).toEqual([null, "neon"]);
  });

  it("previews the sample with the settings as they are, with or without the widget on the layout", () => {
    const card = { ...MUSIC_SETTINGS_DEFAULTS.card, artist: false, artwork: false };
    const shown = cardPreviewState(widget, HD, card, settings, []);
    expect(shown.theme).toMatchObject({ look: "clean" });
    expect(shown.layout.widgets[0]).toMatchObject({ x: 1058, props: { playing: { title: "Paperweight Waltz", artist: "", art: false } } });
    const none = cardPreviewState(null, { width: 1080, height: 1920 }, card, settings, []);
    expect(none.layout.canvas).toEqual(HD);
    expect(cornerOf(none.layout.widgets[0]!, HD)).toBe("bottom-right");
  });
});
