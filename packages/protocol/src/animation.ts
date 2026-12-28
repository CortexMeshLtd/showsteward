/**
 * Animation documents (roadmap 7.1; architecture section 5 "Animations"; decision record 5).
 *
 * An animation is a JSON document: a stage size, a list of layers, and per-layer tracks of
 * keyframes. It is data only: no scripts, no CSS, no HTML. Everything in it reaches the page as
 * typed properties (numbers, colours, enums, plain text), so a shared animation is safe to import.
 *
 * - Layer types (V2.0): image, animated image, video (transparent WebM included), text with
 *   variables, sound, shape, particle preset; plus a group, which moves the layers inside it
 *   together (mock-up S-A07, one level deep).
 * - Animated properties: position, scale, rotation, opacity and anchor, with an easing per
 *   keyframe ("how it arrives here", mock-up S-A06); glow (S-A08's Glow preset), a soft light
 *   around the layer whose colour and reach are the layer's `glowStyle`; and offset, a move away
 *   from wherever the layer is placed, so a layer its group places can still slide and bounce.
 * - Colours are written out ("#ff5fa8") or name a theme role ({ theme: "accent" }) that the overlay
 *   takes from its theme (S-A05 "Match my theme"; animation-look.ts).
 * - A text layer's font is built in, on this computer, or a font file in the media library, by id
 *   (S-A10; animation-look.ts). Every file a document uses is named by asset id, never by path.
 * - Times are whole milliseconds from the start of the animation (S-A06: "kept in thousandths of
 *   a second"). Positions and sizes are stage pixels.
 * - Presets (entrance, emphasis, exit) are expanded into ordinary keyframes when applied, so they
 *   stay editable; `presets` on a layer records which ones were applied, for the editor.
 * - Layers are listed front to back: the first layer is in front (S-A07, "the top of the list is
 *   in front").
 *
 * Versions: 2 added theme colours, font faces, the glow track and `glowStyle`. A version 1
 * document is read by migrating it (migrateAnimationDocument): its font family becomes a font on
 * this computer, or the built-in font of that name. The offset track was added later in version 2,
 * as an optional track like the others: a document without one plays exactly as before, so it
 * needs no new version and no migration.
 *
 * Also here: the overlay feed events that ask a page to play an animation, a library one by id or
 * one of the streamer's own sent whole.
 */
import { z } from "zod";
import { BUILT_IN_FONT_IDS, BUILT_IN_FONTS, THEME_COLOUR_ROLES } from "./animation-look.js";
import { alertCardDataSchema, cardValuesSchema, lookFrameSchema, variationNumberSchema } from "./overlay-player.js";
import { fail, ok, type Result } from "./validate.js";

export const ANIMATION_FORMAT = "showsteward-animation";
export const ANIMATION_VERSION = 2;
/** Versions this ShowSteward reads; older ones are migrated to ANIMATION_VERSION. */
export const ANIMATION_VERSIONS_READ = [1, 2] as const;

/** Limits a document must keep to. S-A07 (40 layers) and S-A08 (400 particles) set two of them. */
export const ANIMATION_LIMITS = {
  minDurationMs: 100,
  maxDurationMs: 60_000,
  minStageSide: 16,
  maxStageSide: 3840,
  /** Layers in the whole document, those inside groups included. */
  maxLayers: 40,
  maxKeyframesPerTrack: 120,
  maxKeyframes: 2000,
  maxPresetsPerLayer: 6,
  maxMarkers: 50,
  maxSamples: 32,
  maxNameLength: 80,
  maxTextLength: 500,
  maxVariableLength: 500,
  maxCoordinate: 20_000,
  maxFontSize: 600,
  /** A text layer's slant, degrees either way. */
  maxTextSlant: 20,
  maxParticles: 400,
  maxColours: 8,
  maxGradientStops: 6,
} as const;

export const EASINGS = ["linear", "ease-out", "ease-in-out", "bounce", "elastic", "hold"] as const;
export type Easing = (typeof EASINGS)[number];

export const ANIMATION_GROUPS = ["celebrations", "alert-sets", "command-reactions", "text-and-transitions", "mine"] as const;

/**
 * Where an animation sits on screen (S-A01's "Full screen" and "Corner" filters; S-11's "Full
 * screen · 9 seconds" and "Corner of the screen · 3 seconds"): over the whole picture, on part of
 * it (a card, a word in the middle, a bar), or tucked into a corner.
 */
export const ANIMATION_FOOTPRINTS = ["full-screen", "part", "corner"] as const;
export type AnimationFootprint = (typeof ANIMATION_FOOTPRINTS)[number];

export const PARTICLE_PRESETS = ["confetti", "sparks", "hearts", "snow", "fireworks", "streamers", "finale"] as const;
export type ParticlePreset = (typeof PARTICLE_PRESETS)[number];

/** Icons a text layer can show before its text. Drawn by the player from its own path data. */
export const TEXT_ICONS = ["heart", "star", "repeat", "gift", "zap", "send", "dollar", "award", "sparkle", "history"] as const;
export type TextIcon = (typeof TEXT_ICONS)[number];

export const PRESET_KINDS = ["entrance", "emphasis", "exit"] as const;
export type PresetKind = (typeof PRESET_KINDS)[number];
export const PRESET_NAMES = ["pop", "slide", "fade", "bounce", "shake", "glow"] as const;
export type PresetName = (typeof PRESET_NAMES)[number];
/** Presets offered for each kind: S-A08 shows all six under each of Entrance, Emphasis and Exit. */
export const PRESETS_BY_KIND = {
  entrance: PRESET_NAMES,
  emphasis: PRESET_NAMES,
  exit: PRESET_NAMES,
} as const satisfies Record<PresetKind, readonly PresetName[]>;
/** The shorter menus of S-A05's simple view ("Entrance" and "Exit"); it offers no emphasis. */
export const SIMPLE_VIEW_PRESETS = {
  entrance: ["pop", "slide", "fade", "bounce"],
  exit: ["fade", "slide", "pop"],
} as const satisfies Partial<Record<PresetKind, readonly PresetName[]>>;

const L = ANIMATION_LIMITS;

// ---- Building blocks ----

