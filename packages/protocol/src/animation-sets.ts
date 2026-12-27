/**
 * The streamer's own alert sets (mock-ups S-A01 "Your sets", S-A15 New alert set, S-A16 an alert
 * set of your own), and renaming and deleting the streamer's own animations (S-A01's "..." menu).
 *
 * A set of the streamer's own is a record in the Core's library: an id, a name, a look (colours and
 * fonts), and the animation it plays for each alert, plus, when it was copied from a built-in set,
 * the variations S-11 offers (Big cheer, Gift storm, ...). Its animations are ordinary animations of
 * the streamer's own (Mine), edited in the editor as usual; the set only says which plays for what.
 * "Use whole set" works for it as for a built-in set (`alerts.useSet` with its id), and it is in
 * the Alerts screen's set menu next to Marquee, Clean, Neon and Cosy.
 *
 * Everything the screens do goes through the `animationSets.*` and `animations.rename` /
 * `animations.remove` methods, so a client without a window (an AI assistant through ShowSteward's
 * MCP server) can do the same:
 * - `animationSets.create` makes a set and one new animation per alert it covers, each started from
 *   a card in the set's look (built here, `alertSetStarterDocument`) or left blank;
 * - `animationSets.copyBuiltIn` copies every animation of a built-in set as one set of the
 *   streamer's own. Built-in documents are built by packages/player, so the caller sends them (as
 *   `animations.duplicate` does); `builtInAnimations()` from @showsteward/player makes them;
 * - `animationSets.update` renames it, changes its look, or changes which animation plays for an
 *   alert; `animationSets.remove` deletes it, and its animations too only when asked.
 *
 * Deleting an animation (`animations.remove`) first moves everything that plays it to something
 * that exists, so nothing points at a missing animation: an alert goes back to the animation
 * ShowSteward gave it (a variation to its alert's main animation); a command, reward, timed
 * message or rule of the streamer's own stops playing it, and keeps everything else it does (a chat
 * reply, say). A set that had it leaves that alert empty. The result says what changed.
 */
import { z } from "zod";
import {
  ALERT_SET_VARIANTS,
  ALERT_SETS,
  ALERT_TYPE_KEYS,
  ALERT_CARD_LAYERS,
  BIG_WIN_VARIANT,
  MILESTONE_VARIANT,
  setAnimationFor,
  type AlertSetVariant,
  type AlertTypeKey,
} from "./animation-catalogue.js";
import { ANIMATION_FORMAT, ANIMATION_VERSION, animationDocumentSchema, animationIdSchema, EXIT_MARKER, type AnimationDocument } from "./animation.js";
import { BUILT_IN_FONT_IDS, MARQUEE_THEME_COLOURS, type BuiltInFontId, type ThemeColourRole, type ThemeColours } from "./animation-look.js";
import { BUILT_IN_SOUNDS } from "./assets.js";
import { ruleKindSchema } from "./rules.js";

export const ANIMATION_SET_LIMITS = {
  /** Sets of the streamer's own. With the four built-in sets, the Alerts screen's menu lists at most 20. */
  maxOwnSets: 16,
  maxNameLength: 40,
} as const;

/**
 * What a set can hold an animation for: S-09's ten alerts (the catch-up last), then S-11's five
 * variations, then the Milestone animation decision 38's Watch streak and Mod anniversary play, and the
 * Big win decision 60's Slots jackpot and Big heist play.
 */
export type AlertSetSlot = AlertTypeKey | AlertSetVariant | typeof MILESTONE_VARIANT | typeof BIG_WIN_VARIANT;
export const ALERT_SET_SLOTS = [...ALERT_TYPE_KEYS, ...ALERT_SET_VARIANTS.map((v) => v.key), MILESTONE_VARIANT, BIG_WIN_VARIANT] as readonly [
  AlertSetSlot,
  ...AlertSetSlot[],
];

