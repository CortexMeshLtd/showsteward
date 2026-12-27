/**
 * The Clean alert set (S-A01's "Soft Pop": "White text, soft shadow, works over any game").
 *
 * Mock-up O-01's Clean theme, in the built-in Nunito: no card at all. A wide-spaced capital line
 * in semi-bold white (85%)
 * with the event's icon, a thin white rule, then the name, big and light (5.2cqw, weight 300), and
 * the message under it; every line has a dark soft shadow so it reads over any picture. The rule is
 * as wide as the words above and below it, like O-01's border on the name: it is a band in a shape
 * attached to the words' group, drawn in from the middle as the name pops in. The message has its
 * own group under them, so a long message wraps under the name without widening the rule.
 *
 * Particles are quiet: small white sparkles, pale confetti for a gift, white fireworks for a raid.
 * Sizes are O-01's at 1920 x 1080 (1cqw = 19.2 px).
 */
import { ALERT_SET_VARIANTS, type AnimationDocument } from "@showsteward/protocol";
import { alertDocument, bigWinDocument, milestoneDocument, variantDocument, type AlertSpec, type SetTheme } from "./alert-set.js";
import type { CardLook } from "./card.js";
import { catchUpDocument, type CatchUpLook } from "./catch-up.js";
import { CQW, kf, NUNITO, r2 } from "./kit.js";

const SHADOW = { colour: "#000000e6", blur: r2(0.5 * CQW), offsetY: r2(0.2 * CQW) };
const PAD_X = r2(4.6 * CQW);
const PAD_Y = r2(2.2 * CQW);
const LABEL = { size: r2(1.75 * CQW), lineHeight: 1.45 };
const NAME = { size: r2(5.2 * CQW), lineHeight: 1.15 };
/** O-01: the rule (the name's 0.2cqw top border, drawn 3 px) sits 1cqw under the small line, and 0.5cqw above the name. */
const RULE = { gap: r2(1 * CQW), width: 3, below: r2(0.5 * CQW) };

const CARD: CardLook = {
  font: NUNITO,
  top: r2(1080 * 0.11),
  padX: PAD_X,
  padY: PAD_Y,
  border: 0,
  label: {
    ...LABEL,
    weight: 600,
    letterSpacing: 0.32,
    colour: "#ffffff",
    upper: true,
    opacity: 0.85,
    shadow: SHADOW,
    iconSize: r2(2.2 * CQW),
    iconGap: r2(0.8 * CQW),
  },
  name: { ...NAME, weight: 300, colour: "#ffffff", shadow: SHADOW, spaceAbove: r2(RULE.gap + RULE.width + RULE.below) },
  message: { size: r2(1.9 * CQW), weight: 400, lineHeight: 1.45, colour: "#ffffff", opacity: 0.92, shadow: SHADOW, gap: r2(0.5 * CQW), lines: 3 },
  messageApart: true,
  groupName: "Words",
  startWidth: 640,
  decorations: (c) => {
    // The group is exactly two lines tall here (the message is apart), so the rule's place in it is known.
    const k = c.k;
    const inset = r2(PAD_X * k);
    const height = PAD_Y * k * 2 + LABEL.size * k * LABEL.lineHeight + (RULE.gap + RULE.width + RULE.below) * k + NAME.size * k * NAME.lineHeight;
    const box = height - 2 * inset;
    const top = PAD_Y * k + LABEL.size * k * LABEL.lineHeight + RULE.gap * k - inset;
    const at = (y: number) => Math.round((y / box) * 1000) / 1000;
    const a = at(top);
    const b = at(top + Math.max(2, Math.round(RULE.width * k)));
    const grow = c.arriveAt + 250;
    return [
      {
        type: "shape",
        id: "rule",
        name: "Rule",
        shape: "rect",
        ...c.attached(inset),
        fill: {
          kind: "linear",
          angle: 180,
          stops: [
            { colour: "#ffffff00", at: a },
            { colour: "#ffffff", at: a },
            { colour: "#ffffff", at: b },
            { colour: "#ffffff00", at: b },
          ],
        },
        glow: { colour: "#00000099", blur: r2(0.4 * CQW * k) },
        tracks: { scale: [kf(grow, [0, 1]), kf(grow + 500, [1, 1], "ease-out")] },
      },
    ];
  },
  entrances: {
    label: [{ kind: "entrance", preset: "fade", at: 420, durationMs: 320 }],
    name: [{ kind: "entrance", preset: "pop", at: 300, durationMs: 450 }],
    message: [{ kind: "entrance", preset: "fade", at: 620, durationMs: 320 }],
  },
};