const timeMs = z
  .number("must be a number of milliseconds")
  .int("must be a whole number of milliseconds")
  .min(0, "cannot be before the start (0 ms)")
  .max(L.maxDurationMs, `cannot be later than ${L.maxDurationMs / 1000} seconds`);

const coordinate = z
  .number("must be a number")
  .min(-L.maxCoordinate, `must be at least -${L.maxCoordinate}`)
  .max(L.maxCoordinate, `must be at most ${L.maxCoordinate}`);
const extent = z.number("must be a number").min(0, "cannot be negative").max(L.maxCoordinate, `must be at most ${L.maxCoordinate}`);
const pair = (value: z.ZodNumber) => z.tuple([value, value], "must be a pair of numbers, [x, y]");
const scaleValue = z.number("must be a number").min(-20, "must be at least -20").max(20, "must be at most 20");
const rotationValue = z.number("must be a number of degrees").min(-36_000, "must be at least -36000°").max(36_000, "must be at most 36000°");
const opacityValue = z.number("must be a number").min(0, "must be from 0 to 1").max(1, "must be from 0 to 1");
const anchorValue = z.number("must be a number").min(-1, "must be from -1 to 2").max(2, "must be from -1 to 2");
const unit = z.number("must be a number").min(0, "must be from 0 to 1").max(1, "must be from 0 to 1");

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

const nameText = z.string("must be text").min(1, "cannot be empty").max(L.maxNameLength, `must be at most ${L.maxNameLength} characters`);

/** A document's id: lower-case letters, digits and hyphens. */
export const animationIdSchema = z
  .string("must be text")
  .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "must be 1 to 64 lower-case letters, digits or hyphens, starting with a letter or digit");

const layerId = z.string("must be text").regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/, "must be 1 to 40 letters, digits, '-' or '_'");

/** An asset in the content-addressed store or a built-in one: a file name with no folders. */
export const assetIdSchema = z
  .string("must be text")
  .regex(/^(?!.*\.\.)[a-z0-9][a-z0-9._-]{0,127}$/, "must be an asset name: lower-case letters, digits, '.', '-' or '_', with no folders");

/** A text variable's name, as written between braces: {user}. */
export const variableNameSchema = z.string().regex(/^[A-Za-z0-9_]{1,32}$/, "must be 1 to 32 letters, digits or '_'");

const fontFamily = z.string("must be text").regex(/^[A-Za-z0-9][A-Za-z0-9 _-]{0,63}$/, "must be a font name of letters, digits, spaces, '-' or '_'");

const markerName = z.string("must be text").min(1, "cannot be empty").max(32, "must be at most 32 characters");

const variables = z
  .record(variableNameSchema, z.string("must be text").max(L.maxVariableLength, `must be at most ${L.maxVariableLength} characters`))
  .refine((v) => Object.keys(v).length <= L.maxSamples, `can hold at most ${L.maxSamples} values`);

// ---- Keyframes and tracks ----

const keyframe = <V extends z.ZodType>(value: V) =>
  z.strictObject({
    /** When, in ms from the start of the animation. */
    t: timeMs,
    value,
    /** How the value arrives here from the keyframe before. Ignored on the first keyframe. */
    easing: z.enum(EASINGS, `must be one of ${EASINGS.join(", ")}`).default("linear"),
  });

const track = <V extends z.ZodType>(value: V) =>
  z
    .array(keyframe(value), "must be a list of keyframes")
    .min(1, "needs at least one keyframe")
    .max(L.maxKeyframesPerTrack, `can have at most ${L.maxKeyframesPerTrack} keyframes`);

export const tracksSchema = z.strictObject({
  /** Stage position of the layer's anchor point, [x, y] px. */
  position: track(pair(coordinate)).optional(),
  /** [x, y] scale; 1 is the layer's own size. */
  scale: track(pair(scaleValue)).optional(),
  /** Degrees, clockwise. */
  rotation: track(rotationValue).optional(),
  opacity: track(opacityValue).optional(),
  /** The point the layer is placed, turned and scaled by, as a fraction of its box: [0.5, 0.5] is the centre. */
  anchor: track(pair(anchorValue)).optional(),
  /** How strongly the layer glows: 0, not at all, to 1, its glowStyle in full (S-A08's Glow preset). */
  glow: track(unit).optional(),
  /**
   * How far the layer is moved from where it is placed, [x, y] px, on top of its position (its own,
   * or the one its group gives it). Slide and Bounce use it on a layer its group places (S-A08).
   * Absent: [0, 0].
   */
  offset: track(pair(coordinate)).optional(),
});
export type AnimationTracks = z.output<typeof tracksSchema>;
export type TrackName = keyof AnimationTracks;
export const TRACK_NAMES = ["position", "scale", "rotation", "opacity", "anchor", "glow", "offset"] as const satisfies readonly TrackName[];

/** A preset applied to a layer, kept so the editor can show "Entrance: Pop · 0.4 s". Its keyframes are in the tracks. */
export const presetUseSchema = z.strictObject({
  kind: z.enum(PRESET_KINDS, `must be one of ${PRESET_KINDS.join(", ")}`),
  preset: z.enum(PRESET_NAMES, `must be one of ${PRESET_NAMES.join(", ")}`),
  /** When it starts, ms. */
  at: timeMs,
  durationMs: z.number().int("must be a whole number of milliseconds").min(50, "must be at least 50 ms").max(10_000, "must be at most 10 seconds"),
  feel: z.enum(["springy", "smooth", "sharp"], "must be springy, smooth or sharp").default("smooth"),
  /** Where a slide or bounce comes from (or goes to, for an exit). */
  from: z.enum(["left", "right", "top", "centre"], "must be left, right, top or centre").default("centre"),
  /** How far a slide or bounce travels, stage px. */
  distance: extent.default(120),
});
export type PresetUse = z.output<typeof presetUseSchema>;
export type PresetUseInput = z.input<typeof presetUseSchema>;

// ---- Layers ----

const timing = {
  id: layerId,
  /** Shown in the layer list. */
  name: nameText,
  /** Hidden layers are left out on stream too (S-A07). For a sound layer: muted. */
  hidden: z.boolean("must be true or false").default(false),
  /** Editor only: cannot be moved by accident. Still plays. */
  locked: z.boolean("must be true or false").default(false),
  /** When the layer appears, ms. */
  start: timeMs.default(0),
  /** When it goes, ms. Absent: at the end of the animation. */
  end: timeMs.optional(),
};

