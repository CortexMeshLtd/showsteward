/**
 * Icons beside words, in the themes' lists and the alerts, by their names. Path data on a 24 x 24 grid, drawn as round-capped
 * strokes in the words' colour: the same drawings as the approved mock-ups' own icon set (docs/v2/mockups/assets/ds.js),
 * which was made for this project.
 */
export const TEXT_ICONS = ["heart", "star", "repeat", "gift", "zap", "send", "dollar", "award", "sparkle", "history"] as const;
export type TextIcon = (typeof TEXT_ICONS)[number];

export const ICON_VIEWBOX = "0 0 24 24";
/** Stroke width on the 24-unit grid, as in the mock-ups (`.i { stroke-width: 1.8 }`). */
export const ICON_STROKE = 1.8;

export const ICON_PATHS: Readonly<Record<TextIcon, string>> = {
  heart: "M12 20S4 14.5 4 9a4.2 4.2 0 0 1 8-2 4.2 4.2 0 0 1 8 2c0 5.5-8 11-8 11z",
  star: "m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3 1.2-6.2L3 9.5l6.3-.8z",
  repeat: "M4 11V9a3 3 0 0 1 3-3h13M17 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H4M7 21l-3-3 3-3",
  gift: "M4 11h16v10H4zM3 7h18v4H3zM12 7v14M12 7S10.5 3 8 3a2 2 0 0 0 0 4zM12 7s1.5-4 4-4a2 2 0 0 1 0 4z",
  zap: "M13 2 4 14h7l-1 8 9-12h-7z",
  send: "M21 3 3 10.5l7 3 3 7zM10 13.5 21 3",
  dollar: "M12 3v18M16.5 7.5C16 6 14.5 5 12 5 9.5 5 8 6.2 8 8s1.5 2.7 4 3.3 4.5 1.5 4.5 3.7-2 3.5-4.5 3.5-4.2-1-4.7-3",
  award: "M12 3a6 6 0 1 0 0 12 6 6 0 1 0 0-12zM8.5 14l-1.5 7 5-3 5 3-1.5-7",
  sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7z",
  // The catch-up alert (O-09): a clock turning back.
  history: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3.5 2",
};