/** How each slot is named on S-A15 and S-A16 ("Gifted subs", "Big cheer"). */
export const ALERT_SET_SLOT_LABELS: Readonly<Record<AlertSetSlot, string>> = {
  follow: "Follow",
  subscription: "Subscription",
  resub: "Resub",
  gift: "Gifted subs",
  cheer: "Cheer",
  raid: "Raid",
  donation: "Donation",
  reward: "Channel reward",
  "hype-train": "Hype Train",
  "catch-up": "Catch-up",
  ...(Object.fromEntries(ALERT_SET_VARIANTS.map((v) => [v.key, v.name])) as Record<AlertSetVariant, string>),
  milestone: "Milestone",
  "big-win": "Big win",
};

const BUILT_IN_SET_IDS = ALERT_SETS.map((s) => s.id) as string[];

/** A set's id: a lower-case word, never a built-in set's ("marquee"). */
export const animationSetIdSchema = z
  .string("must be text")
  .regex(/^[a-z][a-z0-9-]{0,31}$/, "must be 1 to 32 lower-case letters, digits or hyphens, starting with a letter")
  .refine((id) => !BUILT_IN_SET_IDS.includes(id), "is the name of a built-in set");

/** Any set's id, built-in or the streamer's own (for `alerts.useSet`). */
export const anyAlertSetIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/, "must be a set's id");

const setName = z
  .string("must be text")
  .trim()
  .min(1, "cannot be empty")
  .max(ANIMATION_SET_LIMITS.maxNameLength, `must be at most ${ANIMATION_SET_LIMITS.maxNameLength} characters`);
