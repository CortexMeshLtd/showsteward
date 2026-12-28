/** Heritage stripes: seventies rally paint (packages/player/src/themes/heritage-stripes). */
import { themeParts, type ThemeFacts } from "../theme-facts.js";

export const HERITAGE_STRIPES: ThemeFacts = {
  name: "Heritage stripes",
  line: "Seventies rally paint: three stripes on cream, round numbers and a small coupé.",
  game: "racing",
  accents: [
    { colour: "#8c1f2f", name: "Wine" },
    { colour: "#1f5c43", name: "Racing green" },
    { colour: "#1f4a8c", name: "Navy" },
    { colour: "#6a2a6e", name: "Plum" },
  ],
  parts: (accent) =>
    themeParts(
      {
        text: "#1f2a33",
        accent,
        font: "kanit",
        corners: 20,
        borderColour: accent,
        shadow: "soft",
        fill: "colour",
        colour: "#f8efdc",
        top: "#fffaf0",
        bottom: "#f0e2c4",
      },
      { alerts: { corners: 60, shadow: "none" }, chat: { corners: 17 }, "now-playing": { corners: 31 } },
    ),
  knobs: [
    { key: "big", label: "Big words and numbers", kind: "font", value: "fugaz-one" },
    { key: "second", label: "Middle stripe", kind: "colour", value: "#e4572e" },
    { key: "third", label: "Last stripe", kind: "colour", value: "#f0a830" },
    { key: "car", label: "The car", kind: "colour", value: "#1f2a33" },
  ],
  alertWay: { inMs: 1000, outMs: 620 },
  alertSet: {
    title: "Heritage stripes",
    description: "Matches the Heritage stripes theme. Rally paint on cream, and a small car that tows the stripes in.",
    blurb: "Rally paint, small car",
    sounds: { raid: "airhorn", "hype-train": "airhorn", "gift-storm": "airhorn" },
    colours: { accent: "#8c1f2f", "accent-2": "#e4572e", text: "#1f2a33", card: "#f8efdc" },
  },
  shadows: {
    soft: { box: "0 2px 4px #0006" },
    glow: { box: "0 0 16px color-mix(in srgb, var(--ss-main) 70%, transparent)" },
    hard: { box: "5px 5px 0 #0006" },
  },
};
