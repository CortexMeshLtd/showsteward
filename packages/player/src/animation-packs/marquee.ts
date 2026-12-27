/**
 * The Marquee alert set (roadmap 7.3, first built-in set; S-A01's "Marquee Lights"): one animation
 * per alert in mock-up S-09, and S-11's variations.
 *
 * The look is mock-up O-01/O-02's Marquee theme and design brief section "Marquee": a cinema sign.
 * A dark card (pink #ff5fa8 edge and glow) inside a ring of warm bulbs that blink once a second,
 * a cyan wide-spaced capital line (Nunito) with the event's icon above a big white capital name
 * in the built-in Bungee (S-A10: Bungee at 72), and an
 * optional message of up to three lines. Like O-01 the card is as wide as its words (at most 74%
 * of the canvas; a longer name shrinks) and as tall as its lines, closing up when there is no
 * message; the bulbs follow it. The card and its timing are card.ts's (O-01's 0.48 s in and 0.56 s
 * out); the layer plan is alert-set.ts's (S-A05/S-A06's "Marquee · Follow"). Sparkles run behind the
 * card, streamers for a gift, fireworks for a raid, gold for a donation and the finale for a hype
 * train.
 *
 * The words (small line, big line, message line), names, lengths and sounds (S-09: Soft chime,
 * Curtain up, Ticket booth, ...) come from the protocol's catalogue (BUILT_IN_ANIMATIONS), which the
 * Core reads too; the Core plays the sound with the animation.
 *
 * Sizes are O-01's at 1920 x 1080 (1cqw = 19.2 px).
 */
import { ALERT_SET_VARIANTS, type AnimationDocument } from "@showsteward/protocol";
import { alertDocument, bigWinDocument, milestoneDocument, variantDocument, type AlertSpec, type SetTheme } from "./alert-set.js";
import { bulbBlink, type CardLook } from "./card.js";
import { catchUpDocument, type CatchUpLook } from "./catch-up.js";
import { BUNGEE, CQW, entryFor, NUNITO, r2 } from "./kit.js";

/** O-01 Marquee card at 1080p. */
export const MARQUEE_LOOK = {
  pink: "#ff5fa8",
  cyan: "#6fd8ee",
  bulb: "#ffe6b0",
  bulbGlow: "#ffb347",
  /** The small line and the message: the built-in Nunito, the same on every computer. */
  font: NUNITO,
  /** S-A10: the name is in the built-in Bungee at 72 (its one weight, 400). */
  nameFont: BUNGEE,
  /** Card top: 11% of the height plus the Marquee theme's 1.4cqw. */
  top: r2(1080 * 0.11 + 1.4 * CQW),
  /** O-01: the card is as wide as its words, at most 74% of the canvas. */
  maxWidth: r2(1920 * 0.74),
  padY: r2(2.2 * CQW),
  padX: r2(4.6 * CQW),
  border: r2(0.2 * CQW),
  radius: r2(1.2 * CQW),
  bulbInset: r2(1.7 * CQW),
  bulbWidth: r2(0.85 * CQW),
  bulbRadius: r2(2 * CQW),
  labelSize: r2(1.75 * CQW),
  iconSize: r2(2.2 * CQW),
  iconGap: r2(0.8 * CQW),
  /** S-A10's Name layer: 72. */
  nameSize: 72,
  messageSize: r2(1.9 * CQW),
  messageGap: r2(0.5 * CQW),
  /** O-02: long messages wrap to three lines and are then trimmed. */
  messageLines: 3,
  /** The mock-ups' body line height. */
  lineHeight: 1.45,
  nameLineHeight: 1.15,
} as const;

const L = MARQUEE_LOOK;

const CARD: CardLook = {
  font: L.font,
  top: L.top,
  padX: L.padX,
  padY: L.padY,
  border: L.border,
  label: {
    size: L.labelSize,
    weight: 700,
    lineHeight: L.lineHeight,
    letterSpacing: 0.3,
    colour: L.cyan,
    upper: true,
    iconSize: L.iconSize,
    iconGap: L.iconGap,
  },
  // S-A10's stage: Bungee, spaced .04em.
  name: { font: L.nameFont, size: L.nameSize, weight: 400, lineHeight: L.nameLineHeight, letterSpacing: 0.04, upper: true },
  message: { size: L.messageSize, weight: 400, lineHeight: L.lineHeight, opacity: 0.92, gap: L.messageGap, lines: L.messageLines },
  groupName: "Marquee card",
  startWidth: 680,
  decorations: (c) => {
    const s = (v: number) => r2(v * c.k);
    const outside = -(s(L.bulbInset) - s(L.border));
    return [
      {
        type: "shape",
        id: "bulbs",
        name: "Marquee frame",
        shape: "rect",
        // O-01's bulbs: 1.7cqw outside the card's padding box.
        ...c.attached(outside),
        stroke: { colour: L.bulb, width: s(L.bulbWidth), dash: "dotted" },
        radius: s(L.bulbRadius),
        glow: { colour: L.bulbGlow, blur: s(0.5 * CQW) },
        tracks: { opacity: bulbBlink(c.durationMs) },
      },
      {
        type: "shape",
        id: "card-face",
        name: "Card",
        shape: "rect",
        ...c.attached(0),
        fill: {
          kind: "linear",
          angle: 180,
          stops: [
            { colour: "#200c22f0", at: 0 },
            { colour: "#100713f0", at: 1 },
          ],
        },
        stroke: { colour: L.pink, width: s(L.border), dash: "solid" },
        radius: s(L.radius),
        glow: { colour: "#ff5fa873", blur: s(2.4 * CQW) },
      },
    ];
  },
  entrances: {
    label: [{ kind: "entrance", preset: "fade", at: 450, durationMs: 300 }],
    name: [{ kind: "entrance", preset: "pop", at: 300, durationMs: 400 }],
    message: [{ kind: "entrance", preset: "fade", at: 600, durationMs: 300 }],
  },
};

