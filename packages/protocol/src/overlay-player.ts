/**
 * The overlay player's state: what the Core publishes, per overlay name, as the `state` of an
 * overlay `state` message (`{ kind: "state", state: PlayerState }`, see overlay.ts).
 *
 * No new message kinds are needed. The hub keeps the latest state per overlay name and sends it
 * to every page when it sends `ready`, so a page that reconnects always gets a full snapshot
 * (the resync). Changes to layout, widget settings, volumes and ducks are sent by publishing the
 * whole state again; live happenings (chat, alerts) travel as `event` messages.
 *
 * Unauthenticated feed (decision record 24): put nothing in a state that may not be shown on
 * stream.
 *
 * Ducks are schedule-driven: the Core says when, in milliseconds since the Unix epoch by its own
 * clock (the page runs on the same PC). The page lowers the named buses from `start`, reaching
 * `level` after `attackMs`, holds until `end`, then rises back to full over `releaseMs`. A duck
 * with `end: null` holds until a later state gives it an end or leaves it out (released then).
 *
 * Joining: export this file from index.ts (`export * from "./overlay-player.js";`). The player
 * package then validates with `parsePlayerState` from here instead of its own copy of the
 * same rules (packages/player/src/state/player-state.ts).
 */
import { z } from "zod";
import { ALERT_LOOK_KINDS, LOOK_OWN_WAY } from "./alert-look-rules.js";
import { STAND_IN_TAGS_MAX } from "./animation-tags.js";
import { OVERLAY_THEME_IDS } from "./theme-ids.js";
import { THEME_KNOB_COLOUR_OR_FONT, THEME_KNOB_KEY, THEME_KNOB_NUMBER, THEME_KNOBS_MAX } from "./theme-knobs.js";
import { parseWith, type Result } from "./validate.js";

export { OVERLAY_THEME_IDS, OWN_THEME_PARTS, THEME_GAMES, type OverlayThemeId, type OwnThemePart, type ThemeGame } from "./theme-ids.js";

/** Lower-case word: view names and audio bus names. */
export const playerNameSchema = z
  .string()
  .max(32)
  .regex(/^[a-z][a-z0-9-]*$/, "must be a lower-case word");

export const playerWidgetIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, "widget id may hold only letters, digits, '-' and '_'");

export const PLAYER_LIMITS = {
  maxCanvas: 8192,
  maxCoordinate: 16384,
  maxWidgets: 256,
  maxViews: 32,
  maxBuses: 16,
  maxDucks: 32,
  maxRampMs: 10_000,
} as const;

const coordinate = z.number().min(-PLAYER_LIMITS.maxCoordinate).max(PLAYER_LIMITS.maxCoordinate);
const extent = z.number().min(0).max(PLAYER_LIMITS.maxCoordinate);
const volume = z.number().min(0).max(1);
const epochMs = z.number().int().nonnegative();
const rampMs = z.number().int().min(0).max(PLAYER_LIMITS.maxRampMs);

export const playerRegionSchema = z.object({ x: coordinate, y: coordinate, width: extent.min(1), height: extent.min(1) });

/** The corner or edge a widget keeps its distance from when the canvas size changes (S-O02 "Anchor"). */
export const WIDGET_ANCHORS = ["top-left", "top", "top-right", "left", "centre", "right", "bottom-left", "bottom", "bottom-right"] as const;
export type WidgetAnchor = (typeof WIDGET_ANCHORS)[number];

/** An own theme's id (overlay-own-themes.ts): "own-" and a few letters, never a built-in's. */
export const ownThemeIdSchema = z.string().regex(/^own-[a-z0-9][a-z0-9-]{0,35}$/, "must be the id of a theme of your own");
/** Decision 72: a look of the streamer's own, by id (widget-looks.ts). Never one of the words used beside one. */
export const lookIdSchema = z.string().regex(/^(?!(?:built-in|theme)$)[a-z0-9][a-z0-9-]{0,39}$/, "must be a look's id");
/** Which version of a look, by what is in it. */
export const lookHashSchema = z.string().regex(/^[0-9a-f]{64}$/, "must be a version's hash");

