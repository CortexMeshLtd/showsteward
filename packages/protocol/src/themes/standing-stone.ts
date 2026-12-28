import { themeParts, type ThemeFacts } from "../theme-facts.js";

export const STANDING_STONE: ThemeFacts = {
  name: "Standing stone",
  line: "Chipped slabs of grey rock with chalked letters, moss and embers.",
  game: "fantasy",
  accents: [
    { colour: "#ffb35c", name: "Ember" },
    { colour: "#9fd8f5", name: "Frost" },
    { colour: "#d3b6ff", name: "Heather" },
    { colour: "#ff9d8a", name: "Rowan" },
  ],
  parts: (accent) =>
    themeParts(
      { text: "#f4eddb", accent, font: "alegreya-sans", corners: 22, fill: "gradient", colour: "#45494a", top: "#565a58", bottom: "#34383a" },
      { chat: { top: "#4c504f" }, alerts: { top: "#5a5e5c", bottom: "#303436" } },
    ),
  knobs: [
    // By this key it is the second outcome of a prediction too.
    { key: "second", label: "Moss", kind: "colour", value: "#a9bf5a" },
    { key: "carved", label: "Carved letters", kind: "font", value: "metamorphous" },
  ],
  alertWay: { inMs: 820, outMs: 620 },
  alertSet: {
    title: "Moss and Ember",
    description: "Matches the Standing stone theme. A slab whose marks take light, moss on its corners.",
    blurb: "Old rock, glowing marks",
    colours: { accent: "#ffb35c", "accent-2": "#a9bf5a", text: "#f4eddb", card: "#45494a" },
  },
};
