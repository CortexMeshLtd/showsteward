/**
 * The Neon alert set (S-A01's "Arcade": "Glowing outlines, bold italics, high energy").
 *
 * Mock-up O-01's Neon theme: a dark see-through card (76%) with a cyan tube for an edge, a cyan glow
 * around it and inside it, and a magenta copy of the edge offset down and right (O-01 draws it as a
 * hard magenta shadow 0.8cqw away). A magenta glowing italic capital line with the icon (Nunito),
 * a big yellow glowing capital name in the built-in Bungee, the arcade face, that flickers like a
 * tube now and then (O-01 `flick`), and a white italic message. Bungee has no italic, so the name
 * leans by its Slant (a real skew of its letters) as O-01 draws it.
 *
 * Two things O-01 does that shapes cannot do exactly: the card is skewed 7 degrees (layers can turn
 * and scale, not skew; the italic lines and the slanted name carry the lean), and the magenta shadow is a solid band
 * offset by a fixed 0.8cqw (an attached shape follows the card's size but cannot be moved, so the
 * magenta edge is grown from the card's top-left corner by about that much on a typical card).
 *
 * Sizes are O-01's at 1920 x 1080 (1cqw = 19.2 px).
 */
import { ALERT_SET_VARIANTS, type AnimationDocument } from "@showsteward/protocol";
import { alertDocument, bigWinDocument, milestoneDocument, variantDocument, type AlertSpec, type SetTheme } from "./alert-set.js";
import type { CardLook } from "./card.js";
import { catchUpDocument, type CatchUpLook } from "./catch-up.js";
import { BUNGEE, CQW, kf, NUNITO, r2 } from "./kit.js";

const CYAN = "#39f3ff";
const MAGENTA = "#ff4fd8";
const YELLOW = "#f6ff5c";
const BORDER = r2(0.3 * CQW);
/** O-01's magenta shadow offset, and the card size it is exact for (a name card with no message). */
const OFFSET = r2(0.8 * CQW);
const TYPICAL = { width: 800, height: 262 };
/** O-01 `flick 3.4s`: full, then a stutter at 46% to 54% of each cycle. */
const FLICK = [
  [0.46, 1],
  [0.48, 0.55],
  [0.5, 1],
  [0.52, 0.7],
  [0.54, 1],
] as const;
const FLICK_MS = 3400;

const CARD: CardLook = {
  font: NUNITO,
  top: r2(1080 * 0.11),
  padX: r2(4.6 * CQW),
  padY: r2(2.2 * CQW),
  border: BORDER,
  label: {
    size: r2(1.75 * CQW),
    weight: 800,
    lineHeight: 1.45,
    letterSpacing: 0.2,
    colour: MAGENTA,
    upper: true,
    italic: true,
    // Nunito's italic leans about 8 degrees; Slant adds 12 so the line leans about 20, as O-01 draws it.
    slant: 12,
    shadow: { colour: MAGENTA, blur: r2(1 * CQW) },
    iconSize: r2(2.2 * CQW),
    iconGap: r2(0.8 * CQW),
  },
  name: {
    font: BUNGEE,
    size: r2(4.4 * CQW),
    weight: 400,
    lineHeight: 1.15,
    colour: YELLOW,
    upper: true,
    // Bungee has no italic, so the name leans by its Slant: 20 degrees, as O-01 draws it (its italic
    // plus the card's 7-degree skew, measured on the mock-up).
    slant: 20,
    shadow: { colour: YELLOW, blur: r2(1.4 * CQW) },
  },
  message: { size: r2(1.9 * CQW), weight: 700, lineHeight: 1.45, italic: true, slant: 12, colour: "#ffffff", opacity: 0.92, gap: r2(0.5 * CQW), lines: 3 },
  groupName: "Neon card",
  startWidth: 660,
  decorations: (c) => {
    const s = (v: number) => r2(v * c.k);
    return [
      {
        // O-01's inner glow: `inset 0 0 1.4cqw` cyan at 35%.
        type: "shape",
        id: "inner-glow",
        name: "Inner glow",
        shape: "rect",
        ...c.attached(s(BORDER)),
        stroke: { colour: "#39f3ff2e", width: s(0.25 * CQW), dash: "solid" },
        glow: { colour: "#39f3ff4d", blur: s(0.7 * CQW) },
      },
      {
        type: "shape",
        id: "card-face",
        name: "Card",
        shape: "rect",
        ...c.attached(0),
        // Nearly opaque, so the magenta edge behind shows only where it sticks out.
        fill: { kind: "solid", colour: "#080a1ef7" },
        stroke: { colour: CYAN, width: s(BORDER), dash: "solid" },
        radius: s(BORDER),
        glow: { colour: CYAN, blur: s(1.6 * CQW) },
      },
      {
        type: "shape",
        id: "offset-edge",
        name: "Magenta edge",
        shape: "rect",
        ...c.attached(0),
        // Grown from the top-left corner, so its right and bottom edges sit about 0.8cqw out.
        anchor: [0, 0],
        scale: [r2(1 + (OFFSET * c.k) / (TYPICAL.width * c.k)), r2(1 + (OFFSET * c.k) / (TYPICAL.height * c.k))],
        // O-01's hard magenta box-shadow: a solid block behind the card.
        fill: { kind: "solid", colour: MAGENTA },
        radius: s(BORDER),
        glow: { colour: "#ff4fd880", blur: s(0.5 * CQW) },
      },
    ];
  },
  entrances: {
    label: [{ kind: "entrance", preset: "fade", at: 450, durationMs: 260 }],
    name: [{ kind: "entrance", preset: "pop", at: 280, durationMs: 420, feel: "springy" }],
    message: [{ kind: "entrance", preset: "fade", at: 600, durationMs: 260 }],
  },
  nameFlicker: (arriveAt, exitAt) => {
    const frames = [kf(arriveAt, 1)];
    for (let cycle = arriveAt; cycle + FLICK_MS * 0.54 < exitAt; cycle += FLICK_MS) {
      for (const [at, value] of FLICK) frames.push(kf(cycle + FLICK_MS * at, value));
    }
    return frames;
  },
};