const placement = {
  /** Stage position of the anchor point when there is no position track. */
  x: coordinate.default(0),
  y: coordinate.default(0),
  /** The layer's box. */
  width: extent,
  height: extent,
  anchor: pair(anchorValue).default([0.5, 0.5]),
  rotation: rotationValue.default(0),
  scale: pair(scaleValue).default([1, 1]),
  opacity: opacityValue.default(1),
  tracks: tracksSchema.prefault({}),
  presets: z.array(presetUseSchema).max(L.maxPresetsPerLayer, `can have at most ${L.maxPresetsPerLayer} presets`).default([]),
  /** What the glow track shows at full strength: its colour and how far it spreads, px. */
  glowStyle: z
    .strictObject({
      colour: colourSchema,
      size: z.number("must be a number").min(1, "must be at least 1 px").max(200, "must be at most 200 px"),
    })
    .default({ colour: { theme: "accent" }, size: 24 }),
};

const fit = z.enum(["contain", "cover", "fill"], "must be contain, cover or fill").default("contain");

/**
 * Size a layer from its group's box instead of its own numbers (a frame around a card that fits
 * its words). The box is the group's, grown by -inset on every side (a negative inset reaches
 * outside it). x, y, width and height are then only the editor's starting values.
 */
const attachSchema = z
  .strictObject({
    to: z.literal("group", 'must be "group"'),
    inset: z.number("must be a number").min(-1000, "must be from -1000 to 1000 px").max(1000, "must be from -1000 to 1000 px"),
  })
  .nullable()
  .default(null);
const attach = { attach: attachSchema };
const bus = z.enum(["alerts", "effects"], "must be alerts or effects").default("alerts");

export const imageLayerSchema = z.strictObject({ type: z.literal("image"), ...timing, ...placement, ...attach, asset: assetIdSchema, fit });

/** APNG or animated WebP. Its frames are timed by the browser, not by the animation. */
export const animatedImageLayerSchema = z.strictObject({ type: z.literal("animated-image"), ...timing, ...placement, ...attach, asset: assetIdSchema, fit });

export const videoLayerSchema = z.strictObject({
  type: z.literal("video"),
  ...timing,
  ...placement,
  ...attach,
  asset: assetIdSchema,
  fit,
  loop: z.boolean("must be true or false").default(false),
  /** 0 is silent. */
  volume: unit.default(1),
  bus,
  /** Where in the clip to begin, ms. */
  clipStartMs: timeMs.default(0),
  /**
   * How far music dips while its own sound plays, as a sound layer's `duck`: a command video from
   * Intermission V1 lowers the music as V1 did (decision record 59). Left out: the music stays as it is.
   */
  duck: z.enum(["off", "little", "half", "lot"], "must be off, little, half or lot").optional(),
});

/**
 * Which font (S-A10's font menu): built into ShowSteward, on this computer, or a font file of the
 * streamer's own in the media library, by asset id (`family` is the name it is shown by). The page
 * adds fallbacks, and loads a file before the layer is first shown.
 */
export const fontFaceSchema = z.discriminatedUnion(
  "kind",
  [
    z.strictObject({ kind: z.literal("built-in"), id: z.enum(BUILT_IN_FONT_IDS, `must be one of ${BUILT_IN_FONT_IDS.join(", ")}`) }),
    z.strictObject({ kind: z.literal("system"), family: fontFamily }),
    z.strictObject({ kind: z.literal("asset"), asset: assetIdSchema, family: fontFamily }),
  ],
  "must be a built-in, system or asset font",
);
export type FontFaceRef = z.output<typeof fontFaceSchema>;

const fontSchema = z.strictObject({
  face: fontFaceSchema.default({ kind: "system", family: "Segoe UI" }),
  size: z.number("must be a number").min(4, "must be at least 4 px").max(L.maxFontSize, `must be at most ${L.maxFontSize} px`).default(72),
  weight: z.number().int("must be a whole number").min(100, "must be from 100 to 900").max(900, "must be from 100 to 900").default(700),
  italic: z.boolean("must be true or false").default(false),
  /** Extra space between letters, in em. Wide capitals use about 0.1 to 0.3. */
  letterSpacing: z.number("must be a number").min(-0.5, "must be from -0.5 to 2 em").max(2, "must be from -0.5 to 2 em").default(0),
  lineHeight: z.number("must be a number").min(0.5, "must be from 0.5 to 3").max(3, "must be from 0.5 to 3").default(1.15),
  /**
   * Leans the letters, degrees: positive leans them right like italic, negative left. A real skew of
   * the words, so it works for any font (Bungee has no italic) and apart from italic. Absent: upright,
   * so a document saved before it existed reads and plays exactly as it did.
   */
  slant: z
    .number("must be a number")
    .min(-L.maxTextSlant, `must be from -${L.maxTextSlant} to ${L.maxTextSlant} degrees`)
    .max(L.maxTextSlant, `must be from -${L.maxTextSlant} to ${L.maxTextSlant} degrees`)
    .optional(),
});

