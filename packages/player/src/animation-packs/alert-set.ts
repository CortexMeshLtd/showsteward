/**
 * A themed alert set (roadmap 7.3; O-01: "Each theme brings its own matching alert set"): one
 * animation per S-09 alert, and the variations S-11 names (Big cheer, Cheer with confetti, Small
 * cheer, Gift storm, Gift with tickets), all on the set's card.
 *
 * The words (small line, big line, message line), names and lengths come from the protocol's
 * catalogue (BUILT_IN_ANIMATIONS), which the Core reads too. Every card has a message line, hidden
 * while it comes out blank, so an alert's second line (S-10) always has a place. A variation plays
 * the alert's own lines (S-11), so it has the same three lines as the alert it is for.
 *
 * The layer plan follows S-A05/S-A06's "Marquee · Follow": the name comes in at about 0.3 s, the
 * small line after it, particles run behind the card from 0.3 s inside their own time window, a
 * soft light burst sits behind everything for the first 2.4 s; markers "hit" and "name lands", and
 * "exit" where the card starts to go, so an alert can stay for a set time.
 */
import {
  BIG_WIN_VARIANT,
  MILESTONE_VARIANT,
  type AlertSetId,
  type AlertSetVariant,
  type AnimationDocument,
  type AnimationLayerInput,
  type Colour,
  type Paint,
  type ParticlePreset,
  type TextIcon,
} from "@showsteward/protocol";
import { buildCard, ordinary, type CardLook, type CardWords, type Placement } from "./card.js";
import { builtInDocument, entryFor, FULL_STAGE, kf, lightBurst, particles, r2 } from "./kit.js";

export interface AlertSpec {
  /** The catalogue key: "follow" makes "<set>-follow". */
  readonly event: string;
  readonly icon: TextIcon;
  readonly labelHideWhenBlank?: boolean;
  readonly particles: {
    preset: ParticlePreset;
    colours: readonly Colour[];
    count: number;
    endMs: number;
    fullScreen: boolean;
    seed: number;
    from?: "top" | "bottom" | "centre" | "corners";
  };
  readonly samples: Record<string, string>;
}

export interface TicketLook {
  readonly fill: Paint;
  readonly stroke: { colour: Colour; width: number; dash: "solid" | "dashed" | "dotted" } | null;
  readonly perforation: Colour;
  readonly glow: { colour: Colour; blur: number } | null;
}

export interface SetTheme {
  readonly id: AlertSetId;
  readonly look: CardLook;
  /** The light burst behind the card: centre, middle and edge colours; null for none. */
  readonly burst: readonly [Colour, Colour, Colour] | null;
  readonly colours: { readonly sparks: readonly Colour[]; readonly party: readonly Colour[] };
  /** The nine alerts, in S-09's order. */
  readonly alerts: readonly AlertSpec[];
  readonly ticket: TicketLook;
  /** A variation's icon when it differs from its alert's (Cosy's donation heart). */
  readonly icons?: Partial<Record<string, TextIcon>>;
}

function wordsFor(id: string, icon: TextIcon, labelHideWhenBlank = false): CardWords {
  const entry = entryFor(id);
  if (!entry.lines.main || !entry.lines.second) throw new Error(`The animation catalogue's "${id}" needs both lines.`);
  return { label: entry.lines.main.text, title: entry.title, message: entry.lines.second.text, icon, labelHideWhenBlank };
}

/** "hit" when the name starts to come in, "name lands" when it has. */
function nameMarkers(look: CardLook, arriveAt = 0, pace = 1) {
  const first = look.entrances.name[0];
  const at = arriveAt + Math.round((first?.at ?? 300) * pace);
  return [
    { name: "hit", t: at },
    { name: "name lands", t: at + Math.round((first?.durationMs ?? 400) * pace) },
  ];
}

/** One of the set's own nine alerts. */
export function alertDocument(theme: SetTheme, spec: AlertSpec): AnimationDocument {
  const entry = entryFor(`${theme.id}-${spec.event}`);
  const card = buildCard(theme.look, ordinary(theme.look), wordsFor(entry.id, spec.icon, spec.labelHideWhenBlank), entry.durationMs);
  const [cx, cy] = card.centre;
  const p = spec.particles;
  const layers: AnimationLayerInput[] = [
    ...card.layers,
    particles({
      preset: p.preset,
      colours: p.colours,
      count: p.count,
      start: 300,
      end: p.endMs,
      box: p.fullScreen ? FULL_STAGE : { x: cx, y: cy, width: 1760, height: 560 },
      seed: p.seed,
      ...(p.from ? { from: p.from } : {}),
    }),
  ];
  if (theme.burst) layers.push(lightBurst({ x: cx, y: cy, width: 1700, height: 760, colours: theme.burst, end: 2400 }));
  return builtInDocument(entry, { layers, samples: spec.samples, markers: nameMarkers(theme.look), exitAt: card.exitAt });
}

const BIG: Omit<Placement, "y"> = { k: 1.45, x: 960, anchor: [0.5, 0.5], maxWidth: r2(1920 * 0.84), arriveAt: 350, inMs: 600, outMs: 700 };