const SPARK_COLOURS = [L.bulb, L.cyan, L.pink, "#ffffff"];
const GOLD_COLOURS = [L.bulb, L.bulbGlow, "#ffd27a", "#ffffff"];
const PARTY_COLOURS = [L.pink, L.cyan, L.bulb, L.bulbGlow, "#ffffff"];

const sparks = (endMs: number, seed: number) => ({ preset: "sparks" as const, colours: SPARK_COLOURS, count: 24, endMs, fullScreen: false, seed });

const ALERTS: readonly AlertSpec[] = [
  { event: "follow", icon: "heart", particles: sparks(2500, 11), samples: { user: "mossy_owl" } },
  { event: "subscriber", icon: "star", particles: sparks(2500, 12), samples: { user: "Rookwood", tier: "Tier 1" } },
  { event: "resub", icon: "repeat", particles: sparks(2500, 13), samples: { user: "Rookwood", months: "7", message: "seven months of cosy builds" } },
  {
    event: "gift",
    icon: "gift",
    particles: { preset: "streamers", colours: PARTY_COLOURS, count: 120, endMs: 3400, fullScreen: true, seed: 14 },
    samples: { user: "alexplays", count: "5" },
  },
  { event: "cheer", icon: "zap", particles: sparks(2500, 15), samples: { user: "tin_can_tom", bits: "500", message: "for the creeper fund" } },
  {
    event: "raid",
    icon: "send",
    particles: { preset: "fireworks", colours: PARTY_COLOURS, count: 300, endMs: 2600, fullScreen: true, seed: 16 },
    samples: { user: "BlockByBlockBea", viewers: "42" },
  },
  {
    event: "donation",
    icon: "dollar",
    particles: { preset: "sparks", colours: GOLD_COLOURS, count: 30, endMs: 7440, fullScreen: false, seed: 17 },
    samples: { user: "DeeDeeBricks", amount: "£5.00", message: "for the nether fund" },
  },
  { event: "reward", icon: "award", particles: sparks(2500, 18), samples: { user: "mossy_owl", reward: "Hydrate", input: "time for a drink" } },
  {
    event: "hype-train",
    icon: "sparkle",
    labelHideWhenBlank: true,
    particles: { preset: "finale", colours: PARTY_COLOURS, count: 300, endMs: 3400, fullScreen: true, seed: 19 },
    // O-20: the start alert; the end one says "Hype Train ended", the level, and who to thank.
    samples: { train: "Hype Train", train_big: "All aboard!", train_note: "Cheer or sub to fill the bar", level: "3", top: "Kim and Lee" },
  },
];

export const MARQUEE_THEME: SetTheme = {
  id: "marquee",
  look: CARD,
  burst: ["#ffe6b066", "#ff5fa833", "#ff5fa800"],
  colours: { sparks: SPARK_COLOURS, party: PARTY_COLOURS },
  alerts: ALERTS,
  ticket: {
    fill: {
      kind: "linear",
      angle: 180,
      stops: [
        { colour: L.bulb, at: 0 },
        { colour: L.bulbGlow, at: 1 },
      ],
    },
    stroke: { colour: L.pink, width: 3, dash: "solid" },
    perforation: "#7a2f4f",
    glow: { colour: "#ffb34799", blur: 12 },
  },
};

/** O-09 Marquee: white numbers in the name's Bungee over cyan wide-spaced capitals. */
const CATCH_UP: CatchUpLook = {
  number: { font: L.nameFont, size: r2(4 * CQW), weight: 400, lineHeight: 1.1, colour: "#ffffff" },
  kind: { size: r2(1.35 * CQW), weight: 700, lineHeight: 1.45, letterSpacing: 0.14, colour: L.cyan, upper: true },
  icon: "history",
  particles: { colours: SPARK_COLOURS, count: 24, seed: 20 },
};

/** The S-09 alerts, in the mock-up's order, with the event each one is for. */
export const MARQUEE_EVENTS = ALERTS.map((a) => {
  const entry = entryFor(`marquee-${a.event}`);
  return { id: entry.id, name: entry.name, durationMs: entry.durationMs };
});

/** The Marquee set's own nine documents, checked against the schema (made on first use, then kept). */
let built: readonly AnimationDocument[] | null = null;
export function marqueeAnimations(): readonly AnimationDocument[] {
  built ??= ALERTS.map((spec) => alertDocument(MARQUEE_THEME, spec));
  return built;
}

/** The Marquee catch-up (O-09), the set's tenth own animation. */
export function marqueeCatchUp(): AnimationDocument {
  return catchUpDocument(MARQUEE_THEME, CATCH_UP);
}

/** The Marquee set's variations (S-11). */
export function marqueeVariations(): AnimationDocument[] {
  // Then the Milestone (decision record 38), and the Big win (decision record 60), last of the set.
  return [
    ...ALERT_SET_VARIANTS.map((v, i) => variantDocument(MARQUEE_THEME, v.key, 31 + i)),
    milestoneDocument(MARQUEE_THEME, 39),
    bigWinDocument(MARQUEE_THEME, 38),
  ];
}