export const textLayerSchema = z.strictObject({
  type: z.literal("text"),
  ...timing,
  ...placement,
  ...attach,
  /** The words, with variables in braces: "{user} just followed". Shown as plain text. */
  text: z.string("must be text").max(L.maxTextLength, `must be at most ${L.maxTextLength} characters`),
  font: fontSchema.prefault({}),
  colour: colourSchema.default("#ffffff"),
  align: z.enum(["left", "centre", "right"], "must be left, centre or right").default("centre"),
  /** "upper" shows capitals (the "AA" button). */
  case: z.enum(["as-typed", "upper"], "must be as-typed or upper").default("as-typed"),
  outline: z
    .strictObject({ colour: colourSchema, width: z.number().min(0, "cannot be negative").max(40, "must be at most 40 px") })
    .nullable()
    .default(null),
  shadow: z
    .strictObject({
      colour: colourSchema,
      blur: z.number().min(0, "cannot be negative").max(200, "must be at most 200 px"),
      offsetX: z.number().min(-200, "must be from -200 to 200 px").max(200, "must be from -200 to 200 px").default(0),
      offsetY: z.number().min(-200, "must be from -200 to 200 px").max(200, "must be from -200 to 200 px").default(0),
    })
    .nullable()
    .default(null),
  /** If the text is too long for the box (S-A10). */
  overflow: z.enum(["shrink", "wrap", "ellipsis"], "must be shrink, wrap or ellipsis").default("shrink"),
  /** With overflow "wrap": the most lines shown; the last ends in an ellipsis (O-02: three). */
  maxLines: z.number().int("must be a whole number").min(1, "must be from 1 to 10").max(10, "must be from 1 to 10").default(3),
  /**
   * Placed by its group, which fits its content: the group stacks its flowing text layers top to
   * bottom in list order, as wide as the widest (within the group's limits) and as tall as their
   * lines. x, y, width and height are then only the editor's starting values.
   */
  flow: z.boolean("must be true or false").default(false),
  /** With flow: space above this line, px. */
  spaceAbove: z.number("must be a number").min(0, "cannot be negative").max(1000, "must be at most 1000 px").default(0),
  /** A small icon before the text, in the text's colour unless given. */
  icon: z
    .strictObject({
      name: z.enum(TEXT_ICONS, `must be one of ${TEXT_ICONS.join(", ")}`),
      size: z.number().min(4, "must be at least 4 px").max(400, "must be at most 400 px"),
      gap: z.number().min(0, "cannot be negative").max(200, "must be at most 200 px").default(12),
      colour: colourSchema.optional(),
    })
    .nullable()
    .default(null),
  /** Hide the layer when every variable in its text is empty (S-10: an empty second line is hidden). */
  hideWhenBlank: z.boolean("must be true or false").default(false),
});

const gradientStops = z
  .array(z.strictObject({ colour: colourSchema, at: unit }))
  .min(2, "needs at least 2 colour stops")
  .max(L.maxGradientStops, `can have at most ${L.maxGradientStops} colour stops`);

export const paintSchema = z.discriminatedUnion(
  "kind",
  [
    z.strictObject({ kind: z.literal("solid"), colour: colourSchema }),
    /** angle: degrees, 180 runs top to bottom. */
    z.strictObject({
      kind: z.literal("linear"),
      angle: z.number().min(0, "must be from 0 to 360°").max(360, "must be from 0 to 360°").default(180),
      stops: gradientStops,
    }),
    z.strictObject({ kind: z.literal("radial"), stops: gradientStops }),
  ],
  "must be a solid, linear or radial paint",
);
export type Paint = z.output<typeof paintSchema>;

export const shapeLayerSchema = z.strictObject({
  type: z.literal("shape"),
  ...timing,
  ...placement,
  ...attach,
  /** Box, circle (an ellipse in the box) or line (across the box, through its middle). */
  shape: z.enum(["rect", "ellipse", "line"], "must be rect, ellipse or line"),
  fill: paintSchema.nullable().default(null),
  stroke: z
    .strictObject({
      colour: colourSchema,
      width: z.number().min(0, "cannot be negative").max(200, "must be at most 200 px"),
      dash: z.enum(["solid", "dashed", "dotted"], "must be solid, dashed or dotted").default("solid"),
    })
    .nullable()
    .default(null),
  /** Corner radius of a box, px. */
  radius: extent.default(0),
  /** A soft light around the shape. */
  glow: z
    .strictObject({ colour: colourSchema, blur: z.number().min(0, "cannot be negative").max(400, "must be at most 400 px") })
    .nullable()
    .default(null),
});

const sizeWord = z.enum(["small", "medium", "large"], "must be small, medium or large");

export const particleLayerSchema = z.strictObject({
  type: z.literal("particles"),
  ...timing,
  ...placement,
  ...attach,
  preset: z.enum(PARTICLE_PRESETS, `must be one of ${PARTICLE_PRESETS.join(", ")}`),
  /** Pieces on screen at once at most (S-A08 "How many"); never more than 400. */
  count: z.number().int("must be a whole number").min(1, "must be at least 1").max(L.maxParticles, `must be at most ${L.maxParticles}`),
  size: sizeWord.default("medium"),
  speed: z.enum(["slow", "medium", "fast"], "must be slow, medium or fast").default("medium"),
  spread: z.enum(["narrow", "medium", "wide"], "must be narrow, medium or wide").default("wide"),
  from: z.enum(["top", "bottom", "centre", "corners"], "must be top, bottom, centre or corners").default("top"),
  colours: z.array(colourSchema).min(1, "needs at least one colour").max(L.maxColours, `can have at most ${L.maxColours} colours`),
  /** Seed for the random choices, so the layer plays the same way every time. */
  seed: z.number().int("must be a whole number").min(0, "must be from 0 to 2147483647").max(2_147_483_647, "must be from 0 to 2147483647").default(1),
});

export const soundLayerSchema = z.strictObject({
  type: z.literal("sound"),
  ...timing,
  asset: assetIdSchema,
  volume: unit.default(1),
  /** Cut from the start of the file, ms (S-A09 Trim). */
  trimStartMs: timeMs.default(0),
  /** Where in the file to stop, ms; null plays to the end. */
  trimEndMs: timeMs.nullable().default(null),
  fadeInMs: z.number().int().min(0, "cannot be negative").max(10_000, "must be at most 10 seconds").default(0),
  fadeOutMs: z.number().int().min(0, "cannot be negative").max(10_000, "must be at most 10 seconds").default(0),
  /** The marker the sound was lined up with, if any; `start` holds its time. */
  startMarker: markerName.nullable().default(null),
  /** How far music dips while it plays. The Core schedules the dip. */
  duck: z.enum(["off", "little", "half", "lot"], "must be off, little, half or lot").default("half"),
  /** What it does while alerts are muted. */
  whenMuted: z.enum(["silent", "play"], "must be silent or play").default("silent"),
  bus,
});

const leafLayers = [
  imageLayerSchema,
  animatedImageLayerSchema,
  videoLayerSchema,
  textLayerSchema,
  shapeLayerSchema,
  particleLayerSchema,
  soundLayerSchema,
] as const;
const LAYER_TYPE_MESSAGE = "must have a type of image, animated-image, video, text, shape, particles, sound or group";

export const leafLayerSchema = z.discriminatedUnion("type", [...leafLayers], LAYER_TYPE_MESSAGE);

