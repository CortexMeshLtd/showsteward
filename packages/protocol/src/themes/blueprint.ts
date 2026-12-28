import { themeParts, type ThemeFacts } from "../theme-facts.js";

export const BLUEPRINT: ThemeFacts = {
  name: "Blueprint",
  line: "White pencil on blue paper: title blocks, a parts list and dimension lines.",
  game: "cosy",
  accents: [
    { colour: "#ffd98a", name: "Straw" },
    { colour: "#8fe3c0", name: "Mint" },
    { colour: "#ffb3a1", name: "Coral" },
    { colour: "#d9c2ff", name: "Lilac" },
  ],
  parts: (accent) =>
    themeParts({
      text: "#eaf4ff",
      accent,
      font: "patrick-hand",
      // The pencil's lines.
      borderWidth: 2,
      borderColour: "#eaf4ff",
      fill: "colour",
      colour: "#164a86",
      top: "#1b559a",
      bottom: "#123d70",
    }),
  knobs: [
    { key: "red", label: "Red pencil", kind: "colour", value: "#ff9c8c" },
    { key: "grid", label: "How much of the squares shows", kind: "slider", value: 11, min: 0, max: 40, unit: "%" },
    { key: "squares", label: "Size of the squares", kind: "slider", value: 12, min: 6, max: 30, unit: "px" },
  ],
  alertWay: { inMs: 1100, outMs: 520 },
  alertSet: {
    title: "Blueprint",
    description: "The name is written beside a drawing that is made as you watch.",
    blurb: "Neat pencil lines",
    colours: { accent: "#ffd98a", "accent-2": "#ff9c8c", text: "#eaf4ff", card: "#164a86" },
  },
};
