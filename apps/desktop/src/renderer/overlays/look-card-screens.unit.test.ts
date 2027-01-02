import { isLookCardType, LOOK_TYPES } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { LOOK_CARD_SCREENS } from "./look-card-screens.js";
import { unusedSettings } from "./looks-format.js";

const CARDS = LOOK_TYPES.filter(isLookCardType);

describe.each(CARDS)("the editor of a %s", (type) => {
  it("says a setting isn't used only when nothing in the look takes notice of it", () => {
    const settings = Object.entries(LOOK_CARD_SCREENS[type].settings);
    expect(settings.length).toBeGreaterThan(2);
    expect(Object.values(unusedSettings(type, { html: "<p>x</p>", css: "" }))).toEqual(settings.map(() => true));
    const written = settings.map(([, by]) => by[0]!);
    const html = written.map((w) => (w.startsWith("each") ? `<p ${w}>x</p>` : w.startsWith("{") ? w : "")).join("");
    const css = written.map((w) => (w.startsWith("--") ? `p { width: var(${w}) }` : w.startsWith(".") ? `${w} p { top: 0 }` : "")).join("");
    expect(Object.values(unusedSettings(type, { html, css }))).toEqual(settings.map(() => false));
  });
});