const padding = z.number("must be a number").min(0, "cannot be negative").max(1000, "must be at most 1000 px").default(0);

/**
 * A group that fits its content (O-01's card: as wide as its words, within limits; as tall as its
 * lines). Its flowing text layers are stacked inside the padding; layers attached to the group
 * follow the box. Its width and height are then only the editor's starting values. Worked out
 * once when the animation is put on the page, so seeking never changes it.
 */
export const groupFitSchema = z.strictObject({
  padding: z.strictObject({ top: padding, right: padding, bottom: padding, left: padding }).prefault({}),
  minWidth: extent.default(0),
  maxWidth: extent,
});

/** Moves the layers inside it together. Children are placed in the group's box. One level deep. */
export const groupLayerSchema = z.strictObject({
  type: z.literal("group"),
  ...timing,
  ...placement,
  fit: groupFitSchema.nullable().default(null),
  children: z.array(leafLayerSchema).max(L.maxLayers, `can have at most ${L.maxLayers} layers`),
});

export const layerSchema = z.discriminatedUnion("type", [...leafLayers, groupLayerSchema], LAYER_TYPE_MESSAGE);

export type AnimationLayer = z.output<typeof layerSchema>;
export type AnimationLayerInput = z.input<typeof layerSchema>;
export type LeafLayer = z.output<typeof leafLayerSchema>;
export type ImageLayer = z.output<typeof imageLayerSchema>;
export type AnimatedImageLayer = z.output<typeof animatedImageLayerSchema>;
export type VideoLayer = z.output<typeof videoLayerSchema>;
export type TextLayer = z.output<typeof textLayerSchema>;
export type ShapeLayer = z.output<typeof shapeLayerSchema>;
export type ParticleLayer = z.output<typeof particleLayerSchema>;
export type SoundLayer = z.output<typeof soundLayerSchema>;
export type GroupLayer = z.output<typeof groupLayerSchema>;
/** Every layer that has a box and tracks (all but sound). */
export type VisualLayer = Exclude<AnimationLayer, SoundLayer>;

// ---- The document ----

const documentShape = z.strictObject({
  format: z.literal(ANIMATION_FORMAT, `must be "${ANIMATION_FORMAT}"`),
  version: z.literal(ANIMATION_VERSION, `must be ${ANIMATION_VERSION}; this ShowSteward reads animations of version ${ANIMATION_VERSIONS_READ.join(" or ")}`),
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
  /**
   * Stays on screen until it is hidden (S-A02 Lower third): it plays to its "exit" marker, holds
   * there until told to leave ("overlay.animation.hide"), then plays its way out. Off by default.
   * A play given its own length (S-10 "Set a time") is timed instead.
   */
  untilHidden: z.boolean("must be true or false").default(false),
  markers: z
    .array(z.strictObject({ name: markerName, t: timeMs }))
    .max(L.maxMarkers, `can have at most ${L.maxMarkers} markers`)
    .default([]),
  /** Sample values for previews only (S-A10). */
  samples: variables.default({}),
  credit: z
    .strictObject({
      madeBy: z.string().max(64, "must be at most 64 characters").optional(),
      licence: z.enum(["credit", "no-credit", "private", "other"], "must be credit, no-credit, private or other").optional(),
      note: z.string().max(300, "must be at most 300 characters").optional(),
    })
    .optional(),
  layers: z.array(layerSchema, "must be a list of layers").max(L.maxLayers, `can have at most ${L.maxLayers} layers`),
});

type DocumentShape = z.output<typeof documentShape>;
type GroupLayerShape = z.output<typeof groupLayerSchema>;

function checkDocument(doc: DocumentShape, ctx: z.RefinementCtx): void {
  const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
  const duration = doc.durationMs;
  const ids = new Set<string>();
  let layers = 0;
  let keyframes = 0;

  const markers = new Set<string>();
  doc.markers.forEach((marker, i) => {
    if (markers.has(marker.name)) issue(["markers", i, "name"], `there is already a marker called "${marker.name}"`);
    markers.add(marker.name);
    if (marker.t > duration) issue(["markers", i, "t"], `is after the end of the animation (${duration} ms)`);
  });
  if (doc.untilHidden && !markers.has(EXIT_MARKER)) issue(["untilHidden"], `needs a marker called "${EXIT_MARKER}", where it waits until it is hidden`);

  const checkLayer = (layer: AnimationLayer, path: (string | number)[], group: GroupLayerShape | null) => {
    layers++;
    if (ids.has(layer.id)) issue([...path, "id"], `another layer already uses the id "${layer.id}"`);
    ids.add(layer.id);
    const end = layer.end ?? duration;
    if (layer.start > duration) issue([...path, "start"], `is after the end of the animation (${duration} ms)`);
    if (end > duration) issue([...path, "end"], `is after the end of the animation (${duration} ms)`);
    if (end <= layer.start) issue([...path, "end"], "must be later than the start");
    if (layer.type === "sound") {
      if (layer.startMarker !== null && !markers.has(layer.startMarker)) issue([...path, "startMarker"], `there is no marker called "${layer.startMarker}"`);
      if (layer.trimEndMs !== null && layer.trimEndMs <= layer.trimStartMs) issue([...path, "trimEndMs"], "must be later than the trimmed start");
      return;
    }
    const placedBy = layer.type !== "group" && layer.attach ? "attached to its group" : layer.type === "text" && layer.flow ? "placed by its group" : null;
    if (layer.type !== "group" && layer.attach && !group) issue([...path, "attach"], "only a layer inside a group can be attached to the group");
    if (layer.type === "text" && layer.flow) {
      if (!group?.fit) issue([...path, "flow"], "only a text layer inside a group that fits its content can flow");
      if (layer.attach) issue([...path, "attach"], "a flowing text layer cannot also be attached");
    }
    if (layer.type === "group" && layer.fit) {
      if (layer.fit.minWidth > layer.fit.maxWidth) issue([...path, "fit", "minWidth"], "must not be more than the most width");
      if (layer.fit.padding.left + layer.fit.padding.right >= layer.fit.maxWidth) issue([...path, "fit", "maxWidth"], "must leave room inside the padding");
    }
    for (const name of TRACK_NAMES) {
      const frames = layer.tracks[name];
      const fixed =
        name === "position" || name === "anchor"
          ? (placedBy ?? (layer.type === "group" && layer.fit && name === "anchor" ? "sized by its content" : null))
          : null;
      if (frames && fixed) issue([...path, "tracks", name], `cannot be animated: the layer is ${fixed}`);
      if (!frames) continue;
      keyframes += frames.length;
      frames.forEach((frame, i) => {
        if (frame.t > duration) issue([...path, "tracks", name, i, "t"], `is after the end of the animation (${duration} ms)`);
        const before = frames[i - 1];
        if (before && frame.t <= before.t) issue([...path, "tracks", name, i, "t"], "must be later than the keyframe before it");
      });
    }
    layer.presets.forEach((use, i) => {
      if (!(PRESETS_BY_KIND[use.kind] as readonly string[]).includes(use.preset)) {
        issue([...path, "presets", i, "preset"], `"${use.preset}" is not a ${use.kind} preset (choose ${PRESETS_BY_KIND[use.kind].join(", ")})`);
      }
    });
    if (layer.type === "group") layer.children.forEach((child, i) => checkLayer(child, [...path, "children", i], layer));
  };
  doc.layers.forEach((layer, i) => checkLayer(layer, ["layers", i], null));

  if (layers > L.maxLayers) issue(["layers"], `has ${layers} layers counting those in groups; the most is ${L.maxLayers}`);
  if (keyframes > L.maxKeyframes) issue(["layers"], `has ${keyframes} keyframes; the most is ${L.maxKeyframes}`);
}

