import { themeParts, type ThemeFacts } from "../theme-facts.js";

export const PAINTBALL: ThemeFacts = {
  name: "Paintball",
  line: "Wet paint in loud colours, thrown on dark violet pills.",
  game: "shooters",
  accents: [
    { colour: "#f0206e", name: "Pink" },
    { colour: "#ff6a1f", name: "Orange" },
    { colour: "#2fbf5b", name: "Green" },
    { colour: "#8b5cf6", name: "Violet" },
  ],
  parts: (accent) => themeParts({ text: "#ffffff", accent, font: "nunito", corners: 18, fill: "colour", colour: "#221447" }),
  knobs: [
    { key: "big", label: "Big letters", kind: "font", value: "lilita-one" },
    { key: "second", label: "Second paint", kind: "colour", value: "#19c3e6" },
    { key: "third", label: "Third paint", kind: "colour", value: "#ffd21f" },
    { key: "shine", label: "Shine on the paint", kind: "slider", value: 65, min: 0, max: 100, unit: "" },
  ],
  alertWay: { inMs: 700, outMs: 520 },
  // Each is one shadow, which goes round the splashes as well (drop-shadow).
  shadows: {
    soft: { box: "0 4px 8px #0000008c" },
    glow: { box: "0 0 9px var(--ss-main)" },
    hard: { box: "0 3px 0 #0000008c" },
  },
  alertSet: {
    title: "Paintball",
    description: "Matches the Paintball theme. Three splashes of wet paint, one after another.",
    blurb: "Loud, wet paint",
    sounds: {
      follow: "party-pop",
      subscription: "party-pop",
      resub: "party-pop",
      gift: "party-pop",
      reward: "party-pop",
      "small-cheer": "party-pop",
      milestone: "party-pop",
      "gift-tickets": "party-pop",
      "hype-train": "airhorn",
      "catch-up": "fanfare",
    },
    colours: { accent: "#f0206e", "accent-2": "#19c3e6", text: "#ffffff", card: "#221447" },
  },
};
