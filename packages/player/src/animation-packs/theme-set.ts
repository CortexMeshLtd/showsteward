/**
 * The alert set of a theme that has nothing of its own here: one of each animation the four older sets have, from the theme's
 * facts (protocol OverlayThemeInfo.alertSet). Its colours are those of the particles and tickets. The card on stream is the
 * theme's HTML (../animation/theme-card.ts); the plain one here is where it goes, and what somebody who copies the animation
 * to "Mine" starts from.
 */
import { ALERT_SET_VARIANTS, overlayTheme, type AnimationDocument, type Colour, type OverlayThemeId } from "@showsteward/protocol";
import { alertDocument, bigWinDocument, milestoneDocument, variantDocument, type AlertSpec, type SetTheme } from "./alert-set.js";
import type { CardLook } from "./card.js";
import { catchUpDocument } from "./catch-up.js";
import { CQW, NUNITO, r2 } from "./kit.js";

export interface SetDocuments {
  readonly own: readonly AnimationDocument[];
  readonly variations: readonly AnimationDocument[];
}

const LABEL = { size: r2(1.75 * CQW), weight: 700, lineHeight: 1.45 };

export function themeSet(id: OverlayThemeId): SetDocuments {
  const { accent, "accent-2": second, text, card } = overlayTheme(id).alertSet.colours;
  const sparks: Colour[] = [accent, second, text];
  const party: Colour[] = [accent, second, text, "#ffffff"];
  const clear = accent.slice(0, 7);

  const look: CardLook = {
    font: NUNITO,
    top: r2(1080 * 0.11),
    padX: r2(4.6 * CQW),
    padY: r2(2.2 * CQW),
    border: 4,
    label: { ...LABEL, colour: accent, iconSize: r2(2.2 * CQW), iconGap: r2(0.8 * CQW) },
    name: { size: r2(4.4 * CQW), weight: 800, lineHeight: 1.15, colour: text },
    message: { size: r2(1.9 * CQW), weight: 400, lineHeight: 1.45, colour: text, opacity: 0.92, gap: r2(0.5 * CQW), lines: 3 },
    groupName: "Card",
    startWidth: 660,
    decorations: (c) => [
      {
        type: "shape",
        id: "card-face",
        name: "Card",
        shape: "rect",
        ...c.attached(0),
        fill: { kind: "solid", colour: card },
        stroke: { colour: accent, width: r2(4 * c.k), dash: "solid" },
        radius: r2(16 * c.k),
      },
    ],
    entrances: {
      label: [{ kind: "entrance", preset: "fade", at: 450, durationMs: 300 }],
      name: [{ kind: "entrance", preset: "pop", at: 300, durationMs: 400 }],
      message: [{ kind: "entrance", preset: "fade", at: 600, durationMs: 300 }],
    },
  };

  const quiet = (seed: number, endMs = 2500) => ({ preset: "sparks" as const, colours: sparks, count: 22, endMs, fullScreen: false, seed });
  const loud = (preset: "streamers" | "fireworks" | "finale", count: number, seed: number) => ({
    preset,
    colours: party,
    count,
    endMs: 3000,
    fullScreen: true,
    seed,
  });
  const alerts: readonly AlertSpec[] = [
    { event: "follow", icon: "heart", particles: quiet(71), samples: { user: "mossy_owl" } },
    { event: "subscriber", icon: "star", particles: quiet(72), samples: { user: "Rookwood", tier: "Tier 1" } },
    { event: "resub", icon: "repeat", particles: quiet(73), samples: { user: "Rookwood", months: "7", message: "seven months of cosy builds" } },
    { event: "gift", icon: "gift", particles: loud("streamers", 120, 74), samples: { user: "alexplays", count: "5" } },
    { event: "cheer", icon: "zap", particles: quiet(75), samples: { user: "tin_can_tom", bits: "500", message: "for the creeper fund" } },
    { event: "raid", icon: "send", particles: loud("fireworks", 260, 76), samples: { user: "BlockByBlockBea", viewers: "42" } },
    { event: "donation", icon: "dollar", particles: quiet(77, 7440), samples: { user: "DeeDeeBricks", amount: "£5.00", message: "for the nether fund" } },
    { event: "reward", icon: "award", particles: quiet(78), samples: { user: "mossy_owl", reward: "Hydrate", input: "time for a drink" } },
    {
      event: "hype-train",
      icon: "sparkle",
      labelHideWhenBlank: true,
      particles: loud("finale", 280, 79),
      samples: { train: "Hype Train", train_big: "All aboard!", train_note: "Cheer or sub to fill the bar", level: "3", top: "Kim and Lee" },
    },
  ];
  const theme: SetTheme = {
    id,
    look,
    burst: [`${clear}55`, `${clear}2a`, `${clear}00`],
    colours: { sparks, party },
    alerts,
    ticket: { fill: { kind: "solid", colour: accent }, stroke: null, perforation: "#00000066", glow: { colour: "#00000066", blur: 12 } },
  };
  const columns = {
    number: { font: NUNITO, size: r2(4 * CQW), weight: 800, lineHeight: 1.1, colour: text },
    kind: { ...LABEL, size: r2(1.35 * CQW), colour: accent },
    icon: "history" as const,
    particles: { colours: sparks, count: 22, seed: 80 },
  };
  return {
    own: [...alerts.map((spec) => alertDocument(theme, spec)), catchUpDocument(theme, columns)],
    variations: [...ALERT_SET_VARIANTS.map((v, i) => variantDocument(theme, v.key, 81 + i)), milestoneDocument(theme, 89), bigWinDocument(theme, 87)],
  };
}