export const animationDocumentSchema = documentShape.superRefine(checkDocument);
export type AnimationDocument = z.output<typeof animationDocumentSchema>;
/** A document as written, before defaults are filled in. */
export type AnimationDocumentInput = z.input<typeof animationDocumentSchema>;

/** Largest document accepted, as JSON. */
export const ANIMATION_MAX_BYTES = 512 * 1024;

// ---- Plain-English errors ----

const TRACK_WORDS: Record<string, string> = {
  position: "position track",
  scale: "scale track",
  rotation: "rotation track",
  opacity: "opacity track",
  anchor: "anchor track",
  glow: "glow track",
  offset: "offset track",
};

/** ["layers", 2, "tracks", "opacity", 3, "t"] -> "layer 3, opacity track, keyframe 4, t". */
function describePath(path: readonly PropertyKey[], doc: unknown): string {
  const words: string[] = [];
  let node: unknown = doc;
  for (let i = 0; i < path.length; i++) {
    const key = path[i];
    const next = path[i + 1];
    if (key === undefined) continue;
    const child = (v: unknown, k: PropertyKey) => (typeof v === "object" && v !== null ? (v as Record<PropertyKey, unknown>)[k] : undefined);
    if ((key === "layers" || key === "children") && typeof next === "number") {
      const layer = child(child(node, key), next);
      const name = child(layer, "name");
      const label = `${key === "children" ? "group layer" : "layer"} ${next + 1}${typeof name === "string" && name ? ` ("${name.slice(0, 40)}")` : ""}`;
      words.push(label);
      node = layer;
      i++;
      continue;
    }
    if (key === "tracks" && typeof next === "string") {
      words.push(TRACK_WORDS[next] ?? `${next} track`);
      node = child(child(node, key), next);
      i++;
      if (typeof path[i + 1] === "number") {
        words.push(`keyframe ${(path[i + 1] as number) + 1}`);
        node = child(node, path[i + 1] as number);
        i++;
      }
      continue;
    }
    if ((key === "markers" || key === "presets" || key === "stops" || key === "colours") && typeof next === "number") {
      words.push(`${key === "markers" ? "marker" : key === "presets" ? "preset" : key === "stops" ? "colour stop" : "colour"} ${next + 1}`);
      node = child(child(node, key), next);
      i++;
      continue;
    }
    words.push(String(key));
    node = child(node, key);
  }
  return words.join(", ");
}

function describeAnimationIssues(error: z.ZodError, raw: unknown): string {
  const [first] = error.issues;
  if (!first) return "The animation is not valid.";
  const where = first.path.length > 0 ? `${describePath(first.path, raw)}: ` : "";
  const more = error.issues.length > 1 ? ` (and ${error.issues.length - 1} more problem${error.issues.length > 2 ? "s" : ""})` : "";
  return `${where}${first.message}${more}`;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * An older document as the current version writes it, unchecked (the schema checks it after).
 * Version 1 to 2: a text layer's `font.family` becomes `font.face`, the built-in font of that name
 * if there is one (Bungee, Nunito), otherwise a font on this computer. Nothing else changed shape.
 * Anything that is not a version 1 document is returned as it is.
 */
export function migrateAnimationDocument(raw: unknown): unknown {
  if (!isRecord(raw) || raw.format !== ANIMATION_FORMAT || raw.version !== 1 || !Array.isArray(raw.layers)) return raw;
  const font = (value: unknown): unknown => {
    if (!isRecord(value) || typeof value.family !== "string") return value;
    const { family, ...rest } = value;
    const builtIn = BUILT_IN_FONTS.find((f) => f.family.toLowerCase() === family.trim().toLowerCase());
    return { ...rest, face: builtIn ? { kind: "built-in", id: builtIn.id } : { kind: "system", family } };
  };
  const layer = (value: unknown): unknown => {
    if (!isRecord(value)) return value;
    if (value.type === "text" && "font" in value) return { ...value, font: font(value.font) };
    if (value.type === "group" && Array.isArray(value.children)) return { ...value, children: value.children.map(layer) };
    return value;
  };
  return { ...raw, version: 2, layers: raw.layers.map(layer) };
}

/** Checks an animation document, migrating an older version first. The error is a short sentence a streamer can act on. Never throws. */
export function parseAnimationDocument(raw: unknown): Result<AnimationDocument> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return fail("This is not an animation: expected an object.");
  const current = migrateAnimationDocument(raw);
  const parsed = animationDocumentSchema.safeParse(current);
  return parsed.success ? ok(parsed.data) : fail(`This animation cannot be used. ${describeAnimationIssues(parsed.error, current)}`);
}

const TEXT_TOKEN = /\{\{|\}\}|\{([A-Za-z0-9_]{1,32})(?:\|([^{}|]*)\|([^{}|]*))?\}/g;