export const playerWidgetSchema = z.object({
  id: playerWidgetIdSchema,
  /** Widget type, e.g. "text"; a page skips types it does not have. */
  type: playerNameSchema,
  x: coordinate,
  y: coordinate,
  width: extent,
  height: extent,
  /** Stacking order: higher is in front. */
  layer: z.number().int().min(-1000).max(1000).default(0),
  visible: z.boolean().default(true),
  /** The streamer's settings for it: widget-types.ts says what each type has. */
  props: z.record(z.string(), z.unknown()).default({}),
  /** The layout editor only (S-O02): "Lock in place", so it is not moved by mistake. The page ignores it. */
  locked: z.boolean().optional(),
  /** The layout editor only (S-O02): the anchor chosen; left out, the corner nearest the widget. The page ignores it. */
  anchor: z.enum(WIDGET_ANCHORS).optional(),
});

export const OVERLAY_LAYOUT_LIMITS = { layouts: 32, name: 40 } as const;

/** A layout's id (decision record 47): "main" for the first, made up for the rest. */
export const overlayLayoutIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/, "must be a layout id");

/** Decision 77 (game-layouts.ts): how many layout groups can be made besides Default, how many games, and their names' length. */
export const GAME_LAYOUT_LIMITS = { groups: 20, games: 50, name: 40 } as const;
/** The id of the group everybody has. In the contract it is null; saved, it is this while another group is in use. */
export const DEFAULT_LAYOUT_GROUP = "default";
export const layoutGroupIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/, "must be a layout group's id");
export const gameLayoutIdSchema = z.string().regex(/^(?!default$)[a-z0-9][a-z0-9-]{0,31}$/, "must be a game's id");

/**
 * A view made before layouts (decision record 47), still shown by an OBS source with `?view=<name>`
 * until the streamer swaps it (S-O22): the widgets it showed, as they were.
 */
export const playerViewSchema = z.object({
  widgets: z.array(playerWidgetSchema).max(PLAYER_LIMITS.maxWidgets),
  /** The part of the canvas this view shows, scaled to fill the source. Default: the whole canvas. */
  region: playerRegionSchema.optional(),
});

/** The layout showing now. The page never gets the others. */
export const playerLayoutSchema = z.object({
  /** Which layout it is: another id fades from one to the other (O-21). Absent in previews of something else. */
  id: overlayLayoutIdSchema.optional(),
  canvas: z.object({
    width: z.number().int().min(1).max(PLAYER_LIMITS.maxCanvas),
    height: z.number().int().min(1).max(PLAYER_LIMITS.maxCanvas),
  }),
  widgets: z.array(playerWidgetSchema).max(PLAYER_LIMITS.maxWidgets),
});

/**
 * A widget as the page is sent it: `props` is what the streamer set, just as it is saved, and `live` what the Core
 * adds as it publishes (widget-types.ts says what each type gets). Two parts, so live data is never taken for a
 * setting, nor saved.
 */
/**
 * Decision 72: the look of the streamer's own a widget is drawn with, by its address (widget-look-rules.ts lookPath). The
 * page is never told what is in it: the closed frame gets that from the server itself.
 */
/** S-O01's font menu: "theme" keeps the theme's own font; the page maps each to a font list of its own (never CSS from settings). */
export const OVERLAY_THEME_FONTS = ["theme", "system", "rounded", "condensed", "typewriter"] as const;
export type OverlayThemeFont = (typeof OVERLAY_THEME_FONTS)[number];

/** The Studio's own overlay page, which draws looks before they go on stream (S-O31 to S-O35). Never an OBS source: the server refuses it there. */
export const LOOK_PREVIEW_OVERLAY = "look-preview";