const SPARKS = [CYAN, MAGENTA, YELLOW, "#ffffff"];
const PARTY = [CYAN, MAGENTA, YELLOW, "#7b5cff", "#ffffff"];
const GOLD = [YELLOW, "#ffe14f", CYAN, "#ffffff"];

const sparks = (endMs: number, seed: number) => ({ preset: "sparks" as const, colours: SPARKS, count: 26, endMs, fullScreen: false, seed });

const ALERTS: readonly AlertSpec[] = [
  { event: "follow", icon: "heart", particles: sparks(2500, 61), samples: { user: "mossy_owl" } },
  { event: "subscriber", icon: "star", particles: sparks(2500, 62), samples: { user: "Rookwood", tier: "Tier 1" } },
  { event: "resub", icon: "repeat", particles: sparks(2500, 63), samples: { user: "Rookwood", months: "7", message: "seven months of cosy builds" } },
  {
    event: "gift",
    icon: "gift",
    particles: { preset: "streamers", colours: PARTY, count: 120, endMs: 3400, fullScreen: true, seed: 64 },
    samples: { user: "alexplays", count: "5" },
  },
  { event: "cheer", icon: "zap", particles: sparks(2500, 65), samples: { user: "tin_can_tom", bits: "500", message: "for the creeper fund" } },
  {
    event: "raid",
    icon: "send",
    particles: { preset: "fireworks", colours: PARTY, count: 300, endMs: 2600, fullScreen: true, seed: 66 },
    samples: { user: "BlockByBlockBea", viewers: "42" },
  },
  {
    event: "donation",
    icon: "dollar",
    particles: { preset: "sparks", colours: GOLD, count: 30, endMs: 7440, fullScreen: false, seed: 67 },
    samples: { user: "DeeDeeBricks", amount: "£5.00", message: "for the nether fund" },
  },
  { event: "reward", icon: "award", particles: sparks(2500, 68), samples: { user: "mossy_owl", reward: "Hydrate", input: "time for a drink" } },
  {
    event: "hype-train",
    icon: "sparkle",
    labelHideWhenBlank: true,
    particles: { preset: "finale", colours: PARTY, count: 300, endMs: 3400, fullScreen: true, seed: 69 },
    // O-20: the start alert; the end one says "Hype Train ended", the level, and who to thank.
    samples: { train: "Hype Train", train_big: "All aboard!", train_note: "Cheer or sub to fill the bar", level: "3", top: "Kim and Lee" },
  },
];

/** O-09 Neon: glowing yellow numbers in Bungee over magenta italic capitals, leaning with the card. */
const CATCH_UP: CatchUpLook = {
  number: { font: BUNGEE, size: r2(4 * CQW), weight: 400, lineHeight: 1.1, colour: YELLOW, slant: 12, shadow: { colour: YELLOW, blur: r2(1.2 * CQW) } },
  kind: { size: r2(1.35 * CQW), weight: 800, lineHeight: 1.45, letterSpacing: 0.14, colour: MAGENTA, upper: true, italic: true, slant: 12 },
  icon: "history",
  particles: { colours: SPARKS, count: 26, seed: 70 },
};

export const NEON_THEME: SetTheme = {
  id: "neon",
  look: CARD,
  burst: ["#39f3ff47", "#ff4fd82e", "#ff4fd800"],
  colours: { sparks: SPARKS, party: PARTY },
  alerts: ALERTS,
  ticket: {
    fill: { kind: "solid", colour: "#060418d9" },
    stroke: { colour: CYAN, width: 3, dash: "solid" },
    perforation: MAGENTA,
    glow: { colour: CYAN, blur: 10 },
  },
};

/** The Neon set's own ten documents (the nine alerts and the catch-up), then its variations. */
export function neonAnimations(): { own: AnimationDocument[]; variations: AnimationDocument[] } {
  return {
    own: [...ALERTS.map((spec) => alertDocument(NEON_THEME, spec)), catchUpDocument(NEON_THEME, CATCH_UP)],
    variations: [
      ...ALERT_SET_VARIANTS.map((v, i) => variantDocument(NEON_THEME, v.key, 71 + i)),
      milestoneDocument(NEON_THEME, 79),
      bigWinDocument(NEON_THEME, 77),
    ],
  };
}