/**
 * The variable names a text layer's words use, in order of first use: "Cheered {bits|# bit|# bits}"
 * uses "bits". Same token rules as the player's text (and the engine's templates, plus the
 * "{count|one|# many}" form). "{{" and "}}" are literal braces.
 */
export function animationTextVariables(text: string): string[] {
  const names: string[] = [];
  for (const match of text.matchAll(TEXT_TOKEN)) {
    const name = match[1];
    if (name !== undefined && !names.includes(name)) names.push(name);
  }
  return names;
}

/** All the layers in a document, those inside groups included, front to back. */
export function allLayers(doc: Pick<AnimationDocument, "layers">): AnimationLayer[] {
  return doc.layers.flatMap((layer) => (layer.type === "group" ? [layer, ...layer.children] : [layer]));
}

// ---- Overlay feed: play a library animation ----

/** Feed events for the overlay's animation stages (player widget type "animation-stage"). */
export const ANIMATION_FEED_EVENTS = {
  play: "overlay.animation.play",
  stop: "overlay.animation.stop",
  /** A play of an `untilHidden` animation leaves: it plays on from its "exit" marker. Payload `{ id }`, as stop. */
  hide: "overlay.animation.hide",
  /**
   * What stays on screen now, sent to each page as it connects: `{ plays }`, the ids of the held
   * plays. One the page holds that is not named was hidden while it was away (or by a Core that has
   * gone), so it leaves.
   */
  held: "overlay.animation.held",
  /** Then each of those plays, as `play`, for a page that does not have it: shown at its "exit" marker at once. */
  resume: "overlay.animation.resume",
  /** New words for a play on the page, shown at once ("Cover swear words" switched, O-23). Payload animationWordsPayloadSchema. */
  words: "overlay.animation.words",
} as const;

/** Longest a held animation stays on screen before it leaves by itself: one hour. The Core and the page each keep to it. */
export const ANIMATION_HOLD_MAX_MS = 60 * 60 * 1000;

/** The scheduler lane, which is also the stage on the page that plays it. */
export const ANIMATION_LANES = ["alerts", "effects"] as const;
export type AnimationLane = (typeof ANIMATION_LANES)[number];

/**
 * A marker with this name starts the animation's way out. An animation that has one can be played
 * for a different length (S-10 "How long it stays: Set a time"): shorter, it jumps to the marker
 * early; longer, it holds at the marker until it is time to go.
 */
export const EXIT_MARKER = "exit";

/** Shortest and longest length a play may ask for (S-10 "Set a time"). */
export const ANIMATION_PLAY_LIMITS = { minDurationMs: 1000, maxDurationMs: L.maxDurationMs } as const;

/**
 * The seconds left until a moment, in an animation's words: "Ad playing · {ad_left}s left" (decision
 * record 49). The page counts it down each second. One that stays until it is hidden leaves at zero.
 */
export const COUNTDOWN_VARIABLE = "ad_left";

/** Whole seconds from `now` to `endsAt`, rounded up, so it shows 1 until the very end; never below 0. */
export const secondsLeft = (endsAt: number, now: number): number => Math.max(0, Math.ceil((endsAt - now) / 1000));

const playId = z.string().min(1, "cannot be empty").max(64, "must be at most 64 characters");

/** What a name tag says someone did: used a command (`what` is "!hype") or redeemed a reward (`what` is its title). */
export const ANIMATION_TAG_KINDS = ["command", "reward"] as const;
export const animationPlayTagSchema = z.strictObject({
  kind: z.enum(ANIMATION_TAG_KINDS, "must be command or reward"),
  name: z.string("must be text").min(1, "cannot be empty").max(64, "must be at most 64 characters"),
  what: z.string("must be text").min(1, "cannot be empty").max(64, "must be at most 64 characters"),
});
export type AnimationPlayTag = z.output<typeof animationPlayTagSchema>;

/**
 * What an alert's card says, for the theme's HTML that draws it (decision 91). `look`, decision 72: the streamer has their
 * own HTML for it, which goes in the card's place. The page is told which, never what is in it, and has the theme's card
 * running underneath for when that can't be shown (O-35).
 */
export const animationPlayCardSchema = z.strictObject({
  look: lookFrameSchema.omit({ measure: true, trial: true }).optional(),
  ...alertCardDataSchema.shape,
  /** The number of the variation playing; null for the alert itself. */
  variation: variationNumberSchema.nullable(),
});
export type AnimationPlayCard = z.output<typeof animationPlayCardSchema>;