/** S-O33 "Easy settings": what is being tried, in that preview only. */
export const lookTrialSchema = z.object({
  accent: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
  font: z.enum(OVERLAY_THEME_FONTS).optional(),
  /** Beside the usual size, 1. */
  size: z.number().min(0.5).max(1.5).optional(),
});
export type LookTrial = z.output<typeof lookTrialSchema>;

/** An alert's variation's own number: kept wherever it is moved to, and never given to another of the same alert. */
export const variationNumberSchema = z.number().int().min(1).max(99_999);
const wayMs = z.number().int().min(LOOK_OWN_WAY.minMs).max(LOOK_OWN_WAY.maxMs);
/** An alert's look that comes in and goes out by its own CSS, in place of the animation: how long each takes, ms. */
export const lookOwnWaySchema = z.object({ inMs: wayMs, outMs: wayMs });

/** Everything an alert's own look may show of it, by name (alert-look-rules.ts). Plain text, with swear words covered. */
export const cardValuesSchema = z
  .record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,31}$/), z.string().max(500))
  .refine((v) => Object.keys(v).length <= 32, "can hold at most 32 values");
/** One alert, for its look: which alert it is (null for one that is none of them, as on a theme's web page), and its values. */
export const alertCardDataSchema = z.object({
  alert: z.enum(Object.keys(ALERT_LOOK_KINDS) as [keyof typeof ALERT_LOOK_KINDS, ...(keyof typeof ALERT_LOOK_KINDS)[]]).nullable(),
  values: cardValuesSchema,
});

/**
 * The alerts a look shows no words of, each as the page tells them apart: a kind with the sub tier and the size it came in ("sub tier-2",
 * "cheer variation-1"), all of a kind ("raid *"), or "" for a sound's small alert.
 */
export const lookHidesSchema = z.array(z.string().max(80)).max(500);

export const lookFrameSchema = z.object({
  look: lookIdSchema,
  hash: lookHashSchema,
  /** When this version was put to use: of several that may be slow, the newest is turned off first. */
  at: epochMs,
  /** Another number tries it again at once ("Try it again now"). */
  turn: z.number().int().min(0),
  /** Only of a look for alerts, and only where it comes in and goes out by its own CSS. */
  ownWay: lookOwnWaySchema.optional(),
  /** Only of a look for alerts: its <ss-effect> and <ss-sound>, which stand in for the alert's own (animation-tags.ts). */
  tags: z.string().max(STAND_IN_TAGS_MAX).optional(),
  /** Only in the Studio's preview: how quickly it draws and what its box cuts off are asked of it. */
  measure: z.boolean().optional(),
  trial: lookTrialSchema.optional(),
  /** Only of a look for alerts or for a sound's: the alerts nobody sees its words in. They have the built-in card from their first moment. */
  hides: lookHidesSchema.optional(),
});
export type LookFrame = z.output<typeof lookFrameSchema>;

export const playerStateWidgetSchema = playerWidgetSchema.extend({
  live: z.record(z.string(), z.unknown()).optional(),
  /** Added by the Core as it publishes, for a widget whose look may be drawn now. */
  lookFrame: lookFrameSchema.optional(),
  /** Only in the Studio's preview, where widgets in different themes are drawn on one page: this one's. */
  theme: z.lazy(() => playerThemeSchema).optional(),
});
export type PlayerStateWidget = z.output<typeof playerStateWidgetSchema>;

/** What a widget is drawn from: its settings, with the live values over them. */
export const drawnProps = (widget: Pick<PlayerStateWidget, "props" | "live">): Record<string, unknown> => ({ ...widget.props, ...widget.live });

export const playerDuckSchema = z.object({
  id: z.string().min(1).max(64),
  buses: z.array(playerNameSchema).min(1).max(PLAYER_LIMITS.maxBuses),
  /** Gain while ducked: 0 is silent, 1 is unchanged. */
  level: volume,
  start: epochMs,
  end: epochMs.nullable(),
  attackMs: rampMs,
  releaseMs: rampMs,
});

