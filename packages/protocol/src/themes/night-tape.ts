import { themeParts, type ThemeFacts } from "../theme-facts.js";

export const NIGHT_TAPE: ThemeFacts = {
  name: "Night tape",
  line: "On-screen letters from an old camcorder, with the colours slipping.",
  game: "horror",
  accents: [
    { colour: "#ffe14d", name: "Timecode yellow" },
    { colour: "#7dff9b", name: "Night vision" },
    { colour: "#ff9d5c", name: "Street light" },
    { colour: "#a9d8ff", name: "Moonlight" },
  ],
  parts: (accent) =>
    themeParts(
      { text: "#ffffff", accent, font: "vt323", fill: "colour", colour: "#050607", top: "#050607", bottom: "#050607", opacity: 85 },
      // The blue screen a tape shows when there is nothing on it.
      { alerts: { colour: "#1217a8", top: "#2a35e8", bottom: "#1217a8", opacity: 100 } },
    ),
  knobs: [
    // `second` is also what the second outcome of a prediction has (widgets/poll.ts).
    { key: "second", label: "Record light and second outcome", kind: "colour", value: "#ff3b3b" },
    { key: "screen", label: "Blue screen", kind: "colour", value: "#1217a8" },
    { key: "slip", label: "How far the colours slip", kind: "slider", value: 2, min: 0, max: 6, unit: "px" },
    { key: "right", label: "Colour that slips to the right", kind: "colour", value: "#ff2a2a" },
    { key: "left", label: "Colour that slips to the left", kind: "colour", value: "#19c8ff" },
  ],
  alertWay: { inMs: 700, outMs: 560 },
  alertSet: {
    title: "Night tape",
    description: "Matches the Night tape theme. A blue screen that comes on as a line, with the name slipping across it.",
    blurb: "Old camcorder, blue screen",
    colours: { accent: "#ffe14d", "accent-2": "#ff3b3b", text: "#ffffff", card: "#1217a8" },
  },
};