export const animationPlayPayloadSchema = z.strictObject({
  /** This play's id, for stop. */
  id: playId,
  /** The animation to play: a built-in the page has, or the id of `document`. */
  animation: animationIdSchema,
  /**
   * The whole document, for an animation the page does not have built in: the streamer's own, or
   * an unsaved one sent as a test (S-A12 "Send to OBS as a test"). Null for a built-in, played by
   * id. The Core sends at most ANIMATION_MAX_BYTES of it, well inside the feed's message limit.
   */
  document: animationDocumentSchema.nullable().default(null),
  /** Plays ahead of anything waiting on the page's lane (S-A12: a test plays "straight away, ahead of anything waiting"). */
  first: z.boolean().default(false),
  /**
   * Its lane is set to "Together" (S-18): the Core lets several play at once, so the page plays it
   * straight away, on top of anything showing, in a layer of its own, and it holds nothing up.
   */
  together: z.boolean().default(false),
  lane: z.enum(ANIMATION_LANES, "must be alerts or effects"),
  /** Text variables, already filled in by the Core: { user: "mossy_owl", bits: "500" }. Shown as plain text. */
  variables: variables.default({}),
  /** When {ad_left} reaches zero, ms since the Unix epoch: the page counts it down. Null: its words stay as sent. */
  countdownTo: z.number().int().nonnegative().nullable().default(null),
  /**
   * New words for some text layers, by layer id (an alert's main and second line, S-10). Written
   * like a text layer's text, with {variables} filled in from `variables` on the page.
   */
  text: z
    .record(layerId, z.string("must be text").max(L.maxTextLength, `must be at most ${L.maxTextLength} characters`))
    .refine((v) => Object.keys(v).length <= 8, "can change at most 8 text layers")
    .default({}),
  /** How long it stays on screen, ms; null for the animation's own length. Needs an "exit" marker to change it smoothly. */
  durationMs: z.number().int().min(ANIMATION_PLAY_LIMITS.minDurationMs).max(ANIMATION_PLAY_LIMITS.maxDurationMs).nullable().default(null),
  /**
   * A sound played with it, from the start (an alert's or command's chosen sound). The Core lowers
   * the music for it. When it replaces the animation's own sound, the document comes without its
   * sound layers, and `bus` and `whenMuted` are the replaced layer's (S-A09 "Counts as", "When
   * alerts are muted"); left out, it counts as the play's lane and stays silent while muted.
   */
  sound: z
    .strictObject({
      asset: assetIdSchema,
      volume: unit,
      bus: z.enum(ANIMATION_LANES, "must be alerts or effects").optional(),
      whenMuted: z.enum(["silent", "play"], "must be silent or play").optional(),
    })
    .nullable()
    .default(null),
  /** A test run (nothing went to Twitch). */
  test: z.boolean().default(false),
  /**
   * O-05 and O-06: who started it, for the small name tag in the corner ("tin_can_tom used
   * !hype", "Rookwood redeemed Hydrate!"). Null when there is nobody to name. Plain text.
   */
  tag: animationPlayTagSchema.nullable().default(null),
  /**
   * Decision 61: it was already playing on another layout's page when the scene changed, so it carries on
   * here from this far in, ms, with its sound. 0: from the start.
   */
  startAtMs: z.number().int().min(0).max(ANIMATION_HOLD_MAX_MS).optional(),
  /** Only for an alert. */
  card: animationPlayCardSchema.optional(),
});
export type AnimationPlayPayload = z.output<typeof animationPlayPayloadSchema>;
export type AnimationPlayPayloadInput = z.input<typeof animationPlayPayloadSchema>;

export const animationStopPayloadSchema = z.strictObject({ id: playId });

export function parseAnimationPlay(raw: unknown): Result<AnimationPlayPayload> {
  const parsed = animationPlayPayloadSchema.safeParse(raw);
  if (!parsed.success) return fail(`animation play: ${describeAnimationIssues(parsed.error, raw)}`);
  const { document } = parsed.data;
  if (document && document.id !== parsed.data.animation)
    return fail(`animation play: document, id: must be the same as animation ("${parsed.data.animation}")`);
  return ok(parsed.data);
}

export function parseAnimationStop(raw: unknown): Result<string> {
  const parsed = animationStopPayloadSchema.safeParse(raw);
  return parsed.success ? ok(parsed.data.id) : fail(`animation stop: ${describeAnimationIssues(parsed.error, raw)}`);
}

/** "overlay.animation.hide": the same `{ id }` as stop. */
export const animationHidePayloadSchema = animationStopPayloadSchema;

export function parseAnimationHide(raw: unknown): Result<string> {
  const parsed = animationHidePayloadSchema.safeParse(raw);
  return parsed.success ? ok(parsed.data.id) : fail(`animation hide: ${describeAnimationIssues(parsed.error, raw)}`);
}

export const animationWordsPayloadSchema = z.strictObject({
  id: playId,
  variables,
  tag: animationPlayTagSchema.nullable(),
  /** The same for its look, when it has one. */
  values: cardValuesSchema.optional(),
});

/** "overlay.animation.words": the play's id, its variables and its name tag as they are now. */
export function parseAnimationWords(raw: unknown): Result<z.output<typeof animationWordsPayloadSchema>> {
  const parsed = animationWordsPayloadSchema.safeParse(raw);
  return parsed.success ? ok(parsed.data) : fail(`animation words: ${describeAnimationIssues(parsed.error, raw)}`);
}

export const animationHeldPayloadSchema = z.strictObject({ plays: z.array(playId).max(100) });

/** "overlay.animation.held": the ids of the plays that stay on screen now. */
export function parseAnimationHeld(raw: unknown): Result<string[]> {
  const parsed = animationHeldPayloadSchema.safeParse(raw);
  return parsed.success ? ok(parsed.data.plays) : fail(`animation held: ${describeAnimationIssues(parsed.error, raw)}`);
}

// ---- Overlay feed: a sound on its own ----

/**
 * A sound with no animation (S-17 "Play a sound", S-18 Sounds lane "Sound-only commands and
 * rewards"). The Core gives it its turn in the Sounds lane; the page plays it at once, beside
 * anything else playing, through its audio graph on `bus` (the "Alert sounds" or "Effect sounds"
 * volume), silent while alert sounds are muted.
 */
export const SOUND_FEED_EVENTS = {
  play: "overlay.sound.play",
  /** Stops the sound with this id now. Payload `{ id }`. */
  stop: "overlay.sound.stop",
} as const;

/** Longest a sound on its own plays: the Sounds lane's watchdog. */
export const SOUND_PLAY_MAX_MS = 2 * 60 * 1000;

export const soundPlayPayloadSchema = z.strictObject({
  id: playId,
  asset: assetIdSchema,
  volume: unit,
  /** Which volume it counts as: "effects" (Effect sounds) unless the rule says Alert sounds. */
  bus: z.enum(ANIMATION_LANES, "must be alerts or effects").default("effects"),
  /** How long it plays, ms (the file's length, or less). */
  durationMs: z.number().int().min(100, "must be at least 100 ms").max(SOUND_PLAY_MAX_MS, "must be at most 2 minutes"),
  test: z.boolean().default(false),
  /** Decision 61: carried on from another layout's page when the scene changed, from this far in, ms. */
  startAtMs: z.number().int().min(0).max(SOUND_PLAY_MAX_MS).optional(),
});
export type SoundPlayPayload = z.output<typeof soundPlayPayloadSchema>;

export function parseSoundPlay(raw: unknown): Result<SoundPlayPayload> {
  const parsed = soundPlayPayloadSchema.safeParse(raw);
  return parsed.success ? ok(parsed.data) : fail(`sound play: ${describeAnimationIssues(parsed.error, raw)}`);
}

export function parseSoundStop(raw: unknown): Result<string> {
  const parsed = animationStopPayloadSchema.safeParse(raw);
  return parsed.success ? ok(parsed.data.id) : fail(`sound stop: ${describeAnimationIssues(parsed.error, raw)}`);
}