export const playerAudioSchema = z.object({
  master: volume.default(1),
  buses: z
    .record(playerNameSchema, volume)
    .refine((buses) => Object.keys(buses).length <= PLAYER_LIMITS.maxBuses, "too many buses")
    .default({}),
  ducks: z.array(playerDuckSchema).max(PLAYER_LIMITS.maxDucks).default([]),
  /**
   * Alerts are muted (S-A09 "When alerts are muted: You can mute alerts from the dashboard or a
   * deck button"): an animation's sound set to "Stay silent" does not play while this is on.
   */
  alertsMuted: z.boolean().optional(),
});

// ---------------------------------------------------------------- decision 37: themes of the streamer's own

/** S-O06's font list: the built-in fonts, then the theme's own font file. Never CSS from settings: the page maps each to a font list of its own. */
export const OWN_THEME_FONTS = [
  "nunito",
  "bungee",
  "alegreya-sans",
  "alegreya-sans-sc",
  "almendra",
  "baloo-2",
  "barlow-condensed",
  "fugaz-one",
  "jolly-lodger",
  "kanit",
  "lilita-one",
  "metamorphous",
  "patrick-hand",
  "saira-semi-condensed",
  "saira-stencil-one",
  "sniglet",
  "vt323",
  "system",
  "rounded",
  "condensed",
  "typewriter",
  "own",
] as const;
export type OwnThemeFont = (typeof OWN_THEME_FONTS)[number];
export const OWN_THEME_SHADOWS = ["none", "soft", "glow", "hard"] as const;
export type OwnThemeShadow = (typeof OWN_THEME_SHADOWS)[number];
export const OWN_THEME_FILLS = ["none", "colour", "gradient", "picture"] as const;
export const OWN_THEME_FITS = ["fill", "tile"] as const;
/** The editor's slider ends (canvas pixels on a 1080p canvas; size and opacity in per cent). */
export const OWN_THEME_RANGES = {
  size: { min: 50, max: 200 },
  corners: { min: 0, max: 80 },
  border: { min: 0, max: 12 },
  opacity: { min: 0, max: 100 },
} as const;

