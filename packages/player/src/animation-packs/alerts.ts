/**
 * The animation of every alert in every theme (O-01: "Each theme brings its own matching alert set"; S-09, S-11). An alert is
 * its theme's HTML (../themes), with the particles, the tickets and the light behind its card as tags after it. What differs
 * from one alert to the next is here as numbers: where the card is, and which effects run, when and in which colours.
 *
 * The words, names, lengths and sounds are the protocol's catalogue (BUILT_IN_ANIMATIONS), which the Core reads too. The Core
 * plays the sound.
 */
import {
  ALERT_SET_VARIANTS,
  BIG_WIN_VARIANT,
  CATCH_UP_SAMPLE,
  catchUpVariables,
  MILESTONE_VARIANT,
  overlayTheme,
  readTagColours,
  writeEffect,
  type AlertSetVariant,
  type AnimationDocument,
  type EffectKind,
  type EffectTag,
  type OverlayThemeId,
  type TagBox,
} from "@showsteward/protocol";
import { themeHtml } from "../themes/index.js";
import { builtInDocument, entryFor, type BaseAnimation } from "./base.js";

type Card = NonNullable<BaseAnimation["card"]>;
/** One of the alerts a set has of its own, in S-09's order, and the pieces that run behind its card. */
const ALERTS = ["follow", "subscriber", "resub", "gift", "cheer", "raid", "donation", "reward", "hype-train"] as const;
type Alert = (typeof ALERTS)[number];

interface Pieces {
  readonly kind: EffectKind;
  /** Colours as a tag has them. */
  readonly colours: string;
  readonly count: number;
  /** When the last of them is over, ms. */
  readonly until: number;
  /** Over the whole screen, and not only round the card. */
  readonly everywhere?: boolean;
  readonly from?: EffectTag["from"];
}

interface Effects {
  /** Where the middle of a card with two lines is, and of the Catch-up's, from the top. */
  readonly middle: readonly [alert: number, catchUp: number];
  /** The card's top, and how far its border goes into its padding. */
  readonly top?: number;
  readonly border: number;
  /** A soft light behind the card, from its middle out. */
  readonly light: string | null;
  /** What nearly every alert has. */
  readonly sparks: Pieces;
  readonly own: Partial<Record<Alert, Pieces>>;
  readonly party: string;
  /** A ticket's top, bottom, edge, the line it is torn along, and its glow. */
  readonly tickets: string;
  /** Where the random choices start: the alerts, the Catch-up, the variations, the Milestone and the Big win. */
  readonly seeds: readonly [alerts: number, catchUp: number, variations: number, milestone: number, bigWin: number];
  /** Up and down while it is there. */
  readonly bob?: { readonly distance: number; readonly eachWayMs: number };
  /** What its Milestone has that its other alerts don't. */
  readonly milestone?: Partial<Pieces>;
}

const NO_EDGE = "#00000000";

const MARQUEE_PARTY = "#ff5fa8 #6fd8ee #ffe6b0 #ffb347 #ffffff";
const MARQUEE_SPARKS = "#ffe6b0 #6fd8ee #ff5fa8 #ffffff";
const CLEAN_WHITE = "#ffffff #f4f4f4 #e6ecf5";
const CLEAN_PALE = "#ffffff #eef2f8 #dfe7f2 #fff3da #f7e1e8";
const NEON_SPARKS = "#39f3ff #ff4fd8 #f6ff5c #ffffff";
const NEON_PARTY = "#39f3ff #ff4fd8 #f6ff5c #7b5cff #ffffff";
const COSY_SPARKS = "#f6c1d3 #bfe3cf #ffe2b8 #fff4ea";
const COSY_PARTY = "#f6c1d3 #bfe3cf #ffe2b8 #d9779a #7fb69a #fff4ea";

