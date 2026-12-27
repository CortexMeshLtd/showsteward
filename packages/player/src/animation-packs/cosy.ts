/**
 * The Cosy alert set (S-A01's "Fireside": "Soft pastel cards and gentle movement").
 *
 * Mock-up O-01's Cosy theme: a cream paper card with big round corners, a stitched dashed edge 1cqw
 * inside it, a peach paper edge showing under it (O-01's `0 .55cqw 0` shadow) and a soft brown drop
 * shadow, bobbing gently up and down (O-01 `bob 4s`). Rounded type: a rose line in sentence case
 * with the icon, a big warm-brown name and a brown message. O-02's Cosy donation shows a heart.
 *
 * Type: the mock-up asks for a rounded face (ui-rounded, Nunito, Varela Round): the built-in Nunito,
 * so every computer and OBS show the same rounded letters.
 *
 * Particles are soft: pastel sparkles, pastel confetti for a gift, pastel fireworks for a raid.
 * Sizes are O-01's at 1920 x 1080 (1cqw = 19.2 px).
 */
import { ALERT_SET_VARIANTS, type AnimationDocument } from "@showsteward/protocol";
import { alertDocument, bigWinDocument, milestoneDocument, variantDocument, type AlertSpec, type SetTheme } from "./alert-set.js";
import type { CardLook } from "./card.js";
import { catchUpDocument, type CatchUpLook } from "./catch-up.js";
import { CQW, NUNITO, r2 } from "./kit.js";

const ROSE = "#d9779a";
const BROWN = "#5a4636";
const PAPER = "#fff4ea";
const RADIUS = r2(3.6 * CQW);
const STITCH_IN = r2(1 * CQW);
/** O-01's paper edge (0.55cqw under the card), exact for a name card with no message. */
const EDGE = r2(0.55 * CQW);
const TYPICAL_HEIGHT = 250;

const CARD: CardLook = {
  font: NUNITO,
  top: r2(1080 * 0.11),
  padX: r2(4.6 * CQW),
  padY: r2(2.2 * CQW),
  border: 0,
  label: { size: r2(2 * CQW), weight: 700, lineHeight: 1.45, letterSpacing: 0.02, colour: ROSE, iconSize: r2(2.2 * CQW), iconGap: r2(0.8 * CQW) },
  name: { size: r2(4.4 * CQW), weight: 800, lineHeight: 1.15, colour: BROWN },
  message: { size: r2(1.9 * CQW), weight: 400, lineHeight: 1.45, colour: BROWN, opacity: 0.92, gap: r2(0.5 * CQW), lines: 3 },
  groupName: "Cosy card",
  startWidth: 600,
  decorations: (c) => {
    const s = (v: number) => r2(v * c.k);
    return [
      {
        type: "shape",
        id: "stitches",
        name: "Stitched edge",
        shape: "rect",
        ...c.attached(s(STITCH_IN)),
        stroke: { colour: "#ecc3a8", width: s(0.22 * CQW), dash: "dashed" },
        radius: s(RADIUS - STITCH_IN),
      },
      { type: "shape", id: "card-face", name: "Card", shape: "rect", ...c.attached(0), fill: { kind: "solid", colour: PAPER }, radius: s(RADIUS) },
      {
        type: "shape",
        id: "paper-edge",
        name: "Paper edge",
        shape: "rect",
        ...c.attached(0),
        anchor: [0.5, 0],
        scale: [1, r2(1 + EDGE / TYPICAL_HEIGHT)],
        fill: { kind: "solid", colour: "#f0cdb0" },
        radius: s(RADIUS),
        glow: { colour: "#32190f47", blur: s(1.9 * CQW) },
      },
    ];
  },
  entrances: {
    label: [{ kind: "entrance", preset: "fade", at: 480, durationMs: 380 }],
    name: [{ kind: "entrance", preset: "pop", at: 300, durationMs: 520, feel: "smooth" }],
    message: [{ kind: "entrance", preset: "fade", at: 660, durationMs: 380 }],
  },
  bob: { distance: r2(0.7 * CQW), eachWayMs: 4000 },
};

