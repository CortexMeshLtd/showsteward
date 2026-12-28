import { themeParts, type ThemeFacts } from "../theme-facts.js";

export const STAINED_GLASS: ThemeFacts = {
  name: "Stained glass",
  line: "Jewel-coloured panes held in black lead, like a chapel window.",
  game: "fantasy",
  accents: [
    { colour: "#f0a92a", name: "Amber" },
    { colour: "#f2918f", name: "Rose" },
    { colour: "#7cc4e8", name: "Sky" },
    { colour: "#b5cf5b", name: "Spring" },
  ],
  // The border is the lead: every pane is held in it.
  parts: (accent) =>
    themeParts(
      {
        text: "#ffffff",
        accent,
        font: "almendra",
        borderWidth: 4,
        borderColour: "#14121a",
        fill: "colour",
        colour: "#1f55ad",
        top: "#1f55ad",
        bottom: "#143a80",
      },
      { alerts: { borderWidth: 7, colour: "#274a9c", top: "#274a9c", bottom: "#1b2f70" } },
    ),
  knobs: [
    // By these keys the first two are the outcomes of a prediction too.
    { key: "first", label: "Red glass", kind: "colour", value: "#a81d3a" },
    { key: "second", label: "Green glass", kind: "colour", value: "#157255" },
    { key: "third", label: "Purple glass", kind: "colour", value: "#6d3a9c" },
  ],
  alertWay: { inMs: 900, outMs: 600 },
  alertSet: {
    title: "Chapel Window",
    description: "Matches the Stained glass theme. Coloured panes in black lead that the sun lights one by one.",
    blurb: "Jewel panes, morning sun",
    colours: { accent: "#f0a92a", "accent-2": "#7cc4e8", text: "#ffffff", card: "#274a9c" },
  },
};
