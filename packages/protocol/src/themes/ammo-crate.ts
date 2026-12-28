import { themeParts, type ThemeFacts } from "../theme-facts.js";

export const AMMO_CRATE: ThemeFacts = {
  name: "Ammo crate",
  line: "Sprayed letters on painted steel plates, with black tabs.",
  game: "shooters",
  accents: [
    { colour: "#a8401c", name: "Rust" },
    { colour: "#5a6b2c", name: "Olive" },
    { colour: "#2f6183", name: "Navy" },
    { colour: "#a3243a", name: "Red" },
  ],
  parts: (accent) =>
    themeParts(
      {
        text: "#1b1a11",
        accent,
        font: "saira-semi-condensed",
        // How much is cut off the corners of a plate.
        corners: 8,
        shadow: "hard",
        fill: "gradient",
        colour: "#c5b279",
        top: "#d2c18a",
        bottom: "#b7a368",
      },
      { alerts: { corners: 22, shadow: "none", top: "#d8c892", bottom: "#ab9658" } },
    ),
  knobs: [
    { key: "stencil", label: "Stencil letters", kind: "font", value: "saira-stencil-one" },
    { key: "tab", label: "Black tabs", kind: "colour", value: "#1b1a11" },
    { key: "brass", label: "Brass rounds and stripes", kind: "colour", value: "#e8a42c" },
    { key: "second", label: "Second outcome of a prediction", toldTo: "widgets", kind: "colour", value: "#4a7384" },
    { key: "wear", label: "Scratches on the paint", kind: "slider", value: 50, min: 0, max: 100, unit: "" },
  ],
  alertWay: { inMs: 620, outMs: 480 },
  // Each is one shadow, which goes round the cut corners as well (drop-shadow).
  shadows: {
    soft: { box: "0 4px 8px #0000008c" },
    glow: { box: "0 0 9px var(--ss-main)" },
    hard: { box: "0 2px 0 color-mix(in srgb, var(--ss-x-tab) 75%, transparent)" },
  },
  alertSet: {
    title: "Ammo crate",
    description: "Matches the Ammo crate theme. The lid of a painted steel crate, with sprayed letters.",
    blurb: "Painted steel, sprayed letters",
    sounds: { subscription: "fanfare", resub: "fanfare", raid: "airhorn", "hype-train": "airhorn", "gift-storm": "airhorn", "catch-up": "fanfare" },
    colours: { accent: "#a8401c", "accent-2": "#e8a42c", text: "#1b1a11", card: "#c5b279" },
  },
};