const SPARKS = ["#f6c1d3", "#bfe3cf", "#ffe2b8", PAPER];
const PARTY = ["#f6c1d3", "#bfe3cf", "#ffe2b8", ROSE, "#7fb69a", PAPER];
const GOLD = ["#ffe2b8", "#f3c98b", PAPER, "#f6c1d3"];

const sparks = (endMs: number, seed: number) => ({ preset: "sparks" as const, colours: SPARKS, count: 20, endMs, fullScreen: false, seed });

const ALERTS: readonly AlertSpec[] = [
  { event: "follow", icon: "heart", particles: sparks(2600, 81), samples: { user: "mossy_owl" } },
  { event: "subscriber", icon: "star", particles: sparks(2600, 82), samples: { user: "Rookwood", tier: "Tier 1" } },
  { event: "resub", icon: "repeat", particles: sparks(2600, 83), samples: { user: "Rookwood", months: "7", message: "seven months of cosy builds" } },
  {
    event: "gift",
    icon: "gift",
    particles: { preset: "confetti", colours: PARTY, count: 130, endMs: 3000, fullScreen: true, seed: 84, from: "corners" },
    samples: { user: "alexplays", count: "5" },
  },
  { event: "cheer", icon: "zap", particles: sparks(2600, 85), samples: { user: "tin_can_tom", bits: "500", message: "for the creeper fund" } },
  {
    event: "raid",
    icon: "send",
    particles: { preset: "fireworks", colours: PARTY, count: 240, endMs: 2600, fullScreen: true, seed: 86 },
    samples: { user: "BlockByBlockBea", viewers: "42" },
  },
  // O-02: the Cosy donation shows a heart.
  {
    event: "donation",
    icon: "heart",
    particles: { preset: "sparks", colours: GOLD, count: 24, endMs: 7440, fullScreen: false, seed: 87 },
    samples: { user: "DeeDeeBricks", amount: "£5.00", message: "for the nether fund" },
  },
  { event: "reward", icon: "award", particles: sparks(2600, 88), samples: { user: "mossy_owl", reward: "Hydrate", input: "time for a drink" } },
  {
    event: "hype-train",
    icon: "sparkle",
    labelHideWhenBlank: true,
    particles: { preset: "finale", colours: PARTY, count: 260, endMs: 3400, fullScreen: true, seed: 89 },
    // O-20: the start alert; the end one says "Hype Train ended", the level, and who to thank.
    samples: { train: "Hype Train", train_big: "All aboard!", train_note: "Cheer or sub to fill the bar", level: "3", top: "Kim and Lee" },
  },
];

/** O-09 Cosy: warm-brown numbers over rose words in sentence case, and a heart on the small line. */
const CATCH_UP: CatchUpLook = {
  number: { font: NUNITO, size: r2(4 * CQW), weight: 800, lineHeight: 1.1, colour: BROWN },
  kind: { size: r2(1.6 * CQW), weight: 700, lineHeight: 1.45, letterSpacing: 0.02, colour: ROSE },
  icon: "heart",
  particles: { colours: SPARKS, count: 20, seed: 90 },
};

export const COSY_THEME: SetTheme = {
  id: "cosy",
  look: CARD,
  burst: ["#ffe2b866", "#f6c1d333", "#f6c1d300"],
  colours: { sparks: SPARKS, party: PARTY },
  alerts: ALERTS,
  ticket: { fill: { kind: "solid", colour: PAPER }, stroke: null, perforation: "#ecc3a8", glow: { colour: "#32190f59", blur: 14 } },
};

/** The Cosy set's own ten documents (the nine alerts and the catch-up), then its variations. */
export function cosyAnimations(): { own: AnimationDocument[]; variations: AnimationDocument[] } {
  return {
    own: [...ALERTS.map((spec) => alertDocument(COSY_THEME, spec)), catchUpDocument(COSY_THEME, CATCH_UP)],
    variations: [
      ...ALERT_SET_VARIANTS.map((v, i) => variantDocument(COSY_THEME, v.key, 91 + i)),
      milestoneDocument(COSY_THEME, 99),
      bigWinDocument(COSY_THEME, 97),
    ],
  };
}
