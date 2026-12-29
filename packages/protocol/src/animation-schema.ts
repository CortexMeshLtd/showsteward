/**
 * What animation documents of every version are made of (animation.ts, animation-layers.ts): their limits, times, colours and
 * names, and the words for what is wrong with one.
 */
import { z } from "zod";
import { THEME_COLOUR_ROLES } from "./animation-look.js";
import { MOST_TAGS } from "./animation-tags.js";
import { LOOK_LIMITS } from "./widget-look-rules.js";

export const ANIMATION_FORMAT = "showsteward-animation";

export const ANIMATION_LIMITS = {
  minDurationMs: 100,
  maxDurationMs: 60_000,
  minStageSide: 16,
  maxStageSide: 3840,
  maxSamples: 32,
  maxNameLength: 80,
  maxTextLength: 500,
  maxVariableLength: 500,
  maxCoordinate: 20_000,
  /** Pieces of one effect on screen at once: OBS stays smooth with them. */
  maxParticles: 400,
  maxColours: 8,
  /** Effects, sounds and videos in one animation. */
  maxTags: MOST_TAGS,
  /** An animation's HTML and CSS together. */
  maxHtmlBytes: LOOK_LIMITS.animationBytes,
} as const;

export const ANIMATION_GROUPS = ["celebrations", "alert-sets", "command-reactions", "text-and-transitions", "mine"] as const;

/**
 * Where an animation sits on screen (S-A01's "Full screen" and "Corner" filters; S-11's "Full
 * screen · 9 seconds" and "Corner of the screen · 3 seconds"): over the whole picture, on part of
 * it (a card, a word in the middle, a bar), or tucked into a corner.
 */
export const ANIMATION_FOOTPRINTS = ["full-screen", "part", "corner"] as const;
export type AnimationFootprint = (typeof ANIMATION_FOOTPRINTS)[number];

const L = ANIMATION_LIMITS;

export const timeMs = z
  .number("must be a number of milliseconds")
  .int("must be a whole number of milliseconds")
  .min(0, "cannot be before the start (0 ms)")
  .max(L.maxDurationMs, `cannot be later than ${L.maxDurationMs / 1000} seconds`);

export const coordinate = z
  .number("must be a number")
  .min(-L.maxCoordinate, `must be at least -${L.maxCoordinate}`)
  .max(L.maxCoordinate, `must be at most ${L.maxCoordinate}`);
export const extent = z.number("must be a number").min(0, "cannot be negative").max(L.maxCoordinate, `must be at most ${L.maxCoordinate}`);

export const unit = z.number("must be a number").min(0, "must be from 0 to 1").max(1, "must be from 0 to 1");

/** "#rrggbb" or "#rrggbbaa". */
export const hexColourSchema = z.string("must be a colour").regex(/^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, "must be a colour written as #rrggbb or #rrggbbaa");

/** A theme colour role (animation-look.ts), with an optional opacity from 0 to 1. */
export const themeColourSchema = z.strictObject({
  theme: z.enum(THEME_COLOUR_ROLES, `must be one of ${THEME_COLOUR_ROLES.join(", ")}`),
  alpha: unit.optional(),
});

/** A colour: "#rrggbb", "#rrggbbaa", or a theme colour such as { theme: "accent" } (S-A05 "Match my theme"). */
export const colourSchema = z.union(
  [hexColourSchema, themeColourSchema],
  'must be a colour written as #rrggbb or #rrggbbaa, or a theme colour such as { theme: "accent" }',
);
export type Colour = z.output<typeof colourSchema>;

export const nameText = z.string("must be text").min(1, "cannot be empty").max(L.maxNameLength, `must be at most ${L.maxNameLength} characters`);

/** A document's id: lower-case letters, digits and hyphens. */
export const animationIdSchema = z
  .string("must be text")
  .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "must be 1 to 64 lower-case letters, digits or hyphens, starting with a letter or digit");

/** An asset in the content-addressed store or a built-in one: a file name with no folders. */
export const assetIdSchema = z
  .string("must be text")
  .regex(/^(?!.*\.\.)[a-z0-9][a-z0-9._-]{0,127}$/, "must be an asset name: lower-case letters, digits, '.', '-' or '_', with no folders");

/** A text variable's name, as written between braces: {user}. */
export const variableNameSchema = z.string().regex(/^[A-Za-z0-9_]{1,32}$/, "must be 1 to 32 letters, digits or '_'");

export const variables = z
  .record(variableNameSchema, z.string("must be text").max(L.maxVariableLength, `must be at most ${L.maxVariableLength} characters`))
  .refine((v) => Object.keys(v).length <= L.maxSamples, `can hold at most ${L.maxSamples} values`);

/** What every version says of itself, beside what it draws. */
export const documentBase = {
  format: z.literal(ANIMATION_FORMAT, `must be "${ANIMATION_FORMAT}"`),
  id: animationIdSchema,
  /** Shown in the library: "Marquee · Follow". */
  name: nameText,
  group: z.enum(ANIMATION_GROUPS, `must be one of ${ANIMATION_GROUPS.join(", ")}`).default("mine"),
  /** The themed alert set it belongs to, e.g. "marquee". */
  set: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,31}$/, "must be a lower-case word")
    .optional(),
  /** Where it sits on screen. Absent: not said, which the library counts as "part". */
  footprint: z.enum(ANIMATION_FOOTPRINTS, `must be one of ${ANIMATION_FOOTPRINTS.join(", ")}`).optional(),
  stage: z.strictObject({
    width: z
      .number()
      .int("must be a whole number of pixels")
      .min(L.minStageSide, `must be at least ${L.minStageSide} px`)
      .max(L.maxStageSide, `must be at most ${L.maxStageSide} px`),
    height: z
      .number()
      .int("must be a whole number of pixels")
      .min(L.minStageSide, `must be at least ${L.minStageSide} px`)
      .max(L.maxStageSide, `must be at most ${L.maxStageSide} px`),
  }),
  durationMs: z
    .number("must be a number of milliseconds")
    .int("must be a whole number of milliseconds")
    .min(L.minDurationMs, `must be at least ${L.minDurationMs} ms`)
    .max(L.maxDurationMs, `must be at most ${L.maxDurationMs / 1000} seconds`),
  /** Softens quick flashes (S-A08); on by default. */
  reduceFlashing: z.boolean("must be true or false").default(true),
  /** Sample values for previews only (S-A10). */
  samples: variables.default({}),
  credit: z
    .strictObject({
      madeBy: z.string().max(64, "must be at most 64 characters").optional(),
      licence: z.enum(["credit", "no-credit", "private", "other"], "must be credit, no-credit, private or other").optional(),
      note: z.string().max(300, "must be at most 300 characters").optional(),
    })
    .optional(),
};

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** "card, x: must be a number (and 2 more problems)". `where`: the words for a place in the document. */
export function describeAnimationIssues(
  error: z.ZodError,
  raw: unknown,
  where: (path: readonly PropertyKey[], raw: unknown) => string = (path) => path.map((key) => (typeof key === "number" ? key + 1 : String(key))).join(", "),
): string {
  const [first] = error.issues;
  if (!first) return "The animation is not valid.";
  const at = first.path.length > 0 ? `${where(first.path, raw)}: ` : "";
  const more = error.issues.length > 1 ? ` (and ${error.issues.length - 1} more problem${error.issues.length > 2 ? "s" : ""})` : "";
  return `${at}${first.message}${more}`;
}