/** Tickets tumbling down the screen behind the card: each a ticket with its perforated stub. */
function tickets(theme: SetTheme, seed: number): AnimationLayerInput[] {
  const t = theme.ticket;
  const spots = [
    [210, 0, -18],
    [1700, 260, 22],
    [470, 620, 12],
    [1450, 900, -26],
    [120, 1250, 30],
    [1820, 1500, -14],
    [640, 1800, -32],
    [1260, 2100, 16],
  ] as const;
  return spots.map(([x, delay, turn], i) => {
    const start = 300 + delay;
    const fall = 2600 + ((i * 37 + seed) % 5) * 180;
    const end = start + fall;
    const drift = (i % 2 === 0 ? 1 : -1) * (60 + ((i * 53) % 70));
    const spin = turn * (6 + (i % 3) * 2);
    return {
      type: "group",
      id: `ticket-${i + 1}`,
      name: `Ticket ${i + 1}`,
      start,
      end,
      x,
      y: -90,
      width: 168,
      height: 78,
      rotation: turn,
      tracks: {
        position: [kf(start, [x, -90]), kf(end, [x + drift, 1170])],
        rotation: [kf(start, turn), kf(end, turn + spin)],
        opacity: [kf(start, 0), kf(start + 200, 1, "ease-out"), kf(end - 300, 1), kf(end, 0)],
      },
      children: [
        {
          type: "shape",
          id: `ticket-${i + 1}-stub`,
          name: "Perforation",
          shape: "line",
          x: 126,
          y: 39,
          width: 64,
          height: 6,
          rotation: 90,
          stroke: { colour: t.perforation, width: 3, dash: "dashed" },
        },
        {
          type: "shape",
          id: `ticket-${i + 1}-card`,
          name: "Ticket",
          shape: "rect",
          x: 84,
          y: 39,
          width: 168,
          height: 78,
          radius: 10,
          fill: t.fill,
          ...(t.stroke ? { stroke: t.stroke } : {}),
          ...(t.glow ? { glow: t.glow } : {}),
        },
      ],
    } satisfies AnimationLayerInput;
  });
}

const VARIANT_SAMPLES: Readonly<Record<AlertSetVariant, Record<string, string>>> = {
  "big-cheer": { user: "tin_can_tom", bits: "10000", message: "for the creeper fund" },
  "cheer-confetti": { user: "tin_can_tom", bits: "1000", message: "for the creeper fund" },
  "small-cheer": { user: "tin_can_tom", bits: "50", message: "" },
  "gift-storm": { user: "alexplays", count: "50" },
  "gift-tickets": { user: "alexplays", count: "10" },
};

