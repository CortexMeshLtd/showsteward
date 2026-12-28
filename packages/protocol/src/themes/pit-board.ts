/** Pit board: number plates slotted into a black board (packages/player/src/themes/pit-board). */
import { themeParts, type ThemeFacts } from "../theme-facts.js";

export const PIT_BOARD: ThemeFacts = {
  name: "Pit board",
  line: "Number plates slotted into a black board, as held out over the pit wall.",
  game: "racing",
  accents: [
    { colour: "#ffd400", name: "Yellow" },
    { colour: "#ff8f2e", name: "Orange" },
    { colour: "#6fe06a", name: "Green" },
    { colour: "#5cc8ff", name: "Sky blue" },
  ],
  // The words' colour is the plates' too, and the board's is what is written on them.
  parts: (accent) =>
    themeParts(
      { text: "#f7f7f2", accent, font: "barlow-condensed", borderColour: accent, fill: "colour", colour: "#121314", top: "#2a2d30", bottom: "#121314" },
      { chat: { opacity: 95 } },
    ),
  knobs: [
    { key: "second", label: "Second colour", kind: "colour", value: "#ff6a4d" },
    { key: "metal", label: "Metal frame", kind: "colour", value: "#8f9498" },
  ],
  alertWay: { inMs: 900, outMs: 480 },
  alertSet: {
    title: "Pit board",
    description: "Matches the Pit board theme. Number plates slid into a black board, with a chequered flag.",
    blurb: "Plates on a pit board",
    // The horn that everybody is waved off with.
    sounds: { raid: "airhorn", "hype-train": "airhorn", "gift-storm": "airhorn" },
    colours: { accent: "#ffd400", "accent-2": "#ff6a4d", text: "#f7f7f2", card: "#121314" },
  },
  shadows: {
    soft: { box: "0 3px 8px #00000080" },
    glow: { box: "0 0 16px color-mix(in srgb, var(--ss-main) 70%, transparent)" },
    hard: { box: "5px 5px 0 #00000080" },
  },
};