/** The four older themes each have effects of their own; any other has these, in its own colours. */
const EFFECTS: Partial<Record<OverlayThemeId, Effects>> = {
  marquee: {
    middle: [257.76, 287.76],
    top: 145.68,
    border: 3.84,
    light: "#ffe6b066 #ff5fa833 #ff5fa800",
    sparks: { kind: "sparks", colours: MARQUEE_SPARKS, count: 24, until: 2500 },
    own: {
      gift: { kind: "streamers", colours: MARQUEE_PARTY, count: 120, until: 3400, everywhere: true },
      raid: { kind: "fireworks", colours: MARQUEE_PARTY, count: 300, until: 2600, everywhere: true },
      donation: { kind: "sparks", colours: "#ffe6b0 #ffb347 #ffd27a #ffffff", count: 30, until: 7440 },
      "hype-train": { kind: "finale", colours: MARQUEE_PARTY, count: 300, until: 3400, everywhere: true },
    },
    party: MARQUEE_PARTY,
    tickets: "#ffe6b0 #ffb347 #ff5fa8 #7a2f4f #ffb34799",
    seeds: [11, 20, 31, 39, 38],
  },
  clean: {
    middle: [258.94, 257.04],
    border: 0,
    light: null,
    sparks: { kind: "sparks", colours: CLEAN_WHITE, count: 16, until: 2500 },
    own: {
      gift: { kind: "confetti", colours: CLEAN_PALE, count: 120, until: 3000, everywhere: true, from: "corners" },
      raid: { kind: "fireworks", colours: CLEAN_WHITE, count: 220, until: 2600, everywhere: true },
      donation: { kind: "sparks", colours: "#fff3da #ffe3a8 #ffffff #f5d58a", count: 22, until: 7440 },
      "hype-train": { kind: "finale", colours: CLEAN_PALE, count: 260, until: 3400, everywhere: true },
    },
    party: CLEAN_PALE,
    tickets: `#ffffffee #ffffffee ${NO_EDGE} #00000059 #00000066`,
    seeds: [41, 50, 51, 59, 57],
    milestone: { count: 24 },
  },
  neon: {
    middle: [240.3, 262.8],
    border: 5.76,
    light: "#39f3ff47 #ff4fd82e #ff4fd800",
    sparks: { kind: "sparks", colours: NEON_SPARKS, count: 26, until: 2500 },
    own: {
      gift: { kind: "streamers", colours: NEON_PARTY, count: 120, until: 3400, everywhere: true },
      raid: { kind: "fireworks", colours: NEON_PARTY, count: 300, until: 2600, everywhere: true },
      donation: { kind: "sparks", colours: "#f6ff5c #ffe14f #39f3ff #ffffff", count: 30, until: 7440 },
      "hype-train": { kind: "finale", colours: NEON_PARTY, count: 300, until: 3400, everywhere: true },
    },
    party: NEON_PARTY,
    tickets: "#060418d9 #060418d9 #39f3ff #ff4fd8 #39f3ff",
    seeds: [61, 70, 71, 79, 77],
    milestone: { count: 24 },
  },
  cosy: {
    middle: [238.04, 264.04],
    border: 0,
    light: "#ffe2b866 #f6c1d333 #f6c1d300",
    sparks: { kind: "sparks", colours: COSY_SPARKS, count: 20, until: 2600 },
    own: {
      gift: { kind: "confetti", colours: COSY_PARTY, count: 130, until: 3000, everywhere: true, from: "corners" },
      raid: { kind: "fireworks", colours: COSY_PARTY, count: 240, until: 2600, everywhere: true },
      donation: { kind: "sparks", colours: "#ffe2b8 #f3c98b #fff4ea #f6c1d3", count: 24, until: 7440 },
      "hype-train": { kind: "finale", colours: COSY_PARTY, count: 260, until: 3400, everywhere: true },
    },
    party: COSY_PARTY,
    tickets: `#fff4ea #fff4ea ${NO_EDGE} #ecc3a8 #32190f59`,
    seeds: [81, 90, 91, 99, 97],
    bob: { distance: 13.44, eachWayMs: 4000 },
    milestone: { count: 24, until: 2500 },
  },
};

function effectsOf(theme: OverlayThemeId): Effects {
  const own = EFFECTS[theme];
  if (own) return own;
  const { accent, "accent-2": second, text } = overlayTheme(theme).alertSet.colours;
  const clear = accent.slice(0, 7);
  const sparks: Pieces = { kind: "sparks", colours: `${accent} ${second} ${text}`, count: 22, until: 2500 };
  const party = `${accent} ${second} ${text} #ffffff`;
  const loud = (kind: EffectKind, count: number): Pieces => ({ kind, colours: party, count, until: 3000, everywhere: true });
  return {
    middle: [238.54, 261.04],
    border: 4,
    light: `${clear}55 ${clear}2a ${clear}00`,
    sparks,
    own: { gift: loud("streamers", 120), raid: loud("fireworks", 260), donation: { ...sparks, until: 7440 }, "hype-train": loud("finale", 280) },
    party,
    tickets: `${accent} ${accent} ${NO_EDGE} #00000066 #00000066`,
    seeds: [71, 80, 81, 89, 87],
    milestone: { count: 24 },
  };
}