/** A variation: the set's card, bigger, smaller or with more going on (S-11). */
export function variantDocument(theme: SetTheme, variant: AlertSetVariant, seed: number): AnimationDocument {
  const entry = entryFor(`${theme.id}-${variant}`);
  const D = entry.durationMs;
  const forAlert = entry.forAlert;
  const base = theme.alerts.find((a) => entryFor(`${theme.id}-${a.event}`).forAlert === forAlert);
  if (!base) throw new Error(`The ${theme.id} set has no alert for ${forAlert ?? "?"}.`);
  const words = wordsFor(entry.id, theme.icons?.[variant] ?? base.icon, base.labelHideWhenBlank);
  const { party, sparks } = theme.colours;
  const look = theme.look;
  const layers: AnimationLayerInput[] = [];
  let markers = nameMarkers(look);
  let exitAt: number;

  const big = (y = 500) => {
    const place: Placement = { ...BIG, y };
    const card = buildCard(look, place, words, D);
    layers.push(...card.layers);
    markers = nameMarkers(look, place.arriveAt);
    exitAt = card.exitAt;
    return card;
  };
  const normal = () => {
    const card = buildCard(look, ordinary(look), words, D);
    layers.push(...card.layers);
    exitAt = card.exitAt;
    return card;
  };
  const burst = (x: number, y: number, width: number, height: number, end: number, from = 200) => {
    if (theme.burst) layers.push(lightBurst({ x, y, width, height, colours: theme.burst, end, from }));
  };

  switch (variant) {
    case "big-cheer": {
      big();
      layers.push(
        // Each volley of fireworks is over in about two seconds, so two overlap, then confetti.
        particles({ id: "fireworks", preset: "fireworks", colours: party, count: 300, start: 300, end: 2800, box: FULL_STAGE, seed }),
        particles({
          id: "fireworks-2",
          name: "More fireworks",
          preset: "fireworks",
          colours: party,
          count: 300,
          start: 2000,
          end: 4800,
          box: FULL_STAGE,
          seed: seed + 2,
        }),
        particles({ id: "confetti", preset: "confetti", colours: party, count: 170, start: 3600, end: 8600, box: FULL_STAGE, seed: seed + 1, fadeOutMs: 800 }),
      );
      burst(960, 500, 2300, 1250, 4200);
      break;
    }
    case "cheer-confetti": {
      const card = normal();
      layers.push(particles({ id: "confetti", preset: "confetti", colours: party, count: 180, start: 300, end: 4300, box: FULL_STAGE, from: "corners", seed }));
      burst(card.centre[0], card.centre[1], 1700, 760, 2400);
      break;
    }
    case "small-cheer": {
      const place: Placement = { k: 0.6, x: 1920 - 58, y: 54, anchor: [1, 0], maxWidth: r2(1920 * 0.36), inMs: 360, outMs: 420, pace: 0.7 };
      const card = buildCard(look, place, words, D);
      layers.push(...card.layers);
      markers = nameMarkers(look, 0, 0.7);
      exitAt = card.exitAt;
      const box = { x: 1920 - 58 - 330, y: 54 + 95, width: 760, height: 300 };
      layers.push(particles({ preset: "sparks", colours: sparks, count: 14, start: 200, end: 2600, box, size: "small", seed }));
      burst(box.x, box.y, 820, 380, 1700, 120);
      break;
    }
    case "gift-storm": {
      big();
      layers.push(
        // Streamers and fireworks take turns (each volley is over in two to three seconds), then confetti.
        particles({ id: "streamers", preset: "streamers", colours: party, count: 120, start: 300, end: 3300, box: FULL_STAGE, seed }),
        particles({ id: "fireworks", preset: "fireworks", colours: party, count: 300, start: 2000, end: 4800, box: FULL_STAGE, seed: seed + 1 }),
        particles({
          id: "streamers-2",
          name: "More streamers",
          preset: "streamers",
          colours: party,
          count: 120,
          start: 3800,
          end: 6600,
          box: FULL_STAGE,
          seed: seed + 3,
        }),
        particles({
          id: "fireworks-2",
          name: "More fireworks",
          preset: "fireworks",
          colours: party,
          count: 300,
          start: 5000,
          end: 7800,
          box: FULL_STAGE,
          seed: seed + 4,
        }),
        particles({ id: "confetti", preset: "confetti", colours: party, count: 160, start: 6400, end: 9800, box: FULL_STAGE, seed: seed + 2, fadeOutMs: 800 }),
      );
      burst(960, 500, 2300, 1250, 4600);
      break;
    }
    case "gift-tickets": {
      const card = normal();
      layers.push(...tickets(theme, seed));
      burst(card.centre[0], card.centre[1], 1700, 760, 2400);
      break;
    }
  }
  return builtInDocument(entry, { layers, samples: VARIANT_SAMPLES[variant], markers, exitAt: exitAt! });
}

/**
 * The set's Milestone (decision record 38): its own card for a milestone a viewer shares, such as a
 * watch streak or a mod anniversary, with the set's sparks behind it.
 */
export function milestoneDocument(theme: SetTheme, seed: number): AnimationDocument {
  return alertDocument(theme, {
    event: MILESTONE_VARIANT,
    icon: "sparkle",
    particles: { preset: "sparks", colours: theme.colours.sparks, count: 24, endMs: 2500, fullScreen: false, seed },
    samples: { user: "quietlurker22", streak: "10", message: "never missed a build" },
  });
}

/** Gold for the Big win's coins, the same in every set (celebrations' Gold rain). */
const BIG_WIN_GOLD: readonly Colour[] = ["#ffd166", "#ffe6a3", "#f5b942", "#fff4d6", "#e0a526"];

/**
 * The set's Big win (decision record 60, S-09: "Each alert set gains one new animation, Big win, used by
 * both"): the set's card, big, in the middle, with gold falling over the whole screen and the set's
 * sparks, for a slots jackpot and a big heist.
 */
export function bigWinDocument(theme: SetTheme, seed: number): AnimationDocument {
  const entry = entryFor(`${theme.id}-${BIG_WIN_VARIANT}`);
  const D = entry.durationMs;
  const place: Placement = { ...BIG, y: 500 };
  const card = buildCard(theme.look, place, wordsFor(entry.id, "award"), D);
  const layers: AnimationLayerInput[] = [
    ...card.layers,
    particles({
      id: "gold",
      name: "Gold",
      preset: "confetti",
      colours: BIG_WIN_GOLD,
      count: 220,
      start: 200,
      end: D,
      box: FULL_STAGE,
      from: "top",
      seed,
      fadeOutMs: 700,
    }),
    particles({
      id: "sparks",
      name: "Sparks",
      preset: "sparks",
      colours: theme.colours.sparks,
      count: 26,
      start: 300,
      end: D - 300,
      box: FULL_STAGE,
      seed: seed + 1,
    }),
  ];
  if (theme.burst) layers.push(lightBurst({ x: 960, y: 500, width: 2100, height: 1100, colours: theme.burst, end: 3200, from: 200 }));
  return builtInDocument(entry, {
    layers,
    samples: { user: "Kettle_Kat", won: "1,000", currency: "Coins" },
    markers: nameMarkers(theme.look, place.arriveAt),
    exitAt: card.exitAt,
  });
}