const WHITE = ["#ffffff", "#f4f4f4", "#e6ecf5"];
const PALE = ["#ffffff", "#eef2f8", "#dfe7f2", "#fff3da", "#f7e1e8"];
const GOLD = ["#fff3da", "#ffe3a8", "#ffffff", "#f5d58a"];

const sparks = (endMs: number, seed: number) => ({ preset: "sparks" as const, colours: WHITE, count: 16, endMs, fullScreen: false, seed });

const ALERTS: readonly AlertSpec[] = [
  { event: "follow", icon: "heart", particles: sparks(2500, 41), samples: { user: "mossy_owl" } },
  { event: "subscriber", icon: "star", particles: sparks(2500, 42), samples: { user: "Rookwood", tier: "Tier 1" } },
  { event: "resub", icon: "repeat", particles: sparks(2500, 43), samples: { user: "Rookwood", months: "7", message: "seven months of cosy builds" } },
  {
    event: "gift",
    icon: "gift",
    particles: { preset: "confetti", colours: PALE, count: 120, endMs: 3000, fullScreen: true, seed: 44, from: "corners" },
    samples: { user: "alexplays", count: "5" },
  },
  { event: "cheer", icon: "zap", particles: sparks(2500, 45), samples: { user: "tin_can_tom", bits: "500", message: "for the creeper fund" } },
  {
    event: "raid",
    icon: "send",
    particles: { preset: "fireworks", colours: WHITE, count: 220, endMs: 2600, fullScreen: true, seed: 46 },
    samples: { user: "BlockByBlockBea", viewers: "42" },
  },
  {
    event: "donation",
    icon: "dollar",
    particles: { preset: "sparks", colours: GOLD, count: 22, endMs: 7440, fullScreen: false, seed: 47 },
    samples: { user: "DeeDeeBricks", amount: "£5.00", message: "for the nether fund" },
  },
  { event: "reward", icon: "award", particles: sparks(2500, 48), samples: { user: "mossy_owl", reward: "Hydrate", input: "time for a drink" } },
  {
    event: "hype-train",
    icon: "sparkle",
    labelHideWhenBlank: true,
    particles: { preset: "finale", colours: PALE, count: 260, endMs: 3400, fullScreen: true, seed: 49 },
    // O-20: the start alert; the end one says "Hype Train ended", the level, and who to thank.
    samples: { train: "Hype Train", train_big: "All aboard!", train_note: "Cheer or sub to fill the bar", level: "3", top: "Kim and Lee" },
  },
];

/** O-09 Clean: light white numbers over white capitals, every line shadowed; no rule. */
const CATCH_UP: CatchUpLook = {
  number: { font: NUNITO, size: r2(4 * CQW), weight: 300, lineHeight: 1.1, colour: "#ffffff", shadow: SHADOW },
  kind: { size: r2(1.35 * CQW), weight: 700, lineHeight: 1.45, letterSpacing: 0.14, colour: "#ffffff", upper: true, shadow: SHADOW },
  icon: "history",
  bare: true,
  particles: { colours: WHITE, count: 16, seed: 50 },
};

export const CLEAN_THEME: SetTheme = {
  id: "clean",
  look: CARD,
  burst: null,
  colours: { sparks: WHITE, party: PALE },
  alerts: ALERTS,
  ticket: { fill: { kind: "solid", colour: "#ffffffee" }, stroke: null, perforation: "#00000059", glow: { colour: "#00000066", blur: 12 } },
};

/** The Clean set's own ten documents (the nine alerts and the catch-up), then its variations. */
export function cleanAnimations(): { own: AnimationDocument[]; variations: AnimationDocument[] } {
  return {
    own: [...ALERTS.map((spec) => alertDocument(CLEAN_THEME, spec)), catchUpDocument(CLEAN_THEME, CATCH_UP)],
    variations: [
      ...ALERT_SET_VARIANTS.map((v, i) => variantDocument(CLEAN_THEME, v.key, 51 + i)),
      milestoneDocument(CLEAN_THEME, 59),
      bigWinDocument(CLEAN_THEME, 57),
    ],
  };
}