const SAMPLES: Readonly<Record<Alert, Record<string, string>>> = {
  follow: { user: "mossy_owl" },
  subscriber: { user: "Rookwood", tier: "Tier 1" },
  resub: { user: "Rookwood", months: "7", message: "seven months of cosy builds" },
  gift: { user: "alexplays", count: "5" },
  cheer: { user: "tin_can_tom", bits: "500", message: "for the creeper fund" },
  raid: { user: "BlockByBlockBea", viewers: "42" },
  donation: { user: "DeeDeeBricks", amount: "£5.00", message: "for the nether fund" },
  reward: { user: "mossy_owl", reward: "Hydrate", input: "time for a drink" },
  // O-20: the start alert; the end one says "Hype Train ended", the level, and who to thank.
  "hype-train": { train: "Hype Train", train_big: "All aboard!", train_note: "Cheer or sub to fill the bar", level: "3", top: "Kim and Lee" },
};
const VARIANT_SAMPLES: Readonly<Record<AlertSetVariant, Record<string, string>>> = {
  "big-cheer": { user: "tin_can_tom", bits: "10000", message: "for the creeper fund" },
  "cheer-confetti": { user: "tin_can_tom", bits: "1000", message: "for the creeper fund" },
  "small-cheer": { user: "tin_can_tom", bits: "50", message: "" },
  "gift-storm": { user: "alexplays", count: "50" },
  "gift-tickets": { user: "alexplays", count: "10" },
};

interface Placed {
  readonly card: Card;
  /** How long it takes to come in, once it is there, and to go. */
  readonly inMs: number;
  readonly outMs: number;
}
/** O-01's way in and out: it drops a little as it comes, and rises as it goes. */
const placed = (
  card: Pick<Card, "x" | "y" | "anchor" | "room" | "bob"> & { readonly scale: number; readonly fromMs?: number },
  inMs: number,
  outMs: number,
): Placed => ({
  card: { ...card, comes: { y: -30.72 * card.scale, scale: 0.94 }, goes: { y: -19.2 * card.scale, scale: 0.98 } },
  inMs,
  outMs,
});
/** At the top, in the middle. */
const ordinary = ({ top = 118.8, bob = null as Card["bob"] }: { readonly top?: number | undefined; readonly bob?: Card["bob"] }, room = 1420.8): Placed =>
  placed({ x: 960, y: top, anchor: [0.5, 0], scale: 1, room, bob }, 480, 560);
const big = ({ bob }: Effects): Placed =>
  placed(
    { x: 960, y: 500, anchor: [0.5, 0.5], scale: 1.45, room: 1112.28, fromMs: 350, bob: bob ? { ...bob, distance: bob.distance * 1.45 } : null },
    600,
    700,
  );
/** In the top right corner. */
const small = ({ bob }: Effects): Placed =>
  placed({ x: 1862, y: 54, anchor: [1, 0], scale: 0.6, room: 1152, bob: bob ? { ...bob, distance: bob.distance * 0.6 } : null }, 360, 420);

const round = (value: number): number => Math.round(value * 100) / 100;
/** A box on the stage, by its middle. */
const around = (x: number, y: number, width: number, height: number): TagBox => ({ x: round(x - width / 2), y: round(y - height / 2), width, height });
const run = (kind: EffectKind, colours: string, seed: number, from: number, until: number, more: Partial<EffectTag> = {}): string =>
  writeEffect(kind, { colours: readTagColours(colours), seed, at: from, for: until - from, ...more });

function alertDocument(
  theme: OverlayThemeId,
  key: string,
  { card, inMs, outMs }: Placed,
  effects: readonly (string | null)[],
  samples: Record<string, string>,
): AnimationDocument {
  const entry = entryFor(`${theme}-${key}`);
  const { html, css } = themeHtml(theme, "alert");
  const { main, second } = entry.lines;
  const behind = effects.filter((e) => e !== null);
  return builtInDocument(entry, {
    // The last is in front, as anything is on a page.
    html: [html, ...behind].join("\n") + "\n",
    css,
    fills: "card",
    lines: { title: entry.title, main: main?.text ?? "", second: second?.text ?? "" },
    card,
    comesInMs: (card.fromMs ?? 0) + inMs,
    leavesAt: entry.durationMs - outMs,
    samples,
  });
}