const partHex = z.string("must be a colour").regex(/^#[0-9a-fA-F]{6}$/, "must be a colour written as #rrggbb");
const wholeIn = (r: { min: number; max: number }) =>
  z.number("must be a number").int("must be a whole number").min(r.min, `must be from ${r.min} to ${r.max}`).max(r.max, `must be from ${r.min} to ${r.max}`);

/** One part of a theme of the streamer's own (S-O06): colours, font, size, corners, border, shadow and background. */
export const ownThemePartSchema = z.strictObject({
  text: partHex,
  accent: partHex,
  font: z.enum(OWN_THEME_FONTS, `must be one of ${OWN_THEME_FONTS.join(", ")}`),
  /** Per cent; a widget's own text size (S-O03) wins over it. */
  size: wholeIn(OWN_THEME_RANGES.size),
  corners: wholeIn(OWN_THEME_RANGES.corners),
  borderWidth: wholeIn(OWN_THEME_RANGES.border),
  borderColour: partHex,
  shadow: z.enum(OWN_THEME_SHADOWS, `must be one of ${OWN_THEME_SHADOWS.join(", ")}`),
  fill: z.enum(OWN_THEME_FILLS, `must be one of ${OWN_THEME_FILLS.join(", ")}`),
  /** The background colour; also what a part falls back to when its picture is removed. */
  colour: partHex,
  /** The gradient, top to bottom. */
  top: partHex,
  bottom: partHex,
  fit: z.enum(OWN_THEME_FITS, "must be fill or tile"),
  /** The background's opacity, per cent (the text and border stay solid). */
  opacity: wholeIn(OWN_THEME_RANGES.opacity),
});
export type OwnThemePartStyle = z.output<typeof ownThemePartSchema>;

export const ownThemePartsSchema = z.strictObject({
  alerts: ownThemePartSchema,
  chat: ownThemePartSchema,
  "now-playing": ownThemePartSchema,
  widgets: ownThemePartSchema,
  tags: ownThemePartSchema,
});
export type OwnThemeParts = z.output<typeof ownThemePartsSchema>;

/** An asset id (the media library's, served at /assets/<id>), as the animation schema writes it. */
const ownAssetId = z.string().regex(/^(?!.*\.\.)[a-z0-9][a-z0-9._-]{0,127}$/, "must be an asset name");

/** What a streamer's theme keeps of its look's own settings (theme-knobs.ts), by key. One the look doesn't have is left alone. */
export const themeKnobValuesSchema = z
  .record(
    z.string().regex(THEME_KNOB_KEY),
    z.union([
      z.string().regex(THEME_KNOB_COLOUR_OR_FONT, "must be a colour written as #rrggbb, or a font's name"),
      z.number().int().min(-THEME_KNOB_NUMBER).max(THEME_KNOB_NUMBER),
    ]),
  )
  .refine((values) => Object.keys(values).length <= THEME_KNOBS_MAX, `can hold at most ${THEME_KNOBS_MAX} settings`);

/**
 * What the page needs to draw a theme of the streamer's own: each part's style, and the theme's own
 * picture and font as media library assets (the page asks /assets/<id> for them; no file paths).
 */
export const playerOwnLookSchema = z.object({
  parts: ownThemePartsSchema,
  picture: ownAssetId.nullable(),
  font: z.object({ asset: ownAssetId, family: z.string().min(1).max(120) }).nullable(),
  /** The settings only its look has (theme-knobs.ts). Left out: as the look has them. */
  knobs: themeKnobValuesSchema.optional(),
});
export type PlayerOwnLook = z.output<typeof playerOwnLookSchema>;

/**
 * S-O01: the overlay theme the page draws with. The Core also puts `look` into every themed
 * widget's live values, so a widget follows it; the page sets the accent and the font on its stage.
 */
export const playerThemeSchema = z.object({
  look: z.enum(OVERLAY_THEME_IDS),
  /** The streamer's own accent colour for this theme, or null for the theme's own. */
  accent: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "must be a colour written as #rrggbb")
    .nullable(),
  font: z.enum(OVERLAY_THEME_FONTS),
  /** Decision 37: a theme of the streamer's own. Its parts' styles win over the look's; `look` keeps the shapes it was made from. */
  own: playerOwnLookSchema.optional(),
});
export type PlayerTheme = z.output<typeof playerThemeSchema>;

export const playerStateSchema = z.object({
  layout: playerLayoutSchema.extend({ widgets: z.array(playerStateWidgetSchema).max(PLAYER_LIMITS.maxWidgets) }),
  /** Views from before layouts whose OBS sources have not been swapped yet, by the name in their address. */
  oldViews: z
    .record(playerNameSchema, playerViewSchema.extend({ widgets: z.array(playerStateWidgetSchema).max(PLAYER_LIMITS.maxWidgets) }))
    .refine((views) => Object.keys(views).length <= PLAYER_LIMITS.maxViews, "too many views")
    .optional(),
  audio: playerAudioSchema.optional(),
  /** S-O01: added by the Core when it publishes (never saved in the layout). Absent: Marquee as it is. */
  theme: playerThemeSchema.optional(),
  /** The panic button's "Hide the overlay": nothing is drawn and nothing is heard, whatever else the state says. Added by the Core when it publishes. */
  hidden: z.boolean().optional(),
});

export type PlayerState = z.output<typeof playerStateSchema>;
export type PlayerLayout = z.output<typeof playerLayoutSchema>;
export type PlayerWidget = z.output<typeof playerWidgetSchema>;
export type PlayerView = z.output<typeof playerViewSchema>;
export type PlayerRegion = z.output<typeof playerRegionSchema>;
export type PlayerAudioState = z.output<typeof playerAudioSchema>;
export type PlayerDuck = z.output<typeof playerDuckSchema>;

/** Checks the `state` of an overlay `state` message for the player. Never throws. */
export function parsePlayerState(value: unknown): Result<PlayerState> {
  return parseWith(playerStateSchema, value, "player state");
}
