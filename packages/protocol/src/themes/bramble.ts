import { themeParts, type ThemeFacts } from "../theme-facts.js";

export const BRAMBLE: ThemeFacts = {
  name: "Bramble",
  line: "Pale letters in dark hollows, with thorns and berries growing over them.",
  game: "horror",
  accents: [
    { colour: "#c8283a", name: "Berry" },
    { colour: "#8a4fd0", name: "Nightshade" },
    { colour: "#d8631f", name: "Rosehip" },
    { colour: "#4f9a3c", name: "Poison ivy" },
  ],
  // Stems, berries and numbers are all shades of the accent.
  parts: (accent) =>
    themeParts({ text: "#f0e6d2", accent, font: "alegreya-sans", corners: 18, fill: "colour", colour: "#120c12", top: "#120c12", bottom: "#120c12" }),
  knobs: [
    { key: "name", label: "Names and big words", kind: "font", value: "jolly-lodger" },
    { key: "label", label: "Small words", kind: "font", value: "alegreya-sans-sc" },
    { key: "glow", label: "Glow in the hollow", kind: "colour", value: "#4a1c2c" },
    // `second` is also what the second outcome of a prediction has (widgets/poll.ts).
    { key: "second", label: "Eyes and second outcome", kind: "colour", value: "#ffd98c" },
  ],
  alertWay: { inMs: 1000, outMs: 640 },
  alertSet: {
    title: "Bramble",
    description: "Matches the Bramble theme. Thorns part to let the name through, then close over it.",
    blurb: "Thorns, berries, eyes in the dark",
    colours: { accent: "#c8283a", "accent-2": "#ffd98c", text: "#f0e6d2", card: "#120c12" },
  },
};