/** The set's own, the Catch-up, the variations (S-11), the Milestone (decision record 38) and the Big win (60). */
export function alertDocuments(theme: OverlayThemeId): AnimationDocument[] {
  const set = effectsOf(theme);
  const [alertSeed, catchUpSeed, variationSeed, milestoneSeed, bigWinSeed] = set.seeds;
  const [middle, catchUpMiddle] = set.middle;
  const { party, light: lit } = set;
  const light = (box: TagBox, until: number, from = 200): string | null => lit && run("light", lit, 1, from, until, { box });
  const usual = light(around(960, middle, 1700, 760), 2400);
  const pieces = ({ kind, colours, count, until, everywhere = false, from = "top" }: Pieces, seed: number): string =>
    run(kind, colours, seed, 300, until, { count, from, ...(everywhere ? {} : { box: around(960, middle, 1760, 560) }) });

  const own = ALERTS.map((key, i) => alertDocument(theme, key, ordinary(set), [usual, pieces(set.own[key] ?? set.sparks, alertSeed + i)], SAMPLES[key]));

  const all = catchUpVariables(CATCH_UP_SAMPLE);
  const catchUp = alertDocument(
    theme,
    "catch-up",
    // As wide as five kinds need, whatever there is.
    ordinary(set, 1090 + 2 * (88.32 + set.border)),
    [
      light(around(960, catchUpMiddle, 1760, 820), 2600),
      run("sparks", set.sparks.colours, catchUpSeed, 300, 2800, { count: set.sparks.count, box: around(960, catchUpMiddle, 1760, 640) }),
    ],
    Object.fromEntries(entryFor(`${theme}-catch-up`).variables.map((name) => [name, all[name] ?? ""])),
  );

  const variation = (key: AlertSetVariant, seed: number): AnimationDocument => {
    const make = (place: Placed, ...effects: readonly (string | null)[]): AnimationDocument => alertDocument(theme, key, place, effects, VARIANT_SAMPLES[key]);
    switch (key) {
      case "big-cheer":
        return make(
          big(set),
          light(around(960, 500, 2300, 1250), 4200),
          run("confetti", party, seed + 1, 3600, 8600, { count: 170, fadeOut: 800 }),
          // Each volley of fireworks is over in about two seconds, so two overlap.
          run("fireworks", party, seed + 2, 2000, 4800, { count: 300 }),
          run("fireworks", party, seed, 300, 2800, { count: 300 }),
        );
      case "cheer-confetti":
        return make(ordinary(set), usual, run("confetti", party, seed, 300, 4300, { count: 180, from: "corners" }));
      case "small-cheer":
        return make(
          small(set),
          light(around(1532, 149, 820, 380), 1700, 120),
          run("sparks", set.sparks.colours, seed, 200, 2600, { count: 14, size: "small", box: around(1532, 149, 760, 300) }),
        );
      case "gift-storm":
        return make(
          big(set),
          light(around(960, 500, 2300, 1250), 4600),
          run("confetti", party, seed + 2, 6400, 9800, { count: 160, fadeOut: 800 }),
          run("fireworks", party, seed + 4, 5000, 7800, { count: 300 }),
          run("streamers", party, seed + 3, 3800, 6600, { count: 120 }),
          run("fireworks", party, seed + 1, 2000, 4800, { count: 300 }),
          run("streamers", party, seed, 300, 3300, { count: 120 }),
        );
      case "gift-tickets":
        return make(ordinary(set), usual, writeEffect("tickets", { colours: readTagColours(set.tickets), seed, at: 300 }));
    }
  };

  const milestone = alertDocument(theme, MILESTONE_VARIANT, ordinary(set), [usual, pieces({ ...set.sparks, ...set.milestone }, milestoneSeed)], {
    user: "quietlurker22",
    streak: "10",
    message: "never missed a build",
  });
  const bigWinEnd = entryFor(`${theme}-${BIG_WIN_VARIANT}`).durationMs;
  const bigWin = alertDocument(
    theme,
    BIG_WIN_VARIANT,
    big(set),
    [
      light(around(960, 500, 2100, 1100), 3200),
      run("sparks", set.sparks.colours, bigWinSeed + 1, 300, bigWinEnd - 300, { count: 26 }),
      // Gold in every theme.
      run("confetti", "#ffd166 #ffe6a3 #f5b942 #fff4d6 #e0a526", bigWinSeed, 200, bigWinEnd, { count: 220, fadeOut: 700 }),
    ],
    { user: "Kettle_Kat", won: "1,000", currency: "Coins" },
  );
  return [...own, catchUp, ...ALERT_SET_VARIANTS.map(({ key }, i) => variation(key, variationSeed + i)), milestone, bigWin];
}
