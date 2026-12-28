import { themeParts, type ThemeFacts } from "../theme-facts.js";

export const PATCHWORK: ThemeFacts = {
  name: "Patchwork",
  line: "Linen labels stitched to scraps of gingham, dots and ticking.",
  game: "cosy",
  accents: [
    { colour: "#cf5a6e", name: "Rose" },
    { colour: "#5f8f86", name: "Duck egg" },
    { colour: "#8a6bab", name: "Lavender" },
    { colour: "#c8743c", name: "Terracotta" },
  ],
  parts: (accent) =>
    themeParts(
      {
        text: "#3a2730",
        accent,
        font: "baloo-2",
        corners: 9,
        // The stitches.
        borderWidth: 2,
        borderColour: "#c98a6b",
        shadow: "soft",
        fill: "colour",
        colour: "#f8eedd",
        top: "#f8eedd",
        bottom: "#f0dfc4",
      },
      { alerts: { corners: 26, borderWidth: 3 } },
    ),
  knobs: [
    { key: "name", label: "Big words", kind: "font", value: "sniglet" },
    // "second" is also the second outcome of a prediction (packages/player/src/widgets/poll.ts).
    { key: "second", label: "Second fabric", kind: "colour", value: "#46648a" },
    { key: "third", label: "Third fabric", kind: "colour", value: "#e0a13a" },
    { key: "fourth", label: "Fourth fabric", kind: "colour", value: "#7f9a5f" },
    { key: "weave", label: "How much of the weave shows", kind: "slider", value: 5, min: 0, max: 20, unit: "%" },
  ],
  alertWay: { inMs: 800, outMs: 520 },
  alertSet: {
    title: "Patchwork",
    description: "A little quilt is shaken out, with the name sewn on it.",
    blurb: "Stitched and snug",
    colours: { accent: "#cf5a6e", "accent-2": "#46648a", text: "#3a2730", card: "#f8eedd" },
  },
  shadows: {
    soft: { box: "0 2px 2px #00000055", alert: "0 8px 22px #00000073", text: "0 1px 3px #000000d9, 0 0 12px #00000099" },
  },
};