const hex6 = z.string("must be a colour").regex(/^#[0-9a-fA-F]{6}$/, "must be a colour written as #rrggbb");

/**
 * A set's look (S-A15): its four colours, or null to follow the overlay's theme (the animations
 * then use theme colours, so they change with the theme), and the two built-in fonts it uses, one
 * for the big name and one for the other lines.
 */
export const animationSetLookSchema = z.strictObject({
  colours: z.strictObject({ accent: hex6, "accent-2": hex6, text: hex6, card: hex6 }).nullable(),
  headingFont: z.enum(BUILT_IN_FONT_IDS, `must be one of ${BUILT_IN_FONT_IDS.join(", ")}`),
  textFont: z.enum(BUILT_IN_FONT_IDS, `must be one of ${BUILT_IN_FONT_IDS.join(", ")}`),
});
export type AnimationSetLook = z.output<typeof animationSetLookSchema>;

/**
 * The colours S-A15 offers: following the overlay's theme, or one of the four themes' own. Each
 * theme's colours are those its built-in set uses (packages/player/src/animation-packs).
 */
export const SET_PALETTES: readonly { readonly id: string; readonly name: string; readonly colours: ThemeColours | null }[] = [
  { id: "theme", name: "Match my overlay theme", colours: null },
  { id: "marquee", name: "Marquee", colours: MARQUEE_THEME_COLOURS },
  { id: "clean", name: "Clean", colours: { accent: "#ffffff", "accent-2": "#e6ecf5", text: "#ffffff", card: "#1b2b3a" } },
  { id: "neon", name: "Neon", colours: { accent: "#39f3ff", "accent-2": "#f6ff5c", text: "#ffffff", card: "#080a1e" } },
  { id: "cosy", name: "Cosy", colours: { accent: "#d9779a", "accent-2": "#7fb69a", text: "#5a4636", card: "#fff4ea" } },
];

/** A new set's look: Marquee's colours, Bungee for the name and Nunito for the rest. */
export const DEFAULT_SET_LOOK: AnimationSetLook = { colours: { ...MARQUEE_THEME_COLOURS }, headingFont: "bungee", textFont: "nunito" };

/** The palette a look's colours are, or null for colours of its own. */
export function paletteOf(look: Pick<AnimationSetLook, "colours">): string | null {
  const c = look.colours;
  const found = SET_PALETTES.find((p) =>
    p.colours === null
      ? c === null
      : c !== null && (Object.keys(p.colours) as ThemeColourRole[]).every((r) => p.colours![r].toLowerCase() === c[r].toLowerCase()),
  );
  return found?.id ?? null;
}

/** Which animation plays for each slot; a slot left out has none. */
export const alertSetMembersSchema = z.partialRecord(z.enum(ALERT_SET_SLOTS), animationIdSchema);
export type AlertSetMembers = z.output<typeof alertSetMembersSchema>;

/** One set of the streamer's own. */
export const animationSetSchema = z.object({
  id: animationSetIdSchema,
  name: setName,
  look: animationSetLookSchema,
  members: alertSetMembersSchema,
  /** The built-in set it was copied from ("marquee"), or null. */
  basedOn: z.enum(BUILT_IN_SET_IDS as [string, ...string[]]).nullable(),
  /** ms since the Unix epoch. */
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});
export type AnimationSet = z.output<typeof animationSetSchema>;

export const animationSetsListSchema = z.object({
  /** Oldest first, the order they were made in. */
  sets: z.array(animationSetSchema).max(ANIMATION_SET_LIMITS.maxOwnSets),
  limits: z.object({ maxOwnSets: z.number().int() }),
});
export type AnimationSetsList = z.output<typeof animationSetsListSchema>;

export const animationSetTargetSchema = z.object({ id: animationSetIdSchema });

/** S-A15 "Start each animation from": a card in the set's look, or a blank stage. */
export const SET_STARTS = ["card", "blank"] as const;
export type SetStart = (typeof SET_STARTS)[number];

/**
 * `animationSets.create` (S-A15): a new set and one new animation of the streamer's own for each
 * of `alerts` (default: all nine), named "<set name> · Follow".
 */
export const animationSetCreateParamsSchema = z.object({
  name: setName,
  look: animationSetLookSchema.default(DEFAULT_SET_LOOK),
  start: z.enum(SET_STARTS).default("card"),
  /** S-A02's two stage sizes. */
  stage: z
    .union([z.object({ width: z.literal(1920), height: z.literal(1080) }), z.object({ width: z.literal(1080), height: z.literal(1920) })])
    .default({ width: 1920, height: 1080 }),
  alerts: z
    .array(z.enum(ALERT_TYPE_KEYS))
    .min(1, "choose at least one alert")
    .max(ALERT_TYPE_KEYS.length)
    .refine((a) => new Set(a).size === a.length, "names an alert twice")
    .default([...ALERT_TYPE_KEYS]),
});
export type AnimationSetCreateParams = z.input<typeof animationSetCreateParamsSchema>;

/**
 * `animationSets.update` (S-A16): a new name or look, or another animation for some slots (null
 * leaves a slot empty). The animations named must exist. A new look changes no animation: each
 * keeps the colours it has (change them in the editor).
 */
export const animationSetUpdateParamsSchema = z.object({
  id: animationSetIdSchema,
  name: setName.optional(),
  look: animationSetLookSchema.optional(),
  members: z.partialRecord(z.enum(ALERT_SET_SLOTS), animationIdSchema.nullable()).optional(),
});

/**
 * `animationSets.copyBuiltIn` (S-A01 "Copy to Mine"): every animation of a built-in set, copied
 * into Mine as one set of the streamer's own, "Marquee Lights (mine)". `sources` are the set's
 * documents as packages/player builds them (each built-in's id must be one of the set's).
 */
export const animationSetCopyParamsSchema = z.object({
  set: z.enum(BUILT_IN_SET_IDS as [string, ...string[]]),
  sources: z.array(z.unknown()).min(1).max(ALERT_SET_SLOTS.length),
});

/** `animationSets.remove`: the set goes; its animations go too only with `withAnimations` (each as `animations.remove` would). */
export const animationSetRemoveParamsSchema = z.object({ id: animationSetIdSchema, withAnimations: z.boolean().default(false) });

/** `animations.rename` (S-A01's "..." menu): one of the streamer's own animations gets a new name. */
export const animationRenameParamsSchema = z.object({
  id: animationIdSchema,
  name: z.string("must be text").trim().min(1, "cannot be empty").max(80, "must be at most 80 characters"),
});

/** One thing that played a deleted animation, and what it plays now: "Follow alert", now "Marquee · Follow". */
export const animationRemoveChangeSchema = z.object({
  kind: ruleKindSchema,
  name: z.string().max(120),
  /** The animation it plays now, by name, or null when it plays none. */
  now: z.string().max(80).nullable(),
});
export type AnimationRemoveChange = z.output<typeof animationRemoveChangeSchema>;

/** `animations.remove`: what was moved off it first, and the sets it was taken out of (by name). */
export const animationRemoveResultSchema = z.object({
  id: animationIdSchema,
  changed: z.array(animationRemoveChangeSchema).max(200),
  sets: z.array(z.string().max(ANIMATION_SET_LIMITS.maxNameLength)).max(ANIMATION_SET_LIMITS.maxOwnSets),
});
export type AnimationRemoveResult = z.output<typeof animationRemoveResultSchema>;

export const animationSetRemoveResultSchema = z.object({
  id: animationSetIdSchema,
  animations: z.array(animationRemoveResultSchema).max(ALERT_SET_SLOTS.length),
});
export type AnimationSetRemoveResult = z.output<typeof animationSetRemoveResultSchema>;

// ---- S-A15's "A card in this look" ----

/** Sample words for a card's preview, by variable. */
const SAMPLES: Readonly<Record<string, string>> = {
  user: "mossy_owl",
  tier: "Tier 1",
  months: "14",
  count: "5",
  bits: "500",
  viewers: "42",
  amount: "£5.00",
  message: "Love the stream!",
  reward: "Hydrate",
  input: "",
  level: "2",
  summary: "3 followers, 2 subs and 500 bits",
  names: "mossy_owl, Rookwood and tin_can_tom",
};

const VARIABLE = /\{([A-Za-z0-9_]+)/g;

export interface StarterOptions {
  readonly id: string;
  readonly name: string;
  readonly look: AnimationSetLook;
  readonly stage?: { readonly width: number; readonly height: number };
}

/**
 * S-A15: one alert's starting animation for a set of the streamer's own, in its look: a card near
 * the top of the screen with the alert's small line, the name and a message line (hidden while
 * blank), as the built-in sets have, with the same layer ids, so an alert's main and second lines
 * (S-10) find their places. It pops in, holds, and fades from its "exit" marker, so an alert can
 * play it for a set time. Its sound is the one S-09 pairs with the alert. Only the built-in fonts
 * are used, at weights their files have. `start: "blank"` gives an empty stage of the same length.
 */
export function alertSetStarterDocument(alert: AlertTypeKey, start: SetStart, options: StarterOptions): AnimationDocument {
  const words = setAnimationFor("marquee", alert);
  if (!words) throw new Error(`There are no words for the "${alert}" alert.`);
  const W = options.stage?.width ?? 1920;
  const H = options.stage?.height ?? 1080;
  const D = words.durationMs;
  const base = {
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: options.id,
    name: options.name,
    group: "mine",
    stage: { width: W, height: H },
    durationMs: D,
    reduceFlashing: true,
  };
  if (start === "blank") return animationDocumentSchema.parse({ ...base, markers: [], samples: {}, layers: [] });

  const s = Math.min(W, H) / 1080;
  const r = (v: number): number => Math.round(v * 100) / 100;
  const { look } = options;
  const c = (role: ThemeColourRole, alpha?: number) => {
    if (look.colours === null) return alpha === undefined ? { theme: role } : { theme: role, alpha };
    const hex = look.colours[role].toLowerCase();
    return alpha === undefined
      ? hex
      : `${hex}${Math.round(alpha * 255)
          .toString(16)
          .padStart(2, "0")}`;
  };
  const face = (id: BuiltInFontId) => ({ kind: "built-in", id });
  const heavy = (id: BuiltInFontId, nunito: number): number => (id === "bungee" ? 400 : nunito);
  const exitAt = D - 500;
  const cx = r(W / 2);
  const cardW = r(Math.min(W * 0.62, 1180 * s));
  const cardH = r(300 * s);
  const top = r(H * 0.09);
  const cy = r(top + cardH / 2);
  /** Hidden until `at`, in over `inMs` (fading and growing), out from the exit marker. */
  const shown = (at: number, inMs: number, k = 0.85) => {
    const wait = at > 0 ? [{ t: at, value: 0, easing: "hold" }] : [];
    return {
      opacity: [
        { t: 0, value: 0 },
        ...wait,
        { t: at + inMs, value: 1, easing: "ease-out" },
        { t: exitAt, value: 1 },
        { t: D, value: 0, easing: "ease-in-out" },
      ],
      scale: [{ t: 0, value: [k, k] }, ...(at > 0 ? [{ t: at, value: [k, k], easing: "hold" }] : []), { t: at + inMs, value: [1, 1], easing: "bounce" }],
    };
  };
  const text = (
    id: string,
    name: string,
    line: string,
    y: number,
    height: number,
    font: { face: unknown; size: number; weight: number; letterSpacing?: number },
    colour: unknown,
    extra: Record<string, unknown>,
    at: number,
  ) => ({
    type: "text",
    id,
    name,
    x: cx,
    y: r(y),
    width: r(cardW - 80 * s),
    height: r(height),
    text: line,
    font,
    colour,
    // A glow added later (S-A08) is in the set's accent, not the overlay theme's.
    glowStyle: { colour: c("accent"), size: r(24 * s) },
    tracks: shown(at, 400),
    ...extra,
  });
  const main = words.lines.main?.text ?? "";
  const second = words.lines.second?.text ?? "";
  // The catch-up has no name: its big line says what was held (O-09's columns are the built-in sets' own).
  const title = alert === "catch-up" ? "{summary}" : words.title;
  const layers: unknown[] = [
    text(
      ALERT_CARD_LAYERS.main,
      "Small line",
      main,
      top + 62 * s,
      56 * s,
      { face: face(look.textFont), size: r(34 * s), weight: heavy(look.textFont, 800), letterSpacing: 0.12 },
      c("accent-2"),
      { case: "upper" },
      150,
    ),
    text(
      ALERT_CARD_LAYERS.title,
      "Name",
      title,
      top + 150 * s,
      120 * s,
      { face: face(look.headingFont), size: r(96 * s), weight: heavy(look.headingFont, 800) },
      c("text"),
      {},
      250,
    ),
    text(
      ALERT_CARD_LAYERS.second,
      "Message",
      second,
      top + 238 * s,
      52 * s,
      { face: face(look.textFont), size: r(32 * s), weight: 400 },
      c("text", 0.9),
      { hideWhenBlank: true, overflow: "ellipsis" },
      400,
    ),
    {
      type: "shape",
      id: "card",
      name: "Card",
      shape: "rect",
      x: cx,
      y: cy,
      width: cardW,
      height: cardH,
      radius: r(28 * s),
      fill: { kind: "solid", colour: c("card", 0.94) },
      stroke: { colour: c("accent"), width: r(4 * s), dash: "solid" },
      glow: { colour: c("accent", 0.45), blur: r(28 * s) },
      glowStyle: { colour: c("accent"), size: r(24 * s) },
      tracks: shown(0, 400, 0.8),
    },
  ];
  const sound = BUILT_IN_SOUNDS.find((b) => b.id === words.sound);
  if (sound) layers.push({ type: "sound", id: "sound", name: sound.name, asset: sound.asset, volume: 0.8 });
  const used = new Set([...`${main} ${title} ${second}`.matchAll(VARIABLE)].map((m) => m[1]!));
  const samples = Object.fromEntries(Object.entries(SAMPLES).filter(([k]) => used.has(k)));
  return animationDocumentSchema.parse({
    ...base,
    markers: [
      { name: "hit", t: 250 },
      { name: "name lands", t: 650 },
      { name: EXIT_MARKER, t: exitAt },
    ],
    samples,
    layers,
  });
}
