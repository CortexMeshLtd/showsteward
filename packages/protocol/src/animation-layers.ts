/**
 * Animations as they were before version 3: a stage of layers (text, shapes, pictures, video, particles, sounds and groups)
 * moved by tracks of keyframes. Nothing plays or writes these any more. They are only read, strictly, so that
 * animation-convert.ts can make HTML of them: a streamer's own from before, a package or a theme file somebody made then.
 *
 * Version 1 had no theme colours, fonts were named by family only, and there was no glow track.
 */
import { z } from "zod";
import { TEXT_ICONS } from "./text-icons.js";
import { BUILT_IN_FONT_IDS, BUILT_IN_FONTS } from "./animation-look.js";
import {
  ANIMATION_FORMAT,
  ANIMATION_LIMITS,
  assetIdSchema,
  colourSchema,
  coordinate,
  documentBase,
  extent,
  isRecord,
  nameText,
  timeMs,
  unit,
} from "./animation-schema.js";
import { PARTICLE_PRESETS } from "./animation-tags.js";

const L = {
  ...ANIMATION_LIMITS,
  maxLayers: 40,
  maxKeyframesPerTrack: 120,
  maxKeyframes: 2000,
  maxPresetsPerLayer: 6,
  maxMarkers: 50,
  maxFontSize: 600,
  maxTextSlant: 20,
  maxGradientStops: 6,
} as const;

export const EASINGS = ["linear", "ease-out", "ease-in-out", "bounce", "elastic", "hold"] as const;
export type Easing = (typeof EASINGS)[number];

const PRESET_KINDS = ["entrance", "emphasis", "exit"] as const;
const PRESET_NAMES = ["pop", "slide", "fade", "bounce", "shake", "glow"] as const;
/** Where an animation of layers started its way out. */
export const EXIT_MARKER = "exit";

const pair = (value: z.ZodNumber) => z.tuple([value, value], "must be a pair of numbers, [x, y]");
const scaleValue = z.number("must be a number").min(-20, "must be at least -20").max(20, "must be at most 20");
const rotationValue = z.number("must be a number of degrees").min(-36_000, "must be at least -36000°").max(36_000, "must be at most 36000°");
const opacityValue = z.number("must be a number").min(0, "must be from 0 to 1").max(1, "must be from 0 to 1");
const anchorValue = z.number("must be a number").min(-1, "must be from -1 to 2").max(2, "must be from -1 to 2");

const layerId = z.string("must be text").regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/, "must be 1 to 40 letters, digits, '-' or '_'");
const fontFamily = z.string("must be text").regex(/^[A-Za-z0-9][A-Za-z0-9 _-]{0,63}$/, "must be a font name of letters, digits, spaces, '-' or '_'");

const markerName = z.string("must be text").min(1, "cannot be empty").max(32, "must be at most 32 characters");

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
export type VideoLayer = z.output<typeof videoLayerSchema>;
export type TextLayer = z.output<typeof textLayerSchema>;
export type ShapeLayer = z.output<typeof shapeLayerSchema>;
export type SoundLayer = z.output<typeof soundLayerSchema>;
export type GroupLayer = z.output<typeof groupLayerSchema>;
/** Every layer that has a box and tracks (all but sound). */
export type VisualLayer = Exclude<AnimationLayer, SoundLayer>;

const documentShape = z.strictObject({
  ...documentBase,
  version: z.literal(2, "must be 2"),
  untilHidden: z.boolean("must be true or false").default(false),
  markers: z
    .array(z.strictObject({ name: markerName, t: timeMs }))
    .max(L.maxMarkers, `can have at most ${L.maxMarkers} markers`)
    .default([]),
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
    if (layer.type === "group") layer.children.forEach((child, i) => checkLayer(child, [...path, "children", i], layer));
  };
  doc.layers.forEach((layer, i) => checkLayer(layer, ["layers", i], null));

  if (layers > L.maxLayers) issue(["layers"], `has ${layers} layers counting those in groups; the most is ${L.maxLayers}`);
  if (keyframes > L.maxKeyframes) issue(["layers"], `has ${keyframes} keyframes; the most is ${L.maxKeyframes}`);
}

export const layerDocumentSchema = documentShape.superRefine(checkDocument);
export type LayerDocument = z.output<typeof layerDocumentSchema>;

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
export function describeLayerPath(path: readonly PropertyKey[], doc: unknown): string {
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

/**
 * A version 1 document as version 2 writes it, unchecked: a text layer's `font.family` becomes `font.face`, the built-in font of that name
 * if there is one (Bungee, Nunito), otherwise a font on this computer. Nothing else changed shape.
 * Anything that is not a version 1 document is returned as it is.
 */
export function migrateFonts(raw: unknown): unknown {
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
